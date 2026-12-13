// Letters Archive System — record storage in cabinets (section 2.4 of the specification).
//
//   <root>/<cabinet code>/<year archived>/<record GUID>/original_v1.pdf, att01_v1.pdf ... record.json
//   <root>/drafts/<record GUID>/...   (outgoing letters and mutala'at before they get a number)
//
// The storage path never depends on the record number, dates, unit or subject: those are index
// fields in the database (and a copy in record.json). Files are never overwritten or deleted; a
// change is stored as a new version. Users never see stored names, only display names.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.ts';
import { q, q1 } from './db.ts';

export const STORAGE_ROOT = path.resolve(process.env.LAS_ARCHIVE_ROOT || path.join(process.cwd(), 'letters archive'));
export const DRAFTS_DIR = 'drafts';
const sha256 = (b: string | Buffer) => crypto.createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------------------------------
// Cabinets
// ---------------------------------------------------------------------------------------
export interface Cabinet {
  id: number; code: string; nameAr: string; nameEn: string;
  archiveTypes: string[]; prefixes: string[]; strict: boolean; active: boolean;
}
export const CABINET_CODE = /^[A-Z][A-Z0-9]{0,9}$/;
let cabinetCache: { at: number; list: Cabinet[] } | null = null;

export async function listCabinets(): Promise<Cabinet[]> {
  if (cabinetCache && Date.now() - cabinetCache.at < 30_000) return cabinetCache.list;
  const rows = await q<any>('SELECT * FROM las_cabinets ORDER BY code');
  const list = rows.map(r => ({
    id: r.id, code: r.code, nameAr: r.name_ar, nameEn: r.name_en, archiveTypes: r.archive_types || [], prefixes: r.prefixes || [],
    strict: !!r.strict, active: !!r.active,
  }));
  cabinetCache = { at: Date.now(), list };
  return list;
}
export const invalidateCabinets = () => { cabinetCache = null; };

/** The cabinet a record is filed in when it is archived: Sensitive records go to the restricted cabinet. */
export async function cabinetFor(l: { archive_type: string; confidentiality: string }): Promise<Cabinet> {
  const cabs = (await listCabinets()).filter(c => c.active);
  const pick = (l.confidentiality === 'Sensitive' && cabs.find(c => c.strict))
    || cabs.find(c => !c.strict && c.archiveTypes.includes(l.archive_type))
    || cabs.find(c => c.archiveTypes.includes(l.archive_type));
  if (!pick) throw new Error('NO_CABINET');
  return pick;
}

// ---------------------------------------------------------------------------------------
// Unit codes kept on the record (directorate, department, division at archiving time)
// ---------------------------------------------------------------------------------------
interface UnitLike { id: number; parentId: number | null; type: string; code: string }
/** Set by core.ts (which owns the unit tree) to avoid an import cycle. */
export const storageDeps: { loadUnits: null | (() => Promise<Map<number, UnitLike>>) } = { loadUnits: null };

async function orgCodes(unitId: number) {
  const out = { dir: null as string | null, dept: null as string | null, div: null as string | null };
  if (!storageDeps.loadUnits) return out;
  const units = await storageDeps.loadUnits();
  let cur = units.get(unitId); const seen = new Set<number>();
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.type === 'directorate' && !out.dir) out.dir = cur.code;
    if (cur.type === 'department' && !out.dept) out.dept = cur.code;
    if (cur.type === 'division' && !out.div) out.div = cur.code;
    cur = cur.parentId ? units.get(cur.parentId) : undefined;
  }
  return out;
}

const baghdadDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const iso = (v: any) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const dayText = (v: any) => (v instanceof Date ? baghdadDay(v) : v ? String(v).slice(0, 10) : null);

