// QA ONLY: isolated rollback probe extracted from the committed Workshop API.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { createDatabaseFetch } from "./database_fetch.js";
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: createDatabaseFetch() } }
);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-zukait-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "600",
  "Cache-Control": "private, no-store",
  "Content-Type": "application/json"
};

function baseReply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: cors });
}

function allowedApiKey(req: Request) {
  const supplied = req.headers.get("apikey") || "";
  if (!supplied) return false;
  const keys: string[] = [];
  const single = Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (single) keys.push(single);
  try {
    const obj = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    for (const v of Object.values(obj)) if (typeof v === "string") keys.push(v);
  } catch (_) {}
  // No prefix-based fallback: this API is called with verify_jwt=false.
  // Supabase supplies modern project keys through SUPABASE_PUBLISHABLE_KEYS.
  // Missing or malformed allowlists must fail closed, not accept arbitrary keys.
  return keys.length > 0 && keys.includes(supplied);
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function sessionUser(token: string) {
  if (!token) return null;
  const hash = await sha256Hex(token);
  // One relational read keeps per-request revocation + active-account checks
  // authoritative while avoiding a second REST round trip on every heartbeat.
  const { data: session, error: sessionError } = await admin.from("staff_sessions")
    .select("user_id,revoked_at,last_seen_at,job_numbers:workshop_session_job_numbers(number,stable_job,current_number),staff_credentials!staff_sessions_user_id_fkey(user_id,display_name,role,department,active,must_change)")
    .eq("token_hash", hash).maybeSingle();
  if (sessionError) throw sessionError;
  if (!session || session.revoked_at) return null;
  const staffRaw = (session as any).staff_credentials;
  const staff = Array.isArray(staffRaw) ? staffRaw[0] : staffRaw;
  if (!staff || !staff.active || String(staff.user_id) !== String(session.user_id)) return null;
  // Production still uses the deployed staff-auth and revision-probe contract.
  // Retain its existing password-change rules until staff-auth and revision
  // probes are upgraded together. No credential changes or new role privileges.
  const legacyProductionSessionPolicy = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co";
  if (staff.must_change && (!legacyProductionSessionPolicy || ["Receptionist","Accountant"].includes(String(staff.role)))) return null;
  // Revision probes can arrive every second from active phones. Keep session
  // liveness useful without turning every read into a database write.
  const lastSeen = session.last_seen_at ? Date.parse(String(session.last_seen_at)) : 0;
  if (!Number.isFinite(lastSeen) || Date.now() - lastSeen >= 60000) {
    await admin.from("staff_sessions").update({ last_seen_at: new Date().toISOString() })
      .eq("token_hash", hash);
  }
  const authenticatedUser = { id: staff.user_id, name: staff.display_name, role: staff.role, department: staff.department };
  if ((session.job_numbers || []).length >= 1000) throw Error("job_number_directory_limit");
  Object.defineProperty(authenticatedUser,"_jobNumbers",{value:session.job_numbers || [],enumerable:false});
  return authenticatedUser;
}
function cloneValue(value:any){return JSON.parse(JSON.stringify(value));}
function employeeTimeTransition(data:any,user:any,body:any,serverNow:number){
  if(String(user?.role||"")!=="Employee") return {ok:false,code:"employee_time_forbidden"};
  const type=String(body?.event_type||"").toUpperCase();
  if(!["START","PAUSE","FINISH","STOP_ID001"].includes(type)) return {ok:false,code:"employee_time_action_invalid"};
  const actionId=String(body?.action_id||"").trim();
  if(!actionId) return {ok:false,code:"employee_time_action_id_required"};
  const next=cloneValue(data||{});
  next.sessions=Array.isArray(next.sessions)?next.sessions:[];
  next.assign=Array.isArray(next.assign)?next.assign:[];
  next.jobs=Array.isArray(next.jobs)?next.jobs:[];
  next.employeeTimeActionAudit=Array.isArray(next.employeeTimeActionAudit)?next.employeeTimeActionAudit:[];
  next.lastActions=next.lastActions&&typeof next.lastActions==="object"?next.lastActions:{};

  const prior=next.employeeTimeActionAudit.find((x:any)=>String(x?.id||"")===actionId);
  if(prior){
    if(String(prior.emp)!==String(user.id)||String(prior.type)!==type||
      ["job","assignment_id","session_id"].some(k=>body?.[k]&&String(body[k])!==String(prior[k==="job"?"job":k==="assignment_id"?"assignmentId":"sessionId"])))return {ok:false,code:"employee_time_action_id_conflict"};
    return {ok:true,duplicate:true,data:next,audit:prior,status:String(prior.status||"")};
  }

  const emp=String(user.id);
  const requestedJob=String(body?.job||"").trim();
  const requestedAssignment=String(body?.assignment_id||"").trim();
  const requestedSession=String(body?.session_id||"").trim();
  const ownAssignments=next.assign.filter((a:any)=>a&&String(a.emp)===emp&&!a.cancelled);
  const openSessions=next.sessions.filter((s:any)=>s&&String(s.emp)===emp&&s.end==null&&!s.cancelled);
  const findAssignment=()=>requestedAssignment
    ? ownAssignments.find((a:any)=>String(a.id)===requestedAssignment&&(!requestedJob||String(a.job)===requestedJob))||null
    : ownAssignments.filter((a:any)=>!a.completed&&(!requestedJob||String(a.job)===requestedJob))
      .sort((a:any,b:any)=>Number(b.assignedAt||0)-Number(a.assignedAt||0))[0]||null;
  // An explicit stop targets that session only, never a later session on another device.
  const findSession=()=>requestedSession
    ? next.sessions.find((s:any)=>s&&String(s.emp)===emp&&String(s.id)===requestedSession&&(!requestedJob||String(s.job)===requestedJob))||null
    : openSessions.find((s:any)=>!requestedJob||String(s.job)===requestedJob)||null;

  let session:any=null,assignment:any=null,status="";
  const closedSessions:any[]=[],closedAssignments:any[]=[];
  if(type==="START"){
    const already=openSessions.find((s:any)=>(!requestedJob||String(s.job)===requestedJob)&&(!requestedAssignment||String(s.assignmentId||"")===requestedAssignment));
    if(already){
      session=already;assignment=ownAssignments.find((a:any)=>String(a.id)===String(already.assignmentId||""))||null;
      status=String(already.job)==="ID001"?"ID001":"Working";
    }else{
      assignment=findAssignment();
      if(!assignment||assignment.completed||assignment.cancelled)return {ok:false,code:"employee_time_assignment_not_open"};
      const job=String(assignment.job||requestedJob);
      // Validate the target first. Starting productive work closes waiting time
      // and starts the requested work in the same CAS transaction.
      if(openSessions.some((s:any)=>String(s.job)!=="ID001")||job==="ID001"&&openSessions.length)return {ok:false,code:"employee_time_already_active"};
      for(const idle of openSessions){
        idle.end=serverNow;idle.finished=true;idle.paused=false;idle.serverFinishedAt=serverNow;
        idle.serverAuthoritative=true;idle.autoStoppedForNormalWork=true;idle.autoStoppedAt=serverNow;
        const hold=ownAssignments.find((a:any)=>String(a.id)===String(idle.assignmentId||"")&&String(a.job)==="ID001");
        if(hold){hold.completed=true;hold.completedAt=serverNow;hold.autoStoppedForNormalWork=true;closedAssignments.push(hold);}
        closedSessions.push(idle);
      }
      const sid=String(body?.new_session_id||"").trim()||crypto.randomUUID();
      if(next.sessions.some((s:any)=>String(s.id)===sid))return {ok:false,code:"employee_time_session_id_conflict"};
      session={id:sid,assignmentId:String(assignment.id),job,emp,start:serverNow,end:null,paused:false,finished:false,rework:assignment.rework===true,v79Integrity:true,serverAuthoritative:true,serverStartedAt:serverNow};
      if(job==="ID001"){session.idealCard=true;session.idealSafeVersion=1}
      next.sessions.push(session);status=job==="ID001"?"ID001":"Working";
      next.lastActions[emp]={text:"Started "+job,at:serverNow};
    }
  }else{
    session=findSession();
    if(!session) return {ok:false,code:"employee_time_no_session"};
    assignment=ownAssignments.find((a:any)=>String(a.id)===String(session.assignmentId||""))
      || ownAssignments.filter((a:any)=>String(a.job)===String(session.job)).sort((a:any,b:any)=>Number(b.assignedAt||0)-Number(a.assignedAt||0))[0] || null;
    if(session.end!=null){
      if(type==="PAUSE"&&session.paused===true) status="Paused";
      else if((type==="FINISH"||type==="STOP_ID001")&&session.finished===true) status="Available";
      else return {ok:false,code:"employee_time_session_closed"};
    }else if(type==="PAUSE"){
      if(String(session.job)==="ID001") return {ok:false,code:"employee_time_id001_pause_forbidden"};
      session.end=serverNow;session.paused=true;session.finished=false;session.pauseReason=String(body?.reason||"").trim().slice(0,240);
      session.serverPausedAt=serverNow;session.serverAuthoritative=true;
      status="Paused";next.lastActions[emp]={text:"Paused "+String(session.job),at:serverNow};
    }else{
      if(type==="STOP_ID001"&&String(session.job)!=="ID001") return {ok:false,code:"employee_time_not_id001"};
      session.end=serverNow;session.finished=true;session.paused=false;session.serverFinishedAt=serverNow;session.serverAuthoritative=true;
      if(assignment){assignment.completed=true;assignment.completedAt=serverNow;assignment.cancelled=false}
      if(String(session.job)!=="ID001"){
        const related=next.assign.filter((a:any)=>a&&!a.cancelled&&String(a.job)===String(session.job));
        const done=related.length>0&&related.every((a:any)=>a.completed===true);
        const j=next.jobs.find((j:any)=>j&&String(j.no)===String(session.job));
        if(j){j.status=done?"Completed":"Open";if(done)j.completedAt=Math.max(...related.map((a:any)=>Number(a.completedAt||0)),serverNow);else delete j.completedAt}
      }
      status="Available";next.lastActions[emp]={text:(String(session.job)==="ID001"?"Stopped ":"Finished ")+String(session.job),at:serverNow};
    }
  }

  const audit={
    id:actionId,type,emp,job:String(session?.job||requestedJob||""),assignmentId:String(assignment?.id||session?.assignmentId||requestedAssignment||""),
    sessionId:String(session?.id||requestedSession||""),clientAt:Number(body?.client_time||0)||null,serverAt:serverNow,status,
    confirmed:true,deviceId:String(body?.device_id||"").slice(0,160),
    ...(closedSessions.length?{autoStoppedSessionIds:closedSessions.map((s:any)=>String(s.id)),autoStoppedAssignmentIds:closedAssignments.map((a:any)=>String(a.id))}:{})
  };
  next.employeeTimeActionAudit.push(audit);
  if(next.employeeTimeActionAudit.length>5000)next.employeeTimeActionAudit=next.employeeTimeActionAudit.slice(-5000);
  return {ok:true,data:next,audit,status,session,assignment,closedSessions,closedAssignments};
}

const key=v=>String(v??'').trim().toUpperCase();
const references=new Set(['job','jobCard','job_card','job_no','jobNo','jobCardNo','job_card_no','jobNumber','job_number','preliminaryLinkedJob','preliminarySourceJob','sourceJob','source_job','previousJob','nextJob','previous_job','next_job']);
const dictionaries=new Set(['paintCosting','managerReviews']);
function jobNumberCodec(rows=[]){
 const input=new Map(),output=new Map();
 for(const r of rows){input.set(key(r.number),r.stable_job);output.set(key(r.stable_job),r.current_number);}
 const ref=(v,map)=>typeof v==='string'||typeof v==='number'?(map.get(key(v))??v):v;
 function walk(v,map,parent=''){
  if(Array.isArray(v))return v.map(x=>walk(x,map,parent));
  if(!v||typeof v!=='object')return v;
  const jobObject=['jobs','job','expectedJob','linked_job'].includes(parent)||('no' in v&&['jobType','make','reg','receptionNo'].some(k=>k in v));
  return Object.fromEntries(Object.entries(v).map(([k,value])=>[
   dictionaries.has(parent)?String(ref(k,map)):k,
   k==='jobCards'&&Array.isArray(value)&&'invoiceId' in v&&'materialId' in v?value.map(number=>ref(number,map)):
   references.has(k)||k==='no'&&jobObject||k==='number'&&parent==='manualJobCard'||['entityId','entity_id'].includes(k)&&/^JOB_/.test(String(v.eventType||v.event_type||''))?walk(ref(value,map),map,k):walk(value,map,k)
  ]));
 }
 return {
  toInternal:value=>walk(value,input),toPublic:value=>walk(value,output),
  // Search/cursor identifiers are not free text fields in stored records.
  internalNumber:value=>ref(value,input),publicNumber:value=>ref(value,output)
 };
}
Deno.serve(async (req:Request)=>{
let numberCodec:any=null;
const reply=(body:unknown,status=200)=>baseReply(numberCodec?numberCodec.toPublic(body):body,status);
if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
if(req.method!=="POST")return reply({ok:false,code:"method"},405);
if(!allowedApiKey(req))return reply({ok:false,code:"bad_api_key"},401);
const token=req.headers.get("x-zukait-session")||"";
if(!token)return reply({ok:false,code:"invalid_session"},401);
try{
let body=await req.json();
const user=await sessionUser(token);
if(!user)return reply({ok:false,code:"invalid_session"},401);
if(user._jobNumbers?.length){numberCodec=jobNumberCodec(user._jobNumbers);body=numberCodec.toInternal(body);}
const action=String(body?.action||"");
    if (action === "qa_employee_time_start_probe") {
      if (Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") !== "https://omqgkqknbdcnotabffek.supabase.co" ||
          Deno.env.get("ZUKAIT_QA_ATOMIC_START_PROBE_ENABLED") !== "true") {
        return reply({ok:false,code:"qa_timer_probe_disabled"},404);
      }
      if (String(user.role)!=="Employee") return reply({ok:false,code:"employee_time_forbidden"},403);
      if (String(body.event_type||"").toUpperCase()!=="START") return reply({ok:false,code:"employee_time_action_invalid"},409);
      const {data:state,error:readError}=await admin.rpc("qa_timer_read_compatible");
      if(readError)throw readError;
      const validated:any=employeeTimeTransition(state,user,body,Date.now());
      if(!validated.ok)return reply({ok:false,code:validated.code},409);
      if(validated.duplicate)return reply({ok:true,probe_only:true,saved:false,duplicate:true,audit:validated.audit});
      const session=validated.session, assignment=validated.assignment;
      if(!session||!assignment||(state.sessions||[]).some((s:any)=>String(s.id)===String(session.id))) {
        return reply({ok:false,code:"qa_timer_probe_unsupported_transition"},409);
      }
      const expected=(state.assign||[]).find((a:any)=>String(a.id)===String(assignment.id)&&String(a.emp)===String(user.id));
      if(!expected)return reply({ok:false,code:"employee_time_assignment_not_open"},409);
      const audit=validated.audit;
      const {data:probe,error:writeError}=await admin.rpc("qa_timer_start_id001_validated_probe",{
        p_emp:String(user.id),p_job:String(session.job),p_assignment:String(assignment.id),p_session:String(session.id),
        p_request:String(audit.id),p_expected_assignment:expected,
        p_expected_open_sessions:(state.sessions||[]).filter((s:any)=>String(s.emp)===String(user.id)&&s.end==null&&!s.cancelled),
        p_expected_idle_assignments:(state.assign||[]).filter((a:any)=>String(a.emp)===String(user.id)&&String(a.job)==="ID001"&&!a.cancelled),
        p_client_at:audit.clientAt,p_device_id:audit.deviceId
      });
      if(writeError){
        if(["stale_assignment","stale_snapshot","stale_waiting_records","assignment_not_open","employee_time_already_active","employee_time_session_id_conflict","request_conflict","waiting_start_in_future"].includes(writeError.message))return reply({ok:false,code:writeError.message},409);
        throw writeError;
      }
      if(probe?.rolled_back!==true)return reply({ok:false,code:"qa_timer_probe_invalid_response"},503);
      return reply({ok:true,probe_only:true,saved:false,rolled_back:true,audit:probe.audit,session:probe.session,closed_sessions:probe.closed_sessions,closed_assignments:probe.closed_assignments});
    }

return reply({ok:false,code:"unknown_action"},400);
}catch(e){console.error(e);return reply({ok:false,code:"server_error"},500);}
});
