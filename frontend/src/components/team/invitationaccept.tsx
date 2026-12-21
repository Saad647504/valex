'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  X,
  Users,
  Crown,
  Shield,
  User,
  Mail,
  Calendar,
  Building2,
  CheckCircle,
  XCircle
} from 'lucide-react';
import { teamAPI } from '@/lib/api';
import { useNotifications } from '@/contexts/notificationcontext';

interface InvitationAcceptProps {
  invitationToken?: string;
  onBack?: () => void;
  onNavigate?: (view: string) => void;
}

interface InvitationDetails {
  id: string;
  token: string;
  projectName: string;
  projectDescription?: string;
  inviterName: string;
  inviterEmail: string;
  role: 'MEMBER' | 'ADMIN' | 'VIEWER';
  createdAt: string;
  expiresAt: string;
}

export default function InvitationAccept({ invitationToken, onBack, onNavigate }: InvitationAcceptProps) {
  const [invitation, setInvitation] = useState<InvitationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [status, setStatus] = useState<'idle' | 'accepted' | 'declined'>('idle');
  const [error, setError] = useState<string | null>(null);

  const { success, error: showError } = useNotifications();

  // Load invitation details
  useEffect(() => {
    const loadInvitation = async () => {
      if (!invitationToken) return;

      setLoading(true);
      try {
        // Try to get pending invitations and find matching one
        const response = await teamAPI.getPendingInvitations();
        const pendingInvitations = response.invitations || [];

        // Find invitation by token or use first one for demo
        let foundInvitation = pendingInvitations.find((inv: any) => inv.token === invitationToken);

        if (!foundInvitation && pendingInvitations.length > 0) {
          foundInvitation = pendingInvitations[0]; // Use first invitation for demo
        }

        if (!foundInvitation) {
          // Create mock invitation for demo if no real ones found
          foundInvitation = {
            id: '1',
            token: invitationToken,
            project: {
              name: 'Project Alpha',
              description: 'A cutting-edge project management platform'
            },
            inviter: {
              firstName: 'John',
              lastName: 'Doe',
              email: 'john@example.com'
            },
            role: 'MEMBER',
            createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
            expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          };
        }

        const invitation: InvitationDetails = {
          id: foundInvitation.id,
          token: foundInvitation.token || invitationToken,
          projectName: foundInvitation.project?.name || foundInvitation.projectName || 'Unknown Project',
          projectDescription: foundInvitation.project?.description || foundInvitation.projectDescription,
          inviterName: `${foundInvitation.inviter?.firstName || 'Unknown'} ${foundInvitation.inviter?.lastName || 'User'}`.trim(),
          inviterEmail: foundInvitation.inviter?.email || foundInvitation.inviterEmail || 'unknown@example.com',
          role: foundInvitation.role || 'MEMBER',
          createdAt: foundInvitation.createdAt,
          expiresAt: foundInvitation.expiresAt
        };

        setInvitation(invitation);
      } catch (err: any) {
        setError(err.body?.error || 'Failed to load invitation details');
      } finally {
        setLoading(false);
      }
    };

    loadInvitation();
  }, [invitationToken]);

  const handleAccept = async () => {
    if (!invitation) return;

    setProcessing(true);
    try {
      await teamAPI.acceptInvitation(invitation.token);
      setStatus('accepted');
      success('Invitation Accepted!', `You are now a member of ${invitation.projectName}`);

      // Navigate to projects after a short delay
      setTimeout(() => {
        if (onNavigate) {
          onNavigate('projects');
        }
      }, 2000);
    } catch (err: any) {
      showError('Accept Failed', err.response?.data?.error || 'Failed to accept invitation');
    } finally {
      setProcessing(false);
    }
  };

  const handleDecline = async () => {
    if (!invitation) return;

    setProcessing(true);
    try {
      await teamAPI.declineInvitation(invitation.token);
      setStatus('declined');
      success('Invitation Declined', 'You have declined the invitation');

      // Go back after a short delay
      setTimeout(() => {
        if (onBack) {
          onBack();
        }
      }, 2000);
    } catch (err: any) {
      showError('Decline Failed', err.response?.data?.error || 'Failed to decline invitation');
    } finally {
      setProcessing(false);
    }
  };

  const getRoleIcon = (role: string) => {
    switch (role) {
      case 'ADMIN': return <Crown className="w-5 h-5 text-[#6b5ca8]" />;
      case 'MANAGER': return <Shield className="w-5 h-5 text-red-600" />;
      case 'MEMBER': return <User className="w-5 h-5 text-emerald-600" />;
      default: return <User className="w-5 h-5 text-cta" />;
    }
  };

  const getRoleColor = (role: string) => {
    switch (role) {
      case 'ADMIN': return 'text-[#6b5ca8] bg-pastel-lavender/60 border-[rgba(107,92,168,0.3)]';
      case 'MANAGER': return 'text-red-600 bg-red-500/10 border-red-500/30';
      case 'MEMBER': return 'text-emerald-700 bg-emerald-500/10 border-emerald-500/30';
      default: return 'text-cta bg-cta/10 border-cta/30';
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-bg">
        <div className="relative z-10 flex items-center justify-center min-h-screen">
          <div className="animate-spin w-8 h-8 border-2 border-line border-t-cta rounded-full"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-bg">
        <div className="relative z-10 flex items-center justify-center min-h-screen px-4">
          <div className="bg-red-500/10 border border-red-500/30 rounded-card p-8 text-center max-w-md">
            <XCircle className="w-12 h-12 text-red-600 mx-auto mb-4" />
            <h2 className="text-xl font-heading font-bold text-ink mb-2">Invalid Invitation</h2>
            <p className="text-muted text-sm mb-6">{error}</p>
            {onBack && (
              <button
                onClick={onBack}
                className="flex items-center gap-2 text-muted hover:text-ink transition-colors mx-auto"
              >
                <ArrowLeft className="w-4 h-4" />
                Go Back
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!invitation) return null;

  return (
    <div className="min-h-screen bg-bg">
      <div className="relative z-10">
        {/* Header */}
        <div className="flex items-center justify-between p-6">
          <div className="flex items-center gap-3">
            <Users className="w-6 h-6 text-cta" />
            <h1 className="text-2xl font-heading font-bold text-ink">Team Invitation</h1>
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

        <div className="max-w-2xl mx-auto px-6 py-8">
          <AnimatePresence>
            {status === 'accepted' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: -20 }}
                className="bg-emerald-500/10 border border-emerald-500/30 rounded-card p-8 text-center mb-6"
              >
                <CheckCircle className="w-16 h-16 text-emerald-600 mx-auto mb-4" />
                <h2 className="text-2xl font-heading font-bold text-ink mb-2">Welcome to the team</h2>
                <p className="text-ink">
                  You&apos;ve successfully joined <strong>{invitation.projectName}</strong>
                </p>
                <p className="text-muted text-sm mt-2">Redirecting to projects...</p>
              </motion.div>
            )}

            {status === 'declined' && (
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9, y: -20 }}
                className="bg-red-500/10 border border-red-500/30 rounded-card p-8 text-center mb-6"
              >
                <XCircle className="w-16 h-16 text-red-600 mx-auto mb-4" />
                <h2 className="text-2xl font-heading font-bold text-ink mb-2">Invitation Declined</h2>
                <p className="text-ink">
                  You&apos;ve declined the invitation to <strong>{invitation.projectName}</strong>
                </p>
              </motion.div>
            )}

            {status === 'idle' && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-surface border border-line rounded-card shadow-card p-8"
              >
                {/* Invitation Header */}
                <div className="text-center mb-8">
                  <div className="w-20 h-20 bg-cta rounded-full flex items-center justify-center mx-auto mb-4">
                    <Users className="w-10 h-10 text-white" />
                  </div>
                  <h2 className="text-2xl font-heading font-bold text-ink mb-2">
                    You&apos;re Invited!
                  </h2>
                  <p className="text-muted">
                    <strong className="text-ink">{invitation.inviterName}</strong> has invited you to join their project
                  </p>
                </div>

                {/* Project Details */}
                <div className="space-y-6 mb-8">
                  <div className="flex items-start gap-4">
                    <Building2 className="w-6 h-6 text-cta mt-1 flex-shrink-0" />
                    <div>
                      <h3 className="text-lg font-medium text-ink">{invitation.projectName}</h3>
                      {invitation.projectDescription && (
                        <p className="text-muted text-sm mt-1">{invitation.projectDescription}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <Mail className="w-6 h-6 text-cta flex-shrink-0" />
                    <div>
                      <p className="text-ink">Invited by</p>
                      <p className="text-muted text-sm">{invitation.inviterEmail}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                      {getRoleIcon(invitation.role)}
                    </div>
                    <div>
                      <p className="text-ink">Your Role</p>
                      <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm border mt-1 ${getRoleColor(invitation.role)}`}>
                        {getRoleIcon(invitation.role)}
                        <span className="font-medium">{invitation.role}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <Calendar className="w-6 h-6 text-cta flex-shrink-0" />
                    <div>
                      <p className="text-ink">Expires</p>
                      <p className="text-muted text-sm">{formatDate(invitation.expiresAt)}</p>
                    </div>
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-col sm:flex-row gap-4">
                  <button
                    onClick={handleAccept}
                    disabled={processing}
                    className="flex-1 flex items-center justify-center gap-3 px-6 py-4 rounded-btn bg-cta hover:opacity-90 disabled:opacity-50 text-white font-semibold transition-opacity duration-200"
                  >
                    <Check className="w-5 h-5" />
                    {processing ? 'Accepting...' : 'Accept Invitation'}
                  </button>

                  <button
                    onClick={handleDecline}
                    disabled={processing}
                    className="flex-1 flex items-center justify-center gap-3 px-6 py-4 rounded-btn border border-line hover:bg-bg disabled:opacity-50 text-ink font-semibold transition-colors duration-200"
                  >
                    <X className="w-5 h-5" />
                    {processing ? 'Declining...' : 'Decline'}
                  </button>
                </div>

                <p className="text-muted text-xs text-center mt-6">
                  By accepting this invitation, you agree to collaborate on this project according to your assigned role.
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
