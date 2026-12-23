import { Router } from 'express';
import { requireAuth, AuthRequest } from '../../middleware/auth.ts';
import { logger } from '../utils/logger.ts';
import { SessionManager } from '../services/sessionManager.ts';
import { db } from '../../db/index.ts';
import { userSessions } from '../../db/schema.ts';
import { desc, eq } from 'drizzle-orm';

import { isLogLevel, normalizeSeqUrl, seqStatus, testSeq } from '../utils/seqSink.ts';
import { readSerilogSettings, saveSerilogSettings } from '../services/serilogSettings.ts';
import { getEffectivePermissions } from '../../middleware/auth.ts';

const router = Router();

// Middleware: Require Admin (the current role in the database, not the one in the token)
const requireAdmin = async (req: AuthRequest, res: any, next: any) => {
  try {
    const eff = await getEffectivePermissions(req.user?.uid);
    if (eff && eff.permissions.includes('*')) return next();
    return res.status(403).json({ error: 'Requires Administrator privileges' });
  } catch {
    return res.status(500).json({ error: 'Permission check failed' });
  }
};

// ---- Serilog server (Seq) connection. The API key is accepted but never sent back.
const publicSerilog = async () => {
  const { config, source } = await readSerilogSettings();
  return { enabled: config.enabled, url: config.url, minLevel: config.minLevel, hasApiKey: Boolean(config.apiKey), source, status: seqStatus() };
};

router.get('/serilog', requireAuth, requireAdmin, async (_req: AuthRequest, res) => {
  try {
    res.json({ success: true, data: await publicSerilog() });
  } catch (error: any) {
    logger.error('Failed to read the Serilog connection: {Error}', { Error: error.message });
    res.status(500).json({ success: false, error: 'Failed to load the Serilog connection' });
  }
});

/**
 * The key to use: a typed key, no key (clearApiKey), or the saved one. The saved key is only used
 * with the address it was saved for, so it cannot be sent to another server.
 */
async function resolveApiKey(body: any, url: string): Promise<string> {
  const typed = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  if (/[^\x21-\x7e]/.test(typed) || typed.length > 200) throw new Error('مفتاح API غير صالح / The API key is not valid');
  if (typed) return typed;
  if (body?.clearApiKey === true) return '';
  const { config } = await readSerilogSettings();
  return config.url === url ? config.apiKey : '';
}

router.put('/serilog', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  let next;
  try {
    const enabled = req.body?.enabled !== false;
    const hasUrl = String(req.body?.url ?? '').trim() !== '';
    const url = hasUrl || enabled ? normalizeSeqUrl(req.body?.url) : '';
    const minLevel = req.body?.minLevel ?? 'Information';
    if (!isLogLevel(minLevel)) throw new Error('Unknown log level');
    next = { enabled, url, minLevel, apiKey: await resolveApiKey(req.body, url) };
  } catch (error: any) {
    return res.status(400).json({ success: false, error: error.message });
  }
  try {
    await saveSerilogSettings(next);
    logger.information('Serilog connection updated by {User}: {Url}', { User: req.user?.email, Url: next.url, Enabled: next.enabled, MinLevel: next.minLevel, Action: 'SerilogSettingsUpdated', Subsystem: 'LoggingService' });
    res.json({ success: true, data: await publicSerilog() });
  } catch (error: any) {
    logger.error('Failed to save the Serilog connection: {Error}', { Error: error.message });
    res.status(500).json({ success: false, error: 'Failed to save the Serilog connection' });
  }
});

// Tests the typed values without saving them.
router.post('/serilog/test', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const url = normalizeSeqUrl(req.body?.url);
    const apiKey = await resolveApiKey(req.body, url);
    const result = await testSeq({ url, apiKey }, req.user?.email || 'Admin');
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, error: error.message });
  }
});

/**
 * GET /api/system/serilog-logs
 * Retrieves real structured Serilog events recorded by the backend
 */
router.get('/serilog-logs', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const filterSubsystem = req.query.subsystem as string;
    const filterAction = req.query.action as string;
    const filterLevel = req.query.level as string;
    const search = (req.query.search as string)?.toLowerCase();

    let logs = logger.getRecentLogs(limit * 2);

    if (filterSubsystem) {
      logs = logs.filter(l => l.Properties?.Subsystem === filterSubsystem);
    }
    if (filterAction) {
      logs = logs.filter(l => l.Properties?.Action === filterAction);
    }
    if (filterLevel) {
      logs = logs.filter(l => l.Level.toLowerCase() === filterLevel.toLowerCase());
    }
    if (search) {
      logs = logs.filter(l => 
        l.RenderedMessage.toLowerCase().includes(search) ||
        l.MessageTemplate.toLowerCase().includes(search) ||
        JSON.stringify(l.Properties).toLowerCase().includes(search)
      );
    }

    res.json({
      success: true,
      data: logs.slice(0, limit),
      totalRetrieved: logs.length
    });
  } catch (error: any) {
    logger.error('Failed to retrieve Serilog logs: {ErrorMessage}', {
      ErrorMessage: error.message,
      Action: 'RetrieveLogsFailed'
    });
    res.status(500).json({ success: false, error: 'Failed to retrieve logs' });
  }
});

/**
 * POST /api/system/serilog-logs/clear
 * Clears the server-side log file
 */
router.post('/serilog-logs/clear', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    logger.clearLogs();
    logger.information('Serilog logs cleared by administrator {AdminUser}', {
      AdminUser: req.user?.email || 'Admin',
      Action: 'LogsCleared',
      Subsystem: 'LoggingService'
    });
    res.json({ success: true, message: 'Logs cleared successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, error: 'Failed to clear logs' });
  }
});

/**
 * GET /api/system/sessions
 * Retrieves all user sessions with status and metadata
 */
router.get('/sessions', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const sessions = await db
      .select()
      .from(userSessions)
      .orderBy(desc(userSessions.createdAt))
      .limit(100);

    res.json({
      success: true,
      data: sessions
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: 'Failed to retrieve sessions' });
  }
});

/**
 * POST /api/system/sessions/terminate
 * Admin explicitly terminates an active user session
 */
router.post('/sessions/terminate', requireAuth, requireAdmin, async (req: AuthRequest, res) => {
  try {
    const { sessionId, userUid } = req.body;
    if (!sessionId && !userUid) {
      return res.status(400).json({ success: false, error: 'Session ID or User UID is required' });
    }

    if (sessionId) {
      await SessionManager.destroySession(sessionId, 'ADMIN_REVOKED');
      logger.warning('Session {SessionId} revoked by administrator {AdminUser}', {
        SessionId: sessionId,
        AdminUser: req.user?.email || 'Admin',
        Action: 'AdminRevokedSession',
        Subsystem: 'SessionManagement'
      });
    } else if (userUid) {
      const count = await SessionManager.invalidateAllUserSessions(userUid, 'ADMIN_REVOKED');
      logger.warning('All sessions ({Count}) for user {UserUid} revoked by administrator {AdminUser}', {
        UserUid: userUid,
        Count: count,
        AdminUser: req.user?.email || 'Admin',
        Action: 'AdminRevokedAllUserSessions',
        Subsystem: 'SessionManagement'
      });
    }

    res.json({ success: true, message: 'Session(s) terminated successfully' });
  } catch (error: any) {
    res.status(500).json({ success: false, error: 'Failed to terminate session' });
  }
});

export default router;
