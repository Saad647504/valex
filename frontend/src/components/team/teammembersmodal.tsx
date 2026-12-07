import React, { useState, useEffect } from 'react';
import { X, Users, UserPlus, Trash2, CheckCircle, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/authcontext';
import { teamAPI } from '@/lib/api';
import { useNotifications } from '@/contexts/notificationcontext';
import { motion, AnimatePresence } from 'framer-motion';

interface TeamMember {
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

interface TeamMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  isProjectManager: boolean;
}

export default function TeamMembersModal({ isOpen, onClose, projectId, isProjectManager }: TeamMembersModalProps) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const { user } = useAuth();
  const { error: notifyError, success: notifySuccess } = useNotifications();
  const [removeState, setRemoveState] = useState<{ id: string, name: string } | null>(null);

  const loadMembers = async () => {
    if (!isOpen) return;
    setLoading(true);
    try {
      const response = await teamAPI.getMembers(projectId);
      setMembers(response.members);
    } catch (error) {
      console.error('Failed to load team members:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMembers();
  }, [isOpen, projectId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;

    setInviteLoading(true);
    try {
      await teamAPI.sendInvitation(projectId, {
        email: inviteEmail.trim(),
        role: inviteRole as 'MEMBER' | 'ADMIN' | 'VIEWER'
      });

      setInviteSent(true);
      setTimeout(() => {
        setInviteEmail('');
        setInviteRole('MEMBER');
        setInviteSent(false);
      }, 2000);

      await loadMembers();
    } catch (error: any) {
      console.error('Failed to invite member:', error);
      notifyError('Invite Failed', error.response?.data?.error || 'Failed to invite member', { variant: 'center', duration: 2600 });
    } finally {
      setInviteLoading(false);
    }
  };

  const handleRemoveMember = (memberId: string, memberName: string) => {
    setRemoveState({ id: memberId, name: memberName });
  };
  const confirmRemove = async () => {
    if (!removeState) return;
    try {
      await teamAPI.removeMember(projectId, removeState.id);
      await loadMembers();
      notifySuccess('Member Removed', `${removeState.name} removed from project`, { variant: 'center', duration: 2200 });
    } catch (error: any) {
      console.error('Failed to remove member:', error);
      notifyError('Remove Failed', error.response?.data?.error || 'Failed to remove member', { variant: 'center', duration: 2600 });
    } finally {
      setRemoveState(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-ink/20 flex items-center justify-center z-50 p-4">
      <div className="w-full max-w-2xl bg-surface border border-line rounded-card shadow-card overflow-hidden">
        <div className="flex justify-between items-center p-6 border-b border-line">
          <div className="flex items-center gap-3">
            <Users className="w-5 h-5 text-muted" />
            <h2 className="text-lg font-bold text-ink font-heading">Team members</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-ink rounded-btn p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <X className="w-4 h-4" />
          </button>
        </div>

        {isProjectManager && (
          <div className="p-6 border-b border-line bg-bg">
            <h3 className="text-ink text-sm font-semibold mb-3 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-muted" />
              Invite a member
            </h3>
            <form onSubmit={handleInvite} className="flex gap-2 flex-wrap">
              <input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="Email address"
                className="flex-1 min-w-[180px] px-3 py-2 bg-surface border border-line rounded-btn text-ink placeholder-muted text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                required
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
                className="px-3 py-2 bg-surface border border-line rounded-btn text-ink text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="MEMBER">Member</option>
                <option value="ADMIN">Admin</option>
                <option value="VIEWER">Viewer</option>
              </select>
              <button
                type="submit"
                disabled={inviteLoading}
                className="px-4 py-2 rounded-btn text-white text-sm font-semibold flex items-center gap-2 duration transition-opacity ease-smooth disabled:opacity-50 bg-ink hover:opacity-90"
              >
                {inviteLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : inviteSent ? (
                  <>
                    <CheckCircle className="w-4 h-4" />
                    Invited
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    Invite
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        <div className="p-6 max-h-96 overflow-y-auto">
          {loading ? (
            <div className="space-y-2">
              {[0, 1].map(i => (
                <div key={i} className="h-14 rounded-btn bg-bg animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="space-y-2">
              {members.map((member) => (
                <div key={member.id} className="flex items-center justify-between p-3 bg-bg rounded-btn">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-8 h-8 bg-accent rounded-full flex items-center justify-center text-ink text-xs font-bold flex-shrink-0">
                      {member.user.firstName[0]}{member.user.lastName[0]}
                    </div>
                    <div className="min-w-0">
                      <div className="text-ink text-sm font-medium truncate">
                        {member.user.firstName} {member.user.lastName}
                        {member.user.id === user?.id && <span className="text-muted font-normal ml-1.5">(You)</span>}
                      </div>
                      <div className="text-muted text-xs truncate">{member.user.email}</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-shrink-0">
                    <span className="text-xs bg-pastel-gray px-2 py-1 rounded-full text-ink font-medium">
                      {member.role.toLowerCase()}
                    </span>
                    {isProjectManager && member.role !== 'OWNER' && member.user.id !== user?.id && (
                      <button
                        onClick={() => handleRemoveMember(member.user.id, `${member.user.firstName} ${member.user.lastName}`)}
                        aria-label={`Remove ${member.user.firstName} ${member.user.lastName}`}
                        className="text-muted hover:text-red-600 p-1 rounded-btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}

              {members.length === 0 && !loading && (
                <div className="text-center py-8 text-muted text-sm">No team members yet</div>
              )}
            </div>
          )}
        </div>

        <div className="p-6 border-t border-line flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-bg"
          >
            Close
          </button>
        </div>
      </div>

      <AnimatePresence>
        {removeState && (
          <>
            <motion.div className="fixed inset-0 bg-ink/20 z-[60]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} onClick={() => setRemoveState(null)} />
            <motion.div className="fixed inset-0 z-[70] flex items-center justify-center px-4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.18 }}>
              <div className="w-full max-w-md rounded-card border border-line bg-surface shadow-card p-6">
                <div className="text-ink text-base font-bold mb-1 font-heading">Remove member?</div>
                <div className="text-muted text-sm">Are you sure you want to remove {removeState.name} from this project?</div>
                <div className="mt-6 flex justify-end gap-3">
                  <button onClick={() => setRemoveState(null)} className="px-4 py-2 rounded-btn border border-line text-ink text-sm font-medium duration transition-colors ease-smooth hover:bg-bg">Cancel</button>
                  <button onClick={confirmRemove} className="px-4 py-2 rounded-btn bg-red-600 text-white text-sm font-semibold duration transition-opacity ease-smooth hover:opacity-90">Remove</button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
