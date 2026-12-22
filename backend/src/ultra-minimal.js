const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const { createServer } = require('http');
const { Server } = require('socket.io');

// Refuse to start without a real JWT secret - a hardcoded fallback here
// would let anyone forge valid login tokens.
if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET is not set. Refusing to start.');
  process.exit(1);
}

const app = express();
const server = createServer(app);
const PORT = process.env.PORT || 8080;

// Initialize Prisma client
const prisma = new PrismaClient();

// Shared JWT helpers - single source of truth for sign/verify
const signToken = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET);
const verifyToken = (token) => jwt.verify(token, process.env.JWT_SECRET);

// Shared OpenAI helper. Throws an error with aiUnavailable=true for
// anything that means "AI just isn't usable right now" (no key
// configured, quota exhausted, bad key, deprecated/missing model) so
// routes can tell that apart from a genuine bug and degrade gracefully.
const callOpenAI = async (messages, { maxTokens = 150, temperature = 0.7 } = {}) => {
  if (!process.env.OPENAI_API_KEY) {
    const err = new Error('AI_UNAVAILABLE');
    err.aiUnavailable = true;
    throw err;
  }

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model: 'gpt-4o-mini', messages, max_tokens: maxTokens, temperature })
  });

  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    const code = body?.error?.code;
    const type = body?.error?.type;
    const unavailable = [401, 404, 429].includes(response.status)
      || ['insufficient_quota', 'model_not_found', 'invalid_api_key', 'credit_balance_exhausted'].includes(code)
      || type === 'insufficient_quota';
    if (unavailable) {
      const err = new Error('AI_UNAVAILABLE');
      err.aiUnavailable = true;
      throw err;
    }
    throw new Error('OpenAI API request failed');
  }

  const data = await response.json();
  return data.choices[0]?.message?.content || '';
};

const AI_UNAVAILABLE_RESPONSE = {
  error: 'AI_UNAVAILABLE',
  message: 'AI features are temporarily unavailable. Please try again later.'
};

// Rate limit for OpenAI-backed routes (chat/suggest-tasks/analyze-task) -
// demo sandboxes (cleaned up after 24h anyway) get a small lifetime cap;
// real accounts get a daily cap that rolls over every 24h. Not rule-based
// /api/ai/insights, which never calls OpenAI.
const AI_DEMO_LIMIT = 5;
const AI_DAILY_LIMIT = 30;
const AI_RESET_WINDOW_MS = 24 * 60 * 60 * 1000;

async function checkAiQuota(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isDemo: true, aiRequestCount: true, aiRequestResetAt: true }
  });
  if (!user) return { allowed: false, message: 'User not found' };

  const limit = user.isDemo ? AI_DEMO_LIMIT : AI_DAILY_LIMIT;
  const now = new Date();
  let { aiRequestCount } = user;

  // Real accounts roll over to a fresh window every 24h - demo accounts
  // never reset (the cap is for the sandbox's whole lifetime).
  if (!user.isDemo && now.getTime() - user.aiRequestResetAt.getTime() >= AI_RESET_WINDOW_MS) {
    await prisma.user.update({ where: { id: userId }, data: { aiRequestCount: 0, aiRequestResetAt: now } });
    aiRequestCount = 0;
  }

  const limitMessage = user.isDemo
    ? `You've used all ${limit} AI requests available in this demo sandbox. Sign up for a free account to get ${AI_DAILY_LIMIT} AI requests per day.`
    : `You've reached your daily limit of ${limit} AI requests. It resets in 24 hours.`;

  if (aiRequestCount >= limit) {
    return { allowed: false, limit, isDemo: user.isDemo, message: limitMessage };
  }

  // Increment first, then check - if two concurrent requests both read a
  // count just under the limit, only one should actually get through;
  // whichever pushes the count over the limit loses and is compensated
  // back out rather than silently granted an extra request.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { aiRequestCount: { increment: 1 } },
    select: { aiRequestCount: true }
  });

  if (updated.aiRequestCount > limit) {
    await prisma.user.update({ where: { id: userId }, data: { aiRequestCount: { decrement: 1 } } });
    return { allowed: false, limit, isDemo: user.isDemo, message: limitMessage };
  }

  return { allowed: true };
}

// Fields safe to send to clients - never include `password`
const SAFE_USER_SELECT = {
  id: true,
  email: true,
  username: true,
  firstName: true,
  lastName: true,
  role: true,
  avatar: true,
  isActive: true,
  createdAt: true
};

console.log('Server starting with Prisma client initialized');

// Environment variables should now be set via Railway dashboard
console.log('Using Railway environment variables');

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Express error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// CORS setup - comma-separated origins from CORS_ORIGIN, e.g.
// "https://myapp.vercel.app,http://localhost:3000". Local dev origins are
// always allowed in addition to that list (not just as a fallback when
// CORS_ORIGIN is unset) so local frontend dev never depends on the Render
// env var being kept in sync - no wildcard, still an exact-match allowlist.
const LOCAL_DEV_ORIGINS = ['http://localhost:3000', 'http://localhost:3001'];
const allowedOrigins = Array.from(new Set([
  ...(process.env.CORS_ORIGIN || '').split(',').map(origin => origin.trim()).filter(Boolean),
  ...LOCAL_DEV_ORIGINS,
]));

app.use(cors({ 
  origin: allowedOrigins,
  credentials: true 
}));

// Initialize Socket.IO with CORS
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST"],
    credentials: true
  }
});
app.use(express.json());

