// Ticket progress stages (the Kanban columns). Everyone signed in reads them; only system
// administrators add, rename, reorder or delete them.
import { Router, Response } from 'express';
import { asc, eq, sql } from 'drizzle-orm';
import { requireAuth, AuthRequest } from '../../middleware/auth.ts';
import { getTicketAccess, forbidTicket } from '../utils/ticketAccess.ts';
import { db } from '../../db/index.ts';
import { ticketStages, tickets } from '../../db/schema.ts';
import { logger } from '../utils/logger.ts';

const router = Router();
router.use(requireAuth);

export const STAGE_COLORS = ['slate', 'purple', 'blue', 'indigo', 'cyan', 'emerald', 'amber', 'orange', 'rose'];
const STATUSES = ['New', 'Open', 'In Progress', 'Pending Customer', 'Resolved', 'Closed'];
const MAX_STAGES = 30;

const requireAdmin = async (req: AuthRequest, res: Response, next: () => void) => {
  try {
    if ((await getTicketAccess(req)).isAdmin) return next();
    return forbidTicket(res, 'manage ticket stages');
  } catch {
    return res.status(500).json({ success: false, error: 'Permission check failed' });
  }
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function readFields(body: any, partial: boolean): { values: Record<string, any> } | { error: string } {
  const values: Record<string, any> = {};
  for (const [key, label] of [['nameAr', 'الاسم بالعربية / Arabic name'], ['nameEn', 'الاسم بالإنجليزية / English name']] as const) {
    if (body?.[key] === undefined && partial) continue;
    const v = typeof body?.[key] === 'string' ? body[key].trim() : '';
    if (!v) return { error: `${label}: مطلوب / required` };
    if (v.length > 40) return { error: `${label}: 40 حرفاً كحد أقصى / at most 40 characters` };
    values[key] = v;
  }
  if (body?.color !== undefined || !partial) {
    const color = body?.color ?? 'slate';
    if (!STAGE_COLORS.includes(color)) return { error: 'Unknown colour' };
    values.color = color;
  }
  if (body?.status !== undefined || !partial) {
    const status = body?.status ?? 'In Progress';
    if (!STATUSES.includes(status)) return { error: 'Unknown ticket status' };
    values.status = status;
  }
  return { values };
}

const listStages = () => db.select().from(ticketStages).orderBy(asc(ticketStages.sortOrder), asc(ticketStages.id));

async function nameClash(values: Record<string, any>, exceptId?: number) {
  const others = (await listStages()).filter(s => s.id !== exceptId);
  const clash = others.some(s => (values.nameAr && same(s.nameAr, values.nameAr))
    || (values.nameEn && (same(s.nameEn, values.nameEn) || same(s.key, values.nameEn))));
  return clash ? 'توجد مرحلة بهذا الاسم / A stage with this name already exists' : null;
}

const fail = (res: Response, what: string, e: any) => {
  logger.error('Ticket stages: could not {What}: {Error}', { What: what, Error: e?.message });
  res.status(500).json({ success: false, error: `Could not ${what}` });
};

router.get('/', async (_req: AuthRequest, res) => {
  try {
    res.json({ success: true, data: await listStages() });
  } catch (e) { fail(res, 'load the stages', e); }
});

router.post('/', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const read = readFields(req.body, false);
    if ('error' in read) return res.status(400).json({ success: false, error: read.error });
    const clash = await nameClash(read.values);
    if (clash) return res.status(409).json({ success: false, error: clash });
    const all = await listStages();
    if (all.length >= MAX_STAGES) return res.status(400).json({ success: false, error: `At most ${MAX_STAGES} stages` });
    // A new stage goes before the first finishing stage (Resolved / Closed); it can be moved later.
    const firstFinal = all.findIndex(s => s.status === 'Resolved' || s.status === 'Closed');
    const at = firstFinal < 0 ? all.length : firstFinal;
    const created = await db.transaction(async (tx) => {
      const [row] = await tx.insert(ticketStages).values({ key: read.values.nameEn, ...read.values, isSystem: false } as any).returning();
      const order = [...all.slice(0, at), row, ...all.slice(at)];
      for (const [i, s] of order.entries()) await tx.update(ticketStages).set({ sortOrder: (i + 1) * 10 }).where(eq(ticketStages.id, s.id));
      return row;
    });
    logger.information('Ticket stage {Stage} added by {User}', { Stage: created.nameEn, User: req.user?.email, Action: 'TicketStageCreated' });
    res.status(201).json({ success: true, data: await listStages() });
  } catch (e) { fail(res, 'add the stage', e); }
});

// Body: { ids: number[] } with every stage in its new order.
router.put('/order', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const ids = req.body?.ids;
    const all = await listStages();
    if (!Array.isArray(ids) || ids.length !== all.length || new Set(ids).size !== all.length || !all.every(s => ids.includes(s.id))) {
      return res.status(400).json({ success: false, error: 'The order must list every stage once' });
    }
    await db.transaction(async (tx) => {
      for (const [i, id] of ids.entries()) await tx.update(ticketStages).set({ sortOrder: (i + 1) * 10 }).where(eq(ticketStages.id, id));
    });
    logger.information('Ticket stages reordered by {User}', { User: req.user?.email, Action: 'TicketStagesReordered' });
    res.json({ success: true, data: await listStages() });
  } catch (e) { fail(res, 'reorder the stages', e); }
});

const findStage = async (raw: unknown) => {
  if (!/^\d+$/.test(String(raw ?? ''))) return undefined;
  const [row] = await db.select().from(ticketStages).where(eq(ticketStages.id, Number(raw)));
  return row;
};

router.put('/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const current = await findStage(req.params.id);
    if (!current) return res.status(404).json({ success: false, error: 'Stage not found' });
    const read = readFields(req.body, true);
    if ('error' in read) return res.status(400).json({ success: false, error: read.error });
    // The built-in stages are used by the workflow (new, resolved, closed...): their meaning is fixed.
    if (current.isSystem && read.values.status && read.values.status !== current.status) {
      return res.status(400).json({ success: false, error: 'حالة المراحل الأساسية ثابتة / The status of a built-in stage cannot change' });
    }
    const clash = await nameClash(read.values, current.id);
    if (clash) return res.status(409).json({ success: false, error: clash });
    await db.update(ticketStages).set({ ...read.values, updatedAt: new Date() }).where(eq(ticketStages.id, current.id));
    logger.information('Ticket stage {Stage} updated by {User}', { Stage: current.key, User: req.user?.email, Action: 'TicketStageUpdated' });
    res.json({ success: true, data: await listStages() });
  } catch (e) { fail(res, 'update the stage', e); }
});

router.delete('/:id', requireAdmin, async (req: AuthRequest, res) => {
  try {
    const current = await findStage(req.params.id);
    if (!current) return res.status(404).json({ success: false, error: 'Stage not found' });
    if (current.isSystem) return res.status(400).json({ success: false, error: 'المراحل الأساسية لا تُحذف / Built-in stages cannot be deleted' });
    const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(tickets).where(eq(tickets.stage, current.key));
    if (Number(used?.n) > 0) {
      return res.status(409).json({ success: false, error: `في هذه المرحلة ${used.n} تذكرة؛ انقلها أولاً / ${used.n} ticket(s) are in this stage; move them first` });
    }
    await db.delete(ticketStages).where(eq(ticketStages.id, current.id));
    logger.warning('Ticket stage {Stage} deleted by {User}', { Stage: current.key, User: req.user?.email, Action: 'TicketStageDeleted' });
    res.json({ success: true, data: await listStages() });
  } catch (e) { fail(res, 'delete the stage', e); }
});

export default router;
