// Add or edit one asset type. Opened from the asset types tab and from the "+" beside the type
// list of the asset forms, where the new type is then selected.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Check } from 'lucide-react';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { AssetType } from '../types';
import { ASSET_TYPE_ICONS, AssetTypeIcon } from './assetTypeUi';

type FormState = {
  id?: number;
  nameEn: string;
  nameAr: string;
  codePrefix: string;
  category: 'electronic' | 'network';
  icon: string;
  description: string;
  isBuiltIn?: boolean;
  deviceCount?: number;
};

const EMPTY_FORM: FormState = { nameEn: '', nameAr: '', codePrefix: '', category: 'electronic', icon: 'device', description: '' };

interface Props {
  /** The type to edit; leave out to add a new one. */
  edit?: AssetType;
  onClose: () => void;
  onSaved?: (type?: AssetType) => void;
}

export function AssetTypeFormModal({ edit: t, onClose, onSaved }: Props) {
  const { saveAssetType } = useDevices();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const [form, setForm] = useState<FormState>(() => t ? {
    id: t.id, nameEn: t.nameEn, nameAr: t.nameAr, codePrefix: t.codePrefix,
    category: (t.category === 'network' ? 'network' : 'electronic'), icon: t.icon || 'device',
    description: t.description || '', isBuiltIn: t.isBuiltIn, deviceCount: t.deviceCount,
  } : { ...EMPTY_FORM });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // it may be opened from inside another form
    if (!form.nameEn.trim() || !form.nameAr.trim()) {
      setFormError(ar ? 'الاسم بالعربية والإنجليزية مطلوب' : 'Arabic and English names are required');
      return;
    }
    if (!/^[A-Za-z][A-Za-z0-9]{1,3}$/.test(form.codePrefix.trim())) {
      setFormError(ar ? 'بادئة الرمز: من 2 إلى 4 أحرف أو أرقام تبدأ بحرف (مثل PC أو UPS)' : 'Code prefix: 2-4 letters or digits starting with a letter (e.g. PC, UPS)');
      return;
    }
    setSaving(true);
    const res = await saveAssetType({
      nameEn: form.nameEn.trim(),
      nameAr: form.nameAr.trim(),
      codePrefix: form.codePrefix.trim().toUpperCase(),
      category: form.category,
      icon: form.icon,
      description: form.description.trim(),
    }, form.id);
    setSaving(false);
    if (res.success) {
      onSaved?.(res.data);
      onClose();
    } else {
      setFormError(res.error || (ar ? 'تعذر حفظ نوع الأصل' : 'Could not save the asset type'));
    }
  };

  const input = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-hidden focus:border-cyan-500 transition';
  const label = 'block text-xs font-semibold text-slate-700 mb-1.5';

  return createPortal(
      <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" dir={dir}>
        <form onSubmit={submit} data-role="asset-type-form"
          className="bg-white border border-slate-300 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">{form.id ? (ar ? 'تعديل نوع الأصل' : 'Edit asset type') : (ar ? 'إضافة نوع أصل' : 'Add asset type')}</h3>
            <button type="button" onClick={() => onClose()} className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100"><X className="w-4 h-4" /></button>
          </div>
          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>{ar ? 'الاسم بالعربية *' : 'Arabic name *'}</label>
                <input value={form.nameAr} onChange={e => setForm({ ...form, nameAr: e.target.value })} dir="rtl" maxLength={60} className={input} data-field="nameAr" placeholder={ar ? 'مثال: جهاز عرض' : 'e.g. جهاز عرض'} />
              </div>
              <div>
                <label className={label}>{ar ? 'الاسم بالإنجليزية *' : 'English name *'}</label>
                <input value={form.nameEn} onChange={e => setForm({ ...form, nameEn: e.target.value })} dir="ltr" maxLength={60} className={input} data-field="nameEn" placeholder="e.g. Projector" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label}>{ar ? 'بادئة رمز الأصل *' : 'Asset code prefix *'}</label>
                <input value={form.codePrefix} onChange={e => setForm({ ...form, codePrefix: e.target.value.toUpperCase() })} dir="ltr" maxLength={4}
                  className={`${input} font-mono uppercase`} data-field="codePrefix" placeholder="PJ" />
                <p className="text-[11px] text-slate-500 mt-1">
                  {ar ? 'مثال على الرمز: ' : 'Example code: '}<span className="font-mono text-cyan-700">{(form.codePrefix || 'XX').toUpperCase()}-001</span>
                  {form.id && (form.deviceCount || 0) > 0 && (ar ? ' — يُطبَّق على الأجهزة الجديدة فقط' : ' — applies to new devices only')}
                </p>
              </div>
              <div>
                <label className={label}>{ar ? 'الفئة' : 'Category'}</label>
                <select value={form.category} onChange={e => setForm({ ...form, category: e.target.value as FormState['category'] })} className={input} data-field="category">
                  <option value="electronic">{ar ? 'أجهزة إلكترونية ومكتبية' : 'Electronic & office'}</option>
                  <option value="network">{ar ? 'أجهزة شبكات' : 'Network'}</option>
                </select>
              </div>
            </div>
            <div>
              <label className={label}>{ar ? 'الأيقونة' : 'Icon'}</label>
              <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5">
                {Object.entries(ASSET_TYPE_ICONS).map(([key, v]) => (
                  <button type="button" key={key} onClick={() => setForm({ ...form, icon: key })} title={ar ? v.labelAr : v.labelEn} data-icon={key}
                    className={`h-10 rounded-lg border flex items-center justify-center transition ${form.icon === key ? 'border-cyan-400 bg-cyan-50' : 'border-slate-300 bg-white hover:border-slate-400'}`}>
                    <AssetTypeIcon icon={key} className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className={label}>{ar ? 'وصف مختصر' : 'Short description'}</label>
              <textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} rows={2} maxLength={300} className={`${input} resize-none`} data-field="description" />
            </div>
            {formError && (
              <p className="text-xs font-semibold text-red-700 bg-red-50 border border-red-300 rounded-lg px-3 py-2" role="alert" data-role="form-error">{formError}</p>
            )}
          </div>
          <div className="px-6 py-4 border-t border-slate-200 flex justify-end gap-2">
            <button type="button" onClick={() => onClose()} className="px-4 py-2 rounded-xl text-sm text-slate-700 bg-white hover:bg-slate-200">{ar ? 'إلغاء' : 'Cancel'}</button>
            <button type="submit" disabled={saving} className="px-5 py-2 rounded-xl text-sm font-bold text-white bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 flex items-center gap-1.5">
              <Check className="w-4 h-4" />{ar ? 'حفظ' : 'Save'}
            </button>
          </div>
        </form>
      </div>,
    document.body,
  );
}
