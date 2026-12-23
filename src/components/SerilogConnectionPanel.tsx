// Connection to the organization's Serilog server (Seq): address, API key, lowest level to send,
// and a test that sends a real event from the application server.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, PlugZap, Save, Server, XCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { pickLanguage } from '../utils/ticketStages';

interface Saved {
  enabled: boolean; url: string; minLevel: string; hasApiKey: boolean; source: 'settings' | 'environment' | 'none';
  status: { lastSuccessAt: string | null; lastError: string | null; lastErrorAt: string | null; sent: number; dropped: number; queued: number };
}

async function call(path: string, method = 'GET', body?: unknown) {
  const token = localStorage.getItem('auth_token');
  try {
    const res = await fetch(`/api/system/serilog${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    return res.ok ? { data: json.data } : { error: json.error || `HTTP ${res.status}` };
  } catch {
    return { error: 'تعذر الوصول إلى خادم التطبيق / Could not reach the application server' };
  }
}

export function SerilogConnectionPanel() {
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [saved, setSaved] = useState<Saved | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [url, setUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [minLevel, setMinLevel] = useState('Information');
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const show = (d: Saved) => {
    setSaved(d); setUrl(d.url); setMinLevel(d.minLevel); setApiKey(''); setClearKey(false);
    setEnabled(d.source === 'none' ? true : d.enabled);
  };
  const report = (ok: boolean, message: string) => setResult({ ok, text: pickLanguage(message, language) });

  useEffect(() => {
    let live = true;
    void call('').then(r => { if (!live) return; if (r.error) report(false, r.error); else show(r.data); });
    return () => { live = false; };
  }, []);

  const values = () => ({ enabled, url, minLevel, apiKey: apiKey || undefined, clearApiKey: clearKey || undefined });

  const test = async () => {
    setBusy('test'); setResult(null);
    const r = await call('/test', 'POST', values());
    setBusy(null);
    if (r.error) return report(false, r.error);
    setResult({ ok: r.data.ok, text: `${pickLanguage(r.data.message, language)} (${r.data.elapsedMs} ms)` });
  };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('save'); setResult(null);
    const r = await call('', 'PUT', values());
    setBusy(null);
    if (r.error) return report(false, r.error);
    show(r.data);
    report(true, 'تم حفظ إعدادات الاتصال / Connection settings saved');
  };

  const keyKept = saved?.hasApiKey && !clearKey && url.trim().replace(/\/+$/, '') === saved.url;
  const field = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white disabled:opacity-60';
  const label = 'block text-xs font-bold text-slate-700';
  const time = (v: string | null) => (v ? new Date(v).toLocaleString(ar ? 'ar-IQ' : 'en-GB') : '—');

  return (
    <form onSubmit={save} data-role="serilog-connection" className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-2.5">
        <h4 className="flex items-center gap-2 font-bold text-slate-800 text-sm"><Server className="w-4 h-4 text-purple-600" />{ar ? 'الربط مع خادم Serilog (Seq)' : 'Serilog server connection (Seq)'}</h4>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" data-field="enabled" checked={enabled} onChange={e => setEnabled(e.target.checked)} className="w-4 h-4 accent-purple-600" />{ar ? 'إرسال السجلات مفعّل' : 'Send logs'}
        </label>
      </div>
      {/* Locked until the saved values are loaded, so that loading cannot overwrite typing. */}
      <fieldset disabled={!saved} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className={`${label} sm:col-span-2`}>{ar ? 'عنوان الخادم' : 'Server address'}
          <input dir="ltr" data-field="url" value={url} onChange={e => setUrl(e.target.value)} placeholder="http://192.168.1.20:5341" className={`${field} mt-1 font-mono`} />
        </label>
        <div>
          <label className={label}>{ar ? 'مفتاح API (إن كان الخادم يطلبه)' : 'API key (if the server requires one)'}
            <input dir="ltr" type="password" autoComplete="new-password" data-field="apiKey" value={apiKey} disabled={clearKey} onChange={e => setApiKey(e.target.value)}
              placeholder={keyKept ? (ar ? '•••••• محفوظ' : '•••••• saved') : ''} className={`${field} mt-1 font-mono`} />
          </label>
          {saved?.hasApiKey && (
            <label className="flex items-center gap-1.5 mt-1 text-xs text-slate-600 cursor-pointer"><input type="checkbox" checked={clearKey} onChange={e => { setClearKey(e.target.checked); setApiKey(''); }} />{ar ? 'حذف المفتاح المحفوظ' : 'Remove the saved key'}</label>
          )}
          {saved?.hasApiKey && !clearKey && !keyKept && !apiKey && <p className="mt-1 text-xs text-amber-800">{ar ? 'تغيّر العنوان: أعد إدخال المفتاح إن كان مطلوباً.' : 'The address changed: enter the key again if it is needed.'}</p>}
        </div>
        <label className={label}>{ar ? 'أدنى مستوى يُرسل' : 'Lowest level to send'}
          <select data-field="minLevel" value={minLevel} onChange={e => setMinLevel(e.target.value)} className={`${field} mt-1`}>
            <option value="Information">{ar ? 'كل العمليات (Information)' : 'All operations (Information)'}</option>
            <option value="Warning">{ar ? 'التحذيرات والأخطاء (Warning)' : 'Warnings and errors (Warning)'}</option>
            <option value="Error">{ar ? 'الأخطاء فقط (Error)' : 'Errors only (Error)'}</option>
          </select>
        </label>
      </fieldset>
      {result && (
        <p role="status" data-role="serilog-result" data-ok={result.ok} className={`flex items-center gap-2 text-sm font-semibold rounded-lg border px-3 py-2 ${result.ok ? 'text-emerald-800 bg-emerald-50 border-emerald-300' : 'text-red-700 bg-red-50 border-red-300'}`}>
          {result.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}{result.text}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600">
          {saved && saved.url && saved.enabled && (
            <>{ar ? 'آخر إرسال ناجح: ' : 'Last successful send: '}{time(saved.status.lastSuccessAt)} · {ar ? 'أُرسل منذ التشغيل: ' : 'Sent since start: '}{saved.status.sent}
              {saved.status.lastError && <span className="block text-red-700 font-semibold">{ar ? 'آخر خطأ: ' : 'Last error: '}{pickLanguage(saved.status.lastError, language)} ({time(saved.status.lastErrorAt)})</span>}</>
          )}
          {saved?.source === 'environment' && <span className="block">{ar ? 'القيم الحالية من متغيرات البيئة SEQ_URL وSEQ_API_KEY؛ الحفظ هنا يستبدلها.' : 'Current values come from SEQ_URL and SEQ_API_KEY; saving here replaces them.'}</span>}
        </p>
        <div className="flex gap-2">
          <button type="button" data-role="serilog-test" onClick={test} disabled={!saved || !!busy || !url.trim()} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-purple-800 bg-white border border-purple-300 hover:bg-purple-50 disabled:opacity-50 cursor-pointer">
            {busy === 'test' ? <Loader2 className="w-4 h-4 animate-spin" /> : <PlugZap className="w-4 h-4" />}{ar ? 'فحص الاتصال' : 'Test connection'}</button>
          <button type="submit" data-role="serilog-save" disabled={!saved || !!busy} className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold text-white bg-purple-600 hover:bg-purple-500 disabled:opacity-50 cursor-pointer">
            {busy === 'save' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}{ar ? 'حفظ' : 'Save'}</button>
        </div>
      </div>
    </form>
  );
}
