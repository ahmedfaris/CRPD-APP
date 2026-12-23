// Central maintenance records for registered devices: create, edit and follow up maintenance work
// (diagnosis, action taken, parts and costs, warranty, technician / service provider, next due date).
import React, { useMemo, useState } from 'react';
import {
  Wrench, FileText, Search, Plus, Download, Eye, Trash2, X, Edit3, AlertTriangle, CalendarClock,
  CheckCircle2, Clock, PackageSearch, Coins, ShieldCheck, RotateCcw,
} from 'lucide-react';
import { MaintenanceRecord } from '../types';
import { useDevices } from '../context/DeviceContext';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { DeviceTypeIcon, assetTypeLabel } from './assetTypeUi';
import { MAINTENANCE_STATUS_INFO, MAINTENANCE_TYPE_INFO, MaintenanceFormModal, MaintenanceFormState, useCanManageMaintenance } from './MaintenanceFormModal';

interface MaintenanceTableViewProps {
  onSelectTicket?: (ticketId: string) => void;
  onSelectAsset?: (assetId: number | string) => void;
}

const OPEN = ['In Progress', 'Pending Parts'];
const DUE_SOON_DAYS = 30;

const today = () => new Date().toISOString().slice(0, 10);
const daysUntil = (dateStr: string) => Math.round((new Date(dateStr + 'T00:00:00').getTime() - new Date(today() + 'T00:00:00').getTime()) / 86400000);

