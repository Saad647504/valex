// frontend/src/components/projects/KanbanBoard.tsx
'use client';
import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Clock, User, Zap, Save, ArrowLeft, Trello, Users, Search, Trash2, Inbox, FolderPlus, Loader2, Pencil, Calendar } from 'lucide-react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useSensor,
  useSensors,
  closestCorners,
  pointerWithin,
  useDroppable,
  type CollisionDetection,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { taskAPI } from '@/lib/api';
import { useTimer } from '@/contexts/timercontext';
import { useNotifications } from '@/contexts/notificationcontext';
import { useSocket } from '@/hooks/usesocket';
import TaskSearch from '@/components/search/tasksearch';
import TeamMembersModal from '@/components/team/teammembersmodal';

// closestCorners alone compares sum-of-corner-distances across every
// droppable, which is biased toward small sortable task rects over a
// column's own much larger container rect - dropping into a column's open
// space below its last card could misroute to a neighboring column whose
// nearby task cards "win" on that sum despite the pointer sitting well
// inside the intended column. Preferring whatever rect the pointer is
// literally inside of (falling back to closestCorners only when the
// pointer has left every rect, e.g. a fast drag past the board edge)
// makes the drop target match what the user actually sees.
const collisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  return pointerCollisions.length > 0 ? pointerCollisions : closestCorners(args);
};

interface Task {
  id: string;
  title: string;
  description: string;
  key: string;
  priority: string;
  estimatedMinutes?: number;
  position?: number;
  status?: string;
  dueDate?: string | null;
  assignee?: {
    id?: string;
    firstName: string;
    lastName: string;
  };
}

interface Column {
  id: string;
  name: string;
  tasks: Task[];
}

// Priority options for tasks
const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'Low', color: '#10b981' },
  { value: 'MEDIUM', label: 'Medium', color: '#f59e0b' },
  { value: 'HIGH', label: 'High', color: '#f97316' },
  { value: 'URGENT', label: 'Urgent', color: '#ef4444' }
];

// Pastel icon tile per column status - small accent only, not a large fill
const COLUMN_PASTELS: { match: RegExp; bg: string }[] = [
  { match: /done|complete|finished|closed/i, bg: 'bg-pastel-mint' },
  { match: /progress|doing|active|working|wip/i, bg: 'bg-pastel-yellow' },
  { match: /review/i, bg: 'bg-pastel-peach' },
  { match: /cancel/i, bg: 'bg-pastel-gray' },
];
const columnPastel = (name: string) => COLUMN_PASTELS.find(p => p.match.test(name))?.bg || 'bg-pastel-lavender';