// ---------------------------------------------------------------------------------------
// record.json (FN-5), encrypted for the restricted cabinet and confidential records
// ---------------------------------------------------------------------------------------
let storageKey: Buffer | null = null;
function key(): Buffer {
  if (storageKey) return storageKey;
  const env = process.env.LAS_STORAGE_KEY;
  if (env) {
    const k = /^[0-9a-fA-F]{64}$/.test(env) ? Buffer.from(env, 'hex') : Buffer.from(env, 'base64');
    if (k.length !== 32) throw new Error('LAS_STORAGE_KEY must be 32 bytes (64 hex characters or base64).');
    return (storageKey = k);
  }
  const file = path.resolve(process.env.LAS_KEY_FILE || path.join(process.cwd(), 'data', 'las-storage.key'));
  if (fs.existsSync(file)) {
    const k = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
    if (k.length !== 32) throw new Error(`The storage key in ${file} is not valid.`);
    return (storageKey = k);
  }
  const k = crypto.randomBytes(32);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, k.toString('hex') + '\n', { mode: 0o600, flag: 'wx' });
  logger.warning('Created the archive storage key {File}. Back it up: encrypted record.json files cannot be read without it. Set LAS_STORAGE_KEY to keep it elsewhere.',
    { LogType: 'Technical', File: file });
  return (storageKey = k);
}
const keyId = () => sha256(key()).slice(0, 12);

export function encryptJson(obj: any) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { encrypted: true, alg: 'AES-256-GCM', keyId: keyId(), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
export function decryptJson(env: any) {
  if (!env?.encrypted) return env;
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(env.iv, 'base64'));
  d.setAuthTag(Buffer.from(env.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(env.data, 'base64')), d.final()]).toString('utf8'));
}
/** Read a record.json (decrypting it when needed): used to re-index the archive and by tests. */
export function readRecordJson(folder: string) {
  return decryptJson(JSON.parse(fs.readFileSync(path.join(STORAGE_ROOT, folder, 'record.json'), 'utf8')));
}

function writeAtomic(abs: string, text: string) {
  const tmp = `${abs}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, abs);
}

// ---------------------------------------------------------------------------------------
// Record folders
// ---------------------------------------------------------------------------------------
const GUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const NEW_LAYOUT = new RegExp(`^(${DRAFTS_DIR}|[A-Z][A-Z0-9]{0,9}/\\d{4})/${GUID}$`);

/** Is this record stored more strictly (restricted cabinet or not Normal)? */
export const isProtected = (l: any) => !!l.cabinet_strict || (l.confidentiality && l.confidentiality !== 'Normal');

async function loadForStorage(letterId: number) {
  return q1<any>(
    `SELECT l.*, l.letter_date::text AS letter_date, l.received_or_sent_date::text AS received_or_sent_date,
            c.code AS cabinet_code, c.strict AS cabinet_strict, ct.name AS contact_name
       FROM las_letters l LEFT JOIN las_cabinets c ON c.id = l.cabinet_id LEFT JOIN las_contacts ct ON ct.id = l.contact_id
      WHERE l.id = $1`, [letterId]);
}

/** Where a record's folder belongs now: drafts until it is archived, then its cabinet and archiving year. */
const targetFolder = (l: any) => (l.archived_at && l.cabinet_code && l.storage_year ? `${l.cabinet_code}/${l.storage_year}/${l.record_guid}` : `${DRAFTS_DIR}/${l.record_guid}`);

const recordQueues = new Map<number, Promise<unknown>>();
/** Run storage work for one record at a time (uploads and index updates can arrive together). */
function serial<T>(letterId: number, fn: () => Promise<T>): Promise<T> {
  const prev = recordQueues.get(letterId) || Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  recordQueues.set(letterId, tail);
  tail.then(() => { if (recordQueues.get(letterId) === tail) recordQueues.delete(letterId); });
  return run;
}

function moveFolder(fromRel: string, toRel: string) {
  const from = path.join(STORAGE_ROOT, fromRel); const to = path.join(STORAGE_ROOT, toRel);
  if (!fs.existsSync(from)) return;
  if (fs.existsSync(to)) throw new Error(`STORAGE_TARGET_EXISTS ${toRel}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try { fs.renameSync(from, to); } catch (e: any) {
    if (e?.code !== 'EXDEV') throw e;
    fs.cpSync(from, to, { recursive: true, errorOnExist: true });
    fs.rmSync(from, { recursive: true, force: true });
  }
}

