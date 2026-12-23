// Tickets opened from an archived record (e.g. a user-account request letter → service-desk ticket).
import React, { useEffect, useState } from 'react';
import { Ticket } from 'lucide-react';
import { useLas, las, Field, Btn, Notice, Section, Modal, inputCls } from './ui';
import { USER_REQUEST_ACTION_LIST, ACTIONS_NEEDING_REQUEST_INFO, userRequestActionLabel, ACTIONS_NEEDING_USERNAME, missingSingleUserFields } from '../../utils/userRequests';

const TYPES: Array<[string, string, string]> = [
  ['User Request', 'طلب مستخدم وصلاحيات', 'User account request'],
  ['Systems Troubleshoot', 'مشكلة في نظام', 'System problem'],
  ['Hardware Maintenance', 'صيانة جهاز', 'Hardware maintenance'],
];
const SYSTEMS: Array<[string, string]> = [
  ['Active Directory', 'دليل النطاق (Active Directory)'], ['Corporate Email & 365', 'البريد المؤسسي و365'], ['Old IMS', 'نظام المخزون القديم'],
  ['New IMS', 'نظام المخزون الجديد'], ['2FA', 'المصادقة الثنائية'], ['Enterprise ERP', 'نظام ERP'], ['Document Archiving', 'أرشيف الوثائق'],
  ['Organizational Structure', 'الهيكل التنظيمي'], ['Asset Management', 'إدارة الأصول'], ['Other System', 'نظام آخر'],
];
const PRIORITIES: Array<[string, string]> = [['Low', 'منخفضة'], ['Medium', 'متوسطة'], ['High', 'عالية'], ['Critical', 'حرجة']];
const STATUS_AR: Record<string, string> = { New: 'جديدة', Open: 'مفتوحة', 'In Progress': 'قيد التنفيذ', 'Pending Customer': 'بانتظار المستخدم', Resolved: 'محلولة', Closed: 'مغلقة' };
const FIELD_AR: Record<string, string> = { targetFullName: 'الاسم الكامل', targetUsername: 'اسم المستخدم', targetDepartment: 'القسم', requestNumber: 'رقم الطلب', requestDate: 'تاريخ الطلب' };

export function RecordTickets({ l, autoOpen, onCreated }: { l: any; autoOpen?: boolean; onCreated: (msg: string) => void }) {
  const { tr, ar, fmtDate, announce } = useLas();
  const [open, setOpen] = useState(false);
  useEffect(() => { if (autoOpen && l.permissions?.ticket) setOpen(true); }, [autoOpen, l.permissions?.ticket]);
  const tickets: any[] = l.tickets || [];
  if (!l.permissions?.ticket && tickets.length === 0) return null;
  const hasScan = (l.attachments || []).some((a: any) => ['application/pdf', 'image/png', 'image/jpeg'].includes(a.mime));

  return (
    <Section title={tr('التذاكر المرتبطة', 'Linked tickets')} actions={l.permissions?.ticket &&
      <Btn onClick={() => setOpen(true)} data-testid="open-ticket"><Ticket className="w-4 h-4" aria-hidden="true" />{tr('إنشاء تذكرة من هذا الكتاب', 'Open a ticket from this letter')}</Btn>}>
      {tickets.length === 0
        ? <p className="text-sm text-slate-700">{tr('لم تُنشأ تذكرة من هذا السجل بعد. مثال: كتاب طلب إنشاء مستخدم يصبح تذكرة للفريق الفني مع نسخته الممسوحة.', 'No ticket was opened from this record yet. For example, a letter asking for a new user account becomes a ticket for the technical team, with its scan.')}</p>
        : <ul className="space-y-1">{tickets.map(t => (
          <li key={t.ticketId} className="flex flex-wrap items-center gap-2 border border-slate-300 rounded-lg px-3 py-1.5 text-sm">
            <strong dir="ltr">{t.ticketNo}</strong>
            <span>{TYPES.find(x => x[0] === t.ticketType)?.[ar ? 1 : 2] || t.ticketType}</span>
            <span className="rounded border border-slate-500 px-1.5 text-xs font-bold">{ar ? STATUS_AR[t.ticketStatus] || t.ticketStatus || '—' : t.ticketStatus || '—'}</span>
            <span className="text-slate-700">{tr('أنشأها', 'by')} {t.createdByName} — {fmtDate(String(t.createdAt).slice(0, 10))}</span>
          </li>))}</ul>}
      {open && <TicketForm l={l} hasScan={hasScan} onClose={() => setOpen(false)} onDone={(no) => {
        setOpen(false);
        const msg = tr(`أُنشئت التذكرة ${no} وأُرسلت إلى الفريق الفني.`, `Ticket ${no} was opened for the technical team.`);
        announce(msg); onCreated(msg);
      }} />}
    </Section>
  );
}