// WebSocket authentication and room management
io.use((socket, next) => {
  const token = socket.handshake.auth.token;
  if (!token) {
    return next(new Error('No token provided'));
  }
  
  try {
    const jwt = require('jsonwebtoken');
    const decoded = verifyToken(token);
    socket.userId = decoded.userId;
    next();
  } catch (error) {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  console.log(`User ${socket.userId} connected via WebSocket`);
  
  // Join project room
  socket.on('join-project', (projectId) => {
    socket.join(`project:${projectId}`);
    console.log(`User ${socket.userId} joined project ${projectId}`);
  });
  
  // Leave project room
  socket.on('leave-project', (projectId) => {
    socket.leave(`project:${projectId}`);
    console.log(`User ${socket.userId} left project ${projectId}`);
  });
  
  socket.on('disconnect', () => {
    console.log(`User ${socket.userId} disconnected from WebSocket`);
  });
});

// Helper function to emit real-time updates
const emitToProject = (projectId, event, data) => {
  io.to(`project:${projectId}`).emit(event, data);
};

// Log all requests
app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} - ${req.method} ${req.url} from ${req.ip}`);
  next();
});

app.get('/health', (req, res) => {
  console.log('Health check requested');
  try {
    res.json({ status: 'OK', timestamp: new Date().toISOString() });
  } catch (error) {
    console.error('Health check error:', error);
    res.status(500).json({ error: 'Health check failed' });
  }
});

app.get('/', (req, res) => {
  res.json({ message: 'Server is running', health: '/health', register: '/api/auth/register' });
});

app.get('/api/health', (req, res) => {
  res.json({ 
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    service: 'valex-backend'
  });
});

// Basic projects endpoint
app.get('/api/projects', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    // Extract token and verify user
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    // Fetch projects the user owns OR is a member of
    const projects = await prisma.project.findMany({
      where: {
        OR: [
          { ownerId: userId },
          { members: { some: { userId } } }
        ]
      },
      include: {
        columns: {
          include: {
            tasks: {
              include: {
                assignee: { select: SAFE_USER_SELECT }
              }
            }
          },
          orderBy: {
            position: 'asc'
          }
        },
        owner: { select: SAFE_USER_SELECT },
        members: {
          include: {
            user: { select: SAFE_USER_SELECT }
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });
    
    res.json({ projects });
  } catch (error) {
    console.error('Projects error:', error);
    res.status(500).json({ error: 'Failed to fetch projects' });
  }
});

// Current user endpoint - critical for app startup
app.get('/api/users/me', async (req, res) => {
  try {
    // Extract token from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const jwt = require('jsonwebtoken');
    const { PrismaClient } = require('@prisma/client');
    
    const decoded = verifyToken(token);
    const prisma = new PrismaClient();
    
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        role: true,
        avatar: true,
        isActive: true,
        isDemo: true,
        createdAt: true
      }
    });
    
    if (!user) {
      await prisma.$disconnect();
      return res.status(404).json({ error: 'User not found' });
    }
    
    await prisma.$disconnect();
    res.json(user);
  } catch (error) {
    console.error('Get current user error:', error);
    res.status(401).json({ error: 'Invalid token' });
  }
});

// Notifications endpoint
app.get('/api/notifications', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { unreadOnly, limit } = req.query;
    const take = Math.min(parseInt(limit, 10) || 20, 100);

    const notifications = await prisma.notification.findMany({
      where: {
        userId,
        ...(unreadOnly === 'true' && { isRead: false })
      },
      orderBy: { createdAt: 'desc' },
      take
    });

    res.json({ notifications });
  } catch (error) {
    console.error('Notifications error:', error);
    res.status(500).json({ error: 'Failed to fetch notifications' });
  }
});

// Analytics endpoints
app.get('/api/analytics/user/:userId', async (req, res) => {
  try {
    // Return proper analytics structure
    res.json({
      userInfo: {
        name: "User",
        email: "user@example.com", 
        memberSince: new Date().toISOString(),
        totalProjects: 0
      },
      taskMetrics: {
        total: 0,
        completed: 0,
        inProgress: 0,
        todo: 0,
        completionRate: 0,
        averageCompletionTime: 0
      },
      productivityData: [],
      projectContributions: [],
      priorityDistribution: [
        { priority: "LOW", count: 0 },
        { priority: "MEDIUM", count: 0 },
        { priority: "HIGH", count: 0 },
        { priority: "URGENT", count: 0 }
      ],
      dailyActivity: [],
      insights: [
        {
          type: "info",
          message: "Welcome to your analytics dashboard! Start creating projects and tasks to see your productivity insights."
        }
      ]
    });
  } catch (error) {
    console.error('Analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

// More analytics endpoints
app.get('/api/analytics/project/key/:projectKey', async (req, res) => {
  try {
    res.json({
      totalTasks: 0,
      completedTasks: 0,
      totalTimeSpent: 0,
      productivity: 0,
      recentActivity: []
    });
  } catch (error) {
    console.error('Project analytics error:', error);
    res.status(500).json({ error: 'Failed to fetch project analytics' });
  }
});

// Search endpoints
app.post('/api/search', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { query, includeProjects = true, includeTasks = true, includeUsers = true, includeNotes = true } = req.body;
    const q = (query || '').trim();
    if (q.length < 2) {
      return res.json({ results: [] });
    }

    const myProjectsFilter = { OR: [{ ownerId: userId }, { members: { some: { userId } } }] };
    const results = [];

    if (includeTasks) {
      const tasks = await prisma.task.findMany({
        where: {
          project: myProjectsFilter,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } }
          ]
        },
        include: { project: { select: { name: true } } },
        take: 10
      });
      results.push(...tasks.map(t => ({
        id: t.id, type: 'task', title: t.title, description: t.description || undefined, projectName: t.project.name
      })));
    }

    if (includeProjects) {
      const projects = await prisma.project.findMany({
        where: {
          ...myProjectsFilter,
          OR: [
            { name: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } }
          ]
        },
        take: 10
      });
      results.push(...projects.map(p => ({
        id: p.id, type: 'project', title: p.name, description: p.description || undefined
      })));
    }

    if (includeUsers) {
      const users = await prisma.user.findMany({
        where: {
          id: { not: userId },
          isActive: true,
          OR: [
            { username: { contains: q, mode: 'insensitive' } },
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } }
          ]
        },
        select: SAFE_USER_SELECT,
        take: 10
      });
      results.push(...users.map(u => ({
        id: u.id, type: 'user', title: `${u.firstName} ${u.lastName}`, subtitle: u.email
      })));
    }

    if (includeNotes) {
      const notes = await prisma.note.findMany({
        where: {
          userId,
          OR: [
            { title: { contains: q, mode: 'insensitive' } },
            { content: { contains: q, mode: 'insensitive' } }
          ]
        },
        take: 10
      });
      results.push(...notes.map(n => ({
        id: n.id, type: 'note', title: n.title, description: n.content.slice(0, 100)
      })));
    }

    res.json({ results });
  } catch (error) {
    console.error('Search error:', error);
    res.status(500).json({ error: 'Search failed' });
  }
});

app.post('/api/search/tasks', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { projectId, filters = {}, page = 1, limit = 20 } = req.body;
    if (!projectId) {
      return res.status(400).json({ error: 'projectId is required' });
    }

    const project = await prisma.project.findFirst({
      where: { id: projectId, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      select: { id: true }
    });
    if (!project) {
      return res.status(404).json({ error: 'Project not found or access denied' });
    }

    const where = {
      projectId,
      ...(filters.query && {
        OR: [
          { title: { contains: filters.query, mode: 'insensitive' } },
          { description: { contains: filters.query, mode: 'insensitive' } }
        ]
      }),
      ...(filters.status?.length && { status: { in: filters.status } }),
      ...(filters.priority?.length && { priority: { in: filters.priority } })
    };

    const [tasks, totalCount, statusCounts, priorityCounts, assigneeCounts] = await Promise.all([
      prisma.task.findMany({
        where,
        include: {
          assignee: { select: { id: true, firstName: true, lastName: true } },
          column: { select: { name: true } },
          _count: { select: { comments: true } }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.task.count({ where }),
      prisma.task.groupBy({ by: ['status'], where: { projectId }, _count: true }),
      prisma.task.groupBy({ by: ['priority'], where: { projectId }, _count: true }),
      prisma.task.groupBy({ by: ['assigneeId'], where: { projectId, assigneeId: { not: null } }, _count: true })
    ]);

    const assigneeUsers = assigneeCounts.length
      ? await prisma.user.findMany({
          where: { id: { in: assigneeCounts.map(a => a.assigneeId) } },
          select: { id: true, firstName: true, lastName: true }
        })
      : [];

    res.json({
      tasks,
      totalCount,
      facets: {
        statuses: statusCounts.map(s => ({ value: s.status, count: s._count })),
        priorities: priorityCounts.map(p => ({ value: p.priority, count: p._count })),
        assignees: assigneeCounts.map(a => {
          const u = assigneeUsers.find(x => x.id === a.assigneeId);
          return { id: a.assigneeId, name: u ? `${u.firstName} ${u.lastName}` : 'Unknown', count: a._count };
        })
      }
    });
  } catch (error) {
    console.error('Task search error:', error);
    res.status(500).json({ error: 'Task search failed' });
  }
});

// Task endpoints
app.get('/api/tasks', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const tasks = await prisma.task.findMany({
      where: {
        project: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } }
          ]
        }
      },
      include: {
        assignee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        creator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        },
        column: {
          select: {
            id: true,
            name: true
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    
    res.json({ tasks });
  } catch (error) {
    console.error('Tasks error:', error);
    res.status(500).json({ error: 'Failed to fetch tasks' });
  }
});

app.post('/api/tasks', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { title, description, projectId, columnId, assigneeId, priority, estimatedMinutes } = req.body;
    
    if (!title || !projectId || !columnId) {
      return res.status(400).json({ error: 'Title, projectId, and columnId are required' });
    }
    
    // Verify user has access to this project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        OR: [
          { ownerId: userId },
          { members: { some: { userId } } }
        ]
      }
    });
    
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    
    // Generate unique task key
    let taskNumber = 1;
    let taskKey = `${project.key}-${taskNumber}`;
    
    while (await prisma.task.findUnique({ where: { key: taskKey } })) {
      taskNumber++;
      taskKey = `${project.key}-${taskNumber}`;
    }
    
    // Get next position in column
    const lastTask = await prisma.task.findFirst({
      where: { columnId },
      orderBy: { position: 'desc' }
    });
    const position = lastTask ? lastTask.position + 1.0 : 1.0;
    
    const task = await prisma.task.create({
      data: {
        title,
        description,
        key: taskKey,
        priority: priority || 'MEDIUM',
        position,
        projectId,
        columnId,
        assigneeId: assigneeId,
        creatorId: userId,
        estimatedMinutes
      },
      include: {
        assignee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        creator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });
    
    // Emit real-time task creation event
    emitToProject(projectId, 'task-created', { task });
    
    res.status(201).json({ 
      task, 
      message: 'Task created successfully' 
    });
    
  } catch (error) {
    console.error('Create task error:', error);
    res.status(500).json({ error: 'Failed to create task' });
  }
});

// Update task
app.patch('/api/tasks/:id', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;
    const { title, description, columnId, position, status, priority, assigneeId, dueDate } = req.body;

    const existingTask = await prisma.task.findFirst({
      where: {
        id,
        project: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } }
          ]
        }
      }
    });

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    const task = await prisma.task.update({
      where: { id },
      data: {
        ...(title && { title }),
        ...(description !== undefined && { description }),
        ...(columnId && { columnId }),
        ...(position !== undefined && { position }),
        ...(status && { status }),
        ...(priority && { priority }),
        // Empty string means "unassign" from the edit form's "Unassigned" option
        ...(assigneeId !== undefined && { assigneeId: assigneeId || null }),
        ...(dueDate !== undefined && { dueDate: dueDate ? new Date(dueDate) : null }),
        ...(status === 'DONE' && { completedAt: new Date() })
      },
      include: {
        assignee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });

    emitToProject(task.projectId, 'task-updated', { task });

    res.json({ task, message: 'Task updated successfully' });

  } catch (error) {
    console.error('Update task error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete task
app.delete('/api/tasks/:id', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;

    const existingTask = await prisma.task.findFirst({
      where: {
        id,
        project: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } }
          ]
        }
      }
    });

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found' });
    }

    await prisma.task.delete({
      where: { id }
    });

    emitToProject(existingTask.projectId, 'task-deleted', { taskId: id });

    res.json({ message: 'Task deleted successfully' });

  } catch (error) {
    console.error('Delete task error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Project endpoints
app.get('/api/projects/:projectId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    // Extract token and verify user
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { projectId } = req.params;
    
    // Fetch project with full details - owner or member can access
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        OR: [
          { ownerId: userId },
          { members: { some: { userId } } }
        ]
      },
      include: {
        columns: {
          include: {
            tasks: {
              include: {
                assignee: { select: SAFE_USER_SELECT },
                project: true
              },
              orderBy: {
                position: 'asc'
              }
            }
          },
          orderBy: {
            position: 'asc'
          }
        },
        owner: { select: SAFE_USER_SELECT },
        members: {
          include: {
            user: { select: SAFE_USER_SELECT }
          }
        }
      }
    });
    
    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }
    
    res.json({ project });
  } catch (error) {
    console.error('Get project error:', error);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
});

app.get('/api/projects/key/:projectKey', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { projectKey } = req.params;

    const project = await prisma.project.findFirst({
      where: {
        key: projectKey.toUpperCase(),
        OR: [
          { ownerId: userId },
          { 
            members: {
              some: { userId }
            }
          }
        ]
      },
      include: {
        owner: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        members: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true
              }
            }
          }
        },
        columns: {
          orderBy: { position: 'asc' },
          include: {
            tasks: {
              orderBy: { position: 'asc' },
              include: {
                assignee: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true
                  }
                },
                creator: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found' });
    }

    res.json({ project });
  } catch (error) {
    console.error('Get project by key error:', error);
    res.status(500).json({ error: 'Failed to fetch project' });
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { name, description, key, color } = req.body;

    if (!name || !key) {
      return res.status(400).json({ error: 'Name and key are required' });
    }

    // Check if project key already exists
    const existingProject = await prisma.project.findUnique({
      where: { key }
    });

    if (existingProject) {
      return res.status(400).json({ error: 'Project key already exists' });
    }

    const project = await prisma.project.create({
      data: {
        name,
        description,
        key: key.toUpperCase(),
        color: color || '#3B82F6',
        ownerId: userId
      },
      include: {
        owner: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });

    // Create default columns
    await prisma.column.createMany({
      data: [
        {
          name: 'To Do',
          position: 1,
          color: '#64748B',
          projectId: project.id
        },
        {
          name: 'In Progress',
          position: 2,
          color: '#F59E0B',
          projectId: project.id
        },
        {
          name: 'Done',
          position: 3,
          color: '#10B981',
          isDefault: true,
          projectId: project.id
        }
      ]
    });

    res.status(201).json({ project, message: 'Project created successfully' });
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ error: 'Failed to create project' });
  }
});

app.delete('/api/projects/:projectId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { projectId } = req.params;

    // Check if user owns the project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId: userId
      }
    });

    if (!project) {
      return res.status(404).json({ error: 'Project not found or access denied' });
    }

    // Delete project and all related data (cascade)
    await prisma.project.delete({
      where: { id: projectId }
    });

    res.json({ message: 'Project deleted successfully' });
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ error: 'Failed to delete project' });
  }
});

app.put('/api/projects/:projectId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { projectId } = req.params;
    const { name, description, key } = req.body;

    // Check if user owns the project
    const existingProject = await prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId: userId
      }
    });

    if (!existingProject) {
      return res.status(404).json({ error: 'Project not found or access denied' });
    }

    // Check if key is unique (if provided and different)
    if (key && key !== existingProject.key) {
      const keyExists = await prisma.project.findFirst({
        where: { 
          key,
          id: { not: projectId }
        }
      });
      
      if (keyExists) {
        return res.status(400).json({ error: 'Project key already exists' });
      }
    }

    const updatedProject = await prisma.project.update({
      where: { id: projectId },
      data: {
        ...(name && { name }),
        ...(description && { description }),
        ...(key && { key })
      },
      include: {
        owner: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        members: {
          include: {
            user: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true
              }
            }
          }
        },
        columns: {
          orderBy: { position: 'asc' }
        }
      }
    });

    res.json({ project: updatedProject, message: 'Project updated successfully' });
  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({ error: 'Failed to update project' });
  }
});

// Task move endpoint for drag & drop
app.patch('/api/tasks/:id/move', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;
    const { columnId, position, fromColumn } = req.body;

    if (!columnId || position === undefined) {
      return res.status(400).json({ error: 'columnId and position are required' });
    }

    // Verify user has access to this task
    const existingTask = await prisma.task.findFirst({
      where: {
        id,
        project: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } }
          ]
        }
      },
      include: {
        project: true,
        column: true
      }
    });

    if (!existingTask) {
      return res.status(404).json({ error: 'Task not found or access denied' });
    }

    // Get target column to determine status
    const targetColumn = await prisma.column.findUnique({
      where: { id: columnId }
    });

    if (!targetColumn) {
      return res.status(404).json({ error: 'Target column not found' });
    }

    // Determine new status based on column name
    let newStatus = existingTask.status;
    const columnName = targetColumn.name.toLowerCase();
    
    if (columnName.includes('progress') || columnName.includes('doing') || 
        columnName.includes('active') || columnName.includes('working') || 
        columnName.includes('wip')) {
      newStatus = 'IN_PROGRESS';
    } else if (columnName.includes('done') || columnName.includes('complete') || 
               columnName.includes('finished') || columnName.includes('closed')) {
      newStatus = 'DONE';
    } else if (columnName.includes('todo') || columnName.includes('backlog') || 
               columnName.includes('queue') || columnName.includes('planned')) {
      newStatus = 'TODO';
    }

    // Update task with new column, position, and status
    const updatedTask = await prisma.task.update({
      where: { id },
      data: {
        columnId,
        position,
        status: newStatus,
        ...(newStatus === 'DONE' && { completedAt: new Date() }),
        ...(newStatus !== 'DONE' && existingTask.completedAt && { completedAt: null })
      },
      include: {
        assignee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        creator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        },
        column: {
          select: {
            id: true,
            name: true
          }
        }
      }
    });

    // Emit real-time task movement event
    emitToProject(updatedTask.project.id, 'task-moved', { 
      task: updatedTask,
      fromColumn,
      toColumn: updatedTask.column.id
    });
    
    res.json({ 
      task: updatedTask,
      message: 'Task moved successfully'
    });

  } catch (error) {
    console.error('Move task error:', error);
    res.status(500).json({ error: 'Failed to move task' });
  }
});

// Auto-assign endpoint for AI task assignment
app.post('/api/tasks/:id/auto-assign', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;

    // Verify user has access to this task
    const task = await prisma.task.findFirst({
      where: {
        id,
        project: {
          OR: [
            { ownerId: userId },
            { members: { some: { userId } } }
          ]
        }
      },
      include: {
        project: {
          include: {
            members: {
              include: {
                user: {
                  select: {
                    id: true,
                    firstName: true,
                    lastName: true,
                    email: true
                  }
                }
              }
            }
          }
        }
      }
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found or access denied' });
    }

    // Simple auto-assignment logic - assign to least loaded team member
    const projectMembers = task.project.members || [];
    const allMembers = [
      { user: { id: task.project.ownerId } }, // Include project owner
      ...projectMembers
    ];

    if (allMembers.length === 0) {
      return res.status(400).json({ error: 'No team members available for assignment' });
    }

    // Get task counts for each member
    const memberWorkloads = await Promise.all(
      allMembers.map(async (member) => {
        const taskCount = await prisma.task.count({
          where: {
            assigneeId: member.user.id,
            status: { in: ['TODO', 'IN_PROGRESS'] },
            projectId: task.projectId
          }
        });
        return {
          userId: member.user.id,
          taskCount
        };
      })
    );

    // Find member with least tasks
    const leastLoadedMember = memberWorkloads.reduce((min, current) => 
      current.taskCount < min.taskCount ? current : min
    );

    // Update task assignment
    const updatedTask = await prisma.task.update({
      where: { id },
      data: { assigneeId: leastLoadedMember.userId },
      include: {
        assignee: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        },
        creator: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });

    if (updatedTask.assigneeId) {
      try {
        await prisma.notification.create({
          data: {
            userId: updatedTask.assigneeId,
            type: 'TASK_ASSIGNED',
            title: 'Task Assigned',
            message: `"${updatedTask.title}" was auto-assigned to you`,
            data: { taskId: updatedTask.id }
          }
        });
      } catch (notifyError) {
        console.error('Failed to create auto-assign notification:', notifyError);
      }
    }

    res.json({
      task: updatedTask,
      message: `Task auto-assigned to ${updatedTask.assignee?.firstName || 'team member'}`
    });

  } catch (error) {
    console.error('Auto-assign task error:', error);
    res.status(500).json({ error: 'Failed to auto-assign task' });
  }
});

// AI endpoints
app.get('/api/ai/insights', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    // Get user's tasks for analysis
    const tasks = await prisma.task.findMany({
      where: {
        OR: [
          { assigneeId: userId },
          { creatorId: userId }
        ]
      },
      include: {
        project: { select: { name: true } }
      }
    });

    const completedTasks = tasks.filter(t => t.status === 'DONE');
    const inProgressTasks = tasks.filter(t => t.status === 'IN_PROGRESS');
    
    const insights = [];
    
    // Generate productivity insights
    if (tasks.length > 0) {
      const completionRate = Math.round((completedTasks.length / tasks.length) * 100);
      
      if (completionRate >= 80) {
        insights.push({
          type: 'success',
          message: `🎯 Excellent! You've completed ${completionRate}% of your tasks - you're crushing your goals!`,
          action: 'keep_going'
        });
      } else if (completionRate >= 60) {
        insights.push({
          type: 'success', 
          message: `👍 You've completed ${completionRate}% of your tasks - great progress!`,
          action: 'maintain_pace'
        });
      } else if (completionRate < 40) {
        insights.push({
          type: 'warning',
          message: `🎯 You've completed ${completionRate}% of your tasks - consider focusing on fewer tasks to increase completion rate.`,
          action: 'focus_more'
        });
      }
      
      if (inProgressTasks.length > 5) {
        insights.push({
          type: 'warning',
          message: `🔄 You have ${inProgressTasks.length} tasks in progress - consider focusing on fewer tasks at once.`,
          action: 'reduce_wip'
        });
      }
    } else {
      insights.push({
        type: 'info',
        message: '👋 Welcome! Start by creating your first task to see personalized insights.',
        action: 'create_task'
      });
    }

    res.json({ insights });
  } catch (error) {
    console.error('AI insights error:', error);
    res.status(500).json({ error: 'Failed to fetch AI insights' });
  }
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { message } = req.body;

    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }

    const quota = await checkAiQuota(userId);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'AI_LIMIT_REACHED', message: quota.message, limit: quota.limit, isDemo: quota.isDemo });
    }

    // Get user context
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true }
    });

    const tasks = await prisma.task.findMany({
      where: {
        OR: [
          { assigneeId: userId },
          { creatorId: userId }
        ]
      },
      include: {
        project: { select: { name: true } }
      }
    });

    const projects = await prisma.project.findMany({
      where: {
        OR: [
          { ownerId: userId },
          { members: { some: { userId } } }
        ]
      },
      select: { name: true, description: true }
    });

    const aiMessage = await callOpenAI([
      {
        role: 'system',
        content: `You are a helpful AI assistant for a task management app called Valex. The user's name is ${user?.firstName || 'User'}. They have ${tasks.length} tasks and ${projects.length} projects. Be helpful, concise, and focus on productivity and task management. Keep responses under 150 words.`
      },
      {
        role: 'user',
        content: message
      }
    ], { maxTokens: 150, temperature: 0.7 });

    res.json({
      message: aiMessage || 'Sorry, I could not process your request.',
      timestamp: new Date().toISOString()
    });

  } catch (error) {
    if (error.aiUnavailable) {
      return res.status(503).json(AI_UNAVAILABLE_RESPONSE);
    }
    console.error('AI chat error:', error);
    res.status(500).json({ error: 'AI chat failed' });
  }
});

