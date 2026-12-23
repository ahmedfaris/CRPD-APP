// A repeatable list of nominated people for a user-account request. One official book can
// name many users (see the department's nomination letters), so a single ticket may carry
// several entries. Each row: full name, optional/needed username, requested permissions, and
// the cascading work location (directorate → department → division).
import type { UserRequestEntry } from '../utils/userRequests';
import { ACTIONS_NEEDING_USERNAME } from '../utils/userRequests';
import type { TreeNode } from '../context/OrgContext';
import { UserLocationSelect } from './UserLocationSelect';
import { UserPlus, Trash2 } from 'lucide-react';

export type UEntry = Required<Pick<UserRequestEntry, 'fullName' | 'username' | 'directorate' | 'department' | 'division' | 'permissions'>>;
export const emptyUserEntry = (): UEntry => ({ fullName: '', username: '', directorate: '', department: '', division: '', permissions: '' });

export function UserRequestUsersList({ ar, action, orgData, users, entryErrors, onChange, showPermissions }: {
  ar: boolean;
  action: string;
  orgData: TreeNode[];
  users: UEntry[];
  entryErrors: Array<{ index: number; fields: string[] }>;
  onChange: (users: UEntry[]) => void;
  showPermissions: boolean;
}) {
  const needUsername = ACTIONS_NEEDING_USERNAME.has(action);
  const errFor = (i: number) => entryErrors.find(e => e.index === i)?.fields || [];

  const setAt = (i: number, patch: Partial<UEntry>) => {
    onChange(users.map((u, idx) => (idx === i ? { ...u, ...patch } : u)));
  };
  const addRow = () => onChange([...users, emptyUserEntry()]);
  const removeRow = (i: number) => onChange(users.length > 1 ? users.filter((_, idx) => idx !== i) : [emptyUserEntry()]);

  const inputCls = (bad: boolean) =>
    `w-full px-3 py-2 border rounded-lg text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 ${bad ? 'border-rose-600 ring-1 ring-rose-600' : 'border-slate-400'}`;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold text-emerald-950">
          {ar ? `الأشخاص المشمولون بالطلب (${users.length})` : `Nominated users (${users.length})`}
        </p>
        <span className="text-[11px] text-slate-600">
          {ar ? 'يمكن إضافة أكثر من مستخدم في البلاغ نفسه' : 'You can add more than one user to the same ticket'}
        </span>
      </div>

      {users.map((u, i) => {
        const bad = errFor(i);
        return (
          <div key={i} className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2.5 relative">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center justify-center min-w-[26px] h-[22px] px-2 rounded-full bg-emerald-700 text-white text-[11px] font-bold">{i + 1}</span>
              <button
                type="button"
                onClick={() => removeRow(i)}
                disabled={users.length <= 1}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:text-rose-900 disabled:text-slate-300 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-600 rounded px-1.5 py-0.5"
                aria-label={ar ? `حذف المستخدم ${i + 1}` : `Remove user ${i + 1}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {ar ? 'حذف' : 'Remove'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {ar ? 'الاسم الكامل' : 'Full name'}<span className="text-rose-700" aria-hidden="true"> *</span>
                </label>
                <input
                  type="text" value={u.fullName}
                  onChange={e => setAt(i, { fullName: e.target.value })}
                  className={inputCls(bad.includes('fullName'))}
                  placeholder={ar ? 'اسم الموظف كما في الكتاب الرسمي' : 'Employee full name'}
                  autoComplete="off"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {ar ? 'اسم المستخدم' : 'Username'}
                  {needUsername
                    ? <span className="text-rose-700" aria-hidden="true"> *</span>
                    : <span className="text-slate-400 font-normal"> {ar ? '(اختياري)' : '(optional)'}</span>}
                </label>
                <input
                  type="text" value={u.username} dir="ltr"
                  onChange={e => setAt(i, { username: e.target.value })}
                  className={inputCls(bad.includes('username'))}
                  placeholder="e.g. a.hassan"
                  autoComplete="off"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">{ar ? 'الموقع (الدائرة / القسم / الشعبة)' : 'Location (directorate / department / division)'}</label>
              <UserLocationSelect
                orgData={orgData}
                ar={ar}
                idPrefix={`ur-loc-${i}`}
                value={{ directorate: u.directorate, department: u.department, division: u.division }}
                onChange={v => setAt(i, { directorate: v.directorate || '', department: v.department || '', division: v.division || '' })}
                invalid={bad.includes('department')}
              />
            </div>

            {showPermissions && (
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">{ar ? 'الصلاحيات المطلوبة' : 'Requested permissions'}</label>
                <input
                  type="text" value={u.permissions}
                  onChange={e => setAt(i, { permissions: e.target.value })}
                  className={inputCls(false)}
                  placeholder={ar ? 'مثال: مدخل بيانات - مدخل تقارير' : 'e.g. Data entry - Reports'}
                  autoComplete="off"
                />
              </div>
            )}
          </div>
        );
      })}

      <button
        type="button"
        onClick={addRow}
        className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed border-emerald-500 text-emerald-800 text-sm font-bold bg-emerald-50 hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
      >
        <UserPlus className="w-4 h-4" />
        {ar ? 'إضافة مستخدم آخر' : 'Add another user'}
      </button>
    </div>
  );
}
