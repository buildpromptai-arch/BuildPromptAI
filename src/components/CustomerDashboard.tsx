import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Bell,
  CheckCircle2,
  Coins,
  CreditCard,
  ExternalLink,
  FolderKanban,
  Infinity as InfinityIcon,
  LifeBuoy,
  Lock,
  Mail,
  MessageSquare,
  Monitor,
  Moon,
  Plus,
  Search,
  Send,
  Shield,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, formatExactTimestamp, formatRelativeTime, uploadFileRequest } from '../lib/api.ts';
import type {
  AnnouncementItem,
  BootstrapInfo,
  CreditTransaction,
  NotificationItem,
  ProjectSummary,
  SupportTicket,
  ThemePreference,
  UserProfileData,
} from '../types.ts';

interface CustomerDashboardProps {
  activeSection:
    | 'dashboard'
    | 'projects'
    | 'active'
    | 'completed'
    | 'pricing'
    | 'credits'
    | 'billing'
    | 'settings'
    | 'support';
  user: UserProfileData;
  bootstrap: BootstrapInfo;
  projects: ProjectSummary[];
  notifications: NotificationItem[];
  announcements: AnnouncementItem[];
  onRefreshUser: () => Promise<void>;
  onOpenProject: (projectId: string) => void;
  onNavigate: (tab: string) => void;
  onThemeChange: (theme: ThemePreference) => void;
  onLogout: () => Promise<void>;
}

