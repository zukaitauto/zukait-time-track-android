// Internal QA entry point with the same private SQL client contract as B4.
// Report inputs retain legacy fields so consumers can use existing calculations.
export function readLiveEmployees(query, sessionHash) {
  return query("select qa_b1.reporting_snapshot($1, 'live') as result", [sessionHash]);
}

export function readEmployeeReport(query, sessionHash, employeeId) {
  return query("select qa_b1.reporting_snapshot($1, 'employee', $2) as result", [sessionHash, employeeId]);
}

export function readJobProgress(query, sessionHash, jobCard) {
  return query("select qa_b1.reporting_snapshot($1, 'job', $2) as result", [sessionHash, jobCard]);
}