// Create Task Modal Component
function CreateTaskModal({ isOpen, onClose, columnId, projectId }: {
  isOpen: boolean;
  onClose: () => void;
  columnId: string;
  projectId: string;
}) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [estimatedMinutes, setEstimatedMinutes] = useState(25);
  const [assigneeId, setAssigneeId] = useState('');
  const [selectedPriority, setSelectedPriority] = useState(PRIORITY_OPTIONS[1].value);
  const [loading, setLoading] = useState(false);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  const { createTask, currentProject } = useProjects();
  const { user } = useAuth();
  const { error: notifyError } = useNotifications();

  // Get available team members (project owner + project members)
  const getTeamMembers = () => {
    if (!currentProject) return [];

    const members = [
      {
        id: currentProject.owner.id,
        firstName: currentProject.owner.firstName,
        lastName: currentProject.owner.lastName,
        email: currentProject.owner.email,
        role: 'OWNER' as const
      }
    ];

    if (currentProject.members) {
      currentProject.members.forEach((member: any) => {
        if (member.user && member.user.id !== currentProject.owner.id) {
          members.push({
            id: member.user.id,
            firstName: member.user.firstName,
            lastName: member.user.lastName,
            email: member.user.email,
            role: member.role
          });
        }
      });
    }

    return members;
  };

  const teamMembers = getTeamMembers();

  const isProjectManager = !!(
    user && currentProject?.owner && (
      user.id === currentProject.owner.id ||
      currentProject.members?.some(
        (m: any) => m.userId === user.id && ['OWNER', 'ADMIN'].includes(m.role)
      )
    )
  );

  const handleSubmit = async () => {
    if (!title.trim() && !description.trim()) return;

    setLoading(true);
    try {
      await createTask({
        title: title || 'Untitled Task',
        description,
        projectId,
        columnId,
        assigneeId: assigneeId || undefined,
        priority: selectedPriority,
        estimatedMinutes,
        useAI: true
      });

      setTitle('');
      setDescription('');
      setSelectedPriority(PRIORITY_OPTIONS[1].value);
      setEstimatedMinutes(25);
      setAssigneeId('');
      onClose();
    } catch (error: any) {
      console.error('Failed to create task:', error);
      notifyError('Create Task Failed', error?.body?.error || error.message || 'Unknown error', { variant: 'center', duration: 2600 });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && descriptionRef.current) {
      descriptionRef.current.focus();
    }
  }, [isOpen]);

  // Auto-assign to self if not project manager
  useEffect(() => {
    if (!isProjectManager && user) {
      setAssigneeId(user.id);
    }
  }, [isProjectManager, user]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 bg-ink/20 flex items-center justify-center z-50 p-4"
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.98, opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto"
      >
        <div className="rounded-card border border-line bg-surface shadow-card p-6">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h2 className="text-lg font-bold text-ink font-heading">Create task</h2>
              <p className="text-muted text-sm">Add a new task to this project</p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-bg hover:bg-line/60 flex items-center justify-center text-muted hover:text-ink duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-4">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-1 py-2 bg-transparent border-0 text-ink placeholder-muted text-lg font-semibold focus:outline-none"
              placeholder="Task title (optional)"
            />

            <textarea
              ref={descriptionRef}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={6}
              className="w-full px-3 py-2.5 bg-bg border border-line rounded-card text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent resize-none"
              placeholder="Describe what needs to be done..."
            />

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <Zap className="w-4 h-4 text-muted" />
                  Priority
                </label>
                <div className="flex flex-wrap gap-2">
                  {PRIORITY_OPTIONS.map((priorityOption) => (
                    <button
                      key={priorityOption.value}
                      type="button"
                      onClick={() => setSelectedPriority(priorityOption.value)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-btn border text-xs font-medium duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        selectedPriority === priorityOption.value
                          ? 'border-ink text-ink'
                          : 'border-line text-muted hover:text-ink'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: priorityOption.color }} />
                      {priorityOption.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <Clock className="w-4 h-4 text-muted" />
                  Estimate (minutes)
                </label>
                <input
                  type="number"
                  value={estimatedMinutes}
                  onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
                  min="5"
                  max="480"
                  className="w-full px-3 py-2 bg-bg border border-line rounded-btn text-ink focus:outline-none focus:ring-2 focus:ring-accent text-sm"
                  placeholder="25"
                />
              </div>
            </div>

            {isProjectManager && teamMembers.length > 0 && (
              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <User className="w-4 h-4 text-muted" />
                  Assign to
                </label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-line rounded-btn text-ink focus:outline-none focus:ring-2 focus:ring-accent text-sm"
                  title="Pick a teammate or let AI choose"
                  aria-label="Assign task to teammate or AI"
                >
                  <option value="">Let AI choose (recommended)</option>
                  {teamMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName} ({member.role.toLowerCase()})
                    </option>
                  ))}
                </select>
                <div className="mt-2 text-xs text-muted flex items-center gap-1">
                  <Zap className="w-3 h-3" />
                  AI balances workload and context to pick the best assignee.
                </div>
              </div>
            )}

            {!isProjectManager && user && (
              <div className="bg-bg border border-line rounded-btn p-3">
                <div className="flex items-center gap-2 text-sm text-ink">
                  <User className="w-4 h-4 text-muted" />
                  <span>Assigned to: {user.firstName} {user.lastName}</span>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-line">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-btn text-sm font-medium text-muted hover:text-ink duration transition-colors ease-smooth"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmit}
                disabled={loading || (!title.trim() && !description.trim())}
                className="px-5 py-2 rounded-btn bg-cta text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    <span>Creating...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Create task</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

// Edit Task Modal - title/description/priority/assignee/due date for an
// existing task. A separate component (rather than reusing CreateTaskModal
// in an "edit mode") keeps the create flow's AI-assignment behavior
// untouched; editing never re-triggers AI auto-assign.
function EditTaskModal({ isOpen, onClose, task }: {
  isOpen: boolean;
  onClose: () => void;
  task: Task;
}) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description || '');
  const [selectedPriority, setSelectedPriority] = useState(task.priority?.toUpperCase() || PRIORITY_OPTIONS[1].value);
  const [assigneeId, setAssigneeId] = useState(task.assignee?.id || '');
  const [dueDate, setDueDate] = useState(task.dueDate ? task.dueDate.slice(0, 10) : '');
  const [loading, setLoading] = useState(false);

  const { currentProject, loadProject } = useProjects();
  const { error: notifyError, success: notifySuccess } = useNotifications();

  useEffect(() => {
    setTitle(task.title);
    setDescription(task.description || '');
    setSelectedPriority(task.priority?.toUpperCase() || PRIORITY_OPTIONS[1].value);
    setAssigneeId(task.assignee?.id || '');
    setDueDate(task.dueDate ? task.dueDate.slice(0, 10) : '');
  }, [task]);

  const getTeamMembers = () => {
    if (!currentProject) return [];
    const members = [
      {
        id: currentProject.owner.id,
        firstName: currentProject.owner.firstName,
        lastName: currentProject.owner.lastName,
        role: 'OWNER' as const,
      },
    ];
    if (currentProject.members) {
      currentProject.members.forEach((member: any) => {
        if (member.user && member.user.id !== currentProject.owner.id) {
          members.push({
            id: member.user.id,
            firstName: member.user.firstName,
            lastName: member.user.lastName,
            role: member.role,
          });
        }
      });
    }
    return members;
  };
  const teamMembers = getTeamMembers();

  const handleSubmit = async () => {
    if (!title.trim()) return;
    setLoading(true);
    try {
      await taskAPI.updateTask(task.id, {
        title: title.trim(),
        description,
        priority: selectedPriority,
        assigneeId,
        dueDate: dueDate || null,
      });
      notifySuccess('Task Updated', `"${title.trim()}" was saved`, { variant: 'center', duration: 2000 });
      if (currentProject) await loadProject(currentProject.id);
      onClose();
    } catch (error: any) {
      notifyError('Update Failed', error?.body?.error || error.message || 'Could not save changes', { variant: 'center', duration: 2600 });
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="fixed inset-0 bg-ink/20 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.98, opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="rounded-card border border-line bg-surface shadow-card p-6">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h2 className="text-lg font-bold text-ink font-heading">Edit task</h2>
              <p className="text-muted text-sm">{task.key}</p>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-bg hover:bg-line/60 flex items-center justify-center text-muted hover:text-ink duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
                placeholder="Task title"
              />
            </div>

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
              className="w-full px-3 py-2.5 bg-bg border border-line rounded-card text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent resize-none"
              placeholder="Describe what needs to be done..."
            />

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <Zap className="w-4 h-4 text-muted" />
                  Priority
                </label>
                <div className="flex flex-wrap gap-2">
                  {PRIORITY_OPTIONS.map((priorityOption) => (
                    <button
                      key={priorityOption.value}
                      type="button"
                      onClick={() => setSelectedPriority(priorityOption.value)}
                      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-btn border text-xs font-medium duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        selectedPriority === priorityOption.value
                          ? 'border-ink text-ink'
                          : 'border-line text-muted hover:text-ink'
                      }`}
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: priorityOption.color }} />
                      {priorityOption.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <Calendar className="w-4 h-4 text-muted" />
                  Due date
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-line rounded-btn text-ink focus:outline-none focus:ring-2 focus:ring-accent text-sm"
                />
              </div>
            </div>

            {teamMembers.length > 0 && (
              <div>
                <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                  <User className="w-4 h-4 text-muted" />
                  Assignee
                </label>
                <select
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  className="w-full px-3 py-2 bg-bg border border-line rounded-btn text-ink focus:outline-none focus:ring-2 focus:ring-accent text-sm"
                  aria-label="Assignee"
                >
                  <option value="">Unassigned</option>
                  {teamMembers.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName} ({member.role.toLowerCase()})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-4 border-t border-line">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-btn text-sm font-medium text-muted hover:text-ink duration transition-colors ease-smooth"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmit}
                disabled={loading || !title.trim()}
                className="px-5 py-2 rounded-btn bg-cta text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    <span>Saving...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save changes</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

// Draggable Task Component
function TaskCard({ task, onDelete, onEdit }: { task: Task; onDelete: (taskId: string) => void; onEdit: (task: Task) => void }) {
  const { currentProject, loadProject } = useProjects();
  const { info, error: notifyError } = useNotifications();
  const teamSize = 1 + ((currentProject?.members?.length) || 0);
  const isSoloProject = teamSize <= 1;
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: task.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const getPriorityIndicator = (priority: string) => {
    switch (priority.toLowerCase()) {
      case 'urgent': return 'bg-red-500';
      case 'high': return 'bg-orange-500';
      case 'medium': return 'bg-amber-500';
      case 'low': return 'bg-emerald-500';
      default: return 'bg-muted';
    }
  };

  const handleDelete = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onDelete(task.id);
  };

  const handleEdit = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onEdit(task);
  };

  const handleAutoAssign = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      if (isSoloProject) {
        info('Solo Project', "Task can't be auto-assigned to someone else — you're the only member.", { variant: 'center', duration: 3000 });
        return;
      }
      const { task: updated } = await taskAPI.autoAssign(task.id);
      const name = updated.assignee?.firstName ? `${updated.assignee.firstName} ${updated.assignee.lastName || ''}`.trim() : 'a team member';
      info('AI Assignment Complete', `Assigned to ${name}`, { variant: 'center', duration: 2500 });
      if (currentProject) await loadProject(currentProject.id);
    } catch (err: any) {
      notifyError('Auto-assign Failed', err?.body?.error || err?.message || 'Could not auto-assign', { variant: 'center', duration: 3000 });
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...attributes}
      className={`bg-surface border border-line rounded-card p-4 text-left hover:border-ink/20 duration transition-[border-color,transform,opacity] ease-smooth cursor-grab active:cursor-grabbing group relative ${
        isDragging ? 'opacity-80 rotate-1 scale-[1.02]' : ''
      }`}
    >
      <div {...listeners} className="flex items-start gap-3">
        <div className={`w-1.5 h-1.5 rounded-full mt-2 flex-shrink-0 ${getPriorityIndicator(task.priority)}`} />
        <div className="flex-1 min-w-0">
          <span className="text-xs font-medium text-muted uppercase tracking-wide">
            {task.key}
          </span>
          <h3 className="text-ink font-medium text-sm mt-0.5 mb-1.5">
            {task.title}
          </h3>
          {task.description && (
            <p className="text-muted text-xs line-clamp-2 mb-1.5">
              {task.description}
            </p>
          )}
          {task.assignee && (
            <div className="text-xs text-muted">
              {task.assignee.firstName} {task.assignee.lastName}
            </div>
          )}
        </div>
      </div>

      <button
        onClick={handleDelete}
        aria-label="Delete task"
        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-btn text-muted hover:text-red-600 hover:bg-red-50 duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={handleAutoAssign}
        aria-label={isSoloProject ? 'Assign to me with AI' : 'Reassign with AI'}
        title={isSoloProject ? 'Assign to you with AI' : 'Reassign with AI'}
        className="absolute top-2 right-9 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-btn text-muted hover:text-ink hover:bg-pastel-yellow duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Zap className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={handleEdit}
        aria-label="Edit task"
        className="absolute top-2 right-16 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded-btn text-muted hover:text-ink hover:bg-bg duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
      >
        <Pencil className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// Droppable Column Component
function KanbanColumn({ column, onOpenTaskModal, onDeleteTask, onEditTask }: {
  column: Column;
  currentProject: any;
  onOpenTaskModal: (columnId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onEditTask: (task: Task) => void;
}) {
  const {
    setNodeRef,
    isOver,
  } = useDroppable({
    id: column.id,
  });

  const taskIds = column.tasks.map(task => task.id);

  return (
    <div
      ref={setNodeRef}
      className={`w-full md:min-w-0 rounded-card p-4 duration transition-colors ease-smooth ${
        isOver ? 'bg-bg border-2 border-ink/20' : 'bg-surface border border-line'
      }`}
    >
      <div className="flex items-center gap-2 mb-4">
        <span className={`h-5 w-5 rounded-btn flex-shrink-0 ${columnPastel(column.name)}`} />
        <h3 className="font-semibold text-ink text-sm">{column.name}</h3>
        <span className="rounded-full bg-pastel-gray px-1.5 py-0.5 text-[10px] font-semibold text-muted">
          {column.tasks.length}
        </span>
        <button
          onClick={() => onOpenTaskModal(column.id)}
          aria-label={`Add task to ${column.name}`}
          className="ml-auto w-6 h-6 bg-bg text-muted rounded-full flex items-center justify-center hover:bg-line/60 hover:text-ink duration transition-colors ease-smooth text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          +
        </button>
      </div>

      <SortableContext items={taskIds} strategy={verticalListSortingStrategy}>
        <div className="space-y-2 min-h-[200px]">
          {column.tasks.map((task) => (
            <TaskCard key={task.id} task={task} onDelete={onDeleteTask} onEdit={onEditTask} />
          ))}

          {column.tasks.length === 0 && (
            <div className="text-center py-8 text-muted text-xs border-2 border-dashed border-line rounded-card duration transition-colors ease-smooth">
              <Inbox className="w-5 h-5 mx-auto mb-2 opacity-50" />
              <div>Drop tasks here</div>
            </div>
          )}
        </div>
      </SortableContext>
    </div>
  );
}

export default function KanbanBoard({ onBack, projectId, onNavigate }: { onBack?: () => void; projectId?: string; onNavigate?: (view: string, projectId?: string) => void }) {
  // ALL HOOKS MUST BE AT THE TOP BEFORE ANY EARLY RETURNS
  const { user } = useAuth();
  const { currentProject, loading, loadProject, createProject } = useProjects();
  const { selectTaskAndStart, markDone, selectedTask, checkAndClearDeletedTask } = useTimer() as any;
  const { info, error: notifyError } = useNotifications();

  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [selectedColumnId, setSelectedColumnId] = useState('');
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; title: string } | null>(null);

  // Load project when component mounts
  useEffect(() => {
    if (projectId) {
      loadProject(projectId);
    }
  }, [projectId, loadProject]);

  // Real-time sync: when anyone (including another browser/user) changes a
  // task in this project, re-fetch so everyone converges on the same state.
  // No conflict resolution - last write wins, same as a manual refresh.
  const { joinProject, leaveProject, onTaskCreated, onTaskMoved, onTaskUpdated, onTaskDeleted } = useSocket();

  useEffect(() => {
    if (!projectId) return;

    joinProject(projectId);
    const refresh = () => loadProject(projectId);
    const offCreated = onTaskCreated(refresh);
    const offMoved = onTaskMoved(refresh);
    const offUpdated = onTaskUpdated(refresh);
    const offDeleted = onTaskDeleted(refresh);

    return () => {
      offCreated();
      offMoved();
      offUpdated();
      offDeleted();
      leaveProject(projectId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Check if current user is project manager/owner (guarded)
  const isProjectManager = !!(
    user && currentProject?.owner && (
      user.id === currentProject.owner.id ||
      currentProject.members?.some((m: any) => m.userId === user.id && ['OWNER', 'ADMIN'].includes(m.role))
    )
  );

  // DnD sensors MUST be declared before any conditional returns (Rules of Hooks)
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8,
      },
    })
  );

  const handleOpenTaskModal = (columnId: string) => {
    setSelectedColumnId(columnId);
    setShowTaskModal(true);
  };

  const handleCloseTaskModal = () => {
    setShowTaskModal(false);
    setSelectedColumnId('');
  };

  const handleEditTask = (task: Task) => {
    setEditingTask(task);
  };

  const handleDeleteTask = async (taskId: string) => {
    const t = findTaskById(taskId);
    setDeleteConfirm({ id: taskId, title: t?.title || 'this task' });
  };

  const confirmDelete = async () => {
    if (!deleteConfirm) return;
    const taskId = deleteConfirm.id;
    try {
      checkAndClearDeletedTask(taskId);
      await taskAPI.deleteTask(taskId);
      if (currentProject) await loadProject(currentProject.id);
      info('Task Deleted', 'Task has been successfully deleted', { variant: 'center', duration: 2200 });
    } catch (error) {
      console.error('Failed to delete task:', error);
      notifyError('Failed to Delete Task', 'Could not delete the task', { variant: 'center', duration: 2600 });
    } finally {
      setDeleteConfirm(null);
    }
  };

  // Check if user is logged in
  if (!user) {
    return (
      <div className="min-h-screen bg-bg">
        <div className="max-w-md mx-auto mt-24 px-6 text-center">
          <Trello className="w-10 h-10 text-muted mx-auto mb-4" />
          <h2 className="text-xl font-bold text-ink mb-2 font-heading">Kanban Board</h2>
          <p className="text-muted mb-6 text-sm leading-relaxed">
            Sign in to access your project board and collaborate with your team.
          </p>
          <button
            onClick={() => (onNavigate ? onNavigate('login') : onBack?.())}
            className="rounded-btn bg-cta px-5 py-2.5 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  // If we're navigating to a specific project, but currentProject hasn't
  // updated yet (or is from a different project), show a safe loader.
  if ((projectId && currentProject?.id !== projectId) || !currentProject) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-screen">
        <div className="flex items-center gap-3 text-muted text-sm">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading project...
        </div>
      </div>
    );
  }

  const handleDragStart = (event: DragStartEvent) => {
    const { active } = event;
    const task = findTaskById(active.id as string);
    setActiveTask(task);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTask(null);

    if (!over || !currentProject) return;

    const taskId = active.id as string;
    const overId = over.id as string;

    const sourceColumn = findColumnByTaskId(taskId);
    const targetColumn = findColumnById(overId) || findColumnByTaskId(overId);

    if (!sourceColumn || !targetColumn) return;

    const isOverTask = !!findTaskById(overId);
    const targetTasksFiltered = (targetColumn.tasks || []).filter(t => t.id !== taskId);
    let insertIndex = targetTasksFiltered.length;
    if (isOverTask) {
      const idx = targetTasksFiltered.findIndex(t => t.id === overId);
      if (idx >= 0) insertIndex = idx;
    }

    const prevTask = insertIndex > 0 ? targetTasksFiltered[insertIndex - 1] : undefined;
    const nextTask = insertIndex < targetTasksFiltered.length ? targetTasksFiltered[insertIndex] : undefined;
    const EPS = 1e-4;
    let newPosition: number;
    if (prevTask && prevTask.position != null && nextTask && nextTask.position != null) {
      newPosition = (prevTask.position + nextTask.position) / 2;
      if (!isFinite(newPosition) || Math.abs(prevTask.position - nextTask.position) < EPS) {
        newPosition = prevTask.position + EPS;
      }
    } else if (prevTask && prevTask.position != null) {
      newPosition = prevTask.position + 1;
    } else if (nextTask && nextTask.position != null) {
      newPosition = nextTask.position - 1;
    } else {
      newPosition = 1;
    }

    try {
      const moveRes = await taskAPI.moveTask(taskId, {
        columnId: targetColumn.id,
        position: newPosition,
        fromColumn: sourceColumn.id
      });

      const targetName = (targetColumn.name || '').toLowerCase();
      const targetNameNormalized = targetName.replace(/\s|-/g, '');
      const movedToInProgress = (
        targetName.includes('progress') ||
        targetName.includes('doing') ||
        targetName.includes('active') ||
        targetName.includes('working') ||
        targetNameNormalized.includes('inprogress') ||
        targetNameNormalized.includes('wip')
      );
      const movedToDone = (
        targetName.includes('done') ||
        targetName.includes('complete') ||
        targetName.includes('completed') ||
        targetName.includes('finished') ||
        targetName.includes('closed')
      );
      const serverInProgress = moveRes?.task?.status === 'IN_PROGRESS';

      if (serverInProgress || movedToInProgress) {
        const task = findTaskById(taskId);
        if (task && currentProject) {
          const toMinutesByPriority = (p: string | undefined) => {
            const v = (p || '').toUpperCase();
            if (v === 'URGENT') return 15;
            if (v === 'HIGH') return 30;
            if (v === 'MEDIUM') return 45;
            if (v === 'LOW') return 60;
            return 25;
          };

          const taskData = {
            id: task.id,
            title: task.title,
            estimatedMinutes: (task as any).estimatedMinutes || toMinutesByPriority(task.priority),
            projectId: currentProject.id,
            projectName: currentProject.name,
            status: 'in-progress',
            priority: (task.priority || 'MEDIUM').toLowerCase() as any,
          };

          try {
            await selectTaskAndStart(taskData as any);
            info('Timer Started', `"${task.title}" started in Focus Timer`);
          } catch (e: any) {
            console.error('Failed to start timer:', e);
            notifyError('Failed to Start Timer', e?.message || 'Could not start focus session');
          }
        }
      }

      if (movedToDone && selectedTask && selectedTask.id === taskId) {
        try {
          await markDone();
          info('Task Completed', 'Focus session ended for the completed task');
        } catch (e) {
          console.error('Failed to end focus session on Done move:', e);
        }
      }

      await loadProject(currentProject.id);
    } catch (error: any) {
      console.error('Failed to move task:', error);
      notifyError('Move Failed', error?.message || 'Could not move task');
    }
  };

  const findTaskById = (taskId: string): Task | null => {
    if (!currentProject) return null;
    for (const column of (currentProject?.columns ?? [])) {
      const task = column.tasks.find(task => task.id === taskId);
      if (task) return task;
    }
    return null;
  };

  const findColumnByTaskId = (taskId: string) => {
    if (!currentProject) return null;
    return (currentProject?.columns ?? []).find(column =>
      column.tasks.some(task => task.id === taskId)
    );
  };

  const findColumnById = (columnId: string) => {
    if (!currentProject) return null;
    return (currentProject.columns ?? []).find(column => column.id === columnId);
  };

  if (loading) {
    return (
      <div className="flex-1 min-h-screen">
        <div className="border-b border-line bg-surface px-6 py-4">
          <div className="h-5 w-40 rounded bg-bg animate-pulse" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 p-6">
          {[0, 1, 2].map(i => (
            <div key={i} className="rounded-card border border-line bg-surface p-4 space-y-3">
              <div className="h-4 w-20 rounded bg-bg animate-pulse" />
              <div className="h-16 rounded-card bg-bg animate-pulse" />
              <div className="h-16 rounded-card bg-bg animate-pulse" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!currentProject) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 min-h-screen">
          <div className="text-center max-w-md">
            <div className="w-16 h-16 bg-pastel-lavender rounded-card mx-auto mb-5 flex items-center justify-center">
              <FolderPlus className="w-7 h-7 text-ink" />
            </div>
            <h2 className="text-xl font-bold text-ink mb-2 font-heading">Create your first project</h2>
            <p className="text-muted text-sm mb-6 leading-relaxed">
              Organize tasks into a board, track progress, and bring your team in.
            </p>
            <div className="space-y-3">
              <button
                onClick={async () => {
                  try {
                    const uniqueKey = `PROJ${Date.now().toString().slice(-6)}`;
                    await createProject({
                      name: 'My First Project',
                      description: 'Getting started with task management',
                      key: uniqueKey,
                      color: '#3B82F6'
                    });
                  } catch (error: any) {
                    console.error('Failed to create sample project:', error);
                    notifyError('Create Failed', error?.body?.error || 'Failed to create project', { variant: 'center', duration: 2600 });
                  }
                }}
                className="w-full px-5 py-2.5 rounded-btn bg-cta text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90 flex items-center justify-center gap-2"
              >
                <FolderPlus className="w-4 h-4" />
                Create sample project
              </button>
              {onBack && (
                <button
                  onClick={onBack}
                  className="w-full px-5 py-2.5 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-surface"
                >
                  Back to dashboard
                </button>
              )}
            </div>
          </div>
        </div>
    );
  }

  return (
    <>
      <div className="flex-1 min-w-0 min-h-screen">
        <div className="border-b border-line bg-surface px-6 sm:px-8 py-4">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3 min-w-0">
              {onBack && (
                <button
                  onClick={onBack}
                  aria-label="Back"
                  className="md:hidden p-1.5 -ml-1.5 text-muted hover:text-ink rounded-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              <div className="min-w-0">
                <h1 className="text-lg font-bold text-ink font-heading truncate">{currentProject?.name || 'Project'}</h1>
                <div className="flex items-center gap-2 text-xs text-muted mt-0.5">
                  <span>{(currentProject?.columns ?? []).reduce((sum, col) => sum + col.tasks.length, 0)} tasks</span>
                  <span>&middot;</span>
                  <span>{currentProject?.columns?.length || 0} columns</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowTeamModal(true)}
                className="flex items-center gap-2 px-3 py-2 rounded-btn border border-line text-ink text-xs font-medium duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Users className="w-3.5 h-3.5" />
                Team
              </button>
              <button
                onClick={() => setShowSearch(true)}
                className="flex items-center gap-2 px-3 py-2 rounded-btn border border-line text-ink text-xs font-medium duration transition-colors ease-smooth hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Search className="w-3.5 h-3.5" />
                Search
              </button>
            </div>
          </div>
        </div>

        <div className="w-full px-6 sm:px-8 py-6">
          {currentProject?.description && (
            <p className="text-muted text-sm mb-6">{currentProject?.description}</p>
          )}

          <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pb-6 min-h-[70vh] md:w-full md:max-w-none md:overflow-x-hidden">
              {(currentProject?.columns ?? []).map((column) => (
                <KanbanColumn key={column.id} column={column} currentProject={currentProject} onOpenTaskModal={handleOpenTaskModal} onDeleteTask={handleDeleteTask} onEditTask={handleEditTask} />
              ))}
            </div>

            <DragOverlay>
              {activeTask ? (
                <div className="bg-surface rounded-card p-4 shadow-card border border-line opacity-95 rotate-1">
                  <span className="text-xs font-medium text-muted uppercase tracking-wide">
                    {activeTask.key}
                  </span>
                  <h3 className="text-ink font-medium text-sm mt-0.5">{activeTask.title}</h3>
                </div>
              ) : null}
            </DragOverlay>
          </DndContext>

          {showSearch && currentProject && (
            <TaskSearch
              projectId={currentProject.id}
              onClose={() => setShowSearch(false)}
            />
          )}

          {showTeamModal && currentProject && (
            <TeamMembersModal
              isOpen={showTeamModal}
              onClose={() => setShowTeamModal(false)}
              projectId={currentProject.id}
              isProjectManager={isProjectManager}
            />
          )}

          <AnimatePresence>
            {showTaskModal && currentProject && (
              <CreateTaskModal
                isOpen={showTaskModal}
                onClose={handleCloseTaskModal}
                columnId={selectedColumnId}
                projectId={currentProject.id}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {editingTask && (
              <EditTaskModal
                isOpen={!!editingTask}
                onClose={() => setEditingTask(null)}
                task={editingTask}
              />
            )}
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {deleteConfirm && (
          <>
            <motion.div
              key="del-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-ink/20 z-40"
              onClick={() => setDeleteConfirm(null)}
            />
            <motion.div
              key="del-modal"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-50 flex items-center justify-center px-4"
              onKeyDown={(e) => { if (e.key === 'Escape') setDeleteConfirm(null); }}
              tabIndex={-1}
            >
              <div className="w-full max-w-md rounded-card border border-line bg-surface shadow-card p-6">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-red-50 flex items-center justify-center text-red-600 flex-shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-ink text-base font-bold font-heading">Delete task?</h3>
                    <p className="text-muted text-sm mt-1">Are you sure you want to delete &ldquo;{deleteConfirm.title}&rdquo;? This action cannot be undone.</p>
                  </div>
                </div>
                <div className="mt-6 flex items-center justify-end gap-3">
                  <button onClick={() => setDeleteConfirm(null)} className="px-4 py-2 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-bg">Cancel</button>
                  <button onClick={confirmDelete} className="px-4 py-2 rounded-btn bg-red-600 text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90">Delete</button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
