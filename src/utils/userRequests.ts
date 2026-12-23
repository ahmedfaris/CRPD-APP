// User-account requests (ticket type "User Request"): actions, labels and the official-request
// fields they need. Shared by the ticket form, the report and the server-side validation.

export const USER_REQUEST_ACTION_LIST = [
  'Create New User',
  'Suspend User',
  'Delete User',
  'Modify User Account & Permissions',
  'Role & Privilege Elevation',
  'Reset Password / Unlock Account',
  'Other Request',
] as const;

/**
 * Creating, suspending, deleting or changing the permissions of an account needs the target
 * username, its department, and the number and date of the official request.
 */
export const ACTIONS_NEEDING_REQUEST_INFO = new Set<string>([
  'Create New User',
  'Suspend User',
  'Delete User',
  'Modify User Account & Permissions',
  'Role & Privilege Elevation',
]);

const AR: Record<string, string> = {
  'Create New User': 'إنشاء مستخدم جديد',
  'Suspend User': 'إيقاف مستخدم',
  'Delete User': 'حذف أو إلغاء حساب مستخدم',
  'Modify User Account & Permissions': 'تعديل الصلاحيات',
  'Role & Privilege Elevation': 'ترقية الأدوار والامتيازات',
  'Reset Password / Unlock Account': 'إعادة تعيين كلمة المرور / إلغاء القفل',
  'Other Request': 'طلب آخر',
};
const EN: Record<string, string> = {
  'Create New User': 'Create new user',
  'Suspend User': 'Suspend user',
  'Delete User': 'Delete user',
  'Modify User Account & Permissions': 'Change permissions',
  'Role & Privilege Elevation': 'Role elevation',
  'Reset Password / Unlock Account': 'Reset password / unlock',
  'Other Request': 'Other request',
};
export function userRequestActionLabel(action: string | undefined | null, lang: 'ar' | 'en'): string {
  if (!action) return lang === 'ar' ? 'غير محدد' : 'Not set';
  return (lang === 'ar' ? AR : EN)[action] || action;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
export function isValidIsoDate(s: unknown): boolean {
  if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// ---------------------------------------------------------------------------------------
// Multiple nominated users in one request (an official book often lists many people).
// Each entry is one person; the request number and date stay at the ticket level.
// ---------------------------------------------------------------------------------------

/** One nominated person inside a user-account request. */
export interface UserRequestEntry {
  /** Employee full name (as written in the official book). */
  fullName?: string;
  /** Account name, when it already exists or is assigned. Optional for a brand-new user. */
  username?: string;
  /** Work location, taken from the organization structure. */
  directorate?: string; // الدائرة
  department?: string;   // القسم
  division?: string;     // الشعبة (when the person belongs to one)
  /** Requested roles/permissions for this person. */
  permissions?: string;
}

/** Actions that identify an existing account, so each entry needs a username. */
export const ACTIONS_NEEDING_USERNAME = new Set<string>([
  'Suspend User',
  'Delete User',
  'Modify User Account & Permissions',
  'Role & Privilege Elevation',
]);

const str = (v: unknown) => String(v ?? '').trim();

/** True when an entry carries no data at all (a blank row the user left behind). */
export function isEmptyUserEntry(e: UserRequestEntry | null | undefined): boolean {
  if (!e) return true;
  return !str(e.fullName) && !str(e.username) && !str(e.directorate) && !str(e.department) && !str(e.division) && !str(e.permissions);
}

/** The required fields missing from a single nominated-user entry, for the given action. */
export function missingEntryFields(action: string | undefined, e: UserRequestEntry): string[] {
  const missing: string[] = [];
  if (!str(e.fullName)) missing.push('fullName');
  if (action && ACTIONS_NEEDING_USERNAME.has(action) && !str(e.username)) missing.push('username');
  if (action === 'Create New User' && !str(e.department) && !str(e.directorate)) missing.push('department');
  return missing;
}

export interface UserRequestListErrors {
  /** Ticket-level fields (the official book's number and date) that are missing. */
  ticket: string[];
  /** Per-entry problems: the row index and the fields missing in it. */
  entries: Array<{ index: number; fields: string[] }>;
  /** True when no nominated user was provided at all. */
  noEntries: boolean;
}

/**
 * Validate a whole user-account request that may name several people. `requestNumber` and
 * `requestDate` belong to the ticket (one official book); each person is one entry.
 */
export function validateUserRequestList(
  action: string | undefined,
  ticket: { requestNumber?: string; requestDate?: string },
  entries: UserRequestEntry[] | undefined,
  today?: string,
): UserRequestListErrors {
  const result: UserRequestListErrors = { ticket: [], entries: [], noEntries: false };
  if (!action || !ACTIONS_NEEDING_REQUEST_INFO.has(action)) return result;

  if (!str(ticket?.requestNumber)) result.ticket.push('requestNumber');
  if (!isValidIsoDate(ticket?.requestDate) || (today && String(ticket?.requestDate) > today)) result.ticket.push('requestDate');

  const real = (entries || []).filter(e => !isEmptyUserEntry(e));
  if (real.length === 0) {
    result.noEntries = true;
    return result;
  }
  (entries || []).forEach((e, index) => {
    if (isEmptyUserEntry(e)) return;
    const fields = missingEntryFields(action, e);
    if (fields.length) result.entries.push({ index, fields });
  });
  return result;
}

/** A short one-line location from an entry's directorate / department / division. */
export function entryLocation(e: UserRequestEntry, sep = ' / '): string {
  return [e.directorate, e.department, e.division].map(str).filter(Boolean).join(sep);
}

/**
 * Missing or invalid fields of a form that names one person (opening a ticket from the archive),
 * under the same rules as a request that names several.
 */
export function missingSingleUserFields(
  action: string | undefined,
  d: { targetFullName?: string; targetUsername?: string; targetDepartment?: string; requestNumber?: string; requestDate?: string },
  today?: string,
): string[] {
  if (!action || !ACTIONS_NEEDING_REQUEST_INFO.has(action)) return [];
  const person = missingEntryFields(action, { fullName: d.targetFullName, username: d.targetUsername, department: d.targetDepartment });
  const names: Record<string, string> = { fullName: 'targetFullName', username: 'targetUsername', department: 'targetDepartment' };
  const entry: UserRequestEntry = { fullName: 'x' };
  return [...person.map(f => names[f]), ...validateUserRequestList(action, d, [entry], today).ticket];
}