app.post('/api/ai/suggest-tasks', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { projectId, context } = req.body;

    const quota = await checkAiQuota(userId);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'AI_LIMIT_REACHED', message: quota.message, limit: quota.limit, isDemo: quota.isDemo });
    }

    // Get user's existing tasks and project context
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { firstName: true, lastName: true }
    });

    const tasks = await prisma.task.findMany({
      where: {
        OR: [
          { assigneeId: userId },
          { creatorId: userId }
        ],
        ...(projectId && { projectId })
      },
      include: {
        project: { select: { name: true, description: true } }
      }
    });

    const project = projectId ? await prisma.project.findUnique({
      where: { id: projectId },
      select: { name: true, description: true }
    }) : null;

    // Build context for AI
    const taskContext = tasks.map(task => 
      `${task.title} (${task.status}) - ${task.description || 'No description'}`
    ).join('\n');

    const prompt = `Based on the following project and tasks, suggest 5 specific, actionable tasks that would help move the project forward:

Project: ${project?.name || 'General tasks'}
Description: ${project?.description || 'No project description'}
Context: ${context || 'No additional context'}

Current tasks:
${taskContext || 'No existing tasks'}

Generate 5 task suggestions that are:
1. Specific and actionable
2. Relevant to the project context
3. Not duplicating existing tasks
4. Varied in scope (mix of quick wins and bigger items)

Format as a simple list.`;

    const fallbackSuggestions = [
      "Add password reset functionality",
      "Create project search and filtering",
      "Set up automated testing pipeline",
      "Implement real-time notifications",
      "Add task priority system"
    ];

    let aiResponse = '';
    try {
      aiResponse = await callOpenAI([{ role: 'user', content: prompt }], { maxTokens: 300, temperature: 0.8 });
    } catch (aiError) {
      if (!aiError.aiUnavailable) throw aiError;
      // AI is down - degrade to the generic fallback list instead of an error.
      return res.json({ suggestions: fallbackSuggestions, aiUnavailable: true });
    }

    // Parse the response into individual suggestions
    const suggestions = aiResponse
      .split('\n')
      .filter(line => line.trim() && (line.includes('.') || line.includes('-')))
      .map(line => line.replace(/^\d+\.\s*|-\s*/, '').trim())
      .filter(suggestion => suggestion.length > 10)
      .slice(0, 5);

    res.json({ suggestions: suggestions.length > 0 ? suggestions : fallbackSuggestions });
  } catch (error) {
    console.error('AI suggest tasks error:', error);
    res.status(500).json({ error: 'Failed to generate task suggestions' });
  }
});

