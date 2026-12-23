// Tickets as a board: one column per progress stage. Technical users drag a card to another
// column, or pick the stage on the card (touch and keyboard). Others see the board only.
import React, { useMemo, useState } from 'react';
import { HardDrive, Star, User } from 'lucide-react';
import { Ticket, TicketStageDef } from '../types';
import { stageColor } from '../utils/ticketStages';

const PAGE = 30;

export function TicketKanban({ tickets, stages, canMove, language, onSelect, onMove, slaIndicator }: {
  tickets: Ticket[]; stages: TicketStageDef[]; canMove: boolean; language: string;
  onSelect: (t: Ticket) => void; onMove: (t: Ticket, stage: string) => void; slaIndicator: (t: Ticket) => React.ReactNode;
}) {
  const ar = language === 'ar';
  const [dragId, setDragId] = useState<string | null>(null);
  const [overKey, setOverKey] = useState<string | null>(null);
  const [limits, setLimits] = useState<Record<string, number>>({});

  const columns = useMemo(() => {
    const byStage = new Map<string, Ticket[]>(stages.map(s => [s.key, []]));
    for (const t of tickets) (byStage.get(t.stage || 'New') || byStage.get(stages[0]?.key))?.push(t);
    return stages.map(stage => ({ stage, items: byStage.get(stage.key) || [] }));
  }, [tickets, stages]);

  const drop = (key: string) => {
    const t = tickets.find(x => String(x.id) === dragId);
    setDragId(null);
    setOverKey(null);
    if (t && (t.stage || 'New') !== key) onMove(t, key);
  };

  return (
    <div className="flex gap-3 overflow-x-auto p-4 bg-slate-50" data-role="kanban">
      {columns.map(({ stage, items }) => {
        const limit = limits[stage.key] || PAGE;
        return (
          <section key={stage.key} data-stage={stage.key} aria-label={ar ? stage.nameAr : stage.nameEn}
            onDragOver={canMove && dragId ? e => { e.preventDefault(); if (overKey !== stage.key) setOverKey(stage.key); } : undefined}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverKey(null); }}
            onDrop={canMove ? e => { e.preventDefault(); drop(stage.key); } : undefined}
            className={`w-72 shrink-0 rounded-xl border flex flex-col max-h-[70vh] ${overKey === stage.key ? 'bg-blue-50 border-blue-400' : 'bg-slate-100 border-slate-200'}`}>
            <h3 className="flex items-center gap-2 px-3 py-2.5 text-sm font-bold text-slate-900">
              <span className={`w-2.5 h-2.5 rounded-full ${stageColor(stage.color).dot}`} />
              <span className="flex-1 truncate">{ar ? stage.nameAr : stage.nameEn}</span>
              <span className="px-2 rounded-full bg-white border border-slate-200 text-xs" data-role="count">{items.length}</span>
            </h3>
            <div className="px-2 pb-2 space-y-2 overflow-y-auto min-h-24 flex-1">
              {items.slice(0, limit).map(t => {
                const stars = t.priorityStars || (t.priority === 'Critical' || t.priority === 'High' ? 3 : t.priority === 'Medium' ? 2 : 1);
                return (
                  <article key={t.id} data-ticket={t.ticketNo || t.id} draggable={canMove}
                    onDragStart={e => { e.dataTransfer.setData('text/plain', String(t.id)); e.dataTransfer.effectAllowed = 'move'; setDragId(String(t.id)); }}
                    onDragEnd={() => { setDragId(null); setOverKey(null); }}
                    className={`bg-white border border-slate-200 rounded-lg p-3 space-y-2 shadow-xs hover:border-blue-400 ${canMove ? 'cursor-grab' : ''} ${dragId === String(t.id) ? 'opacity-40' : ''}`}>
                    <button type="button" onClick={() => onSelect(t)} className="block w-full text-start space-y-1.5 cursor-pointer">
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-blue-700">#{t.ticketNo || t.id}</span>
                        <span className="flex" title={t.priority} aria-label={t.priority}>
                          {[1, 2, 3].map(n => <Star key={n} className={`w-3.5 h-3.5 ${n <= stars ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}`} />)}
                        </span>
                      </span>
                      <span className="block text-sm font-bold text-slate-900 line-clamp-2">{t.title}</span>
                      <span className="flex items-center gap-1 text-xs text-slate-600"><User className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{t.requesterName}</span></span>
                      {t.hardwareDetails?.deviceCode && <span className="flex items-center gap-1 text-xs text-slate-600"><HardDrive className="w-3.5 h-3.5 shrink-0" /><span className="font-mono">{t.hardwareDetails.deviceCode}</span></span>}
                      <span className="flex items-center justify-between gap-2 text-xs">
                        <span className={t.assigneeName ? 'text-slate-800 font-semibold truncate' : 'text-amber-800 font-semibold'}>{t.assigneeName || (ar ? 'غير مسند' : 'Unassigned')}</span>
                        {slaIndicator(t)}
                      </span>
                    </button>
                    {canMove && (
                      <select value={t.stage || 'New'} aria-label={ar ? 'نقل إلى مرحلة' : 'Move to stage'} data-role="move-stage"
                        onChange={e => onMove(t, e.target.value)} className="w-full px-2 py-1 text-xs border border-slate-200 rounded-md bg-slate-50 text-slate-800 cursor-pointer">
                        {stages.map(s => <option key={s.key} value={s.key}>{ar ? s.nameAr : s.nameEn}</option>)}
                      </select>
                    )}
                  </article>
                );
              })}
              {items.length > limit && (
                <button type="button" onClick={() => setLimits({ ...limits, [stage.key]: limit + PAGE })} className="w-full py-1.5 text-xs font-bold text-blue-700 hover:bg-white rounded-lg cursor-pointer">
                  {ar ? `عرض المزيد (${items.length - limit})` : `Show more (${items.length - limit})`}
                </button>
              )}
              {items.length === 0 && <p className="text-xs text-slate-500 text-center py-6">{ar ? 'لا توجد تذاكر' : 'No tickets'}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}
