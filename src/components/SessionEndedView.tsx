// Full-screen notice shown when the session ended (inactivity, sign-in from another device, ...).
// It replaces the app until the user presses the button, which opens the sign-in screen.
import React, { useEffect, useRef } from 'react';
import { Clock, Laptop, KeyRound, ShieldCheck, ShieldAlert, LogIn } from 'lucide-react';
import { useAuth, SessionEndedInfo } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const TEXT: Record<SessionEndedInfo['type'], { ar: string; en: string; bodyAr: string; bodyEn: string }> = {
  IDLE_TIMEOUT: {
    ar: 'انتهت الجلسة بسبب عدم النشاط', en: 'Your session ended due to inactivity',
    bodyAr: 'لم يُستخدم التطبيق لمدة 15 دقيقة، فأُنهيت الجلسة تلقائياً لحماية حسابك وبياناتك.',
    bodyEn: 'The app was not used for 15 minutes, so the session was closed automatically to protect your account.',
  },
  CONCURRENT_LOGIN: {
    ar: 'انتهت الجلسة لتسجيل الدخول من جهاز آخر', en: 'Signed in on another device',
    bodyAr: 'تم تسجيل الدخول إلى حسابك من جهاز أو متصفح آخر. يُسمح بجلسة نشطة واحدة فقط.',
    bodyEn: 'Your account was signed in from another computer or browser. Only one active session is allowed.',
  },
  ABSOLUTE_TIMEOUT: {
    ar: 'انتهت المدة القصوى للجلسة', en: 'Maximum session time reached',
    bodyAr: 'بلغت الجلسة الحد الأقصى المسموح به (8 ساعات). سجّل الدخول من جديد للمتابعة.',
    bodyEn: 'The session reached its maximum length (8 hours). Sign in again to continue.',
  },
  PASSWORD_CHANGE: {
    ar: 'تم تغيير كلمة المرور', en: 'Your password was changed',
    bodyAr: 'أُنهيت الجلسة بعد تغيير كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.',
    bodyEn: 'The session was closed after the password change. Sign in with the new password.',
  },
  PRIVILEGE_CHANGE: {
    ar: 'تم تحديث صلاحياتك', en: 'Your permissions were updated',
    bodyAr: 'تغيّرت صلاحيات حسابك، لذا يلزم تسجيل الدخول من جديد لتطبيقها.',
    bodyEn: 'Your account permissions changed, so you need to sign in again for them to apply.',
  },
};

function Icon({ type }: { type: SessionEndedInfo['type'] }) {
  const cls = 'w-10 h-10';
  switch (type) {
    case 'IDLE_TIMEOUT': return <Clock className={`${cls} text-amber-700`} aria-hidden="true" />;
    case 'CONCURRENT_LOGIN': return <Laptop className={`${cls} text-amber-700`} aria-hidden="true" />;
    case 'PASSWORD_CHANGE': return <KeyRound className={`${cls} text-blue-700`} aria-hidden="true" />;
    case 'PRIVILEGE_CHANGE': return <ShieldCheck className={`${cls} text-indigo-700`} aria-hidden="true" />;
    default: return <ShieldAlert className={`${cls} text-rose-700`} aria-hidden="true" />;
  }
}

export function SessionEndedView({ info }: { info: SessionEndedInfo }) {
  const { dismissSessionEnded } = useAuth();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const t = TEXT[info.type] || TEXT.IDLE_TIMEOUT;
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { btnRef.current?.focus(); }, []);

  const when = new Date(info.at).toLocaleTimeString(ar ? 'ar' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
  // Server-supplied detail is shown only when it is not the generic idle text we already show.
  const detail = info.type === 'IDLE_TIMEOUT' || info.type === 'CONCURRENT_LOGIN' ? '' : (ar ? info.messageAr : info.messageEn) || '';

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-4" dir={ar ? 'rtl' : 'ltr'} data-testid="session-ended">
      <section aria-labelledby="session-ended-title" className="bg-white dark:bg-slate-900 rounded-2xl shadow-xl max-w-md w-full border border-slate-200 dark:border-slate-800 p-8 text-center">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-amber-50 dark:bg-slate-800 flex items-center justify-center mb-5">
          <Icon type={info.type} />
        </div>
        <h1 id="session-ended-title" className="text-xl font-bold text-slate-900 dark:text-white">{ar ? t.ar : t.en}</h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-700 dark:text-slate-300">{ar ? t.bodyAr : t.bodyEn}</p>
        {detail && detail !== (ar ? t.bodyAr : t.bodyEn) && (
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">{detail}</p>
        )}
        <p className="mt-3 text-xs text-slate-600 dark:text-slate-400">{ar ? `وقت انتهاء الجلسة: ${when}` : `Session ended at ${when}`}</p>
        <button ref={btnRef} type="button" onClick={dismissSessionEnded} data-testid="back-to-login"
          className="mt-7 w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-semibold text-sm shadow focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-300 cursor-pointer">
          <LogIn className="w-4 h-4" aria-hidden="true" />
          {ar ? 'العودة إلى شاشة تسجيل الدخول' : 'Back to sign in'}
        </button>
      </section>
    </main>
  );
}