app.post('/api/ai/analyze-task', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { title, description } = req.body;
    if (!title) {
      return res.status(400).json({ error: 'Task title is required' });
    }

    const quota = await checkAiQuota(userId);
    if (!quota.allowed) {
      return res.status(429).json({ error: 'AI_LIMIT_REACHED', message: quota.message, limit: quota.limit, isDemo: quota.isDemo });
    }

    const prompt = `Estimate how many hours a single developer would need to complete this task:

Title: ${title}
Description: ${description || 'No additional description'}

Reply with ONLY a number (hours, may be a decimal like 1.5), nothing else.`;

    let raw = '';
    try {
      raw = await callOpenAI([{ role: 'user', content: prompt }], { maxTokens: 10, temperature: 0.3 });
    } catch (aiError) {
      if (!aiError.aiUnavailable) throw aiError;
      // AI is down - degrade to a sensible default estimate instead of an error.
      return res.json({ analysis: { estimatedHours: 1 }, aiUnavailable: true });
    }

    const match = raw.match(/[\d.]+/);
    const estimatedHours = match ? parseFloat(match[0]) : 1;

    res.json({ analysis: { estimatedHours: Number.isFinite(estimatedHours) ? estimatedHours : 1 } });
  } catch (error) {
    console.error('AI analyze task error:', error);
    res.status(500).json({ error: 'Failed to analyze task' });
  }
});

