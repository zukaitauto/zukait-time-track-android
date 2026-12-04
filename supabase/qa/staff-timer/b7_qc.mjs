import { qcStatus, qcTransition } from '../../functions/workshop-api/qc_delivery_rules.js';
import { MECHANICAL_QC_OWNER_DECISIONS, mechanicalQcEvaluation, mechanicalQcProposal } from '../../functions/workshop-api/extensions/mechanical_qc_rules.js';
import { mechanicalQcReadiness } from '../../functions/workshop-api/extensions/mechanical_qc_boundary.js';
import { mechanicalDeliveryRequest } from '../../functions/workshop-api/extensions/mechanical_delivery_plan.js';

const mechanicalPolicy = {
  mechanicalDepartment: 'Mechanic', qc: MECHANICAL_QC_OWNER_DECISIONS,
  flags: { mechanical: true }, mechanicalDeliveryEnabled: true,
  mechanicalStaff: { SUP003: ['MECHANICAL_QC','MECHANICAL_DELIVER'] }
};
const requireResult = result => {
  if (!result.ok) throw new Error(result.code);
  return result;
};

function actorForRules(actor) {
  // Isolated QA credentials mirror the three named production approvers.
  const match = /^qa-b6-sup(00[123])$/.exec(actor.id);
  return { ...actor, id: match && ['Supervisor','Mechanical Supervisor'].includes(actor.role)
    ? 'SUP' + match[1] : actor.id, active: true };
}

function jobData(ctx) {
  const job = ctx.completion && !ctx.job.delivered ? { ...ctx.job, ...ctx.completion } : ctx.job;
  return { jobs: [job], assign: ctx.assign, sessions: ctx.sessions, users: ctx.users };
}

function mechanicalState(ctx, data) {
  const revision = Number(ctx.job.qcWorkflow?.revision ?? 0);
  const records = { ...ctx.mechanical, revision, receipts: [] };
  const snapshot = { revision, data };
  const approval = ctx.job.mechanicalQc;
  return { revision, records, snapshot, approval };
}

async function mechanicalPlan(c, ctx, data, actor, now) {
  const { revision, records, snapshot, approval } = mechanicalState(ctx, data);
  const before = requireResult(await mechanicalQcReadiness(records, snapshot, c.jobId, mechanicalPolicy, approval));
  if (!Number.isSafeInteger(c.expectedQcRevision) || c.expectedQcRevision !== revision) throw new Error('qc_conflict');
  if (c.expectedWorkToken !== before.workToken) throw new Error('mechanical_qc_work_changed');
  const command = { operation:c.operation, requestId:c.requestId, entityId:before.checklistId,
    actorId:actor.id, deviceId:c.deviceId, expectedRevision:revision, expectedWorkshopRevision:revision };
  const context = { actor, sessionCurrent:true, online:true };
  const audit = { operation:c.operation, by:actor.id, at:now };
  const job = { ...data.jobs[0] };
  const workflow = job.qcWorkflow ?? {};
  let status;
  if (c.operation === 'MECHANICAL_QC') {
    // Reuse the shared Mechanical contract with its internal work token.
    const evaluation = requireResult(mechanicalQcEvaluation(data, records, c.jobId, mechanicalPolicy));
    const proposal = requireResult(await mechanicalQcProposal(records, snapshot, {
      ...command, payload:{ result:c.result, reason:c.reason, expectedFingerprint:evaluation.fingerprint }
    }, context, mechanicalPolicy, now));
    Object.assign(audit, { result:proposal.event.result, reason:proposal.event.reason });
    job.mechanicalQc = { ...audit, requestId:c.requestId, workFingerprint:before.workToken };
    job.qcPassed = proposal.status.mechanicalPassed;
    status = { ...before, mechanicalPassed:job.qcPassed, deliveryReady:proposal.status.deliveryReady };
  } else {
    requireResult(await mechanicalDeliveryRequest(records, snapshot, {
      ...command, payload:{ expectedFingerprint:before.workToken }
    }, context, mechanicalPolicy, approval));
    Object.assign(job, { delivered:true, deliveredAt:now, deliveredBy:actor.id, deliveredByName:actor.name, status:'Delivered' });
    job.mechanicalDelivery = { requestId:c.requestId, qcRequestId:approval.requestId, workFingerprint:before.workToken };
    status = { ...before, delivered:true, deliveryReady:false };
  }
  job.qcWorkflow = { ...workflow, revision:revision+1, history:[...(workflow.history ?? []),audit] };
  return { job, status:{ ...status, recordsRevision:revision+1, workshopRevision:revision+1 } };
}

export async function readQcCard(query, sessionHash, command) {
  // A fresh read command uses a fresh request ID so it cannot return a receipt.
  const ctx = await query('select qa_b1.qc_context($1,$2) as result', [sessionHash, command]);
  if (ctx.receipt) {
    if (command.department === 'Mechanical') {
      return { ok:true, duplicate:true, requestId:command.requestId, requiresReadinessRefresh:true };
    }
    return ctx.receipt;
  }
  const data = jobData(ctx), job = data.jobs[0];
  if (command.department !== 'Mechanical') return { job, status:qcStatus(data,job) };
  const { records,snapshot,approval } = mechanicalState(ctx,data);
  return { job, status:requireResult(await mechanicalQcReadiness(records,snapshot,command.jobId,mechanicalPolicy,approval)) };
}

export async function saveQc(query, sessionHash, command) {
  const ctx = await query('select qa_b1.qc_context($1,$2) as result', [sessionHash, command]);
  if (ctx.receipt) {
    if (command.department === 'Mechanical') {
      return { ok:true, duplicate:true, requestId:command.requestId, requiresReadinessRefresh:true };
    }
    return ctx.receipt;
  }
  if (!Number.isSafeInteger(command.expectedQcRevision) || command.expectedQcRevision < 0) throw new Error('qc_conflict');
  const data = jobData(ctx), actor = actorForRules(ctx.actor), now = Date.now();
  let plan;
  if (command.department === 'Mechanical') {
    plan = await mechanicalPlan(command,ctx,data,actor,now);
  } else {
    const result = requireResult(qcTransition(data,actor, {
      ...command, jobCard:command.jobId, requestId:'jr-'+command.requestId
    }, now));
    const assignment = result.assignmentId ? {
      ...result.data.assign.find(a=>a.id===result.assignmentId),
      id:'qa-b1-assignment-'+command.requestId
    } : undefined;
    if (assignment && Number(result.job.qcWorkflow?.revision ?? 0) === command.expectedQcRevision) {
      // A new cycle invalidates editors that opened before the repeat.
      result.job.qcWorkflow = { ...result.job.qcWorkflow, revision:command.expectedQcRevision+1 };
    }
    plan = { job:result.job, status:qcStatus(result.data,result.job), assignment };
  }
  return query('select qa_b1.qc_commit($1,$2,$3,$4) as result', [sessionHash,command,ctx,plan]);
}
