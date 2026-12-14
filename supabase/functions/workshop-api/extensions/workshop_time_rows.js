export const timerSections = ['users', 'jobs', 'assign', 'sessions', 'employeeTimeActionAudit', 'lastActions'];
export const allocationSections = ['users', 'jobs', 'assign', 'sessions', 'workshopHolidays',
  'additionalActions', 'suggestedEdits', 'cancelledAssignments', 'lastActions'];
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

// Indices refer to the exact revision read for this command. This preserves
// order and permits unchanged legacy rows with missing or duplicate IDs.
export function workshopTimeRows(previous, next, allowed) {
  const patch = {};
  for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
    if (same(previous[key], next[key])) continue;
    if (!allowed.includes(key)) return null;
    if (key === 'lastActions') {
      const before = previous[key] ?? {};
      const after = next[key];
      if (!after || Array.isArray(after) || Object.keys(before).some(id => !Object.hasOwn(after, id))) return null;
      patch[key] = Object.fromEntries(Object.entries(after).filter(([id, action]) => !same(before[id], action)));
      continue;
    }
    const before = previous[key] ?? [];
    const after = next[key];
    if (!Array.isArray(before) || !Array.isArray(after)) return null;
    // The existing timer receipt policy retains the newest 5,000 receipts.
    const trim = key === 'employeeTimeActionAudit' && before.length >= 5000 && after.length === 5000
      ? before.length - 4999 : 0;
    const retained = before.slice(trim);
    if (after.length < retained.length) return null;
    const replace = {};
    for (let index = 0; index < retained.length; index++) {
      if (same(retained[index], after[index])) continue;
      const identity = key === 'jobs' ? 'no' : 'id';
      if (retained[index]?.[identity] == null || retained[index][identity] !== after[index]?.[identity]) return null;
      replace[index] = after[index];
    }
    patch[key] = { trim, replace, append: after.slice(retained.length) };
  }
  return patch;
}
