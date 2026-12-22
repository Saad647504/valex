'use client';

import { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Send, Bot, User, Sparkles, Clock, Users, Target, TrendingUp, Lightbulb, Zap } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { useNotifications } from '@/contexts/notificationcontext';
import { aiAPI, projectAPI, sessionAPI } from '@/lib/api';
import { useTimer } from '@/contexts/timercontext';

const AI_UNAVAILABLE_MESSAGE = "AI Assistant is currently unavailable. This usually means the OpenAI account is out of credits or the API key isn't configured - try again later.";

// Distinguishes "you've been using it correctly, just capped for now"
// (backend's 429 AI_LIMIT_REACHED, with its own specific message) from a
// genuine outage (AI_UNAVAILABLE_MESSAGE above) - the two call for very
// different UI copy.
function getAiLimitMessage(error: any): string | null {
  return error?.status === 429 && error?.body?.error === 'AI_LIMIT_REACHED'
    ? (error.body.message || "You've reached your AI request limit.")
    : null;
}

interface AIAssistantProps {
  onBack?: () => void;
}

interface Message {
  id: string;
  type: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: Date;
  data?: unknown;
}


interface Insight {
  type: 'performance' | 'workload' | 'optimization' | 'suggestion';
  title: string;
  description: string;
  action?: string;
}

// The real /api/ai/insights endpoint is rule-based (not OpenAI-backed) and
// returns {type: 'success'|'warning'|'info', message, action} - a different
// shape/vocabulary than this component's own fallback content uses. Without
// normalizing, real insights rendered with a blank title/description and no
// icon (nothing matched performance/workload/optimization/suggestion).
const BACKEND_TYPE_MAP: Record<string, { type: Insight['type']; title: string }> = {
  success: { type: 'performance', title: 'Nice progress' },
  warning: { type: 'workload', title: 'Worth a look' },
  info: { type: 'suggestion', title: 'Getting started' },
};

function normalizeInsight(raw: any): Insight {
  if (raw.title && raw.description) return raw;
  const mapped = BACKEND_TYPE_MAP[raw.type] || { type: 'suggestion' as const, title: 'Insight' };
  return {
    type: mapped.type,
    title: mapped.title,
    description: raw.message || raw.description || '',
    action: raw.action,
  };
}

const QUICK_ACTIONS = [
  { icon: Target, text: "Create a new task", prompt: "Create a task for implementing user authentication with JWT tokens" },
  { icon: Users, text: "Analyze team workload", prompt: "How is the team's current workload distributed?" },
  { icon: TrendingUp, text: "Project optimization", prompt: "What optimizations can improve our project velocity?" },
  { icon: Lightbulb, text: "Generate task ideas", prompt: "Suggest 5 tasks for improving our codebase quality" }
];


// Domain badge removed per request