// Session endpoints
app.get('/api/sessions/active', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const session = await prisma.focusSession.findFirst({
      where: {
        userId,
        status: { in: ['ACTIVE', 'PAUSED'] }
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        },
        task: {
          select: {
            id: true,
            title: true,
            key: true
          }
        }
      }
    });

    res.json({ session });
  } catch (error) {
    console.error('Active session error:', error);
    res.status(500).json({ error: 'Failed to fetch active session' });
  }
});

app.post('/api/sessions/start', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { duration, projectId, taskId, sessionType = 'FOCUS' } = req.body;

    if (!duration) {
      return res.status(400).json({ error: 'Duration is required' });
    }

    // End any active sessions first
    await prisma.focusSession.updateMany({
      where: {
        userId,
        status: 'ACTIVE'
      },
      data: {
        status: 'INTERRUPTED',
        endedAt: new Date()
      }
    });

    const session = await prisma.focusSession.create({
      data: {
        userId,
        projectId,
        taskId,
        duration,
        sessionType,
        status: 'ACTIVE',
        startedAt: new Date()
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        },
        task: {
          select: {
            id: true,
            title: true,
            key: true
          }
        }
      }
    });

    res.status(201).json({
      session,
      message: 'Focus session started'
    });

  } catch (error) {
    console.error('Start session error:', error);
    res.status(500).json({ error: 'Failed to start session' });
  }
});

app.post('/api/sessions/:id/complete', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;
    const { actualDuration, notes } = req.body;

    const session = await prisma.focusSession.findFirst({
      where: {
        id,
        userId,
        status: 'ACTIVE'
      }
    });

    if (!session) {
      return res.status(404).json({ error: 'Active session not found' });
    }

    const updatedSession = await prisma.focusSession.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        endedAt: new Date(),
        actualDuration: actualDuration || session.duration,
        notes
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        },
        task: {
          select: {
            id: true,
            title: true,
            key: true
          }
        }
      }
    });

    res.json({
      session: updatedSession,
      message: 'Session completed successfully'
    });

  } catch (error) {
    console.error('Complete session error:', error);
    res.status(500).json({ error: 'Failed to complete session' });
  }
});

app.post('/api/sessions/:id/pause', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { id } = req.params;

    const session = await prisma.focusSession.findFirst({
      where: {
        id,
        userId,
        status: { in: ['ACTIVE', 'PAUSED'] }
      }
    });

    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    const newStatus = session.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';

    const updatedSession = await prisma.focusSession.update({
      where: { id },
      data: { status: newStatus }
    });

    res.json({
      session: updatedSession,
      message: `Session ${newStatus.toLowerCase()}`
    });

  } catch (error) {
    console.error('Pause session error:', error);
    res.status(500).json({ error: 'Failed to update session' });
  }
});

app.get('/api/sessions/stats', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { period = '7d' } = req.query;

    let startDate = new Date();
    switch (period) {
      case '1d':
        startDate.setDate(startDate.getDate() - 1);
        break;
      case '7d':
        startDate.setDate(startDate.getDate() - 7);
        break;
      case '30d':
        startDate.setDate(startDate.getDate() - 30);
        break;
      default:
        startDate.setDate(startDate.getDate() - 7);
    }

    const sessions = await prisma.focusSession.findMany({
      where: {
        userId,
        startedAt: {
          gte: startDate
        },
        status: { in: ['COMPLETED', 'INTERRUPTED'] }
      },
      include: {
        project: {
          select: { name: true, key: true }
        },
        task: {
          select: { title: true, key: true }
        }
      },
      orderBy: {
        startedAt: 'desc'
      }
    });

    const calculateStreak = async (userId) => {
      try {
        const sessions = await prisma.focusSession.findMany({
          where: {
            userId,
            status: 'COMPLETED'
          },
          orderBy: {
            startedAt: 'desc'
          },
          take: 100
        });

        let streak = 0;
        const today = new Date().toDateString();
        let currentDate = today;
        
        for (const session of sessions) {
          const sessionDate = session.startedAt.toDateString();
          if (sessionDate === currentDate) {
            if (streak === 0) streak = 1;
            const prevDate = new Date(currentDate);
            prevDate.setDate(prevDate.getDate() - 1);
            currentDate = prevDate.toDateString();
          } else if (sessionDate === currentDate) {
            streak++;
            const prevDate = new Date(currentDate);
            prevDate.setDate(prevDate.getDate() - 1);
            currentDate = prevDate.toDateString();
          } else {
            break;
          }
        }

        return streak;
      } catch (error) {
        console.error('Failed to calculate streak:', error);
        return 0;
      }
    };

    const stats = {
      totalSessions: sessions.length,
      completedSessions: sessions.filter(s => s.status === 'COMPLETED').length,
      totalFocusTime: sessions.reduce((total, session) => 
        total + (session.actualDuration || session.duration), 0
      ),
      averageSessionLength: sessions.length > 0 
        ? Math.round(sessions.reduce((total, session) => 
            total + (session.actualDuration || session.duration), 0
          ) / sessions.length)
        : 0,
      streak: await calculateStreak(userId),
      sessionsToday: sessions.filter(s =>
        s.startedAt.toDateString() === new Date().toDateString()
      ).length,
      productivityScore: sessions.length > 0
        ? Math.round((sessions.filter(s => s.status === 'COMPLETED').length / sessions.length) * 100)
        : 0,
      recentSessions: sessions.slice(0, 10)
    };

    res.json({ stats });

  } catch (error) {
    console.error('Get stats error:', error);
    res.status(500).json({ error: 'Failed to get statistics' });
  }
});

// Notes endpoints
app.get('/api/notes', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const notes = await prisma.note.findMany({
      where: { userId },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        }
      },
      orderBy: {
        createdAt: 'desc'
      }
    });

    res.json({ notes });
  } catch (error) {
    console.error('Notes error:', error);
    res.status(500).json({ error: 'Failed to fetch notes' });
  }
});

app.post('/api/notes', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    
    // Extract token and verify user
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { title, content, color, projectId } = req.body;
    
    if (!title) {
      return res.status(400).json({ error: 'Note title is required' });
    }
    
    const note = await prisma.note.create({
      data: {
        title,
        content: content || '',
        color: color || '#FEF3C7',
        userId,
        projectId: projectId || null
      }
    });
    
    res.json({ note });
  } catch (error) {
    console.error('Create note error:', error);
    res.status(500).json({ error: 'Failed to create note' });
  }
});

app.get('/api/notes/:noteId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { noteId } = req.params;
    
    const note = await prisma.note.findFirst({
      where: {
        id: noteId,
        userId
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        }
      }
    });
    
    if (!note) {
      return res.status(404).json({ error: 'Note not found' });
    }
    
    res.json(note);
  } catch (error) {
    console.error('Get note error:', error);
    res.status(500).json({ error: 'Failed to fetch note' });
  }
});