/**
 * Bring a record's storage up to date: give it its GUID, file it in its cabinet when it is
 * archived (cabinet, year and unit codes are set once and never change), move a draft's folder
 * to its cabinet, and rewrite record.json from the index fields. Returns the record's folder.
 */
export function syncRecord(letterId: number): Promise<string | null> {
  return serial(letterId, () => syncRecordNow(letterId));
}

async function syncRecordNow(letterId: number): Promise<string | null> {
  let l = await loadForStorage(letterId);
  if (!l) return null;
  if (!l.record_guid) {
    await q('UPDATE las_letters SET record_guid = coalesce(record_guid, $1::uuid) WHERE id = $2', [crypto.randomUUID(), letterId]);
    l = await loadForStorage(letterId);
  }
  if (l.archived_at && !l.cabinet_id) {
    const cab = await cabinetFor(l);
    const year = Number(baghdadDay(new Date(l.archived_at)).slice(0, 4));
    const codes = await orgCodes(l.unit_id);
    await q(`UPDATE las_letters SET cabinet_id = $1, storage_year = $2, dir_code = $3, dept_code = $4, div_code = $5
              WHERE id = $6 AND cabinet_id IS NULL`, [cab.id, year, codes.dir, codes.dept, codes.div, letterId]);
    l = await loadForStorage(letterId);
  }
  const target = targetFolder(l);
  const current = l.folder_path && NEW_LAYOUT.test(l.folder_path) ? l.folder_path : null;
  if (current && current !== target) {
    moveFolder(current, target);
    await q(`UPDATE las_attachments SET storage_path = $1 || substr(storage_path, $2) WHERE letter_id = $3 AND storage_path LIKE $4`,
      [target, current.length + 1, letterId, `${current}/%`]);
  }
  if (l.folder_path !== target && (current || !l.folder_path || NEW_LAYOUT.test(target))) {
    // An old-layout path stays until the migration has moved its files.
    const oldLayoutFiles = !current && l.folder_path
      ? await q1<any>(`SELECT 1 AS x FROM las_attachments WHERE letter_id = $1 AND slot IS NULL LIMIT 1`, [letterId]) : null;
    if (!oldLayoutFiles) await q('UPDATE las_letters SET folder_path = $1 WHERE id = $2', [target, letterId]);
  }
  fs.mkdirSync(path.join(STORAGE_ROOT, target), { recursive: true });
  await writeRecordJson(l, target);
  return target;
}

async function writeRecordJson(l: any, folder: string) {
  const files = await q<any>(
    `SELECT slot, file_version, storage_path, sha256, mime, size, kind, version, deleted_at, uploaded_at FROM las_attachments
      WHERE letter_id = $1 AND slot IS NOT NULL ORDER BY slot, file_version`, [l.id]);
  const cab = l.cabinet_id ? (await listCabinets()).find(c => c.id === l.cabinet_id) : null;
  const record = {
    schema: 'las-record/1',
    guid: l.record_guid,
    number: l.number || null,
    archiveType: l.archive_type, direction: l.direction || null, scope: l.scope || null, isMemo: !!l.is_memo,
    cabinet: cab ? { code: cab.code, nameAr: cab.nameAr, nameEn: cab.nameEn } : null,
    archiveYear: l.storage_year || null,
    unit: { id: l.unit_id, code: l.unit_code, directorate: l.dir_code || null, department: l.dept_code || null, division: l.div_code || null, headOffice: !!l.head_office },
    subject: l.subject || null,
    externalParty: l.contact_name || null,
    externalRefNo: l.external_ref_no || null,
    confidentiality: l.confidentiality, urgency: l.urgency, status: l.status,
    dates: {
      letter: dayText(l.letter_date), receivedOrSent: dayText(l.received_or_sent_date), created: iso(l.created_at),
      archived: iso(l.archived_at), retentionUntil: dayText(l.retention_until),
    },
    archivedBy: l.archived_by_uid ? { uid: l.archived_by_uid, name: l.archived_by_name || null, onBehalfOf: l.archived_on_behalf_of || null } : null,
    tags: l.tags || [],
    sourceRecordId: l.source_letter_id || null,
    files: files.map(f => ({
      name: path.posix.basename(f.storage_path), slot: f.slot, version: f.file_version, kind: f.kind, reportVersion: f.version,
      mime: f.mime, size: f.size, sha256: f.sha256, storedAt: iso(f.uploaded_at), removedAt: iso(f.deleted_at),
    })),
    writtenAt: new Date().toISOString(),
  };
  const body = isProtected(l) ? encryptJson(record) : record;
  writeAtomic(path.join(STORAGE_ROOT, folder, 'record.json'), JSON.stringify(body, null, 2));
}

