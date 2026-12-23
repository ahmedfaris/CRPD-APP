// Copy a registered asset: every detail stays the same, only the serial numbers are entered.
import React, { useState } from 'react';
import { Copy, X } from 'lucide-react';
import { ElectronicDevice } from '../types';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { assetTypeLabel } from './assetTypeUi';
import { AssetSerialList, useSerialList } from './AssetSerialList';

export function CloneAssetModal({ source, onClose, onDone }: { source: ElectronicDevice; onClose: () => void; onDone: (added: ElectronicDevice[]) => void }) {
  const { devices, assetTypes, addDevicesBulk } = useDevices();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { serials, problem } = useSerialList(text, devices, source.deviceType, source.model, ar);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) { setError(problem); return; }
    setSaving(true);
    const res = await addDevicesBulk(serials, { sourceId: source.id });
    setSaving(false);
    if (!res.success) { setError(res.error || (ar ? 'تعذر استنساخ الأصل' : 'Could not copy the asset')); return; }
    onDone(res.data || []);
  };

  const facts: Array<[string, string | undefined]> = [
    [ar ? 'النوع' : 'Type', assetTypeLabel(assetTypes, source.deviceType, language)],
    [ar ? 'الماركة والموديل' : 'Brand and model', `${source.brand} ${source.model}`],
    [ar ? 'القسم' : 'Department', ar ? (source.departmentAr || source.department) : source.department],
    [ar ? 'المستخدم' : 'Assigned to', source.assignedEmployee],
    [ar ? 'تاريخ الشراء والضمان' : 'Purchase and warranty', `${source.dateOfPurchase} — ${source.warrantyPeriod}`],
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" dir={dir}>
      <form onSubmit={submit} data-role="clone-form" className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[92vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Copy className="w-5 h-5 text-cyan-700" />{ar ? 'استنساخ الأصل' : 'Copy asset'}
            <span className="font-mono text-sm text-cyan-700">{source.deviceCode}</span>
          </h3>
          <button type="button" onClick={onClose} aria-label={ar ? 'إغلاق' : 'Close'} className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-4 overflow-y-auto">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-xs bg-slate-50 border border-slate-200 rounded-xl p-3">
            {facts.filter(([, v]) => v).map(([k, v]) => (
              <div key={k}><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-slate-900">{v}</dd></div>
            ))}
          </dl>
          <p className="text-xs text-slate-600">
            {ar ? 'تُنسخ كل البيانات، ويحصل كل جهاز على رمز أصل جديد. لا يُنسخ عنوان IP وMAC ولا سجل الصيانة والتحويلات لأنها تخص الجهاز الأصلي.'
              : 'All details are copied and each device gets a new asset code. IP and MAC addresses, maintenance and transfer history are not copied: they belong to the original device.'}
          </p>
          <AssetSerialList value={text} onChange={v => { setText(v); setError(''); }} count={serials.length} problem={problem} ar={ar} />
          {error && <p role="alert" data-role="form-error" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm text-slate-700 bg-slate-100 hover:bg-slate-200">{ar ? 'إلغاء' : 'Cancel'}</button>
          <button type="submit" disabled={saving || !!problem} className="px-5 py-2 rounded-xl text-sm font-bold text-white bg-cyan-700 hover:bg-cyan-600 disabled:opacity-50">
            {saving ? (ar ? 'جارٍ الحفظ...' : 'Saving...') : (ar ? `إضافة ${serials.length || ''} جهاز` : `Add ${serials.length || ''} device(s)`)}
          </button>
        </div>
      </form>
    </div>
  );
}