// Update note
app.patch('/api/notes/:noteId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { noteId } = req.params;
    const { title, content, color, isPinned, isStarred, tags } = req.body;
    
    const existingNote = await prisma.note.findFirst({
      where: {
        id: noteId,
        userId
      }
    });
    
    if (!existingNote) {
      return res.status(404).json({ error: 'Note not found' });
    }
    
    const note = await prisma.note.update({
      where: { id: noteId },
      data: {
        ...(title !== undefined && { title }),
        ...(content !== undefined && { content }),
        ...(color !== undefined && { color }),
        ...(isPinned !== undefined && { isPinned }),
        ...(isStarred !== undefined && { isStarred }),
        ...(tags !== undefined && { tags })
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            key: true
          }
        }
      }
    });
    
    res.json({ note, message: 'Note updated successfully' });
  } catch (error) {
    console.error('Update note error:', error);
    res.status(500).json({ error: 'Failed to update note' });
  }
});

// Delete note
app.delete('/api/notes/:noteId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { noteId } = req.params;
    
    const existingNote = await prisma.note.findFirst({
      where: {
        id: noteId,
        userId
      }
    });
    
    if (!existingNote) {
      return res.status(404).json({ error: 'Note not found' });
    }
    
    await prisma.note.delete({
      where: { id: noteId }
    });
    
    res.json({ message: 'Note deleted successfully' });
  } catch (error) {
    console.error('Delete note error:', error);
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

// GitHub endpoints
app.get('/api/github/status', async (req, res) => {
  try {
    res.json({ connected: false });
  } catch (error) {
    console.error('GitHub status error:', error);
    res.status(500).json({ error: 'Failed to get GitHub status' });
  }
});

// User endpoints
app.get('/api/users/search', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { q } = req.query;

    if (!q || typeof q !== 'string') {
      return res.status(400).json({ error: 'Search query is required' });
    }

    const searchTerm = q.trim().toLowerCase();

    if (searchTerm.length < 2) {
      return res.status(400).json({ error: 'Search term must be at least 2 characters' });
    }

    const users = await prisma.user.findMany({
      where: {
        AND: [
          { id: { not: userId } },
          { isActive: true },
          {
            OR: [
              { username: { contains: searchTerm, mode: 'insensitive' } },
              { firstName: { contains: searchTerm, mode: 'insensitive' } },
              { lastName: { contains: searchTerm, mode: 'insensitive' } },
              { email: { contains: searchTerm, mode: 'insensitive' } }
            ]
          }
        ]
      },
      select: {
        id: true,
        username: true,
        firstName: true,
        lastName: true,
        email: true,
        avatar: true,
        role: true
      },
      take: 20,
      orderBy: [
        { username: 'asc' }
      ]
    });

    res.json({ users });
  } catch (error) {
    console.error('User search error:', error);
    res.status(500).json({ error: 'User search failed' });
  }
});

app.get('/api/users/profile/:username', async (req, res) => {
  try {
    res.status(404).json({ error: 'User not found' });
  } catch (error) {
    console.error('Get user profile error:', error);
    res.status(500).json({ error: 'Failed to fetch user profile' });
  }
});

// Update current user's profile
app.put('/api/users/profile', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { firstName, lastName, username, email, avatar } = req.body;

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(firstName !== undefined && { firstName }),
        ...(lastName !== undefined && { lastName }),
        ...(username !== undefined && { username }),
        ...(email !== undefined && { email }),
        ...(avatar !== undefined && { avatar })
      },
      select: SAFE_USER_SELECT
    });

    res.json({ user, message: 'Profile updated successfully' });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(400).json({ error: 'That username or email is already taken' });
    }
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// Change current user's password
app.put('/api/users/password', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new password are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const bcrypt = require('bcryptjs');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: hashedPassword }
    });

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Update password error:', error);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

// Team endpoints
app.get('/api/team/invitations/pending', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const invitations = await prisma.projectInvitation.findMany({
      where: { inviteeId: userId, status: 'PENDING' },
      include: {
        project: { select: { name: true, description: true } },
        inviter: { select: { firstName: true, lastName: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json({ invitations });
  } catch (error) {
    console.error('Pending invitations error:', error);
    res.status(500).json({ error: 'Failed to fetch pending invitations' });
  }
});

// "Colleagues" = anyone you share a project with, minus anyone you've removed/blocked.
app.get('/api/team/colleagues', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    const myProjects = await prisma.project.findMany({
      where: { OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      select: { ownerId: true, members: { select: { userId: true } } }
    });

    const colleagueIds = new Set();
    for (const project of myProjects) {
      if (project.ownerId !== userId) colleagueIds.add(project.ownerId);
      for (const member of project.members) {
        if (member.userId !== userId) colleagueIds.add(member.userId);
      }
    }

    const blocked = await prisma.colleagueRelation.findMany({
      where: { fromUserId: userId, status: 'BLOCKED' },
      select: { toUserId: true }
    });
    const blockedIds = new Set(blocked.map(b => b.toUserId));

    const ids = [...colleagueIds].filter(id => !blockedIds.has(id));
    const users = ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids } }, select: SAFE_USER_SELECT })
      : [];

    res.json({ colleagues: users.map(toUser => ({ toUser, connectedAt: new Date().toISOString() })) });
  } catch (error) {
    console.error('Colleagues error:', error);
    res.status(500).json({ error: 'Failed to fetch colleagues' });
  }
});

// Block a colleague so they stop showing up in your derived colleagues list above.
app.delete('/api/team/colleagues/:colleagueId', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    const { colleagueId } = req.params;

    await prisma.colleagueRelation.upsert({
      where: { fromUserId_toUserId: { fromUserId: userId, toUserId: colleagueId } },
      update: { status: 'BLOCKED' },
      create: { fromUserId: userId, toUserId: colleagueId, status: 'BLOCKED' }
    });

    res.json({ message: 'Colleague removed' });
  } catch (error) {
    console.error('Remove colleague error:', error);
    res.status(500).json({ error: 'Failed to remove colleague' });
  }
});

app.get('/api/team/projects/:projectId/members', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    const { projectId } = req.params;

    const project = await prisma.project.findFirst({
      where: { id: projectId, OR: [{ ownerId: userId }, { members: { some: { userId } } }] },
      select: { id: true }
    });
    if (!project) {
      return res.status(404).json({ error: 'Project not found or access denied' });
    }

    const members = await prisma.projectMember.findMany({
      where: { projectId },
      include: { user: { select: SAFE_USER_SELECT } },
      orderBy: { joinedAt: 'asc' }
    });

    res.json({ members });
  } catch (error) {
    console.error('Project members error:', error);
    res.status(500).json({ error: 'Failed to fetch project members' });
  }
});

app.get('/api/team/projects/:projectId/can-invite/:email', async (req, res) => {
  try {
    res.json({ canInvite: true });
  } catch (error) {
    console.error('Can invite error:', error);
    res.status(500).json({ error: 'Failed to check invite status' });
  }
});

app.post('/api/team/invite', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    
    const { email, projectId, role = 'MEMBER' } = req.body;

    if (!email || !projectId) {
      console.warn(`[team/invite] rejected: missing email or projectId (userId=${userId})`);
      return res.status(400).json({ error: 'Email and project ID are required' });
    }

    // Check if user owns the project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId: userId
      }
    });

    if (!project) {
      console.warn(`[team/invite] rejected: userId=${userId} is not the owner of projectId=${projectId}`);
      return res.status(403).json({ error: 'Only project owners can invite members' });
    }

    // Check if user exists
    const invitedUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true }
    });

    if (!invitedUser) {
      console.warn(`[team/invite] rejected: no user found for email=${email} (projectId=${projectId})`);
      return res.status(404).json({ error: 'User not found' });
    }

    // Check if user is already a member
    const existingMember = await prisma.projectMember.findFirst({
      where: {
        projectId,
        userId: invitedUser.id
      }
    });

    if (existingMember) {
      console.warn(`[team/invite] rejected: userId=${invitedUser.id} is already a member of projectId=${projectId}`);
      return res.status(400).json({ error: 'User is already a project member' });
    }

    // Create project membership
    const membership = await prisma.projectMember.create({
      data: {
        projectId,
        userId: invitedUser.id,
        role
      },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });

    console.log(`[team/invite] success: userId=${invitedUser.id} added to projectId=${projectId} as ${role} (invited by userId=${userId})`);

    // Best-effort notification - a failure here shouldn't fail the invite itself
    try {
      await prisma.notification.create({
        data: {
          userId: invitedUser.id,
          type: 'PROJECT_UPDATED',
          title: 'Added to a project',
          message: `You've been added to "${project.name}"`,
          data: { projectId: project.id }
        }
      });
    } catch (notifyError) {
      console.error('Failed to create invite notification:', notifyError);
    }

    res.status(201).json({
      membership,
      message: 'User added to project successfully'
    });
  } catch (error) {
    console.error('Team invite error:', error);
    res.status(500).json({ error: 'Failed to invite user' });
  }
});

