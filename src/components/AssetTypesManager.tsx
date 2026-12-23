// Asset types management: add, edit, deactivate and delete the device types used by the
// Asset Management app (each type has an Arabic/English name, category, icon and code prefix).
import React, { useMemo, useState } from 'react';
import { Plus, Edit3, Trash2, X, Power, Tags, Search, AlertCircle } from 'lucide-react';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { AssetType } from '../types';
import { AssetTypeIcon } from './assetTypeUi';
import { AssetTypeFormModal } from './AssetTypeFormModal';

interface Props {
  canManage: boolean;
}

export function AssetTypesManager({ canManage }: Props) {
  const { assetTypes, saveAssetType, deleteAssetType, fetchAssetTypes } = useDevices();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const [form, setForm] = useState<{ edit?: AssetType } | null>(null);
  const [pageError, setPageError] = useState('');
  const [query, setQuery] = useState('');
  const [toDelete, setToDelete] = useState<AssetType | null>(null);

  // Device counts change as devices are added; refresh when the tab opens.
  React.useEffect(() => { fetchAssetTypes(); }, [fetchAssetTypes]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return assetTypes.filter(t => !q || [t.nameEn, t.nameAr, t.codePrefix, t.key].some(v => (v || '').toLowerCase().includes(q)));
  }, [assetTypes, query]);

  const openNew = () => setForm({});
  const openEdit = (t: AssetType) => setForm({ edit: t });

  const toggleActive = async (t: AssetType) => {
    setPageError('');
    const res = await saveAssetType({ isActive: !t.isActive }, t.id);
    if (!res.success) setPageError(res.error || '');
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    setPageError('');
    const res = await deleteAssetType(toDelete.id);
    if (!res.success) setPageError(res.error || '');
    setToDelete(null);
  };

  return (
    <div className="space-y-5" dir={dir} data-role="asset-types">
      <div className="bg-white rounded-2xl border border-slate-300 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-700 border border-cyan-300 flex items-center justify-center shrink-0">
            <Tags className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-900">{ar ? 'أنواع الأصول' : 'Asset types'}</h2>
            <p className="text-xs text-slate-600 mt-0.5 max-w-2xl">
              {ar
                ? 'الأنواع المتاحة عند تسجيل جهاز. لكل نوع بادئة رمز تُستخدم في ترقيم الأصول (مثل PC-001). النوع المستخدم لا يُحذف ويمكن إيقافه.'
                : 'Types offered when registering a device. Each type has a code prefix used for asset numbers (e.g. PC-001). A type in use cannot be deleted, only deactivated.'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-600 absolute start-3 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder={ar ? 'بحث...' : 'Search...'}
              className="bg-slate-50 border border-slate-300 rounded-xl ps-9 pe-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-hidden focus:border-cyan-500 w-44" />
          </div>
          {canManage && (
            <button onClick={openNew} data-role="add-asset-type"
              className="flex items-center gap-1.5 px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold transition shadow-lg shadow-cyan-600/20">
              <Plus className="w-4 h-4" />
              {ar ? 'إضافة نوع' : 'Add type'}
            </button>
          )}
        </div>
      </div>

      {pageError && (
        <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-red-50 border border-red-300 text-red-700 text-sm" role="alert">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4" />{pageError}</span>
          <button onClick={() => setPageError('')}><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {visible.map(t => (
          <div key={t.id} data-role="asset-type-card" data-key={t.key}
            className={`rounded-2xl border p-4 flex gap-3 transition ${t.isActive ? 'bg-white border-slate-300' : 'bg-slate-50 border-slate-200 opacity-60'}`}>
            <div className="w-11 h-11 rounded-xl bg-slate-50 border border-slate-300 flex items-center justify-center shrink-0">
              <AssetTypeIcon icon={t.icon} className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center flex-wrap gap-1.5">
                <span className="font-bold text-slate-900 text-sm">{ar ? t.nameAr : t.nameEn}</span>
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-300">{t.codePrefix}-001</span>
                {t.isBuiltIn && <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">{ar ? 'أساسي' : 'Built-in'}</span>}
                {!t.isActive && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800">{ar ? 'موقوف' : 'Inactive'}</span>}
              </div>
              <div className="text-xs text-slate-600 mt-0.5">{ar ? t.nameEn : t.nameAr}</div>
              <div className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-2">
                <span>{t.category === 'network' ? (ar ? 'شبكات' : 'Network') : (ar ? 'إلكتروني ومكتبي' : 'Electronic & office')}</span>
                <span>•</span>
                <span data-role="device-count">{ar ? `${t.deviceCount || 0} جهاز` : `${t.deviceCount || 0} devices`}</span>
              </div>
              {t.description && <p className="text-[11px] text-slate-600 mt-1 line-clamp-2">{t.description}</p>}
            </div>
            {canManage && (
              <div className="flex flex-col gap-1 shrink-0">
                <button onClick={() => openEdit(t)} title={ar ? 'تعديل' : 'Edit'} data-role="edit-type"
                  className="p-1.5 rounded-lg text-slate-600 hover:text-cyan-700 hover:bg-slate-200 transition"><Edit3 className="w-3.5 h-3.5" /></button>
                <button onClick={() => toggleActive(t)} title={t.isActive ? (ar ? 'إيقاف' : 'Deactivate') : (ar ? 'تفعيل' : 'Activate')} data-role="toggle-type"
                  className={`p-1.5 rounded-lg transition hover:bg-slate-200 ${t.isActive ? 'text-emerald-700 hover:text-amber-800' : 'text-slate-500 hover:text-emerald-700'}`}><Power className="w-3.5 h-3.5" /></button>
                {!t.isBuiltIn && (
                  <button onClick={() => setToDelete(t)} disabled={(t.deviceCount || 0) > 0} data-role="delete-type"
                    title={(t.deviceCount || 0) > 0 ? (ar ? 'لا يمكن حذف نوع مستخدم؛ أوقفه بدلاً من ذلك' : 'In use: deactivate instead') : (ar ? 'حذف' : 'Delete')}
                    className="p-1.5 rounded-lg text-slate-600 hover:text-red-700 hover:bg-slate-200 transition disabled:opacity-30 disabled:cursor-not-allowed"><Trash2 className="w-3.5 h-3.5" /></button>
                )}
              </div>
            )}
          </div>
        ))}
        {visible.length === 0 && (
          <div className="col-span-full text-center text-sm text-slate-600 py-10">{ar ? 'لا توجد أنواع مطابقة' : 'No matching types'}</div>
        )}
      </div>

      {form && <AssetTypeFormModal edit={form.edit} onClose={() => setForm(null)} />}

      {/* Delete confirmation */}
      {toDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-sm p-6 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 mb-2">{ar ? 'حذف نوع الأصل' : 'Delete asset type'}</h3>
            <p className="text-sm text-slate-700 mb-5">{ar ? `هل تريد حذف النوع "${toDelete.nameAr}"؟` : `Delete the type "${toDelete.nameEn}"?`}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setToDelete(null)} className="px-4 py-2 rounded-xl text-sm text-slate-700 bg-white hover:bg-slate-200">{ar ? 'إلغاء' : 'Cancel'}</button>
              <button onClick={confirmDelete} data-role="confirm-delete" className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-500">{ar ? 'حذف' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
