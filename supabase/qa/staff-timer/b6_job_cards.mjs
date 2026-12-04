// Private QA SQL adapter. Only validated, single-card edit plans reach SQL.
import { jobEditTransition } from '../../functions/workshop-api/job_edit_rules.js';
import { jobNumberChange } from '../../functions/workshop-api/job_number_rules.js';

export function readJobCard(query, sessionHash, department, number) {
  return query('select qa_b1.job_by_display_number($1,$2,$3) as result', [sessionHash, department, number]);
}

export function readJobCardLiveStatus(query, sessionHash) {
  return query('select qa_b1.job_card_live_snapshot($1) as result', [sessionHash]);
}

export async function saveJobCard(query, sessionHash, command) {
  if (command?.operation === 'CREATE') {
    return query('select qa_b1.job_save_commit($1,$2,null,null) as result', [sessionHash, command]);
  }
  const state = await query('select qa_b1.job_save_context($1,$2) as result', [sessionHash, command]);
  if (state.receipt) return state.receipt;
  const { edit } = command;
  if (!edit || !['EDIT','FULL_EDIT','PRE_DELIVERY_FULL_EDIT'].includes(edit.operation) ||
      (edit.operation === 'FULL_EDIT' && state.actor.role !== 'Manager')) {
    throw new Error('job_save_forbidden');
  }
  const correction = jobNumberChange(edit);
  if (correction && (!correction.ok || correction.expected !== command.expectedNumber)) {
    throw new Error(correction.ok ? 'job_save_stale_number' : correction.code);
  }
  // The equivalent of the Mechanical supervisor's existing departmental gate.
  const editor = state.actor.role === 'Mechanical Supervisor' ? { ...state.actor, role: 'Supervisor' } : state.actor;
  const result = jobEditTransition({ jobs: [state.job], assign: state.assign }, editor, {
    ...edit, jobCard: command.jobId, reason: command.reason
  }, Date.now());
  if (!result.ok) throw new Error(result.code);
  return query('select qa_b1.job_save_commit($1,$2,$3,$4) as result', [
    sessionHash, command, state, { job: result.job, allocations: result.data.suggestedEdits ?? [] }
  ]);
}