function TicketForm({ l, hasScan, onClose, onDone }: { l: any; hasScan: boolean; onClose: () => void; onDone: (ticketNo: string) => void }) {
  const { tr, ar, me } = useLas();
  const [v, setV] = useState({
    ticketType: 'User Request', priority: l.urgency === 'Normal' ? 'Medium' : 'High', targetSystem: 'Active Directory',
    title: l.subject || '', description: l.summary || '', attachScan: hasScan,
    userRequestAction: 'Create New User', targetFullName: '', targetUsername: '', targetDepartment: '',
    requestNumber: l.externalRefNo || l.number || '', requestDate: l.externalRefDate || l.letterDate || l.receivedOrSentDate || '',
    roleOrPermissions: '', businessJustification: '',
  });
  const [err, setErr] = useState('');
  const [bad, setBad] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof v>) => setV(x => ({ ...x, ...p }));
  const isUser = v.ticketType === 'User Request';
  const needs = isUser && ACTIONS_NEEDING_REQUEST_INFO.has(v.userRequestAction);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!v.title.trim()) { setErr(tr('اكتب عنوان التذكرة.', 'Enter the ticket title.')); return; }
    if (isUser) {
      const missing = missingSingleUserFields(v.userRequestAction, v, me.today);
      setBad(missing);
      if (missing.length) { setErr(tr(`أكمل: ${missing.map(m => FIELD_AR[m] || m).join('، ')}.`, `Complete: ${missing.join(', ')}.`)); document.getElementById(`tk-${missing[0]}`)?.focus(); return; }
    }
    setBusy(true);
    const r = await las(`/letters/${l.id}/tickets`, 'POST', {
      ticketType: v.ticketType, priority: v.priority, title: v.title, description: v.description, attachScan: v.attachScan,
      targetSystem: v.ticketType === 'Hardware Maintenance' ? undefined : v.targetSystem,
      userRequestAction: isUser ? v.userRequestAction : undefined,
      userRequestDetails: isUser ? {
        targetFullName: v.targetFullName, targetUsername: v.targetUsername, targetDepartment: v.targetDepartment,
        requestNumber: v.requestNumber, requestDate: v.requestDate, roleOrPermissions: v.roleOrPermissions, businessJustification: v.businessJustification,
      } : undefined,
    });
    setBusy(false);
    if (!r.ok) { setErr(r.error || tr('تعذر إنشاء التذكرة.', 'The ticket could not be opened.')); return; }
    onDone(r.data.ticketNo);
  };
  const inp = (k: keyof typeof v, label: string, required = false, extra: any = {}) => (
    <Field label={label} required={required} error={bad.includes(k as string) ? tr('مطلوب', 'Required') : undefined}>
      {(p) => <input {...p} id={`tk-${k as string}`} value={v[k] as string} onChange={e => set({ [k]: e.target.value } as any)} className={inputCls} {...extra} />}
    </Field>
  );

  return (
    <Modal title={tr(`تذكرة من الكتاب ${l.number}`, `Ticket from ${l.number}`)} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {err && <Notice kind="error">{err}</Notice>}
        <p className="text-sm text-slate-700">{tr('تُرسل التذكرة إلى الفريق الفني باسمك، ويُذكر فيها رقم الكتاب وتاريخه والجهة، وتُرفق نسخته الممسوحة. تبقى مرتبطة بهذا السجل.', 'The ticket goes to the technical team under your name, with the letter number, date and sender, and its scan attached. It stays linked to this record.')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label={tr('نوع التذكرة', 'Ticket type')} required>{(p) => <select {...p} value={v.ticketType} onChange={e => set({ ticketType: e.target.value })} className={inputCls}>{TYPES.map(([k, a, en]) => <option key={k} value={k}>{ar ? a : en}</option>)}</select>}</Field>
          {v.ticketType !== 'Hardware Maintenance' && <Field label={tr('النظام', 'System')}>{(p) => <select {...p} value={v.targetSystem} onChange={e => set({ targetSystem: e.target.value })} className={inputCls}>{SYSTEMS.map(([k, a]) => <option key={k} value={k}>{ar ? a : k}</option>)}</select>}</Field>}
          <Field label={tr('الأولوية', 'Priority')}>{(p) => <select {...p} value={v.priority} onChange={e => set({ priority: e.target.value })} className={inputCls}>{PRIORITIES.map(([k, a]) => <option key={k} value={k}>{ar ? a : k}</option>)}</select>}</Field>
        </div>
        {inp('title', tr('العنوان', 'Title'), true, { maxLength: 200 })}
        <Field label={tr('الوصف', 'Description')}>{(p) => <textarea {...p} value={v.description} onChange={e => set({ description: e.target.value })} rows={3} className={inputCls} maxLength={4000} />}</Field>
        {isUser && (
          <fieldset className="border border-slate-400 rounded-lg p-3 space-y-3">
            <legend className="px-1 text-sm font-semibold">{tr('تفاصيل طلب المستخدم', 'User request details')}</legend>
            <Field label={tr('الإجراء المطلوب', 'Requested action')} required>{(p) => <select {...p} value={v.userRequestAction} onChange={e => set({ userRequestAction: e.target.value })} className={inputCls}>{USER_REQUEST_ACTION_LIST.map(a => <option key={a} value={a}>{userRequestActionLabel(a, ar ? 'ar' : 'en')}</option>)}</select>}</Field>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {inp('targetFullName', tr('الاسم الكامل', 'Full name'), needs, { maxLength: 200 })}
              {inp('targetUsername', tr('اسم المستخدم', 'Username'), ACTIONS_NEEDING_USERNAME.has(v.userRequestAction), { maxLength: 120, dir: 'ltr' })}
              {inp('targetDepartment', tr('القسم', 'Department'), needs, { maxLength: 200 })}
              {inp('requestNumber', tr('رقم الطلب الرسمي', 'Official request number'), needs, { maxLength: 60 })}
              {inp('requestDate', tr('تاريخ الطلب', 'Request date'), needs, { type: 'date', max: me.today })}
              {inp('roleOrPermissions', tr('الدور أو الصلاحيات', 'Role or permissions'), false, { maxLength: 1000 })}
            </div>
            <p className="text-sm text-slate-700">{tr('رقم الطلب وتاريخه مأخوذان من الكتاب المؤرشف (رقم كتاب الجهة إن وُجد، وإلا رقم الأرشيف).', "The request number and date come from the archived letter (the sender's reference if any, otherwise the archive number).")}</p>
          </fieldset>
        )}
        <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
          <input type="checkbox" className="w-5 h-5 accent-blue-800" checked={v.attachScan} disabled={!hasScan} onChange={e => set({ attachScan: e.target.checked })} />
          {hasScan ? tr('إرفاق النسخة الممسوحة من الكتاب', 'Attach the scan of the letter') : tr('لا توجد نسخة ممسوحة (PDF أو صورة) لإرفاقها', 'No scan (PDF or picture) to attach')}
        </label>
        <div className="flex flex-wrap gap-2">
          <Btn type="submit" variant="primary" disabled={busy} data-testid="submit-ticket">{busy ? tr('جارٍ الإنشاء…', 'Opening…') : tr('إنشاء التذكرة', 'Open the ticket')}</Btn>
          <Btn onClick={onClose}>{tr('إلغاء', 'Cancel')}</Btn>
        </div>
      </form>
    </Modal>
  );
}
