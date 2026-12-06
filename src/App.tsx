import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Coins,
  CreditCard,
  FolderKanban,
  Home,
  Infinity as InfinityIcon,
  LifeBuoy,
  LogOut,
  Menu,
  Plus,
  Settings,
  Shield,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { BrandMark } from './components/BrandMark.tsx';
import { CustomerDashboard } from './components/CustomerDashboard.tsx';
import { CustomerHome } from './components/CustomerHome.tsx';
import { LiveProjectView } from './components/LiveProjectView.tsx';
import { OwnerDashboard } from './components/OwnerDashboard.tsx';
import { apiRequest, formatRelativeTime, getAuthToken, setAuthToken } from './lib/api.ts';
import type {
  AnnouncementItem,
  BootstrapInfo,
  NotificationItem,
  ProjectSummary,
  ThemePreference,
  UserProfileData,
} from './types.ts';

type ActiveView =
  | 'home'
  | 'dashboard'
  | 'projects'
  | 'active'
  | 'completed'
  | 'pricing'
  | 'credits'
  | 'billing'
  | 'settings'
  | 'support'
  | 'owner'
  | 'project_detail';

function applyThemeToDocument(pref: ThemePreference) {
  const root = document.documentElement;
  if (pref === 'light') {
    root.classList.remove('dark');
  } else if (pref === 'dark') {
    root.classList.add('dark');
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
  }
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapInfo | null>(null);
  const [user, setUser] = useState<UserProfileData | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeView, setActiveView] = useState<ActiveView>('home');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [realtimeTick, setRealtimeTick] = useState(0);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [ownerClaimKey, setOwnerClaimKey] = useState('');
  const [ownerClaimErr, setOwnerClaimErr] = useState('');
  const [claimingOwner, setClaimingOwner] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  const queryParams = new URLSearchParams(window.location.search);
  const initialResetToken = queryParams.get('resetToken') || '';
  const initialVerifyToken = queryParams.get('verifyToken') || '';

  const loadBootstrap = useCallback(async () => {
    const data = await apiRequest<BootstrapInfo>('/api/auth/bootstrap-status');
    setBootstrap(data);
    return data;
  }, []);

  const loadUserWorkspaceData = useCallback(async () => {
    const [projRes, notifRes, annRes] = await Promise.all([
      apiRequest<{ projects: ProjectSummary[] }>('/api/projects'),
      apiRequest<{ notifications: NotificationItem[] }>('/api/account/notifications'),
      apiRequest<{ announcements: AnnouncementItem[] }>('/api/account/announcements'),
    ]);
    setProjects(projRes.projects);
    setNotifications(notifRes.notifications);
    setAnnouncements(annRes.announcements);
  }, []);

  const refreshUser = useCallback(async () => {
    const me = await apiRequest<{ user: UserProfileData }>('/api/auth/me');
    setUser(me.user);
    applyThemeToDocument(me.user.theme_preference || 'dark');
  }, []);

  useEffect(() => {
    applyThemeToDocument('dark');
    let mounted = true;

    async function boot() {
      try {
        await loadBootstrap();
        try {
          const me = await apiRequest<{ user: UserProfileData }>('/api/auth/me');
          if (!mounted) return;
          setUser(me.user);
          applyThemeToDocument(me.user.theme_preference || 'dark');
          await loadUserWorkspaceData();
        } catch {
          if (mounted) setUser(null);
        }
      } finally {
        if (mounted) setBooting(false);
      }
    }

    void boot();
    return () => {
      mounted = false;
    };
  }, [loadBootstrap, loadUserWorkspaceData]);

  // Real-Time WebSocket Connection
  useEffect(() => {
    if (!user) {
      wsRef.current?.close();
      wsRef.current = null;
      return;
    }

    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;

    const connect = () => {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const token = getAuthToken();
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws${qs}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (selectedProjectId) {
          ws.send(JSON.stringify({ type: 'subscribe_project', projectId: selectedProjectId }));
        }
        pingTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data) as { type: string };
          if (
            payload.type === 'project:created' ||
            payload.type === 'project:updated' ||
            payload.type === 'project:published' ||
            payload.type === 'checklist:updated' ||
            payload.type === 'message:new' ||
            payload.type === 'file:uploaded' ||
            payload.type === 'billing:updated' ||
            payload.type === 'notification:new' ||
            payload.type === 'support:new_ticket'
          ) {
            setRealtimeTick((t) => t + 1);
            void refreshUser();
            void loadUserWorkspaceData();
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (pingTimer) clearInterval(pingTimer);
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (pingTimer) clearInterval(pingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user?.id, selectedProjectId, refreshUser, loadUserWorkspaceData]);

  const handleAuthenticated = async (authedUser: UserProfileData) => {
    setUser(authedUser);
    applyThemeToDocument(authedUser.theme_preference || 'dark');
    await loadBootstrap();
    await loadUserWorkspaceData();
    if (window.location.search) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setAuthToken(null);
    setUser(null);
    setProjects([]);
    setNotifications([]);
    setActiveView('home');
    applyThemeToDocument('dark');
  };

  const handleNavigate = (tab: string) => {
    setMobileMenuOpen(false);
    setShowUserMenu(false);
    setShowNotifications(false);
    setActiveView(tab as ActiveView);
  };

  const handleOpenProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    setActiveView('project_detail');
    setMobileMenuOpen(false);
  };

  const handleThemeChange = async (theme: ThemePreference) => {
    applyThemeToDocument(theme);
    await apiRequest('/api/account/profile', {
      method: 'PATCH',
      body: JSON.stringify({ themePreference: theme }),
    });
    await refreshUser();
  };

  const handleClaimOwnership = async () => {
    setOwnerClaimErr('');
    setClaimingOwner(true);
    try {
      const res = await apiRequest<{ user: UserProfileData }>('/api/auth/claim-owner', {
        method: 'POST',
        body: JSON.stringify({ setupKey: ownerClaimKey }),
      });
      setUser(res.user);
      await loadBootstrap();
      setActiveView('owner');
    } catch (err) {
      setOwnerClaimErr(err instanceof Error ? err.message : 'Unable to claim owner access.');
    } finally {
      setClaimingOwner(false);
    }
  };

  if (booting || !bootstrap) {
    return (
      <div className="min-h-screen bg-[#0B0D12] text-slate-200 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 rounded-full border-2 border-slate-700 border-t-blue-500 animate-spin" />
          <p className="text-sm font-medium text-slate-400">Loading BuildPromptAI...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        bootstrap={bootstrap}
        initialResetToken={initialResetToken}
        initialVerifyToken={initialVerifyToken}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const isOwnerOrStaff = user.role === 'owner' || user.role === 'staff';
  const unreadNotifCount = notifications.filter((n) => n.is_read === 0).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0D12] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Navigation Bar (3-zone contract) */}
      <header className="sticky top-0 z-40 bg-white/90 dark:bg-[#0B0D12]/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate('home')}
            className="text-left focus:outline-none shrink-0"
          >
            <BrandMark appName={bootstrap.branding.appName} size="md" />
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {(
              [
                ['home', 'Home'],
                ['projects', 'My Projects'],
                ['dashboard', 'Dashboard'],
                ['pricing', 'Pricing'],
                ['credits', 'Credits'],
                ['support', 'Support'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleNavigate(key)}
                className={`whitespace-nowrap shrink-0 transition-colors hover:text-slate-900 dark:hover:text-white ${
                  activeView === key
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : ''
                }`}
              >
                {label}
              </button>
            ))}
            {isOwnerOrStaff && (
              <button
                type="button"
                onClick={() => handleNavigate('owner')}
                className={`whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                  activeView === 'owner'
                    ? 'text-violet-600 dark:text-violet-400 font-semibold'
                    : 'text-violet-600/80 dark:text-violet-400/90 hover:text-violet-500'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                <span>Owner Studio</span>
              </button>
            )}
          </nav>

          {/* Zone 3: Primary Action + Account Controls */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('home')}
              className="hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Website</span>
            </button>

            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifications(!showNotifications);
                  setShowUserMenu(false);
                }}
                aria-label="Notifications"
                className="relative p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#1B1F2B] text-slate-600 dark:text-slate-300"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 rounded-full bg-blue-600 text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 shadow-xl p-4 space-y-3 z-50">
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold">Notifications</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest('/api/account/notifications/read-all', { method: 'POST' });
                        await loadUserWorkspaceData();
                      }}
                      className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">All caught up.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/account/notifications/${n.id}/read`, {
                              method: 'POST',
                            });
                            if (n.link_path.startsWith('project/')) {
                              handleOpenProject(n.link_path.replace('project/', ''));
                            } else if (n.link_path.startsWith('owner/') && isOwnerOrStaff) {
                              handleNavigate('owner');
                            } else if (n.link_path) {
                              handleNavigate(n.link_path);
                            }
                            setShowNotifications(false);
                            await loadUserWorkspaceData();
                          }}
                          className={`w-full text-left py-2.5 px-2 rounded-lg text-xs space-y-0.5 hover:bg-slate-50 dark:hover:bg-[#1B1F2B] ${
                            n.is_read === 0 ? 'bg-blue-500/5' : ''
                          }`}
                        >
                          <p className="font-semibold text-slate-900 dark:text-white">{n.title}</p>
                          <p className="text-slate-500 dark:text-slate-400">{n.body}</p>
                          <p className="text-[10px] font-mono text-slate-400">
                            {formatRelativeTime(n.created_at)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowUserMenu(!showUserMenu);
                  setShowNotifications(false);
                }}
                className="flex items-center gap-2 p-1.5 pr-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#1B1F2B]"
              >
                {user.avatar_url ? (
                  <img
                    src={user.avatar_url}
                    alt={user.display_name}
                    referrerPolicy="no-referrer"
                    className="h-7 w-7 rounded-lg object-cover"
                  />
                ) : (
                  <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 text-white text-xs font-bold flex items-center justify-center">
                    {(user.display_name || user.username).slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span className="hidden md:inline text-xs font-medium max-w-[100px] truncate">
                  {user.username}
                </span>
              </button>

              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 shadow-xl p-2 z-50 text-xs">
                  <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 mb-1">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {user.display_name || user.username}
                    </p>
                    <p className="text-slate-500 truncate">{user.email}</p>
                    <p className="mt-1 font-mono text-blue-600 dark:text-blue-400 flex items-center gap-1">
                      <Coins className="h-3 w-3" />
                      {user.credit_is_infinite === 1 ? (
                        <span className="inline-flex items-center gap-1">
                          <InfinityIcon className="h-3.5 w-3.5" /> Unlimited Credits
                        </span>
                      ) : (
                        <span>{user.credit_balance} credits</span>
                      )}
                    </p>
                  </div>

                  {[
                    ['dashboard', 'Dashboard Overview', Home],
                    ['active', 'Active Builds', FolderKanban],
                    ['completed', 'Completed Websites', FolderKanban],
                    ['billing', 'Billing & Plan', CreditCard],
                    ['settings', 'Account Settings', Settings],
                    ['support', 'Support', LifeBuoy],
                  ].map(([k, label, Icon]) => (
                    <button
                      key={String(k)}
                      type="button"
                      onClick={() => handleNavigate(String(k))}
                      className="w-full px-3 py-2 rounded-lg text-left flex items-center gap-2 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1B1F2B]"
                    >
                      <Icon className="h-3.5 w-3.5 text-slate-400" />
                      <span>{String(label)}</span>
                    </button>
                  ))}

                  {isOwnerOrStaff && (
                    <button
                      type="button"
                      onClick={() => handleNavigate('owner')}
                      className="w-full px-3 py-2 rounded-lg text-left flex items-center gap-2 text-violet-600 dark:text-violet-400 font-semibold hover:bg-violet-500/10"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      <span>Owner Building Studio</span>
                    </button>
                  )}

                  <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-1">
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full px-3 py-2 rounded-lg text-left flex items-center gap-2 text-red-500 hover:bg-red-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Mobile Drawer Trigger */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2.5 rounded-xl border border-slate-200 dark:border-slate-800"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0D12] px-4 py-3 space-y-1">
            {(
              [
                ['home', 'Home'],
                ['projects', 'My Projects'],
                ['dashboard', 'Dashboard'],
                ['active', 'Active Builds'],
                ['completed', 'Completed Websites'],
                ['pricing', 'Pricing'],
                ['credits', 'Credits'],
                ['billing', 'Billing'],
                ['settings', 'Settings'],
                ['support', 'Support'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => handleNavigate(k)}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-medium hover:bg-slate-100 dark:hover:bg-[#1B1F2B]"
              >
                {label}
              </button>
            ))}
            {isOwnerOrStaff && (
              <button
                type="button"
                onClick={() => handleNavigate('owner')}
                className="w-full text-left px-3 py-2.5 rounded-xl text-sm font-semibold text-violet-500 hover:bg-violet-500/10"
              >
                Owner Building Studio
              </button>
            )}
          </div>
        )}
      </header>

      {/* First-Run Secure Owner Claim Banner (only shown if no owner exists yet) */}
      {!bootstrap.hasOwner && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-6">
          <div className="p-4 sm:p-5 rounded-2xl bg-violet-500/10 border border-violet-500/30 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-mono font-bold text-violet-600 dark:text-violet-400">
                FIRST-RUN OWNER SETUP
              </p>
              <p className="text-sm text-slate-800 dark:text-slate-200">
                No platform owner has been claimed yet. Claim ownership with your current account ({user.email}) to unlock the Owner Building Studio, infinite credits, and automatic support email configuration.
              </p>
              {ownerClaimErr && <p className="text-xs text-red-500">{ownerClaimErr}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {bootstrap.ownerSetupKeyRequired && (
                <input
                  type="password"
                  value={ownerClaimKey}
                  onChange={(e) => setOwnerClaimKey(e.target.value)}
                  placeholder="Enter OWNER_SETUP_KEY"
                  className="px-3 py-2 rounded-xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-700 text-xs"
                />
              )}
              <button
                type="button"
                disabled={claimingOwner}
                onClick={handleClaimOwnership}
                className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold whitespace-nowrap"
              >
                {claimingOwner ? 'Claiming...' : 'Claim Platform Ownership'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl mx-auto w-full px-4 sm:px-6 py-8">
        {activeView === 'home' && (
          <CustomerHome
            user={user}
            bootstrap={bootstrap}
            projects={projects}
            announcements={announcements}
            onProjectSubmitted={async (project) => {
              await refreshUser();
              await loadUserWorkspaceData();
              handleOpenProject(project.id);
            }}
            onOpenProject={handleOpenProject}
            onNavigate={handleNavigate}
          />
        )}

        {activeView === 'project_detail' && selectedProjectId && (
          <LiveProjectView
            projectId={selectedProjectId}
            user={user}
            bootstrap={bootstrap}
            realtimeTick={realtimeTick}
            onBack={() => handleNavigate('projects')}
          />
        )}

        {(activeView === 'dashboard' ||
          activeView === 'projects' ||
          activeView === 'active' ||
          activeView === 'completed' ||
          activeView === 'pricing' ||
          activeView === 'credits' ||
          activeView === 'billing' ||
          activeView === 'settings' ||
          activeView === 'support') && (
          <CustomerDashboard
            activeSection={activeView}
            user={user}
            bootstrap={bootstrap}
            projects={projects}
            notifications={notifications}
            announcements={announcements}
            onRefreshUser={refreshUser}
            onOpenProject={handleOpenProject}
            onNavigate={handleNavigate}
            onThemeChange={handleThemeChange}
            onLogout={handleLogout}
          />
        )}

        {activeView === 'owner' && isOwnerOrStaff && (
          <OwnerDashboard
            user={user}
            realtimeTick={realtimeTick}
            onRefreshBootstrap={async () => {
              await loadBootstrap();
            }}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800/80 py-6 px-4 sm:px-6 mt-12">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {bootstrap.branding.appName}
            </span>
            <span aria-hidden="true">·</span>
            <span>{bootstrap.branding.tagline}</span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {bootstrap.branding.supportEmail && (
              <a
                href={`mailto:${bootstrap.branding.supportEmail}`}
                className="hover:text-slate-900 dark:hover:text-white"
              >
                Support: {bootstrap.branding.supportEmail}
              </a>
            )}
            <button
              type="button"
              onClick={() => handleNavigate('support')}
              className="hover:text-slate-900 dark:hover:text-white"
            >
              Help Center
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('pricing')}
              className="hover:text-slate-900 dark:hover:text-white"
            >
              Pricing
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
