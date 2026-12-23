// The maintenance record of the asset named in a hardware ticket: read it, update it, or add one
// without leaving the ticket.
import React, { useState } from 'react';
import { ClipboardList, Edit3, Plus } from 'lucide-react';
import { MaintenanceRecord, Ticket } from '../types';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { MAINTENANCE_STATUS_INFO, MAINTENANCE_TYPE_INFO, MaintenanceFormModal, useCanManageMaintenance } from './MaintenanceFormModal';

export function TicketMaintenancePanel({ ticket }: { ticket: Ticket }) {
  const { devices, maintenanceRecords } = useDevices();
  const { language } = useLanguage();
  const ar = language === 'ar';
  const canManage = useCanManageMaintenance();
  const [open, setOpen] = useState<{ record?: MaintenanceRecord } | null>(null);
  const [saved, setSaved] = useState(false);

  const details = ticket.hardwareDetails as any;
  const code = String(details?.deviceCode || '').trim();
  const device = devices.find(d => details?.deviceId && String(d.id) === String(details.deviceId) && (!code || d.deviceCode === code))
    || (code ? devices.find(d => d.deviceCode === code) : undefined);
  const records = maintenanceRecords.filter(r => r.ticketNo && r.ticketNo === ticket.ticketNo);
  if (!device && records.length === 0) return null;

  return (
    <div data-role="ticket-maintenance" className="p-4 bg-white border border-amber-200 rounded-xl space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-slate-900 flex items-center gap-1.5"><ClipboardList className="w-4 h-4 text-amber-600" />{ar ? 'سجل صيانة الأصل' : 'Asset maintenance record'}</span>
        {canManage && device && (
          <button type="button" data-role="add-maintenance" onClick={() => setOpen({})} className="flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-amber-900 bg-amber-100 hover:bg-amber-200 border border-amber-300 cursor-pointer">
            <Plus className="w-3.5 h-3.5" />{ar ? 'إضافة سجل' : 'Add record'}</button>
        )}
      </div>
      {saved && <p role="status" className="font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">{ar ? 'تم تحديث سجل صيانة الأصل' : 'Asset maintenance record updated'}</p>}
      {records.length === 0 && <p className="text-slate-600">{ar ? `لا يوجد سجل صيانة لهذه التذكرة على الأصل ${device?.deviceCode}.` : `No maintenance record for this ticket on asset ${device?.deviceCode}.`}</p>}
      {records.map(r => {
        const st = MAINTENANCE_STATUS_INFO.find(s => s.value === r.status);
        return (
          <div key={r.id} data-record={r.id} className="border border-slate-200 rounded-lg p-3 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold text-slate-900">{r.assetCode}</span>
              <span className={`px-2 py-0.5 rounded border font-bold ${st?.cls || ''}`} data-role="maintenance-status">{ar ? st?.ar || r.status : r.status}</span>
              <span className="text-slate-600">{ar ? MAINTENANCE_TYPE_INFO.find(t => t.value === r.maintenanceType)?.ar || r.maintenanceType : r.maintenanceType} · {(r.maintenanceDate || '').slice(0, 10)}</span>
              {canManage && <button type="button" data-role="edit-maintenance" onClick={() => setOpen({ record: r })} className="ms-auto flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-white bg-amber-700 hover:bg-amber-600 cursor-pointer"><Edit3 className="w-3.5 h-3.5" />{ar ? 'تحديث' : 'Update'}</button>}
            </div>
            {r.diagnosis && <p className="text-slate-800"><strong>{ar ? 'التشخيص: ' : 'Diagnosis: '}</strong>{r.diagnosis}</p>}
            {r.actionTaken && <p className="text-slate-800"><strong>{ar ? 'الإجراء: ' : 'Action: '}</strong>{r.actionTaken}</p>}
            {r.performedBy && <p className="text-slate-600">{ar ? 'الفني: ' : 'Technician: '}{r.performedBy}</p>}
          </div>
        );
      })}
      {open && (
        <MaintenanceFormModal record={open.record}
          preset={{ assetId: device ? String(device.id) : '', ticketNo: ticket.ticketNo, maintenanceRequesterName: ticket.requesterName || '', maintenanceDescription: ticket.title }}
          lockAsset onClose={() => setOpen(null)} onSaved={() => { setOpen(null); setSaved(true); setTimeout(() => setSaved(false), 4000); }} />
      )}
    </div>
  );
}