app.delete('/api/team/projects/:projectId/members/:userId', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const currentUserId = decoded.userId;
    
    const { projectId, userId } = req.params;

    // Check if current user owns the project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId: currentUserId
      }
    });

    if (!project) {
      console.warn(`[team/remove-member] rejected: userId=${currentUserId} is not the owner of projectId=${projectId}`);
      return res.status(403).json({ error: 'Only project owners can remove members' });
    }

    // Don't allow removing the owner
    if (userId === currentUserId) {
      console.warn(`[team/remove-member] rejected: owner userId=${currentUserId} tried to remove themselves from projectId=${projectId}`);
      return res.status(400).json({ error: 'Cannot remove project owner' });
    }

    // Remove the membership
    await prisma.projectMember.deleteMany({
      where: {
        projectId,
        userId
      }
    });

    console.log(`[team/remove-member] success: userId=${userId} removed from projectId=${projectId} (by owner userId=${currentUserId})`);
    res.json({ message: 'Member removed successfully' });
  } catch (error) {
    console.error('Remove member error:', error);
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

app.put('/api/team/projects/:projectId/members/:userId/role', async (req, res) => {
  try {
    const jwt = require('jsonwebtoken');
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const currentUserId = decoded.userId;
    
    const { projectId, userId } = req.params;
    const { role } = req.body;

    if (!role || !['MEMBER', 'ADMIN'].includes(role)) {
      console.warn(`[team/update-role] rejected: invalid role "${role}" requested by userId=${currentUserId} for projectId=${projectId}`);
      return res.status(400).json({ error: 'Valid role is required (MEMBER or ADMIN)' });
    }

    // Check if current user owns the project
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        ownerId: currentUserId
      }
    });

    if (!project) {
      console.warn(`[team/update-role] rejected: userId=${currentUserId} is not the owner of projectId=${projectId}`);
      return res.status(403).json({ error: 'Only project owners can change member roles' });
    }

    // Update the member's role
    const updatedMembership = await prisma.projectMember.update({
      where: {
        userId_projectId: {
          userId,
          projectId
        }
      },
      data: { role },
      include: {
        user: {
          select: {
            id: true,
            firstName: true,
            lastName: true,
            email: true
          }
        }
      }
    });

    console.log(`[team/update-role] success: userId=${userId} role set to ${role} in projectId=${projectId} (by owner userId=${currentUserId})`);
    res.json({
      membership: updatedMembership,
      message: 'Member role updated successfully'
    });
  } catch (error) {
    console.error('Update member role error:', error);
    res.status(500).json({ error: 'Failed to update member role' });
  }
});

// Notification mark as read
app.put('/api/notifications/:notificationId/read', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;
    const { notificationId } = req.params;

    await prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { isRead: true }
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Mark notification read error:', error);
    res.status(500).json({ error: 'Failed to mark notification as read' });
  }
});

app.put('/api/notifications/read-all', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    const token = authHeader.split(' ')[1];
    const decoded = verifyToken(token);
    const userId = decoded.userId;

    await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true }
    });

    res.json({ success: true });
  } catch (error) {
    console.error('Mark all notifications read error:', error);
    res.status(500).json({ error: 'Failed to mark all notifications as read' });
  }
});

// Auth me endpoint - another critical missing endpoint
app.get('/api/auth/me', async (req, res) => {
  try {
    // Extract token from Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token provided' });
    }
    
    const token = authHeader.split(' ')[1];
    const jwt = require('jsonwebtoken');
    const { PrismaClient } = require('@prisma/client');
    
    const decoded = verifyToken(token);
    const prisma = new PrismaClient();
    
    const user = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        role: true,
        avatar: true,
        isActive: true,
        isDemo: true,
        createdAt: true
      }
    });
    
    if (!user) {
      await prisma.$disconnect();
      return res.status(404).json({ error: 'User not found' });
    }
    
    await prisma.$disconnect();
    res.json(user);
  } catch (error) {
    console.error('Get auth me error:', error);
    res.status(401).json({ error: 'Invalid token' });
  }
});

// Login endpoint - CRITICAL MISSING ENDPOINT
app.post('/api/auth/login', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');
    const jwt = require('jsonwebtoken');
    const { PrismaClient } = require('@prisma/client');
    
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }
    
    const prisma = new PrismaClient();
    
    const user = await prisma.user.findUnique({
      where: { email }
    });
    
    if (!user) {
      await prisma.$disconnect();
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    
    const isValidPassword = await bcrypt.compare(password, user.password);
    
    if (!isValidPassword) {
      await prisma.$disconnect();
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    
    const token = signToken(user.id);
    await prisma.$disconnect();
    
    res.json({
      message: 'Login successful',
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role
      },
      token
    });
    
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      error: 'Login failed',
      details: error?.message || 'Unknown error'
    });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');
    const jwt = require('jsonwebtoken');
    const { PrismaClient } = require('@prisma/client');
    
    const { email, username, firstName, lastName, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }
    
    const prisma = new PrismaClient();
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = await prisma.user.create({
      data: {
        email,
        username: username || email.split('@')[0],
        firstName: firstName || 'User',
        lastName: lastName || 'Name',
        password: hashedPassword
      }
    });
    
    const token = signToken(user.id);
    await prisma.$disconnect();
    
    res.json({ 
      message: 'Registration successful', 
      user: { 
        id: user.id, 
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role
      },
      token 
    });
    
  } catch (error) {
    if (error?.code === 'P2002') {
      // Unique constraint violation - expected user-input conflict, not a
      // server fault. Identify which field so the UI can show something
      // actionable instead of a generic "registration failed".
      const field = Array.isArray(error?.meta?.target) ? error.meta.target[0] : error?.meta?.target;
      const message = field === 'username'
        ? 'That username is already taken.'
        : 'An account with that email already exists.';
      return res.status(409).json({ error: message });
    }
    console.error('Registration error:', error);
    res.status(500).json({
      error: 'Registration failed',
      details: error?.message || 'Unknown error'
    });
  }
});

// Demo login - creates a fresh, isolated demo account (own projects, tasks,
// notes, focus-session history) for this visitor every time, so concurrent
// visitors never collide on one shared account. Flagged isDemo so
// cleanupExpiredDemoUsers() (below) can find and delete it after 24h.
const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;

