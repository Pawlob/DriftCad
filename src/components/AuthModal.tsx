import { AlertCircle, ArrowRight, ShieldCheck, UserCheck, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  DEMO_ADMIN_EMAIL,
  loginAsAdminDemo,
  loginUser,
  registerUser,
  type PublicUser,
  type StudioRole,
} from '../utils/authService';
import { recordActivityEvent } from '../utils/adminService';
import { DriftcadLogo } from './DriftcadLogo';

const STUDIO_ROLES: StudioRole[] = [
  'Student',
  'Architect',
  'Urban Planner',
  'Interior Designer',
  'Instructor',
];

interface AuthModalProps {
  open: boolean;
  allowGuestMode: boolean;
  initialMode?: 'login' | 'signup';
  onClose: () => void;
  onAuthenticated: (user: PublicUser, isNewSignup: boolean) => void;
}

export function AuthModal({
  open,
  allowGuestMode,
  initialMode = 'login',
  onClose,
  onAuthenticated,
}: AuthModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [studioOrUniversity, setStudioOrUniversity] = useState('');
  const [role, setRole] = useState<StudioRole>('Architect');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setError(null);
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && allowGuestMode) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, allowGuestMode, onClose]);

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'login') {
      const res = loginUser(email, password);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      recordActivityEvent({
        type: 'login',
        actorName: res.data.fullName,
        actorEmail: res.data.email,
        summary: `Signed in (${res.data.systemRole === 'admin' ? 'Admin' : res.data.role})`,
        detail: res.data.studioOrUniversity,
      });
      onAuthenticated(res.data, false);
      onClose();
      return;
    }

    const res = registerUser({
      fullName,
      email,
      password,
      studioOrUniversity,
      role,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    recordActivityEvent({
      type: 'signup',
      actorName: res.data.fullName,
      actorEmail: res.data.email,
      summary: `New ${res.data.role} account registered`,
      detail: res.data.studioOrUniversity,
    });
    onAuthenticated(res.data, true);
    onClose();
  };

  const handleAdminDemo = () => {
    setError(null);
    const res = loginAsAdminDemo();
    if (!res.ok) {
      setError(res.error);
      return;
    }
    recordActivityEvent({
      type: 'login',
      actorName: res.data.fullName,
      actorEmail: res.data.email,
      summary: 'Switched to Admin Demo session',
      detail: res.data.studioOrUniversity,
    });
    onAuthenticated(res.data, false);
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      data-testid="auth-modal"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && allowGuestMode) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <DriftcadLogo size={24} />
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Driftcad Studio
              </span>
            </div>
            <h2
              id="auth-modal-title"
              className="text-lg font-semibold text-slate-900 dark:text-slate-100"
            >
              {mode === 'login' ? 'Sign in to your account' : 'Create a studio account'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {mode === 'login'
                ? 'Access your projects, templates, or the Admin Panel.'
                : 'Track ownership across site studies, zoning, and exports.'}
            </p>
          </div>
          {allowGuestMode && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close sign in dialog"
              className="w-7 h-7 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Mode Switcher */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`h-8 text-xs font-semibold rounded transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`h-8 text-xs font-semibold rounded transition-colors cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Create Account
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {mode === 'signup' && (
            <>
              <div>
                <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Jordan Patel"
                  className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Studio / University
                  </label>
                  <input
                    type="text"
                    value={studioOrUniversity}
                    onChange={(e) => setStudioOrUniversity(e.target.value)}
                    placeholder="e.g. MIT Architecture"
                    className="w-full h-9 px-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Role
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as StudioRole)}
                    className="w-full h-9 px-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  >
                    {STUDIO_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Email Address
            </label>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@studio.com"
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'login' ? 'Enter password' : 'At least 6 characters'}
              className="w-full h-9 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <button
            type="submit"
            data-testid="auth-submit-btn"
            className="w-full h-9 rounded-md bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        {/* Admin Demo Quick-Login & Guest Access */}
        <div className="px-6 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <button
            type="button"
            data-testid="btn-switch-admin-demo"
            onClick={handleAdminDemo}
            className="w-full h-9 px-3 rounded-md border border-indigo-200 dark:border-indigo-700/80 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-800 dark:text-indigo-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Switch to Admin Demo ({DEMO_ADMIN_EMAIL})</span>
          </button>

          {allowGuestMode ? (
            <button
              type="button"
              onClick={onClose}
              className="w-full h-8 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Continue in Guest Mode</span>
            </button>
          ) : (
            <p className="text-[11px] text-center text-amber-700 dark:text-amber-400">
              Guest access is currently disabled by the site administrator.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
