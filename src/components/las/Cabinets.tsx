// Cabinets (SRS 2.4): administration, moving a record between cabinets, storage integrity check.
import React, { useCallback, useEffect, useState } from 'react';
import { Archive, FolderInput, ShieldCheck } from 'lucide-react';
import { useLas, las, Field, Btn, Notice, Section, Modal, inputCls } from './ui';

export interface Cabinet { id: number; code: string; nameAr: string; nameEn: string; archiveTypes: string[]; prefixes: string[]; strict: boolean; active: boolean; records?: number }

const TYPES: Array<[string, [string, string]]> = [['letter', ['الكتب الرسمية', 'Official letters']], ['mutalaa', ['المطالعات', "Mutala'at"]], ['report', ['التقارير', 'Reports']]];

export function useCabinets(refreshKey = 0) {
  const [list, setList] = useState<Cabinet[]>([]);
  const load = useCallback(async () => { const r = await las('/cabinets'); if (r.ok) setList(r.data || []); }, []);
  useEffect(() => { load(); }, [load, refreshKey]);
  return { cabinets: list, reloadCabinets: load };
}

export function cabinetLabel(c: { code?: string | null; nameAr?: string | null; nameEn?: string | null } | null | undefined, ar: boolean) {
  if (!c?.code) return '';
  return `${c.code} — ${ar ? c.nameAr : c.nameEn}`;
}

