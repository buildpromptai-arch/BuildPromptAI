import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, Mail, ShieldCheck, User } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import type { BootstrapInfo, UserProfileData } from '../types.ts';
import { BrandMark } from './BrandMark.tsx';

interface AuthScreenProps {
  bootstrap: BootstrapInfo;
  initialResetToken?: string;
  initialVerifyToken?: string;
  onAuthenticated: (user: UserProfileData) => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthScreen({
  bootstrap,
  initialResetToken = '',
  initialVerifyToken = '',
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialResetToken ? 'reset' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState(initialResetToken);
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [previewResetToken, setPreviewResetToken] = useState('');

  useEffect(() => {
    if (initialVerifyToken) {
      apiRequest<{ ok: boolean }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: initialVerifyToken }),
      })
        .then(() => {
          setNotice('Your email has been verified. You can sign in below.');
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Unable to verify email.');
        });
    }
  }, [initialVerifyToken]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost') &&
        origin !== window.location.origin
      ) {
        return;
      }
      if (event.data?.type === 'GOOGLE_AUTH_SUCCESS') {
        if (typeof event.data.token === 'string') {
          setAuthToken(event.data.token);
        }
        apiRequest<{ user: UserProfileData }>('/api/auth/me')
          .then((res) => {
            onAuthenticated(res.user);
          })
          .catch((err) => {
            setError(err instanceof Error ? err.message : 'Failed to load profile after Google sign-in.');
          });
      } else if (event.data?.type === 'GOOGLE_AUTH_ERROR') {
        setError(String(event.data.error || 'Google sign-in failed.'));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onAuthenticated]);

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    try {
      const { url } = await apiRequest<{ url: string }>('/api/auth/google/url');
      const popup = window.open(url, 'google_oauth_popup', 'width=540,height=680');
      if (!popup) {
        setError('Please allow popups for this site to sign in with Google.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In is unavailable.');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: UserProfileData }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ identifier, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await apiRequest<{
          token: string;
          user: UserProfileData;
          previewVerificationToken?: string;
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({ email, username, displayName, password }),
        });
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await apiRequest<{
          message: string;
          previewResetToken?: string;
        }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setNotice(res.message);
        if (res.previewResetToken) {
          setPreviewResetToken(res.previewResetToken);
          setResetToken(res.previewResetToken);
        }
      } else if (mode === 'reset') {
        await apiRequest('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, newPassword }),
        });
        setNotice('Password updated! You can now sign in with your new password.');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B0D12] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 py-6 flex items-center justify-between gap-8">
        <BrandMark appName={bootstrap.branding.appName} size="md" />
        <div className="flex items-center gap-4 text-sm text-slate-500 dark:text-slate-400">
          {bootstrap.branding.supportEmail && (
            <span className="hidden sm:inline whitespace-nowrap">
              Support: {bootstrap.branding.supportEmail}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'register' ? 'login' : 'register');
              setError('');
              setNotice('');
            }}
            className="text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
          >
            {mode === 'register' ? 'Sign in instead' : 'Create free account'}
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <section className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-blue-600 dark:text-blue-400">
            {bootstrap.branding.tagline}
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] [text-wrap:balance]">
            Describe your dream website. We&apos;ll build it for you.
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
            Submit a detailed prompt, communicate directly with the BuildPromptAI builder in your private project room, watch live checklist updates as your website is crafted, and receive your live launch link.
          </p>

          <div className="pt-2 space-y-3 border-t border-slate-200 dark:border-slate-800/80 text-sm text-slate-600 dark:text-slate-300">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
              <span>
                <strong className="text-slate-900 dark:text-white font-semibold">
                  {bootstrap.pricing.starterCredits} welcome credits
                </strong>{' '}
                credited automatically to every new account.
              </span>
            </div>
            <div className="flex items-start gap-3">
              <CheckCircle2 className="h-5 w-5 text-violet-500 shrink-0 mt-0.5" />
              <span>
                Real-time owner-operated build checklist, live project chat, and verified delivery links.
              </span>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-blue-500 shrink-0 mt-0.5" />
              <span>
                Private isolated project workspaces with secure session authentication.
              </span>
            </div>
          </div>
        </section>

        <section className="lg:col-span-6">
          <div className="bg-white dark:bg-[#13161F] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 max-w-md mx-auto w-full">
            <div className="mb-6">
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {mode === 'login' && 'Sign in to your account'}
                {mode === 'register' && 'Create your BuildPromptAI account'}
                {mode === 'forgot' && 'Reset your password'}
                {mode === 'reset' && 'Choose a new password'}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {mode === 'login' && 'Use Google or your email, username, and password.'}
                {mode === 'register' &&
                  `Start with ${bootstrap.pricing.starterCredits} free credits. Gmail addresses are welcome.`}
                {mode === 'forgot' && 'Enter your account email to receive recovery instructions.'}
                {mode === 'reset' && 'Paste your recovery token and set a new password.'}
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-600 dark:text-red-400">
                {error}
              </div>
            )}
            {notice && (
              <div className="mb-4 p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/30 text-sm text-blue-700 dark:text-blue-300 space-y-2">
                <p>{notice}</p>
                {previewResetToken && (
                  <div className="pt-1">
                    <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">
                      Recovery code (preview mode):
                    </p>
                    <code className="block font-mono text-xs bg-slate-900 text-slate-100 p-2 rounded-lg break-all">
                      {previewResetToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => setMode('reset')}
                      className="mt-2 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Continue to password reset
                    </button>
                  </div>
                )}
              </div>
            )}

            {(mode === 'login' || mode === 'register') && (
              <>
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1B1F2B] hover:bg-slate-100 dark:hover:bg-[#232838] text-sm font-medium text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2.5 transition-colors"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Continue with Google</span>
                </button>
                {!bootstrap.googleOAuthConfigured && (
                  <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1.5 text-center">
                    Google OAuth requires GOOGLE_CLIENT_ID &amp; GOOGLE_CLIENT_SECRET in Secrets; email registration works immediately.
                  </p>
                )}

                <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  <span>or continue with email</span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                </div>
              </>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'login' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Email or Username
                  </label>
                  <div className="relative">
                    <User className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="you@gmail.com or username"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              {mode === 'register' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Email Address (Gmail or any email)
                    </label>
                    <div className="relative">
                      <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Username
                      </label>
                      <input
                        type="text"
                        required
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="alexbuilder"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Alex Rivera"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </>
              )}

              {mode === 'forgot' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Account Email
                  </label>
                  <div className="relative">
                    <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

              {mode === 'reset' && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      Recovery Token
                    </label>
                    <input
                      type="text"
                      required
                      value={resetToken}
                      onChange={(e) => setResetToken(e.target.value)}
                      placeholder="Paste recovery token"
                      className="w-full px-3.5 py-2.5 rounded-xl font-mono text-xs bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      New Password (min 8 characters)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </>
              )}

              {(mode === 'login' || mode === 'register') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError('');
                          setNotice('');
                        }}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <KeyRound className="h-4 w-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'At least 8 characters' : '••••••••'}
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-slate-50 dark:bg-[#1B1F2B] border border-slate-200 dark:border-slate-700/80 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : mode === 'forgot'
                          ? 'Send Recovery Link'
                          : 'Update Password'}
                </span>
                {!loading && <ArrowRight className="h-4 w-4" />}
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              {mode === 'login' ? (
                <>
                  <span>New to BuildPromptAI?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                    }}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Register free
                  </button>
                </>
              ) : (
                <>
                  <span>Already have an account?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError('');
                    }}
                    className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
