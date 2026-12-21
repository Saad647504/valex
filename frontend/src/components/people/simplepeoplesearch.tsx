'use client';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Users, Crown, Shield, User, UserPlus, Search, Check, X, ArrowUp } from 'lucide-react';
import { userAPI, teamAPI } from '@/lib/api';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { useNotifications } from '@/contexts/notificationcontext';

interface User {
  id: string;
  username: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar?: string;
  role: 'ADMIN' | 'MANAGER' | 'MEMBER';
}

export default function SimplePeopleSearch({ 
  onBack, 
  onNavigate 
}: { 
  onBack?: () => void;
  onNavigate?: (view: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedProject, setSelectedProject] = useState('');
  const [selectedRole, setSelectedRole] = useState('MEMBER');
  const [invitedUsers, setInvitedUsers] = useState<Set<string>>(new Set());
  const [projectMembers, setProjectMembers] = useState<Set<string>>(new Set());
  const [allColleagues, setAllColleagues] = useState<Set<string>>(new Set());
  const [loadingMembers, setLoadingMembers] = useState(false);
  const { user } = useAuth();
  const { projects } = useProjects();
  const { success, error } = useNotifications();

  // Refresh component data (useful when returning from other screens)
  const refresh = () => {
    // Reload all colleagues across all projects
    loadAllColleagues();
    
    if (selectedProject) {
      loadProjectMembers(selectedProject);
    }
    if (query.trim().length >= 2) {
      searchUsers();
    }
    // Reset invited users state to reflect current reality
    setInvitedUsers(new Set());
  };

  // Auto-refresh when component becomes visible again
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        refresh();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [selectedProject, query]);

  // Load ALL colleagues across ALL projects
  const loadAllColleagues = async () => {
    if (!projects || projects.length === 0) {
      setAllColleagues(new Set());
      return;
    }

    const colleaguesSet = new Set<string>();
    
    for (const project of projects) {
      try {
        const response = await teamAPI.getMembers(project.id);
        const members = response.members || [];
        
        for (const member of members) {
          const memberUser = member.user || member;
          // Add all team members except current user
          if (memberUser.id && memberUser.id !== user?.id) {
            colleaguesSet.add(memberUser.id);
          }
        }
      } catch (error) {
        console.error(`Failed to load members for project ${project.name}:`, error);
      }
    }
    
    setAllColleagues(colleaguesSet);
  };

  // Load project members when project is selected
  const loadProjectMembers = async (projectId: string) => {
    if (!projectId) {
      setProjectMembers(new Set());
      return;
    }

    setLoadingMembers(true);
    try {
      const response = await teamAPI.getMembers(projectId);
      const memberIds = new Set<string>(response.members?.map((member: any) => member.user?.id || member.userId) || []);
      setProjectMembers(memberIds);
    } catch (error) {
      console.error('Failed to load project members:', error);
      setProjectMembers(new Set());
    } finally {
      setLoadingMembers(false);
    }
  };

  // Load all colleagues when component mounts
  useEffect(() => {
    if (projects && projects.length > 0) {
      loadAllColleagues();
    }
  }, [projects, user]);

  // Load members when project changes
  useEffect(() => {
    if (selectedProject) {
      loadProjectMembers(selectedProject);
    } else {
      setProjectMembers(new Set());
    }
  }, [selectedProject]);

  const searchUsers = async () => {
    if (query.trim().length < 2) {
      setUsers([]);
      return;
    }

    setLoading(true);
    try {
      const response = await userAPI.searchUsers(query.trim());
      // Filter out current user, ALL colleagues (across all projects), current project members, and invited users
      const filteredUsers = response.users.filter((u: User) => 
        u.id !== user?.id && 
        !allColleagues.has(u.id) && // Exclude ALL colleagues, not just current project members
        !projectMembers.has(u.id) && 
        !invitedUsers.has(u.id)
      );
      setUsers(filteredUsers);
    } catch (error) {
      console.error('Failed to search users:', error);
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  const sendInvite = async (targetUser: User) => {
    if (!selectedProject) {
      error('No Project Selected', 'Please select a project first');
      return;
    }

    try {
      await teamAPI.sendInvitation(selectedProject, {
        email: targetUser.email,
        role: selectedRole as 'MEMBER' | 'ADMIN' | 'VIEWER'
      });
      
      // Mark user as invited
      setInvitedUsers(prev => new Set(prev).add(targetUser.id));
      
      // Remove from current search results
      setUsers(prev => prev.filter(u => u.id !== targetUser.id));
      
      // Show success notification
      success('Invitation Sent!', `${targetUser.firstName} ${targetUser.lastName} has been invited to join the project`);
    } catch (err: any) {
      console.error('Failed to send invitation:', err);
      error('Invitation Failed', err.response?.data?.error || 'Failed to send invitation');
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'ADMIN': return <Crown className="w-4 h-4 text-[#6b5ca8]" />;
      case 'MANAGER': return <Shield className="w-4 h-4 text-red-600" />;
      case 'MEMBER': return <User className="w-4 h-4 text-emerald-600" />;
      default: return <User className="w-4 h-4 text-cta" />;
    }
  };

  const ownedProjects = projects.filter(project => project.owner?.id === user?.id);

  // Show colleagues link
  const ColleaguesInfo = () => (
    <div className="bg-cta/10 border border-cta/30 rounded-card p-4 mb-6">
      <div className="flex items-center gap-3 mb-2">
        <Users className="w-5 h-5 text-cta" />
        <span className="font-medium text-cta">Team Colleagues</span>
      </div>
      <p className="text-ink text-sm mb-3">
        You have <strong>{allColleagues.size}</strong> colleagues across all projects.
        People you're already working with won't appear in search results.
      </p>
      <button
        onClick={() => onNavigate && onNavigate('colleagues')}
        className="text-cta hover:opacity-80 text-sm underline"
      >
        View all colleagues →
      </button>
    </div>
  );

  return (
    <div className="min-h-screen bg-bg">
      <div className="container mx-auto px-6 py-8">
        {/* Header */}
        <div className="flex items-center justify-between mb-8">
          <div className="flex items-center gap-3">
            <Users className="w-6 h-6 text-cta" />
            <h1 className="text-2xl font-heading font-bold text-ink">Find People</h1>
          </div>
          {onBack && (
            <button
              onClick={onBack}
              className="flex items-center gap-2 text-muted hover:text-ink transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          )}
        </div>

        {/* Colleagues Info */}
        {allColleagues.size > 0 && <ColleaguesInfo />}

        {/* Project & Role Selection */}
        <div className="bg-surface border border-line rounded-card shadow-card p-6 mb-6">
          <h3 className="text-lg font-heading font-bold text-ink mb-4">Invitation Settings</h3>

          {ownedProjects.length === 0 ? (
            <div className="bg-red-500/10 border border-red-500/30 rounded-btn p-4 mb-4">
              <div className="flex items-center gap-2 text-red-600 mb-2">
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                  <path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" />
                </svg>
                <span className="font-medium">No Projects Found</span>
              </div>
              <p className="text-muted text-sm mb-3">
                You need to create a project before you can invite people. Go to the Kanban board to create your first project.
              </p>
              <button
                onClick={() => onBack && onBack()}
                className="bg-red-600 hover:opacity-90 text-white px-4 py-2 rounded-btn text-sm transition-opacity"
              >
                Go to Kanban Board
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm text-muted mb-2">Select Project *</label>
                  <select
                    value={selectedProject}
                    onChange={(e) => setSelectedProject(e.target.value)}
                    className={`w-full bg-bg border rounded-btn px-3 py-2 text-ink ${
                      !selectedProject ? 'border-amber-500' : 'border-line'
                    }`}
                  >
                    <option value="">Choose a project first...</option>
                    {ownedProjects.map(project => (
                      <option key={project.id} value={project.id}>{project.name}</option>
                    ))}
                  </select>
                  {!selectedProject && (
                    <p className="text-amber-600 text-xs mt-1">You must select a project to send invitations</p>
                  )}
                </div>
                <div>
                  <label className="block text-sm text-muted mb-2">Default Role</label>
                  <select
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                    className="w-full bg-bg border border-line rounded-btn px-3 py-2 text-ink"
                  >
                    <option value="VIEWER">Viewer</option>
                    <option value="MEMBER">Member</option>
                    <option value="ADMIN">Admin</option>
                  </select>
                </div>
              </div>

              {!selectedProject && (
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-btn p-3 mt-4">
                  <p className="text-amber-700 text-sm flex items-center gap-2">
                    <ArrowUp className="w-4 h-4 flex-shrink-0" />
                    Please select a project above before searching for people to invite
                  </p>
                </div>
              )}
            </>
          )}
        </div>

        {/* Search */}
        <div className="bg-surface border border-line rounded-card shadow-card p-6 mb-6">
          <div className="flex gap-3 mb-4">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchUsers()}
                placeholder="Search by name, username, or email..."
                className="w-full pl-10 pr-4 py-3 bg-bg border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>
            <button
              onClick={searchUsers}
              disabled={loading || query.length < 2 || !selectedProject}
              className="px-6 py-3 rounded-btn bg-cta hover:opacity-90 disabled:opacity-40 text-white font-medium transition-opacity"
            >
              {loading ? 'Searching...' : !selectedProject ? 'Select Project First' : 'Search'}
            </button>
          </div>

          {/* Results */}
          <div className="space-y-3">
            {users.map(targetUser => (
              <div key={targetUser.id} className="flex items-center justify-between p-4 bg-bg border border-line rounded-btn">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-cta flex items-center justify-center text-white font-medium">
                    {targetUser.avatar ? (
                      <img src={targetUser.avatar} alt="Avatar" className="w-10 h-10 rounded-full object-cover" />
                    ) : (
                      `${targetUser.firstName[0]}${targetUser.lastName[0]}`
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-ink font-medium">
                        {targetUser.firstName} {targetUser.lastName}
                      </span>
                      <div className="flex items-center gap-1 px-2 py-1 bg-surface border border-line rounded-full text-xs text-muted">
                        {getRoleIcon(targetUser.role)}
                        <span>{targetUser.role}</span>
                      </div>
                    </div>
                    <div className="text-sm text-muted">
                      @{targetUser.username} • {targetUser.email}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => sendInvite(targetUser)}
                  disabled={!selectedProject || invitedUsers.has(targetUser.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-btn transition-opacity font-medium ${
                    invitedUsers.has(targetUser.id)
                      ? 'bg-pastel-gray text-muted cursor-not-allowed'
                      : 'bg-cta hover:opacity-90 text-white'
                  } ${!selectedProject ? 'opacity-50' : ''}`}
                >
                  {invitedUsers.has(targetUser.id) ? (
                    <>
                      <Check className="w-4 h-4" />
                      Invited
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-4 h-4" />
                      Invite
                    </>
                  )}
                </button>
              </div>
            ))}

            {loading && (
              <div className="text-center py-8">
                <div className="animate-spin w-8 h-8 border-2 border-cta border-t-transparent rounded-full mx-auto mb-2"></div>
                <p className="text-muted">Searching...</p>
              </div>
            )}

            {!loading && users.length === 0 && query.length >= 2 && (
              <div className="text-center py-8 text-muted">
                No users found matching "{query}"
              </div>
            )}

            {query.length < 2 && (
              <div className="text-center py-8 text-muted">
                Type at least 2 characters to search for users
              </div>
            )}
          </div>
        </div>
      </div>

    </div>
  );
}