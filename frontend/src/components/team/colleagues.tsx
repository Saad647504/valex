'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Users,
  Crown,
  Shield,
  User,
  Search,
  Mail,
  Calendar,
  Building2,
  UserCheck,
  Filter,
  Grid3X3,
  List,
  UserMinus
} from 'lucide-react';
import { teamAPI, projectAPI } from '@/lib/api';
import { useAuth } from '@/contexts/authcontext';
import { useProjects } from '@/contexts/projectcontext';
import { useNotifications } from '@/contexts/notificationcontext';

interface Colleague {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar?: string;
  role: 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER';
  projects: {
    id: string;
    name: string;
    role: string;
    color: string;
  }[];
  joinedAt: string;
}

export default function Colleagues({ onBack }: { onBack?: () => void }) {
  const [colleagues, setColleagues] = useState<Colleague[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterRole, setFilterRole] = useState<'all' | 'ADMIN' | 'MEMBER' | 'VIEWER'>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const { user } = useAuth();
  const { projects } = useProjects();

  useEffect(() => {
    loadColleagues();
  }, [user, projects]);

  const loadColleagues = async () => {
    if (!user) return;

    setLoading(true);
    try {
      // Get colleagues from dedicated colleagues API
      const response = await teamAPI.getColleagues();
      const colleagueRelations = response.colleagues || [];

      // Transform colleague relations to colleagues with project information
      const colleaguesMap = new Map<string, Colleague>();

      for (const relation of colleagueRelations) {
        const colleague = relation.toUser;

        // Get all projects where both users are members
        const sharedProjects: any[] = [];

        for (const project of projects || []) {
          try {
            const response = await teamAPI.getMembers(project.id);
            const members = response.members || [];

            // Check if colleague is a member of this project
            const colleagueMember = members.find((m: any) =>
              (m.user?.id || m.id) === colleague.id
            );

            if (colleagueMember) {
              sharedProjects.push({
                id: project.id,
                name: project.name,
                role: colleagueMember.role || 'MEMBER',
                color: project.color || '#3B82F6'
              });
            }
          } catch (error) {
            console.error(`Failed to check project ${project.name} for colleague:`, error);
          }
        }

        colleaguesMap.set(colleague.id, {
          id: colleague.id,
          firstName: colleague.firstName,
          lastName: colleague.lastName,
          email: colleague.email,
          avatar: colleague.avatar,
          role: 'MEMBER', // Default role for colleagues
          projects: sharedProjects,
          joinedAt: relation.connectedAt || new Date().toISOString()
        });
      }

      setColleagues(Array.from(colleaguesMap.values()));
    } catch (error) {
      console.error('Failed to load colleagues:', error);
    } finally {
      setLoading(false);
    }
  };

  const { success, error } = useNotifications();
  const [removeState, setRemoveState] = useState<{ id: string, name: string } | null>(null);
  const handleRemoveColleague = (colleagueId: string, name?: string) => {
    setRemoveState({ id: colleagueId, name: name || 'this colleague' });
  };
  const confirmRemove = async () => {
    if (!removeState) return;
    try {
      await teamAPI.removeColleague(removeState.id);
      setColleagues(prev => prev.filter(c => c.id !== removeState.id));
      success('Removed', `${removeState.name} has been removed.`, { variant: 'center', duration: 2200 });
    } catch (e: any) {
      error('Failed', e?.response?.data?.error || 'Failed to remove colleague', { variant: 'center', duration: 2600 });
    } finally {
      setRemoveState(null);
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'ADMIN': return <Crown className="w-4 h-4 text-[#6b5ca8]" />;
      case 'MANAGER': return <Shield className="w-4 h-4 text-red-600" />;
      case 'MEMBER': return <User className="w-4 h-4 text-emerald-600" />;
      case 'VIEWER': return <User className="w-4 h-4 text-cta" />;
      default: return <User className="w-4 h-4 text-muted" />;
    }
  };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'ADMIN': return 'text-[#6b5ca8] bg-pastel-lavender/60 border-[rgba(107,92,168,0.3)]';
      case 'MANAGER': return 'text-red-600 bg-red-500/10 border-red-500/30';
      case 'MEMBER': return 'text-emerald-700 bg-emerald-500/10 border-emerald-500/30';
      case 'VIEWER': return 'text-cta bg-cta/10 border-cta/30';
      default: return 'text-muted bg-bg border-line';
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  };

  // Filter colleagues based on search and role filter
  const filteredColleagues = colleagues.filter(colleague => {
    const matchesSearch = searchQuery === '' ||
      `${colleague.firstName} ${colleague.lastName}`.toLowerCase().includes(searchQuery.toLowerCase()) ||
      colleague.email.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesRole = filterRole === 'all' || colleague.role === filterRole;

    return matchesSearch && matchesRole;
  });

  return (
    <div className="min-h-screen bg-bg">
      <div className="relative z-10">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-line bg-surface">
          <div className="flex items-center gap-3">
            <Users className="w-6 h-6 text-cta" />
            <div>
              <h1 className="text-2xl font-heading font-bold text-ink">Team Colleagues</h1>
              <p className="text-muted text-sm">
                {colleagues.length} colleagues across {projects.length} projects
              </p>
            </div>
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

        <div className="max-w-7xl mx-auto px-6 py-8">
          {/* Search and Filters */}
          <div className="flex flex-col sm:flex-row gap-4 mb-8">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search colleagues by name or email..."
                className="w-full pl-10 pr-4 py-3 bg-surface border border-line rounded-btn text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              />
            </div>

            <select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value as any)}
              className="px-4 py-3 bg-surface border border-line rounded-btn text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="all">All Roles</option>
              <option value="ADMIN">Admins</option>
              <option value="MEMBER">Members</option>
              <option value="VIEWER">Viewers</option>
            </select>

            <div className="flex bg-surface border border-line rounded-btn overflow-hidden">
              <button
                onClick={() => setViewMode('grid')}
                className={`p-3 ${viewMode === 'grid' ? 'bg-cta text-white' : 'text-muted hover:text-ink'} transition-colors`}
              >
                <Grid3X3 className="w-5 h-5" />
              </button>
              <button
                onClick={() => setViewMode('list')}
                className={`p-3 ${viewMode === 'list' ? 'bg-cta text-white' : 'text-muted hover:text-ink'} transition-colors`}
              >
                <List className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Loading State */}
          {loading && (
            <div className="flex items-center justify-center py-12">
              <div className="animate-spin w-8 h-8 border-2 border-line border-t-cta rounded-full"></div>
              <span className="ml-3 text-muted">Loading colleagues...</span>
            </div>
          )}

          {/* Empty State */}
          {!loading && colleagues.length === 0 && (
            <div className="text-center py-12">
              <Users className="w-16 h-16 text-muted mx-auto mb-4 opacity-50" />
              <h3 className="text-ink text-lg font-medium mb-2">No Colleagues Yet</h3>
              <p className="text-muted">
                Start collaborating by creating projects and inviting team members
              </p>
            </div>
          )}

          {/* No Results */}
          {!loading && colleagues.length > 0 && filteredColleagues.length === 0 && (
            <div className="text-center py-12">
              <Search className="w-16 h-16 text-muted mx-auto mb-4 opacity-50" />
              <h3 className="text-ink text-lg font-medium mb-2">No Results Found</h3>
              <p className="text-muted">
                Try adjusting your search or filter criteria
              </p>
            </div>
          )}

          {/* Colleagues Grid/List */}
          {!loading && filteredColleagues.length > 0 && (
            <div className={viewMode === 'grid'
              ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6'
              : 'space-y-4'
            }>
              {filteredColleagues.map((colleague) => (
                <motion.div
                  key={colleague.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`group bg-surface border border-line rounded-card shadow-card p-6 hover:bg-bg transition-all ${
                    viewMode === 'list' ? 'flex items-center gap-6' : ''
                  }`}
                >
                  {/* Avatar and Basic Info */}
                  <div className={`flex items-center gap-4 ${viewMode === 'list' ? 'flex-shrink-0' : 'mb-4'}`}>
                    <div className="w-12 h-12 rounded-full bg-cta flex items-center justify-center text-white font-medium">
                      {colleague.avatar ? (
                        <img src={colleague.avatar} alt="Avatar" className="w-12 h-12 rounded-full object-cover" />
                      ) : (
                        `${colleague.firstName[0]}${colleague.lastName[0]}`
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-ink font-medium">
                          {colleague.firstName} {colleague.lastName}
                        </h3>
                        <span title="Colleague">
                          <UserCheck className="w-4 h-4 text-emerald-600" />
                        </span>
                      </div>
                      <p className="text-muted text-sm">{colleague.email}</p>
                    </div>
                  </div>

                  {/* Projects */}
                  <div className="flex-1">
                    <div className="mb-3">
                      <h4 className="text-sm font-medium text-muted mb-2">
                        Projects ({colleague.projects.length})
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {colleague.projects.map((project, index) => (
                          <div
                            key={project.id}
                            className="flex items-center gap-2 px-3 py-1 bg-bg border border-line rounded-full text-sm"
                          >
                            <div
                              className="w-2 h-2 rounded-full"
                              style={{ backgroundColor: project.color }}
                            />
                            <span className="text-ink">{project.name}</span>
                            <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border ${getRoleColor(project.role)}`}>
                              {getRoleIcon(project.role)}
                              <span>{project.role}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Member Since and Actions */}
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs text-muted">
                        <Calendar className="w-3 h-3" />
                        <span>Colleague since {formatDate(colleague.joinedAt)}</span>
                      </div>

                      <button
                        onClick={() => handleRemoveColleague(colleague.id, `${colleague.firstName} ${colleague.lastName}`)}
                        className="text-red-600 hover:opacity-80 opacity-0 group-hover:opacity-100 transition-opacity"
                        title="Remove colleague connection"
                      >
                        <UserMinus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>
      <AnimatePresence>
        {removeState && (
          <>
            <motion.div className="fixed inset-0 bg-ink/20 z-40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setRemoveState(null)} />
            <motion.div className="fixed inset-0 z-50 flex items-center justify-center px-4" initial={{ opacity: 0, y: 10, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, scale: 0.98 }}>
              <div className="w-full max-w-md rounded-card border border-line bg-surface shadow-card p-6">
                <div className="text-ink text-lg font-heading font-bold mb-1">Remove Colleague?</div>
                <div className="text-muted text-sm">Are you sure you want to remove {removeState.name}? This will break your professional connection.</div>
                <div className="mt-6 flex justify-end gap-3">
                  <button onClick={() => setRemoveState(null)} className="px-4 py-2 rounded-btn border border-line hover:bg-bg text-ink">Cancel</button>
                  <button onClick={confirmRemove} className="px-4 py-2 rounded-btn bg-red-600 hover:opacity-90 text-white">Remove</button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
