import React, { useState } from 'react';
import { Lock, X } from 'lucide-react';
import { loginAdmin, setupAdminPassword } from '../services/api';
import { useI18n } from '../services/i18n';

export const MIN_PASSWORD_LENGTH = 8;

interface AuthDialogProps {
  mode: 'setup' | 'login';
  onSuccess: () => void;
  onCancel: () => void;
}

/** Asks for the admin password before settings can be changed (or sets it on first use). */
const AuthDialog: React.FC<AuthDialogProps> = ({ mode, onSuccess, onCancel }) => {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isSetup = mode === 'setup';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isSetup) {
      if (password.length < MIN_PASSWORD_LENGTH) {
        setError(t('The password needs at least 8 characters.'));
        return;
      }
      if (password !== confirm) {
        setError(t('The passwords do not match.'));
        return;
      }
    }
    setBusy(true);
    try {
      if (isSetup) await setupAdminPassword(password);
      else await loginAdmin(password);
      onSuccess();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(isSetup ? t(message || 'Setting the password failed') : t('Wrong password.'));
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full bg-slate-900 border border-slate-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-yellow-500';

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sunflow-auth-title"
        className="bg-slate-800 rounded-2xl border border-slate-700 w-full max-w-md shadow-2xl overflow-hidden"
      >
        <div className="p-6 border-b border-slate-700 flex justify-between items-center bg-slate-900/50">
          <h2 id="sunflow-auth-title" className="text-xl font-bold text-white flex items-center gap-2">
            <Lock size={20} className="text-yellow-500" />
            {isSetup ? t('Set admin password') : t('Admin login')}
          </h2>
          <button type="button" aria-label={t('Close')} onClick={onCancel} className="text-slate-400 hover:text-white">
            <X size={24} />
          </button>
        </div>
        <form onSubmit={submit} className="p-6 space-y-4">
          <p className="text-sm text-slate-400">
            {isSetup
              ? t('Protect your settings: choose a password. Everyone can still view the dashboard, but only you can change settings.')
              : t('Enter the admin password to change settings.')}
          </p>
          <div>
            <label htmlFor="sunflow-auth-password" className="block text-sm font-medium text-slate-400 mb-2">
              {t('Password')}
            </label>
            <input
              id="sunflow-auth-password"
              type="password"
              autoComplete={isSetup ? 'new-password' : 'current-password'}
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
            />
          </div>
          {isSetup && (
            <div>
              <label htmlFor="sunflow-auth-confirm" className="block text-sm font-medium text-slate-400 mb-2">
                {t('Repeat password')}
              </label>
              <input
                id="sunflow-auth-confirm"
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className={inputClass}
              />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          )}
          <div className="pt-2 flex justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-slate-300 rounded-lg border border-slate-600 hover:bg-slate-700 transition"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-6 py-2 bg-yellow-500 text-slate-900 font-bold rounded-lg hover:bg-yellow-400 transition disabled:opacity-60"
            >
              {isSetup ? t('Set password') : t('Log in')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AuthDialog;
