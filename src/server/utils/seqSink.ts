// Sends log events to the organization's Serilog server (Seq). The connection is set in
// Settings (system_settings) or, when nothing is saved there, by SEQ_URL / SEQ_API_KEY.
// Events are queued and sent in batches so that logging never delays or fails a request.

export type LogLevel = 'Information' | 'Warning' | 'Error';
export interface SeqConfig { enabled: boolean; url: string; apiKey: string; minLevel: LogLevel }
interface LogEntry { Timestamp: string; Level: LogLevel; MessageTemplate: string; Properties: Record<string, unknown> }

const RANK: Record<LogLevel, number> = { Information: 0, Warning: 1, Error: 2 };
const MAX_QUEUE = 5000;
const BATCH = 200;
const FLUSH_MS = 2000;
const RETRY_MS = 30_000;
const TIMEOUT_MS = 8000;

let config: SeqConfig = envConfig();
let queue: string[] = [];
let timer: NodeJS.Timeout | null = null;
let sending = false;

export interface SeqStatus { lastSuccessAt: string | null; lastError: string | null; lastErrorAt: string | null; sent: number; dropped: number }
const status: SeqStatus = { lastSuccessAt: null, lastError: null, lastErrorAt: null, sent: 0, dropped: 0 };

export function envConfig(): SeqConfig {
  const url = (process.env.SEQ_URL || '').trim();
  return { enabled: !!url, url, apiKey: process.env.SEQ_API_KEY || '', minLevel: 'Information' };
}

export const isLogLevel = (v: unknown): v is LogLevel => v === 'Information' || v === 'Warning' || v === 'Error';

export function configureSeq(next: SeqConfig) {
  if (next.url !== config.url) Object.assign(status, { lastSuccessAt: null, lastError: null, lastErrorAt: null });
  config = next;
  if (!config.enabled) queue = [];
}

export const seqStatus = () => ({ ...status, queued: queue.length });

/** Check and tidy a server address. Throws a readable message when it is not usable. */
export function normalizeSeqUrl(raw: unknown): string {
  let text = String(raw ?? '').trim();
  if (!text) throw new Error('أدخل عنوان الخادم / Enter the server address');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `http://${text}`;
  let u: URL;
  try { u = new URL(text); } catch { throw new Error('عنوان الخادم غير صالح / The server address is not valid'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('العنوان يجب أن يبدأ بـ http أو https / The address must use http or https');
  if (u.username || u.password) throw new Error('لا تضع اسم مستخدم أو كلمة مرور في العنوان / Do not put credentials in the address');
  return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
}

/** One event in Serilog's compact JSON format (CLEF), which Seq reads directly. */
function toClef(e: LogEntry): string {
  const out: Record<string, unknown> = { '@t': e.Timestamp, '@mt': e.MessageTemplate };
  if (e.Level !== 'Information') out['@l'] = e.Level;
  // Names starting with "@" are reserved in this format; a doubled "@" keeps them as properties.
  for (const [k, v] of Object.entries(e.Properties)) if (v !== undefined) out[k.startsWith('@') ? `@${k}` : k] = v;
  return JSON.stringify(out);
}

function post(cfg: Pick<SeqConfig, 'url' | 'apiKey'>, body: string) {
  return fetch(`${cfg.url}/api/events/raw?clef`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/vnd.serilog.clef', ...(cfg.apiKey ? { 'X-Seq-ApiKey': cfg.apiKey } : {}) },
    body,
    redirect: 'manual', // never forward the key to another address
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

export function enqueue(entry: LogEntry) {
  if (!config.enabled || !config.url || RANK[entry.Level] < RANK[config.minLevel]) return;
  try { queue.push(toClef(entry)); } catch { return; }
  if (queue.length > MAX_QUEUE) { status.dropped += queue.length - MAX_QUEUE; queue = queue.slice(-MAX_QUEUE); }
  schedule(FLUSH_MS);
}

function schedule(ms: number) {
  if (timer || sending) return;
  timer = setTimeout(() => { timer = null; void flush(); }, ms);
  timer.unref?.();
}

async function flush() {
  if (sending || queue.length === 0 || !config.enabled) return;
  sending = true;
  const target = config;
  const batch = queue.splice(0, BATCH);
  let wait = FLUSH_MS;
  try {
    const res = await post(target, batch.join('\n'));
    if (res.status === 200 || res.status === 201) {
      status.sent += batch.length;
      status.lastSuccessAt = new Date().toISOString();
      status.lastError = null;
    } else {
      status.lastError = describeStatus(res.status);
      status.lastErrorAt = new Date().toISOString();
      // The server refused these events themselves (malformed or too large): resending cannot help.
      if (res.status === 400 || res.status === 413) status.dropped += batch.length;
      else { queue = [...batch, ...queue].slice(-MAX_QUEUE); wait = RETRY_MS; }
    }
  } catch (e: any) {
    status.lastError = describeError(e);
    status.lastErrorAt = new Date().toISOString();
    if (config === target) queue = [...batch, ...queue].slice(-MAX_QUEUE);
    wait = RETRY_MS;
  } finally {
    sending = false;
    if (queue.length) schedule(wait);
  }
}

function describeStatus(code: number): string {
  if (code === 401 || code === 403) return 'مفتاح API مفقود أو مرفوض من الخادم / The API key is missing or was refused';
  if (code === 404 || code === 405) return `العنوان يستجيب لكنه ليس خادم Seq (HTTP ${code}) / The address answers but is not a Seq server (HTTP ${code})`;
  if (code >= 300 && code < 400) return 'الخادم يحوّل إلى عنوان آخر؛ أدخل العنوان النهائي (قد يكون https) / The server redirects; enter the final address (perhaps https)';
  return `رد الخادم برمز HTTP ${code} / The server answered HTTP ${code}`;
}

function describeError(e: any): string {
  const code = e?.cause?.code || e?.code || '';
  if (e?.name === 'TimeoutError' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') return 'انتهت المهلة دون رد من الخادم / The server did not answer in time';
  if (code === 'ECONNREFUSED') return 'رُفض الاتصال: الخادم متوقف أو المنفذ غير صحيح / Connection refused: the server is stopped or the port is wrong';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'اسم الخادم غير معروف / The server name was not found';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(String(code))) return 'شهادة https الخاصة بالخادم غير موثوقة / The https certificate of the server is not trusted';
  return `تعذر الاتصال بالخادم${code ? ` (${code})` : ''} / Could not connect to the server${code ? ` (${code})` : ''}`;
}

/** Send one test event and report whether the server accepted it. */
export async function testSeq(cfg: Pick<SeqConfig, 'url' | 'apiKey'>, user: string): Promise<{ ok: boolean; message: string; elapsedMs: number }> {
  const started = Date.now();
  const event = toClef({
    Timestamp: new Date().toISOString(), Level: 'Information',
    MessageTemplate: 'Serilog connection test from CRPD APP by {User}',
    Properties: { Application: 'CRPD APP Backend', User: user, Action: 'SerilogConnectionTest' },
  });
  try {
    const res = await post(cfg, event);
    const ok = res.status === 201 || (res.status === 200 && /json/i.test(res.headers.get('content-type') || ''));
    return {
      ok, elapsedMs: Date.now() - started,
      message: ok ? 'تم الاتصال وقبل الخادم حدثاً تجريبياً / Connected: the server accepted a test event'
        : res.status === 200 ? describeStatus(404).replaceAll('404', '200') : describeStatus(res.status),
    };
  } catch (e) {
    return { ok: false, elapsedMs: Date.now() - started, message: describeError(e) };
  }
}
