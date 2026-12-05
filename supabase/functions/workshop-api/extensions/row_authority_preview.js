// The read-only B8 endpoint is a separate QA deployment of workshop-api.
// The regular workshop-api URL and all write actions keep their own authority.
const qaProject = 'https://omqgkqknbdcnotabffek.supabase.co';
export const rowAuthorityPreviewPath = pathname => pathname.split('/').includes('workshop-api-b8-preview');

export async function rowAuthorityPreview({ project, user, action, sessionHash, rpc, now = Date.now }) {
  if (project?.replace(/\/$/, '') !== qaProject || !/^qa-b4-b8-(manager|supervisor)-/.test(user?.id ?? '') ||
      !['Manager', 'Supervisor'].includes(user.role)) {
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
