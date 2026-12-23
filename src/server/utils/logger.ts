import fs from 'fs';
import path from 'path';
import { enqueue } from './seqSink.ts';

// Ensure logs directory exists
const logDir = path.join(process.cwd(), 'logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
const logFilePath = path.join(logDir, 'system-events.log');

// Keep the current log file and one older file, so the log cannot fill the disk.
const MAX_LOG_BYTES = 20 * 1024 * 1024;
let writes = 0;
function rotateIfLarge() {
  if (writes++ % 200 !== 0) return;
  try {
    if (fs.existsSync(logFilePath) && fs.statSync(logFilePath).size > MAX_LOG_BYTES) fs.renameSync(logFilePath, `${logFilePath}.1`);
  } catch { /* another program holds the file: try again later */ }
}

export interface SerilogLogEntry {
  Timestamp: string;
  Level: 'Information' | 'Warning' | 'Error';
  MessageTemplate: string;
  RenderedMessage: string;
  Properties: Record<string, unknown>;
}

class BackendLogger {
  public log(
    level: 'Information' | 'Warning' | 'Error',
    messageTemplate: string,
    properties: Record<string, unknown> = {}
  ) {
    let renderedMessage = messageTemplate;
    for (const [key, val] of Object.entries(properties)) {
      renderedMessage = renderedMessage.replace(new RegExp('\\{' + key + '\\}', 'g'), String(val));
    }

    const entry: SerilogLogEntry = {
      Timestamp: new Date().toISOString(),
      Level: level,
      MessageTemplate: messageTemplate,
      RenderedMessage: renderedMessage,
      Properties: {
        Application: 'CRPD APP Backend',
        Environment: process.env.NODE_ENV || 'development',
        ...properties,
      },
    };

    const logLine = JSON.stringify(entry);
    
    // 1. Console Output (formatted as clean text so audit warnings are not misinterpreted by runtime monitors as fatal crashes)
    if (level === 'Error') {
      console.error(`[CRPD-ERROR] ${renderedMessage}`);
    } else if (level === 'Warning') {
      console.log(`[CRPD-WARN] ${renderedMessage}`);
    } else {
      console.log(`[CRPD-INFO] ${renderedMessage}`);
    }
    
    // 2. Local File Record
    try {
      rotateIfLarge();
      fs.appendFileSync(logFilePath, logLine + '\n', 'utf8');
    } catch (err) {
      console.error('Failed to write to local log file:', err);
    }

    // 3. Serilog server (Seq), when a connection is configured
    enqueue(entry);

    return entry;
  }

  public information(messageTemplate: string, properties: Record<string, unknown> = {}) {
    return this.log('Information', messageTemplate, properties);
  }

  public info(messageTemplate: string, properties: Record<string, unknown> = {}) {
    return this.log('Information', messageTemplate, properties);
  }

  public warning(messageTemplate: string, properties: Record<string, unknown> = {}) {
    return this.log('Warning', messageTemplate, properties);
  }

  public error(messageTemplate: string, properties: Record<string, unknown> = {}) {
    return this.log('Error', messageTemplate, properties);
  }

  public getRecentLogs(limit = 100): SerilogLogEntry[] {
    try {
      if (!fs.existsSync(logFilePath)) return [];
      const content = fs.readFileSync(logFilePath, 'utf8');
      const lines = content.trim().split('\n').filter(Boolean);
      const entries: SerilogLogEntry[] = [];
      for (let i = lines.length - 1; i >= 0 && entries.length < limit; i--) {
        try {
          entries.push(JSON.parse(lines[i]));
        } catch (_) {}
      }
      return entries;
    } catch (err) {
      console.error('Failed to read logs from disk:', err);
      return [];
    }
  }

  public clearLogs(): void {
    try {
      if (fs.existsSync(logFilePath)) {
        fs.writeFileSync(logFilePath, '', 'utf8');
      }
    } catch (err) {
      console.error('Failed to clear logs:', err);
    }
  }
}

export const logger = new BackendLogger();
