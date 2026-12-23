// The saved Serilog (Seq) connection. The API key is write-only: it is never returned to a browser.
import { eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { systemSettings } from '../../db/schema.ts';
import { configureSeq, envConfig, isLogLevel, SeqConfig } from '../utils/seqSink.ts';

export async function readSerilogSettings(): Promise<{ config: SeqConfig; source: 'settings' | 'environment' | 'none' }> {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.settingKey, 'default')).limit(1);
  if (row?.serilogApiUrl) {
    return {
      source: 'settings',
      config: {
        enabled: row.serilogEnabled ?? true,
        url: row.serilogApiUrl.trim().replace(/\/+$/, ''),
        apiKey: row.serilogApiKey || '',
        minLevel: isLogLevel(row.serilogMinLevel) ? row.serilogMinLevel : 'Information',
      },
    };
  }
  const env = envConfig();
  return { source: env.url ? 'environment' : 'none', config: { ...env, url: env.url.replace(/\/+$/, '') } };
}

/** Apply the saved connection to the running logger (at startup and after each change). */
export async function applySerilogSettings() {
  const current = await readSerilogSettings();
  configureSeq(current.config);
  return current;
}

export async function saveSerilogSettings(config: SeqConfig) {
  const values = {
    serilogApiUrl: config.url || null, serilogApiKey: config.apiKey || null,
    serilogEnabled: config.enabled, serilogMinLevel: config.minLevel, updatedAt: new Date(),
  };
  await db.insert(systemSettings).values({ settingKey: 'default', ...values })
    .onConflictDoUpdate({ target: systemSettings.settingKey, set: values });
  return applySerilogSettings();
}