export function CustomerDashboard({
  activeSection,
  user,
  bootstrap,
  projects,
  notifications,
  announcements,
  onRefreshUser,
  onOpenProject,
  onNavigate,
  onThemeChange,
  onLogout,
}: CustomerDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  // Billing & Credits state
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [stripeConfigured, setStripeConfigured] = useState(bootstrap.stripeConfigured);
  const [billingMsg, setBillingMsg] = useState('');
  const [billingErr, setBillingErr] = useState('');

  // Settings state
  const [settingsTab, setSettingsTab] = useState<
    'account' | 'appearance' | 'notifications' | 'privacy' | 'customization'
  >('account');
  const [username, setUsername] = useState(user.username);
  const [displayName, setDisplayName] = useState(user.display_name);
  const [bio, setBio] = useState(user.bio || '');
  const [company, setCompany] = useState(user.company || '');
  const [settingsMsg, setSettingsMsg] = useState('');
  const [settingsErr, setSettingsErr] = useState('');
  const [verifyTokenInput, setVerifyTokenInput] = useState('');
  const [previewVerifyToken, setPreviewVerifyToken] = useState('');
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailChangeCode, setEmailChangeCode] = useState('');
  const [previewEmailCode, setPreviewEmailCode] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [sessions, setSessions] = useState<
    Array<{ token_hash: string; user_agent: string; ip_address: string; created_at: string; isCurrent: boolean }>
  >([]);
  const [showProUpgradeModal, setShowProUpgradeModal] = useState(false);

  // Support state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState('General');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  const loadBilling = useCallback(async () => {
    try {
      const data = await apiRequest<{
        transactions: CreditTransaction[];
        stripeConfigured: boolean;
      }>('/api/billing/overview');
      setTransactions(data.transactions);
      setStripeConfigured(data.stripeConfigured);
    } catch {
      // ignore
    }
  }, []);

  const loadSessions = useCallback(async () => {
    try {
      const data = await apiRequest<{
        sessions: Array<{
          token_hash: string;
          user_agent: string;
          ip_address: string;
          created_at: string;
          isCurrent: boolean;
        }>;
      }>('/api/account/sessions');
      setSessions(data.sessions);
    } catch {
      // ignore
    }
  }, []);

  const loadTickets = useCallback(async () => {
    try {
      const data = await apiRequest<{ tickets: SupportTicket[] }>('/api/account/support/tickets');
      setTickets(data.tickets);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (activeSection === 'credits' || activeSection === 'billing' || activeSection === 'pricing') {
      void loadBilling();
    }
    if (activeSection === 'settings') {
      void loadSessions();
    }
    if (activeSection === 'support') {
      void loadTickets();
    }
  }, [activeSection, loadBilling, loadSessions, loadTickets]);

  useEffect(() => {
    setUsername(user.username);
    setDisplayName(user.display_name);
    setBio(user.bio || '');
    setCompany(user.company || '');
  }, [user]);

  const activeProjects = projects.filter(
    (p) => !['Published', 'Completed', 'Cancelled'].includes(p.status)
  );
  const completedProjects = projects.filter((p) => ['Published', 'Completed'].includes(p.status));

  const isProEligible =
    user.role === 'owner' ||
    ((user.subscription_plan === 'pro' || user.subscription_plan === 'business') &&
      (user.subscription_status === 'active' || user.subscription_status === 'trialing'));

  // Checkout handlers
  const handleStartSubscription = async (plan: 'pro' | 'business') => {
    setBillingErr('');
    setBillingMsg('');
    try {
      const res = await apiRequest<{ url: string }>('/api/billing/checkout-subscription', {
        method: 'POST',
        body: JSON.stringify({ plan }),
      });
      if (res.url) {
        window.location.assign(res.url);
      }
    } catch (err) {
      setBillingErr(err instanceof Error ? err.message : 'Unable to launch checkout.');
    }
  };

  const handleBuyCredits = async (packKey: 'small' | 'medium' | 'large') => {
    setBillingErr('');
    setBillingMsg('');
    try {
      const res = await apiRequest<{ url: string }>('/api/billing/checkout-credits', {
        method: 'POST',
        body: JSON.stringify({ packKey }),
      });
      if (res.url) {
        window.location.assign(res.url);
      }
    } catch (err) {
      setBillingErr(err instanceof Error ? err.message : 'Unable to launch credit purchase.');
    }
  };

  const handleOpenBillingPortal = async () => {
    setBillingErr('');
    try {
      const res = await apiRequest<{ url: string }>('/api/billing/portal', { method: 'POST' });
      if (res.url) {
        window.location.assign(res.url);
      }
    } catch (err) {
      setBillingErr(err instanceof Error ? err.message : 'Unable to open Stripe Billing Portal.');
    }
  };

  // Settings Handlers
  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsErr('');
    setSettingsMsg('');
    try {
      await apiRequest('/api/account/profile', {
        method: 'PATCH',
        body: JSON.stringify({ username, displayName, bio, company }),
      });
      await onRefreshUser();
      setSettingsMsg('Account profile saved.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Unable to update profile.');
    }
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSettingsErr('');
    try {
      await uploadFileRequest('/api/account/avatar', file, 'avatar');
      await onRefreshUser();
      setSettingsMsg('Profile picture updated.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to upload profile picture.');
    }
  };

  const handleResendVerification = async () => {
    setSettingsErr('');
    setSettingsMsg('');
    try {
      const res = await apiRequest<{ emailSent: boolean; previewVerificationToken?: string }>(
        '/api/auth/resend-verification',
        { method: 'POST' }
      );
      if (res.previewVerificationToken) {
        setPreviewVerifyToken(res.previewVerificationToken);
        setVerifyTokenInput(res.previewVerificationToken);
        setSettingsMsg('Verification token generated (SMTP not configured on server).');
      } else {
        setSettingsMsg('Verification email sent.');
      }
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Unable to send verification.');
    }
  };

  const handleVerifyEmailCode = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsErr('');
    try {
      await apiRequest('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyTokenInput }),
      });
      await onRefreshUser();
      setPreviewVerifyToken('');
      setVerifyTokenInput('');
      setSettingsMsg('Email address verified!');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleRequestEmailChange = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsErr('');
    try {
      const res = await apiRequest<{ emailSent: boolean; previewCode?: string }>(
        '/api/account/request-email-change',
        { method: 'POST', body: JSON.stringify({ newEmail: newEmailInput }) }
      );
      if (res.previewCode) {
        setPreviewEmailCode(res.previewCode);
        setEmailChangeCode(res.previewCode);
      }
      await onRefreshUser();
      setSettingsMsg('Email verification code generated for your new address.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Unable to request email change.');
    }
  };

  const handleConfirmEmailChange = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsErr('');
    try {
      await apiRequest('/api/account/confirm-email-change', {
        method: 'POST',
        body: JSON.stringify({ code: emailChangeCode }),
      });
      setNewEmailInput('');
      setEmailChangeCode('');
      setPreviewEmailCode('');
      await onRefreshUser();
      setSettingsMsg('Email address updated and verified.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Invalid verification code.');
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsErr('');
    try {
      await apiRequest('/api/account/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setSettingsMsg('Password updated.');
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Failed to change password.');
    }
  };

  const handleToggleNotification = async (
    key: 'notifyProgress' | 'notifyMessages' | 'notifyPublished' | 'notifyBilling',
    nextVal: boolean
  ) => {
    await apiRequest('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify({ [key]: nextVal }),
    });
    await onRefreshUser();
  };

  const handleToggleWatermark = async (nextDisable: boolean) => {
    if (!isProEligible) {
      setShowProUpgradeModal(true);
      return;
    }
    setSettingsErr('');
    try {
      await apiRequest('/api/account/customization', {
        method: 'PATCH',
        body: JSON.stringify({ disableWatermark: nextDisable }),
      });
      await onRefreshUser();
      setSettingsMsg(
        nextDisable ? 'BuildPromptAI watermark disabled for supported websites.' : 'Watermark re-enabled.'
      );
    } catch (err) {
      const apiErr = err as Error & { code?: string };
      if (apiErr.code === 'PRO_REQUIRED') {
        setShowProUpgradeModal(true);
      } else {
        setSettingsErr(apiErr.message);
      }
    }
  };

  const handleRevokeSession = async (tokenHash: string) => {
    await apiRequest(`/api/account/sessions/${tokenHash}`, { method: 'DELETE' });
    await loadSessions();
  };

  const handleDeleteAccount = async () => {
    setSettingsErr('');
    try {
      await apiRequest('/api/account', { method: 'DELETE' });
      await onLogout();
    } catch (err) {
      setSettingsErr(err instanceof Error ? err.message : 'Unable to delete account.');
    }
  };

  // Support Handlers
  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/account/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: ticketSubject,
          category: ticketCategory,
          message: ticketMessage,
        }),
      });
      setTicketSubject('');
      setTicketMessage('');
      await loadTickets();
    } catch {
      // ignore
    }
  };

  const handleReplyTicket = async (ticketId: string) => {
    const content = (ticketReplies[ticketId] || '').trim();
    if (!content) return;
    await apiRequest(`/api/account/support/tickets/${ticketId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    setTicketReplies((prev) => ({ ...prev, [ticketId]: '' }));
    await loadTickets();
  };

  // RENDER SECTIONS
  if (activeSection === 'dashboard') {
    return (
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Welcome back, {user.display_name || user.username}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Plan: {user.subscription_plan.toUpperCase()} · {user.email}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 self-start"
          >
            <Plus className="h-4 w-4" />
            <span>New Website</span>
          </button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Available Credits</p>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {user.credit_is_infinite === 1 ? (
                <span className="inline-flex items-center gap-1.5 text-violet-500">
                  <InfinityIcon className="h-6 w-6" /> Unlimited
                </span>
              ) : (
                user.credit_balance
              )}
            </p>
          </div>
          <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Active Builds</p>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {activeProjects.length}
            </p>
          </div>
          <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Completed Websites</p>
            <p className="mt-2 font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {completedProjects.length}
            </p>
          </div>
          <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
            <p className="text-xs text-slate-500 dark:text-slate-400">Current Plan</p>
            <p className="mt-2 font-display text-2xl font-bold text-blue-600 dark:text-blue-400 uppercase">
              {user.subscription_plan}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-7 bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Active &amp; Recent Projects
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('projects')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                All projects
              </button>
            </div>
            {projects.length === 0 ? (
              <div className="py-10 text-center space-y-3">
                <FolderKanban className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No projects submitted yet. Describe your dream website to start your first build.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                >
                  Submit Build Request
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {projects.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenProject(p.id)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50 dark:hover:bg-[#1B1F2B] px-2 -mx-2 rounded-xl transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                        {p.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {p.project_code} · {p.status} · {p.progress_percent}%
                      </p>
                    </div>
                    <span className="text-xs font-medium text-blue-600 dark:text-blue-400 shrink-0">
                      Open
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="lg:col-span-5 bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Recent Activity &amp; Announcements
            </h2>
            {announcements.slice(0, 2).map((a) => (
              <div
                key={a.id}
                className="p-3.5 rounded-xl bg-blue-500/5 border border-blue-500/20 text-xs space-y-1"
              >
                <p className="font-semibold text-slate-900 dark:text-white">{a.title}</p>
                <p className="text-slate-600 dark:text-slate-300">{a.content}</p>
              </div>
            ))}
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.slice(0, 5).map((n) => (
                <div key={n.id} className="py-2.5 text-xs space-y-0.5">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">{n.title}</p>
                  <p className="text-slate-500 dark:text-slate-400">{n.body}</p>
                  <p className="text-[11px] text-slate-400 font-mono">{formatRelativeTime(n.created_at)}</p>
                </div>
              ))}
              {notifications.length === 0 && (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No recent activity notifications yet.
                </p>
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (activeSection === 'projects' || activeSection === 'active' || activeSection === 'completed') {
    const baseList =
      activeSection === 'active'
        ? activeProjects
        : activeSection === 'completed'
          ? completedProjects
          : projects;

    const filtered = baseList.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          p.name.toLowerCase().includes(q) ||
          p.project_code.toLowerCase().includes(q) ||
          p.status.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              {activeSection === 'active'
                ? 'Active Builds'
                : activeSection === 'completed'
                  ? 'Completed Websites'
                  : 'My Projects'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Track live progress, reopen project chats, and access published websites.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2 self-start whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New Website</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects by name or code..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-4 py-2.5 rounded-xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 text-sm"
          >
            <option value="all">All statuses</option>
            <option value="New Request">New Request</option>
            <option value="Reviewing">Reviewing</option>
            <option value="In Progress">In Progress</option>
            <option value="Waiting for Customer">Waiting for Customer</option>
            <option value="Testing">Testing</option>
            <option value="Ready to Publish">Ready to Publish</option>
            <option value="Published">Published</option>
            <option value="Completed">Completed</option>
            <option value="Cancelled">Cancelled</option>
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="p-12 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <FolderKanban className="h-10 w-10 text-slate-400 mx-auto" />
            <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              No projects match your view
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Submit a new build request and watch BuildPromptAI build your website live.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold"
            >
              Submit Build Request
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filtered.map((p) => (
              <div
                key={p.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {p.name}
                    </h3>
                    {(p.unread_by_customer || 0) > 0 && (
                      <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                        {p.unread_by_customer} unread
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {p.project_code} · {p.status} · Created {formatRelativeTime(p.created_at)}
                  </p>
                  <div className="pt-1">
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-1 tabular-nums">
                      <span>{p.latest_progress_message}</span>
                      <span className="font-mono font-semibold ml-2">{p.progress_percent}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-600 to-violet-600"
                        style={{ width: `${p.progress_percent}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onOpenProject(p.id)}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Open Progress &amp; Chat</span>
                  </button>
                  {p.published_url && (
                    <a
                      href={p.published_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-blue-600 dark:text-blue-400 inline-flex items-center gap-1.5"
                    >
                      <span>Open Website</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (activeSection === 'pricing' || activeSection === 'credits' || activeSection === 'billing') {
    const plans = bootstrap.pricing.plans;
    const packs = bootstrap.pricing.creditPacks;

    return (
      <div className="space-y-8">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Plans, Credits &amp; Billing
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Current plan: <strong className="uppercase">{user.subscription_plan}</strong> ({user.subscription_status}) · Balance:{' '}
            <strong className="font-mono tabular-nums">
              {user.credit_is_infinite === 1 ? '∞ Unlimited' : `${user.credit_balance} credits`}
            </strong>
          </p>
        </div>

        {!stripeConfigured && (
          <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-700 dark:text-amber-300">
            Stripe Checkout requires <code className="font-mono">STRIPE_SECRET_KEY</code> and{' '}
            <code className="font-mono">STRIPE_WEBHOOK_SECRET</code> in server environment variables. No fake payments are simulated—subscription upgrades activate strictly after verified Stripe webhooks.
          </div>
        )}
        {billingErr && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-500">
            {billingErr}
          </div>
        )}
        {billingMsg && (
          <div className="p-4 rounded-xl bg-blue-500/10 border border-blue-500/30 text-sm text-blue-500">
            {billingMsg}
          </div>
        )}

        {/* Subscription Plans */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">FREE</p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                ${plans.free.price}
                <span className="text-sm font-normal text-slate-400">/month</span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                For individuals testing their first website idea.
              </p>
              <ul className="space-y-2 pt-2 text-sm text-slate-600 dark:text-slate-300">
                <li>· {plans.free.credits} monthly credits</li>
                <li>· Up to {plans.free.maxActive} active projects</li>
                <li>· Standard project delivery</li>
                <li>· Includes BuildPromptAI watermark</li>
                <li>· Basic support</li>
              </ul>
            </div>
            <button
              type="button"
              disabled
              className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-500"
            >
              {user.subscription_plan === 'free' ? 'Current Plan' : 'Included Free Tier'}
            </button>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border-2 border-blue-600 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">PRO</p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                ${plans.pro.price}
                <span className="text-sm font-normal text-slate-400">/month</span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                For creators launching commercial websites without watermarks.
              </p>
              <ul className="space-y-2 pt-2 text-sm text-slate-600 dark:text-slate-300">
                <li>· {plans.pro.credits} monthly credits</li>
                <li>· Up to {plans.pro.maxActive} active projects</li>
                <li>· Priority project queue</li>
                <li>· BuildPromptAI watermark removal</li>
                <li>· Premium project customization &amp; faster support</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => handleStartSubscription('pro')}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-sm font-semibold"
            >
              {user.subscription_plan === 'pro' ? 'Current Plan (Pro)' : 'Upgrade to Pro'}
            </button>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold text-violet-600 dark:text-violet-400">BUSINESS</p>
              <p className="font-display text-3xl font-bold text-slate-900 dark:text-white tabular-nums">
                ${plans.business.price}
                <span className="text-sm font-normal text-slate-400">/month</span>
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                For agencies and teams running multiple parallel builds.
              </p>
              <ul className="space-y-2 pt-2 text-sm text-slate-600 dark:text-slate-300">
                <li>· {plans.business.credits} monthly credits</li>
                <li>· Up to {plans.business.maxActive} simultaneous projects</li>
                <li>· Priority service &amp; dedicated business support</li>
                <li>· Watermark removal &amp; advanced branding</li>
                <li>· Expanded project asset storage</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => handleStartSubscription('business')}
              className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90"
            >
              {user.subscription_plan === 'business' ? 'Current Plan (Business)' : 'Upgrade to Business'}
            </button>
          </div>
        </section>

        {/* Credit Packs + Manage Subscription */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Purchase Credit Packs
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {(['small', 'medium', 'large'] as const).map((k) => (
                <div
                  key={k}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 space-y-3"
                >
                  <div>
                    <p className="font-mono text-lg font-bold text-slate-900 dark:text-white tabular-nums">
                      {packs[k].credits} Credits
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      ${packs[k].price} one-time
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleBuyCredits(k)}
                    className="w-full py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                  >
                    Buy Pack
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-4 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Billing Management
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Manage payment methods, download invoices, or cancel your subscription through the verified Stripe Billing Portal.
            </p>
            <button
              type="button"
              onClick={handleOpenBillingPortal}
              className="w-full py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1B1F2B] text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <CreditCard className="h-4 w-4" />
              <span>Open Billing Portal</span>
            </button>
          </div>
        </section>

        {/* Transaction History */}
        <section className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
            Credit Transaction History
          </h2>
          {transactions.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">No credit transactions recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                    <th className="py-2.5 pr-4 font-medium">Date</th>
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Description</th>
                    <th className="py-2.5 pr-4 font-medium text-right">Amount</th>
                    <th className="py-2.5 font-medium text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 pr-4 text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                        {formatExactTimestamp(tx.created_at)}
                      </td>
                      <td className="py-3 pr-4 text-xs font-mono uppercase text-slate-600 dark:text-slate-300">
                        {tx.type.replace('_', ' ')}
                      </td>
                      <td className="py-3 pr-4 text-slate-700 dark:text-slate-200">{tx.description}</td>
                      <td
                        className={`py-3 pr-4 text-right font-mono font-semibold tabular-nums ${
                          tx.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                      </td>
                      <td className="py-3 text-right font-mono tabular-nums text-slate-500">
                        {tx.balance_after}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  if (activeSection === 'settings') {
    return (
      <div className="space-y-6 max-w-4xl">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Settings</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage your account profile, appearance, notifications, privacy, and customization.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
          {(
            [
              ['account', 'Account'],
              ['appearance', 'Appearance'],
              ['notifications', 'Notifications'],
              ['privacy', 'Privacy'],
              ['customization', 'Customization'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setSettingsTab(k);
                setSettingsErr('');
                setSettingsMsg('');
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                settingsTab === k
                  ? 'bg-white dark:bg-[#1B1F2B] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {settingsErr && (
          <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-500">
            {settingsErr}
          </div>
        )}
        {settingsMsg && (
          <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-sm text-blue-600 dark:text-blue-400">
            {settingsMsg}
          </div>
        )}

        {settingsTab === 'account' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-5">
              <div className="flex flex-wrap items-center gap-4">
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.display_name}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="h-16 w-16 rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-white font-display text-xl font-bold flex items-center justify-center">
                    {(user.display_name || user.username).slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-900 dark:text-white">{user.display_name}</p>
                  <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1B1F2B]">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Profile Picture</span>
                    <input type="file" accept=".png,.jpg,.jpeg,.webp" onChange={handleAvatarUpload} className="hidden" />
                  </label>
                </div>
              </div>

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Username</label>
                    <input
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">Display Name</label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Company / Organization</label>
                  <input
                    type="text"
                    value={company}
                    onChange={(e) => setCompany(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Bio</label>
                  <textarea
                    rows={3}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold"
                >
                  Save Profile
                </button>
              </form>
            </div>

            {/* Email Verification & Change Email */}
            <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Email Verification &amp; Update
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Current email: {user.email} · {user.email_verified === 1 ? 'Verified' : 'Unverified'}
                  </p>
                </div>
                {user.email_verified === 0 && (
                  <button
                    type="button"
                    onClick={handleResendVerification}
                    className="px-3.5 py-2 rounded-xl border border-blue-500/40 text-xs font-semibold text-blue-600 dark:text-blue-400"
                  >
                    Send Verification
                  </button>
                )}
              </div>

              {user.email_verified === 0 && (
                <form onSubmit={handleVerifyEmailCode} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={verifyTokenInput}
                    onChange={(e) => setVerifyTokenInput(e.target.value)}
                    placeholder="Paste verification code"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
                  >
                    Verify Email
                  </button>
                  {previewVerifyToken && (
                    <p className="w-full text-xs text-slate-500 font-mono">
                      Preview token: {previewVerifyToken}
                    </p>
                  )}
                </form>
              )}

              <form onSubmit={handleRequestEmailChange} className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={newEmailInput}
                  onChange={(e) => setNewEmailInput(e.target.value)}
                  placeholder="Enter new verified email address"
                  className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Request Email Change
                </button>
              </form>

              {(user.pending_email || previewEmailCode) && (
                <form onSubmit={handleConfirmEmailChange} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={emailChangeCode}
                    onChange={(e) => setEmailChangeCode(e.target.value)}
                    placeholder={`Enter verification code for ${user.pending_email || 'new email'}`}
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 font-mono text-xs"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                  >
                    Confirm New Email
                  </button>
                </form>
              )}
            </div>

            {/* Password */}
            <form
              onSubmit={handleChangePassword}
              className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Change Password
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Current password"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold"
              >
                Update Password
              </button>
            </form>
          </div>
        )}

        {settingsTab === 'appearance' && (
          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Theme Appearance
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {(
                [
                  ['dark', 'Dark Mode', Moon],
                  ['light', 'Light Mode', Sun],
                  ['system', 'System Theme', Monitor],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onThemeChange(value)}
                  className={`p-4 rounded-xl border text-left flex items-center gap-3 ${
                    user.theme_preference === value
                      ? 'border-blue-600 bg-blue-600/10'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1B1F2B]'
                  }`}
                >
                  <Icon className="h-5 w-5 text-blue-500" />
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {settingsTab === 'notifications' && (
          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Notification Preferences
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(
                [
                  ['notifyProgress', 'Project progress notifications', user.notify_progress === 1],
                  ['notifyMessages', 'Owner messages', user.notify_messages === 1],
                  ['notifyPublished', 'Website published notifications', user.notify_published === 1],
                  ['notifyBilling', 'Billing & credit notifications', user.notify_billing === 1],
                ] as const
              ).map(([key, label, checked]) => (
                <label key={key} className="py-3.5 flex items-center justify-between gap-4 cursor-pointer">
                  <span className="text-sm text-slate-700 dark:text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => handleToggleNotification(key, e.target.checked)}
                    className="h-4 w-4 accent-blue-600"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {settingsTab === 'privacy' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Active Sessions
                </h3>
                <button
                  type="button"
                  onClick={() => handleRevokeSession('others')}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  Sign out all other devices
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {sessions.map((s) => (
                  <div key={s.token_hash} className="py-3 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {s.user_agent || 'Browser Session'} {s.isCurrent ? '(Current)' : ''}
                      </p>
                      <p className="text-slate-400 font-mono">
                        {s.ip_address} · {formatExactTimestamp(s.created_at)}
                      </p>
                    </div>
                    {!s.isCurrent && (
                      <button
                        type="button"
                        onClick={() => handleRevokeSession(s.token_hash)}
                        className="text-red-500 hover:underline shrink-0"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-red-500/30 space-y-3">
              <h3 className="font-display text-base font-bold text-red-600 dark:text-red-400">
                Delete Account
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Permanently remove your account, sessions, and personal settings.
              </p>
              <button
                type="button"
                onClick={handleDeleteAccount}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete My Account</span>
              </button>
            </div>
          </div>
        )}

        {settingsTab === 'customization' && (
          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Published Website Customization
            </h3>
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white">
                    Disable BuildPromptAI Watermark
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-violet-600 text-white">
                    PRO
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Remove the &ldquo;{bootstrap.branding.watermarkText}&rdquo; footer from supported published websites.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleToggleWatermark(!(user.disable_watermark === 1))}
                className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 ${
                  !isProEligible
                    ? 'border border-slate-300 dark:border-slate-700 text-slate-500'
                    : user.disable_watermark === 1
                      ? 'bg-emerald-600 text-white'
                      : 'bg-blue-600 text-white'
                }`}
              >
                {!isProEligible && <Lock className="h-3.5 w-3.5" />}
                <span>
                  {!isProEligible
                    ? 'Locked (Pro)'
                    : user.disable_watermark === 1
                      ? 'Watermark Disabled'
                      : 'Disable Watermark'}
                </span>
              </button>
            </div>
          </div>
        )}

        {showProUpgradeModal && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center gap-2 text-violet-500 text-xs font-bold font-mono">
                <Shield className="h-4 w-4" />
                <span>PRO FEATURE</span>
              </div>
              <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                Remove the BuildPromptAI Watermark
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Upgrade to Pro to remove the BuildPromptAI watermark from supported published websites.
              </p>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowProUpgradeModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowProUpgradeModal(false);
                    onNavigate('pricing');
                  }}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-semibold"
                >
                  View Pro Plans
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Support Section
  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">Support</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Need help with a build request, billing, or delivery? Contact BuildPromptAI directly.
          </p>
        </div>
        {bootstrap.branding.supportEmail && (
          <a
            href={`mailto:${bootstrap.branding.supportEmail}`}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-sm font-medium text-blue-600 dark:text-blue-400"
          >
            <Mail className="h-4 w-4" />
            <span>{bootstrap.branding.supportEmail}</span>
          </a>
        )}
      </div>

      <form
        onSubmit={handleCreateTicket}
        className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Open a Support Ticket
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <input
            type="text"
            required
            value={ticketSubject}
            onChange={(e) => setTicketSubject(e.target.value)}
            placeholder="Ticket subject"
            className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
          />
          <select
            value={ticketCategory}
            onChange={(e) => setTicketCategory(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
          >
            <option value="General">General</option>
            <option value="Project Help">Project Help</option>
            <option value="Billing & Credits">Billing &amp; Credits</option>
            <option value="Technical">Technical</option>
          </select>
        </div>
        <textarea
          required
          rows={3}
          value={ticketMessage}
          onChange={(e) => setTicketMessage(e.target.value)}
          placeholder="How can we help you?"
          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
        />
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-2"
        >
          <LifeBuoy className="h-4 w-4" />
          <span>Submit Ticket</span>
        </button>
      </form>

      <div className="space-y-4">
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          Your Support Tickets
        </h2>
        {tickets.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">You have no support tickets yet.</p>
        ) : (
          tickets.map((t) => (
            <div
              key={t.id}
              className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="font-semibold text-slate-900 dark:text-white">{t.subject}</h3>
                  <p className="text-xs text-slate-500 font-mono">
                    {t.category} · {t.status.toUpperCase()} · {formatRelativeTime(t.updated_at)}
                  </p>
                </div>
              </div>
              <div className="space-y-2">
                {t.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 rounded-xl text-sm ${
                      m.sender_role === 'owner' || m.sender_role === 'staff'
                        ? 'bg-blue-500/10 border border-blue-500/20'
                        : 'bg-slate-50 dark:bg-[#1B1F2B]'
                    }`}
                  >
                    <p className="text-[11px] font-mono text-slate-400 mb-1">
                      {m.sender_role === 'customer' ? 'You' : 'BuildPromptAI Support'} ·{' '}
                      {formatExactTimestamp(m.created_at)}
                    </p>
                    <p className="text-slate-800 dark:text-slate-200 whitespace-pre-wrap">{m.content}</p>
                  </div>
                ))}
              </div>
              {t.status !== 'closed' && (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={ticketReplies[t.id] || ''}
                    onChange={(e) => setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Write a reply..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => handleReplyTicket(t.id)}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>Reply</span>
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
