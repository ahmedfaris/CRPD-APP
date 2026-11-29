// Self-service password change: current password, new password, and a one-time code (OTP) from
// the user's authenticator app. A user without an authenticator links one here first (QR code).
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KeyRound, Check, X, Smartphone, Eye, EyeOff, Copy } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { apiFetch } from '../utils/api';
import { validatePasswordPolicy } from '../utils/security';
import { getOtpAuthUrl, generateQrCodeDataUrl } from '../utils/totp';

type Setup = { enrolled: true } | { enrolled: false; secret: string; setupToken: string; email: string };

export function SelfPasswordChangeModal({ onClose }: { onClose: () => void }) {
  const { currentUser, changePassword } = useAuth();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const tr = (a: string, e: string) => (ar ? a : e);

  const [setup, setSetup] = useState<Setup | null>(null);
  const [qr, setQr] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [otp, setOtp] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errField, setErrField] = useState<'current' | 'next' | 'confirm' | 'otp' | ''>('');
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);
  const firstRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Does this user already have an authenticator linked? If not, prepare a QR code to scan.
  useEffect(() => {
    let alive = true;
    apiFetch('/api/auth/otp/setup', { method: 'POST' })
      .then(r => r.json())
      .then(async d => {
        if (!alive) return;
        if (!d?.success) { setError(d?.error || tr('تعذر تجهيز رمز التحقق.', 'Could not prepare the verification code.')); return; }
        setSetup(d.enrolled ? { enrolled: true } : { enrolled: false, secret: d.secret, setupToken: d.setupToken, email: d.email });
        if (!d.enrolled) setQr(await generateQrCodeDataUrl(getOtpAuthUrl(d.email, d.secret)));
      })
      .catch(() => alive && setError(tr('تعذر الاتصال بالخادم.', 'Could not reach the server.')));
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { firstRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const policy = validatePasswordPolicy(next);
  const rules: Array<[boolean, string]> = [
    [policy.hasLength, tr('12 حرفاً على الأقل', 'At least 12 characters')],
    [policy.hasUpper && policy.hasLower, tr('حرف كبير وحرف صغير (A-Z و a-z)', 'Upper- and lower-case letters')],
    [policy.hasDigit, tr('رقم واحد على الأقل', 'At least one digit')],
    [policy.hasSpecial, tr('رمز خاص مثل ! @ #', 'A symbol such as ! @ #')],
  ];

  const fail = (field: typeof errField, msg: string) => {
    setErrField(field); setError(msg);
    requestAnimationFrame(() => (document.getElementById(`pwc-${field}`) as HTMLInputElement | null)?.focus());
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setErrField('');
    if (!current) return fail('current', tr('أدخل كلمة المرور الحالية.', 'Enter your current password.'));
    if (!policy.isValid) return fail('next', tr('كلمة المرور الجديدة لا تستوفي الشروط المذكورة.', 'The new password does not meet the rules listed.'));
    if (next !== confirm) return fail('confirm', tr('كلمتا المرور الجديدتان غير متطابقتين.', 'The new passwords do not match.'));
    const code = otp.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(code)) return fail('otp', tr('أدخل رمز التحقق المكوّن من 6 أرقام.', 'Enter the 6-digit verification code.'));
    setBusy(true);
    const r = await changePassword(next, current, { code, setupToken: setup && !setup.enrolled ? setup.setupToken : undefined });
    setBusy(false);
    if (r.success) { setDone(true); return; }
    const map: Record<string, [typeof errField, string]> = {
      BAD_CURRENT_PASSWORD: ['current', tr('كلمة المرور الحالية غير صحيحة.', 'The current password is not correct.')],
      BAD_OTP: ['otp', tr('رمز التحقق غير صحيح أو انتهت صلاحيته. أدخل الرمز الظاهر الآن في التطبيق.', 'The code is wrong or expired. Enter the code shown now in the app.')],
      OTP_REQUIRED: ['otp', tr('أدخل رمز التحقق.', 'Enter the verification code.')],
      OTP_SETUP_REQUIRED: ['otp', tr('انتهت مهلة ربط التطبيق. أغلق النافذة وافتحها من جديد.', 'The authenticator setup expired. Close and open this window again.')],
      SAME_PASSWORD: ['next', tr('كلمة المرور الجديدة يجب أن تختلف عن الحالية.', 'The new password must differ from the current one.')],
      TOO_MANY_ATTEMPTS: ['', tr('محاولات خاطئة كثيرة. حاول بعد 15 دقيقة.', 'Too many failed attempts. Try again in 15 minutes.')],
    };
    const [f, m] = (r.code && map[r.code]) || ['', r.error || tr('تعذر تغيير كلمة المرور.', 'Could not change the password.')];
    fail(f, m);
  };

  const inputCls = (bad: boolean) => `w-full px-3 py-2.5 rounded-lg border text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 ${bad ? 'border-rose-600 ring-1 ring-rose-600' : 'border-slate-400'}`;
  const label = 'block text-sm font-bold text-slate-800 mb-1';
  const enrolling = setup && !setup.enrolled;

  return createPortal(
    <div className="fixed inset-0 z-[70] bg-slate-950/70 flex items-start sm:items-center justify-center p-3 overflow-y-auto" dir={dir} lang={ar ? 'ar' : 'en'}
      onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="pwc-title" className="bg-white text-slate-900 rounded-2xl shadow-2xl w-full max-w-lg my-6">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center" aria-hidden="true"><KeyRound className="w-5 h-5" /></span>
            <div>
              <h2 id="pwc-title" className="text-base font-black">{tr('تغيير كلمة المرور', 'Change password')}</h2>
              <p className="text-xs text-slate-600">{currentUser?.fullName} — <span dir="ltr">{currentUser?.email}</span></p>
            </div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label={tr('إغلاق', 'Close')} className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700">
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {done ? (
          <div className="p-5 space-y-4">
            <div role="status" className="flex gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950">
              <Check className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-sm">
                <p className="font-bold">{tr('تم تغيير كلمة المرور.', 'Your password was changed.')}</p>
                <p>{tr('أُنهيت جلساتك على الأجهزة الأخرى، وستحتاج كلمة المرور الجديدة لتسجيل الدخول عليها.', 'You were signed out on other devices; use the new password there.')}</p>
                {enrolling && <p className="mt-1">{tr('تم ربط تطبيق المصادقة بحسابك، واستخدمه لرموز التحقق القادمة.', 'Your authenticator app is now linked; use it for future codes.')}</p>}
              </div>
            </div>
            <div className="flex justify-end"><button type="button" onClick={onClose} className="min-h-[42px] px-5 rounded-lg bg-blue-800 text-white text-sm font-bold hover:bg-blue-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-700">{tr('تم', 'Done')}</button></div>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="p-5 space-y-4">
            {error && <div role="alert" className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-sm font-semibold">{error}</div>}

            <div>
              <label htmlFor="pwc-current" className={label}>{tr('كلمة المرور الحالية', 'Current password')}</label>
              <input id="pwc-current" ref={firstRef} type={show ? 'text' : 'password'} autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)}
                aria-invalid={errField === 'current' || undefined} className={inputCls(errField === 'current')} dir="ltr" />
            </div>
            <div>
              <label htmlFor="pwc-next" className={label}>{tr('كلمة المرور الجديدة', 'New password')}</label>
              <input id="pwc-next" type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)}
                aria-invalid={errField === 'next' || undefined} aria-describedby="pwc-rules" className={inputCls(errField === 'next')} dir="ltr" />
              <ul id="pwc-rules" className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs">
                {rules.map(([ok, text]) => (
                  <li key={text} className={`flex items-center gap-1.5 ${ok ? 'text-emerald-800' : 'text-slate-700'}`}>
                    {ok ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <span className="w-3.5 h-3.5 inline-block rounded-full border border-slate-500" aria-hidden="true" />}
                    <span>{text}<span className="sr-only">{ok ? tr(' (مستوفى)', ' (met)') : tr(' (غير مستوفى)', ' (not met)')}</span></span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <label htmlFor="pwc-confirm" className={label}>{tr('تأكيد كلمة المرور الجديدة', 'Confirm new password')}</label>
              <input id="pwc-confirm" type={show ? 'text' : 'password'} autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)}
                aria-invalid={errField === 'confirm' || undefined} className={inputCls(errField === 'confirm')} dir="ltr" />
            </div>
            <label className="inline-flex items-center gap-2 text-sm text-slate-800 cursor-pointer min-h-[32px]">
              <input type="checkbox" checked={show} onChange={e => setShow(e.target.checked)} className="w-4 h-4 accent-blue-800" />
              {show ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}{tr('إظهار كلمات المرور', 'Show passwords')}
            </label>

            <fieldset className="p-4 rounded-xl border border-blue-200 bg-blue-50/60 space-y-3">
              <legend className="px-1 text-sm font-black text-blue-950 flex items-center gap-1.5"><Smartphone className="w-4 h-4" aria-hidden="true" />{tr('رمز التحقق (OTP)', 'Verification code (OTP)')}</legend>
              {!setup && !error && <p className="text-sm text-slate-700" role="status">{tr('جارٍ التحضير…', 'Preparing…')}</p>}
              {setup?.enrolled && (
                <p className="text-sm text-slate-800">{tr('افتح تطبيق المصادقة على هاتفك (Google Authenticator أو Microsoft Authenticator) وأدخل الرمز الظاهر لحساب CRPD APP.', 'Open your authenticator app (Google or Microsoft Authenticator) and enter the code shown for CRPD APP.')}</p>
              )}
              {enrolling && (
                <div className="space-y-2">
                  <p className="text-sm text-slate-800">{tr('لم يُربط تطبيق مصادقة بحسابك بعد. امسح الرمز بتطبيق Google Authenticator أو Microsoft Authenticator، ثم أدخل الرمز المكوّن من 6 أرقام.', 'No authenticator is linked to your account yet. Scan this code with Google or Microsoft Authenticator, then enter the 6-digit code.')}</p>
                  <div className="flex flex-col sm:flex-row items-center gap-3">
                    {qr ? <img src={qr} alt={tr('رمز QR لربط تطبيق المصادقة', 'QR code to link the authenticator app')} className="w-40 h-40 rounded-lg border border-slate-300 bg-white" /> : <div className="w-40 h-40 rounded-lg bg-slate-100" aria-hidden="true" />}
                    <div className="text-xs text-slate-700 space-y-1 min-w-0">
                      <p>{tr('أو أدخل هذا المفتاح يدوياً:', 'Or enter this key manually:')}</p>
                      <code dir="ltr" className="block font-mono text-sm text-slate-900 break-all bg-white border border-slate-300 rounded px-2 py-1">{(setup as any).secret}</code>
                      <button type="button" onClick={() => { navigator.clipboard?.writeText((setup as any).secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
                        className="inline-flex items-center gap-1 text-blue-800 font-bold underline focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded">
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />{copied ? tr('تم النسخ', 'Copied') : tr('نسخ المفتاح', 'Copy key')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="pwc-otp" className={label}>{tr('الرمز المكوّن من 6 أرقام', '6-digit code')}</label>
                <input id="pwc-otp" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={otp} onChange={e => setOtp(e.target.value.replace(/[^\d ]/g, ''))}
                  aria-invalid={errField === 'otp' || undefined} className={`${inputCls(errField === 'otp')} font-mono tracking-[0.4em] text-center text-lg max-w-[12rem]`} dir="ltr" placeholder="000000" />
              </div>
            </fieldset>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} disabled={busy} className="min-h-[42px] px-4 rounded-lg border border-slate-400 bg-white text-slate-900 text-sm font-bold hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-700">{tr('إلغاء', 'Cancel')}</button>
              <button type="submit" disabled={busy || !setup} className="min-h-[42px] px-5 rounded-lg bg-blue-800 text-white text-sm font-bold hover:bg-blue-900 disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-700">
                {busy ? tr('جارٍ الحفظ…', 'Saving…') : tr('تغيير كلمة المرور', 'Change password')}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