export const MaintenanceTableView: React.FC<MaintenanceTableViewProps> = ({ onSelectAsset }) => {
  const {
    maintenanceRecords, devices, assetTypes,
    deleteMaintenanceTableRecord,
  } = useDevices();
  const { language, dir } = useLanguage();
  const ar = language === 'ar';
  const { isAdmin, hasPermission } = useAuth();
  const canManage = useCanManageMaintenance();
  const canDelete = Boolean(isAdmin || hasPermission('Asset Management.Delete') || hasPermission('devices.manage') || hasPermission('assets.manage'));

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [deviceTypeFilter, setDeviceTypeFilter] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [detail, setDetail] = useState<MaintenanceRecord | null>(null);
  const [form, setForm] = useState<{ record?: MaintenanceRecord; preset?: Partial<MaintenanceFormState> } | null>(null);
  const [toDelete, setToDelete] = useState<MaintenanceRecord | null>(null);
  const [notice, setNotice] = useState('');

  const typeLabel = (v: string) => (ar ? MAINTENANCE_TYPE_INFO.find(t => t.value === v)?.ar || v : v);
  const statusInfo = (v?: string) => MAINTENANCE_STATUS_INFO.find(s => s.value === (v || 'Completed')) || MAINTENANCE_STATUS_INFO[3];
  const money = (val: number | string | undefined) => {
    const n = Number(val) || 0;
    const f = n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    return ar ? `${f} د.ع` : `${f} IQD`;
  };
  const deviceById = useMemo(() => new Map(devices.map(d => [String(d.id), d])), [devices]);

  // ---- Follow-up: the latest next-maintenance date per device that is overdue or due soon
  const followUps = useMemo(() => {
    const latestByDevice = new Map<string, MaintenanceRecord>();
    for (const r of maintenanceRecords) {
      if (r.status === 'Cancelled') continue;
      const key = String(r.assetId);
      const prev = latestByDevice.get(key);
      // Latest by day; records on the same day: the one entered last (higher id) wins.
      const day = (r.maintenanceDate || '').slice(0, 10);
      const prevDay = (prev?.maintenanceDate || '').slice(0, 10);
      if (!prev || day > prevDay || (day === prevDay && r.id > prev.id)) latestByDevice.set(key, r);
    }
    return [...latestByDevice.values()]
      .filter(r => r.nextMaintenanceDate && daysUntil(r.nextMaintenanceDate) <= DUE_SOON_DAYS)
      .map(r => ({ record: r, days: daysUntil(r.nextMaintenanceDate!) }))
      .sort((a, b) => a.days - b.days);
  }, [maintenanceRecords]);

  // ---- KPIs
  const kpis = useMemo(() => {
    const year = String(new Date().getFullYear());
    return {
      open: maintenanceRecords.filter(r => OPEN.includes(r.status || '')).length,
      scheduled: maintenanceRecords.filter(r => r.status === 'Scheduled').length,
      overdue: followUps.filter(f => f.days < 0).length,
      costYear: maintenanceRecords.filter(r => (r.maintenanceDate || '').startsWith(year) && r.status !== 'Cancelled')
        .reduce((s, r) => s + (Number(r.costOfMaintenance) || 0), 0),
      total: maintenanceRecords.length,
    };
  }, [maintenanceRecords, followUps]);

  // ---- Filtering
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return maintenanceRecords.filter(r => {
      if (typeFilter !== 'ALL' && r.maintenanceType !== typeFilter) return false;
      if (statusFilter !== 'ALL' && (r.status || 'Completed') !== statusFilter) return false;
      if (deviceTypeFilter !== 'ALL' && String(r.deviceType || '').toLowerCase() !== deviceTypeFilter.toLowerCase()) return false;
      const day = (r.maintenanceDate || '').slice(0, 10);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (!q) return true;
      return [String(r.id), r.assetCode, r.assetName, r.maintenanceType, r.maintenanceRequesterName, r.maintenanceDescription,
        r.diagnosis, r.actionTaken, r.vendor, r.performedBy, r.ticketNo, r.serialNumber, r.department]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }, [maintenanceRecords, search, typeFilter, statusFilter, deviceTypeFilter, fromDate, toDate]);
  const filtersActive = typeFilter !== 'ALL' || statusFilter !== 'ALL' || deviceTypeFilter !== 'ALL' || !!fromDate || !!toDate || !!search;
  const clearFilters = () => { setSearch(''); setTypeFilter('ALL'); setStatusFilter('ALL'); setDeviceTypeFilter('ALL'); setFromDate(''); setToDate(''); };
  const filteredCost = filtered.reduce((s, r) => s + (Number(r.costOfMaintenance) || 0), 0);

  const openCreate = (preset?: Partial<MaintenanceFormState>) => setForm({ preset });
  const openEdit = (r: MaintenanceRecord) => { setDetail(null); setForm({ record: r }); };

  const confirmDelete = async () => {
    if (!toDelete) return;
    const res = await deleteMaintenanceTableRecord(toDelete.id);
    setToDelete(null);
    setDetail(null);
    setNotice(res.success ? (ar ? 'تم حذف السجل' : 'Record deleted') : (res.error || ''));
    setTimeout(() => setNotice(''), 3000);
  };

  // Documents are served only to signed-in users, so fetch with the token and open a local copy.
  const openDocument = async (raw: any) => {
    let doc: any = raw;
    if (typeof raw === 'string') { try { doc = JSON.parse(raw); } catch { doc = { fileName: raw }; } }
    const url = doc?.fileUrl || (doc?.fileName ? `/api/ticket-requests/${encodeURIComponent(doc.fileName)}` : '');
    if (!url) return;
    if (url.startsWith('data:')) { window.open(url, '_blank'); return; }
    try {
      const token = localStorage.getItem('auth_token');
      const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!res.ok) throw new Error(String(res.status));
      const blobUrl = URL.createObjectURL(await res.blob());
      window.open(blobUrl, '_blank');
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch {
      setNotice(ar ? 'تعذر فتح الوثيقة' : 'Could not open the document');
      setTimeout(() => setNotice(''), 3000);
    }
  };

  const exportCsv = () => {
    const header = ['ID', 'Date', 'Asset code', 'Asset', 'Device type', 'Department', 'Type', 'Status', 'Problem', 'Diagnosis',
      'Action taken', 'Technician', 'Vendor', 'Under warranty', 'Parts', 'Parts cost', 'Labor cost', 'Total cost', 'Completed', 'Next due', 'Ticket'];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filtered.map(r => [
      r.id, (r.maintenanceDate || '').slice(0, 10), r.assetCode, r.assetName, r.deviceType, r.department, r.maintenanceType, r.status,
      r.maintenanceDescription, r.diagnosis, r.actionTaken, r.performedBy, r.vendor, r.underWarranty ? 'Yes' : 'No',
      (r.partsUsed || []).map(p => `${p.name} x${p.quantity}`).join('; '), r.partsCost, r.laborCost, r.costOfMaintenance,
      (r.completedAt || '').slice(0, 10), r.nextMaintenanceDate, r.ticketNo,
    ].map(esc).join(','));
    const blob = new Blob(['﻿' + [header.map(esc).join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `maintenance-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const field = 'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-hidden focus:border-amber-500 transition';
  const label = 'block text-[11px] font-semibold text-slate-700 mb-1';

  return (
    <div className="space-y-5" dir={dir} data-role="maintenance-view">
      {/* Header + KPIs */}
      <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-800 border border-amber-300 flex items-center justify-center"><Wrench className="w-5 h-5" /></div>
            <div>
              <h2 className="text-lg sm:text-xl font-black text-slate-900">{ar ? 'سجلات الصيانة' : 'Maintenance records'}</h2>
              <p className="text-xs text-slate-600">{ar ? 'متابعة أعمال الصيانة: التشخيص، الإجراء، قطع الغيار والتكاليف، والصيانة القادمة.' : 'Track maintenance work: diagnosis, action, parts and costs, and the next due date.'}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={exportCsv} className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-slate-800 bg-white hover:bg-slate-200 border border-slate-300">
              <Download className="w-4 h-4" />CSV
            </button>
            {canManage && (
              <button onClick={() => openCreate()} disabled={devices.length === 0} data-role="add-maintenance"
                title={devices.length === 0 ? (ar ? 'سجّل جهازاً أولاً' : 'Register a device first') : ''}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-40 shadow-lg shadow-amber-600/20">
                <Plus className="w-4 h-4" />{ar ? 'سجل صيانة جديد' : 'New maintenance record'}
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          {[
            { k: 'open', label: ar ? 'أعمال مفتوحة' : 'Open work', value: kpis.open, icon: Clock, cls: 'text-sky-700', onClick: () => setStatusFilter('In Progress') },
            { k: 'scheduled', label: ar ? 'مجدولة' : 'Scheduled', value: kpis.scheduled, icon: CalendarClock, cls: 'text-violet-700', onClick: () => setStatusFilter('Scheduled') },
            { k: 'overdue', label: ar ? 'صيانة دورية متأخرة' : 'Overdue preventive', value: kpis.overdue, icon: AlertTriangle, cls: kpis.overdue ? 'text-red-700' : 'text-slate-700' },
            { k: 'cost', label: ar ? `تكاليف ${new Date().getFullYear()}` : `${new Date().getFullYear()} cost`, value: money(kpis.costYear), icon: Coins, cls: 'text-emerald-700' },
            { k: 'total', label: ar ? 'إجمالي السجلات' : 'All records', value: kpis.total, icon: CheckCircle2, cls: 'text-slate-800', onClick: clearFilters },
          ].map(c => (
            <button key={c.k} type="button" onClick={c.onClick} disabled={!c.onClick} data-kpi={c.k}
              className="text-start bg-white border border-slate-200 rounded-xl p-3 hover:border-slate-400 disabled:hover:border-slate-400 transition">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-600"><c.icon className="w-3.5 h-3.5" />{c.label}</div>
              <div className={`text-lg font-black mt-1 ${c.cls}`}>{c.value}</div>
            </button>
          ))}
        </div>
      </div>

      {notice && <div className="px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 text-sm" role="status">{notice}</div>}

      {/* Follow-up: overdue / due soon */}
      {followUps.length > 0 && (
        <div className="bg-slate-50 border border-amber-300 rounded-2xl p-4" data-role="follow-ups">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-800 mb-3">
            <CalendarClock className="w-4 h-4" />
            {ar ? `صيانة قادمة أو متأخرة (خلال ${DUE_SOON_DAYS} يوماً)` : `Upcoming or overdue maintenance (next ${DUE_SOON_DAYS} days)`}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {followUps.map(({ record: r, days }) => (
              <div key={r.id} className="flex items-center justify-between gap-2 bg-white border border-slate-300 rounded-xl px-3 py-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 truncate"><span className="font-mono text-cyan-700">{r.assetCode}</span> {r.assetName}</div>
                  <div className={`text-[11px] ${days < 0 ? 'text-red-700' : days === 0 ? 'text-amber-800' : 'text-slate-600'}`}>
                    {r.nextMaintenanceDate} — {days < 0 ? (ar ? `متأخرة ${-days} يوم` : `${-days} days overdue`) : days === 0 ? (ar ? 'اليوم' : 'today') : (ar ? `بعد ${days} يوم` : `in ${days} days`)}
                  </div>
                </div>
                {canManage && (
                  <button onClick={() => openCreate({ assetId: String(r.assetId), maintenanceType: 'Routine Maintenance', status: 'Scheduled', maintenanceDate: days < 0 ? today() : r.nextMaintenanceDate!, maintenanceDescription: ar ? 'صيانة دورية وقائية' : 'Preventive maintenance' })}
                    className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 hover:bg-amber-100">
                    {ar ? 'جدولة' : 'Schedule'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="bg-white p-3 rounded-2xl border border-slate-200 space-y-2.5">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-600 absolute start-3 top-1/2 -translate-y-1/2" />
          <input value={search} onChange={e => setSearch(e.target.value)} data-role="maintenance-search"
            placeholder={ar ? 'بحث: رمز الأصل، الجهاز، الرقم التسلسلي، المشكلة، التشخيص، الفني، الجهة المنفذة، رقم التذكرة...' : 'Search: asset code, device, serial, problem, diagnosis, technician, vendor, ticket...'}
            className="w-full bg-slate-50 border border-slate-300 rounded-xl ps-9 pe-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-hidden focus:border-amber-500" />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 rounded-lg px-2.5 py-1.5" data-role="status-filter">
            <option value="ALL">{ar ? 'كل الحالات' : 'All statuses'}</option>
            {MAINTENANCE_STATUS_INFO.map(s => <option key={s.value} value={s.value}>{ar ? s.ar : s.value}</option>)}
          </select>
          <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 rounded-lg px-2.5 py-1.5">
            <option value="ALL">{ar ? 'كل أنواع الصيانة' : 'All maintenance types'}</option>
            {MAINTENANCE_TYPE_INFO.map(t => <option key={t.value} value={t.value}>{ar ? t.ar : t.value}</option>)}
          </select>
          <select value={deviceTypeFilter} onChange={e => setDeviceTypeFilter(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 rounded-lg px-2.5 py-1.5">
            <option value="ALL">{ar ? 'كل أنواع الأجهزة' : 'All device types'}</option>
            {assetTypes.map(t => <option key={t.key} value={t.key}>{ar ? t.nameAr : t.nameEn}</option>)}
          </select>
          <label className="flex items-center gap-1 text-slate-600">{ar ? 'من' : 'From'}
            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 rounded-lg px-2 py-1" />
          </label>
          <label className="flex items-center gap-1 text-slate-600">{ar ? 'إلى' : 'To'}
            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className="bg-slate-50 border border-slate-300 text-slate-900 rounded-lg px-2 py-1" />
          </label>
          {filtersActive && (
            <button onClick={clearFilters} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-slate-700 hover:text-slate-900 bg-slate-50 border border-slate-300">
              <RotateCcw className="w-3.5 h-3.5" />{ar ? 'مسح الفلاتر' : 'Clear filters'}
            </button>
          )}
          <span className="ms-auto text-slate-600">
            {ar ? `${filtered.length} سجل • ${money(filteredCost)}` : `${filtered.length} records • ${money(filteredCost)}`}
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-300 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start" data-role="maintenance-table">
            <thead>
              <tr className="bg-slate-50 text-slate-600 border-b border-slate-300 text-[11px]">
                <th className="py-3 px-3 text-start">{ar ? 'التاريخ' : 'Date'}</th>
                <th className="py-3 px-3 text-start">{ar ? 'الجهاز' : 'Device'}</th>
                <th className="py-3 px-3 text-start">{ar ? 'النوع والحالة' : 'Type & status'}</th>
                <th className="py-3 px-3 text-start">{ar ? 'المشكلة / الإجراء' : 'Problem / action'}</th>
                <th className="py-3 px-3 text-start">{ar ? 'المنفذ' : 'Done by'}</th>
                <th className="py-3 px-3 text-end">{ar ? 'الكلفة' : 'Cost'}</th>
                <th className="py-3 px-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="py-12 text-center text-slate-600">
                  <PackageSearch className="w-8 h-8 mx-auto mb-2 text-slate-400" />
                  {maintenanceRecords.length === 0 ? (ar ? 'لا توجد سجلات صيانة بعد.' : 'No maintenance records yet.') : (ar ? 'لا توجد سجلات مطابقة للفلاتر.' : 'No records match the filters.')}
                </td></tr>
              )}
              {filtered.map(r => {
                const st = statusInfo(r.status);
                return (
                  <tr key={r.id} className="hover:bg-slate-200 cursor-pointer" onClick={() => setDetail(r)} data-role="maintenance-row" data-id={r.id}>
                    <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">{(r.maintenanceDate || '').slice(0, 10)}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <DeviceTypeIcon types={assetTypes} deviceType={r.deviceType} className="w-4 h-4 shrink-0" />
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-cyan-700">{r.assetCode}</div>
                          <div className="text-slate-700 truncate max-w-[180px]">{r.assetName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="text-slate-800 font-semibold">{typeLabel(r.maintenanceType)}</div>
                      <span className={`inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-bold border ${st.cls}`}>{ar ? st.ar : st.value}</span>
                      {r.underWarranty && <span className="inline-flex items-center gap-0.5 ms-1 text-[10px] text-emerald-700"><ShieldCheck className="w-3 h-3" />{ar ? 'ضمان' : 'Warranty'}</span>}
                    </td>
                    <td className="py-2.5 px-3 max-w-xs">
                      <div className="text-slate-800 line-clamp-1">{r.maintenanceDescription}</div>
                      {(r.actionTaken || r.diagnosis) && <div className="text-slate-600 line-clamp-1 mt-0.5">{r.actionTaken || r.diagnosis}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">
                      <div>{r.performedBy}</div>
                      {r.vendor && <div className="text-[11px] text-slate-500">{r.vendor}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-end font-mono font-bold text-emerald-700 whitespace-nowrap">{money(r.costOfMaintenance)}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-end" onClick={e => e.stopPropagation()}>
                      <button onClick={() => setDetail(r)} title={ar ? 'عرض' : 'View'} className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200"><Eye className="w-3.5 h-3.5" /></button>
                      {canManage && <button onClick={() => openEdit(r)} title={ar ? 'تعديل' : 'Edit'} data-role="edit-maintenance" className="p-1.5 rounded-lg text-slate-600 hover:text-amber-800 hover:bg-slate-200"><Edit3 className="w-3.5 h-3.5" /></button>}
                      {canDelete && <button onClick={() => setToDelete(r)} title={ar ? 'حذف' : 'Delete'} className="p-1.5 rounded-lg text-slate-600 hover:text-red-700 hover:bg-slate-200"><Trash2 className="w-3.5 h-3.5" /></button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detail */}
      {detail && (() => {
        const st = statusInfo(detail.status);
        const parts = detail.partsUsed || [];
        return (
          <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setDetail(null)}>
            <div className="bg-white rounded-2xl border border-slate-300 shadow-2xl max-w-2xl w-full max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-role="maintenance-detail">
              <div className="flex items-start justify-between gap-3 p-5 border-b border-slate-200">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono text-slate-500">#{detail.id}</span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${st.cls}`}>{ar ? st.ar : st.value}</span>
                    {detail.underWarranty && <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-300">{ar ? 'ضمن الضمان' : 'Under warranty'}</span>}
                  </div>
                  <h3 className="font-bold text-slate-900 text-base mt-1">{typeLabel(detail.maintenanceType)}</h3>
                  <button className="text-xs text-cyan-700 hover:underline mt-0.5" onClick={() => onSelectAsset?.(detail.assetId)}>
                    <span className="font-mono">{detail.assetCode}</span> — {detail.assetName} ({assetTypeLabel(assetTypes, detail.deviceType, language)})
                  </button>
                </div>
                <button onClick={() => setDetail(null)} className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    [ar ? 'التاريخ' : 'Date', (detail.maintenanceDate || '').slice(0, 10)],
                    [ar ? 'تاريخ الإنجاز' : 'Completed', (detail.completedAt || '').slice(0, 10) || '—'],
                    [ar ? 'الصيانة القادمة' : 'Next due', detail.nextMaintenanceDate || '—'],
                    [ar ? 'مقدم الطلب' : 'Requested by', detail.maintenanceRequesterName || '—'],
                    [ar ? 'الفني' : 'Technician', detail.performedBy || '—'],
                    [ar ? 'الجهة المنفذة' : 'Service provider', detail.vendor || '—'],
                    [ar ? 'القسم' : 'Department', detail.department || '—'],
                    [ar ? 'الرقم التسلسلي' : 'Serial', detail.serialNumber || '—'],
                    [ar ? 'رقم التذكرة' : 'Ticket', detail.ticketNo || '—'],
                  ].map(([k, v]) => (
                    <div key={k} className="bg-white rounded-xl p-2.5">
                      <div className="text-slate-500 text-[10px]">{k}</div>
                      <div className="text-slate-900 font-semibold mt-0.5 break-words">{v}</div>
                    </div>
                  ))}
                </div>
                {[
                  [ar ? 'المشكلة / الطلب' : 'Problem / request', detail.maintenanceDescription],
                  [ar ? 'التشخيص' : 'Diagnosis', detail.diagnosis],
                  [ar ? 'الإجراء المتخذ' : 'Action taken', detail.actionTaken],
                  [ar ? 'ملاحظات' : 'Notes', detail.notes],
                ].filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="bg-white rounded-xl p-3">
                    <div className="text-slate-600 font-semibold mb-1">{k}</div>
                    <p className="text-slate-900 text-sm whitespace-pre-wrap leading-relaxed">{v}</p>
                  </div>
                ))}
                <div className="bg-white rounded-xl p-3">
                  <div className="text-slate-600 font-semibold mb-2">{ar ? 'قطع الغيار والتكاليف' : 'Parts and costs'}</div>
                  {parts.length > 0 && (
                    <table className="w-full mb-2">
                      <tbody className="divide-y divide-slate-200">
                        {parts.map((p, i) => (
                          <tr key={i}>
                            <td className="py-1 text-slate-800">{p.name}</td>
                            <td className="py-1 text-slate-600 font-mono">× {p.quantity}</td>
                            <td className="py-1 text-end font-mono text-slate-700">{money(p.quantity * p.unitCost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                  <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 font-mono">
                    {parts.length > 0 && <span className="text-slate-600">{ar ? 'القطع: ' : 'Parts: '}{money(detail.partsCost)}</span>}
                    {Number(detail.laborCost) > 0 && <span className="text-slate-600">{ar ? 'الأجور: ' : 'Labor: '}{money(detail.laborCost)}</span>}
                    <span className="text-emerald-700 font-bold">{ar ? 'الإجمالي: ' : 'Total: '}{money(detail.costOfMaintenance)}</span>
                  </div>
                </div>
                {detail.maintenanceRequestDocument && (
                  <button onClick={() => openDocument(detail.maintenanceRequestDocument)} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-800 hover:border-slate-400">
                    <FileText className="w-4 h-4 text-rose-700" />{ar ? 'فتح وثيقة الطلب' : 'Open request document'}
                  </button>
                )}
              </div>
              {(canManage || canDelete) && (
                <div className="flex justify-end gap-2 p-4 border-t border-slate-200">
                  {canDelete && <button onClick={() => setToDelete(detail)} className="px-4 py-2 rounded-xl text-sm text-red-700 bg-red-50 hover:bg-red-100 border border-red-300">{ar ? 'حذف' : 'Delete'}</button>}
                  {canManage && <button onClick={() => openEdit(detail)} className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-amber-600 hover:bg-amber-500 flex items-center gap-1.5"><Edit3 className="w-4 h-4" />{ar ? 'تعديل' : 'Edit'}</button>}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {form && (
        <MaintenanceFormModal record={form.record} preset={form.preset} onClose={() => setForm(null)} onSaved={(created) => {
          setForm(null);
          setNotice(created ? (ar ? 'تمت إضافة سجل الصيانة' : 'Maintenance record added') : (ar ? 'تم حفظ التعديلات' : 'Changes saved'));
          setTimeout(() => setNotice(''), 3000);
        }} />
      )}

      {/* Delete confirmation */}
      {toDelete && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70">
          <div className="bg-slate-50 border border-slate-300 rounded-2xl w-full max-w-sm p-6">
            <h3 className="text-base font-bold text-slate-900 mb-2">{ar ? 'حذف سجل الصيانة' : 'Delete maintenance record'}</h3>
            <p className="text-sm text-slate-700 mb-5">{ar ? `حذف السجل #${toDelete.id} للجهاز ${toDelete.assetCode}؟ لا يمكن التراجع.` : `Delete record #${toDelete.id} for ${toDelete.assetCode}? This cannot be undone.`}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setToDelete(null)} className="px-4 py-2 rounded-xl text-sm text-slate-700 bg-white hover:bg-slate-200">{ar ? 'إلغاء' : 'Cancel'}</button>
              <button onClick={confirmDelete} className="px-4 py-2 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-500">{ar ? 'حذف' : 'Delete'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
