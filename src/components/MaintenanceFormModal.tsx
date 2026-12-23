// Create or edit one maintenance record. Used by the maintenance table and by hardware tickets.
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Trash2, X, ShieldCheck, Upload, Paperclip } from 'lucide-react';
import { MaintenanceRecord, MaintenancePart, ElectronicDevice } from '../types';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { assetTypeLabel } from './assetTypeUi';

// Must match MAINTENANCE_TYPES / MAINTENANCE_STATUSES on the server (maintenanceController.ts).
export const MAINTENANCE_TYPE_INFO: Array<{ value: string; ar: string }> = [
  { value: 'Routine Maintenance', ar: 'صيانة دورية وقائية' },
  { value: 'Hardware Repair', ar: 'إصلاح عتاد' },
  { value: 'Component Replacement', ar: 'استبدال قطع' },
  { value: 'Upgrade', ar: 'ترقية' },
  { value: 'Inspection', ar: 'فحص ومعايرة' },
  { value: 'Emergency Service', ar: 'صيانة طارئة' },
  { value: 'Software Service', ar: 'خدمة برمجية / نظام تشغيل' },
];
export const MAINTENANCE_STATUS_INFO: Array<{ value: string; ar: string; cls: string }> = [
  { value: 'Scheduled', ar: 'مجدولة', cls: 'bg-violet-50 text-violet-700 border-violet-300' },
  { value: 'In Progress', ar: 'قيد التنفيذ', cls: 'bg-sky-50 text-sky-700 border-sky-300' },
  { value: 'Pending Parts', ar: 'بانتظار قطع الغيار', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  { value: 'Completed', ar: 'مكتملة', cls: 'bg-emerald-50 text-emerald-700 border-emerald-300' },
  { value: 'Cancelled', ar: 'ملغاة', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
];

export type MaintenanceFormState = {
  id?: number;
  assetId: string;
  maintenanceType: string;
  status: string;
  maintenanceDate: string;
  maintenanceRequesterName: string;
  ticketNo: string;
  maintenanceDescription: string;
  diagnosis: string;
  actionTaken: string;
  performedBy: string;
  vendor: string;
  underWarranty: boolean;
  parts: Array<{ name: string; quantity: string; unitCost: string }>;
  laborCost: string;
  nextMaintenanceDate: string;
  notes: string;
  documentName: string;
  documentData: string | null;
};
type FormState = MaintenanceFormState;

const today = () => new Date().toISOString().slice(0, 10);

/** Same rule as the server: managing needs an admin, a technical user or an asset permission. */
export function useCanManageMaintenance(): boolean {
  const { isAdmin, isTechnicalUser, hasPermission } = useAuth();
  return Boolean(isAdmin || isTechnicalUser || hasPermission('Asset Management.Edit') || hasPermission('Asset Management.Create')
    || hasPermission('devices.manage') || hasPermission('assets.manage'));
}

export function MaintenanceFormModal({ record, preset, lockAsset = false, onClose, onSaved }: {
  /** The record to edit; leave out to add a new one. */
  record?: MaintenanceRecord;
  /** Starting values of a new record. */
  preset?: Partial<MaintenanceFormState>;
  lockAsset?: boolean;
  onClose: () => void;
  onSaved: (created: boolean) => void;
}) {
  const { devices, assetTypes, createMaintenanceTableRecord, updateMaintenanceTableRecord } = useDevices();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const { currentUser } = useAuth();
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const money = (val: number | string | undefined) => {
    const n = Number(val) || 0;
    const f = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return ar ? `${f} د.ع` : `${f} IQD`;
  };
  const deviceById = useMemo(() => new Map(devices.map(d => [String(d.id), d])), [devices]);

  const newForm = (): FormState => {
    const assetId = preset?.assetId || (devices[0] ? String(devices[0].id) : '');
    const dev = deviceById.get(assetId);
    return {
      assetId,
      maintenanceType: 'Hardware Repair',
      status: 'In Progress',
      maintenanceDate: today(),
      maintenanceRequesterName: currentUser?.fullName || '',
      ticketNo: '',
      maintenanceDescription: '',
      diagnosis: '',
      actionTaken: '',
      performedBy: currentUser?.fullName || '',
      vendor: '',
      underWarranty: Boolean(dev?.isWarrantyActive),
      parts: [],
      laborCost: '0',
      nextMaintenanceDate: '',
      notes: '',
      documentName: '',
      documentData: null,
      ...preset,
    };
  };
  const editForm = (r: MaintenanceRecord): FormState => {
    const hasBreakdown = (r.partsUsed && r.partsUsed.length > 0) || Number(r.laborCost) > 0;
    return {
      id: r.id,
      assetId: String(r.assetId),
      maintenanceType: r.maintenanceType,
      status: r.status || 'Completed',
      maintenanceDate: (r.maintenanceDate || today()).slice(0, 10),
      maintenanceRequesterName: r.maintenanceRequesterName || '',
      ticketNo: r.ticketNo || '',
      maintenanceDescription: r.maintenanceDescription || '',
      diagnosis: r.diagnosis || '',
      actionTaken: r.actionTaken || '',
      performedBy: r.performedBy || '',
      vendor: r.vendor || '',
      underWarranty: Boolean(r.underWarranty),
      parts: (r.partsUsed || []).map(p => ({ name: p.name, quantity: String(p.quantity), unitCost: String(p.unitCost) })),
      // Older records only have a total: show it as labor so saving keeps the same total.
      laborCost: String(hasBreakdown ? (r.laborCost || 0) : (Number(r.costOfMaintenance) || 0)),
      nextMaintenanceDate: r.nextMaintenanceDate || '',
      notes: r.notes || '',
      documentName: '',
      documentData: null,
    };
  };

  const [form, setForm] = useState<FormState>(() => (record ? editForm(record) : newForm()));

  const partsTotal = (f: FormState) => f.parts.reduce((s, p) => s + (Number(p.quantity) || 0) * (Number(p.unitCost) || 0), 0);
  const formTotal = (f: FormState) => partsTotal(f) + (Number(f.laborCost) || 0);

  const onPickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setFormError(ar ? 'حجم الملف أكبر من 10 ميغابايت' : 'The file is larger than 10 MB');
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setForm(prev => ({ ...prev, documentName: file.name, documentData: reader.result as string }));
    reader.readAsDataURL(file);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!form.assetId) return setFormError(ar ? 'اختر الجهاز' : 'Choose the device');
    if (!form.maintenanceDescription.trim()) return setFormError(ar ? 'وصف المشكلة أو العمل مطلوب' : 'Describe the problem or the work');
    const badPart = form.parts.findIndex(p => !p.name.trim() || !(Number(p.quantity) >= 1) || !Number.isInteger(Number(p.quantity)) || Number(p.unitCost) < 0 || p.unitCost === '');
    if (badPart >= 0) return setFormError(ar ? `قطعة الغيار رقم ${badPart + 1}: أدخل الاسم والكمية (عدد صحيح) وسعر الوحدة` : `Part ${badPart + 1}: enter a name, a whole quantity and a unit cost`);
    if (!(Number(form.laborCost) >= 0)) return setFormError(ar ? 'أجور العمل يجب أن تكون رقماً موجباً' : 'Labor cost must be 0 or more');
    if (form.nextMaintenanceDate && form.nextMaintenanceDate < form.maintenanceDate) {
      return setFormError(ar ? 'موعد الصيانة القادمة يجب أن يكون بعد تاريخ هذه الصيانة' : 'The next maintenance date must be after this maintenance');
    }

    const parts: MaintenancePart[] = form.parts.map(p => ({ name: p.name.trim(), quantity: Number(p.quantity), unitCost: Number(p.unitCost) }));
    const payload: any = {
      maintenanceType: form.maintenanceType,
      status: form.status,
      maintenanceDate: new Date(form.maintenanceDate + 'T12:00:00').toISOString(),
      maintenanceRequesterName: form.maintenanceRequesterName.trim(),
      ticketNo: form.ticketNo.trim(),
      maintenanceDescription: form.maintenanceDescription.trim(),
      diagnosis: form.diagnosis.trim(),
      actionTaken: form.actionTaken.trim(),
      performedBy: form.performedBy.trim(),
      vendor: form.vendor.trim(),
      underWarranty: form.underWarranty,
      partsUsed: parts,
      laborCost: Number(form.laborCost) || 0,
      nextMaintenanceDate: form.nextMaintenanceDate,
      notes: form.notes.trim(),
    };
    if (form.documentData) {
      payload.maintenanceRequestDocument = {
        requestNumber: form.ticketNo.trim() || `REQ-${Date.now().toString().slice(-5)}`,
        requestDate: form.maintenanceDate,
        fileName: form.documentName,
        fileType: form.documentData.slice(5, form.documentData.indexOf(';')) || 'application/octet-stream',
        source: 'PC Upload',
        scannedAt: new Date().toISOString(),
        dataUrl: form.documentData,
      };
    }

    setSaving(true);
    const res = form.id
      ? await updateMaintenanceTableRecord(form.id, payload)
      : await createMaintenanceTableRecord({ ...payload, assetId: Number(form.assetId) });
    setSaving(false);
    if (!res.success) return setFormError(res.error || (ar ? 'تعذر حفظ السجل' : 'Could not save the record'));
    onSaved(!form.id);
  };

  const field = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-hidden focus:border-amber-500 transition';
  const label = 'block text-[11px] font-semibold text-slate-700 mb-1';
  const selectedDevice: ElectronicDevice | undefined = deviceById.get(form.assetId);

  return createPortal(
      <div className="fixed inset-0 z-[70] overflow-y-auto bg-black/70 backdrop-blur-xs flex items-center justify-center p-4" dir={dir}>
        <form onSubmit={submit} className="bg-white rounded-2xl border border-slate-300 shadow-2xl max-w-3xl w-full max-h-[94vh] overflow-y-auto" data-role="maintenance-form">
          <div className="flex items-center justify-between p-5 border-b border-slate-200 sticky top-0 bg-slate-50 z-10">
            <h3 className="font-bold text-slate-900">{form.id ? (ar ? `تعديل سجل الصيانة #${form.id}` : `Edit maintenance record #${form.id}`) : (ar ? 'سجل صيانة جديد' : 'New maintenance record')}</h3>
            <button type="button" onClick={() => onClose()} className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100"><X className="w-5 h-5" /></button>
          </div>
          <div className="p-5 space-y-5">
            {/* 1. Device and request */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-amber-800">{ar ? '١. الجهاز والطلب' : '1. Device and request'}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className={label}>{ar ? 'الجهاز *' : 'Device *'}</label>
                  <select value={form.assetId} disabled={!!form.id || lockAsset} data-field="assetId"
                    onChange={e => { const d = deviceById.get(e.target.value); setForm({ ...form, assetId: e.target.value, underWarranty: Boolean(d?.isWarrantyActive) }); }}
                    className={`${field} disabled:opacity-60`}>
                    {devices.map(d => (
                      <option key={d.id} value={String(d.id)}>{d.deviceCode} — {d.brand} {d.model} ({assetTypeLabel(assetTypes, d.deviceType, language)}{d.department ? `، ${d.department}` : ''})</option>
                    ))}
                  </select>
                  {selectedDevice && (
                    <p className="text-[11px] mt-1 text-slate-600">
                      {ar ? 'الحالة الحالية: ' : 'Current status: '}<span className="text-slate-800">{selectedDevice.status}</span>
                      {' • '}
                      {selectedDevice.isWarrantyActive
                        ? <span className="text-emerald-700">{ar ? `ضمن الضمان حتى ${selectedDevice.warrantyExpiryDate}` : `Under warranty until ${selectedDevice.warrantyExpiryDate}`}</span>
                        : <span>{ar ? 'خارج الضمان' : 'Out of warranty'}</span>}
                    </p>
                  )}
                </div>
                <div>
                  <label className={label}>{ar ? 'نوع الصيانة *' : 'Maintenance type *'}</label>
                  <select value={form.maintenanceType} onChange={e => setForm({ ...form, maintenanceType: e.target.value })} className={field} data-field="maintenanceType">
                    {MAINTENANCE_TYPE_INFO.map(t => <option key={t.value} value={t.value}>{ar ? t.ar : t.value}</option>)}
                  </select>
                </div>
                <div>
                  <label className={label}>{ar ? 'الحالة *' : 'Status *'}</label>
                  <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className={field} data-field="status">
                    {MAINTENANCE_STATUS_INFO.map(s => <option key={s.value} value={s.value}>{ar ? s.ar : s.value}</option>)}
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1">{ar ? '«قيد التنفيذ» و«بانتظار القطع» تجعل الجهاز «تحت الصيانة» تلقائياً.' : '"In Progress" and "Pending Parts" mark the device "Under Maintenance".'}</p>
                </div>
                <div>
                  <label className={label}>{ar ? 'تاريخ الصيانة *' : 'Maintenance date *'}</label>
                  <input type="date" value={form.maintenanceDate} onChange={e => setForm({ ...form, maintenanceDate: e.target.value })} className={field} required data-field="maintenanceDate" />
                </div>
                <div>
                  <label className={label}>{ar ? 'مقدم الطلب' : 'Requested by'}</label>
                  <input value={form.maintenanceRequesterName} onChange={e => setForm({ ...form, maintenanceRequesterName: e.target.value })} maxLength={120} className={field} />
                </div>
                <div>
                  <label className={label}>{ar ? 'رقم التذكرة (إن وجد)' : 'Ticket number (optional)'}</label>
                  <input value={form.ticketNo} onChange={e => setForm({ ...form, ticketNo: e.target.value })} maxLength={40} dir="ltr" className={field} placeholder="TCK-2026-0001" />
                </div>
              </div>
              <div>
                <label className={label}>{ar ? 'وصف المشكلة أو العمل المطلوب *' : 'Problem or requested work *'}</label>
                <textarea value={form.maintenanceDescription} onChange={e => setForm({ ...form, maintenanceDescription: e.target.value })} rows={2} maxLength={2000} className={`${field} resize-none`} data-field="maintenanceDescription" />
              </div>
            </section>

            {/* 2. Work done */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-amber-800">{ar ? '٢. العمل المنجز' : '2. Work done'}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>{ar ? 'التشخيص' : 'Diagnosis'}</label>
                  <textarea value={form.diagnosis} onChange={e => setForm({ ...form, diagnosis: e.target.value })} rows={2} maxLength={2000} className={`${field} resize-none`} data-field="diagnosis" />
                </div>
                <div>
                  <label className={label}>{ar ? 'الإجراء المتخذ' : 'Action taken'}</label>
                  <textarea value={form.actionTaken} onChange={e => setForm({ ...form, actionTaken: e.target.value })} rows={2} maxLength={2000} className={`${field} resize-none`} data-field="actionTaken" />
                </div>
                <div>
                  <label className={label}>{ar ? 'الفني المنفذ' : 'Technician'}</label>
                  <input value={form.performedBy} onChange={e => setForm({ ...form, performedBy: e.target.value })} maxLength={120} className={field} />
                </div>
                <div>
                  <label className={label}>{ar ? 'جهة خارجية / وكيل الصيانة (إن وجد)' : 'External service provider (optional)'}</label>
                  <input value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })} maxLength={150} className={field} data-field="vendor" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={form.underWarranty} onChange={e => setForm({ ...form, underWarranty: e.target.checked })} className="accent-emerald-500" data-field="underWarranty" />
                <ShieldCheck className="w-4 h-4 text-emerald-700" />{ar ? 'الصيانة مشمولة بالضمان' : 'Covered by warranty'}
              </label>
            </section>

            {/* 3. Parts and costs */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-amber-800">{ar ? '٣. قطع الغيار والتكاليف (د.ع)' : '3. Parts and costs (IQD)'}</h4>
                <button type="button" data-role="add-part" onClick={() => setForm({ ...form, parts: [...form.parts, { name: '', quantity: '1', unitCost: '0' }] })}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 hover:bg-amber-100">
                  <Plus className="w-3.5 h-3.5" />{ar ? 'إضافة قطعة' : 'Add part'}
                </button>
              </div>
              {form.parts.length > 0 && (
                <div className="space-y-2">
                  {form.parts.map((p, i) => (
                    <div key={i} className="grid grid-cols-12 gap-2 items-center" data-role="part-row">
                      <input value={p.name} onChange={e => { const parts = [...form.parts]; parts[i] = { ...p, name: e.target.value }; setForm({ ...form, parts }); }}
                        placeholder={ar ? 'اسم القطعة' : 'Part name'} maxLength={100} className={`${field} col-span-5`} data-field="partName" />
                      <input type="number" min={1} step={1} value={p.quantity} onChange={e => { const parts = [...form.parts]; parts[i] = { ...p, quantity: e.target.value }; setForm({ ...form, parts }); }}
                        className={`${field} col-span-2`} title={ar ? 'الكمية' : 'Quantity'} data-field="partQty" />
                      <input type="number" min={0} step="any" value={p.unitCost} onChange={e => { const parts = [...form.parts]; parts[i] = { ...p, unitCost: e.target.value }; setForm({ ...form, parts }); }}
                        className={`${field} col-span-3`} title={ar ? 'سعر الوحدة' : 'Unit cost'} data-field="partCost" />
                      <span className="col-span-1 text-[11px] font-mono text-slate-600 text-end">{((Number(p.quantity) || 0) * (Number(p.unitCost) || 0)).toLocaleString('en-US')}</span>
                      <button type="button" onClick={() => setForm({ ...form, parts: form.parts.filter((_, j) => j !== i) })} className="col-span-1 p-1.5 rounded-lg text-slate-600 hover:text-red-700 hover:bg-slate-100 justify-self-end"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className={label}>{ar ? 'أجور العمل' : 'Labor cost'}</label>
                  <input type="number" min={0} step="any" value={form.laborCost} onChange={e => setForm({ ...form, laborCost: e.target.value })} className={field} data-field="laborCost" />
                </div>
                <div className="text-xs text-slate-600">{ar ? 'قطع الغيار: ' : 'Parts: '}<span className="font-mono text-slate-800">{money(partsTotal(form))}</span></div>
                <div className="text-sm text-end">{ar ? 'الإجمالي: ' : 'Total: '}<span className="font-mono font-bold text-emerald-700" data-role="form-total">{money(formTotal(form))}</span></div>
              </div>
            </section>

            {/* 4. Follow-up */}
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-amber-800">{ar ? '٤. المتابعة والمرفقات' : '4. Follow-up and attachments'}</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>{ar ? 'موعد الصيانة الدورية القادمة' : 'Next preventive maintenance'}</label>
                  <input type="date" value={form.nextMaintenanceDate} min={form.maintenanceDate} onChange={e => setForm({ ...form, nextMaintenanceDate: e.target.value })} className={field} data-field="nextMaintenanceDate" />
                  <div className="flex gap-1.5 mt-1.5">
                    {[3, 6, 12].map(m => (
                      <button type="button" key={m} onClick={() => { const d = new Date(form.maintenanceDate + 'T12:00:00'); d.setMonth(d.getMonth() + m); setForm({ ...form, nextMaintenanceDate: d.toISOString().slice(0, 10) }); }}
                        className="px-2 py-0.5 rounded-md text-[10px] text-slate-700 bg-white border border-slate-300 hover:border-slate-400">
                        +{m} {ar ? 'شهر' : 'mo'}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className={label}>{ar ? 'وثيقة الطلب أو تقرير الصيانة' : 'Request document or service report'}</label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed border-slate-300 text-xs text-slate-700 cursor-pointer hover:border-slate-400">
                    {form.documentName ? <Paperclip className="w-4 h-4 text-emerald-700" /> : <Upload className="w-4 h-4" />}
                    <span className="truncate">{form.documentName || (form.id ? (ar ? 'استبدال المرفق (اختياري)' : 'Replace attachment (optional)') : (ar ? 'اختيار ملف (PDF أو صورة)' : 'Choose a file (PDF or image)'))}</span>
                    <input type="file" accept="application/pdf,image/*" onChange={onPickFile} className="hidden" />
                  </label>
                </div>
              </div>
              <div>
                <label className={label}>{ar ? 'ملاحظات' : 'Notes'}</label>
                <textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} maxLength={2000} className={`${field} resize-none`} />
              </div>
            </section>

            {formError && <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-300 rounded-lg px-3 py-2" role="alert" data-role="form-error">{formError}</p>}
          </div>
          <div className="flex justify-end gap-2 p-4 border-t border-slate-200 sticky bottom-0 bg-slate-50">
            <button type="button" onClick={() => onClose()} className="px-4 py-2 rounded-xl text-sm text-slate-700 bg-white hover:bg-slate-200">{ar ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl text-sm font-bold text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-50">
              {saving ? (ar ? 'جارٍ الحفظ...' : 'Saving...') : (ar ? 'حفظ السجل' : 'Save record')}
            </button>
          </div>
        </form>
      </div>,
    document.body,
  );
}
