'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Folder, Users, Calendar, Trash2, Pencil } from 'lucide-react';
import GithubBadge from '@/components/integrations/githubbadge';
import { useAuth } from '@/contexts/authcontext';
import { projectAPI } from '@/lib/api';
import CreateProjectModal from './createprojectmodal';
import { useNotifications } from '@/contexts/notificationcontext';

interface Project {
  id: string;
  name: string;
  description?: string;
  key: string;
  color: string;
  isActive: boolean;
  createdAt: string;
  ownerId: string;
  owner?: {
    firstName: string;
    lastName: string;
  };
  members?: any[];
  _count?: {
    tasks: number;
    members: number;
  };
}

interface ProjectsDashboardProps {
  onBack?: () => void;
  onNavigate?: (view: string, projectId?: string) => void;
}

export default function ProjectsDashboard({ onNavigate }: ProjectsDashboardProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const { user } = useAuth();
  const { error: notifyError } = useNotifications();
  const [deleteState, setDeleteState] = useState<{ id: string; name: string } | null>(null);
  const [renameState, setRenameState] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  const loadProjects = async () => {
    setLoading(true);
    try {
      const response = await projectAPI.getProjects();
      setProjects(response.projects || []);
    } catch (error) {
      console.error('Failed to load projects:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    loadProjects();
  }, [user]);

  const handleProjectCreated = () => {
    loadProjects();
  };

  const handleOpenProject = (project: Project) => {
    onNavigate?.('kanban', project.id);
  };

  const handleDeleteProject = async (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeleteState({ id: project.id, name: project.name });
  };

  const handleRenameProject = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setRenameValue(project.name);
    setRenameState({ id: project.id, name: project.name });
  };

  const submitRename = async () => {
    if (!renameState || !renameValue.trim()) return;
    setRenaming(true);
    try {
      await projectAPI.updateProject(renameState.id, { name: renameValue.trim() });
      setRenameState(null);
      await loadProjects();
    } catch (e: any) {
      notifyError('Rename Failed', e?.body?.error || 'Could not rename project', { variant: 'center', duration: 2600 });
    } finally {
      setRenaming(false);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  };

  const isOwner = (project: Project) => {
    return project.ownerId === user?.id;
  };

  // Logged-out experience: prompt to sign in
  if (!user) {
    return (
      <div className="min-h-screen bg-bg">
        <div className="max-w-md mx-auto mt-24 px-6 text-center">
          <Folder className="w-10 h-10 text-muted mx-auto mb-4" />
          <h2 className="text-xl font-bold text-ink mb-2 font-heading">Projects</h2>
          <p className="text-muted mb-6 text-sm leading-relaxed">
            Sign in to access your project workspace and collaborate with your team.
          </p>
          <button
            onClick={() => onNavigate?.('login')}
            className="rounded-btn bg-cta px-5 py-2.5 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            Sign in
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="flex-1 min-w-0 min-h-screen">
        <div className="flex items-center justify-between border-b border-line bg-surface px-6 sm:px-8 py-5">
          <h1 className="text-xl font-bold text-ink font-heading">Projects</h1>
          <div className="flex items-center gap-3">
            <GithubBadge />
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-2 rounded-btn bg-cta px-4 py-2 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Plus className="w-4 h-4" />
              New project
            </button>
          </div>
        </div>

        <div className="max-w-7xl mx-auto px-6 sm:px-8 py-8">
          {loading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[0, 1, 2].map(i => (
                <div key={i} className="h-36 rounded-card border border-line bg-surface p-5">
                  <div className="h-9 w-9 rounded-card bg-bg animate-pulse mb-4" />
                  <div className="h-4 w-2/3 rounded bg-bg animate-pulse mb-2" />
                  <div className="h-3 w-1/3 rounded bg-bg animate-pulse" />
                </div>
              ))}
            </div>
          )}

          {!loading && projects.length === 0 && (
            <div className="text-center py-16">
              <Folder className="w-10 h-10 text-muted mx-auto mb-4" />
              <h3 className="text-ink text-base font-semibold mb-1.5 font-heading">No projects yet</h3>
              <p className="text-muted text-sm mb-6">Create a project to start organizing your work.</p>
              <button
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-2 rounded-btn bg-cta px-5 py-2.5 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Plus className="w-4 h-4" />
                Create your first project
              </button>
            </div>
          )}

          {!loading && projects.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {projects.map((project) => (
                <div
                  key={project.id}
                  className="group rounded-card border border-line bg-surface p-5 cursor-pointer duration transition-colors ease-smooth hover:bg-bg"
                  onClick={() => handleOpenProject(project)}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-card flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: project.color + '1a', border: `1px solid ${project.color}40` }}
                      >
                        <Folder className="w-4 h-4" style={{ color: project.color }} />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-ink font-semibold text-sm truncate">{project.name}</h3>
                        <p className="text-muted text-xs">{project.key}</p>
                      </div>
                    </div>

                    {isOwner(project) && (
                      <div className="flex items-center gap-0.5 opacity-0 duration transition-opacity ease-smooth group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          onClick={(e) => handleRenameProject(project, e)}
                          aria-label={`Rename ${project.name}`}
                          className="p-1 text-muted hover:text-ink focus-visible:outline-none"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          onClick={(e) => handleDeleteProject(project, e)}
                          aria-label={`Delete ${project.name}`}
                          className="p-1 text-muted hover:text-red-600 focus-visible:outline-none"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {project.description && (
                    <p className="text-muted text-sm mb-4 line-clamp-2">{project.description}</p>
                  )}

                  <div className="flex items-center justify-between text-xs text-muted mb-3">
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1">
                        <Users className="w-3 h-3" />
                        {(project._count?.members || 0) + 1}
                      </span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3" />
                        {formatDate(project.createdAt)}
                      </span>
                    </div>
                  </div>

                  <div className="text-xs text-muted">
                    {isOwner(project) ? 'You own this project' : `Owned by ${project.owner?.firstName} ${project.owner?.lastName}`}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <CreateProjectModal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onProjectCreated={handleProjectCreated}
      />

      <AnimatePresence>
        {renameState && (
          <>
            <motion.div
              className="fixed inset-0 bg-ink/20 z-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setRenameState(null)}
            />
            <motion.div
              className="fixed inset-0 z-50 flex items-center justify-center px-4"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18 }}
              onKeyDown={(e) => { if (e.key === 'Escape') setRenameState(null); if (e.key === 'Enter') submitRename(); }}
              tabIndex={-1}
            >
              <div className="w-full max-w-md rounded-card border border-line bg-surface shadow-card p-6">
                <div className="text-ink text-base font-bold mb-3 font-heading">Rename project</div>
                <input
                  type="text"
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                  maxLength={50}
                  className="w-full px-3 py-2.5 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <div className="mt-6 flex justify-end gap-3">
                  <button onClick={() => setRenameState(null)} className="rounded-btn border border-line px-4 py-2 text-sm font-medium text-ink duration transition-colors ease-smooth hover:bg-bg">Cancel</button>
                  <button
                    onClick={submitRename}
                    disabled={renaming || !renameValue.trim()}
                    className="rounded-btn bg-cta px-4 py-2 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-40"
                  >
                    {renaming ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {deleteState && (
          <>
            <motion.div
              className="fixed inset-0 bg-ink/20 z-40"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setDeleteState(null)}
            />
            <motion.div
              className="fixed inset-0 z-50 flex items-center justify-center px-4"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.18 }}
              onKeyDown={(e) => { if (e.key === 'Escape') setDeleteState(null); }}
              tabIndex={-1}
            >
              <div className="w-full max-w-md rounded-card border border-line bg-surface shadow-card p-6">
                <div className="text-ink text-base font-bold mb-1 font-heading">Delete project?</div>
                <div className="text-muted text-sm">&ldquo;{deleteState.name}&rdquo; and its data will be permanently removed. This cannot be undone.</div>
                <div className="mt-6 flex justify-end gap-3">
                  <button onClick={() => setDeleteState(null)} className="rounded-btn border border-line px-4 py-2 text-sm font-medium text-ink duration transition-colors ease-smooth hover:bg-bg">Cancel</button>
                  <button onClick={async () => {
                    if (!deleteState) return;
                    try {
                      await projectAPI.deleteProject(deleteState.id);
                      setDeleteState(null);
                      await loadProjects();
                    } catch (e: any) {
                      notifyError('Delete Failed', e?.body?.error || 'Could not delete project', { variant: 'center', duration: 2600 });
                    }
                  }} className="rounded-btn bg-red-600 px-4 py-2 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90">Delete</button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
