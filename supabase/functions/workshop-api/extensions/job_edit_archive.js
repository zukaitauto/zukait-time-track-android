// Active Job Card audit history is owned by the server. Apply both protected
// fields together before merging or validating a full client snapshot.
export function withServerJobEditAudit(snapshot, current) {
  if (!Object.hasOwn(current, "jobEditArchive")) return snapshot;
  return { ...snapshot, jobEditArchive:current.jobEditArchive, jobEdits:current.jobEdits };
}

export async function jobEditAuditPage(admin, request) {
  const { job_card:jobCard, before_position:before, expected_revision:revision, limit } = request;
  if ((jobCard != null && (typeof jobCard !== "string" || !jobCard.trim() || jobCard.length > 64)) ||
      (before != null && (!Number.isSafeInteger(before) || before < 1 || revision == null)) ||
      (revision != null && (!Number.isSafeInteger(revision) || revision < 0)) ||
      (limit != null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 100))) {
    return { status:400, body:{ ok:false, code:"invalid_audit_cursor" } };
  }

  const args = {
    p_before_position:before ?? null,
    p_expected_revision:revision ?? null,
    p_limit:limit ?? 50,
  };
  const { data, error } = jobCard == null
    ? await admin.rpc("zukait_job_edit_all_page", args)
    : await admin.rpc("zukait_job_edit_current_page", { ...args, p_job_no:jobCard.trim().toUpperCase() });
  if (error) throw error;
  const status = data?.ok ? 200 : data?.code === "audit_revision_changed" ? 409 : 503;
  return { status, body:data ?? { ok:false, code:"audit_history_unavailable" } };
}
