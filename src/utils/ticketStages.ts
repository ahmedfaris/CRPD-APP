// Ticket progress stages in the UI. The list comes from the server (ticket_stages); these six
// built-in stages are used until it is loaded.
import { TicketStageDef, TicketStatus } from '../types';

const builtIn = (id: number, key: string, nameAr: string, color: string, status: TicketStatus): TicketStageDef =>
  ({ id, key, nameEn: key, nameAr, color, status, sortOrder: id * 10, isSystem: true });

export const DEFAULT_STAGES: TicketStageDef[] = [
  builtIn(1, 'New', 'جديد', 'purple', 'New'),
  builtIn(2, 'Triaged', 'تم الفرز', 'blue', 'Open'),
  builtIn(3, 'In Progress', 'قيد المعالجة', 'indigo', 'In Progress'),
  builtIn(4, 'Pending Review', 'بانتظار المراجعة', 'amber', 'Pending Customer'),
  builtIn(5, 'Resolved', 'تم الحل', 'emerald', 'Resolved'),
  builtIn(6, 'Closed', 'مغلق', 'slate', 'Closed'),
];

/** Colours an administrator can choose (same list as STAGE_COLORS on the server). */
export const STAGE_COLOR_CLASSES: Record<string, { dot: string; badge: string }> = {
  slate: { dot: 'bg-slate-500', badge: 'bg-slate-100 text-slate-800 border-slate-300' },
  purple: { dot: 'bg-purple-500', badge: 'bg-purple-100 text-purple-800 border-purple-200' },
  blue: { dot: 'bg-blue-500', badge: 'bg-blue-100 text-blue-800 border-blue-200' },
  indigo: { dot: 'bg-indigo-500', badge: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  cyan: { dot: 'bg-cyan-500', badge: 'bg-cyan-100 text-cyan-800 border-cyan-200' },
  emerald: { dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  amber: { dot: 'bg-amber-500', badge: 'bg-amber-100 text-amber-900 border-amber-200' },
  orange: { dot: 'bg-orange-500', badge: 'bg-orange-100 text-orange-800 border-orange-200' },
  rose: { dot: 'bg-rose-500', badge: 'bg-rose-100 text-rose-800 border-rose-200' },
};

export const STATUS_LABELS: Array<{ value: TicketStatus; ar: string; en: string }> = [
  { value: 'New', ar: 'جديدة', en: 'New' },
  { value: 'Open', ar: 'مفتوحة', en: 'Open' },
  { value: 'In Progress', ar: 'قيد المعالجة', en: 'In progress' },
  { value: 'Pending Customer', ar: 'بانتظار المستخدم', en: 'Pending user' },
  { value: 'Resolved', ar: 'محلولة', en: 'Resolved' },
  { value: 'Closed', ar: 'مغلقة', en: 'Closed' },
];

export const stageColor = (color?: string) => STAGE_COLOR_CLASSES[color || 'slate'] || STAGE_COLOR_CLASSES.slate;

export function stageLabel(stages: TicketStageDef[], key: string | undefined, language: string): string {
  const s = stages.find(x => x.key === (key || 'New'));
  return s ? (language === 'ar' ? s.nameAr : s.nameEn) : key || '';
}

/** Server messages are written "Arabic / English": keep the reader's language. */
export function pickLanguage(message: string | undefined, language: string): string {
  const parts = String(message || '').split(' / ');
  return parts.length === 2 ? parts[language === 'ar' ? 0 : 1] : String(message || '');
}
