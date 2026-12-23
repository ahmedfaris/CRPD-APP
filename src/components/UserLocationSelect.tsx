// Cascading work-location picker driven purely by the organization structure:
//   الدائرة (directorate) → القسم (department) → الشعبة (division).
// Choosing a directorate enables the departments under it; choosing a department enables the
// divisions under it (when any exist). Nothing is invented: options come from OrgContext only.
import { useMemo } from 'react';
import type { TreeNode } from '../context/OrgContext';

export interface OrgLocationValue {
  directorate?: string;
  department?: string;
  division?: string;
}

const label = (n: TreeNode, ar: boolean) => ((ar ? (n.nameAr || n.nameEn) : (n.nameEn || n.nameAr)) || '').trim();

function collectByType(nodes: TreeNode[], type: TreeNode['type']): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (list: TreeNode[]) => {
    for (const n of list) {
      if (n.type === type) out.push(n);
      if (n.children && n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

function descendantsOfType(node: TreeNode, type: TreeNode['type']): TreeNode[] {
  const out: TreeNode[] = [];
  const walk = (n: TreeNode) => {
    (n.children || []).forEach(c => {
      if (c.type === type) out.push(c);
      walk(c);
    });
  };
  walk(node);
  return out;
}

function findByName(nodes: TreeNode[], name: string): TreeNode | null {
  const target = (name || '').trim();
  if (!target) return null;
  let found: TreeNode | null = null;
  const walk = (list: TreeNode[]) => {
    for (const n of list) {
      if (found) return;
      if (label(n, true) === target || label(n, false) === target) { found = n; return; }
      if (n.children && n.children.length) walk(n.children);
    }
  };
  walk(nodes);
  return found;
}

export function UserLocationSelect({ orgData, value, onChange, ar, idPrefix, invalid }: {
  orgData: TreeNode[];
  value: OrgLocationValue;
  onChange: (v: OrgLocationValue) => void;
  ar: boolean;
  idPrefix: string;
  invalid?: boolean;
}) {
  // Directorates: the structure's directorate nodes; if a structure has none, its top-level
  // units stand in so a location can still be chosen.
  const directorates = useMemo(() => {
    const dirs = collectByType(orgData, 'directorate');
    if (dirs.length) return dirs;
    const org = orgData.find(n => n.type === 'org');
    const top = org && org.children && org.children.length ? org.children : orgData;
    return top.filter(n => n.type !== 'org');
  }, [orgData]);

  const dirNode = useMemo(() => findByName(directorates, value.directorate || ''), [directorates, value.directorate]);

  const departments = useMemo(() => {
    if (!dirNode) return [];
    const deps = descendantsOfType(dirNode, 'department');
    if (deps.length) return deps;
    // No explicit department level: offer the directorate's direct children.
    return (dirNode.children || []).filter(c => c.type !== 'division');
  }, [dirNode]);

  const depNode = useMemo(() => findByName(departments, value.department || ''), [departments, value.department]);

  const divisions = useMemo(() => {
    if (!depNode) return [];
    return descendantsOfType(depNode, 'division');
  }, [depNode]);

  const selCls = (bad: boolean, disabled: boolean) =>
    `w-full px-3 py-2 border rounded-lg text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-100 disabled:text-slate-400 ${bad ? 'border-rose-600 ring-1 ring-rose-600' : 'border-slate-400'}`;

  const options = (nodes: TreeNode[]) => {
    // De-duplicate by display name so repeated unit names do not appear twice.
    const seen = new Set<string>();
    return nodes
      .map(n => label(n, ar))
      .filter(name => name && !seen.has(name) && (seen.add(name), true));
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
      <div>
        <label htmlFor={`${idPrefix}-dir`} className="block text-[11px] font-bold text-slate-700 mb-1">{ar ? 'الدائرة' : 'Directorate'}</label>
        <select
          id={`${idPrefix}-dir`}
          value={value.directorate || ''}
          onChange={e => onChange({ directorate: e.target.value, department: '', division: '' })}
          className={selCls(!!invalid && !value.directorate && !value.department, directorates.length === 0)}
          disabled={directorates.length === 0}
        >
          <option value="">{ar ? '— اختر الدائرة —' : '— Select directorate —'}</option>
          {options(directorates).map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-dep`} className="block text-[11px] font-bold text-slate-700 mb-1">{ar ? 'القسم' : 'Department'}</label>
        <select
          id={`${idPrefix}-dep`}
          value={value.department || ''}
          onChange={e => onChange({ directorate: value.directorate, department: e.target.value, division: '' })}
          className={selCls(false, !dirNode || departments.length === 0)}
          disabled={!dirNode || departments.length === 0}
        >
          <option value="">{!dirNode ? (ar ? '— اختر الدائرة أولاً —' : '— Select a directorate first —') : (departments.length === 0 ? (ar ? '— لا أقسام —' : '— No departments —') : (ar ? '— اختر القسم —' : '— Select department —'))}</option>
          {options(departments).map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-div`} className="block text-[11px] font-bold text-slate-700 mb-1">{ar ? 'الشعبة' : 'Division'}</label>
        <select
          id={`${idPrefix}-div`}
          value={value.division || ''}
          onChange={e => onChange({ directorate: value.directorate, department: value.department, division: e.target.value })}
          className={selCls(false, !depNode || divisions.length === 0)}
          disabled={!depNode || divisions.length === 0}
        >
          <option value="">{!depNode ? (ar ? '— اختر القسم أولاً —' : '— Select a department first —') : (divisions.length === 0 ? (ar ? '— لا شُعب —' : '— No divisions —') : (ar ? '— اختر الشعبة —' : '— Select division —'))}</option>
          {options(divisions).map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </div>
    </div>
  );
}