app.post('/api/auth/demo', async (req, res) => {
  try {
    const bcrypt = require('bcryptjs');
    const crypto = require('crypto');
    const slug = crypto.randomBytes(5).toString('hex');
    const hashedPassword = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);

    const user = await prisma.user.create({
      data: {
        email: `demo-${slug}@valex.app`,
        username: `demo_${slug}`,
        firstName: 'Demo',
        lastName: 'User',
        password: hashedPassword,
        isDemo: true
      }
    });

    // Two seeded teammates sharing the sandbox, so boards show real-looking
    // assignee variety instead of every task pointing at the one demo user.
    const teammates = [];
    for (const t of [{ firstName: 'Maya', lastName: 'Chen' }, { firstName: 'Jordan', lastName: 'Park' }]) {
      teammates.push(await prisma.user.create({
        data: {
          email: `${t.firstName.toLowerCase()}-${slug}@valex.app`,
          username: `${t.firstName.toLowerCase()}_${slug}`,
          firstName: t.firstName,
          lastName: t.lastName,
          password: hashedPassword,
          isDemo: true
        }
      }));
    }
    const assignees = [user.id, teammates[0].id, teammates[1].id];

    const dayMs = 24 * 60 * 60 * 1000;
    const offsetDate = (days) => new Date(Date.now() + days * dayMs);

    // [title, columnIndex, priority, assigneeIndex|null, dueOffsetDays, isDone]
    const PROJECT_DEFS = [
      {
        name: 'Product Launch',
        color: '#D98C3F',
        description: 'Coordinating the v2 launch across eng, design and marketing.',
        tasks: [
          ['Finalize pricing tiers', 0, 'URGENT', 0, 1, false],
          ['Design new landing page', 0, 'HIGH', 1, 3, false],
          ['Set up analytics tracking', 0, 'MEDIUM', 2, 5, false],
          ['Write onboarding emails', 0, 'LOW', null, 7, false],
          ['QA pass on checkout flow', 1, 'HIGH', 0, 0, false],
          ['Fix mobile nav overflow bug', 1, 'URGENT', 1, -1, false],
          ['Implement dark mode toggle', 1, 'MEDIUM', 2, 2, false],
          ['Record product demo video', 2, 'LOW', 0, -2, true],
          ['Migrate database to new schema', 2, 'HIGH', 1, -4, true],
          ['Launch beta waitlist', 2, 'MEDIUM', 2, -6, true]
        ]
      },
      {
        name: 'Website Redesign',
        color: '#6B8CFF',
        description: 'Refreshing the marketing site to match the new brand.',
        tasks: [
          ['Rebuild footer component', 0, 'MEDIUM', 0, -1, false],
          ['Draft new homepage wireframes', 0, 'HIGH', 1, 2, false],
          ['Pick a new font pairing', 1, 'LOW', null, 6, false],
          ['Audit existing page performance', 1, 'MEDIUM', 2, 4, false],
          ['Ship new homepage', 2, 'HIGH', 1, -3, true]
        ]
      }
    ];

    const STATUS_BY_COLUMN = ['TODO', 'IN_PROGRESS', 'DONE'];
    const createdProjects = [];
    let taskCounter = 0;

    for (const def of PROJECT_DEFS) {
      const project = await prisma.project.create({
        data: {
          name: def.name,
          key: `D${slug.toUpperCase()}${createdProjects.length}`,
          color: def.color,
          description: def.description,
          ownerId: user.id
        }
      });
      createdProjects.push(project);

      await prisma.projectMember.createMany({
        data: teammates.map(tm => ({ userId: tm.id, projectId: project.id, role: 'MEMBER' }))
      });

      await prisma.column.createMany({
        data: [
          { name: 'To Do', position: 1, color: '#64748B', projectId: project.id },
          { name: 'In Progress', position: 2, color: '#F59E0B', projectId: project.id },
          { name: 'Done', position: 3, color: '#10B981', isDefault: true, projectId: project.id }
        ]
      });
      const columns = await prisma.column.findMany({ where: { projectId: project.id }, orderBy: { position: 'asc' } });

      for (const [title, colIdx, priority, assigneeIdx, dueOffsetDays, isDone] of def.tasks) {
        taskCounter += 1;
        await prisma.task.create({
          data: {
            title,
            key: `${project.key}-${taskCounter}`,
            columnId: columns[colIdx].id,
            projectId: project.id,
            creatorId: user.id,
            assigneeId: assigneeIdx === null ? null : assignees[assigneeIdx],
            priority,
            position: taskCounter,
            status: isDone ? 'DONE' : STATUS_BY_COLUMN[colIdx],
            dueDate: offsetDate(dueOffsetDays),
            completedAt: isDone ? offsetDate(Math.min(dueOffsetDays, -1)) : null
          }
        });
      }
    }

    const NOTES = [
      { title: 'Launch checklist', content: 'Double-check App Store screenshots and the press kit before Friday.', color: '#1e293b', tags: ['launch'] },
      { title: 'Ask Sarah about API limits', content: 'Rate limit for the public API tier - confirm before we document it.', color: '#0f172a', tags: ['api'] },
      { title: 'Design review notes', content: 'Spacing on the pricing cards feels tight on mobile. Revisit paddings.', color: '#1e293b', tags: ['design'] },
      { title: 'Standup follow-ups', content: 'Jordan to pair with Maya on the checkout QA pass tomorrow.', color: '#0f172a', tags: [] }
    ];
    await prisma.note.createMany({
      data: NOTES.map((n, i) => ({ ...n, userId: user.id, projectId: createdProjects[i % createdProjects.length].id }))
    });

    // Focus-session history for the last ~10 days, so the timer/analytics
    // pages have real numbers instead of an empty-state on first look.
    const FOCUS_DURATIONS = [1500, 1500, 1200, 1500, 900, 1500, 1500, 1500, 1200, 1500];
    const focusData = FOCUS_DURATIONS.map((duration, i) => {
      const startedAt = new Date(Date.now() - (i + 1) * (dayMs * 0.9) - i * 1700 * 1000);
      return {
        userId: user.id,
        projectId: createdProjects[i % createdProjects.length].id,
        duration,
        actualDuration: duration,
        sessionType: 'FOCUS',
        status: 'COMPLETED',
        startedAt,
        endedAt: new Date(startedAt.getTime() + duration * 1000)
      };
    });
    await prisma.focusSession.createMany({ data: focusData });

    const token = signToken(user.id);
    res.json({
      message: 'Demo login successful',
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        isDemo: true
      },
      token
    });
  } catch (error) {
    console.error('Demo login error:', error);
    res.status(500).json({ error: 'Demo login failed' });
  }
});

// Demo accounts (and everything they own, via FK cascade) get deleted 24h
// after creation - run on startup and hourly after that. Deleting the
// owned projects first cascades columns/tasks/comments/time-entries;
// deleting the users then cascades their notes/focus-sessions/memberships,
// and clears the RESTRICT constraints (project owner, task creator) that
// would otherwise block the user delete.
async function cleanupExpiredDemoUsers() {
  try {
    const cutoff = new Date(Date.now() - DEMO_LIFETIME_MS);
    const expired = await prisma.user.findMany({
      where: { isDemo: true, createdAt: { lt: cutoff } },
      select: { id: true }
    });
    if (expired.length === 0) return;
    const ids = expired.map(u => u.id);
    await prisma.project.deleteMany({ where: { ownerId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    console.log(`Demo cleanup: removed ${ids.length} expired demo user(s)`);
  } catch (error) {
    console.error('Demo cleanup error:', error);
  }
}
setInterval(cleanupExpiredDemoUsers, 60 * 60 * 1000);
cleanupExpiredDemoUsers();

server.listen(PORT, '0.0.0.0', () => {
  const address = server.address();
  console.log(`Ultra minimal server listening on port ${PORT}`);
  console.log('Server address:', address);
  console.log('Server ready to accept requests on all interfaces (0.0.0.0)');
  console.log('Environment check:');
  console.log('- NODE_ENV:', process.env.NODE_ENV);
  console.log('- PORT:', PORT);
  console.log('- DATABASE_URL exists:', !!process.env.DATABASE_URL);
  
  // Test database connection and run migrations
  if (process.env.DATABASE_URL) {
    console.log('Testing database connection...');
    setTimeout(async () => {
      try {
        const { PrismaClient } = require('@prisma/client');
        const prisma = new PrismaClient();
        await prisma.$queryRaw`SELECT 1 as test`;
        console.log('Database connection successful!');
        await prisma.$disconnect();
        
        // Now run migrations
        console.log('Running database migrations...');
        const { exec } = require('child_process');
        exec('npx prisma migrate deploy && npx prisma generate', (error, stdout, stderr) => {
          if (error) {
            console.error('Migration error:', error);
            console.log('Server will continue without migrations - registration may fail');
          } else {
            console.log('Migrations completed successfully');
            console.log(stdout);
          }
        });
      } catch (dbError) {
        console.error('Database connection failed:', dbError);
        console.log('Server will continue without database - registration will fail');
      }
    }, 2000);
  }
});

// Handle unhandled errors
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});