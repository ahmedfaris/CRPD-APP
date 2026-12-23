// How each asset type is spread over the departments: one row per department, one column per type.
// Darker blue = more devices; the number is always written, so colour is never the only cue.
import React, { useMemo } from 'react';
import { LayoutGrid } from 'lucide-react';
import { AssetType, ElectronicDevice } from '../types';
import { assetTypeLabel, findAssetType } from './assetTypeUi';

const STEPS = ['bg-blue-50 text-slate-900', 'bg-blue-100 text-slate-900', 'bg-blue-200 text-slate-900', 'bg-blue-300 text-slate-900', 'bg-blue-700 text-white'];

export function AssetTypeDepartmentMatrix({ devices, assetTypes, language, onSelect }: {
  devices: ElectronicDevice[]; assetTypes: AssetType[]; language: 'ar' | 'en'; onSelect: (type: string, department?: string) => void;
}) {
  const ar = language === 'ar';
  const { types, depts, max } = useMemo(() => {
    const typeTotals = new Map<string, number>();
    const rows = new Map<string, { key: string; nameAr: string; total: number; cells: Map<string, number> }>();
    for (const d of devices) {
      const type = findAssetType(assetTypes, d.deviceType)?.key || d.deviceType || 'Other';
      const key = d.department || 'Other';
      typeTotals.set(type, (typeTotals.get(type) || 0) + 1);
      const row = rows.get(key) || { key, nameAr: '', total: 0, cells: new Map<string, number>() };
      row.nameAr ||= d.departmentAr || '';
      row.total += 1;
      row.cells.set(type, (row.cells.get(type) || 0) + 1);
      rows.set(key, row);
    }
    const depts = [...rows.values()].sort((a, b) => b.total - a.total);
    return {
      types: [...typeTotals].sort((a, b) => b[1] - a[1]).map(([key, total]) => ({ key, total })),
      depts,
      max: Math.max(1, ...depts.flatMap(r => [...r.cells.values()])),
    };
  }, [devices, assetTypes]);

  const step = (n: number) => STEPS[Math.min(STEPS.length - 1, Math.ceil((n / max) * STEPS.length) - 1)];
  const head = 'px-3 py-2 text-xs font-bold text-slate-700 bg-slate-50 whitespace-nowrap';

  return (
    <section data-role="type-dept-matrix" className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <h4 className="font-bold text-slate-900 text-sm flex items-center gap-2">
          <LayoutGrid className="w-4 h-4 text-blue-700" />{ar ? 'توزيع أنواع الأصول على الأقسام' : 'Asset types by department'}
        </h4>
        {devices.length > 0 && (
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
            <span>{ar ? 'أقل' : 'Fewer'}</span>
            {STEPS.map(c => <span key={c} className={`w-5 h-3 rounded-sm ${c}`} />)}
            <span>{ar ? 'أكثر' : 'More'}</span>
          </div>
        )}
      </div>
      {devices.length === 0 ? (
        <p className="text-xs text-slate-600 py-6 text-center">{ar ? 'لا توجد أصول مسجلة حالياً' : 'No assets registered yet'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0.5 text-sm">
            <thead>
              <tr>
                <th scope="col" className={`${head} text-start sticky start-0`}>{ar ? 'القسم' : 'Department'}</th>
                {types.map(t => <th key={t.key} scope="col" className={`${head} text-center`}>{assetTypeLabel(assetTypes, t.key, language)}</th>)}
                <th scope="col" className={`${head} text-center`}>{ar ? 'المجموع' : 'Total'}</th>
              </tr>
            </thead>
            <tbody>
              {depts.map(d => {
                const name = (ar && d.nameAr) || d.key;
                return (
                  <tr key={d.key}>
                    <th scope="row" className="px-3 py-2 text-xs font-semibold text-slate-800 text-start bg-white sticky start-0 min-w-40">{name}</th>
                    {types.map(t => {
                      const n = d.cells.get(t.key) || 0;
                      const label = `${name} — ${assetTypeLabel(assetTypes, t.key, language)}: ${n}`;
                      return (
                        <td key={t.key} className="p-0 text-center">
                          {n === 0 ? <span className="block py-2 text-slate-400" title={label}>–</span> : (
                            <button type="button" title={label} aria-label={label} onClick={() => onSelect(t.key, d.key)}
                              className={`block w-full py-2 rounded font-bold cursor-pointer hover:outline-2 hover:outline-slate-900 ${step(n)}`}>{n}</button>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-2 text-center font-bold text-slate-900 bg-slate-50">{d.total}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" className={`${head} text-start sticky start-0`}>{ar ? 'المجموع' : 'Total'}</th>
                {types.map(t => <td key={t.key} className="px-3 py-2 text-center font-bold text-slate-900 bg-slate-50">{t.total}</td>)}
                <td className="px-3 py-2 text-center font-bold text-slate-900 bg-slate-100">{devices.length}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
