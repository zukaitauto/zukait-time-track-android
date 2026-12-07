import { manageTime } from './b4_management.mjs';
import { readEmployeeReport, readJobProgress } from './b5_reporting.mjs';
import { readJobCard, saveJobCard } from './b6_job_cards.mjs';
import { readQcCard, saveQc } from './b7_qc.mjs';

// Match the existing adapter calls exactly. No caller-supplied SQL, method,
// row plan or session hash crosses this boundary.
const methods = new Map([
  ['select qa_b1.clock_ms() as result','clock_ms'],
  ['select qa_b1.management_context($1,$2) as result','management_context'],
  ['select qa_b1.management_commit($1,$2,$3,$4) as result','management_commit'],
  ['select qa_b1.job_save_context($1,$2) as result','job_save_context'],
  ['select qa_b1.job_save_commit($1,$2,null,null) as result','job_save_create'],
  ['select qa_b1.job_save_commit($1,$2,$3,$4) as result','job_save_edit'],
  ['select qa_b1.job_by_display_number($1,$2,$3) as result','job_by_display_number'],
  ['select qa_b1.qc_context($1,$2) as result','qc_context'],
  ['select qa_b1.qc_commit($1,$2,$3,$4) as result','qc_commit'],
  ["select qa_b1.reporting_snapshot($1, 'employee', $2) as result",'employee_report'],
  ["select qa_b1.reporting_snapshot($1, 'job', $2) as result",'job_report'],
]);
const actions = {
  time_management: (q,t,c) => manageTime(q,t,c),
  b8_job_card_read: (q,t,c) => readJobCard(q,t,c.department,c.number),
  b8_job_card_save: (q,t,c) => saveJobCard(q,t,c),
  b8_qc_read: (q,t,c) => readQcCard(q,t,c),
  b8_qc_save: (q,t,c) => saveQc(q,t,c),
  b8_employee_report: (q,t,c) => readEmployeeReport(q,t,c.employeeId),
  b8_job_report: (q,t,c) => readJobProgress(q,t,c.jobId),
};
const denied = new Set(['b8_preview_forbidden','time_permission_denied','report_permission_denied',
  'qc_permission_denied','manager_required','job_save_forbidden','department_scope']);
const conflicts = new Set(['b8_invalid_staff_command','invalid_command','stale_records','time_conflict',
  'management_rows_changed','time_request_reused','job_save_stale_number','job_save_request_conflict',
  'job_number_exists','job_edit_conflict','qc_conflict','qc_request_reused','work_not_finished',
  'painting_qc_required','both_qc_required','job_not_available','job_save_not_found']);

export async function staffPreviewCommand({action,command,user,sessionHash,rpc}) {
  if (!Object.hasOwn(actions,action)) return null;
  if (!['Manager','Supervisor','Mechanical Supervisor'].includes(user?.role) ||
      !/^(qa-b4-b8-(manager|supervisor)-|qa-b6-sup00[123]$)/.test(user.id ?? '')) {
    return { status:403, body:{ok:false,code:'b8_preview_forbidden'} };
  }
  const query=async (statement,args)=>{
    const method=methods.get(statement);
    if (!method) throw new Error('unsupported_preview_method');
    const {data,error}=await rpc('zukait_qa_b8_staff',{
      p_token_hash:sessionHash,p_method:method,p_args:method==='clock_ms'?[]:args.slice(1)
    });
    if (error) throw new Error(error.message);
    return data;
  };
  const { action: _action, ...input }=command ?? {};
  try {
    const data=await actions[action](query,sessionHash,input);
    if (data==null) return {status:404,body:{ok:false,code:'job_not_available'}};
    return {status:200,body:{ok:true,...data,...(action==='time_management'?{audit:data}:{})}};
  } catch (error) {
    const code=error?.message;
    if (denied.has(code)) return {status:403,body:{ok:false,code}};
    if (conflicts.has(code)) return {status:409,body:{ok:false,code}};
    return {status:503,body:{ok:false,code:'b8_preview_unavailable'}};
  }
}