// ---------------------------------------------------------------------------------------
// Files: original_vN, att01_vN ... att99_vN (FN-3, FN-4)
// ---------------------------------------------------------------------------------------
export type SlotChoice = { original: true } | { slot: string } | { newAttachment: true };

/**
 * Store a file in a record's folder under its technical name and return where it went.
 * An original scan is the next version of "original"; any other file takes the next free
 * attNN; a converted copy (PDF/A) is the next version of the slot it came from.
 */
export function storeRecordFile(letterId: number, buf: Buffer, ext: string, choice: SlotChoice) {
  return serial(letterId, async () => {
    const folder = await syncRecordNow(letterId);
    if (!folder) throw new Error('RECORD_NOT_FOUND');
    let slot: string;
    if ('original' in choice) slot = 'original';
    else if ('slot' in choice) slot = choice.slot;
    else {
      const used = await q<any>(`SELECT DISTINCT slot FROM las_attachments WHERE letter_id = $1 AND slot ~ '^att[0-9]{2}$'`, [letterId]);
      const max = used.reduce((m, r) => Math.max(m, Number(r.slot.slice(3))), 0);
      if (max >= 99) throw new Error('TOO_MANY_ATTACHMENTS');
      slot = `att${String(max + 1).padStart(2, '0')}`;
    }
    if (!/^(original|att\d{2})$/.test(slot)) throw new Error('SLOT_INVALID');
    const safeExt = String(ext).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8) || 'bin';
    const last = await q1<any>('SELECT max(file_version) AS v FROM las_attachments WHERE letter_id = $1 AND slot = $2', [letterId, slot]);
    let version = (last?.v || 0) + 1;
    for (;;) {
      const storedName = `${slot}_v${version}.${safeExt}`;
      const rel = `${folder}/${storedName}`;
      try {
        fs.writeFileSync(path.join(STORAGE_ROOT, rel), buf, { flag: 'wx', mode: 0o600 });
        return { rel, storedName, slot, version, folder };
      } catch (e: any) {
        if (e?.code !== 'EEXIST' || version > 999) throw e;
        version++; // a version left on disk by an interrupted save is kept, never overwritten
      }
    }
  });
}

/** Read a stored file and check it against its checksum (FN-4). */
export function readStored(rel: string, expectedSha: string): Buffer {
  const abs = path.resolve(STORAGE_ROOT, rel);
  if (!abs.startsWith(STORAGE_ROOT + path.sep)) throw new Error('PATH_INVALID');
  const buf = fs.readFileSync(abs);
  if (sha256(buf) !== expectedSha) throw new Error('CHECKSUM_MISMATCH');
  return buf;
}
export const storedAbs = (rel: string) => {
  const abs = path.resolve(STORAGE_ROOT, rel);
  if (!abs.startsWith(STORAGE_ROOT + path.sep)) throw new Error('PATH_INVALID');
  return abs;
};