export default function AIAssistant({ onBack }: AIAssistantProps) {
  const { user } = useAuth();
  const { projects, currentProject, loadProject, createTask } = useProjects();
  const { success, error: notifyError, info } = useNotifications();
  const { selectedTask, state: timerState, timeLeft } = useTimer();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [activeView, setActiveView] = useState<'chat' | 'insights' | 'suggestions'>('chat');
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [suggestionTargetProjectId, setSuggestionTargetProjectId] = useState<string | undefined>(currentProject?.id || projects?.[0]?.id);
  const [aiDegraded, setAiDegraded] = useState(false);
  const [aiLimitReached, setAiLimitReached] = useState<string | null>(null);
  const [addingAll, setAddingAll] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Welcome message
    const welcomeMessage: Message = {
      id: '1',
      type: 'system',
      content: `Hey ${user?.firstName || 'there'}! I'm your AI productivity assistant. I can help you:\n\n- Break down complex tasks into manageable steps\n- Generate project ideas and task suggestions\n- Analyze your workflow and provide insights\n- Optimize your productivity patterns\n\nWhat would you like to work on today?`,
      timestamp: new Date()
    };
    setMessages([welcomeMessage]);
  }, []);

  // Auto-scroll to bottom when messages change
  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isTyping]);

  // Load insights when switching to insights tab
  useEffect(() => {
    if (activeView === 'insights' && user && insights.length === 0) {
      loadInsights();
    }
  }, [activeView, user]);

  // Load suggestions when switching to suggestions tab
  useEffect(() => {
    if (activeView === 'suggestions' && user && suggestions.length === 0) {
      generateSuggestions();
    }
  }, [activeView, user]);

  const loadInsights = async () => {
    if (!user) return;

    setLoadingInsights(true);
    try {
      const response = await aiAPI.getInsights();
      // Insights are rule-based on the user's own task data, not gated by
      // the OpenAI key - a failure here means the request itself failed,
      // not that "AI is unavailable", so no aiDegraded banner for this one.
      setInsights((response.insights || []).map(normalizeInsight));
    } catch (error) {
      // Fallback insights for new users
      setInsights([
        {
          type: 'suggestion',
          title: 'Welcome to AI Insights',
          description: 'Start your productivity journey by creating your first project. I recommend beginning with a simple project structure.',
          action: 'Create Project'
        },
        {
          type: 'optimization',
          title: 'Focus Sessions Boost Productivity',
          description: 'Use the Pomodoro timer to maintain focus. Research shows 25-minute focused sessions increase productivity by 40%.',
          action: 'Start Timer'
        },
        {
          type: 'workload',
          title: 'Task Management Best Practices',
          description: 'Break large tasks into smaller, manageable chunks. Aim for tasks that take 1-4 hours to maintain momentum.',
          action: 'Learn More'
        },
        {
          type: 'performance',
          title: 'Smart Collaboration',
          description: 'Invite team members to collaborate. Teams using shared project management see 25% faster completion rates.',
          action: 'Invite Team'
        },
        {
          type: 'suggestion',
          title: 'AI-Powered Task Creation',
          description: 'I can help generate task breakdowns, estimate time requirements, and suggest optimal task sequences.',
          action: 'Try Now'
        }
      ]);
    } finally {
      setLoadingInsights(false);
    }
  };

  // Create a task directly from a suggestion into the selected project
  const handleCreateSuggestedTask = async (title: string) => {
    try {
      if (!user) return;
      if (!suggestionTargetProjectId) {
        // No project context; fall back to chat to create
        setInput(`Create a task: ${title}`);
        setActiveView('chat');
        return;
      }

      // Ensure project with columns is available
      let columns: any[] = [];
      if (currentProject && currentProject.id === suggestionTargetProjectId && currentProject.columns?.length) {
        columns = currentProject.columns as any[];
      } else {
        try {
          const pr = await projectAPI.getProject(suggestionTargetProjectId);
          columns = pr.project?.columns || [];
        } catch {}
      }

      // Find target column: prefer default, else first
      const defaultCol = columns.find(c => (c as any).isDefault) || columns?.[0];
      if (!defaultCol) {
        notifyError('No Columns Found', 'Open the project board to create a column first.');
        return;
      }

      // Ask AI to analyze the suggested task for better estimates/context
      let estimatedMinutes = 60;
      try {
        const analysis = await aiAPI.analyzeTask(title, `AI suggestion for project ${suggestionTargetProjectId}`, suggestionTargetProjectId);
        if (analysis?.analysis?.estimatedHours) {
          const hours = analysis.analysis.estimatedHours;
          if (Number.isFinite(hours)) {
            estimatedMinutes = Math.max(15, Math.round(hours * 60));
          }
        }
      } catch (e) {
        // Fallback to default estimate
      }

      await createTask({
        title,
        description: `Created from AI suggestion tailored to this project's goals. Suggestion: ${title}`,
        projectId: suggestionTargetProjectId,
        columnId: defaultCol.id,
        priority: 'MEDIUM',
        estimatedMinutes
      } as any);

      success('Task Created', `"${title}" added to project`);
      info('Tip', 'Open the board to adjust details or start a focus session.');
    } catch (e: any) {
      console.error('AI create task from suggestion failed:', e);
      notifyError('Failed to Create Task', e?.message || 'Please try again.');
    }
  };

  // Add every current suggestion as a task in one go, reusing the same
  // per-item creation path (and its estimate-via-AI best-effort) in sequence.
  // handleCreateSuggestedTask already notifies success/failure per item.
  const handleAddAllSuggestions = async () => {
    if (suggestions.length === 0) return;
    setAddingAll(true);
    for (const suggestion of suggestions) {
      await handleCreateSuggestedTask(suggestion);
    }
    setAddingAll(false);
    setSuggestions([]);
  };

  // Get comprehensive user context for AI
  const getUserFullContext = async () => {
    try {
      const projectsResponse = await projectAPI.getProjects();
      const projects = projectsResponse.projects || [];
      const totalTasks = projects.reduce((sum: number, p: any) => sum + (p.tasks?.length || 0), 0);
      // Focus session stats (7d)
      const statsResp = await sessionAPI.getStats('7d');
      const stats = statsResp.stats || {};

      // Working project snapshot
      const workingProjectId = suggestionTargetProjectId || currentProject?.id || projects?.[0]?.id;
      let workingProject: any = null;
      if (workingProjectId) {
        try {
          const pr = await projectAPI.getProject(workingProjectId);
          const p = pr.project;
          const all = p.columns?.flatMap((c: any) => c.tasks || []) || [];
          const done = all.filter((t: any) => t.status === 'DONE').length;
          const progress = all.filter((t: any) => t.status === 'IN_PROGRESS').length;
          const todo = all.filter((t: any) => t.status === 'TODO').length;
          const overdue = all.filter((t: any) => t.dueDate && t.status !== 'DONE' && new Date(t.dueDate) < new Date()).length;
          const unassigned = all.filter((t: any) => !t.assignee && t.status !== 'DONE').length;
          workingProject = {
            id: p.id,
            name: p.name,
            key: p.key,
            description: p.description,
            counts: { total: all.length, done, progress, todo, overdue, unassigned },
            sampleTasks: all.slice(0, 10).map((t: any) => ({ title: t.title, status: t.status, priority: t.priority }))
          };
        } catch {}
      }

      return {
        user: {
          name: `${user?.firstName} ${user?.lastName}`,
          role: user?.role || 'User',
          email: user?.email
        },
        projects: {
          count: projects?.length || 0,
          list: projects.map((p: any) => ({
            name: p.name,
            key: p.key,
            taskCount: p.tasks?.length || 0,
            description: p.description
          }))
        },
        currentActivity: `Using AI Assistant (Active tab: ${activeView})`,
        totalTasks,
        productivity: {
          totalSessions: stats.totalSessions,
          completedSessions: stats.completedSessions,
          totalFocusMinutes: Math.round((stats.totalFocusTime || 0) / 60),
          averageSessionMinutes: Math.round((stats.averageSessionLength || 0) / 60),
          sessionsToday: stats.sessionsToday
        },
        activeTask: selectedTask ? {
          title: selectedTask.title,
          projectId: selectedTask.projectId,
          estimatedMinutes: selectedTask.estimatedMinutes,
          timerState,
          timeLeft
        } : null,
        workingProject,
        timestamp: new Date().toISOString(),
        location: 'AI Assistant Interface'
      };

    } catch (error) {
      return {
        user: { name: user?.firstName || 'User' },
        currentActivity: 'Using AI Assistant',
        error: 'Limited context due to API error'
      };
    }
  };

  const sendMessage = async () => {
    if (!input.trim() || !user) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      type: 'user',
      content: input,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    const currentInput = input;
    setInput('');
    setIsTyping(true);

    try {
      // Get comprehensive user context
      const context = await getUserFullContext();

      // Call the real AI API with full context
      const response = await aiAPI.chat(currentInput, context);

      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        type: 'assistant',
        content: response.message,
        timestamp: new Date(response.timestamp),
        data: { suggestions: response.suggestions }
      };

      setMessages(prev => [...prev, aiResponse]);
    } catch (error) {
      console.error('AI chat error:', error);
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        type: 'system',
        content: getAiLimitMessage(error) || AI_UNAVAILABLE_MESSAGE,
        timestamp: new Date()
      }]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleQuickAction = async (prompt: string) => {
    if (!user || isTyping) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      type: 'user',
      content: prompt,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    setIsTyping(true);

    try {
      // Get comprehensive user context
      const context = await getUserFullContext();

      // Call the real AI API with full context
      const response = await aiAPI.chat(prompt, context);

      const aiResponse: Message = {
        id: (Date.now() + 1).toString(),
        type: 'assistant',
        content: response.message,
        timestamp: new Date(response.timestamp),
        data: { suggestions: response.suggestions }
      };

      setMessages(prev => [...prev, aiResponse]);
    } catch (error) {
      console.error('AI chat error:', error);
      setMessages(prev => [...prev, {
        id: (Date.now() + 1).toString(),
        type: 'system',
        content: getAiLimitMessage(error) || AI_UNAVAILABLE_MESSAGE,
        timestamp: new Date()
      }]);
    } finally {
      setIsTyping(false);
    }
  };

  const handleInsightAction = async (action: string) => {
    setIsTyping(true);

    // Use AI to provide intelligent action handling
    try {
      const context = await getUserFullContext();
      const response = await aiAPI.chat(`Please help me with this action: ${action}. Provide specific recommendations based on my current project data.`, context);

      const newMessage: Message = {
        id: Date.now().toString(),
        type: 'assistant',
        content: response.message,
        timestamp: new Date(response.timestamp)
      };

      setMessages(prev => [...prev, newMessage]);

    } catch (error) {
      console.error('Error handling insight action:', error);
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        type: 'system',
        content: getAiLimitMessage(error) || AI_UNAVAILABLE_MESSAGE,
        timestamp: new Date()
      }]);
    }

    setIsTyping(false);
  };

  const generateSuggestions = async () => {
    setLoadingSuggestions(true);
    setAiLimitReached(null);

    try {
      const context = await getUserFullContext();
      // Build a project-focused context string
      const proj = context.workingProject;
      const projSummary = proj ? `${proj.name} — ${proj.description || 'No description provided'} [${proj.counts.total} tasks: ${proj.counts.todo} todo, ${proj.counts.progress} in-progress, ${proj.counts.done} done, ${proj.counts.overdue} overdue, ${proj.counts.unassigned} unassigned]. Representative tasks: ${
        (proj.sampleTasks || []).map((t: any) => `${t.title} (${t.status.toLowerCase()})`).join('; ').slice(0, 300) || 'N/A'
      }` : 'No active project';
      const productivity = context.productivity ? `Focus minutes last 7d: ${context.productivity.totalFocusMinutes}, sessions: ${context.productivity.totalSessions}, avg: ${context.productivity.averageSessionMinutes}m` : 'No focus data';
      const contextString = `User: ${context.user.name}. Working project: ${projSummary}. ${productivity}. Suggest next most impactful tasks specific to this project.`;

      // Use the actual AI API to generate suggestions
      const response = await aiAPI.suggestTasks(contextString);

      // The backend already detects a missing/broken OpenAI key server-side
      // and responds 200 with a generic fallback list + aiUnavailable: true
      // (rather than throwing) - that flag is the real signal, not an error.
      setSuggestions(response.suggestions || []);
      setAiDegraded(!!response.aiUnavailable);

    } catch (error) {
      const limitMessage = getAiLimitMessage(error);
      if (limitMessage) {
        // Hit the cap, not an outage - show the real reason, no generated
        // (even fallback) content implying AI tried and failed.
        setAiLimitReached(limitMessage);
        setSuggestions([]);
        setLoadingSuggestions(false);
        return;
      }

      setAiDegraded(true);

      // Adaptive fallback suggestions based on user's activity level
      const userContext = await getUserFullContext();
      const isNewUser = userContext.projects?.count === 0 || userContext.totalTasks === 0;

      if (isNewUser) {
        // Beginner suggestions
        setSuggestions([
          "Create your first project",
          "Add a simple task to get started",
          "Set up your workspace preferences",
          "Create a quick note for your ideas",
          "Explore the dashboard features"
        ]);
      } else {
        // Advanced user suggestions
        setSuggestions([
          "Set up automated task workflows",
          "Implement team collaboration tools",
          "Create project health monitoring",
          "Add advanced task prioritization",
          "Build comprehensive reporting system"
        ]);
      }
    }

    setLoadingSuggestions(false);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // Show login prompt if not authenticated
  if (!user) {
    return (
      <div className="min-h-screen bg-bg relative">
        <div className="relative z-10">
          <div className="flex items-center justify-between p-6">
            <h1 className="text-2xl font-heading font-bold text-ink">AI Assistant</h1>
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-2 border border-line text-ink px-4 py-2 rounded-btn hover:bg-surface duration transition-colors ease-smooth"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            )}
          </div>

          <div className="max-w-md mx-auto mt-20 p-6">
            <div className="bg-surface p-8 rounded-card border border-line shadow-card text-center">
              <Bot className="w-16 h-16 text-cta mx-auto mb-4" />
              <h2 className="text-xl font-heading font-bold text-ink mb-4">AI Assistant</h2>
              <p className="text-muted mb-6 leading-relaxed text-sm">
                Sign in to access your personal AI assistant for intelligent task creation, team analysis, and project optimization insights.
              </p>
              <button
                onClick={() => {
                  if (onBack) onBack();
                  setTimeout(() => {
                    if (typeof window !== 'undefined') {
                      const event = new CustomEvent('navigate', { detail: 'login' });
                      window.dispatchEvent(event);
                    }
                  }, 100);
                }}
                className="rounded-btn bg-cta text-white px-6 py-3 font-semibold hover:opacity-90 transition-opacity duration-150"
              >
                Sign In to Chat with AI
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg relative">
      {/* Header */}
      <div className="relative z-10 border-b border-line bg-surface">
        <div className="max-w-7xl mx-auto px-4 h-12 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-2 text-muted hover:text-ink transition-colors text-xs font-medium"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
            )}
            <div className="h-4 w-px bg-line"></div>
            <div className="flex items-center space-x-2">
              <div className="w-6 h-6 rounded-full bg-cta flex items-center justify-center">
                <Bot className="w-3 h-3 text-white" />
              </div>
              <h1 className="text-lg font-heading font-bold text-ink">AI Assistant</h1>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            <div className="flex items-center space-x-1">
              <div className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse"></div>
              <span className="text-xs text-muted font-medium">Online</span>
            </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 max-w-6xl mx-auto p-6">

        {/* View Toggle */}
        <div className="flex items-center space-x-1 mb-6 bg-surface border border-line rounded-btn p-1">
          {[
            { key: 'chat', label: 'Chat', icon: Bot },
            { key: 'insights', label: 'Insights', icon: Sparkles },
            { key: 'suggestions', label: 'Suggestions', icon: Zap }
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveView(key as 'chat' | 'insights' | 'suggestions')}
              className={`flex items-center space-x-2 px-4 py-2 rounded-md text-sm font-medium transition-all ${
                activeView === key
                  ? 'bg-cta/15 text-cta border border-cta/30'
                  : 'text-muted hover:text-ink hover:bg-bg'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Chat View */}
        {activeView === 'chat' && (
          <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">

            {/* Chat Interface */}
            <div className="xl:col-span-3">
            <div className="bg-surface border border-line rounded-card shadow-card h-[600px] flex flex-col">

                {/* Messages */}
                <div className="flex-1 p-6 overflow-y-auto space-y-4 min-h-0">
                  {messages.map((message) => (
                    <div key={message.id} className={`flex items-start space-x-3 ${
                      message.type === 'user' ? 'flex-row-reverse space-x-reverse' : ''
                    }`}>

                      {/* Avatar */}
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                        message.type === 'user'
                          ? 'bg-cta'
                          : message.type === 'system'
                          ? 'bg-emerald-500'
                          : 'bg-ink'
                      }`}>
                        {message.type === 'user' ? (
                          <User className="w-4 h-4 text-white" />
                        ) : (
                          <Bot className="w-4 h-4 text-white" />
                        )}
                      </div>

                      {/* Message Bubble */}
                      <div className={`max-w-2xl ${
                        message.type === 'user' ? 'text-right' : 'text-left'
                      }`}>
                        <div className={`inline-block p-4 rounded-2xl ${
                          message.type === 'user'
                            ? 'bg-cta/15 text-ink border border-cta/30'
                            : message.type === 'system'
                            ? 'bg-pastel-mint/50 text-ink border border-emerald-500/20'
                            : 'bg-bg text-ink border border-line'
                        }`}>
                          <div className="text-sm leading-relaxed whitespace-pre-line">
                            {message.content}
                          </div>
                          <div className="text-xs text-muted mt-2">
                            {message.timestamp.toLocaleTimeString()}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* Typing Indicator */}
                  {isTyping && (
                    <div className="flex items-start space-x-3">
                      <div className="w-8 h-8 rounded-full bg-ink flex items-center justify-center">
                        <Bot className="w-4 h-4 text-white" />
                      </div>
                      <div className="bg-bg border border-line rounded-2xl p-4">
                        <div className="flex space-x-1">
                          <div className="w-2 h-2 bg-muted rounded-full animate-bounce" style={{ animationDelay: '0s' }}></div>
                          <div className="w-2 h-2 bg-muted rounded-full animate-bounce" style={{ animationDelay: '0.15s' }}></div>
                          <div className="w-2 h-2 bg-muted rounded-full animate-bounce" style={{ animationDelay: '0.3s' }}></div>
                        </div>
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <div className="border-t border-line p-6">
                  <div className="flex items-center space-x-3">
                    <div className="flex-1 relative">
                      <textarea
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyPress={handleKeyPress}
                        placeholder="Ask me to create tasks, analyze performance, or optimize workflows..."
                        className="w-full bg-bg border border-line rounded-btn px-4 py-3 text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent resize-none"
                        rows={2}
                      />
                    </div>
                    <button
                      onClick={sendMessage}
                      disabled={!input.trim() || isTyping}
                      aria-label="Send message"
                      className="w-12 h-12 bg-cta hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed rounded-btn flex items-center justify-center transition-opacity"
                    >
                      <Send className="w-5 h-5 text-white" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Quick Actions Sidebar */}
            <div className="space-y-6">

              {/* Quick Actions */}
              <div className="bg-surface border border-line rounded-card shadow-card p-4">
                <h3 className="text-sm font-heading font-bold text-ink mb-4">Quick Actions</h3>
                <div className="space-y-2">
                  {QUICK_ACTIONS.map((action, index) => (
                    <button
                      key={index}
                      onClick={() => handleQuickAction(action.prompt)}
                      className="w-full text-left p-3 rounded-btn bg-bg hover:bg-pastel-gray border border-line transition-all group"
                    >
                      <div className="flex items-center space-x-3">
                        <action.icon className="w-4 h-4 text-cta" />
                        <span className="text-sm text-ink">{action.text}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

            {/* Current Status */}
              <div className="bg-surface border border-line rounded-card shadow-card p-4">
                <h3 className="text-sm font-heading font-bold text-ink mb-4">Status</h3>
                {currentProject ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted">Active (In Progress)</span>
                      <span className="text-sm text-ink font-medium">
                        {currentProject.columns?.reduce((acc: number, col: any) => acc + (/(progress|doing|active|working|wip)/i.test(col.name) ? col.tasks.length : 0), 0) || 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted">Unassigned</span>
                      <span className="text-sm text-amber-600 font-medium">
                        {currentProject.columns?.reduce((acc: number, col: any) => acc + col.tasks.filter((t: any) => !t.assignee).length, 0) || 0}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted">Projects</span>
                      <span className="text-sm text-emerald-600 font-medium">{projects?.length || 0}</span>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-muted">Open a project to see live status</div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Insights View */}
        {activeView === 'insights' && (
          <div className="space-y-6">
            {loadingInsights ? (
              <div className="text-center py-8">
                <div className="w-8 h-8 border-4 border-cta/30 border-t-cta rounded-full animate-spin mx-auto mb-4"></div>
                <p className="text-muted">Loading insights...</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {(insights || []).map((insight, index) => (
              <div key={index} className="bg-surface border border-line rounded-card shadow-card p-6 hover:bg-bg transition-all">
                <div className="flex items-start justify-between mb-4">
                  <div className={`w-10 h-10 rounded-btn flex items-center justify-center ${
                    insight.type === 'performance' ? 'bg-emerald-500/15' :
                    insight.type === 'workload' ? 'bg-emerald-500/15' :
                    insight.type === 'optimization' ? 'bg-cta/15' :
                    'bg-amber-500/15'
                  }`}>
                    {insight.type === 'performance' && <TrendingUp className="w-5 h-5 text-emerald-600" />}
                    {insight.type === 'workload' && <Clock className="w-5 h-5 text-emerald-600" />}
                    {insight.type === 'optimization' && <Target className="w-5 h-5 text-cta" />}
                    {insight.type === 'suggestion' && <Lightbulb className="w-5 h-5 text-amber-600" />}
                  </div>
                  <div className="text-xs text-muted uppercase tracking-wide">
                    {insight.type}
                  </div>
                </div>

                <h3 className="text-lg font-heading font-bold text-ink mb-2">
                  {insight.title}
                </h3>
                <p className="text-sm text-muted mb-4">
                  {insight.description}
                </p>
                </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Suggestions View */}
        {activeView === 'suggestions' && (
          <div className="space-y-6">
            {aiLimitReached && !loadingSuggestions && (
              <div className="rounded-btn border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700">
                {aiLimitReached}
              </div>
            )}
            {aiDegraded && !aiLimitReached && !loadingSuggestions && (
              <div className="rounded-btn border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-800">
                AI is currently unavailable, so these are general suggestions rather than ones generated from your project data. Try again later.
              </div>
            )}
            {/* Target Project Selector */}
            {projects?.length || 0 > 0 && (
              <div className="flex items-center justify-end">
                <div className="flex items-center gap-2 bg-surface border border-line rounded-btn px-3 py-2">
                  <span className="text-xs text-muted">Create in:</span>
                  <select
                    value={suggestionTargetProjectId}
                    onChange={(e) => setSuggestionTargetProjectId(e.target.value)}
                    className="bg-transparent text-sm text-ink focus:outline-none"
                  >
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Theme filters removed */}
            <div className="text-center py-8">
              <Zap className="w-16 h-16 text-cta mx-auto mb-4" />
              <h2 className="text-xl font-heading font-bold text-ink mb-2">Smart Suggestions</h2>
              <p className="text-muted mb-6">AI-powered recommendations based on your activity</p>
              <button
                onClick={generateSuggestions}
                disabled={loadingSuggestions || !!aiLimitReached}
                className="px-6 py-3 rounded-btn bg-cta hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold transition-opacity"
              >
                {loadingSuggestions ? 'Generating...' : aiLimitReached ? 'Limit reached' : 'Generate Suggestions'}
              </button>
            </div>

            {loadingSuggestions && (
              <div className="text-center py-8">
                <div className="w-8 h-8 border-4 border-cta/30 border-t-cta rounded-full animate-spin mx-auto mb-4"></div>
                <p className="text-muted">Analyzing your activity...</p>
              </div>
            )}

            {suggestions.length > 0 && !loadingSuggestions && (
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted">{suggestions.length} suggestion{suggestions.length !== 1 ? 's' : ''}</span>
                <button
                  onClick={handleAddAllSuggestions}
                  disabled={addingAll || !suggestionTargetProjectId}
                  className="px-4 py-2 rounded-btn bg-cta hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold transition-opacity"
                >
                  {addingAll ? 'Adding...' : 'Add all to board'}
                </button>
              </div>
            )}

            {suggestions.length > 0 && !loadingSuggestions && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(suggestions || []).map((suggestion, index) => (
                  <div key={index} className="bg-surface border border-line rounded-card shadow-card p-6 hover:bg-bg transition-all group">
                    <div className="flex items-start justify-between mb-4">
                      <div className="w-10 h-10 rounded-btn bg-cta/15 flex items-center justify-center">
                        <Lightbulb className="w-5 h-5 text-cta" />
                      </div>
                      <div className="text-xs text-muted uppercase tracking-wide text-right">AI Suggestion</div>
                    </div>

                    <h3 className="text-lg font-heading font-bold text-ink mb-2">
                      {suggestion}
                    </h3>
                    <p className="text-sm text-muted mb-4">
                      {suggestion.toLowerCase().includes('first') || suggestion.toLowerCase().includes('started') || suggestion.toLowerCase().includes('workspace') ?
                        'Getting Started • Est: 5-15 min' :
                        'Priority: MEDIUM • Est: 4-8 hours'}
                    </p>
                    {/* Show target project to avoid confusion */}
                    <div className="text-xs text-muted mb-3">
                      {projects?.length || 0 > 0 && (
                        <>
                          Project:
                          <span className="ml-1 text-ink">
                            {projects.find(p => p.id === suggestionTargetProjectId)?.name || 'Select a project'}
                          </span>
                        </>
                      )}
                    </div>

                    <button
                      onClick={() => handleCreateSuggestedTask(suggestion)}
                      className="text-xs text-cta hover:opacity-80 font-medium transition-opacity"
                    >
                      Create Task →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
