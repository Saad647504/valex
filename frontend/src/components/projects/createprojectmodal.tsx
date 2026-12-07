import React, { useState } from 'react';
import { X, Plus, Folder, Palette } from 'lucide-react';
import { projectAPI } from '@/lib/api';
import { useNotifications } from '@/contexts/notificationcontext';

interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProjectCreated?: () => void;
}

const PROJECT_COLORS = [
  '#3B82F6', // Blue
  '#10B981', // Green
  '#F59E0B', // Yellow
  '#EF4444', // Red
  '#8B5CF6', // Purple
  '#F97316', // Orange
  '#06B6D4', // Cyan
  '#EC4899', // Pink
];

export default function CreateProjectModal({ isOpen, onClose, onProjectCreated }: CreateProjectModalProps) {
  const [projectName, setProjectName] = useState('');
  const [projectDescription, setProjectDescription] = useState('');
  const [projectKey, setProjectKey] = useState('');
  const [projectColor, setProjectColor] = useState(PROJECT_COLORS[0]);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const { error: notifyError } = useNotifications();

  // Auto-generate project key from name
  const handleNameChange = (name: string) => {
    setProjectName(name);
    const key = name
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 10);
    setProjectKey(key);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectName.trim() || !projectKey.trim()) return;

    setLoading(true);
    try {
      await projectAPI.createProject({
        name: projectName.trim(),
        description: projectDescription.trim() || undefined,
        key: projectKey.trim(),
        color: projectColor,
      });

      setSuccess(true);
      setTimeout(() => {
        setProjectName('');
        setProjectDescription('');
        setProjectKey('');
        setProjectColor(PROJECT_COLORS[0]);
        setSuccess(false);
        onClose();
        onProjectCreated?.();
      }, 1200);

    } catch (error: any) {
      console.error('Failed to create project:', error);
      notifyError('Create Failed', error.response?.data?.error || 'Failed to create project', { variant: 'center', duration: 2600 });
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-ink/20 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-lg bg-surface border border-line rounded-card shadow-card overflow-hidden">
        <div className="flex justify-between items-center p-6 border-b border-line">
          <div className="flex items-center gap-3">
            <Plus className="w-5 h-5 text-muted" />
            <h2 className="text-lg font-bold text-ink font-heading">New project</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-btn p-1">
            <X className="w-4 h-4" />
          </button>
        </div>

        {success ? (
          <div className="p-8 text-center">
            <div className="w-14 h-14 bg-pastel-mint rounded-full flex items-center justify-center mx-auto mb-4">
              <Folder className="w-6 h-6 text-ink" />
            </div>
            <h3 className="text-base font-bold text-ink mb-1 font-heading">Project created</h3>
            <p className="text-muted text-sm">Your new project is ready to go.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">
                Project name
              </label>
              <input
                type="text"
                value={projectName}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="Enter project name"
                className="w-full px-3 py-2.5 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
                required
                maxLength={50}
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">
                Project key
              </label>
              <input
                type="text"
                value={projectKey}
                onChange={(e) => setProjectKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))}
                placeholder="AUTO-GENERATED"
                className="w-full px-3 py-2.5 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent"
                required
                maxLength={10}
              />
              <p className="text-xs text-muted mt-1.5">
                Used for task IDs (e.g., {projectKey || 'PROJ'}-1, {projectKey || 'PROJ'}-2)
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-ink mb-1.5">
                Description <span className="text-muted font-normal">(optional)</span>
              </label>
              <textarea
                value={projectDescription}
                onChange={(e) => setProjectDescription(e.target.value)}
                placeholder="What is this project about?"
                className="w-full px-3 py-2.5 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus:ring-2 focus:ring-accent resize-none"
                rows={3}
                maxLength={200}
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-sm font-medium text-ink mb-2">
                <Palette className="w-4 h-4" />
                Color
              </label>
              <div className="flex gap-2 flex-wrap">
                {PROJECT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    onClick={() => setProjectColor(color)}
                    aria-label={`Select color ${color}`}
                    className={`w-7 h-7 rounded-full duration transition-transform ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                      projectColor === color ? 'ring-2 ring-ink ring-offset-2 ring-offset-surface scale-110' : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 px-4 py-2.5 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-bg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={loading || !projectName.trim() || !projectKey.trim()}
                className="flex-1 px-4 py-2.5 rounded-btn bg-ink text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    Create project
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
