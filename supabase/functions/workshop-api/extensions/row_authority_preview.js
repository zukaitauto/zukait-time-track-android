import { staffPreviewCommand } from './b8_staff_commands.js';
// The B8 fixture endpoint is a separate QA deployment of workshop-api.
// The regular workshop-api URL and all write actions keep their own authority.
const qaProject = 'https://omqgkqknbdcnotabffek.supabase.co';
export const rowAuthorityPreviewPath = pathname => pathname.split('/').includes('workshop-api-b8-preview');

export async function rowAuthorityPreview({ project, user, action, command, sessionHash, rpc, now = Date.now }) {
  if (project?.replace(/\/$/, '') !== qaProject) {
    return { status: 403, body: { ok: false, code: 'b8_preview_forbidden' } };
  }
  const employee = user?.role === 'Employee' && /^qa-b1-emp-b8-/.test(user.id ?? '');
  if (employee && action === 'employee_time_action') {
    const { data, error } = await rpc('zukait_qa_b8_employee_time', {
      p_token_hash: sessionHash, p_command: command
    });
    if (!error && data?.ok && data?.audit?.confirmed) return { status: 200, body: data };
    const code = error?.message;
    if (code === 'b8_preview_forbidden' || code === 'invalid_session') {
      return { status: 403, body: { ok: false, code: 'b8_preview_forbidden' } };
    }
    if (['b8_invalid_timer_command','request_conflict','assignment_not_open','assignment_not_owned',
      'session_not_owned','employee_time_session_closed','employee_time_already_active',
      'id001_outside_duty','employee_time_id001_pause_forbidden','employee_time_not_id001',
      'employee_time_session_id_conflict','stale_records','stale_assignment','stale_waiting_records'].includes(code)) {
      return { status: 409, body: { ok: false, code } };
    }
    return { status: 503, body: { ok: false, code: 'b8_preview_unavailable' } };
  }
  if (employee && ['load','revision','live_status'].includes(action)) {
    const { data, error } = await rpc('zukait_qa_b8_employee_read', { p_token_hash:sessionHash, p_action:action });
    if (!error && data?.ok) return { status:200, body:{ ...data, server_time:now(), user } };
    if (error?.message === 'b8_preview_forbidden') return { status:403, body:{ ok:false, code:'b8_preview_forbidden' } };
    return { status:503, body:{ ok:false, code:'b8_preview_unavailable' } };
  }
  const staff = await staffPreviewCommand({action,command,user,sessionHash,rpc});
  if (staff) return staff;
  if (!/^qa-b4-b8-(manager|supervisor)-/.test(user?.id ?? '') || !['Manager', 'Supervisor'].includes(user.role)) {
    return { status: 403, body: { ok: false, code: 'b8_preview_forbidden' } };
  }
  if (action !== 'live_status') {
    return { status: 409, body: { ok: false, code: 'b8_preview_read_only' } };
  }
  const { data, error } = await rpc('zukait_qa_b8_live_status', { p_token_hash: sessionHash });
  if (error?.message === 'b8_preview_forbidden') {
    return { status: 403, body: { ok: false, code: 'b8_preview_forbidden' } };
  }
  if (error || !Array.isArray(data?.rows) || !Number.isSafeInteger(data?.revision)) {
    return { status: 503, body: { ok: false, code: 'b8_preview_unavailable' } };
  }
  return { status: 200, body: { ok: true, ...data, server_time: now(), user } };
}
