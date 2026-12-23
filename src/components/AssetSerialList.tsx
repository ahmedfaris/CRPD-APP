// Entry of many serial numbers (typed, pasted from Excel, or scanned one after another) with live
// checks: repeated in the list, or already registered for the same type and model.
import React, { useMemo } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { ElectronicDevice } from '../types';
import { MAX_BULK_ASSETS, findSerialConflicts, parseSerialList, repeatedSerials } from '../utils/serials';

/** The serials in the text and why they cannot be saved yet (null when they can). */
export function useSerialList(text: string, devices: ElectronicDevice[], type: string, model: string, ar: boolean) {
  return useMemo(() => {
    const serials = parseSerialList(text);
    const repeated = repeatedSerials(serials);
    const conflicts = findSerialConflicts(devices, type, model, serials);
    let problem: string | null = null;
    if (serials.length === 0) problem = ar ? 'أدخل سيريالاً واحداً على الأقل' : 'Enter at least one serial number';
    else if (serials.length > MAX_BULK_ASSETS) problem = ar ? `الحد الأقصى ${MAX_BULK_ASSETS} جهاز في المرة الواحدة` : `At most ${MAX_BULK_ASSETS} devices at a time`;
    else if (repeated.length) problem = (ar ? 'مكرر في القائمة: ' : 'Repeated in the list: ') + repeated.join(', ');
    else if (conflicts.length) problem = (ar ? 'مسجل مسبقاً لنفس النوع والموديل: ' : 'Already registered for this type and model: ') + conflicts.map(c => `${c.serial} (${c.device.deviceCode})`).join(', ');
    return { serials, problem };
  }, [text, devices, type, model, ar]);
}

export function AssetSerialList({ value, onChange, count, problem, ar }: {
  value: string; onChange: (v: string) => void; count: number; problem: string | null; ar: boolean;
}) {
  const touched = value.trim() !== '';
  return (
    <div>
      <textarea value={value} onChange={e => onChange(e.target.value)} rows={8} dir="ltr" data-field="serials" autoFocus
        placeholder={'SN-0001\nSN-0002\nSN-0003'} aria-label={ar ? 'السيريالات' : 'Serial numbers'}
        className="w-full bg-white border border-slate-300 rounded-xl px-4 py-3 text-slate-900 placeholder-slate-400 text-sm font-mono focus:outline-hidden focus:border-cyan-500" />
      <div className="flex items-start justify-between gap-3 mt-1.5 text-xs">
        <span className="text-slate-600">{ar ? 'سيريال واحد في كل سطر. يمكن اللصق من Excel أو المسح بقارئ الباركود.' : 'One serial per line. Paste from Excel or scan with a barcode reader.'}</span>
        <span className="font-bold text-slate-900 shrink-0" data-role="serial-count">{ar ? `العدد: ${count}` : `Count: ${count}`}</span>
      </div>
      {touched && (
        <p role="status" data-role="serial-check" className={`mt-2 flex items-start gap-1.5 text-xs font-semibold rounded-lg border px-3 py-2 break-all ${problem ? 'text-red-700 bg-red-50 border-red-200' : 'text-emerald-700 bg-emerald-50 border-emerald-200'}`}>
          {problem ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
          {problem || (ar ? 'لا يوجد تكرار' : 'No duplicates')}
        </p>
      )}
    </div>
  );
}
