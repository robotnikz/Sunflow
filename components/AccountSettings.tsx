import React, { useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { changeAdminPassword, logoutAdmin } from '../services/api';
import { useI18n } from '../services/i18n';
import { useToast } from './Toaster';
import { MIN_PASSWORD_LENGTH } from './AuthDialog';

interface AccountSettingsProps {
  onSignedOut: () => void;
}

/** "Admin access" block in the settings: change the admin password or sign out. */
const AccountSettings: React.FC<AccountSettingsProps> = ({ onSignedOut }) => {
  const { t } = useI18n();
  const { push } = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  const change = async () => {
    if (next.length < MIN_PASSWORD_LENGTH) {
      push({ type: 'error', title: t('Password not changed'), message: t('The password needs at least 8 characters.') });
      return;
    }
    setBusy(true);
    try {
      await changeAdminPassword(current, next);
      setCurrent('');
      setNext('');
      push({ type: 'success', title: t('Password changed'), message: t('Other devices have been signed out.') });
    } catch {
      push({ type: 'error', title: t('Password not changed'), message: t('Check the current password.') });
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await logoutAdmin();
    onSignedOut();
  };

  const inputClass =
    'w-full bg-slate-900 border border-slate-600 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-yellow-500';

  return (
    <div className="space-y-4 pt-2">
      <h3 className="text-slate-300 font-bold border-b border-slate-700 pb-2 flex items-center gap-2">
        <KeyRound size={18} /> {t('Admin access')}
      </h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="sunflow-current-password" className="block text-sm font-medium text-slate-400 mb-2">
            {t('Current password')}
          </label>
          <input
            id="sunflow-current-password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="sunflow-new-password" className="block text-sm font-medium text-slate-400 mb-2">
            {t('New password')}
          </label>
          <input
            id="sunflow-new-password"
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>
      <div className="flex flex-wrap justify-end gap-3">
        <button
          type="button"
          onClick={signOut}
          className="flex items-center gap-2 px-4 py-2 text-slate-300 rounded-lg border border-slate-600 hover:bg-slate-700 transition"
        >
          <LogOut size={16} /> {t('Sign out')}
        </button>
        <button
          type="button"
          onClick={change}
          disabled={busy || !current || !next}
          className="px-4 py-2 bg-slate-700 text-white font-semibold rounded-lg hover:bg-slate-600 transition disabled:opacity-50"
        >
          {t('Change password')}
        </button>
      </div>
    </div>
  );
};

export default AccountSettings;