// ---------------------------------------------------------------------------------------
// Display names (FN-9 .. FN-11)
// ---------------------------------------------------------------------------------------
const NOT_IN_NAMES = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
export function displayName(l: any, a: { slot?: string | null; file_version?: number | null; storage_path?: string; file_name?: string; kind?: string }): string {
  const number = l.number ? String(l.number).replace(/\//g, '-').replace(NOT_IN_NAMES, '') : `DRAFT-${l.id}`;
  const date = dayText(l.letter_date) || dayText(l.received_or_sent_date) || baghdadDay(new Date(l.archived_at || l.created_at || Date.now()));
  const parts = [number, date];
  if (!isProtected(l)) {
    const subject = String(l.subject || '').replace(NOT_IN_NAMES, '').replace(/\s+/g, ' ').trim();
    const cut = [...subject].slice(0, 50).join('').trim();
    if (cut) parts.push(cut);
  }
  if (a.slot && a.slot !== 'original') parts.push(a.slot);
  if (a.file_version && a.file_version > 1) parts.push(`v${a.file_version}`);
  const ext = path.extname(a.storage_path || a.file_name || '').toLowerCase() || '.bin';
  return `${parts.join('_')}${ext}`;
}

/** Content-Disposition with a UTF-8 display name and an ASCII fallback for old clients. */
export function contentDisposition(kind: 'inline' | 'attachment', name: string) {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

// ---------------------------------------------------------------------------------------
// Weekly integrity check (FN-4)
// ---------------------------------------------------------------------------------------
export interface StorageCheck { at: string; ok: boolean; files: number; missing: number; mismatched: number; problems: Array<{ attachmentId: number; letterId: number; path: string; problem: string }>; durationMs: number }
let running: Promise<StorageCheck> | null = null;
export function verifyStorage(): Promise<StorageCheck> {
  if (running) return running;
  running = (async () => {
    const started = Date.now();
    const rows = await q<any>('SELECT id, letter_id, storage_path, sha256 FROM las_attachments ORDER BY id');
    const problems: StorageCheck['problems'] = [];
    let missing = 0; let mismatched = 0;
    for (const r of rows) {
      let problem: string | null = null;
      try {
        const abs = storedAbs(r.storage_path);
        if (!fs.existsSync(abs)) problem = 'missing';
        else {
          const h = crypto.createHash('sha256');
          await new Promise<void>((res, rej) => fs.createReadStream(abs).on('data', c => h.update(c)).on('end', () => res()).on('error', rej));
          if (h.digest('hex') !== r.sha256) problem = 'checksum';
        }
      } catch (e: any) { problem = e?.message === 'PATH_INVALID' ? 'path' : 'unreadable'; }
      if (problem) {
        if (problem === 'checksum') mismatched++; else missing++;
        if (problems.length < 200) problems.push({ attachmentId: r.id, letterId: r.letter_id, path: r.storage_path, problem });
      }
    }
    const result: StorageCheck = { at: new Date().toISOString(), ok: problems.length === 0, files: rows.length, missing, mismatched, problems, durationMs: Date.now() - started };
    await q(`INSERT INTO las_settings (key, value, updated_by, updated_at) VALUES ('storageCheck', $1::jsonb, 'system', now())
             ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = 'system', updated_at = now()`, [JSON.stringify(result)]);
    if (!result.ok) logger.error('Archive storage check found {Missing} missing and {Mismatched} altered files', { LogType: 'Technical', Missing: missing, Mismatched: mismatched, Alert: 'STORAGE_INTEGRITY' });
    else logger.information('Archive storage check passed for {Files} files', { LogType: 'Technical', Files: rows.length });
    return result;
  })().finally(() => { running = null; });
  return running;
}
export async function lastStorageCheck(): Promise<StorageCheck | null> {
  return (await q1<any>(`SELECT value FROM las_settings WHERE key = 'storageCheck'`))?.value || null;
}

// ---------------------------------------------------------------------------------------
// Moving a record to another cabinet (administrator only; the caller audits it)
// ---------------------------------------------------------------------------------------
export function moveToCabinet(letterId: number, cabinetId: number) {
  return serial(letterId, async () => {
    const l = await loadForStorage(letterId);
    if (!l) throw new Error('RECORD_NOT_FOUND');
    if (!l.cabinet_id || !l.archived_at) throw new Error('NOT_ARCHIVED');
    const cab = (await listCabinets()).find(c => c.id === cabinetId && c.active);
    if (!cab) throw new Error('CABINET_NOT_FOUND');
    const from = l.cabinet_code as string;
    if (cab.id === l.cabinet_id) return { from, to: cab.code };
    await q('UPDATE las_letters SET cabinet_id = $1 WHERE id = $2', [cab.id, letterId]);
    await syncRecordNow(letterId);
    return { from, to: cab.code };
  });
}

// ---------------------------------------------------------------------------------------
// One-time move from the old structured folders (unit/year/type/month/number) to cabinets
// ---------------------------------------------------------------------------------------
const LAYOUT_KEY = 'storageLayout';
const LAYOUT = 'cabinets-v1';
const MIGRATION_KEY = 'storageMigration';

export interface MigrationResult {
  at: string; records: number; files: number;
  /** Records still (partly) in the old folders, with the reason; they are retried at the next start. */
  failed: { id: number; number: string | null; error: string }[];
  /** Old files that were copied and checked but could not be deleted (e.g. locked); safe to delete by hand. */
  leftovers: string[];
  /** Files found in old folders and put back in their records (left behind by an earlier version). */
  recovered: number;
  /** Files still in old folders after the move (not matched to any record). */
  oldFilesLeft: number;
}

/** Records not yet in the cabinet layout: archived without a cabinet, a folder outside it, or files with old names. */
export async function pendingMigration(): Promise<number> {
  const rows = await q<any>(`
    SELECT l.id, l.folder_path, l.archived_at, l.cabinet_id,
           EXISTS (SELECT 1 FROM las_attachments a WHERE a.letter_id = l.id AND a.slot IS NULL) AS old_files
      FROM las_letters l`);
  return rows.filter(r => r.old_files || (r.archived_at && !r.cabinet_id) || (r.folder_path && !NEW_LAYOUT.test(r.folder_path))).length;
}

export async function lastMigration(): Promise<{ layout: string | null; result: MigrationResult | null; pending: number; oldFiles: number }> {
  const [state, pending, oldFiles] = await Promise.all([migrationSettings(), pendingMigration(), oldLayoutFiles(10_000).then(f => f.length)]);
  return { ...state, pending, oldFiles };
}

async function migrationSettings(): Promise<{ layout: string | null; result: MigrationResult | null }> {
  const [layout, result] = await Promise.all([
    q1<any>('SELECT value FROM las_settings WHERE key = $1', [LAYOUT_KEY]),
    q1<any>('SELECT value FROM las_settings WHERE key = $1', [MIGRATION_KEY]),
  ]);
  return { layout: layout?.value ?? null, result: result?.value ?? null };
}

const saveSetting = (key: string, value: unknown) => q(
  `INSERT INTO las_settings (key, value, updated_by, updated_at) VALUES ($1, $2::jsonb, 'system', now())
   ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = 'system', updated_at = now()`, [key, JSON.stringify(value)]);

/** Files still under STORAGE_ROOT outside the cabinet and draft folders (the old layout). */
async function oldLayoutFiles(limit = Infinity): Promise<string[]> {
  if (!fs.existsSync(STORAGE_ROOT)) return [];
  const keep = new Set([DRAFTS_DIR, ...(await listCabinets()).map(c => c.code)]);
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= limit) return;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full); else out.push(full);
    }
  };
  for (const ent of fs.readdirSync(STORAGE_ROOT, { withFileTypes: true })) {
    if (ent.isDirectory() && !keep.has(ent.name)) walk(path.join(STORAGE_ROOT, ent.name));
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * An earlier version renamed a file's row even when the file was not found, leaving the file in its
 * old folder. Put such files back by their checksum. Returns how many were recovered.
 */
async function recoverRenamedFiles(): Promise<number> {
  const rows = await q<any>('SELECT id, storage_path, sha256 FROM las_attachments WHERE slot IS NOT NULL AND sha256 IS NOT NULL');
  const missing = rows.filter(r => { try { return !fs.existsSync(storedAbs(r.storage_path)); } catch { return false; } });
  if (missing.length === 0) return 0;
  // Several old files can have the same content; each is used once, and a copy already put back
  // serves any further row with that checksum.
  const bySha = new Map<string, string[]>();
  for (const f of await oldLayoutFiles()) {
    try { const h = sha256(fs.readFileSync(f)); bySha.set(h, [...(bySha.get(h) || []), f]); } catch { /* unreadable: left for the administrator */ }
  }
  const placed = new Map<string, string>();
  let recovered = 0;
  for (const r of missing) {
    const from = bySha.get(r.sha256)?.shift() || placed.get(r.sha256);
    if (!from) continue;
    const to = storedAbs(r.storage_path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    if (sha256(fs.readFileSync(to)) !== r.sha256) { fs.rmSync(to, { force: true }); continue; }
    if (from !== placed.get(r.sha256)) {
      try { fs.rmSync(from, { force: true }); } catch { /* the copy is in place; the old one can be deleted by hand */ }
    }
    placed.set(r.sha256, to);
    recovered++;
  }
  if (recovered) logger.warning('Archive migration: {Count} files found in old folders and put back in their records', { LogType: 'Technical', Count: recovered });
  return recovered;
}

let migrating: Promise<MigrationResult | null> | null = null;

/**
 * Move records from the old structured folders to cabinets. Runs at every start until nothing is
 * left (and on request from the administrator). One record that fails does not stop the others;
 * its files stay where they are and are retried next time.
 */
export function migrateStorage(opts: { force?: boolean } = {}): Promise<MigrationResult | null> {
  if (!migrating) migrating = runMigration(opts).finally(() => { migrating = null; });
  return migrating;
}

async function runMigration({ force = false }: { force?: boolean }): Promise<MigrationResult | null> {
  const done = await q1<any>('SELECT value FROM las_settings WHERE key = $1', [LAYOUT_KEY]);
  // Records restored from an older backup after the move still need moving, so look before skipping.
  if (!force && done?.value === LAYOUT && (await pendingMigration()) === 0 && (await oldLayoutFiles(1)).length === 0) return null;
  const recovered = await recoverRenamedFiles();
  const letters = await q<any>('SELECT id, number FROM las_letters ORDER BY id');
  let files = 0;
  const failed: MigrationResult['failed'] = [];
  const leftovers: string[] = [];
  const oldDirs = new Set<string>();
  // A file not at its recorded path may have been put back elsewhere in the old folders: find it by checksum.
  let shaIndex: Map<string, string> | null = null;
  const findBySha = async (sha: string | null) => {
    if (!sha) return null;
    if (!shaIndex) {
      shaIndex = new Map();
      for (const f of await oldLayoutFiles()) { try { shaIndex.set(sha256(fs.readFileSync(f)), f); } catch { /* unreadable */ } }
    }
    const f = shaIndex.get(sha);
    return f && fs.existsSync(f) ? f : null;
  };
  for (const { id, number } of letters) {
    try {
      await serial(id, async () => {
        const folder = await syncRecordNow(id);
        if (!folder) return;
        const atts = await q<any>('SELECT * FROM las_attachments WHERE letter_id = $1 AND slot IS NULL ORDER BY id', [id]);
        const slotOf = new Map<number, string>();
        const problems: string[] = [];
        for (const a of atts) {
          let from: string;
          try { from = storedAbs(String(a.storage_path).replace(/\\/g, '/')); } catch { problems.push(`invalid path ${a.storage_path}`); continue; }
          if (!fs.existsSync(from)) {
            const found = await findBySha(a.sha256);
            if (found) from = found;
            else {
              // Keep the row as it is: the file may be on another drive or folder (LAS_ARCHIVE_ROOT). It is retried next time.
              problems.push(`file not found: ${from}`);
              continue;
            }
          }
          let slot: string;
          if (a.kind === 'pdfa' && a.source_attachment_id) {
            slot = slotOf.get(a.source_attachment_id)
              || (await q1<any>('SELECT slot FROM las_attachments WHERE id = $1', [a.source_attachment_id]))?.slot
              || (a.is_original_scan ? 'original' : '');
          } else slot = a.is_original_scan ? 'original' : '';
          if (!slot) {
            const used = await q<any>(`SELECT DISTINCT slot FROM las_attachments WHERE letter_id = $1 AND slot ~ '^att[0-9]{2}$'`, [id]);
            const max = used.reduce((m, r) => Math.max(m, Number(r.slot.slice(3))), 0);
            if (max >= 99) { problems.push('more than 99 attachments'); continue; }
            slot = `att${String(max + 1).padStart(2, '0')}`;
          }
          const ext = (path.extname(a.storage_path).slice(1) || 'bin').toLowerCase();
          const srcHash = sha256(fs.readFileSync(from));
          const last = await q1<any>('SELECT max(file_version) AS v FROM las_attachments WHERE letter_id = $1 AND slot = $2', [id, slot]);
          let version = (last?.v || 0) + 1;
          let to = path.join(STORAGE_ROOT, folder, `${slot}_v${version}.${ext}`);
          // A run that stopped half-way may have left the copy already: reuse it when it is the same file.
          while (fs.existsSync(to) && sha256(fs.readFileSync(to)) !== srcHash) {
            version++; to = path.join(STORAGE_ROOT, folder, `${slot}_v${version}.${ext}`);
          }
          if (!fs.existsSync(to)) fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
          if (sha256(fs.readFileSync(to)) !== srcHash) { fs.rmSync(to, { force: true }); problems.push(`copy check failed for ${a.storage_path}`); continue; }
          const storedName = `${slot}_v${version}.${ext}`;
          await q('UPDATE las_attachments SET slot = $1, file_version = $2, file_name = $3, storage_path = $4 WHERE id = $5', [slot, version, storedName, `${folder}/${storedName}`, a.id]);
          try { fs.rmSync(from, { force: true }); } catch (e: any) { leftovers.push(from); logger.warning('Archive migration: old file {Path} could not be removed: {Error}', { LogType: 'Technical', Path: from, Error: e?.message }); }
          oldDirs.add(path.dirname(from));
          slotOf.set(a.id, slot);
          files++;
        }
        if (problems.length) throw new Error(problems.join('; '));
        await q('UPDATE las_letters SET folder_path = $1 WHERE id = $2', [folder, id]);
        const fresh = await loadForStorage(id);
        await writeRecordJson(fresh, folder);
      });
    } catch (e: any) {
      const error = String(e?.message || e).slice(0, 500);
      failed.push({ id, number: number || null, error });
      logger.error('Archive migration: record {RecordId} ({Number}) was not moved: {Error}', { LogType: 'Technical', RecordId: id, Number: number, Error: error });
    }
  }
  // Remove the old folders that are now empty (never a folder that still holds anything).
  const removeEmpty = (dir: string): boolean => {
    let empty = true;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) { if (!removeEmpty(path.join(dir, ent.name))) empty = false; } else empty = false;
    }
    if (empty && dir !== STORAGE_ROOT) fs.rmdirSync(dir);
    return empty;
  };
  if (fs.existsSync(STORAGE_ROOT)) {
    const cabs = new Set((await listCabinets()).map(c => c.code));
    for (const ent of fs.readdirSync(STORAGE_ROOT, { withFileTypes: true })) {
      if (!ent.isDirectory() || ent.name === DRAFTS_DIR || cabs.has(ent.name)) continue;
      try { removeEmpty(path.join(STORAGE_ROOT, ent.name)); } catch { /* left for the administrator */ }
    }
  }
  const oldFilesLeft = (await oldLayoutFiles(10_000)).length;
  const result: MigrationResult = { at: new Date().toISOString(), records: letters.length, files, failed: failed.slice(0, 200), leftovers: leftovers.slice(0, 200), recovered, oldFilesLeft };
  await saveSetting(MIGRATION_KEY, result);
  if (failed.length === 0) await saveSetting(LAYOUT_KEY, LAYOUT);
  logger.warning('Archive storage moved to cabinets: {Records} records, {Files} files moved, {Failed} records not moved', { LogType: 'Technical', Records: letters.length, Files: files, Failed: failed.length });
  return result;
}
