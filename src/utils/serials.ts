// Serial numbers: shared by the asset forms and the server so both apply the same rule.
// Two assets of the same type and model (model holds the specifications) may not share a serial.

/** Most devices that can be registered in one request. */
export const MAX_BULK_ASSETS = 200;
export const MAX_SERIAL_LENGTH = 100;

/** Comparison form of a serial: scanners and typing differ in letter case and spaces. */
export const normalizeSerial = (v: unknown): string => String(v ?? '').replace(/\s+/g, '').toUpperCase();

/** Comparison form of a type or model name. */
export const normalizeName = (v: unknown): string => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Split pasted or scanned text into serials (one per line; commas, semicolons and tabs also separate). */
export function parseSerialList(text: string): string[] {
  return String(text || '').split(/[\r\n,;\t]+/).map(s => s.trim()).filter(Boolean);
}

/** Serials that appear more than once in the list (as first written). */
export function repeatedSerials(serials: string[]): string[] {
  const seen = new Set<string>();
  const repeated = new Map<string, string>();
  for (const s of serials) {
    const k = normalizeSerial(s);
    if (seen.has(k)) { if (!repeated.has(k)) repeated.set(k, s); } else seen.add(k);
  }
  return [...repeated.values()];
}

interface SerialOwner { id: string | number; deviceCode: string; deviceType: string; model: string; serialNumber?: string | null }

/** Assets of the same type and model that already hold one of these serials. */
export function findSerialConflicts<T extends SerialOwner>(
  devices: T[], type: string, model: string, serials: string[], exceptId?: string | number,
): Array<{ serial: string; device: T }> {
  const wanted = new Map(serials.map(s => [normalizeSerial(s), s] as const).filter(([k]) => k));
  const t = normalizeName(type), m = normalizeName(model);
  const out: Array<{ serial: string; device: T }> = [];
  for (const d of devices) {
    if (exceptId !== undefined && String(d.id) === String(exceptId)) continue;
    const key = normalizeSerial(d.serialNumber);
    if (key && wanted.has(key) && normalizeName(d.deviceType) === t && normalizeName(d.model) === m) {
      out.push({ serial: wanted.get(key)!, device: d });
    }
  }
  return out;
}
