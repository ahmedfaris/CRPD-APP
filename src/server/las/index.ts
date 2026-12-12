// Letters Archive System — router and startup.
import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.ts';
import { logger } from '../utils/logger.ts';
import { initLasTables } from './db.ts';
import { flushAuditBuffer, verifyAuditChain } from './core.ts';
import adminRoutes from './adminRoutes.ts';
import letterRoutes from './letterRoutes.ts';
import { captureRouter, agentRouter } from './capture/routes.ts';
import { initCapture } from './capture/service.ts';
import { migrateStorage, verifyStorage } from './storage.ts';

const router = Router();
router.use(requireAuth); // every archive request needs a signed-in user; roles are checked per request
router.use(adminRoutes);
router.use(captureRouter);
router.use(letterRoutes);
export default router;

/** Scanning agent endpoints: authenticated by a one-time scan ticket instead of a session. */
export const lasAgentRouter = agentRouter;

/** Create the tables, store audit events buffered during an outage, check the audit chain daily (SL-6, SL-8),
 *  move old folders to cabinets, check stored files weekly (FN-4), start capture. */
export async function initLas(): Promise<void> {
  await initLasTables();
  try {
    const replayed = await flushAuditBuffer();
    if (replayed) logger.warning('Stored {Count} buffered audit events', { LogType: 'Technical', Count: replayed });
  } catch (e: any) {
    logger.error('Buffered audit events could not be stored: {Error}', { LogType: 'Technical', Error: e?.message });
  }
  const check = () => verifyAuditChain().catch((e: any) => logger.error('Audit chain check failed: {Error}', { LogType: 'Technical', Error: e?.message }));
  setTimeout(check, 15_000).unref?.();
  setInterval(check, 24 * 60 * 60 * 1000).unref?.();
  // Section 2.4: records are stored in cabinets. Move records kept in the old unit/year/type folders once.
  try {
    await migrateStorage();
  } catch (e: any) {
    logger.error('Moving the archive to cabinets did not finish; it continues at the next start: {Error}', { LogType: 'Technical', Error: e?.message });
  }
  // FN-4: every stored file is checked against its SHA-256 checksum every week.
  const storageCheck = () => verifyStorage().catch((e: any) => logger.error('Archive storage check failed: {Error}', { LogType: 'Technical', Error: e?.message }));
  setTimeout(storageCheck, 60 * 60 * 1000).unref?.();
  setInterval(storageCheck, 7 * 24 * 60 * 60 * 1000).unref?.();
  try {
    await initCapture();
  } catch (e: any) {
    logger.error('Capture could not start: {Error}', { LogType: 'Technical', Error: e?.message });
  }
}
