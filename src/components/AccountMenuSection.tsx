// Profile menu section: accounts signed in on this browser (switch between them, add another),
// change password (with OTP), and sign out of every account.
import React, { useState } from 'react';
import { Check, UserPlus, KeyRound, LogOut, X, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase() || 'U';

export function AccountMenuSection({ onDone, variant = 'light' }: { onDone: () => void; variant?: 'light' | 'metro' }) {
  const { currentUser, savedAccounts, switchAccount, addAccount, forgetAccount, logoutAll, openPasswordDialog } = useAuth();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);
  const [busyUid, setBusyUid] = useState('');
  const [note, setNote] = useState('');

  const others = savedAccounts.filter(a => a.uid !== currentUser?.uid);
  const item = variant === 'metro'
    ? 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
    : 'hover:bg-slate-100 text-slate-800';
  const muted = variant === 'metro' ? 'text-slate-600 dark:text-slate-400' : 'text-slate-600';

  const pick = async (uid: string, email: string) => {
    setBusyUid(uid); setNote('');
    const r = await switchAccount(uid);
    setBusyUid('');
    if (r.success) return; // the page reloads as the other account
    if (r.needsLogin) {
      onDone();
      addAccount(email);
      return;
    }
    setNote(r.error || tr('تعذر التبديل.', 'Could not switch.'));
  };

  return (
    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 mb-2" data-testid="account-menu">
      <p className={`text-[11px] font-bold px-2 mb-1.5 ${muted}`}>{tr('الحسابات على هذا الجهاز', 'Accounts on this device')}</p>
      <ul className="space-y-1" aria-label={tr('الحسابات على هذا الجهاز', 'Accounts on this device')}>
        {currentUser && (
          <li className="flex items-center gap-2 p-1.5 px-2 rounded-lg bg-blue-50 dark:bg-blue-900/40 text-blue-900 dark:text-blue-100" aria-current="true">
            <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 bg-blue-800 text-white`} aria-hidden="true">{initials(currentUser.fullName || '')}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold truncate">{currentUser.fullName}</span>
              <span className="block text-[10px] truncate" dir="ltr">{currentUser.email}</span>
            </span>
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="sr-only">{tr('الحساب الحالي', 'Current account')}</span>
          </li>
        )}
        {others.map(a => (
          <li key={a.uid} className="flex items-center gap-1">
            <button type="button" onClick={() => pick(a.uid, a.email)} disabled={!!busyUid} data-account={a.email}
              className={`flex-1 min-w-0 flex items-center gap-2 p-1.5 px-2 rounded-lg text-start transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${item}`}>
              <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 bg-slate-700 text-white`} aria-hidden="true">{initials(a.fullName)}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold truncate">{tr('التبديل إلى ', 'Switch to ')}{a.fullName}</span>
                <span className={`block text-[10px] truncate ${muted}`}>{a.token ? <span dir="ltr">{a.email}</span> : tr('انتهت الجلسة — سجّل الدخول من جديد', 'Session ended — sign in again')}</span>
              </span>
              {busyUid === a.uid && <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
            </button>
            {!a.token && (
              <button type="button" onClick={() => forgetAccount(a.uid)} aria-label={tr(`إزالة ${a.fullName} من هذا الجهاز`, `Remove ${a.fullName} from this device`)}
                className={`p-1.5 rounded-lg shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${item}`}>
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {note && <p role="alert" className="text-[11px] text-rose-700 px-2 mt-1">{note}</p>}
      <div className="mt-1.5 space-y-1">
        <button type="button" onClick={() => { onDone(); addAccount(); }} data-testid="add-account"
          className={`w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${item}`}>
          <UserPlus className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />{tr('إضافة حساب آخر', 'Add another account')}
        </button>
        <button type="button" onClick={() => { onDone(); openPasswordDialog(); }} data-testid="change-password"
          className={`w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${item}`}>
          <KeyRound className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />{tr('تغيير كلمة المرور', 'Change password')}
        </button>
        {others.length > 0 && (
          <button type="button" onClick={() => { onDone(); logoutAll(); }}
            className={`w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold transition cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${item}`}>
            <LogOut className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />{tr('تسجيل الخروج من جميع الحسابات', 'Sign out of all accounts')}
          </button>
        )}
      </div>
    </div>
  );
}
