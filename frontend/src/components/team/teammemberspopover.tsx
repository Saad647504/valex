'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Users, Plus, Crown, Shield, User, Eye, MoreVertical, X, Mail, Check } from 'lucide-react';
import { teamAPI } from '@/lib/api';
import { useProjects } from '@/contexts/projectcontext';

interface Member {
  id: string;
  role: string;
  joinedAt: string;
  user: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
}

interface Invitation {
  id: string;
  email: string;
  role: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  project: {
    name: string;
    description?: string;
  };
  inviter: {
    firstName: string;
    lastName: string;
  };
}

interface TeamMembersPopoverProps {
  projectId: string;
  isOpen: boolean;
  onClose: () => void;
  position: { top: number; left: number };
}

const roleIcons = {
  OWNER: Crown,
  ADMIN: Shield,
  MEMBER: User,
  VIEWER: Eye,
};

const roleColors = {
  OWNER: 'text-desk-amber',
  ADMIN: 'text-desk-ink',
  MEMBER: 'text-desk-muted',
  VIEWER: 'text-desk-muted',
};

export default function TeamMembersPopover({
  projectId,
  isOpen,
  onClose,
  position
}: TeamMembersPopoverProps) {
  const [members, setMembers] = useState<Member[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MEMBER' | 'ADMIN' | 'VIEWER'>('MEMBER');
  const [submitting, setSubmitting] = useState(false);
  const [selectedMember, setSelectedMember] = useState<string | null>(null);
  const [newRole, setNewRole] = useState('');
  const { currentProject } = useProjects();

  useEffect(() => {
    if (isOpen && projectId) {
      loadMembers();
      loadPendingInvitations();
    }
  }, [isOpen, projectId]);

  const loadMembers = async () => {
    try {
      const response = await teamAPI.getMembers(projectId);
      setMembers(response.members || []);
    } catch (error) {
      console.error('Failed to load members:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadPendingInvitations = async () => {
    try {
      const response = await teamAPI.getPendingInvitations();
      const projectInvitations = response.invitations?.filter(
        (inv: Invitation) => inv.project.name === currentProject?.name
      ) || [];
      setInvitations(projectInvitations);
    } catch (error) {
      console.error('Failed to load invitations:', error);
    }
  };

  const sendInvitation = async () => {
    if (!inviteEmail.trim()) return;

    setSubmitting(true);
    try {
      await teamAPI.sendInvitation(projectId, {
        email: inviteEmail,
        role: inviteRole
      });

      setInviteEmail('');
      setShowInviteForm(false);
      loadPendingInvitations();
    } catch (error) {
      console.error('Failed to send invitation:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const updateMemberRole = async (memberId: string, role: string) => {
    try {
      await teamAPI.updateMemberRole(projectId, memberId, role);
      loadMembers();
      setSelectedMember(null);
      setNewRole('');
    } catch (error) {
      console.error('Failed to update member role:', error);
    }
  };

  const getRoleIcon = (role: string) => {
    const Icon = roleIcons[role as keyof typeof roleIcons] || User;
    return Icon;
  };

  const getRoleColor = (role: string) => {
    return roleColors[role as keyof typeof roleColors] || 'text-desk-muted';
  };

  const canManageMembers = (userRole: string) => {
    return userRole === 'OWNER' || userRole === 'ADMIN';
  };

  const currentUserRole = members.find(m => m.user.id === currentProject?.owner?.id)?.role ||
                          (currentProject?.owner?.id === members.find(m => m.id === 'owner')?.user.id ? 'OWNER' : '');

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
      />
      <AnimatePresence>
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.18 }}
          className="fixed z-50 w-80 bg-desk-surface border border-desk-line rounded-card shadow-card"
          style={{
            top: position.top,
            left: position.left - 320,
          }}
        >
          <div className="flex items-center justify-between p-4 border-b border-desk-line">
            <div className="flex items-center space-x-2">
              <Users className="w-4 h-4 text-desk-amber" />
              <h3 className="font-semibold text-desk-ink text-sm">Team Members</h3>
              <span className="text-xs text-desk-muted">({members.length})</span>
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              className="text-desk-muted hover:text-desk-ink duration transition-colors ease-smooth focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-desk-amber rounded-btn"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto">
            {loading ? (
              <div className="p-4 space-y-2">
                {[0, 1].map(i => <div key={i} className="h-10 rounded-btn bg-desk-bg animate-pulse" />)}
              </div>
            ) : (
              <>
                <div className="p-4 space-y-3">
                  {members.map((member) => {
                    const RoleIcon = getRoleIcon(member.role);
                    const isOwner = member.role === 'OWNER';

                    return (
                      <div key={member.id} className="flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 bg-desk-amber rounded-full flex items-center justify-center">
                            <span className="text-xs font-bold text-desk-bg">
                              {member.user.firstName[0]}{member.user.lastName[0]}
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-medium text-desk-ink">
                              {member.user.firstName} {member.user.lastName}
                            </div>
                            <div className="flex items-center space-x-1">
                              <RoleIcon className={`w-3 h-3 ${getRoleColor(member.role)}`} />
                              <span className={`text-xs ${getRoleColor(member.role)}`}>
                                {member.role}
                              </span>
                            </div>
                          </div>
                        </div>

                        {canManageMembers(currentUserRole) && !isOwner && (
                          <div className="relative">
                            {selectedMember === member.user.id ? (
                              <div className="flex items-center space-x-2">
                                <select
                                  value={newRole || member.role}
                                  onChange={(e) => setNewRole(e.target.value)}
                                  className="text-xs bg-desk-bg border border-desk-line rounded-btn px-2 py-1 text-desk-ink"
                                >
                                  <option value="ADMIN">Admin</option>
                                  <option value="MEMBER">Member</option>
                                  <option value="VIEWER">Viewer</option>
                                </select>
                                <button
                                  onClick={() => updateMemberRole(member.user.id, newRole || member.role)}
                                  aria-label="Confirm role change"
                                  className="text-desk-amber hover:opacity-80"
                                >
                                  <Check className="w-4 h-4" />
                                </button>
                                <button
                                  onClick={() => { setSelectedMember(null); setNewRole(''); }}
                                  aria-label="Cancel role change"
                                  className="text-desk-muted hover:text-desk-ink"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <button
                                onClick={() => { setSelectedMember(member.user.id); setNewRole(member.role); }}
                                aria-label={`Manage ${member.user.firstName} ${member.user.lastName}`}
                                className="text-desk-muted hover:text-desk-ink"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {invitations.length > 0 && (
                  <>
                    <div className="border-t border-desk-line px-4 py-2">
                      <h4 className="text-xs font-medium text-desk-muted uppercase tracking-wide">
                        Pending Invitations ({invitations.length})
                      </h4>
                    </div>
                    <div className="px-4 pb-4 space-y-2">
                      {invitations.map((invitation) => (
                        <div key={invitation.id} className="flex items-center justify-between">
                          <div className="flex items-center space-x-3">
                            <div className="w-8 h-8 bg-desk-bg border border-desk-line rounded-full flex items-center justify-center">
                              <Mail className="w-4 h-4 text-desk-muted" />
                            </div>
                            <div>
                              <div className="text-sm text-desk-ink">{invitation.email}</div>
                              <div className="text-xs text-desk-muted">{invitation.role}</div>
                            </div>
                          </div>
                          <div className="text-xs text-desk-muted">Pending</div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {canManageMembers(currentUserRole) && (
                  <div className="border-t border-desk-line p-4">
                    {showInviteForm ? (
                      <div className="space-y-3">
                        <input
                          type="email"
                          placeholder="Enter email address"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          className="w-full bg-desk-bg border border-desk-line rounded-btn px-3 py-2 text-desk-ink text-sm placeholder-desk-muted focus:outline-none focus:ring-2 focus:ring-desk-amber"
                        />
                        <select
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as 'MEMBER' | 'ADMIN' | 'VIEWER')}
                          className="w-full bg-desk-bg border border-desk-line rounded-btn px-3 py-2 text-desk-ink text-sm focus:outline-none focus:ring-2 focus:ring-desk-amber"
                        >
                          <option value="MEMBER">Member</option>
                          <option value="ADMIN">Admin</option>
                          <option value="VIEWER">Viewer</option>
                        </select>
                        <div className="flex space-x-2">
                          <button
                            onClick={sendInvitation}
                            disabled={submitting}
                            className="flex-1 bg-desk-amber hover:opacity-90 disabled:opacity-50 text-desk-bg px-3 py-2 rounded-btn text-sm font-semibold duration transition-opacity ease-smooth"
                          >
                            {submitting ? 'Sending...' : 'Send Invite'}
                          </button>
                          <button
                            onClick={() => { setShowInviteForm(false); setInviteEmail(''); }}
                            className="px-3 py-2 border border-desk-line text-desk-muted hover:text-desk-ink rounded-btn text-sm duration transition-colors ease-smooth"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowInviteForm(true)}
                        className="w-full flex items-center justify-center space-x-2 py-2 border border-desk-line hover:border-desk-amber text-desk-muted hover:text-desk-amber rounded-btn duration transition-colors ease-smooth"
                      >
                        <Plus className="w-4 h-4" />
                        <span className="text-sm">Invite Member</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </motion.div>
      </AnimatePresence>
    </>
  );
}
