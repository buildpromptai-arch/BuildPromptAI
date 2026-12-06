import { useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  Check,
  Coins,
  FileUp,
  Infinity as InfinityIcon,
  Layers,
  Megaphone,
  Paperclip,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { apiRequest, formatRelativeTime, uploadFileRequest } from '../lib/api.ts';
import type { AnnouncementItem, BootstrapInfo, ProjectSummary, UserProfileData } from '../types.ts';

interface CustomerHomeProps {
  user: UserProfileData;
  bootstrap: BootstrapInfo;
  projects: ProjectSummary[];
  announcements: AnnouncementItem[];
  onProjectSubmitted: (project: ProjectSummary) => void;
  onOpenProject: (projectId: string) => void;
  onNavigate: (tab: string) => void;
}

export function CustomerHome({
  user,
  bootstrap,
  projects,
  announcements,
  onProjectSubmitted,
  onOpenProject,
  onNavigate,
}: CustomerHomeProps) {
  const [projectName, setProjectName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [tierKey, setTierKey] = useState<'small' | 'medium' | 'large' | 'custom'>('medium');
  const [requestedPages, setRequestedPages] = useState('');
  const [colorsBranding, setColorsBranding] = useState('');
  const [mobileFriendly, setMobileFriendly] = useState(true);
  const [queuedFiles, setQueuedFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const creditCosts = bootstrap.pricing.creditCosts;
  const selectedCost = creditCosts[tierKey];
  const isInfinite = user.credit_is_infinite === 1;
  const canAfford = isInfinite || selectedCost === 0 || user.credit_balance >= selectedCost;

  const tiers: Array<{
    key: 'small' | 'medium' | 'large' | 'custom';
    label: string;
    detail: string;
    cost: number;
  }> = [
    { key: 'small', label: 'Small Website', detail: '1-3 pages, landing page', cost: creditCosts.small },
    { key: 'medium', label: 'Medium Website', detail: '4-8 pages, custom UI', cost: creditCosts.medium },
    { key: 'large', label: 'Large Website', detail: 'Full web app & portal', cost: creditCosts.large },
    { key: 'custom', label: 'Custom Application', detail: 'Scoped by owner quote', cost: creditCosts.custom },
  ];

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const incoming = Array.from(e.target.files);
    setQueuedFiles((prev) => [...prev, ...incoming].slice(0, 6));
    e.target.value = '';
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!canAfford) {
      setError(`You need ${selectedCost} credits for a ${tierKey} build. Purchase credits or pick a smaller tier.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ project: ProjectSummary }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: projectName,
          prompt,
          tierKey,
          requestedPages,
          colorsBranding,
          mobileFriendly,
        }),
      });

      for (const file of queuedFiles) {
        await uploadFileRequest(`/api/projects/${res.project.id}/files`, file, 'file', {
          category: 'attachment',
        });
      }

      setProjectName('');
      setPrompt('');
      setRequestedPages('');
      setColorsBranding('');
      setQueuedFiles([]);
      onProjectSubmitted(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit build request. No credits were charged.');
    } finally {
      setSubmitting(false);
    }
  };

  const recentProjects = projects.slice(0, 4);

  return (
    <div className="space-y-10">
      {announcements.length > 0 && (
        <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl px-4 py-3 flex items-start gap-3">
          <Megaphone className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <span className="font-semibold text-slate-900 dark:text-white mr-2">
              {announcements[0].title}:
            </span>
            <span className="text-slate-600 dark:text-slate-300">{announcements[0].content}</span>
          </div>
        </div>
      )}

      <section className="max-w-4xl mx-auto">
        <div className="text-center space-y-3 mb-8">
          <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
            {bootstrap.branding.tagline}
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            Describe your dream website. We&apos;ll build it for you.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
            Your prompt goes directly to the BuildPromptAI builder. Follow every checklist milestone in real time, chat directly inside your project room, and launch when ready.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6"
        >
          {error && (
            <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-7">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Project Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="e.g., Horizon Coffee Roasters Storefront"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="md:col-span-5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Specific Pages Requested
              </label>
              <input
                type="text"
                value={requestedPages}
                onChange={(e) => setRequestedPages(e.target.value)}
                placeholder="Home, Pricing, About, Contact"
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Website Prompt &amp; Detailed Requirements
            </label>
            <textarea
              required
              minLength={15}
              maxLength={15000}
              rows={7}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the website or application you want us to build..."
              className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
            />
            <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
              <span>Include features, target audience, user flows, and any inspiration.</span>
              <span className="tabular-nums font-mono">{prompt.length} / 15,000</span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-7">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Colors &amp; Branding Preferences
              </label>
              <input
                type="text"
                value={colorsBranding}
                onChange={(e) => setColorsBranding(e.target.value)}
                placeholder="Deep navy, warm cream, minimalist serif typography..."
                className="w-full px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="md:col-span-5">
              <label className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 cursor-pointer">
                <span className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <Smartphone className="h-4 w-4 text-blue-500" />
                  Mobile-friendly layout
                </span>
                <input
                  type="checkbox"
                  checked={mobileFriendly}
                  onChange={(e) => setMobileFriendly(e.target.checked)}
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
              Project Scope &amp; Credit Cost
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {tiers.map((t) => {
                const active = tierKey === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTierKey(t.key)}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      active
                        ? 'border-blue-600 bg-blue-600/10 dark:bg-blue-500/15'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#1B1F2B] hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-white">
                        {t.label}
                      </span>
                      {active && <Check className="h-4 w-4 text-blue-500 shrink-0" />}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.detail}</p>
                    <p className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 mt-2 tabular-nums">
                      {t.cost === 0 ? 'Custom quote' : `${t.cost} credits`}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1B1F2B] text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition-colors">
                <FileUp className="h-4 w-4 text-blue-500" />
                <span>Attach reference files (logo, brief, PDF, ZIP)</span>
                <input
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.pdf,.txt,.md,.zip,.json,.csv"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
              {queuedFiles.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {queuedFiles.map((f, idx) => (
                    <span
                      key={`${f.name}-${idx}`}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#1B1F2B] px-2.5 py-1 rounded-lg"
                    >
                      <Paperclip className="h-3 w-3" />
                      <span className="max-w-[150px] truncate">{f.name}</span>
                      <button
                        type="button"
                        onClick={() => setQueuedFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Coins className="h-4 w-4 text-blue-500" />
                <span>Cost:</span>
                <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                  {isInfinite ? '0 (Owner Unlimited)' : selectedCost === 0 ? 'Custom quote' : `${selectedCost} credits`}
                </strong>
              </div>
              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                ·
              </span>
              <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span>Available balance:</span>
                {isInfinite ? (
                  <strong className="inline-flex items-center gap-1 font-mono text-violet-600 dark:text-violet-400">
                    <InfinityIcon className="h-4 w-4" /> Unlimited
                  </strong>
                ) : (
                  <strong
                    className={`font-mono tabular-nums ${
                      canAfford ? 'text-slate-900 dark:text-white' : 'text-red-500'
                    }`}
                  >
                    {user.credit_balance} credits
                  </strong>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              {!canAfford && (
                <button
                  type="button"
                  onClick={() => onNavigate('credits')}
                  className="px-4 py-2.5 rounded-xl border border-blue-500/40 text-sm font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 whitespace-nowrap"
                >
                  Get Credits
                </button>
              )}
              <button
                type="submit"
                disabled={submitting || !canAfford}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold text-sm inline-flex items-center gap-2 transition-all disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <span>{submitting ? 'Submitting Request...' : 'Submit Build Request'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </form>
      </section>

      <section className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-mono text-blue-600 dark:text-blue-400 mb-2">01. Submit Prompt</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Sent straight to our builder
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Your complete specification and files land directly in the BuildPromptAI owner workspace with a dedicated project chat.
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-mono text-violet-600 dark:text-violet-400 mb-2">02. Live Progress</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Watch real milestones
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            As the owner designs, codes, and tests your site, your live checklist and build indicator update instantly without refreshing.
          </p>
        </div>
        <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-mono text-blue-600 dark:text-blue-400 mb-2">03. Launch &amp; Deliver</p>
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Live URL, ZIP &amp; revisions
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Receive your published website link, interactive preview, downloadable assets, and ongoing change requests in one place.
          </p>
        </div>
      </section>

      {recentProjects.length > 0 && (
        <section className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Your Recent Projects
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('projects')}
              className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              View all projects
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {recentProjects.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenProject(p.id)}
                className="text-left p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 hover:border-blue-500/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="font-display font-semibold text-slate-900 dark:text-white truncate">
                      {p.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                      {p.project_code} · {p.status} · {p.progress_percent}%
                    </p>
                  </div>
                  <Layers className="h-4 w-4 text-slate-400 shrink-0 mt-1" />
                </div>
                <div className="mt-3 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all"
                    style={{ width: `${p.progress_percent}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2.5 truncate">
                  Updated {formatRelativeTime(p.updated_at)} · {p.latest_progress_message}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
