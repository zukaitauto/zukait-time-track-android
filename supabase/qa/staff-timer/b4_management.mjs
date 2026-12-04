// QA backend entry point. query is a private parameterized SQL client; callers
// supply a command and the authenticated session hash, never a persistence plan.
import { timeManagementTransition } from '../../functions/workshop-api/time_management_rules.js';

function requireRule(ok, code) {
  if (!ok) throw new Error(code);
}
function changes(before, after) {
  const old = new Map(before.map(row => [row.id, row]));
  return after.filter(row => JSON.stringify(row) !== JSON.stringify(old.get(row.id)))
    .map(row => ({ before: old.get(row.id) ?? null, after: row }));
}
function allocate(data, actor, c, emp, minutes, at) {
  const user = data.users.find(u => u.id === emp);
  requireRule(user?.role === 'Employee' && user.active, 'time_employee_invalid');
  requireRule(Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 60000, 'invalid_time_change');
  requireRule(!data.assign.some(a => a.job === c.job && a.emp === emp && !a.cancelled && !a.completed), 'duplicate_assignment');
  data.assign.push({ id: 'qa-b1-assignment-' + c.requestId, emp, job: c.job, suggested: minutes,
    completed: false, rework: false, assignedAt: at, assignedBy: actor.id });
}
function transfer(data, a, c, actor, at) {
  const s = data.sessions.find(s => s.id === c.sessionId && s.assignmentId === a.id && s.emp === a.emp);
  requireRule(s?.end && !s.cancelled && a.job === 'ID001' && !a.cancelled, 'preliminary_session_required');
  requireRule(c.expectedSession && Object.keys(s).length === Object.keys(c.expectedSession).length &&
    Object.entries(s).every(([k,v]) => JSON.stringify(v) === JSON.stringify(c.expectedSession[k])), 'time_sessions_changed');
  if (c.operation === 'LINK_ID001') {
    requireRule(s.job === 'ID001' && !s.preliminaryLinkedJob, 'preliminary_session_already_linked');
    requireRule(data.jobs[0].registrationKey && data.jobs[0].registrationKey === a.idealRegistrationKey, 'registration_mismatch');
    Object.assign(s, {job:c.job, preliminarySourceJob:'ID001', preliminaryLinkedJob:c.job,
      preliminaryLinkedAt:at, preliminaryLinkedBy:actor.id, preliminaryLinkEventId:c.requestId});
    Object.assign(a, {preliminaryLinkedJob:c.job, preliminaryLinkedAt:at, preliminaryLinkedBy:actor.id});
  } else {
    requireRule(s.preliminaryLinkedJob === c.job && s.preliminarySourceJob === 'ID001', 'preliminary_link_not_active');
    Object.assign(s, {job:'ID001', preliminaryReversedJob:c.job, preliminaryReversedAt:at,
      preliminaryReversedBy:actor.id, preliminaryReversalReason:c.reason, preliminaryReversalEventId:c.requestId});
    for (const key of ['preliminaryLinkedJob','preliminaryLinkedAt','preliminaryLinkedBy']) delete s[key];
    const remaining = data.sessions.filter(p => p.assignmentId === a.id && p.preliminaryLinkedJob)
      .sort((left,right) => right.preliminaryLinkedAt-left.preliminaryLinkedAt)[0];
    for (const key of ['preliminaryLinkedJob','preliminaryLinkedAt','preliminaryLinkedBy']) {
      if (remaining) a[key] = remaining[key]; else delete a[key];
    }
  }
}

export async function manageTime(query, token, c) {
  const ctx = await query('select qa_b1.management_context($1,$2) as result',[token,c]);
  if (ctx.receipt) return ctx.receipt;
  const at = (await query('select qa_b1.clock_ms() as result',[]));
  const now = Number(at);
  const actor = ctx.actor, job = ctx.jobs[0], activeJob = !job.deleted && !job.cancelled && !job.delivered && !job.archived;
  requireRule(typeof c.reason === 'string' && c.reason.trim() && c.reason.length <= 500,'time_reason_required');
  let data = structuredClone(ctx);
  const source = data.assign.find(a => a.id === c.assignmentId && a.emp === c.employeeId);
  const link = ['LINK_ID001','REVERSE_ID001'].includes(c.operation);
  if (c.operation !== 'ALLOCATE') requireRule(source && source.job === (link ? 'ID001' : c.job), 'assignment_scope');
  let detail;
  if (link) {
    requireRule(c.operation === 'REVERSE_ID001' || activeJob, 'time_job_inactive');
    transfer(data,source,c,actor,now);
  } else if (c.operation === 'ALLOCATE') {
    requireRule(activeJob,'time_job_inactive');
    allocate(data,actor,c,c.employeeId,c.minutes,now);
  } else {
    // Supervisor reassignment uses the existing unstarted-work cancellation gate.
    const command = c.operation === 'REALLOCATE' ? {...c,operation:'CANCEL_UNSTARTED'} : c;
    const result = timeManagementTransition(data,actor,command,now);
    requireRule(result.ok,result.code);
    data = result.data;
    if (c.operation === 'REALLOCATE') {
      requireRule(c.targetEmployeeId !== source.emp,'split_technician_invalid');
      allocate(data,actor,c,c.targetEmployeeId,source.suggested,now);
      data.assign.at(-1).transferredFrom = source.id;
    }
    // Preserve B1's session namespace for Manager-added periods, including Continue.
    if (c.operation === 'ADD_SESSION') {
      const added = data.sessions.find(s => s.id === c.requestId+'-session');
      const id = 'qa-b1-session-'+c.requestId;
      added.id = id;
      result.audit.after.id = id;
      for (const log of data.corrections ?? []) if (log.session === c.requestId+'-session') log.session = id;
    }
    detail = {audit:result.audit, corrections:data.corrections, suggestedEdits:data.suggestedEdits,
      cancelledAssignments:data.cancelledAssignments, reopenLogs:data.reopenLogs};
  }
  const plan = {assign:changes(ctx.assign,data.assign),sessions:changes(ctx.sessions,data.sessions),detail};
  return query('select qa_b1.management_commit($1,$2,$3,$4) as result',[token,c,ctx,plan]);
}
