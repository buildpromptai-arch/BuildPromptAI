import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  Circle,
  Coins,
  CreditCard,
  Download,
  ExternalLink,
  FolderKanban,
  Globe,
  Infinity as InfinityIcon,
  Layers,
  LifeBuoy,
  Megaphone,
  Paperclip,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  Shield,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {
  apiRequest,
  formatExactTimestamp,
  formatRelativeTime,
  uploadFileRequest,
} from '../lib/api.ts';
import type {
  AnnouncementItem,
  ChecklistItem,
  CreditTransaction,
  ProjectFile,
  ProjectMessage,
  ProjectStatus,
  ProjectSummary,
  SupportTicket,
  UserProfileData,
} from '../types.ts';

interface OwnerDashboardProps {
  user: UserProfileData;
  realtimeTick: number;
  onRefreshBootstrap: () => Promise<void>;
}

const PROJECT_STATUSES: ProjectStatus[] = [
  'New Request',
  'Reviewing',
  'In Progress',
  'Waiting for Customer',
  'Testing',
  'Ready to Publish',
  'Published',
  'Completed',
  'Cancelled',
];

export function OwnerDashboard({ user, realtimeTick, onRefreshBootstrap }: OwnerDashboardProps) {
  const [tab, setTab] = useState<
    | 'overview'
    | 'projects'
    | 'customers'
    | 'subscriptions'
    | 'credits'
    | 'announcements'
    | 'support'
    | 'settings'
  >('projects');

  const [overview, setOverview] = useState<{
    metrics: {
      totalUsers: number;
      totalProjects: number;
      newRequests: number;
      activeProjects: number;
      completedWebsites: number;
      totalCreditsIssued: number;
      openTickets: number;
      subscriptions: { free: number; pro: number; business: number };
    };
    recentAuditLogs: Array<{
      id: string;
      actor_email: string;
      action: string;
      target_type: string;
      target_id: string;
      details: string;
      created_at: string;
    }>;
  } | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  // Selected Project Detail
  const [detailProject, setDetailProject] = useState<ProjectSummary | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [messages, setMessages] = useState<ProjectMessage[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [progressNote, setProgressNote] = useState('');
  const [previewUrlInput, setPreviewUrlInput] = useState('');
  const [zipUrlInput, setZipUrlInput] = useState('');
  const [apkUrlInput, setApkUrlInput] = useState('');
  const [newStepTitle, setNewStepTitle] = useState('');
  const [chatText, setChatText] = useState('');
  const [workspaceErr, setWorkspaceErr] = useState('');
  const [workspaceMsg, setWorkspaceMsg] = useState('');

  // Publish modal
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [pubWebsiteName, setPubWebsiteName] = useState('');
  const [pubFinalUrl, setPubFinalUrl] = useState('');
  const [pubPreviewUrl, setPubPreviewUrl] = useState('');
  const [pubZipUrl, setPubZipUrl] = useState('');
  const [pubApkUrl, setPubApkUrl] = useState('');
  const [pubDeliveryNotes, setPubDeliveryNotes] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Customers
  const [customers, setCustomers] = useState<
    Array<{
      id: string;
      email: string;
      username: string;
      role: string;
      email_verified: number;
      display_name: string;
      credit_balance: number;
      credit_is_infinite: number;
      subscription_plan: string;
      subscription_status: string;
      project_count: number;
      created_at: string;
    }>
  >([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerDetail, setCustomerDetail] = useState<{
    projects: ProjectSummary[];
    transactions: CreditTransaction[];
  } | null>(null);
  const [creditAdjustAmount, setCreditAdjustAmount] = useState('50');
  const [creditAdjustDesc, setCreditAdjustDesc] = useState('Owner bonus grant');

  // Subscriptions & Global Credits
  const [subscriptionsList, setSubscriptionsList] = useState<Array<Record<string, unknown>>>([]);
  const [paymentsList, setPaymentsList] = useState<Array<Record<string, unknown>>>([]);
  const [globalTransactions, setGlobalTransactions] = useState<CreditTransaction[]>([]);

  // Announcements
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annSeverity, setAnnSeverity] = useState<'info' | 'feature' | 'maintenance'>('info');

  // Support
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  // Owner Settings
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});
  const [ownerEmailsInput, setOwnerEmailsInput] = useState('');
  const [staffEmailsInput, setStaffEmailsInput] = useState('');
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  const loadOverview = useCallback(async () => {
    const data = await apiRequest<typeof overview>('/api/owner/overview');
    setOverview(data);
  }, []);

  const loadProjects = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (searchQuery.trim()) params.set('search', searchQuery.trim());
    const data = await apiRequest<{ projects: ProjectSummary[] }>(
      `/api/owner/projects?${params.toString()}`
    );
    setProjects(data.projects);
  }, [statusFilter, searchQuery]);

  const loadProjectDetail = useCallback(async (id: string) => {
    const data = await apiRequest<{
      project: ProjectSummary;
      checklist: ChecklistItem[];
      messages: ProjectMessage[];
      files: ProjectFile[];
    }>(`/api/projects/${id}`);
    setDetailProject(data.project);
    setChecklist(data.checklist);
    setMessages(data.messages);
    setFiles(data.files);
    setProgressNote(data.project.latest_progress_message || '');
    setPreviewUrlInput(data.project.preview_url || '');
    setZipUrlInput(data.project.zip_url || '');
    setApkUrlInput(data.project.apk_url || '');

    setPubWebsiteName(data.project.name);
    setPubFinalUrl(data.project.published_url || data.project.preview_url || '');
    setPubPreviewUrl(data.project.preview_url || '');
    setPubZipUrl(data.project.zip_url || '');
    setPubApkUrl(data.project.apk_url || '');
    setPubDeliveryNotes(data.project.delivery_notes || '');

    await apiRequest(`/api/projects/${id}/messages/read`, { method: 'POST' });
  }, []);

  const loadCustomers = useCallback(async () => {
    const data = await apiRequest<{ customers: typeof customers }>('/api/owner/customers');
    setCustomers(data.customers);
  }, []);

  const loadCustomerDetail = useCallback(async (id: string) => {
    const data = await apiRequest<{ projects: ProjectSummary[]; transactions: CreditTransaction[] }>(
      `/api/owner/customers/${id}`
    );
    setCustomerDetail(data);
  }, []);

  const loadSubscriptions = useCallback(async () => {
    const data = await apiRequest<{
      subscriptions: Array<Record<string, unknown>>;
      payments: Array<Record<string, unknown>>;
    }>('/api/owner/subscriptions');
    setSubscriptionsList(data.subscriptions);
    setPaymentsList(data.payments);
  }, []);

  const loadGlobalCredits = useCallback(async () => {
    const data = await apiRequest<{ transactions: CreditTransaction[] }>('/api/owner/credits');
    setGlobalTransactions(data.transactions);
  }, []);

  const loadAnnouncements = useCallback(async () => {
    const data = await apiRequest<{ announcements: AnnouncementItem[] }>('/api/owner/announcements');
    setAnnouncements(data.announcements);
  }, []);

  const loadTickets = useCallback(async () => {
    const data = await apiRequest<{ tickets: SupportTicket[] }>('/api/owner/support/tickets');
    setTickets(data.tickets);
  }, []);

  const loadOwnerSettings = useCallback(async () => {
    if (user.role !== 'owner') return;
    const data = await apiRequest<{ settings: Record<string, string> }>('/api/owner/settings');
    setSettingsForm(data.settings);
    try {
      setOwnerEmailsInput((JSON.parse(data.settings.authorized_owner_emails || '[]') as string[]).join(', '));
    } catch {
      setOwnerEmailsInput('');
    }
    try {
      setStaffEmailsInput((JSON.parse(data.settings.authorized_staff_emails || '[]') as string[]).join(', '));
    } catch {
      setStaffEmailsInput('');
    }
  }, [user.role]);

  useEffect(() => {
    if (tab === 'overview') void loadOverview();
    if (tab === 'projects') void loadProjects();
    if (tab === 'customers') void loadCustomers();
    if (tab === 'subscriptions') void loadSubscriptions();
    if (tab === 'credits') void loadGlobalCredits();
    if (tab === 'announcements') void loadAnnouncements();
    if (tab === 'support') void loadTickets();
    if (tab === 'settings') void loadOwnerSettings();
  }, [
    tab,
    realtimeTick,
    loadOverview,
    loadProjects,
    loadCustomers,
    loadSubscriptions,
    loadGlobalCredits,
    loadAnnouncements,
    loadTickets,
    loadOwnerSettings,
  ]);

  useEffect(() => {
    if (selectedProjectId) {
      void loadProjectDetail(selectedProjectId);
    }
  }, [selectedProjectId, realtimeTick, loadProjectDetail]);

  const handleUpdateProjectMeta = async (patch: Record<string, unknown>) => {
    if (!detailProject) return;
    setWorkspaceErr('');
    setWorkspaceMsg('');
    try {
      const res = await apiRequest<{ project: ProjectSummary }>(`/api/owner/projects/${detailProject.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setDetailProject(res.project);
      await loadProjects();
      setWorkspaceMsg('Project updated and synced to customer.');
    } catch (err) {
      setWorkspaceErr(err instanceof Error ? err.message : 'Unable to update project.');
    }
  };

  const handleChecklistChange = async (itemId: string, status: 'pending' | 'in_progress' | 'completed') => {
    if (!detailProject) return;
    const res = await apiRequest<{ checklist: ChecklistItem[] }>(
      `/api/owner/projects/${detailProject.id}/checklist/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
    setChecklist(res.checklist);
    await loadProjects();
  };

  const handleAddChecklistStep = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailProject || !newStepTitle.trim()) return;
    const res = await apiRequest<{ checklist: ChecklistItem[] }>(
      `/api/owner/projects/${detailProject.id}/checklist`,
      {
        method: 'POST',
        body: JSON.stringify({ title: newStepTitle.trim() }),
      }
    );
    setChecklist(res.checklist);
    setNewStepTitle('');
  };

  const handleUploadDeliverable = async (e: ChangeEvent<HTMLInputElement>, target: 'zip' | 'apk') => {
    const file = e.target.files?.[0];
    if (!file || !detailProject) return;
    try {
      const res = await uploadFileRequest<{ file: ProjectFile }>(
        `/api/projects/${detailProject.id}/files`,
        file,
        'file',
        { category: 'deliverable' }
      );
      setFiles((prev) => [res.file, ...prev]);
      if (target === 'zip') {
        setZipUrlInput(res.file.url);
        setPubZipUrl(res.file.url);
      } else {
        setApkUrlInput(res.file.url);
        setPubApkUrl(res.file.url);
      }
      setWorkspaceMsg(`Uploaded ${res.file.file_name}`);
    } catch (err) {
      setWorkspaceErr(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailProject || !chatText.trim()) return;
    const res = await apiRequest<{ message: ProjectMessage }>(
      `/api/projects/${detailProject.id}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ content: chatText.trim() }),
      }
    );
    setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    setChatText('');
  };

  const handlePublishWebsite = async (e: FormEvent) => {
    e.preventDefault();
    if (!detailProject) return;
    setWorkspaceErr('');
    setPublishing(true);
    try {
      await apiRequest(`/api/owner/projects/${detailProject.id}/publish`, {
        method: 'POST',
        body: JSON.stringify({
          websiteName: pubWebsiteName,
          finalUrl: pubFinalUrl,
          previewUrl: pubPreviewUrl,
          zipUrl: pubZipUrl,
          apkUrl: pubApkUrl,
          deliveryNotes: pubDeliveryNotes,
        }),
      });
      setShowPublishModal(false);
      await loadProjectDetail(detailProject.id);
      await loadProjects();
      setWorkspaceMsg('Website published! Customer has been notified and live link delivered.');
    } catch (err) {
      setWorkspaceErr(err instanceof Error ? err.message : 'Unable to publish website.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRefundCredits = async () => {
    if (!detailProject) return;
    setWorkspaceErr('');
    try {
      await apiRequest(`/api/owner/projects/${detailProject.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Owner issued credit refund' }),
      });
      await loadProjectDetail(detailProject.id);
      setWorkspaceMsg('Project credits refunded to customer.');
    } catch (err) {
      setWorkspaceErr(err instanceof Error ? err.message : 'Refund failed.');
    }
  };

  const handleAdjustCustomerCredits = async (customerId: string, isInfinite?: boolean) => {
    await apiRequest(`/api/owner/customers/${customerId}/credits`, {
      method: 'POST',
      body: JSON.stringify({
        amount: isInfinite !== undefined ? 0 : Number(creditAdjustAmount || 0),
        isInfinite,
        description: creditAdjustDesc,
      }),
    });
    await loadCustomers();
    if (selectedCustomerId === customerId) {
      await loadCustomerDetail(customerId);
    }
  };

  const handleCreateAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/owner/announcements', {
      method: 'POST',
      body: JSON.stringify({ title: annTitle, content: annContent, severity: annSeverity, isPublished: true }),
    });
    setAnnTitle('');
    setAnnContent('');
    await loadAnnouncements();
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSettingsSavedMsg('');
    const ownerEmails = ownerEmailsInput
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const staffEmails = staffEmailsInput
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    await apiRequest('/api/owner/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        settings: {
          ...settingsForm,
          authorized_owner_emails: JSON.stringify(ownerEmails),
          authorized_staff_emails: JSON.stringify(staffEmails),
        },
      }),
    });
    await onRefreshBootstrap();
    setSettingsSavedMsg('Platform settings saved and applied.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-violet-600 dark:text-violet-400 font-semibold">
            OWNER BUILDING &amp; ADMIN WORKSPACE
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            BuildPromptAI Control Center
          </h1>
        </div>
        {user.role === 'owner' && (
          <a
            href="/api/owner/export-source-zip"
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1B1F2B] text-xs font-semibold inline-flex items-center gap-2 self-start whitespace-nowrap"
          >
            <Download className="h-4 w-4 text-blue-500" />
            <span>Download Complete Platform ZIP</span>
          </a>
        )}
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 bg-slate-100 dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-xl">
        {(
          [
            ['projects', 'Requests & Builder', FolderKanban],
            ['overview', 'Overview', Layers],
            ['customers', 'Customers', Users],
            ['subscriptions', 'Subscriptions', CreditCard],
            ['credits', 'Credits Ledger', Coins],
            ['announcements', 'Announcements', Megaphone],
            ['support', 'Support', LifeBuoy],
            ...(user.role === 'owner' ? ([['settings', 'Owner Settings', Settings]] as const) : []),
          ] as const
        ).map(([k, label, Icon]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              tab === k
                ? 'bg-white dark:bg-[#1B1F2B] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Total Users</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{overview.metrics.totalUsers}</p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">New Requests</p>
              <p className="mt-2 font-display text-2xl font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                {overview.metrics.newRequests}
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Active Projects</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{overview.metrics.activeProjects}</p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Published Websites</p>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-500 tabular-nums">
                {overview.metrics.completedWebsites}
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Total Projects</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{overview.metrics.totalProjects}</p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Total Credits Issued</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">
                {overview.metrics.totalCreditsIssued}
              </p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Open Support Tickets</p>
              <p className="mt-2 font-display text-2xl font-bold tabular-nums">{overview.metrics.openTickets}</p>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
              <p className="text-xs text-slate-500">Subscriptions (F / P / B)</p>
              <p className="mt-2 font-mono text-lg font-bold tabular-nums">
                {overview.metrics.subscriptions.free} / {overview.metrics.subscriptions.pro} /{' '}
                {overview.metrics.subscriptions.business}
              </p>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-lg font-bold">Recent Audit Logs</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-4">Time</th>
                    <th className="py-2 pr-4">Actor</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Target</th>
                    <th className="py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {overview.recentAuditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                        {formatExactTimestamp(log.created_at)}
                      </td>
                      <td className="py-2.5 pr-4">{log.actor_email || 'system'}</td>
                      <td className="py-2.5 pr-4 font-mono">{log.action}</td>
                      <td className="py-2.5 pr-4 font-mono">
                        {log.target_type}:{log.target_id.slice(0, 12)}
                      </td>
                      <td className="py-2.5 text-slate-500">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PROJECTS & OWNER BUILDER WORKSPACE TAB */}
      {tab === 'projects' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue List */}
          <aside className="lg:col-span-4 bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search requests or customers..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
            >
              <option value="all">All Statuses</option>
              {PROJECT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[640px] overflow-y-auto">
              {projects.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  No incoming build requests match this filter yet.
                </p>
              ) : (
                projects.map((p) => {
                  const active = selectedProjectId === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedProjectId(p.id)}
                      className={`w-full text-left p-3 rounded-xl transition-colors my-1 ${
                        active
                          ? 'bg-blue-600/10 border border-blue-500/40'
                          : 'hover:bg-slate-50 dark:hover:bg-[#1B1F2B]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                          {p.name}
                        </p>
                        {(p.unread_by_owner || 0) > 0 && (
                          <span className="text-[11px] font-mono font-bold text-blue-600 dark:text-blue-400 shrink-0">
                            {p.unread_by_owner} new
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                        {p.customer_username} · {p.status} · {p.progress_percent}%
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {p.project_code} · {formatRelativeTime(p.updated_at)}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right Owner Workspace */}
          <section className="lg:col-span-8 space-y-6">
            {!detailProject ? (
              <div className="p-12 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <FolderKanban className="h-10 w-10 text-slate-400 mx-auto" />
                <h2 className="font-display text-lg font-bold">Select a Customer Request</h2>
                <p className="text-sm text-slate-500">
                  Open any project on the left to inspect the prompt, toggle active work, update the live checklist, chat with the customer, and publish the website.
                </p>
              </div>
            ) : (
              <>
                {workspaceErr && (
                  <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-500">
                    {workspaceErr}
                  </div>
                )}
                {workspaceMsg && (
                  <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-600 dark:text-emerald-400">
                    {workspaceMsg}
                  </div>
                )}

                {/* Project Header & Live Controls */}
                <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                        {detailProject.name}
                      </h2>
                      <p className="text-xs font-mono text-slate-500">
                        {detailProject.project_code} · Customer: {detailProject.customer_username} (
                        {detailProject.customer_email}) · Plan:{' '}
                        {(detailProject.customer_plan || 'free').toUpperCase()} · Credits:{' '}
                        {detailProject.credit_cost} ({detailProject.credit_status}) · Created{' '}
                        {formatExactTimestamp(detailProject.created_at)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          handleUpdateProjectMeta({
                            isActivelyWorking: !(detailProject.is_actively_working === 1),
                            status:
                              detailProject.is_actively_working === 0 &&
                              detailProject.status === 'New Request'
                                ? 'In Progress'
                                : detailProject.status,
                          })
                        }
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                          detailProject.is_actively_working === 1
                            ? 'bg-amber-500 text-white'
                            : 'bg-blue-600 text-white'
                        }`}
                      >
                        {detailProject.is_actively_working === 1 ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Pause Active Work</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>Start Active Building</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowPublishModal(true)}
                        className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>Publish Website</span>
                      </button>

                      {detailProject.credit_status === 'paid' && detailProject.credit_cost > 0 && (
                        <button
                          type="button"
                          onClick={handleRefundCredits}
                          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Refund</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 space-y-2">
                    <p className="text-xs font-semibold text-slate-500">Original Customer Prompt</p>
                    <p className="text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {detailProject.prompt}
                    </p>
                    {(detailProject.requested_pages || detailProject.colors_branding) && (
                      <p className="text-xs text-slate-500 font-mono pt-1">
                        Pages: {detailProject.requested_pages || 'Unspecified'} · Branding:{' '}
                        {detailProject.colors_branding || 'Unspecified'} · Mobile:{' '}
                        {detailProject.mobile_friendly ? 'Yes' : 'No'}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Project Status
                      </label>
                      <select
                        value={detailProject.status}
                        onChange={(e) => handleUpdateProjectMeta({ status: e.target.value })}
                        className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                      >
                        {PROJECT_STATUSES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Live Preview URL
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          value={previewUrlInput}
                          onChange={(e) => setPreviewUrlInput(e.target.value)}
                          placeholder="https://preview.example.com"
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => handleUpdateProjectMeta({ previewUrl: previewUrlInput })}
                          className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Latest Progress Message (visible live to customer)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={progressNote}
                        onChange={(e) => setProgressNote(e.target.value)}
                        className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                      />
                      <button
                        type="button"
                        onClick={() => handleUpdateProjectMeta({ latestProgressMessage: progressNote })}
                        className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                      >
                        Update Note
                      </button>
                    </div>
                  </div>

                  {/* Deliverable URLs & Upload */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Deliverable ZIP URL or Upload
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={zipUrlInput}
                          onChange={(e) => setZipUrlInput(e.target.value)}
                          placeholder="https://... or upload ZIP"
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                        />
                        <label className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1B1F2B]">
                          <Upload className="h-4 w-4" />
                          <input
                            type="file"
                            accept=".zip"
                            onChange={(e) => handleUploadDeliverable(e, 'zip')}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-500 mb-1">
                        Deliverable APK URL or Upload
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={apkUrlInput}
                          onChange={(e) => setApkUrlInput(e.target.value)}
                          placeholder="https://... or upload APK"
                          className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                        />
                        <label className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs cursor-pointer hover:bg-slate-50 dark:hover:bg-[#1B1F2B]">
                          <Upload className="h-4 w-4" />
                          <input
                            type="file"
                            accept=".apk,.zip"
                            onChange={(e) => handleUploadDeliverable(e, 'apk')}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Manual Checklist Control + Chat */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  <div className="xl:col-span-6 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
                    <h3 className="font-display text-base font-bold">
                      Manual Progress Checklist (Real-Time Sync)
                    </h3>
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {checklist.map((item) => (
                        <li key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            {item.status === 'completed' ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                            ) : item.status === 'in_progress' ? (
                              <RefreshCw className="h-4 w-4 text-blue-500 shrink-0" />
                            ) : (
                              <Circle className="h-4 w-4 text-slate-400 shrink-0" />
                            )}
                            <span className="text-xs text-slate-800 dark:text-slate-200 truncate">
                              {item.title}
                            </span>
                          </div>
                          <select
                            value={item.status}
                            onChange={(e) =>
                              handleChecklistChange(
                                item.id,
                                e.target.value as 'pending' | 'in_progress' | 'completed'
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-[11px] font-mono shrink-0"
                          >
                            <option value="pending">Pending</option>
                            <option value="in_progress">Working</option>
                            <option value="completed">Done</option>
                          </select>
                        </li>
                      ))}
                    </ul>
                    <form onSubmit={handleAddChecklistStep} className="flex gap-2 pt-2">
                      <input
                        type="text"
                        value={newStepTitle}
                        onChange={(e) => setNewStepTitle(e.target.value)}
                        placeholder="Add custom build step..."
                        className="flex-1 px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold"
                      >
                        Add
                      </button>
                    </form>
                  </div>

                  {/* Owner Chat */}
                  <div className="xl:col-span-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 flex flex-col h-[520px]">
                    <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                      <h3 className="font-display text-base font-bold">Customer Project Chat</h3>
                      <span className="text-xs font-mono text-slate-400">{files.length} files</span>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-3">
                      {messages.map((m) => {
                        const isOwnerSide = m.sender_role === 'owner' || m.sender_role === 'staff';
                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${isOwnerSide ? 'items-end' : 'items-start'}`}
                          >
                            <span className="text-[11px] text-slate-400 font-mono mb-0.5">
                              {isOwnerSide ? 'You (Owner)' : m.sender_username} ·{' '}
                              {formatExactTimestamp(m.created_at)}
                            </span>
                            <div
                              className={`max-w-[88%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                                isOwnerSide
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-slate-100 dark:bg-[#1B1F2B] text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {m.content}
                              {m.attachment_url && (
                                <a
                                  href={m.attachment_url}
                                  className="mt-1.5 flex items-center gap-1 underline text-[11px]"
                                >
                                  <Paperclip className="h-3 w-3" />
                                  <span>{m.attachment_name || 'Attachment'}</span>
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <form
                      onSubmit={handleSendChat}
                      className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2"
                    >
                      <input
                        type="text"
                        value={chatText}
                        onChange={(e) => setChatText(e.target.value)}
                        placeholder="Reply to customer or paste preview link..."
                        className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
                      />
                      <button
                        type="submit"
                        className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Send</span>
                      </button>
                    </form>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* PUBLISH WEBSITE MODAL */}
      {showPublishModal && detailProject && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Publish Website to Customer
            </h3>
            <p className="text-xs text-slate-500">
              Watermark policy enforced automatically:{' '}
              <strong>
                {detailProject.customer_plan === 'pro' || detailProject.customer_plan === 'business'
                  ? detailProject.customer_disable_watermark
                    ? 'Watermark Removed (Verified Pro/Business)'
                    : 'Watermark Enabled (Customer Preference)'
                  : 'Built with BuildPromptAI Watermark Applied (Free Plan)'}
              </strong>
            </p>
            {workspaceErr && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-500">
                {workspaceErr}
              </div>
            )}
            <form onSubmit={handlePublishWebsite} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">Website Name</label>
                <input
                  type="text"
                  required
                  value={pubWebsiteName}
                  onChange={(e) => setPubWebsiteName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Final Published Website URL (https://...)
                </label>
                <input
                  type="url"
                  required
                  value={pubFinalUrl}
                  onChange={(e) => setPubFinalUrl(e.target.value)}
                  placeholder="https://clientsite.example.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Preview URL (optional, defaults to Final URL)
                </label>
                <input
                  type="url"
                  value={pubPreviewUrl}
                  onChange={(e) => setPubPreviewUrl(e.target.value)}
                  placeholder="https://preview.example.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm font-mono"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Project ZIP URL (optional)
                  </label>
                  <input
                    type="text"
                    value={pubZipUrl}
                    onChange={(e) => setPubZipUrl(e.target.value)}
                    placeholder="https://... or uploaded file path"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    APK Link (optional)
                  </label>
                  <input
                    type="text"
                    value={pubApkUrl}
                    onChange={(e) => setPubApkUrl(e.target.value)}
                    placeholder="https://... or uploaded APK path"
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Final Delivery Notes
                </label>
                <textarea
                  rows={3}
                  value={pubDeliveryNotes}
                  onChange={(e) => setPubDeliveryNotes(e.target.value)}
                  placeholder="Summarize what was built, verified, and deployed..."
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPublishModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={publishing}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {publishing ? 'Publishing...' : 'Confirm & Publish Website'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CUSTOMERS TAB */}
      {tab === 'customers' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 overflow-x-auto">
            <h2 className="font-display text-lg font-bold mb-4">Registered Users</h2>
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3 text-right">Credits</th>
                  <th className="py-2 pr-3 text-right">Projects</th>
                  <th className="py-2">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{c.username}</p>
                      <p className="text-slate-500">{c.email}</p>
                    </td>
                    <td className="py-2.5 pr-3 font-mono uppercase">{c.role}</td>
                    <td className="py-2.5 pr-3 font-mono uppercase">{c.subscription_plan}</td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                      {c.credit_is_infinite === 1 ? '∞ Unlimited' : c.credit_balance}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{c.project_count}</td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          void loadCustomerDetail(c.id);
                        }}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="lg:col-span-5 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            {!selectedCustomerId ? (
              <p className="text-sm text-slate-500">Select a user to adjust credits or inspect history.</p>
            ) : (
              (() => {
                const c = customers.find((x) => x.id === selectedCustomerId);
                if (!c) return null;
                return (
                  <div className="space-y-4">
                    <div>
                      <h3 className="font-display text-lg font-bold">{c.display_name || c.username}</h3>
                      <p className="text-xs text-slate-500 font-mono">
                        {c.email} · {c.role.toUpperCase()} ·{' '}
                        {c.credit_is_infinite === 1 ? '∞ Unlimited Credits' : `${c.credit_balance} credits`}
                      </p>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] space-y-3">
                      <p className="text-xs font-semibold">Manual Credit Adjustment</p>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          value={creditAdjustAmount}
                          onChange={(e) => setCreditAdjustAmount(e.target.value)}
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={creditAdjustDesc}
                          onChange={(e) => setCreditAdjustDesc(e.target.value)}
                          placeholder="Reason"
                          className="px-3 py-2 rounded-lg bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-700 text-xs"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => handleAdjustCustomerCredits(c.id)}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold"
                        >
                          Apply Credits
                        </button>
                        {user.role === 'owner' && (
                          <button
                            type="button"
                            onClick={() => handleAdjustCustomerCredits(c.id, !(c.credit_is_infinite === 1))}
                            className="px-3 py-1.5 rounded-lg border border-violet-500/40 text-violet-600 dark:text-violet-400 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <InfinityIcon className="h-3.5 w-3.5" />
                            <span>
                              {c.credit_is_infinite === 1 ? 'Remove Unlimited' : 'Grant Infinite Credits'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {customerDetail && (
                      <div className="space-y-2">
                        <p className="text-xs font-semibold text-slate-500">
                          Projects ({customerDetail.projects.length})
                        </p>
                        {customerDetail.projects.map((p) => (
                          <div key={p.id} className="text-xs flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                            <span>{p.name}</span>
                            <span className="font-mono text-slate-500">{p.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}

      {/* SUBSCRIPTIONS TAB */}
      {tab === 'subscriptions' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-lg font-bold">Customer Subscriptions</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <th className="py-2 pr-3">User</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {subscriptionsList.map((s) => (
                    <tr key={String(s.id)}>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold">{String(s.username)}</span> ·{' '}
                        <span className="text-slate-500">{String(s.email)}</span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono uppercase">{String(s.plan)}</td>
                      <td className="py-2.5 font-mono">{String(s.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-display text-lg font-bold">Stripe Payments Log</h2>
            {paymentsList.length === 0 ? (
              <p className="text-sm text-slate-500">No Stripe payment sessions recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-3">User</th>
                      <th className="py-2 pr-3">Item</th>
                      <th className="py-2 pr-3 text-right">Amount</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {paymentsList.map((p) => (
                      <tr key={String(p.id)}>
                        <td className="py-2.5 pr-3">{String(p.email)}</td>
                        <td className="py-2.5 pr-3">{String(p.plan_or_pack)}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                          ${(Number(p.amount_cents) / 100).toFixed(2)}
                        </td>
                        <td className="py-2.5 font-mono uppercase">{String(p.status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* CREDITS LEDGER TAB */}
      {tab === 'credits' && (
        <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
          <h2 className="font-display text-lg font-bold">Global Credit Transactions</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {globalTransactions.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatExactTimestamp(tx.created_at)}
                    </td>
                    <td className="py-2.5 pr-3">{tx.username || tx.email}</td>
                    <td className="py-2.5 pr-3 font-mono uppercase">{tx.type}</td>
                    <td className="py-2.5 pr-3">{tx.description}</td>
                    <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ANNOUNCEMENTS TAB */}
      {tab === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateAnnouncement}
            className="lg:col-span-5 p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4 h-fit"
          >
            <h2 className="font-display text-lg font-bold">Publish Announcement</h2>
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Announcement title"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
            />
            <select
              value={annSeverity}
              onChange={(e) => setAnnSeverity(e.target.value as 'info' | 'feature' | 'maintenance')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
            >
              <option value="info">Info</option>
              <option value="feature">New Feature</option>
              <option value="maintenance">Maintenance</option>
            </select>
            <textarea
              required
              rows={4}
              value={annContent}
              onChange={(e) => setAnnContent(e.target.value)}
              placeholder="Write your dashboard announcement..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
            />
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Plus className="h-4 w-4" />
              <span>Publish Announcement</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {announcements.map((a) => (
              <div
                key={a.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="font-semibold text-slate-900 dark:text-white">{a.title}</p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{a.content}</p>
                  <p className="text-xs font-mono text-slate-400">
                    {a.severity.toUpperCase()} · {a.is_published ? 'Published' : 'Hidden'} ·{' '}
                    {formatRelativeTime(a.created_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/owner/announcements/${a.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isPublished: !(a.is_published === 1) }),
                      });
                      await loadAnnouncements();
                    }}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {a.is_published ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/owner/announcements/${a.id}`, { method: 'DELETE' });
                      await loadAnnouncements();
                    }}
                    className="text-red-500"
                    aria-label="Delete announcement"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUPPORT TICKETS TAB */}
      {tab === 'support' && (
        <div className="space-y-4">
          {tickets.length === 0 ? (
            <p className="text-sm text-slate-500">No customer support tickets yet.</p>
          ) : (
            tickets.map((t) => (
              <div
                key={t.id}
                className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-semibold text-slate-900 dark:text-white">{t.subject}</h3>
                    <p className="text-xs font-mono text-slate-500">
                      {t.customer_username} ({t.customer_email}) · {t.category} · {t.status.toUpperCase()}
                    </p>
                  </div>
                  <select
                    value={t.status}
                    onChange={async (e) => {
                      await apiRequest(`/api/owner/support/tickets/${t.id}/status`, {
                        method: 'PATCH',
                        body: JSON.stringify({ status: e.target.value }),
                      });
                      await loadTickets();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    <option value="open">Open</option>
                    <option value="answered">Answered</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>
                <div className="space-y-2">
                  {t.messages.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] text-xs">
                      <p className="font-mono text-slate-400 mb-1">
                        {m.sender_username} ({m.sender_role}) · {formatExactTimestamp(m.created_at)}
                      </p>
                      <p className="text-slate-800 dark:text-slate-200">{m.content}</p>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={ticketReplies[t.id] || ''}
                    onChange={(e) => setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Reply to customer..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const content = (ticketReplies[t.id] || '').trim();
                      if (!content) return;
                      await apiRequest(`/api/owner/support/tickets/${t.id}/reply`, {
                        method: 'POST',
                        body: JSON.stringify({ content }),
                      });
                      setTicketReplies((prev) => ({ ...prev, [t.id]: '' }));
                      await loadTickets();
                    }}
                    className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold"
                  >
                    Reply
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* OWNER SETTINGS TAB */}
      {tab === 'settings' && user.role === 'owner' && (
        <form
          onSubmit={handleSaveSettings}
          className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-6 max-w-4xl"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-lg font-bold">Platform &amp; Pricing Settings</h2>
              <p className="text-xs text-slate-500">
                Configure branding, verified support email, credit pricing, plans, and authorized owner/staff Gmail accounts.
              </p>
            </div>
            <Shield className="h-5 w-5 text-violet-500" />
          </div>

          {settingsSavedMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-500">
              {settingsSavedMsg}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Application Name</label>
              <input
                type="text"
                value={settingsForm.app_name || ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, app_name: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Tagline</label>
              <input
                type="text"
                value={settingsForm.tagline || ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, tagline: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">
                Verified Support Email (auto-populated from owner Gmail or editable)
              </label>
              <input
                type="email"
                value={settingsForm.support_email || ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, support_email: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Watermark Text</label>
              <input
                type="text"
                value={settingsForm.watermark_text || ''}
                onChange={(e) => setSettingsForm((p) => ({ ...p, watermark_text: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-bold">Credit Costs &amp; Starter Gift</h3>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                ['starter_credits', 'Signup Gift'],
                ['credit_cost_small', 'Small Site'],
                ['credit_cost_medium', 'Medium Site'],
                ['credit_cost_large', 'Large Site'],
                ['credit_cost_custom', 'Custom Quote'],
              ].map(([k, label]) => (
                <div key={k}>
                  <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    value={settingsForm[k] || '0'}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, [k]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-bold">Subscription Plan Prices ($/mo) &amp; Credits</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[
                ['plan_pro_price', 'Pro Price ($)'],
                ['plan_pro_credits', 'Pro Monthly Credits'],
                ['plan_pro_max_active', 'Pro Max Active'],
                ['plan_business_price', 'Business Price ($)'],
                ['plan_business_credits', 'Business Credits'],
                ['plan_business_max_active', 'Business Max Active'],
              ].map(([k, label]) => (
                <div key={k}>
                  <label className="block text-[11px] text-slate-500 mb-1">{label}</label>
                  <input
                    type="number"
                    min={0}
                    value={settingsForm[k] || '0'}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, [k]: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-bold">Authorized Owner &amp; Staff Accounts</h3>
            <p className="text-xs text-slate-500">
              Any Gmail address listed here receives verified Owner/Staff access and infinite credits when signing in with Google OAuth (or synced immediately if already registered).
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Authorized Owner Emails (comma-separated)
                </label>
                <input
                  type="text"
                  value={ownerEmailsInput}
                  onChange={(e) => setOwnerEmailsInput(e.target.value)}
                  placeholder="buildpromptai@gmail.com, other@gmail.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-500 mb-1">
                  Authorized Staff Emails (comma-separated)
                </label>
                <input
                  type="text"
                  value={staffEmailsInput}
                  onChange={(e) => setStaffEmailsInput(e.target.value)}
                  placeholder="builder@gmail.com"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white text-sm font-semibold"
          >
            Save All Owner Settings
          </button>
        </form>
      )}
    </div>
  );
}
