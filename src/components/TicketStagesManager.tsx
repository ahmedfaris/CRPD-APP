// Ticket progress stages: add, rename, colour, reorder and delete. System administrators only
// (the server enforces it too). Used in the settings app and from the tickets board.
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Edit3, Lock, Plus, Trash2, X } from 'lucide-react';
import { useTickets } from '../context/TicketContext';
import { useLanguage } from '../context/LanguageContext';
import { TicketStageDef, TicketStatus } from '../types';
import { STAGE_COLOR_CLASSES, STATUS_LABELS, pickLanguage, stageColor } from '../utils/ticketStages';

type Draft = { id?: number; isSystem?: boolean; nameAr: string; nameEn: string; color: string; status: TicketStatus };
const EMPTY: Draft = { nameAr: '', nameEn: '', color: 'cyan', status: 'In Progress' };

export function TicketStagesManager() {
  const { stages, changeStages, tickets } = useTickets();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) => {
    setBusy(true);
    setError('');
    const res = await changeStages(method, path, body);
    setBusy(false);
    if (!res.success) setError(pickLanguage(res.error, language));
    return res.success;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    if (!draft.nameAr.trim() || !draft.nameEn.trim()) { setError(ar ? 'أدخل الاسم بالعربية والإنجليزية' : 'Enter the Arabic and English names'); return; }
    const { id, isSystem, status, ...rest } = draft;
    const body = isSystem ? rest : { ...rest, status };
    if (await run(id ? 'PUT' : 'POST', id ? `/${id}` : '', body)) setDraft(null);
  };

  const move = (index: number, by: number) => {
    const ids = stages.map(s => s.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    void run('PUT', '/order', { ids });
  };

  const statusLabel = (v: string) => { const s = STATUS_LABELS.find(x => x.value === v); return s ? (ar ? s.ar : s.en) : v; };
  const field = 'w-full px-3 py-2 border border-slate-300 rounded-lg text-sm text-slate-900 bg-white';
  const iconBtn = 'p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer disabled:cursor-default';

  const form = draft && (
    <form onSubmit={save} data-role="stage-form" className="p-4 bg-slate-50 border border-slate-300 rounded-xl space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-xs font-semibold text-slate-700">{ar ? 'الاسم بالعربية' : 'Arabic name'}
          <input autoFocus dir="rtl" data-field="nameAr" maxLength={40} value={draft.nameAr} onChange={e => setDraft({ ...draft, nameAr: e.target.value })} className={`${field} mt-1`} /></label>
        <label className="text-xs font-semibold text-slate-700">{ar ? 'الاسم بالإنجليزية' : 'English name'}
          <input dir="ltr" data-field="nameEn" maxLength={40} value={draft.nameEn} onChange={e => setDraft({ ...draft, nameEn: e.target.value })} className={`${field} mt-1`} /></label>
        <label className="text-xs font-semibold text-slate-700">{ar ? 'حالة التذكرة في هذه المرحلة' : 'Ticket status in this stage'}
          <select data-field="status" disabled={draft.isSystem} value={draft.status} onChange={e => setDraft({ ...draft, status: e.target.value as TicketStatus })} className={`${field} mt-1 disabled:opacity-60`}>
            {STATUS_LABELS.map(s => <option key={s.value} value={s.value}>{ar ? s.ar : s.en}</option>)}
          </select></label>
        <div className="text-xs font-semibold text-slate-700">{ar ? 'اللون' : 'Colour'}
          <div className="flex flex-wrap gap-2 mt-2">
            {Object.entries(STAGE_COLOR_CLASSES).map(([key, c]) => (
              <button key={key} type="button" aria-label={key} aria-pressed={draft.color === key} onClick={() => setDraft({ ...draft, color: key })}
                className={`w-6 h-6 rounded-full cursor-pointer ${c.dot} ${draft.color === key ? 'ring-2 ring-offset-2 ring-slate-900' : ''}`} />
            ))}
          </div></div>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => { setDraft(null); setError(''); }} className="px-3 py-1.5 rounded-lg text-sm text-slate-700 bg-white border border-slate-300 cursor-pointer">{ar ? 'إلغاء' : 'Cancel'}</button>
        <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-lg text-sm font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 cursor-pointer">{ar ? 'حفظ' : 'Save'}</button>
      </div>
    </form>
  );

  return (
    <div className="space-y-3" data-role="stages-manager">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs text-slate-600">{ar ? 'ترتيب المراحل هنا هو ترتيب أعمدة لوحة Kanban. المراحل الأساسية تُعدّل أسماؤها وألوانها ولا تُحذف.' : 'This order is the order of the Kanban columns. Built-in stages can be renamed and recoloured but not deleted.'}</p>
        <button type="button" data-role="add-stage" onClick={() => { setError(''); setDraft({ ...EMPTY }); }} className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-lg text-sm font-bold text-white bg-blue-600 hover:bg-blue-500 cursor-pointer">
          <Plus className="w-4 h-4" />{ar ? 'إضافة مرحلة' : 'Add stage'}</button>
      </div>
      {draft && !draft.id && form}
      {error && <p role="alert" data-role="form-error" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
      <ul className="space-y-2">
        {stages.map((s: TicketStageDef, i) => (
          <li key={s.id}>
            {draft?.id === s.id ? form : (
              <div data-stage={s.key} className="flex items-center gap-3 px-3 py-2 bg-white border border-slate-200 rounded-xl">
                <span className={`w-3 h-3 rounded-full shrink-0 ${stageColor(s.color).dot}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-slate-900 flex items-center gap-1.5">{ar ? s.nameAr : s.nameEn}{s.isSystem && <Lock className="w-3 h-3 text-slate-400" aria-label={ar ? 'مرحلة أساسية' : 'Built-in'} />}</div>
                  <div className="text-xs text-slate-600">{ar ? s.nameEn : s.nameAr} · {ar ? 'الحالة: ' : 'Status: '}{statusLabel(s.status)} · {tickets.filter(t => (t.stage || 'New') === s.key).length} {ar ? 'تذكرة' : 'tickets'}</div>
                </div>
                {confirmId === s.id ? (
                  <span className="flex items-center gap-1 text-xs font-semibold text-red-700">{ar ? 'حذف؟' : 'Delete?'}
                    <button type="button" aria-label={ar ? 'تأكيد الحذف' : 'Confirm delete'} data-role="confirm-delete" onClick={() => { setConfirmId(null); void run('DELETE', `/${s.id}`); }} className={iconBtn}><Check className="w-4 h-4 text-red-700" /></button>
                    <button type="button" aria-label={ar ? 'إلغاء' : 'Cancel'} onClick={() => setConfirmId(null)} className={iconBtn}><X className="w-4 h-4" /></button></span>
                ) : (
                  <span className="flex items-center">
                    <button type="button" disabled={busy || i === 0} aria-label={ar ? 'تقديم' : 'Move earlier'} onClick={() => move(i, -1)} className={iconBtn}><ArrowUp className="w-4 h-4" /></button>
                    <button type="button" disabled={busy || i === stages.length - 1} aria-label={ar ? 'تأخير' : 'Move later'} onClick={() => move(i, 1)} className={iconBtn}><ArrowDown className="w-4 h-4" /></button>
                    <button type="button" aria-label={ar ? 'تعديل' : 'Edit'} onClick={() => { setError(''); setDraft({ id: s.id, isSystem: s.isSystem, nameAr: s.nameAr, nameEn: s.nameEn, color: s.color, status: s.status }); }} className={iconBtn}><Edit3 className="w-4 h-4" /></button>
                    {!s.isSystem && <button type="button" data-role="delete-stage" aria-label={ar ? 'حذف' : 'Delete'} onClick={() => setConfirmId(s.id)} className={iconBtn}><Trash2 className="w-4 h-4 text-red-700" /></button>}
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TicketStagesModal({ onClose }: { onClose: () => void }) {
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" dir={dir}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h3 className="font-bold text-slate-900">{ar ? 'مراحل تقدم التذاكر' : 'Ticket progress stages'}</h3>
          <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 overflow-y-auto"><TicketStagesManager /></div>
      </div>
    </div>
  );
}
