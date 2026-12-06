import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileText,
  MessageSquare,
  Paperclip,
  PauseCircle,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import {
  apiRequest,
  formatExactTimestamp,
  formatRelativeTime,
  uploadFileRequest,
} from '../lib/api.ts';
import type {
  BootstrapInfo,
  ChecklistItem,
  ProjectDelivery,
  ProjectFile,
  ProjectMessage,
  ProjectSummary,
  UserProfileData,
} from '../types.ts';

interface LiveProjectViewProps {
  projectId: string;
  user: UserProfileData;
  bootstrap: BootstrapInfo;
  realtimeTick: number;
  onBack: () => void;
}

function renderMessageWithLinks(text: string) {
  const urlRegex = /(https?:\/\/[^\s<>"']+)/g;
  const parts = text.split(urlRegex);
  return parts.map((part, idx) => {
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="underline text-blue-500 dark:text-blue-400 hover:text-blue-400 break-all"
        >
          {part}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function LiveProjectView({
  projectId,
  user,
  bootstrap,
  realtimeTick,
  onBack,
}: LiveProjectViewProps) {
  const [project, setProject] = useState<ProjectSummary | null>(null);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [messages, setMessages] = useState<ProjectMessage[]>([]);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [deliveries, setDeliveries] = useState<ProjectDelivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [chatText, setChatText] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showChangeModal, setShowChangeModal] = useState(false);
  const [changeDescription, setChangeDescription] = useState('');
  const [submittingChange, setSubmittingChange] = useState(false);
  const [showPromptDetails, setShowPromptDetails] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);

  const fetchProjectData = useCallback(async () => {
    try {
      const data = await apiRequest<{
        project: ProjectSummary;
        checklist: ChecklistItem[];
        messages: ProjectMessage[];
        files: ProjectFile[];
        deliveries: ProjectDelivery[];
      }>(`/api/projects/${projectId}`);

      setProject(data.project);
      setChecklist(data.checklist);
      setMessages(data.messages);
      setFiles(data.files);
      setDeliveries(data.deliveries);
      setError('');

      await apiRequest(`/api/projects/${projectId}/messages/read`, { method: 'POST' });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project.');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void fetchProjectData();
  }, [fetchProjectData, realtimeTick]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    setSendingMsg(true);
    try {
      const res = await apiRequest<{ message: ProjectMessage }>(`/api/projects/${projectId}/messages`, {
        method: 'POST',
        body: JSON.stringify({ content: chatText.trim() }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setChatText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSendingMsg(false);
    }
  };

  const handleChatFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const uploaded = await uploadFileRequest<{ file: ProjectFile }>(
        `/api/projects/${projectId}/files`,
        file,
        'file',
        { category: 'attachment' }
      );
      setFiles((prev) => [uploaded.file, ...prev]);

      const msgRes = await apiRequest<{ message: ProjectMessage }>(`/api/projects/${projectId}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: `Uploaded attachment: ${uploaded.file.file_name}`,
          attachmentUrl: uploaded.file.url,
          attachmentName: uploaded.file.file_name,
        }),
      });
      setMessages((prev) => (prev.some((m) => m.id === msgRes.message.id) ? prev : [...prev, msgRes.message]));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleCopyLink = async () => {
    if (!project?.published_url) return;
    try {
      await navigator.clipboard.writeText(project.published_url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSubmitChangeRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!changeDescription.trim()) return;
    setSubmittingChange(true);
    try {
      await apiRequest(`/api/projects/${projectId}/change-request`, {
        method: 'POST',
        body: JSON.stringify({ description: changeDescription.trim() }),
      });
      setChangeDescription('');
      setShowChangeModal(false);
      await fetchProjectData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit change request.');
    } finally {
      setSubmittingChange(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-slate-400">
        <RefreshCw className="h-6 w-6 animate-spin text-blue-500" />
        <p className="text-sm">Loading project workspace...</p>
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-4">
        <p className="text-sm text-red-500">{error}</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-medium"
        >
          Back to Projects
        </button>
      </div>
    );
  }

  if (!project) return null;

  const isPublished = project.status === 'Published' || project.status === 'Completed';
  const isActivelyWorking = project.is_actively_working === 1;
  const isNewWaiting = project.status === 'New Request' && !isActivelyWorking;
  const currentStep = checklist.find((c) => c.status === 'in_progress');
  const completedCount = checklist.filter((c) => c.status === 'completed').length;
  const progressPercent = checklist.length ? Math.round((completedCount / checklist.length) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-[#1B1F2B] text-slate-600 dark:text-slate-300 shrink-0"
            aria-label="Back to projects"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white truncate">
              {project.name}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              {project.project_code} · Status: {project.status} · Last updated {formatRelativeTime(project.updated_at)}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowPromptDetails(!showPromptDetails)}
          className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1B1F2B] whitespace-nowrap"
        >
          {showPromptDetails ? 'Hide Original Prompt' : 'View Original Prompt'}
        </button>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-500">
          {error}
        </div>
      )}

      {showPromptDetails && (
        <div className="p-5 rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono">
            <span>Tier: {project.tier_key.toUpperCase()}</span>
            <span>·</span>
            <span>Cost: {project.credit_cost} credits ({project.credit_status})</span>
            {project.requested_pages && (
              <>
                <span>·</span>
                <span>Pages: {project.requested_pages}</span>
              </>
            )}
            {project.colors_branding && (
              <>
                <span>·</span>
                <span>Branding: {project.colors_branding}</span>
              </>
            )}
          </div>
          <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
            {project.prompt}
          </p>
        </div>
      )}

      {/* Live Status Hero Card */}
      {isPublished && project.published_url ? (
        <div className="rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="p-6 sm:p-8 bg-gradient-to-r from-blue-600/10 via-violet-600/10 to-transparent border-b border-slate-200 dark:border-slate-800">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="h-4 w-4" />
                  <span>Website Published</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  Your website is ready!
                </h2>
                <p className="text-sm font-mono text-blue-600 dark:text-blue-400 break-all">
                  {project.published_url}
                </p>
                {project.delivery_notes && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 pt-1 max-w-2xl">
                    {project.delivery_notes}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <a
                  href={project.published_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <span>Open Website</span>
                  <ExternalLink className="h-4 w-4" />
                </a>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1B1F2B] hover:bg-slate-50 dark:hover:bg-[#232838] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
                >
                  {copiedUrl ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedUrl ? 'Copied' : 'Copy Website Link'}</span>
                </button>
                {project.zip_url && (
                  <a
                    href={project.zip_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1B1F2B] hover:bg-slate-50 dark:hover:bg-[#232838] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Download ZIP</span>
                  </a>
                )}
                {project.apk_url && (
                  <a
                    href={project.apk_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1B1F2B] hover:bg-slate-50 dark:hover:bg-[#232838] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <Smartphone className="h-4 w-4" />
                    <span>Download APK</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => chatInputRef.current?.focus()}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap hover:bg-slate-50 dark:hover:bg-[#1B1F2B]"
                >
                  <MessageSquare className="h-4 w-4" />
                  <span>Message Owner</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowChangeModal(true)}
                  className="px-4 py-2.5 rounded-xl border border-blue-500/40 text-blue-600 dark:text-blue-400 text-sm font-medium hover:bg-blue-500/10 whitespace-nowrap"
                >
                  Request Changes
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-6 bg-slate-50 dark:bg-[#0B0D12]">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-[#13161F]">
              <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono truncate">{project.preview_url || project.published_url}</span>
                <a
                  href={project.preview_url || project.published_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 ml-3"
                >
                  Open in new tab
                </a>
              </div>
              <iframe
                title={`Preview of ${project.name}`}
                src={project.preview_url || project.published_url}
                className="w-full h-[420px] bg-white"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              />
              {project.watermark_enabled === 1 && bootstrap.branding.watermarkEnabledGlobally && (
                <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#13161F] flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                  <a
                    href="/"
                    className="hover:text-slate-900 dark:hover:text-white transition-colors"
                  >
                    {bootstrap.branding.watermarkText}
                  </a>
                  <span>Free plan footer · Upgrade to Pro to disable</span>
                </div>
              )}
            </div>
            {deliveries.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-3 font-mono tabular-nums">
                Published {formatExactTimestamp(deliveries[0].published_at)} · Watermark:{' '}
                {deliveries[0].watermark_applied === 1 ? 'Enabled (Free)' : 'Removed (Pro/Business)'}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 p-6 sm:p-10">
          <div className="flex flex-col md:flex-row items-center gap-8">
            <div className="relative h-32 w-32 shrink-0 flex items-center justify-center">
              {isActivelyWorking ? (
                <>
                  <div className="absolute inset-0 rounded-full border-4 border-slate-200 dark:border-slate-800" />
                  <div className="absolute inset-0 rounded-full border-4 border-transparent border-t-blue-500 border-r-violet-500 animate-spin-slow" />
                  <div className="absolute inset-3 rounded-full border-2 border-transparent border-b-blue-400 border-l-violet-400 animate-spin-reverse" />
                  <span className="font-mono text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {progressPercent}%
                  </span>
                </>
              ) : (
                <div className="h-28 w-28 rounded-full border-4 border-slate-200 dark:border-slate-800 flex flex-col items-center justify-center bg-slate-50 dark:bg-[#1B1F2B]">
                  {isNewWaiting ? (
                    <Clock className="h-7 w-7 text-blue-500 mb-1" />
                  ) : (
                    <PauseCircle className="h-7 w-7 text-amber-500 mb-1" />
                  )}
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                    {progressPercent}%
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-2 text-center md:text-left flex-1">
              {isActivelyWorking ? (
                <>
                  <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    Active Build Session
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Your website is being built.
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    BuildPromptAI is working on your project. Watch milestones update live below as each step is completed.
                  </p>
                </>
              ) : isNewWaiting ? (
                <>
                  <p className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                    Queued for BuildPromptAI Builder
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    Your request has been received!
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    BuildPromptAI is preparing your project. Use the project chat anytime to share extra details or files.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                    Status: {project.status}
                  </p>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Your project is currently waiting for its next update.
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    The builder is currently paused or awaiting feedback. Real-time updates appear automatically here when work resumes.
                  </p>
                </>
              )}

              <div className="pt-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Latest owner update:{' '}
                  <span className="text-slate-800 dark:text-slate-200 font-medium">
                    {project.latest_progress_message || 'No progress note posted yet.'}
                  </span>
                </p>
                {currentStep && (
                  <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                    Current task: {currentStep.title}
                  </p>
                )}
              </div>

              {project.preview_url && (
                <div className="pt-2">
                  <a
                    href={project.preview_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    <span>Open Work-in-Progress Preview</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Checklist + Real-Time Project Chat */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Progress Checklist */}
        <section className="lg:col-span-5 bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Live Build Checklist
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {completedCount} of {checklist.length} tasks completed ({progressPercent}%)
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {formatRelativeTime(project.updated_at)}
            </span>
          </div>

          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-600 to-violet-600 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <ul className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {checklist.map((step) => {
              const isDone = step.status === 'completed';
              const isCurrent = step.status === 'in_progress';
              return (
                <li key={step.id} className="py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : isCurrent ? (
                      <RefreshCw className="h-4 w-4 text-blue-500 animate-spin shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="h-4 w-4 text-slate-300 dark:text-slate-600 shrink-0 mt-0.5" />
                    )}
                    <span
                      className={`text-sm ${
                        isDone
                          ? 'text-slate-500 dark:text-slate-400 line-through'
                          : isCurrent
                            ? 'text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {step.title}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">
                    {isDone ? 'Done' : isCurrent ? 'Working' : 'Upcoming'}
                  </span>
                </li>
              );
            })}
          </ul>

          {files.length > 0 && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Project Files &amp; Deliverables
              </h4>
              <ul className="space-y-1.5">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 truncate">
                      <FileText className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                      <span className="truncate">{f.file_name}</span>
                    </span>
                    <a
                      href={f.url}
                      className="text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      Download
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Real-Time Project Chat */}
        <section className="lg:col-span-7 bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col h-[620px]">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Project Chat
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Private direct line with the BuildPromptAI owner
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {messages.length} messages
            </span>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-sm">
                <MessageSquare className="h-8 w-8 mb-2 opacity-50" />
                <p>No messages yet. Ask a question or share extra design notes below.</p>
              </div>
            ) : (
              messages.map((m) => {
                const isMine = m.sender_id === user.id;
                const isOwnerSender = m.sender_role === 'owner' || m.sender_role === 'staff';
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 text-[11px] text-slate-400 mb-1 px-1">
                      <span className="font-medium text-slate-600 dark:text-slate-300">
                        {isMine ? 'You' : isOwnerSender ? 'BuildPromptAI Owner' : m.sender_display_name || m.sender_username}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatExactTimestamp(m.created_at)}</span>
                    </div>
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        isMine
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 dark:bg-[#1B1F2B] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700/60'
                      }`}
                    >
                      {renderMessageWithLinks(m.content)}
                      {m.attachment_url && (
                        <div className="mt-2 pt-2 border-t border-white/20 dark:border-slate-700">
                          <a
                            href={m.attachment_url}
                            className={`inline-flex items-center gap-1.5 text-xs underline ${
                              isMine ? 'text-white' : 'text-blue-500 dark:text-blue-400'
                            }`}
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            <span>{m.attachment_name || 'Download Attachment'}</span>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleSendMessage}
            className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2.5"
          >
            <label
              className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-[#1B1F2B] text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
              title="Attach file"
            >
              <Paperclip className={`h-4 w-4 ${uploadingFile ? 'animate-pulse text-blue-500' : ''}`} />
              <input
                type="file"
                disabled={uploadingFile}
                accept=".png,.jpg,.jpeg,.webp,.gif,.svg,.pdf,.txt,.md,.zip,.json,.csv"
                onChange={handleChatFileUpload}
                className="hidden"
              />
            </label>
            <input
              ref={chatInputRef}
              type="text"
              value={chatText}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Write a message or describe an update..."
              className="flex-1 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={sendingMsg || !chatText.trim()}
              className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </section>
      </div>

      {/* Change Request Modal */}
      {showChangeModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Request Website Changes
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Explain what you would like updated on {project.name}. Your request will be sent straight to the builder and added to your project chat.
            </p>
            <form onSubmit={handleSubmitChangeRequest} className="space-y-4">
              <textarea
                required
                minLength={5}
                rows={4}
                value={changeDescription}
                onChange={(e) => setChangeDescription(e.target.value)}
                placeholder="Describe the changes, copy edits, or layout adjustments..."
                className="w-full px-4 py-3 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowChangeModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingChange}
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold disabled:opacity-50"
                >
                  {submittingChange ? 'Sending...' : 'Send Change Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