/** Administrator: cabinets and the weekly storage check. */
export function CabinetsAdmin() {
  const { tr, ar, fmtTime, announce } = useLas();
  const { cabinets, reloadCabinets } = useCabinets();
  const [err, setErr] = useState('');
  const [nc, setNc] = useState({ code: '', nameAr: '', nameEn: '', archiveTypes: [] as string[], prefixes: '', strict: false });
  const [status, setStatus] = useState<any>(null);
  const [checking, setChecking] = useState(false);
  const [moving, setMoving] = useState(false);
  const loadStatus = useCallback(async () => { const r = await las('/storage/status'); if (r.ok) setStatus(r.data); }, []);
  useEffect(() => { loadStatus(); }, [loadStatus]);
  const done = async (r: any, okMsg: string) => {
    if (!r.ok) { setErr(r.error || ''); announce(r.error || ''); return false; }
    setErr(''); announce(okMsg); await reloadCabinets(); return true;
  };
  const typeNames = (types: string[]) => types.map(t => { const x = TYPES.find(([k]) => k === t); return x ? (ar ? x[1][0] : x[1][1]) : t; }).join('، ') || tr('حسب السرية', 'by confidentiality');
  const check = status?.lastCheck;
  const mig = status?.migration;
  const migDone = mig && mig.pending === 0 && mig.oldFiles === 0;

  return (
    <>
      <Section title={tr('الخزائن', 'Cabinets')}>
        {err && <Notice kind="error" onClose={() => setErr('')}>{err}</Notice>}
        <p className="text-sm text-slate-700 mb-2">{tr(
          'يُحفظ كل سجل في خزانة نوعه بمجلد دائم باسم معرّفه (GUID) تحت سنة الأرشفة. حقول الفهرسة (الوحدة، النوع، التاريخ، الموضوع) هي مرجع البحث، لا مسار التخزين. السجلات ذات البيانات الشخصية/الحساسة تُحفظ في الخزانة المقيّدة، وكل اطلاع عليها يُسجَّل.',
          'Each record is kept in its type\'s cabinet, in a permanent folder named by its GUID under the archiving year. Index fields (unit, type, date, subject) are what search uses, not the storage path. Records with personal/sensitive data go to the restricted cabinet and every view of them is logged.')}</p>
        <div className="overflow-x-auto"><table className="w-full text-sm"><caption className="sr-only">{tr('الخزائن', 'Cabinets')}</caption>
          <thead><tr className="border-b border-slate-300">
            <th scope="col" className="text-start py-2 px-2 font-bold">{tr('الرمز', 'Code')}</th>
            <th scope="col" className="text-start py-2 px-2 font-bold">{tr('الاسم', 'Name')}</th>
            <th scope="col" className="text-start py-2 px-2 font-bold">{tr('أنواع السجلات', 'Record types')}</th>
            <th scope="col" className="text-start py-2 px-2 font-bold">{tr('البادئات', 'Prefixes')}</th>
            <th scope="col" className="text-start py-2 px-2 font-bold">{tr('السجلات', 'Records')}</th>
            <th scope="col" className="text-start py-2 px-2 font-bold"><span className="sr-only">{tr('إجراء', 'Action')}</span></th>
          </tr></thead>
          <tbody>{cabinets.map(c => (
            <tr key={c.id} className="border-b border-slate-200" data-testid={`cabinet-${c.code}`}>
              <td className="py-2 px-2 align-top font-mono" dir="ltr">{c.code}</td>
              <td className="py-2 px-2 align-top"><span className={c.active ? '' : 'line-through'}>{c.nameAr} / {c.nameEn}</span>
                {c.strict && <span className="ms-2 inline-block rounded bg-rose-100 text-rose-900 border border-rose-700 px-1.5 text-xs font-bold">{tr('مقيّدة', 'Restricted')}</span>}</td>
              <td className="py-2 px-2 align-top">{typeNames(c.archiveTypes)}</td>
              <td className="py-2 px-2 align-top" dir="ltr">{c.prefixes.join(', ') || '—'}</td>
              <td className="py-2 px-2 align-top">{c.records ?? 0}</td>
              <td className="py-2 px-2 align-top"><Btn onClick={async () => done(await las(`/cabinets/${c.id}`, 'PUT', { active: !c.active }), tr('تم.', 'Done.'))} aria-pressed={!c.active}>
                {c.active ? tr('فعّالة — إيقاف', 'Active — deactivate') : tr('موقوفة — تفعيل', 'Deactivated — activate')}</Btn></td>
            </tr>))}</tbody></table></div>
        <form className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end mt-4" onSubmit={async e => {
          e.preventDefault();
          const body = { ...nc, code: nc.code.trim().toUpperCase(), prefixes: nc.prefixes.split(/[,\s،]+/).map(s => s.trim().toUpperCase()).filter(Boolean) };
          if (await done(await las('/cabinets', 'POST', body), tr('أُضيفت الخزانة.', 'Cabinet added.'))) setNc({ code: '', nameAr: '', nameEn: '', archiveTypes: [], prefixes: '', strict: false });
        }}>
          <Field label={tr('الرمز', 'Code')} required hint={tr('مثل C5. لا يتغير بعد الإنشاء.', 'Such as C5. Cannot change later.')}>{(p) => <input {...p} dir="ltr" value={nc.code} maxLength={10} onChange={e => setNc({ ...nc, code: e.target.value })} className={inputCls} />}</Field>
          <Field label={tr('الاسم بالعربية', 'Arabic name')} required>{(p) => <input {...p} value={nc.nameAr} onChange={e => setNc({ ...nc, nameAr: e.target.value })} className={inputCls} />}</Field>
          <Field label={tr('الاسم بالإنجليزية', 'English name')} required>{(p) => <input {...p} dir="ltr" value={nc.nameEn} onChange={e => setNc({ ...nc, nameEn: e.target.value })} className={inputCls} />}</Field>
          <Field label={tr('البادئات', 'Prefixes')} hint={tr('مثل IN, OUT', 'e.g. IN, OUT')}>{(p) => <input {...p} dir="ltr" value={nc.prefixes} onChange={e => setNc({ ...nc, prefixes: e.target.value })} className={inputCls} />}</Field>
          <fieldset className="lg:col-span-1"><legend className="text-sm font-semibold mb-1">{tr('أنواع السجلات', 'Record types')}</legend>
            {TYPES.map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4 h-4 accent-blue-800" checked={nc.archiveTypes.includes(k)}
              onChange={e => setNc({ ...nc, archiveTypes: e.target.checked ? [...nc.archiveTypes, k] : nc.archiveTypes.filter(x => x !== k) })} />{ar ? l[0] : l[1]}</label>)}
            <label className="flex items-center gap-2 text-sm mt-1"><input type="checkbox" className="w-4 h-4 accent-blue-800" checked={nc.strict} onChange={e => setNc({ ...nc, strict: e.target.checked })} />{tr('مقيّدة (سرية)', 'Restricted (confidential)')}</label>
          </fieldset>
          <Btn type="submit" variant="primary">{tr('إضافة خزانة', 'Add cabinet')}</Btn>
        </form>
      </Section>

      <Section title={tr('نقل السجلات القديمة إلى الخزائن', 'Moving old records to cabinets')} actions={
        <Btn disabled={moving} data-testid="migrate-now" onClick={async () => {
          setMoving(true); const r = await las('/storage/migrate', 'POST', {}); setMoving(false);
          if (!r.ok) { setErr(r.error || ''); return; }
          announce(r.data.pending === 0 ? tr('نُقلت جميع السجلات إلى الخزائن.', 'All records are in cabinets.') : tr('بقيت سجلات لم تُنقل، انظر الأسباب.', 'Some records were not moved; see the reasons.'));
          loadStatus();
        }}><FolderInput className="w-4 h-4" aria-hidden="true" />{moving ? tr('جارٍ النقل…', 'Moving…') : tr('نقل الآن', 'Move now')}</Btn>}>
        <p className="text-sm text-slate-700 mb-2">{tr(
          'السجلات المؤرشفة قبل التحديث كانت في مجلدات الوحدة/السنة/النوع. تُنقل تلقائياً إلى خزائنها عند كل تشغيل للخادم حتى لا يبقى منها شيء، مع التحقق من بصمة كل ملف قبل حذف القديم.',
          'Records archived before the update were in unit/year/type folders. They are moved to their cabinets at every server start until none are left, and each file\'s checksum is verified before the old copy is removed.')}</p>
        {mig && <dl className="text-sm grid grid-cols-1 sm:grid-cols-2 gap-1" data-testid="migration-status">
          <div><dt className="inline font-semibold">{tr('الحالة: ', 'State: ')}</dt><dd className="inline">{migDone
            ? <span className="text-emerald-800 font-semibold">{tr('كل السجلات في الخزائن', 'All records are in cabinets')}</span>
            : <span className="text-amber-800 font-semibold">{tr(`${mig.pending} سجل لم يُنقل بعد`, `${mig.pending} records not moved yet`)}</span>}</dd></div>
          <div><dt className="inline font-semibold">{tr('ملفات في المجلدات القديمة: ', 'Files in old folders: ')}</dt><dd className="inline">{mig.oldFiles}</dd></div>
          <div><dt className="inline font-semibold">{tr('آخر نقل: ', 'Last run: ')}</dt><dd className="inline">{mig.result ? `${fmtTime(mig.result.at)} — ${tr(`${mig.result.files} ملف نُقل`, `${mig.result.files} files moved`)}${mig.result.recovered ? tr(`، ${mig.result.recovered} ملف استُرجع`, `, ${mig.result.recovered} recovered`) : ''}` : tr('لم يُجرَ بعد', 'not run yet')}</dd></div>
          <div><dt className="inline font-semibold">{tr('مجلد الأرشيف: ', 'Archive folder: ')}</dt><dd className="inline font-mono" dir="ltr">{status.root}</dd></div>
        </dl>}
        {mig?.result?.failed?.length > 0 && <>
          <p className="mt-2 text-sm font-semibold">{tr('سجلات لم تُنقل (يُعاد المحاولة عند التشغيل التالي):', 'Records not moved (retried at the next start):')}</p>
          <ul className="text-sm list-disc ps-6">{mig.result.failed.slice(0, 30).map((f: any) => (
            <li key={f.id}>{f.number || `#${f.id}`}: <span dir="ltr" className="font-mono break-all">{f.error}</span></li>))}</ul></>}
        {mig?.result?.leftovers?.length > 0 && <p className="mt-2 text-sm">{tr(
          `${mig.result.leftovers.length} ملف قديم نُسخ وتُحقق منه لكن تعذّر حذفه (قد يكون مفتوحاً). يمكن حذفه يدوياً.`,
          `${mig.result.leftovers.length} old files were copied and verified but could not be deleted (maybe open). They can be deleted by hand.`)}</p>}
      </Section>

      <Section title={tr('سلامة الملفات المحفوظة', 'Stored file integrity')} actions={
        <Btn disabled={checking} onClick={async () => {
          setChecking(true); const r = await las('/storage/verify', 'POST', {}); setChecking(false);
          if (!r.ok) { setErr(r.error || ''); return; }
          announce(r.data.ok ? tr('جميع الملفات سليمة.', 'All files are intact.') : tr('وُجدت ملفات مفقودة أو معدّلة.', 'Missing or altered files were found.'));
          loadStatus();
        }}><ShieldCheck className="w-4 h-4" aria-hidden="true" />{checking ? tr('جارٍ الفحص…', 'Checking…') : tr('فحص الآن', 'Check now')}</Btn>}>
        <p className="text-sm text-slate-700 mb-2">{tr('تُفحص بصمة SHA-256 لكل ملف عند فتحه وأسبوعياً. لا يُكتب فوق أي ملف ولا يُحذف؛ كل تعديل نسخة جديدة.', 'Each file\'s SHA-256 checksum is checked when it is opened and every week. No file is overwritten or deleted; each change is a new version.')}</p>
        {status && <dl className="text-sm grid grid-cols-1 sm:grid-cols-2 gap-1">
          <div><dt className="inline font-semibold">{tr('عدد الملفات: ', 'Files: ')}</dt><dd className="inline">{status.files} ({(status.bytes / 1048576).toFixed(1)} MB)</dd></div>
          <div><dt className="inline font-semibold">{tr('آخر فحص: ', 'Last check: ')}</dt><dd className="inline">{check ? `${fmtTime(check.at)} — ${check.ok ? tr('سليم', 'intact') : tr(`${check.missing} مفقود، ${check.mismatched} معدّل`, `${check.missing} missing, ${check.mismatched} altered`)}` : tr('لم يُجرَ بعد', 'not run yet')}</dd></div>
        </dl>}
        {check && !check.ok && <ul className="mt-2 text-sm list-disc ps-6">{check.problems.slice(0, 20).map((p: any) => (
          <li key={p.attachmentId}>{tr('السجل', 'Record')} #{p.letterId}: <span dir="ltr" className="font-mono">{p.path}</span> — {p.problem === 'checksum' ? tr('البصمة لا تطابق', 'checksum does not match') : tr('مفقود', 'missing')}</li>))}</ul>}
      </Section>
    </>
  );
}

/** Administrator: move an archived record to another cabinet, with a reason (logged). */
export function MoveCabinetButton({ letter, onMoved }: { letter: any; onMoved: () => void }) {
  const { tr, ar, announce } = useLas();
  const { cabinets } = useCabinets();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  if (!letter.cabinetCode) return null;
  return (
    <>
      <Btn onClick={() => setOpen(true)} className="ms-2"><Archive className="w-4 h-4" aria-hidden="true" />{tr('نقل إلى خزانة أخرى', 'Move to another cabinet')}</Btn>
      {open && (
        <Modal title={tr('نقل السجل إلى خزانة أخرى', 'Move the record to another cabinet')} onClose={() => setOpen(false)}>
          <form className="space-y-3" onSubmit={async e => {
            e.preventDefault();
            const r = await las(`/letters/${letter.id}/cabinet`, 'POST', { cabinetId: Number(to), reason });
            if (!r.ok) { setErr(r.error || ''); return; }
            announce(tr('نُقل السجل.', 'Record moved.')); setOpen(false); onMoved();
          }}>
            {err && <Notice kind="error">{err}</Notice>}
            <Field label={tr('الخزانة', 'Cabinet')} required>{(p) => <select {...p} value={to} onChange={e => setTo(e.target.value)} className={inputCls}>
              <option value="">—</option>{cabinets.filter(c => c.active && c.code !== letter.cabinetCode).map(c => <option key={c.id} value={c.id}>{cabinetLabel(c, ar)}</option>)}</select>}</Field>
            <Field label={tr('السبب', 'Reason')} required>{(p) => <textarea {...p} value={reason} onChange={e => setReason(e.target.value)} className={inputCls} rows={3} />}</Field>
            <p className="text-sm text-slate-700">{tr('يبقى معرّف السجل كما هو، ويُسجَّل النقل في سجل التدقيق.', 'The record keeps its GUID; the move is recorded in the audit log.')}</p>
            <Btn type="submit" variant="primary" disabled={!to || !reason.trim()}>{tr('نقل', 'Move')}</Btn>
          </form>
        </Modal>
      )}
    </>
  );
}
