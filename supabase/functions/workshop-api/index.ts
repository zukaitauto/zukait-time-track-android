import {readyWhatsappApi,attachWhatsappStatus,validWhatsappRequest} from "./extensions/ready_whatsapp_api.js";
import { jobEditAuditPage, withServerJobEditAudit } from "./extensions/job_edit_archive.js";
import { materialWorkshopFields, readMaterialWorkshop } from "./extensions/material_workshop_read.js";
import { allocationSections, timerSections, workshopTimeRows } from "./extensions/workshop_time_rows.js";
import { paintingActualApi } from "./extensions/painting_actual_api.js";
// Preserve production Vehicle Master activation and explicit emergency disable; retain QA opt-in.
const vehicleIndexLiveEnabled=(name:string)=>Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "")==="https://pjknotnjkufadqavcmii.supabase.co"?Deno.env.get(name)!=="false":Deno.env.get(name)==="true";
import { sharedWorkshopSections } from "./extensions/shared_workshop_sections.js";
import { preserveMaterialNilAuthority, planMaterialNil } from "./extensions/material_nil_policy.js";
import { employeeTimeSections } from "./extensions/employee_time_sections.js";
import { saveWorkshopJobNotes } from "./workshop_job_notes_editor.mjs";
import { invoicePriceReconcileApi } from "./extensions/invoice_price_reconcile_api.js";
import { invoicePriceApplyApi } from "./extensions/invoice_price_apply_api.js";
import { consumablesStockApi, isStockWriteFrozen } from "./extensions/consumables_stock_api.js";
import { stockMasterApi } from "./extensions/stock_master_api.js";
import { vehicleIndexApprovalApi } from "./extensions/vehicle_index_approval_api.js";
import { vehicleIndexReadApi } from "./extensions/vehicle_index_read_api.js";
import { vehicleIndexIntakeQueueApi } from "./extensions/vehicle_index_intake_queue_api.js";
import { captureCommittedVehicleIntake, receptionIntakeRecords, mechanicalIntakeRecords, newSavedJobs } from "./extensions/vehicle_index_intake.js";
import {vehicleMovement} from './vehicle_movement_rules.js';
import { createDatabaseFetch } from './database_fetch.js';
import {billRoute} from './accountant/extensions/bill_route.js';
import { mechanicalRoute, mechanicalLegacyDeliveryCheck } from "./extensions/mechanical_route.js";
import { mechanicalTimeApi } from './extensions/mechanical_time_api.js';
import { mechanicalSectionApi } from './extensions/mechanical_section_api.js';
import { mechanicalInspectionBoundary } from './extensions/mechanical_inspection_boundary.js';
import { createMechanicalInspectionSessionVerifier } from './extensions/mechanical_inspection_session.js';
import { createMechanicalInspectionStorage } from './extensions/mechanical_inspection_storage.js';
import { subletTransition } from './sublet_rules.js';
import {accountantApi,accountantError} from './accountant/api.js';
import {insuranceProjection,insuranceLpoTransition} from './insurance_management_rules.js';
import { jobEditTransition, jobEditProjection,jobViewProjection,jobViewWithIntakeDescription, preserveJobEditAuthority, optionalJobAmount, staffFullEditAllowed, jobFieldEditBaseline } from "./job_edit_rules.js";
import { jobCancellationTransition } from "./job_cancellation_rules.js";
import { preserveJobTypeAuthority } from "./job_type_authority.js";
import "./paint_order_rules.js";
const paintOrderRules = (globalThis as any).zukaitPaintOrderRules;
import { qcTransition, preserveQcAuthority } from "./qc_delivery_rules.js";
import { saveTargetedQc } from "./extensions/qc_targeted_save.js";
import { timeManagementTransition } from "./time_management_rules.js";
import { receptionistDeliveryList, receptionistDeliveryRow, receptionistDeliveryTransition } from "./receptionist_delivery_rules.js";
import { receptionDashboardProjection, receptionPromiseTransition, preserveReceptionPromiseAuthority } from "./reception_dashboard_rules.js";

// This handler uses standard Deno globals. Avoid a runtime network import of
// declaration-only editor types, which can block otherwise unchanged deployments.
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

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

// Receptionist is a separate, restricted role. Never route it through shared
// state, financial, time, parts or Supervisor APIs, including direct requests.
function receptionistRequestAllowed(action: string, body: any) {
  if(action==="reception_ready_whatsapp_read"||action==="reception_ready_whatsapp_confirm")return validWhatsappRequest(body);
  if(action==='job_number_available')return Object.keys(body).every(k=>['action','number'].includes(k));
  if(action==='reception_vehicle_movement')return Object.keys(body).every(k=>['action','request_id','job_card','location','expected_location','movement_date','reason'].includes(k));
  if (action === "vehicle_lookup") return Object.keys(body).every(k => ["action","registration"].includes(k));
  if (action === "vehicle_master_candidates") return Object.keys(body).every(k => ["action","registration"].includes(k));
  if (action === "vehicle_model_index") return Object.keys(body).every(k => ["action","kind","make","model","from","to","list","page"].includes(k));
  if (action === "vehicle_master_search") return Object.keys(body).every(k => ["action","registration","page"].includes(k));
  if (action === "vehicle_master_profile") return Object.keys(body).every(k => ["action","registration","vehicle_id"].includes(k));
  if (action === "customer_master_search") return Object.keys(body).every(k => ["action","source","query","page"].includes(k));
  if (action === "vehicle_master_history") return Object.keys(body).every(k => ["action","vehicle_id","section","page"].includes(k));
  if (action === "customer_profile_search") return Object.keys(body).every(k => ["action","query","page"].includes(k));
  if (action === "vehicle_master_verify") return Object.keys(body).every(k => ["action","registration","vehicle_id","vin"].includes(k));
  if (action === "vehicle_master_direct_job_role") return Object.keys(body).every(k => ["action","request_id","customer_role"].includes(k));
  if (action === "vehicle_master_customer_role") return Object.keys(body).every(k => ["action","rc_no","customer_role"].includes(k));
  if(action==='estimate_delete_draft')return Object.keys(body).every(k=>['action','estimate_id','request_id','reception_no'].includes(k));
  if(action==='reception_estimate')return Object.keys(body).every(k=>['action','command'].includes(k))&&['GET','ALLOCATE','SAVE'].includes(body.command?.operation);
  if (action === "job_card_edit") return ["GET","EDIT","PRE_DELIVERY_FULL_EDIT"].includes(body.operation) && Object.keys(body).every(k => ["action","operation","jobCard","patch","reason","expectedEditRevision"].includes(k));
  if (action === "receptionist_delivery_list") return Object.keys(body).every(k => k === "action");
  if (action === "reception_dashboard") return Object.keys(body).every(k =>
    ["action","section","search","month","from","to","page","missing_only","dated_only","checklist_status","company_filter"].includes(k));
  if (action === "receptionist_deliver") return body?.operation === "DELIVER" && Object.keys(body).every(k =>
    ["action", "operation", "jobCard", "expectedQcRevision", "expectedVehicleIdentity", "request_id"].includes(k));
  return action === "reception" &&
    ["CAPABILITIES", "MASTER", "LIST", "GET", "CREATE", "EDIT", "MOVE", "CREATE_JOB", "CREATE_DIRECT_JOB", "CREATE_EXTERNAL_JOB", "SET_CTL", "SET_NOT_REPAIRED", "RELEASE_CTL", "SET_APPROVED", "CREATE_CHECKLIST_JOB", "LINK_EXISTING_JOB", "CORRECT_EXISTING_JOB_LINK", "UNLINK_EXISTING_JOB"]
      .includes(body?.command?.operation);
}

function receptionistProjection(data: any) {
  const pick = (value: any, fields: string[]) => Object.fromEntries(
    fields.filter(k => value && Object.hasOwn(value, k)).map(k => [k, value[k]])
  );
  const record = (value: any) => {
    const result = pick(value, ["rc_no", "sequence_no", "insurance_id", "insurance_company",
      "location", "outcome", "approval_status", "job_card", "revision", "received_at",
      "created_by", "updated_at", "updated_by", "closed_at", "can_edit", "job_type", "credit_account", "repair_status", "repair_notes", "released_date", "release_remark"]);
    result.details = pick(value?.details, ["make", "model", "customer", "contact",
      "registration", "year", "vin", "odometer", "odometer_unit", "claim", "damage",
      "other_accessories", "warnings", "remarks", "tools", "fuel"]);
    return result;
  };
  const result: any = pick(data, ["ok", "duplicate", "management_v1", "job_card", "server_revision"]);
  if (Object.hasOwn(data || {}, "allowed")) {
    result.allowed = data.allowed === true;
    result.manager = false;
  }
  if (Array.isArray(data?.companies)) result.companies = data.companies.map((c: any) => pick(c, ["id", "name", "active"]));
  if (Array.isArray(data?.rows)) result.rows = data.rows.map(record);
  if (data?.record) result.record = record(data.record);
  if (Array.isArray(data?.movements)) result.movements = data.movements.map((m: any) => pick(m,
    ["id", "rc_no", "from_location", "to_location", "occurred_at", "recorded_at", "actor_id", "reason", "expected_return_date"]));
  // Audit snapshots may include quotations, approved amounts and parts. Return
  // only Reception action metadata; never forward entire nested module records.
  if (Array.isArray(data?.audit)) result.audit = data.audit
    .filter((a: any) => ["CREATE", "EDIT", "MOVE", "CREATE_JOB", "CREATE_DIRECT_JOB", "CREATE_EXTERNAL_JOB"].includes(a?.operation))
    .map((a: any) => pick(a, ["id", "rc_no", "operation", "actor_id", "at", "reason"]));
  if (data?.insurance) result.insurance = {can_prepare: false, can_revoke: false,
    approval_valid: data.insurance.approval_valid === true};
  if (data?.job_creation) result.job_creation = {can_create: data.job_creation.can_create === true};
  if (data?.external_approval) result.external_approval = {valid:data.external_approval.valid === true, can_record:false};
  return result;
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
    .select("user_id,revoked_at,last_seen_at,job_identity:workshop_session_job_identity(epoch,enabled,directory),staff_credentials!staff_sessions_user_id_fkey(user_id,display_name,role,department,active,must_change)")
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
  const identity=Array.isArray(session.job_identity)?session.job_identity[0]:session.job_identity;
  const numberRows=identity?.directory||session.job_numbers||[];
  Object.defineProperty(authenticatedUser,"_jobNumbers",{value:numberRows,enumerable:false});
  Object.defineProperty(authenticatedUser,"_jobIdentity",{value:identity||null,enumerable:false});
  return authenticatedUser;
}
function same(a: any, b: any) {
  // JSON object field order is not business data; JSONB and clients reorder keys.
  // Arrays remain ordered and scalar types, missing fields and null stay distinct.
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value: any, index: any) => same(value, b[index]));
  }
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && same(a[key], b[key]));
}
function mapById(arr: any[]) {
  const m = new Map<string, any>();
  for (const x of arr || []) if (x && x.id != null) m.set(String(x.id), x);
  return m;
}
function immutableSame(a: any, b: any, keys: string[]) {
  return keys.every(k => same(a?.[k], b?.[k]));
}
function validateEmployeeChange(emp: string, oldData: any, newData: any) {
  if (!oldData || !newData) return false;
  const allowed = new Set(["sessions","assign","requests","lastActions","systemNotifications","notifications","overtimeNotices","leaves","leaveAudit","offlineActionLog"]);
  const allKeys = new Set([...Object.keys(oldData), ...Object.keys(newData)]);
  for (const k of allKeys) {
    if (k === "jobs") continue;
    if (!allowed.has(k) && !same(oldData[k], newData[k])) return false;
  }

  // Employees never receive general Job Card edit permission. Legacy Finish may
  // only project assignment completion into that same JC's status/completedAt.
  const oldJ = new Map((oldData.jobs || []).map((j:any)=>[String(j?.no||""),j]));
  const newJ = new Map((newData.jobs || []).map((j:any)=>[String(j?.no||""),j]));
  if (oldJ.size !== newJ.size) return false;
  for (const [no,before] of oldJ) {
    const after:any = newJ.get(no); if (!after) return false;
    const strip=(j:any)=>{const x=cloneValue(j)||{};delete x.status;delete x.completedAt;return x};
    if (!same(strip(before),strip(after))) return false;
    if (same(before,after)) continue;
    const assignments=(newData.assign||[]).filter((a:any)=>!a?.cancelled&&String(a?.job||"")===no);
    const mine=assignments.some((a:any)=>String(a?.emp||"")===String(emp)&&a?.completed===true);
    if (!mine || !assignments.length) return false;
    const done=assignments.every((a:any)=>a?.completed===true);
    const expectedStatus=done?"Completed":"Open";
    if (String(after?.status||"")!==expectedStatus) return false;
    if (done) {
      const expectedAt=Math.max(...assignments.map((a:any)=>Number(a?.completedAt)||0));
      if (!(expectedAt>0) || Number(after?.completedAt||0)!==expectedAt) return false;
    } else if (after?.completedAt !== undefined && after?.completedAt !== null) return false;
  }

  const oldA = mapById(oldData.assign || []);
  const newA = mapById(newData.assign || []);
  if (oldA.size !== newA.size) return false;
  for (const [id, before] of oldA) {
    const after = newA.get(id);
    if (!after) return false;
    if (before.emp !== emp) {
      if (!same(before, after)) return false;
    } else {
      if (!immutableSame(before, after, [
        "id","job","emp","suggested","rework","assignedBy","assignedAt",
        "mistakeEmp","repeatReason","repeatSameEmployee","cancelled"
      ])) return false;
    }
  }

  const oldS = mapById(oldData.sessions || []);
  const newS = mapById(newData.sessions || []);
  for (const [id, before] of oldS) {
    const after = newS.get(id);
    if (!after) return false;
    if (before.emp !== emp) {
      if (!same(before, after)) return false;
    } else if (!immutableSame(before, after, ["id","emp","job","assignmentId","start"])) {
      return false;
    }
  }
  for (const [id, after] of newS) {
    if (!oldS.has(id) && after.emp !== emp) return false;
  }

  const oldR = mapById(oldData.requests || []);
  const newR = mapById(newData.requests || []);
  for (const [id, before] of oldR) {
    const after = newR.get(id);
    if (!after || !same(before, after)) return false;
  }
  for (const [id, after] of newR) {
    if (!oldR.has(id) && after.emp !== emp) return false;
  }

  const oldL = mapById(oldData.leaves || []);
  const newL = mapById(newData.leaves || []);
  for (const [id, before] of oldL) { const after = newL.get(id); if (!after || !same(before, after)) return false; }
  for (const [id, after] of newL) { if (!oldL.has(id) && (after.emp !== emp || after.by !== emp || after.cancelled === true)) return false; }
  const oldLA = mapById(oldData.leaveAudit || []);
  const newLA = mapById(newData.leaveAudit || []);
  for (const [id, before] of oldLA) { const after = newLA.get(id); if (!after || !same(before, after)) return false; }
  for (const [id, after] of newLA) { if (!oldLA.has(id) && (after.by !== emp || after.action !== "ADD")) return false; }

  const oldLast = oldData.lastActions || {};
  const newLast = newData.lastActions || {};
  for (const k of new Set([...Object.keys(oldLast), ...Object.keys(newLast)])) {
    if (k !== emp && !same(oldLast[k], newLast[k])) return false;
  }

  // Offline action records are append-only evidence used to replay an employee's
  // own Start/Pause/Finish after connectivity returns. Never let an employee
  // alter or remove another device's existing audit rows.
  const oldOffline = mapById(oldData.offlineActionLog || []);
  const newOffline = mapById(newData.offlineActionLog || []);
  for (const [id, before] of oldOffline) {
    const after = newOffline.get(id);
    if (!after || !same(before, after)) return false;
  }
  for (const [id, after] of newOffline) {
    if (oldOffline.has(id)) continue;
    if (String(after?.emp || "") !== String(emp)) return false;
    if (!["START","PAUSE","FINISH","STOP_ID001"].includes(String(after?.type || ""))) return false;
  }
  return true;
}


function cloneValue<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value));
}


// Full-state clients cannot undo a server-confirmed Manager correction or cancellation.
function preserveManagerTimeAuthority(candidate: any, current: any): any {
  for (const key of ['sessions','assign'] as const) {
    const rows = Array.isArray(candidate[key]) ? candidate[key] : [];
    for (const row of current[key] || []) {
      if (!(key === 'sessions' ? row.managerTimeRevision || row.managerTimeUpdatedAt : (row.managerTimeCancellation && row.cancelled) || (row.managerTimeCompletion && row.completed))) continue;
      const i = rows.findIndex((x:any) => String(x?.id) === String(row.id));
      if (i < 0) rows.push(cloneValue(row));
      else rows[i] = cloneValue(row);
    }
    if(key==='assign') {
      for(const row of current.assign||[]) {
        if(!row?.serverAllocation) continue;
        const index=rows.findIndex((entry:any)=>String(entry?.id)===String(row.id));
        if(index<0) rows.push(cloneValue(row));
        else if(Number(rows[index].timeManagementRevision||0)<Number(row.timeManagementRevision||0)) rows[index]=cloneValue(row);
      }
    }
    candidate[key] = rows;
  }
  const audited = new Set((current.additionalActions || []).filter((x:any)=>x.managerTime).map((x:any)=>x.id));
  for (const row of current.corrections || []) if (row.command?.operation === 'CORRECT_SESSION') audited.add(row.id);
  for (const key of ['additionalActions','corrections','cancelledAssignments','suggestedEdits','reopenLogs'] as const) {
    const rows = Array.isArray(candidate[key]) ? candidate[key] : [];
    for (const row of current[key] || []) {
      if (!audited.has(row.id)) continue;
      const i = rows.findIndex((x:any)=>x?.id === row.id);
      if (i < 0) rows.push(cloneValue(row)); else rows[i] = cloneValue(row);
    }
    candidate[key] = rows;
  }
  return candidate;
}

function preserveAuthoritativeReopens(candidate: any, current: any): any {
  const serverAssignments=new Map((current?.assign||[]).filter((a:any)=>a?.id).map((a:any)=>[String(a.id),a]));
  candidate.assign=(candidate?.assign||[]).map((a:any)=>{
    const server:any=serverAssignments.get(String(a?.id||""));
    if(!server)return a;
    const serverRev=Number(server.timeManagementRevision||0),clientRev=Number(a.timeManagementRevision||0);
    const serverReopenAt=Number(server.lastReopenedAt||0),clientReopenAt=Number(a.lastReopenedAt||0);
    if((serverRev>clientRev||serverReopenAt>clientReopenAt)&&server.completed===false){
      return cloneValue(server);
    }
    return a;
  });
  return candidate;
}


// A delayed legacy client must not reopen work that another device already paused.
// Only synthetic overtime sessions absent from the current server snapshot are removed.
function preserveClosedSessions(candidate: any, current: any): any {
  const closed = new Map((current?.sessions || []).filter((s: any) => Number(s?.end || 0) > 0).map((s: any) => [String(s.id),s]));
  const completedIdle = new Map((current?.assign || []).filter((a: any)=>a&&a.job==="ID001"&&a.completed).map((a: any)=>[String(a.id),a]));
  for(const a of candidate?.assign || []){
    const done: any=completedIdle.get(String(a?.id||""));
    if(done&&a.job==="ID001"){a.completed=true;a.completedAt=done.completedAt;}
  }
  candidate.sessions = (candidate?.sessions || []).map((s: any) => {
    const authoritative: any = closed.get(String(s?.id || ""));
    // A stale device can also hold an earlier end value. Once the server has
    // closed this session, its terminal fields remain authoritative; a real
    // restart must create a new session ID.
    return authoritative
      ? {...s,end:authoritative.end,paused:authoritative.paused,autoPausedAt:authoritative.autoPausedAt,
         pauseReason:authoritative.pauseReason,closeReason:authoritative.closeReason,
         ...Object.fromEntries(["finished","serverFinishedAt","serverAuthoritative","autoStopped","autoStoppedAt","autoStopReason","autoStoppedForNormalWork"].filter(k=>k in authoritative).map(k=>[k,authoritative[k]]))}
      : s;
  });
  // The earlier completed-assignment filter may remove a stale open copy.
  // Keep its already-closed ID001 history rather than dropping that session.
  const retained=new Set(candidate.sessions.map((s: any)=>String(s?.id||"")));
  for(const [id,session] of closed){
    const saved: any=session;
    if(saved.job==="ID001"&&!retained.has(id))candidate.sessions.push({...saved});
  }
  return candidate;
}

function reconcileAutoOvertime(candidate: any, current: any): any {
  const serverIds = new Set((current?.sessions || []).map((s: any) => String(s?.id || "")));
  const paused = [...(candidate?.sessions || []),...(current?.sessions || [])]
    .filter((s: any) => s?.paused === true && Number(s?.end || 0) > 0);
  const explicitResumes = (candidate?.sessions || []).filter((s: any) =>
    s && !s.autoOvertime && Number(s.start || 0) > 0);
  candidate.sessions = (candidate?.sessions || []).filter((s: any) => {
    if (!s?.autoOvertime || s?.end) return true;
    const start = Number(s.start || 0);
    // Older clients synthesize overtime without asking the employee, even on Cancel.
    // Keep the original duty session closed and paused; a deliberate Start creates
    // a separate, non-synthetic session when work actually continues.
    if (!serverIds.has(String(s.id || "")) && !s.overtimeApprovedAt) {
      const source = (candidate.sessions || []).find((p: any) =>
        p && String(p.id) !== String(s.id) &&
        String(p.emp) === String(s.emp) &&
        String(p.assignmentId || p.job) === String(s.assignmentId || s.job) &&
        Number(p.start || 0) < start &&
        Number(p.end || 0) === start);
      if (source) {
        source.paused = true;
        source.autoPausedAt = start;
        source.autoPauseReason = "Duty ended; employee must explicitly restart to work overtime";
      }
      return false;
    }
    const pause = paused.find((p: any) =>
      String(p.id) !== String(s.id) &&
      String(p.emp) === String(s.emp) &&
      String(p.assignmentId || p.job) === String(s.assignmentId || s.job) &&
      Number(p.start || 0) < start &&
      !explicitResumes.some((resume: any) =>
        String(resume.id) !== String(p.id) &&
        String(resume.emp) === String(s.emp) &&
        String(resume.assignmentId || resume.job) === String(s.assignmentId || s.job) &&
        Number(resume.start || 0) >= Number(p.end || 0) &&
        Number(resume.start || 0) <= start)
    );
    if (!pause) return true;
    if (!serverIds.has(String(s.id || ""))) return false;
    s.end = Math.max(start, Number(pause.end));
    s.paused = true;
    s.closeReason = "PAUSE_OVERRIDES_AUTO_OVERTIME";
    return true;
  });
  return candidate;
}

// Consumables is a nested append/correct/void domain. A stale full-state client
// may legitimately lack the module or carry older/empty arrays while saving an
// unrelated workshop action. Preserve every server record by ID; incoming rows
// with the same ID still win so Manager corrections/void flags remain valid.
function preserveConsumablesHistory(candidate: any, current: any): any {
  const existing = current?.consumables;
  if (!existing || typeof existing !== "object") return candidate;
  const incoming = candidate?.consumables && typeof candidate.consumables === "object"
    ? candidate.consumables : {};
  for (const key of ["materials","brands","prices","issues","actuals","audit"] as const) {
    const nextRows = Array.isArray(incoming?.[key]) ? incoming[key] : [];
    const serverRows = Array.isArray(existing?.[key]) ? existing[key] : [];
    const identity = (row:any) => row?.id ? "id:"+String(row.id) : "json:"+JSON.stringify(row);
    const byId = new Map(nextRows.map((row:any,index:number)=>[identity(row),index]));
    for (const row of serverRows) {
      const id = identity(row);
      if (!byId.has(id)) {
        byId.set(id,nextRows.length); nextRows.push(cloneValue(row)); continue;
      }
      if (!["issues","actuals","prices"].includes(key)) continue;
      const idx=byId.get(id)!;
      const incomingRow:any=nextRows[idx]||{};
      const serverCorrected=Number(row?.correctedAt||0),incomingCorrected=Number(incomingRow?.correctedAt||0);
      if (row?.voided || serverCorrected>incomingCorrected) nextRows[idx]=cloneValue(row);
    }
    if (nextRows.length || serverRows.length || Array.isArray(incoming?.[key])) incoming[key] = nextRows;
  }
  // Server-owned material aliases prevent outdated workshop clients resurrecting retired material IDs.
  const aliases = existing?.materialAliases && typeof existing.materialAliases === "object"
    ? existing.materialAliases : {};
  if (Object.keys(aliases).length) {
    const canonical = (id:any) => String(aliases[String(id||"")]||id||"");
    for (const key of ["issues","actuals","prices"] as const) {
      for (const row of incoming[key]||[]) {
        if (key==="prices") {
          if (row?.materialId) row.materialId=canonical(row.materialId);
        } else {
          for (const line of row?.lines||[]) {
            if (line?.materialId) line.materialId=canonical(line.materialId);
          }
        }
      }
    }
    incoming.materials=(incoming.materials||[]).filter((m:any)=>!aliases[String(m?.id||"")]);
  }
  incoming.materialAliases = cloneValue(aliases);
  incoming.schemaVersion = Math.max(Number(incoming.schemaVersion||0), Number(existing.schemaVersion||0), 1);
  candidate.consumables = incoming;
  return candidate;
}


// Compatibility for queued price recalculations from older clients. Accept only
// a new, exact after-image audit attributed to the authenticated Manager. Never
// infer authorship from role labels or rewrite an existing audit/financial value.
function consumablesRepriceEvidence(candidate,current,after,user) {
  if(!user?.id || String(after?.priceRecalculatedBy||'')!==String(user.id) || !(Number(after?.priceRecalculatedAt)>0)) return null;
  const oldIds=new Set((current?.consumables?.audit||[]).map((x:any)=>String(x?.id||'')));
  return (candidate?.consumables?.audit||[]).find((x:any)=>x?.id&&!oldIds.has(String(x.id))&&
    x.type==='ACTUAL_PRICE_RECALCULATED'&&String(x.entityId)===String(after.id)&&
    String(x.by||'')===String(user.id)&&Number(x.at)>=Number(after.priceRecalculatedAt)&&
    String(x.reason||'').trim()&&same(x.after,after))||null;
}
function validateInvoicePriceAuthority(candidate,current) {
  const previous=current?.consumables||{},next=candidate?.consumables||{};
  const invoiceEvent=(row:any)=>['INVOICE_PRICE_APPLIED','INVOICE_PRICE_RECONCILED','INVOICE_PRICE_REVERSED','INVOICE_PRICE_SOURCE_DETACHED'].includes(row?.type);
  const oldEvents=new Map((previous.audit||[]).filter(invoiceEvent).map((a:any)=>[String(a.id),a]));
  const newEvents=new Map((next.audit||[]).filter(invoiceEvent).map((a:any)=>[String(a.id),a]));
  if(oldEvents.size!==newEvents.size)return 'invoice_price_audit_server_owned';
  for(const [id,row] of oldEvents)if(!same(row,newEvents.get(id)))return 'invoice_price_audit_server_owned';
  const reconciled=new Set((previous.audit||[]).filter((a:any)=>a.type==='INVOICE_PRICE_RECONCILED').map((a:any)=>a.applicationRequestId));
  const owned=new Set<string>();
  for(const a of previous.audit||[])if(a.type==='INVOICE_PRICE_APPLIED'&&!reconciled.has(a.requestId))
    for(const c of a.receipt?.changes||[])owned.add(String(c.priceId));
  const oldPrices=new Map((previous.prices||[]).map((p:any)=>[String(p.id),p]));
  const newPrices=new Map((next.prices||[]).map((p:any)=>[String(p.id),p]));
  for(const id of owned)if(!same(oldPrices.get(id),newPrices.get(id)))return 'invoice_price_owned';
  return null;
}
function validateConsumablesManagerCorrections(candidate,current,user) {
  const invoiceIssue=validateInvoicePriceAuthority(candidate,current);if(invoiceIssue)return invoiceIssue;
  const oldActuals=new Map((current?.consumables?.actuals||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
  const newActuals=new Map((candidate?.consumables?.actuals||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
  const stockQuantities=(row:any)=>(row?.lines||[]).map(({materialId,brandId,actualQuantity}:any)=>({materialId,brandId,actualQuantity}));
  for(const [id,after] of newActuals){
    if((after as any)?.stockReceipts&&!((oldActuals.get(id) as any)?.stockReceipts))return 'actual_stock_server_owned';
  }
  for(const [id,before] of oldActuals){
    const after:any=newActuals.get(id);
    if((before as any)?.stockReceipts&&(!after||!same((before as any).stockReceipts,after.stockReceipts)||
      !same(stockQuantities(before),stockQuantities(after))||(before as any).locked!==after.locked||
      (before as any).voided!==after.voided||(before as any).nilActual!==after.nilActual))return 'actual_stock_reconciliation_required';
    if(!after || same(before,after)) continue;
    const protectedChange=!same(before?.lines,after?.lines)||Number(before?.totalCost||0)!==Number(after?.totalCost||0)||before?.voided!==after?.voided;
    if(!protectedChange) continue;
    if(String(user?.role||'')!=='Manager') return 'manager_required_to_correct_final_consumables';
    const isVoid=!!after?.voided&&!before?.voided;
    const reprice=!isVoid?consumablesRepriceEvidence(candidate,current,after,user):null;
    const author=isVoid?after?.voidedBy:after?.correctedBy;
    const reason=isVoid?after?.voidReason:after?.correctionReason;
    if(!user?.id || (String(author||'')!==String(user.id)&&!reprice)) return 'consumables_correction_actor_invalid';
    if(!String(reason||reprice?.reason||'').trim()) return 'consumables_correction_reason_required';
  }
  const oldIssues=new Map((current?.consumables?.issues||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
  const newIssues=new Map((candidate?.consumables?.issues||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
  // Painting reservations and their workshop issue rows are one atomic authority.
  // Legacy state saves may retain these rows but must never create, replace or delete them.
  const stockPaintingIssue=(row:any)=>row?.department==='Painting';
  for(const [id,after] of newIssues){
    if(stockPaintingIssue(after)&&!stockPaintingIssue(oldIssues.get(id)))return 'painting_issue_stock_server_owned';
  }
  for(const [id,before] of oldIssues){
    if(stockPaintingIssue(before)&&!same(before,newIssues.get(id)))return 'painting_issue_atomic_mutation_required';
  }
  for(const [id,before] of oldIssues){
    const after:any=newIssues.get(id);
    if(!after || same(before,after)) continue;
    const protectedChange=!same(before?.lines,after?.lines)||String(before?.colourCode||'')!==String(after?.colourCode||'')||String(before?.mainPainterId||'')!==String(after?.mainPainterId||'')||String(before?.allottedSupervisorId||'')!==String(after?.allottedSupervisorId||'')||before?.voided!==after?.voided;
    if(!protectedChange) continue;
    if(String(user?.role||'')!=='Manager') return 'manager_required_to_correct_suggested_consumables';
    const isVoid=!!after?.voided&&!before?.voided;
    if(!user?.id || String((isVoid?after?.voidedBy:after?.correctedBy)||'')!==String(user.id)) return 'suggested_consumables_correction_actor_invalid';
    if(!String((isVoid?after?.voidReason:after?.correctionReason)||'').trim()) return 'suggested_consumables_correction_reason_required';
  }
  return null;
}

// Paint purchasing is also an append/correct/void domain. Older app builds did
// not know about paintPurchasing/paintCosting, so an unrelated stale full-state
// save must never erase a PO, received-price update, return, audit row or costing.
function preservePaintPurchasingHistory(candidate: any, current: any): any {
  const existing = current?.paintPurchasing;
  const incoming = candidate?.paintPurchasing && typeof candidate.paintPurchasing === "object"
    ? candidate.paintPurchasing : {};
  if (existing && typeof existing === "object") {
    for (const key of ["orders","audit"] as const) {
      const nextRows = Array.isArray(incoming?.[key]) ? incoming[key] : [];
      const serverRows = Array.isArray(existing?.[key]) ? existing[key] : [];
      const identity = (row:any) => row?.id ? "id:"+String(row.id) : "json:"+JSON.stringify(row);
      const byId = new Map(nextRows.map((row:any,index:number)=>[identity(row),index]));
      for (const row of serverRows) {
        const id=identity(row);
        if (!byId.has(id)) {
          byId.set(id,nextRows.length);
          nextRows.push(cloneValue(row));
          continue;
        }
        if (key !== "orders") continue;
        const idx=byId.get(id)!;
        const incomingRow:any=nextRows[idx] || {};
        const serverCorrected=Number(row?.correctedAt||0),incomingCorrected=Number(incomingRow?.correctedAt||0);
        if (row?.voided || serverCorrected>incomingCorrected) {
          nextRows[idx]=cloneValue(row);
        }
      }
      if (nextRows.length || serverRows.length || Array.isArray(incoming?.[key])) incoming[key]=nextRows;
    }
    incoming.schemaVersion=Math.max(Number(incoming.schemaVersion||0),Number(existing.schemaVersion||0),1);
    candidate.paintPurchasing=incoming;
  }
  const serverCost=current?.paintCosting && typeof current.paintCosting==="object" ? current.paintCosting : {};
  const incomingCost=candidate?.paintCosting && typeof candidate.paintCosting==="object" ? candidate.paintCosting : {};
  if (Object.keys(serverCost).length || Object.keys(incomingCost).length) {
    candidate.paintCosting={...cloneValue(serverCost),...cloneValue(incomingCost)};
  }
  return candidate;
}


function validatePaintManagerCorrections(candidate,current,user) {
  const oldOrders=new Map((current?.paintPurchasing?.orders||[]).filter((o:any)=>o?.id).map((o:any)=>[String(o.id),o]));
  const newOrders=new Map((candidate?.paintPurchasing?.orders||[]).filter((o:any)=>o?.id).map((o:any)=>[String(o.id),o]));
  for(const [id,before] of oldOrders){
    const after:any=newOrders.get(id);
    if(!after) continue;
    if(before?.voided!==true && after?.voided===true){
      if(String(user?.role||'')!=='Manager' || String(after?.cancelledBy||'')!==String(user?.id||'') || !String(after?.cancelReason||'').trim()) return 'manager_required_to_cancel_paint_po';
    }
    // A finalized receipt may be re-dated only by an authenticated Manager
    // who records an audited correction. Initial Supervisor receipt is unchanged.
    if (before?.receivedAt && !same(before.receivedAt,after?.receivedAt)) {
      const at=Number(after?.receivedAt)||(typeof after?.receivedAt==="string"?Date.parse(after.receivedAt):NaN);
      if (!Number.isFinite(at) || at<=0 || at>Date.now()+86400000) return 'paint_received_date_invalid';
      if (String(user?.role||'')!=="Manager" || String(after?.correctedBy||'')!==String(user?.id||'')
          || !String(after?.correctionReason||'').trim()
          || Number(after?.correctedAt||0)<=Number(before?.correctedAt||0)) return 'manager_required_to_correct_paint_received_date';
    }
    const oldReturns=new Map((before?.returns||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
    const newReturns=new Map((after?.returns||[]).filter((x:any)=>x?.id).map((x:any)=>[String(x.id),x]));
    for(const [rid,oldReturn] of oldReturns){
      const next:any=newReturns.get(rid);
      if(!next || same(oldReturn,next)) continue;
      if(String(user?.role||'')!=='Manager') return 'manager_required_to_edit_paint_return';
      if(next?.voided===true){
        if(String(next?.cancelledBy||'')!==String(user?.id||'') || !String(next?.cancelReason||'').trim()) return 'paint_return_cancel_reason_required';
      }else{
        if(String(next?.correctedBy||'')!==String(user?.id||'') || !String(next?.correctionReason||'').trim()) return 'paint_return_correction_reason_required';
      }
    }
  }
  return null;
}

// Derived cost projection follows staff authorization so unrelated employee saves stay valid.
function reconcilePaintOrderCosts(candidate: any): any {
  for (const no of new Set((candidate.paintPurchasing?.orders || []).map((o:any)=>String(o?.jobCard || "")).filter(Boolean))) {
    const cost=paintOrderRules.costForJob(candidate.paintPurchasing.orders,no);
    candidate.paintCosting=candidate.paintCosting || {};
    const job=(candidate.jobs || []).find((j:any)=>String(j.no)===no);
    if (!cost) {
      delete candidate.paintCosting[no];
      if(job) job.paintCost=0;
      continue;
    }
    candidate.paintCosting[no]={...cost,updatedAt:candidate.paintCosting[no]?.updatedAt || Date.now()};
    if(job) job.paintCost=cost.netPaintCost;
  }
  return candidate;
}

// A full-state client can carry an old snapshot while saving an unrelated change.
// Keep prior records unless a Manager records an explicit, reasoned Job Card deletion.
function preserveLeaveAuthority(candidate: any, current: any, user: any): any {
  const incoming = Array.isArray(candidate?.leaves) ? candidate.leaves : [];
  const currentRows = Array.isArray(current?.leaves) ? current.leaves : [];
  const byId = new Map(incoming.filter((x:any)=>x?.id!=null).map((x:any)=>[String(x.id),x]));
  for (const serverRow of currentRows) {
    if (!serverRow?.id) continue;
    const id=String(serverRow.id), proposed:any=byId.get(id);
    if (!proposed) {
      // Leave deletion is never a valid workflow action. Cancellation is explicit
      // and audited, so a stale full-state client cannot make a leave disappear.
      incoming.push(cloneValue(serverRow));byId.set(id,incoming[incoming.length-1]);continue;
    }
    // Only a Manager may alter an existing leave record. Everyone else keeps the
    // server-confirmed version; Manager edits/cancellations remain explicit.
    if (!same(proposed,serverRow) && String(user?.role||"")!=="Manager") {
      const i=incoming.indexOf(proposed);if(i>=0)incoming[i]=cloneValue(serverRow);byId.set(id,incoming[i]);
    }
  }
  candidate.leaves=incoming;
  const audit=Array.isArray(candidate?.leaveAudit)?candidate.leaveAudit:[];
  const seen=new Set(audit.map((x:any)=>String(x?.id||"")||JSON.stringify(x)));
  for(const row of Array.isArray(current?.leaveAudit)?current.leaveAudit:[]){
    const id=String(row?.id||"")||JSON.stringify(row);if(!seen.has(id)){audit.push(cloneValue(row));seen.add(id)}
  }
  candidate.leaveAudit=audit;
  return candidate;
}



function estimateDraftDeleteTransition(current:any,allocation:any,linked:boolean,user:any,body:any,at:number){
  if(!["Manager","Supervisor","Receptionist"].includes(String(user?.role)))return {ok:false,code:"estimate_delete_forbidden"};
  const id=String(body?.estimate_id||"").trim();
  if(!id||id.length>100||!String(body?.request_id||"").match(/^[a-f0-9-]{36}$/i))return {ok:false,code:"estimate_delete_invalid"};
  const next=cloneValue(current),rows=Array.isArray(next.estimates)?next.estimates:[];
  const quote=rows.find((e:any)=>String(e?.id)===id);
  const old=(next.estimateDraftDeletes||[]).find((e:any)=>String(e.estimateId)===id);
  const owner=quote?.createdBy||allocation?.created_by||old?.createdBy;
  if(user.role==="Receptionist"&&String(owner)!==String(user.id))return {ok:false,code:"estimate_delete_forbidden"};
  if(quote&&quote.status!=="Draft"||linked)return {ok:false,code:"estimate_saved_protected"};
  if(old)return {ok:true,duplicate:true,data:next,deleted_id:id};
  if(!quote&&!allocation)return {ok:false,code:"estimate_draft_not_found"};
  next.estimates=rows.filter((e:any)=>String(e?.id)!==id);
  const entry={estimateId:id,estimateNo:quote?.estimateNo||allocation?.estimate_no||"",createdBy:owner,receptionNo:quote?.receptionNo||String(body?.reception_no||""),deletedBy:user.id,deletedAt:at,requestId:body.request_id,original:quote||null};
  next.estimateDraftDeletes=[...(next.estimateDraftDeletes||[]),entry];
  next.estimateAudit=[...(next.estimateAudit||[]),{id:body.request_id,estimateId:id,estimateNo:entry.estimateNo,action:"DELETE_DRAFT",by:user.id,role:user.role,at}];
  return {ok:true,data:next,deleted_id:id};
}

function preserveEstimateHistory(candidate: any, current: any): any {
  const deleted=Array.isArray(current?.estimateDraftDeletes)?current.estimateDraftDeletes:[];
  const removed=new Set(deleted.map((e:any)=>String(e.estimateId)));
  candidate.estimateDraftDeletes=cloneValue(deleted);
  const incoming=(Array.isArray(candidate?.estimates)?candidate.estimates:[]).filter((e:any)=>!removed.has(String(e?.id)));
  const index=new Map(incoming.filter((e:any)=>e?.id).map((e:any)=>[String(e.id),e]));
  for(const saved of Array.isArray(current?.estimates)?current.estimates:[]){
    if(!saved?.id)continue;
    const proposed:any=index.get(String(saved.id));
    if(!proposed){incoming.push(cloneValue(saved));continue}
    if(Number(proposed.revision||0)<Number(saved.revision||0)||(saved.status==="Saved"&&proposed.status!=="Saved")){
      incoming[incoming.indexOf(proposed)]=cloneValue(saved);
    }
  }
  candidate.estimates=incoming;
  const audit=Array.isArray(candidate?.estimateAudit)?candidate.estimateAudit:[];
  const seen=new Set(audit.map((e:any)=>String(e?.id||"")||JSON.stringify(e)));
  for(const e of Array.isArray(current?.estimateAudit)?current.estimateAudit:[]){
    const id=String(e?.id||"")||JSON.stringify(e);if(!seen.has(id)){audit.push(cloneValue(e));seen.add(id)}
  }
  candidate.estimateAudit=audit;
  return candidate;
}

function preserveOperationalHistory(candidate: any, current: any, user: any): any {
  const earlier = new Set((current?.jobDeletes || []).map((x: any) => String(x?.job || "") + ":" + String(x?.deletedAt || "")));
  const deletedJobs = new Set((candidate?.jobDeletes || []).filter((x: any) =>
    user?.role === "Manager" && String(x?.deletedBy || "") === String(user?.id || "") &&
    String(x?.reason || "").trim() && !earlier.has(String(x?.job || "") + ":" + String(x?.deletedAt || ""))
  ).map((x: any) => String(x.job)));
  // An explicit Manager deletion wins even if another device edited the job
  // after the deleting device loaded its snapshot.
  if (deletedJobs.size) {
    for (const [key, job] of [["jobs", "no"], ["assign", "job"], ["sessions", "job"]] as const) {
      candidate[key] = (Array.isArray(candidate?.[key]) ? candidate[key] : [])
        .filter((record: any) => !deletedJobs.has(String(record?.[job] || "")));
    }
  }
  for (const [key, identity, job] of [
    ["jobs", "no", "no"], ["assign", "id", "job"], ["sessions", "id", "job"]
  ] as const) {
    const incoming = Array.isArray(candidate?.[key]) ? candidate[key] : [];
    const seen = new Set(incoming.map((x: any) => String(x?.[identity] || "")));
    for (const record of Array.isArray(current?.[key]) ? current[key] : []) {
      const id = String(record?.[identity] || "");
      if (id && !seen.has(id) && !deletedJobs.has(String(record?.[job] || ""))) {
        incoming.push(cloneValue(record));
        seen.add(id);
      }
    }
    candidate[key] = incoming;
  }
  // Audit entries are append-only. Some legacy audit arrays have no record ID,
  // so compare their full values when recovering them from a stale save.
  for (const key of ["dutyEndAudit", "jobVehicleEdits", "statusCorrections", "suggestedEdits", "jobEdits", "jobDeletes", "additionalActions", "employeeTimeActionAudit", "jobIdentityAudit"] as const) {
    const incoming = Array.isArray(candidate?.[key]) ? candidate[key] : [];
    // Preserve multiplicity: older audit arrays may contain identical but
    // independently recorded entries without IDs. A Set silently loses them.
    const remaining = new Map<string, number>();
    for (const record of incoming) {
      const id = JSON.stringify(record);
      remaining.set(id, (remaining.get(id) || 0) + 1);
    }
    for (const record of Array.isArray(current?.[key]) ? current[key] : []) {
      const identity = JSON.stringify(record);
      const count = remaining.get(identity) || 0;
      if (count > 0) remaining.set(identity, count - 1);
      else incoming.push(cloneValue(record));
    }
    if (incoming.length || Array.isArray(current?.[key])) candidate[key] = incoming;
  }
  // Legacy phones sometimes submit no notification collection (or an empty
  // collection) while saving an unrelated field. Keep the server's records
  // until an explicit, server-authorized notification lifecycle is implemented.
  // Deduplicate by ID where available; do not resurrect records absent on the
  // server from historical snapshots here.
  const incomingNotifications = Array.isArray(candidate?.systemNotifications) ? candidate.systemNotifications : [];
  const serverNotifications = Array.isArray(current?.systemNotifications) ? current.systemNotifications : [];
  const notificationIdentity = (record: any) => record?.id != null
    ? "id:" + String(record.id) : "json:" + JSON.stringify(record);
  const knownNotifications = new Set(incomingNotifications.map(notificationIdentity));
  for (const record of serverNotifications) {
    const key = notificationIdentity(record);
    if (!knownNotifications.has(key)) {
      incomingNotifications.push(cloneValue(record));
      knownNotifications.add(key);
    }
  }
  if (serverNotifications.length || Array.isArray(current?.systemNotifications)) {
    candidate.systemNotifications = incomingNotifications;
  }
  // A delivered JC is closed until the Manager's authenticated QC return command
  // commits. Old phones must not open assignments while the delivery is active.
  const deliveredCardIds = new Set((current?.jobs || [])
    .filter((j: any) => j?.delivered === true)
    .map((j: any) => String(j.no || "")));
  const knownAssignmentIds = new Set((current?.assign || []).map((a: any) => String(a?.id || "")));
  const knownSessionIds = new Set((current?.sessions || []).map((s: any) => String(s?.id || "")));
  candidate.assign = (candidate.assign || []).filter((a: any) =>
    !deliveredCardIds.has(String(a?.job || "")) || knownAssignmentIds.has(String(a?.id || "")));
  candidate.sessions = (candidate.sessions || []).filter((s: any) =>
    !deliveredCardIds.has(String(s?.job || "")) || knownSessionIds.has(String(s?.id || "")));
  const previousReopens = new Set((current?.reopenLogs || []).map((x: any) => String(x?.id || "")));
  const allowedReopens = new Set((candidate?.reopenLogs || []).filter((x: any) =>
    ["Supervisor", "Manager"].includes(String(user?.role || "")) &&
    String(x?.by || "") === String(user?.id || "") && x?.assignmentId && x?.id &&
    !deliveredCardIds.has(String(x?.job || "")) &&
    !previousReopens.has(String(x.id))
  ).map((x: any) => String(x.assignmentId)));
  const latestAssignments = new Map((current?.assign || []).filter((x: any) => x?.id).map((x: any) => [String(x.id), x]));
  candidate.assign = (candidate.assign || []).map((x: any) => {
    const earlier: any = latestAssignments.get(String(x?.id || ""));
    if (earlier?.completed === true && x?.completed !== true && !allowedReopens.has(String(x.id))) {
      return {...x, completed: true, completedAt: earlier.completedAt};
    }
    return x;
  });
  const completed = new Set(candidate.assign.filter((x: any) => x?.completed === true).map((x: any) => String(x.id)));
  candidate.sessions = (candidate.sessions || []).filter((s: any) =>
    s?.end != null || !completed.has(String(s?.assignmentId || "")) || allowedReopens.has(String(s.assignmentId))
  );
  return candidate;
}

function threeWayMerge(base: any, remote: any, local: any, field = ""): any {
  if (same(local, base)) return cloneValue(remote);
  if (same(remote, base)) return cloneValue(local);

  if (Array.isArray(base) || Array.isArray(remote) || Array.isArray(local)) {
    const b = Array.isArray(base) ? base : [];
    const r = Array.isArray(remote) ? remote : [];
    const l = Array.isArray(local) ? local : [];
    const all = [...b, ...r, ...l];
    // Job Cards use "no", while assignments and sessions use "id".
    // Without this key, an edit to one Job Card replaces the entire remote list.
    const identity = field === "jobs" ? "no" : "id";
    const keyed = all.every(x => x == null || (typeof x === "object" && !Array.isArray(x) && x[identity] != null));
    if (!keyed) return cloneValue(local);

    const bm = new Map(b.filter((x:any)=>x?.[identity]!=null).map((x:any)=>[String(x[identity]),x]));
    const rm = new Map(r.filter((x:any)=>x?.[identity]!=null).map((x:any)=>[String(x[identity]),x]));
    const lm = new Map(l.filter((x:any)=>x?.[identity]!=null).map((x:any)=>[String(x[identity]),x]));
    const ids = [...new Set([...bm.keys(), ...rm.keys(), ...lm.keys()])];
    const out:any[] = [];

    for (const id of ids) {
      const bv = bm.get(id), rv = rm.get(id), lv = lm.get(id);
      if (bv === undefined) {
        if (rv !== undefined && lv !== undefined) out.push(threeWayMerge({}, rv, lv));
        else if (lv !== undefined) out.push(cloneValue(lv));
        else if (rv !== undefined) out.push(cloneValue(rv));
        continue;
      }
      if (lv === undefined && rv === undefined) continue;
      if (lv === undefined) {
        if (same(rv, bv)) continue;
        out.push(cloneValue(rv));
        continue;
      }
      if (rv === undefined) {
        if (same(lv, bv)) continue;
        out.push(cloneValue(lv));
        continue;
      }
      out.push(threeWayMerge(bv, rv, lv));
    }
    return out;
  }

  const bObj = base && typeof base === "object";
  const rObj = remote && typeof remote === "object";
  const lObj = local && typeof local === "object";
  if (bObj && rObj && lObj) {
    const out:any = {};
    const keys = new Set([...Object.keys(base||{}), ...Object.keys(remote||{}), ...Object.keys(local||{})]);
    for (const k of keys) {
      const bv = base?.[k], rv = remote?.[k], lv = local?.[k];
      if (lv === undefined && rv === undefined) continue;
      if (lv === undefined) {
        if (same(rv, bv)) continue;
        out[k] = cloneValue(rv);
        continue;
      }
      if (rv === undefined) {
        if (same(lv, bv)) continue;
        out[k] = cloneValue(lv);
        continue;
      }
      out[k] = threeWayMerge(bv, rv, lv, k);
    }
    return out;
  }

  return cloneValue(local);
}

async function baseStateForRevision(revision: number, currentRevision: number, currentData: any) {
  if (revision === currentRevision) return cloneValue(currentData);
  if (Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co") {
    const { data, error } = await admin.rpc("zukait_read_workshop_merge_base", { p_revision: revision });
    if (error) throw error;
    return data ? cloneValue(data) : null;
  }
  // Explicit opt-in only: the live legacy database has no compatibility RPC yet.
  // Prefer the compact/legacy-compatible service-role reader. During a rolling
  // migration, an older database may not yet have the RPC in its schema cache.
  if (Deno.env.get("ZUKAIT_HISTORY_READER_COMPAT") === "true") {
    const { data, error } = await admin.rpc("zukait_history_revision_data", { p_revision: revision });
    if (!error) return data == null ? null : cloneValue(data);
    if (error.code !== "PGRST202") throw error;
  }
  // Schema-not-ready fallback is temporary: remove after every deployed API
  // is confirmed to use the compatibility RPC and before compact cutover.
  const legacy = await admin.from("workshop_state_history")
    .select("data").eq("revision", revision).maybeSingle();
  if (legacy.error) throw legacy.error;
  return legacy.data?.data ? cloneValue(legacy.data.data) : null;
}


// FINAL_SESSION_STATUS_BEGIN
function normalizeCompletedSessionStatuses(data, at=Date.now()) {
  if(!data||!Array.isArray(data.assign)||!Array.isArray(data.sessions))return data;
  const groups=new Map(),byId=new Map(),duplicateAssignments=new Set(),sessionCounts=new Map();
  for(const a of data.assign){if(!a||a.cancelled)continue;const id=String(a.id||'');if(byId.has(id))duplicateAssignments.add(id);byId.set(id,a);const key=JSON.stringify([String(a.emp),String(a.job)]);const rows=groups.get(key)||[];rows.push(a);groups.set(key,rows);}
  for(const s of data.sessions)if(s?.id)sessionCounts.set(String(s.id),(sessionCounts.get(String(s.id))||0)+1);
  const grouped=new Map();
  for(const s of data.sessions){
    if(!s||s.cancelled||s.voided||s.deleted||!s.id||sessionCounts.get(String(s.id))!==1)continue;
    const possible=s.assignmentId?[byId.get(String(s.assignmentId))]:(groups.get(JSON.stringify([String(s.emp),String(s.job)]))||[]);
    if(possible.length!==1)continue;const a=possible[0];
    if(!a||duplicateAssignments.has(String(a.id))||String(a.emp)!==String(s.emp)||String(a.job)!==String(s.job)||a.completed!==true||a.cancelled||a.handedOverToAssignmentId||String(a.job).toUpperCase()==='ID001')continue;
    const start=Number(s.start);if(!Number.isFinite(start)||start<=0||start>at)continue;
    const rows=grouped.get(String(a.id))||[];rows.push(s);grouped.set(String(a.id),rows);
  }
  const targets=new Set();
  for(const rows of grouped.values()){
    if(rows.some(s=>s.end==null))continue;
    const valid=rows.filter(s=>Number.isFinite(Number(s.end))&&Number(s.end)>=Number(s.start)&&Number(s.end)<=at);
    const positive=valid.filter(s=>Number(s.end)>Number(s.start)).sort((a,b)=>Number(b.start)-Number(a.start));
    if(!positive.length)continue;const last=positive[0];
    if(positive.length>1&&Number(positive[1].start)===Number(last.start))continue;
    if(valid.some(s=>Number(s.start)>Number(last.start)&&Number(s.end)>Number(last.end)))continue;
    targets.add(String(last.id));
    // A zero-duration closure marker at the same end is not extra work.
    for(const s of valid)if(Number(s.start)===Number(s.end)&&Number(s.end)===Number(last.end))targets.add(String(s.id));
  }
  if(!data.sessions.some(s=>targets.has(String(s?.id))&&(!s.finished||s.paused)))return data;
  return {...data,sessions:data.sessions.map(s=>targets.has(String(s?.id))?{...s,finished:true,paused:false}:s)};
}
// FINAL_SESSION_STATUS_END

function computeLiveStatus(data: any, revision: number, changedBy: string) {
  const users = Array.isArray(data?.users) ? data.users : [];
  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const assignments = Array.isArray(data?.assign) ? data.assign : [];
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  const assignmentById = new Map(assignments.filter((a:any)=>a?.id!=null).map((a:any)=>[String(a.id),a]));
  const jobByNo = new Map(jobs.filter((j:any)=>j?.no!=null).map((j:any)=>[String(j.no),j]));
  const assignmentOf = (s:any) => {
    if (!s) return null;
    if (s.assignmentId != null) {
      const direct = assignmentById.get(String(s.assignmentId));
      if (direct && !direct.cancelled) return direct;
    }
    return assignments
      .filter((a:any)=>a && a.emp===s.emp && a.job===s.job && !a.cancelled)
      .sort((a:any,b:any)=>(Number(b.assignedAt)||0)-(Number(a.assignedAt)||0))[0] || null;
  };
  const sessionsByEmployee = new Map<any, any[]>();
  for (const session of sessions) {
    if (!session || session.cancelled) continue;
    const group = sessionsByEmployee.get(session.emp);
    if (group) group.push(session);
    else sessionsByEmployee.set(session.emp, [session]);
  }
  return users.filter((u:any)=>u && u.role==="Employee").map((u:any)=>{
    const empSessions = (sessionsByEmployee.get(u.id) || []).slice()
      .sort((a:any,b:any)=>(Number(b.start)||0)-(Number(a.start)||0) || String(b.id||"").localeCompare(String(a.id||"")));
    const open = empSessions.find((s:any)=>s.end==null) || null;
    let status = "Available";
    let s:any = null;
    let a:any = null;
    if (open) {
      s = open;
      a = assignmentOf(open);
      if (open.job==="ID001") status = "ID001";
      else if (!a || a.completed || a.cancelled) {
        s = null; a = null; status = "Available";
      } else {
        const overtime = open.overtime===true || open.autoOvertime===true || Number(open.overtimeStartedAt||0)>0;
        status = overtime ? "Overtime" : "Working";
      }
    } else {
      const latest = empSessions[0] || null;
      if (latest && latest.end!=null && latest.paused===true) {
        const pausedAssignment = assignmentOf(latest);
        if (pausedAssignment && !pausedAssignment.completed && !pausedAssignment.cancelled) {
          s = latest;
          a = pausedAssignment;
          status = "Paused";
        }
      }
    }
    const j:any = s ? (jobByNo.get(String(s.job)) || {}) : {};
    return {
      employee_id: String(u.id),
      employee_name: String(u.name || u.id),
      department: String(u.department || ""),
      status,
      job_no: s ? String(s.job || "") : "",
      assignment_id: a?.id != null ? String(a.id) : "",
      session_id: s?.id != null ? String(s.id) : "",
      session_start: s?.start != null ? Number(s.start) : null,
      suggested_minutes: a?.suggested != null ? Number(a.suggested) : 0,
      vehicle: String(j.vehicle || ""),
      registration: String(j.reg || ""),
      overtime: status==="Overtime",
      state_revision: revision,
      updated_by: changedBy
    };
  });
}

// Only the small, previously verified projection is retained per Edge isolate.
// Revision and update metadata are read from the database on every cache hit;
// matching row contents (not just a revision number or row count) are required.
let verifiedLiveProjection: {revision:number,updated_at:any,updated_by:any,expected:any[],expiresAt:number}|null=null;
async function loadAuthoritativeLiveStatus() {
  // Opt in only after the atomic SQL writer is migrated and QA verified.
  // Default remains strict for existing production deployments.
  const selectiveRevision = globalThis.Deno?.env?.get("ZUKAIT_LIVE_STATUS_SELECTIVE_REVISION") === "true";
  const comparable = (r:any) => ({
    employee_id: String(r?.employee_id || ""),
    employee_name: String(r?.employee_name || ""),
    department: String(r?.department || ""),
    status: String(r?.status || ""),
    job_no: String(r?.job_no || ""),
    assignment_id: String(r?.assignment_id || ""),
    session_id: String(r?.session_id || ""),
    session_start: r?.session_start == null ? null : Number(r.session_start),
    suggested_minutes: Number(r?.suggested_minutes || 0),
    vehicle: String(r?.vehicle || ""),
    registration: String(r?.registration || ""),
    overtime: r?.overtime === true,
    ...(selectiveRevision ? {} : {state_revision: Number(r?.state_revision || 0)})
  });
  const matches = (rows:any[],expected:any[]) => {
    if (!Array.isArray(rows)||rows.length!==expected.length) return false;
    const expectedById=new Map(expected.map((x:any)=>[String(x.employee_id),x]));
    const seen=new Set<string>();
    return rows.every((r:any)=>{
      const id=String(r.employee_id),e=expectedById.get(id);
      if(!e||seen.has(id))return false;
      seen.add(id);
      // Per-employee revision may lag the global revision, never lead it.
      const rowRevision = Number(r?.state_revision);
      if (selectiveRevision && (!Number.isSafeInteger(rowRevision) || rowRevision < 1 || rowRevision > Number(e.state_revision))) return false;
      return JSON.stringify(comparable(r))===JSON.stringify(comparable(e));
    });
  };
  const cached=verifiedLiveProjection;
  if(cached&&Date.now()<cached.expiresAt){
    const {data:meta,error:metaError}=await admin.from("workshop_state")
      .select("revision,updated_at,updated_by").eq("id","main").single();
    if(metaError)throw metaError;
    if(Number(meta.revision)===cached.revision&&meta.updated_at===cached.updated_at&&meta.updated_by===cached.updated_by){
      const {data:cachedRows,error:cachedRowsError}=await admin.from("workshop_live_status")
        .select("employee_id,employee_name,department,status,job_no,assignment_id,session_id,session_start,suggested_minutes,vehicle,registration,overtime,state_revision,updated_at,updated_by").order("employee_name",{ascending:true});
      if(cachedRowsError)throw cachedRowsError;
      if(matches(cachedRows,cached.expected))return {revision:cached.revision,rows:cachedRows,updated_at:meta.updated_at,updated_by:meta.updated_by};
    }
  }
  const { data: current, error: stateError } = await admin.from("workshop_state")
    .select("revision,users:data->users,sessions:data->sessions,assign:data->assign,jobs:data->jobs,updated_at,updated_by").eq("id","main").single();
  if (stateError) throw stateError;
  const revision = Number(current.revision || 0);
  // The projection uses exactly these four inputs. Financial data, documents,
  // purchasing and audit history never need to cross the database/API boundary.
  const expected = computeLiveStatus({users:current.users,sessions:current.sessions,assign:current.assign,jobs:current.jobs}, revision, String(current.updated_by || ""));
  const expectedIds = new Set(expected.map((x:any)=>String(x.employee_id)));
  let { data: rows, error } = await admin.from("workshop_live_status")
    .select("employee_id,employee_name,department,status,job_no,assignment_id,session_id,session_start,suggested_minutes,vehicle,registration,overtime,state_revision,updated_at,updated_by")
    .order("employee_name",{ascending:true});
  if (error) throw error;
  const stale = !matches(rows,expected);
  if (stale) {
    if (expected.length) {
      const { error: upsertError } = await admin.from("workshop_live_status").upsert(expected,{onConflict:"employee_id"});
      if (upsertError) throw upsertError;
    }
    const existingIds = new Set((rows||[]).map((r:any)=>String(r.employee_id)));
    const staleIds = [...existingIds].filter(id=>!expectedIds.has(id));
    if (staleIds.length) {
      const { error: deleteError } = await admin.from("workshop_live_status").delete().in("employee_id",staleIds);
      if (deleteError) throw deleteError;
    }
    const refreshed = await admin.from("workshop_live_status")
      .select("employee_id,employee_name,department,status,job_no,assignment_id,session_id,session_start,suggested_minutes,vehicle,registration,overtime,state_revision,updated_at,updated_by")
      .order("employee_name",{ascending:true});
    if (refreshed.error) throw refreshed.error;
    rows = refreshed.data || [];
  }
  // Cache only verified rows. A repair still takes the established fresh-state
  // path; the next read must validate the repaired contents before caching.
  if(!stale&&Number.isSafeInteger(revision)&&revision>0&&
      (!verifiedLiveProjection||revision>=verifiedLiveProjection.revision)){
    verifiedLiveProjection={revision,updated_at:current.updated_at,updated_by:current.updated_by,expected,expiresAt:Date.now()+30000};
  }
  return { revision, rows: rows || [], updated_at: current.updated_at, updated_by: current.updated_by };
}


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

// ID001_ASSIGNMENT_RULE_BEGIN
function id001AssignmentConflict(candidate: any, previous: any) {
  const key=(v: any)=>String(v??'').trim().toUpperCase();
  const rows=(data: any)=>(Array.isArray(data?.assign)?data.assign:[]).filter((a: any)=>a&&key(a.job)==='ID001'&&!a.completed&&!a.cancelled);
  const identity=(a: any)=>String(a.id||('legacy:'+key(a.emp)+':'+String(a.assignedAt||'')));
  const before=new Map<string,Set<string>>();
  for(const a of rows(previous)){const emp=key(a.emp),ids=before.get(emp)||new Set<string>();ids.add(identity(a));before.set(emp,ids);}
  const grouped=new Map<string,any[]>();for(const a of rows(candidate)){const emp=key(a.emp),as=grouped.get(emp)||[];as.push(a);grouped.set(emp,as);}
  for(const [employee,as] of grouped){const ids=new Set(as.map(identity)),prior=before.get(employee)||new Set<string>();if(ids.size>1&&[...ids].some(id=>!prior.has(id)))return {employee,assignment_ids:[...ids]};}
  return null;
}
// ID001_ASSIGNMENT_RULE_END

// Public numbers can change; stored work, events and append-only accounting keys cannot.
const key=v=>String(v??'').trim().toUpperCase();
const references=new Set(['job','jobCard','job_card','job_no','jobNo','jobCardNo','job_card_no','jobNumber','job_number','preliminaryLinkedJob','preliminarySourceJob','sourceJob','source_job','previousJob','nextJob','previous_job','next_job']);
const dictionaries=new Set(['paintCosting','managerReviews']);
function jobNumberCodec(rows=[],options={}){
 const input=new Map(),output=new Map();
 for(const r of rows){input.set(key(r.number),r.stable_job);output.set(key(r.stable_job),r.current_number);}
 const stableKeys=new Set(rows.map(r=>key(r.stable_job)));
 const ref=(v,map)=>{
  if(typeof v!=='string'&&typeof v!=='number')return v;
  if(options.currentOnly&&map===input&&!map.has(key(v))&&stableKeys.has(key(v)))throw Error('job_number_retired');
  return map.get(key(v))??v;
 };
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
function jobNumberChange(request){
 if(request.newJobNumber===undefined)return null;
 const number=String(request.newJobNumber).trim();
 if(!/^[1-9]\d{0,9}$/.test(number))return {ok:false,code:'job_number_invalid'};
 if(request.numberChangeConfirmed!==true||typeof request.expectedJobNumber!=='string')return {ok:false,code:'job_number_confirmation_required'};
 return {ok:true,number,expected:request.expectedJobNumber};
}
// A new number is a claim, never a reference to an existing job. Keep it
// literal so the database can reject a duplicate without changing the request
// fingerprint or accidentally selecting the corrected job's stable identity.
// Tokens are serialized client after-images; translate only their Job Card
// references through the authenticated directory before comparing every field.
function translateTimeManagementTokens(codec,request){
 if(request?.action!=='time_management')return request;
 const result={...request};
 for(const [field,index,length] of [['expectedSource',1,9],['expectedTarget',1,9],['expectedSession',2,10]]){
  if(typeof request[field]!=='string')continue;
  try{const token=JSON.parse(request[field]);
   if(!Array.isArray(token)||token.length!==length||typeof token[index]!=='string')continue;
   token[index]=codec.internalNumber(token[index]);result[field]=JSON.stringify(token);
  }catch(error){if(error?.message==='job_number_retired')throw error;}
 }
 if(typeof request.expectedSessions==='string'){
  try{const sessions=JSON.parse(request.expectedSessions);
   if(Array.isArray(sessions)&&sessions.every(s=>s&&typeof s==='object'&&!Array.isArray(s)))result.expectedSessions=JSON.stringify(codec.toInternal(sessions));
  }catch(error){if(error?.message==='job_number_retired')throw error;}
 }
 return result;
}

function jobNumberRequest(codec,request){
 request=translateTimeManagementTokens(codec,request);
 const source=JSON.parse(JSON.stringify(request));
 const creates=new Set(['CREATE_JOB','CREATE_EXTERNAL_JOB','CREATE_DIRECT_JOB','CREATE_CHECKLIST_JOB']);
 if(source?.action==='reception'&&creates.has(source.command?.operation))delete source.command.job_card;
 if(source?.action==='mechanical_section'&&source.command?.operation==='CREATE_JOB'&&source.command.command)delete source.command.command.job_card;
 const jobCreate=source?.action==='v2_commit_event'&&source.event?.type==='JOB_CREATED';
 if(jobCreate){delete source.event.entityId;if(source.event.payload)delete source.event.payload.jobCard;}
 const translated=codec.toInternal(source);
 if(jobCreate){translated.event.entityId=request.event.entityId;if(request.event.payload&&Object.hasOwn(request.event.payload,'jobCard'))translated.event.payload.jobCard=request.event.payload.jobCard;}
 if(request?.action==='reception'&&creates.has(request.command?.operation)&&Object.hasOwn(request.command,'job_card')){
  translated.command.job_card=request.command.job_card;
 }
 if(request?.action==='mechanical_section'&&request.command?.operation==='CREATE_JOB'&&
    request.command.command&&Object.hasOwn(request.command.command,'job_card')){
  translated.command.command.job_card=request.command.command.job_card;
 }
 return translated;
}

// Fail closed by default. Only explicit reads may omit a client numbering epoch.
// These writes target immutable request/checklist IDs, never a displayed Job Card number.
function jobIdentityIndependent(request){
 const references=new Set(['job','jobCard','job_card','job_no','jobNo','jobCardNo','job_card_no','jobNumber','job_number','sourceJob','source_job','previousJob','nextJob','expectedSource','expectedTarget','expectedSessions','expectedSession']);
 function hasReference(value){return !!value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>references.has(k)||hasReference(v));}
 if(hasReference(request))return false;
 if(['vehicle_master_customer_role','vehicle_master_direct_job_role'].includes(request?.action))return true;
 return request?.action==='reception'&&['CREATE','EDIT','MOVE','ACCESS','SAVE_PARTS','LINK_ESTIMATE','RECORD_APPROVAL','REVOKE_APPROVAL','SAVE_ADDITIONAL_REQUEST','LINK_ADDITIONAL_ESTIMATE','APPROVE_ADDITIONAL','CLOSE','SET_CTL','SET_NOT_REPAIRED','RELEASE_CTL','SET_APPROVED'].includes(request.command?.operation);
}

function jobIdentityRead(request){
 const action=String(request?.action||'load');
 if(['load','revision','live_status','monthly_followup','reception_dashboard','insurance_dashboard','receptionist_delivery_list','vehicle_lookup','vehicle_master_candidates','vehicle_master_search','vehicle_model_index','vehicle_master_profile','vehicle_master_history','customer_master_search','customer_profile_search','vehicle_index_read','backup_list','mechanical_delivery_probe','mechanical_delivery_preview','mechanical_qc_overview','mechanical_report','job_number_available','accountant_dashboard','accountant_jc_search','accountant_jc_detail','accountant_report','accountant_bill_suppliers','accountant_bill_preview','accountant_bill_list','v2_event_page','v2_jobcard_page','v2_report_page'].includes(action))return true;
 if(action==='job_card_edit')return request.operation==='GET';
 if(['reception','reception_estimate','mechanical_section','notification_receipts','consumables_stock','consumables_stock_master','consumables_invoice_price_apply','consumables_invoice_price_reconcile'].includes(action))return ['GET','READ','LIST','MASTER','CAPABILITIES','VEHICLE_LOOKUP'].includes(request.operation||request.command?.operation);
 return /(_read|_page|_status|_preview|_probe)$/.test(action)&&!request.command;
}

const databaseAdmin=admin;

Deno.serve(async (req: Request) => {
  let numberCodec: any = null;
  let identityContext: any=null;
  let recoverStalePause=false;
  let admin=databaseAdmin;
  const reply = (body: any,status=200) => {
    if(identityContext?.enabled&&body?.number_rows){
      numberCodec=jobNumberCodec(body.number_rows,{currentOnly:true});
      identityContext={...identityContext,epoch:body.identity_epoch??identityContext.epoch};
    }
    let result=numberCodec?numberCodec.toPublic(body):body;
    if(identityContext?.enabled&&result&&typeof result==='object'&&!Array.isArray(result)){
      const {number_rows,identity_epoch,...publicResult}=result;
      result={...publicResult,job_identity:{protocol:1,epoch:identityContext.epoch}};
    }
    return baseReply(result,status);
  };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ ok: false, code: "method" }, 405);
  if (!allowedApiKey(req)) return reply({ ok: false, code: "bad_api_key" }, 401);

  const token = req.headers.get("x-zukait-session") || "";
  if (!token) return reply({ ok: false, code: "invalid_session" }, 401);

  try {
    let body = await req.json();
    const action = String(body?.action || "load");
    // A heartbeat validates the session and reads the revision in one database
    // round trip. Never cache authorization: revocations apply to every probe.
    let revisionProbe: any = null;
    let user: any;
    if (action === "revision") {
      const { data, error } = await admin.rpc("zukait_workshop_revision_probe", {
        p_token_hash: await sha256Hex(token)
      });
      if (error?.code === "PGRST202") {
        // Rolling schema-cache reloads must not interrupt existing clients.
        user = await sessionUser(token);
      } else {
        if (error) throw error;
        revisionProbe = data;
        user = data?.user;
        if (!data?.ok && data?.code !== "invalid_session") {
          return reply({ok:false,code:data?.code||"revision_failed"},503);
        }
      }
    } else {
      user = await sessionUser(token);
    }
    if (!user) return reply({ ok: false, code: "invalid_session" }, 401);
    if (action === "job_edit_audit_page" && user.role !== "Manager") {
      return reply({ ok: false, code: user.role === "Receptionist" ? "receptionist_forbidden" : "forbidden" }, 403);
    }
    identityContext=user._jobIdentity;
    if(identityContext?.enabled){
      const read=jobIdentityRead(body);
      const epoch=body.jobIdentityEpoch;
      delete body.jobIdentityEpoch;
      if(body.data&&typeof body.data==='object')delete body.data.jobIdentityEpoch;
      if(body.event&&typeof body.event==='object')delete body.event.jobIdentityEpoch;
      if(!read&&!jobIdentityIndependent(body)&&(!Number.isSafeInteger(epoch)||epoch!==Number(identityContext.epoch))){
        // Employee stale-epoch recovery is receipt-only here. Never reinterpret an
        // uncommitted command using today's number directory.
        if(action==="employee_time_action" && user.role==="Employee" &&
           body.action_id && body.assignment_id && body.job && body.client_time &&
           ["START","PAUSE","FINISH","STOP_ID001"].includes(String(body.event_type||"").toUpperCase())){
          const {data:receiptState,error:receiptError}=await databaseAdmin.from("workshop_state")
            .select("revision,employeeTimeActionAudit:data->employeeTimeActionAudit").eq("id","main").single();
          if(receiptError)return reply({ok:false,code:"employee_time_receipt_unavailable"},503);
          const receipts=Array.isArray(receiptState?.employeeTimeActionAudit)?receiptState.employeeTimeActionAudit:[];
          const matches=receipts.filter((a:any)=>String(a?.id)===String(body.action_id));
          const prior=matches.length===1?matches[0]:null;
          const codec=jobNumberCodec(user._jobNumbers||[],{currentOnly:true});
          if(prior?.confirmed===true && String(prior.emp)===String(user.id) &&
             String(prior.type)===String(body.event_type).toUpperCase() &&
             String(prior.assignmentId)===String(body.assignment_id) &&
             String(codec.publicNumber(prior.job))===String(body.job) &&
             Number(prior.clientAt)===Number(body.client_time) &&
             (String(body.event_type).toUpperCase()==="START"
               ? !!body.new_session_id && String(prior.sessionId)===String(body.new_session_id)
               : !!body.session_id && String(prior.sessionId)===String(body.session_id))){
            numberCodec=codec;
            return reply({ok:true,duplicate:true,status:prior.status,audit:prior,
              server_revision:receiptState.revision,server_time:Date.now()});
          }
        }
        // Confirm only an exact, actor-owned receipt. This RPC is read-only: it cannot replay a mutation.
        if(action==='reception'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(body.command?.request_id||''))||action==='v2_commit_event'&&body.event?.type==='JOB_CREATED'&&body.event?.eventId){
          const recovered=await databaseAdmin.rpc('zukait_confirm_write_receipt',{p_actor_id:String(user.id),p_action:action,p_request:body});
          if(!recovered.error&&recovered.data?.confirmed_receipt===true){
            numberCodec=jobNumberCodec(user._jobNumbers||[],{currentOnly:true});
            return reply(user.role==='Receptionist'?receptionistProjection(recovered.data):recovered.data);
          }
        }
        // Only an explicit PAUSE with immutable targets may reach the CAS validator.
        // The current directory must still resolve the original displayed number.
        recoverStalePause=action==="employee_time_action" && user.role==="Employee" &&
          String(body.event_type||"").toUpperCase()==="PAUSE" &&
          !!body.action_id && !!body.assignment_id && !!body.session_id && !!body.job &&
          String(body.job)!=="ID001" && Number.isSafeInteger(Number(body.client_time)) && Number(body.client_time)>0;
        if(!recoverStalePause)return reply({ok:false,code:'job_identity_stale',message:'Job Card numbers changed. Reload the current job before saving. Saved drafts are preserved.'},409);
      }
      let expected=Number(identityContext.epoch);
      admin=new Proxy(databaseAdmin,{get(target,property){
        if(property==='rpc')return async(name,args={})=>{
          const result=await target.rpc('zukait_job_identity_rpc',{p_name:name,p_args:args,p_epoch:expected,p_write:!read});
          if(result.data?.number_rows){
            numberCodec=jobNumberCodec(result.data.number_rows,{currentOnly:true});
            if(result.data.identity_epoch){expected=Number(result.data.identity_epoch);identityContext={...identityContext,epoch:expected};}
          }
          return result;
        };
        const value=Reflect.get(target,property);return typeof value==='function'?value.bind(target):value;
      }});
    }
    // Catalogue IDs and request IDs are not job numbers. Route before number translation.
    if(action==='vehicle_index_read'){
      const result=await vehicleIndexReadApi(admin,user,body,{enabled:vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_READ_ENABLED'),sessionHash:await sha256Hex(token)});
      return reply(result.body,result.status);
    }
    if(action==='vehicle_index_intake_queue'){
      const result=await vehicleIndexIntakeQueueApi(admin,user,body,{enabled:vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_INTAKE_ENABLED'),recoveryEnabled:vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_RECOVERY_ENABLED'),sessionHash:await sha256Hex(token)});
      return reply(result.body,result.status);
    }
    if(action==='vehicle_index_approval'){
      const result=await vehicleIndexApprovalApi(admin,user,body,{enabled:vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_APPROVAL_ENABLED'),sessionHash:await sha256Hex(token)});
      return reply(result.body,result.status);
    }
    if (user._jobNumbers?.length) {
      numberCodec = jobNumberCodec(user._jobNumbers,{currentOnly:identityContext?.enabled===true});
      // Full saves must exclude archived audit records before resolving client job numbers.
      if (action !== "save") body = jobNumberRequest(numberCodec,body);
      for (const field of ["search","query"]) if (typeof body[field] === "string") body[field] = numberCodec.internalNumber(body[field]);
    }
    if(body.newJobNumber !== undefined && action !== "manager_job_full_edit") return reply({ok:false,code:"job_edit_invalid_fields"},400);

    // Default-off until the database writer inventory and QA concurrency tests pass.
    if(action==='pending_materials_read'){
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'material_nil_forbidden'},403);
      const {data:current,error}=await readMaterialWorkshop(admin,materialWorkshopFields.nil);
      if(error)throw error;
      return reply({ok:true,revision:Number(current.revision),data:current.data});
    }

    if(action==='material_nil_command'){
      if(Deno.env.get('ZUKAIT_MATERIAL_NIL_ENABLED')!=='true')return reply({ok:false,code:'material_nil_disabled'},403);
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'material_nil_forbidden'},403);
      for(let attempt=0;attempt<3;attempt++){
        const {data:current,error:readError}=await readMaterialWorkshop(admin,materialWorkshopFields.nil);
        if(readError)throw readError;
        let plan;
        try{plan=planMaterialNil(current.data,body.command,{id:String(user.id),role:String(user.role)},Date.now());}
        catch(error){
          const code=error instanceof Error?error.message:'material_nil_invalid';
          if(!/^material_nil_[a-z_]+$/.test(code))throw error;
          return reply({ok:false,code},code==='material_nil_forbidden'?403:code==='material_nil_job_not_found'?404:code==='material_nil_invalid'?400:409);
        }
        if(plan.replay)return reply({ok:true,receipt:plan.receipt,server_revision:current.revision,replayed:true});
        // NIL changes no employee, assignment or timer fields. The existing
        // section RPC preserves the revision and history; an empty live array
        // deliberately skips all live-status inserts, updates and deletes.
        const {data:committed,error}=await admin.rpc('zukait_commit_workshop_state_sections',{
          p_expected_revision:Number(current.revision),p_changed_by:String(user.id),
          p_live:[],
          p_sections:plan.sections,p_removed:[]
        });
        if(error)throw error;
        if(committed?.ok)return reply({ok:true,receipt:plan.receipt,server_revision:committed.revision});
        if(committed?.code!=='conflict')return reply({ok:false,code:'material_nil_commit_unconfirmed'},503);
      }
      return reply({ok:false,code:'material_nil_retry_required'},409);
    }

    // Task 04.3: server-owned creation; CAS retries never overwrite a newer section.
    if(action==='painting_actual_command'){
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'CONSUMABLES_FORBIDDEN'},403);
      if(!body.command||JSON.stringify(body.command).length>32000)return reply({ok:false,code:'INVALID_ACTUAL'},400);
      const result=await paintingActualApi(admin,user,body.command,await sha256Hex(token),sha256Hex);
      return reply(result.body,result.status);
    }

    // Package 2.2A: gated until the atomic Actual migrations and QA acceptance are complete.
    if(action==='material_master_command'){
      if(String(user.role)!=='Manager')return reply({ok:false,code:'MANAGER_ONLY'},403);
      if(Deno.env.get('ZUKAIT_MATERIAL_MASTER_ENABLED')!=='true')return reply({ok:false,code:'MATERIAL_MASTER_DISABLED'},423);
      const c=body.command;
      if(!c||typeof c.clientRequestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(c.clientRequestId)||!Number.isSafeInteger(c.expectedRevision)||c.expectedRevision<0||!['CREATE','CATEGORY','BRAND','PRICE_CREATE','PRICE_CORRECT'].includes(c.operation)||JSON.stringify(c).length>4000)return reply({ok:false,code:'INVALID_MATERIAL_COMMAND'},400);
      const command=c.operation==='CREATE'?{operation:c.operation,name:c.name,unit:c.unit,category:c.category,department:c.department}:c.operation==='CATEGORY'?{operation:c.operation,materialId:c.materialId,category:c.category}:c.operation==='BRAND'?{operation:c.operation,name:c.name}:c.operation==='PRICE_CREATE'?{operation:c.operation,materialId:c.materialId,brandId:c.brandId,pricePerUnit:c.pricePerUnit,effectiveFrom:c.effectiveFrom,reason:c.reason}:{operation:c.operation,priceId:c.priceId,pricePerUnit:c.pricePerUnit,reason:c.reason};
      const {data:committed,error}=await admin.rpc('zukait_material_master_atomic',{p_session_hash:await sha256Hex(token),p_request_id:c.clientRequestId,p_expected_revision:c.expectedRevision,p_command:command});
      if(error){
        const code=String(error.message||'');
        if(error.code==='42501')return reply({ok:false,code:'MANAGER_ONLY'},403);
        if(error.code==='40001'||error.code==='23505')return reply({ok:false,code:error.code==='40001'?'MATERIAL_REVISION_CONFLICT':'REQUEST_ID_CONFLICT'},409);
        if(error.code==='P0002')return reply({ok:false,code:'MATERIAL_NOT_FOUND'},404);
        if(/^(INVALID_MATERIAL_|MATERIAL_|PAINT_ONLY_MATERIAL|NO_CATEGORY_CHANGE|BRAND_|INVALID_BRAND_|PRICE_|INVALID_PRICE|INVALID_EFFECTIVE_DATE|INVOICE_PRICE_OWNED|NO_PRICE_CHANGE)/.test(code)&&/^[A-Z_]+$/.test(code))return reply({ok:false,code},409);
        throw error;
      }
      if(committed?.ok===false&&committed.code==='MATERIAL_REVISION_CONFLICT')return reply({ok:false,code:committed.code,server_revision:committed.revision},409);
      if(committed?.ok&&committed.receipt)return reply({ok:true,receipt:committed.receipt,changedActuals:committed.changedActuals||[],audit:committed.audit||[],server_revision:committed.revision,replayed:committed.replayed===true});
      return reply({ok:false,code:'MATERIAL_COMMIT_UNCONFIRMED'},503);
    }

    if(action==='painting_actual_mutation_command'){
      if(String(user.role)!=='Manager')return reply({ok:false,code:'MANAGER_ONLY'},403);
      if(Deno.env.get('ZUKAIT_PAINTING_ACTUAL_MUTATION_ENABLED')!=='true')return reply({ok:false,code:'ACTUAL_MUTATION_DISABLED'},423);
      const c=body.command;
      if(!c||!['CORRECT','REOPEN','VOID'].includes(c.operation)||typeof c.clientRequestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(c.clientRequestId)||typeof c.actualId!=='string'||!c.actualId.trim()||typeof c.reason!=='string'||!c.reason.trim()||c.reason.trim().length>240||!Number.isSafeInteger(c.expectedRevision)||c.expectedRevision<0||JSON.stringify(c).length>32000)return reply({ok:false,code:'INVALID_ACTUAL_MUTATION'},400);
      const correcting=c.operation==='CORRECT';
      if(correcting&&(!Array.isArray(c.lines)||!c.lines.length||c.lines.length>100||c.lines.some((l:any)=>!l||typeof l.materialId!=='string'||!l.materialId||typeof l.brandId!=='string'||!l.brandId||typeof l.quantity!=='number'||!Number.isFinite(l.quantity)||l.quantity<0)))return reply({ok:false,code:'INVALID_CORRECTION_LINES'},400);
      const rpc=c.operation==='CORRECT'?'zukait_stock_painting_actual_correct_atomic':c.operation==='REOPEN'?'zukait_stock_painting_actual_reopen_atomic':'zukait_stock_painting_actual_void_atomic';
      const {data:committed,error}=await admin.rpc(rpc,{p_session_hash:await sha256Hex(token),p_request_id:c.clientRequestId,p_actual_id:c.actualId,p_reason:c.reason.trim(),p_expected_revision:c.expectedRevision,...(correcting?{p_lines:c.lines.map((l:any)=>({materialId:l.materialId,brandId:l.brandId,quantity:l.quantity}))}:{})});
      if(error){
        const code=String(error.message||'');
        if(error.code==='42501')return reply({ok:false,code:'MANAGER_ONLY'},403);
        if(error.code==='40001'||error.code==='23505')return reply({ok:false,code:error.code==='40001'?'ACTUAL_REVISION_CONFLICT':'REQUEST_ID_CONFLICT'},409);
        if(/^(ACTUAL_|HISTORICAL_ACTUAL_|INVALID_ACTUAL_|NO_QUANTITY_CHANGE)/.test(code)&&/^[A-Z_]+$/.test(code))return reply({ok:false,code},409);
        throw error;
      }
      if(committed?.ok===false&&committed.code==='ACTUAL_REVISION_CONFLICT')return reply({ok:false,code:committed.code,server_revision:committed.revision},409);
      if(committed?.ok&&committed.receipt)return reply({ok:true,receipt:committed.receipt,changedIssues:committed.changedIssues,audit:committed.audit,server_revision:committed.revision,replayed:committed.replayed===true});
      return reply({ok:false,code:'ACTUAL_COMMIT_UNCONFIRMED'},503);
    }

    if(action==='consumables_issue_mutation_command'){
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'CONSUMABLES_FORBIDDEN'},403);
      const c=body.command;
      if(!c||!['CORRECT','CANCEL'].includes(c.operation)||typeof c.clientRequestId!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(c.clientRequestId)||typeof c.issueId!=='string'||!c.issueId.trim()||typeof c.reason!=='string'||!c.reason.trim()||c.reason.trim().length>240||!Number.isSafeInteger(c.expectedRevision)||c.expectedRevision<0||JSON.stringify(c).length>32000)return reply({ok:false,code:'INVALID_ISSUE_MUTATION'},400);
      const correcting=c.operation==='CORRECT';
      if(correcting&&(!c.baseline||typeof c.baseline!=='object'||!Array.isArray(c.baseline.lines)||!c.baseline.lines.length||c.baseline.lines.length>100||!Object.hasOwn(c.baseline,'createdAt')||!Object.hasOwn(c.baseline,'correctedAt')))return reply({ok:false,code:'ISSUE_BASELINE_REQUIRED'},409);
      if(correcting&&(!Array.isArray(c.lines)||!c.lines.length||c.lines.length>100||c.lines.some((l:any)=>!l||typeof l.materialId!=='string'||!l.materialId||typeof l.brandId!=='string'||!l.brandId||typeof l.quantity!=='number'||!Number.isFinite(l.quantity)||l.quantity<=0)))return reply({ok:false,code:'INVALID_CORRECTION_LINES'},400);
      const args={p_session_hash:await sha256Hex(token),p_request_id:c.clientRequestId,p_issue_id:c.issueId,p_reason:c.reason.trim(),p_expected_revision:c.expectedRevision,...(correcting?{p_baseline:c.baseline,p_lines:c.lines.map((l:any)=>({materialId:l.materialId,brandId:l.brandId,quantity:l.quantity}))}:{})};
      const {data:committed,error}=await admin.rpc(correcting?'zukait_stock_painting_issue_correct_atomic':'zukait_stock_painting_issue_cancel_atomic',args);
      if(error){
        const code=String(error.message||'');
        if(error.code==='42501')return reply({ok:false,code:'CONSUMABLES_FORBIDDEN'},403);
        if(error.code==='PT409'&&code==='ISSUE_BASELINE_CONFLICT')return reply({ok:false,code,retryable:false},409);
        if(error.code==='40001'||error.code==='23505')return reply({ok:false,code:error.code==='40001'?(code==='ISSUE_BASELINE_CONFLICT'?code:'ISSUE_REVISION_CONFLICT'):'REQUEST_ID_CONFLICT'},409);
        if(['ISSUE_NOT_CORRECTABLE','ISSUE_NOT_CANCELLABLE','JOB_CARD_INELIGIBLE','ACTUAL_RECORD_EXISTS','RESERVATION_IDENTITY_MISMATCH','NO_QUANTITY_CHANGE','INVALID_QUANTITY','INVALID_CORRECTION_LINES'].includes(code))return reply({ok:false,code},409);
        throw error;
      }
      if(committed?.ok&&committed.receipt)return reply({ok:true,receipt:committed.receipt,server_revision:committed.revision,replayed:committed.replayed===true});
      return reply({ok:false,code:'ISSUE_COMMIT_UNCONFIRMED'},503);
    }

    if(action==='consumables_issue_command'){
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'CONSUMABLES_FORBIDDEN'},403);
      const c=body.command;
      if(!c||!['ISSUE','ADDITIONAL'].includes(c.operation)||typeof c.clientRequestId!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(c.clientRequestId)||!Array.isArray(c.lines)||!c.lines.length||c.lines.length>100||JSON.stringify(c).length>32000)return reply({ok:false,code:'INVALID_ISSUE'},400);
      const kind=c.operation==='ADDITIONAL'?'additional':'issued';
      const no=String(c.jobCard||'').trim().toUpperCase();
      if(!no||no==='ID001')return reply({ok:false,code:'JOB_CARD_REQUIRED'},400);
      const requested=c.lines.map((l:any)=>({materialId:String(l?.materialId||''),brandId:String(l?.brandId||''),quantity:Number(l?.quantity)}));
      if(requested.some((l:any)=>!Number.isFinite(l.quantity)||l.quantity<=0))return reply({ok:false,code:'INVALID_QUANTITY'},400);
      const fingerprint=await sha256Hex(JSON.stringify({no,requested,...(kind==='additional'?{kind}:{})}));
      for(let attempt=0;attempt<3;attempt++){
        const {data:current,error:readError}=await admin.from('workshop_state').select('revision,jobs:data->jobs,consumables:data->consumables').eq('id','main').single();
        if(readError)throw readError;
        const state={jobs:current.jobs,consumables:current.consumables},cons=state.consumables||{},issues=Array.isArray(cons.issues)?cons.issues:[],actuals=Array.isArray(cons.actuals)?cons.actuals:[];
        const prior=issues.find((x:any)=>x.clientRequestId===c.clientRequestId);
        if(prior){
          if(prior.createdBy!==user.id||prior.requestFingerprint!==fingerprint)return reply({ok:false,code:'REQUEST_CONFLICT'},409);
          return reply({ok:true,receipt:prior,server_revision:current.revision,replayed:true});
        }
        const job=(state.jobs||[]).find((j:any)=>String(j.no).toUpperCase()===no);
        if(!job||job.deleted||job.archived||job.cancelled||['CANCELLED','ARCHIVED','DELETED'].includes(String(job.status||'').toUpperCase()))return reply({ok:false,code:'JOB_CARD_INELIGIBLE'},409);
        if(kind==='issued'&&issues.some((x:any)=>!x.voided&&x.type==='issued'&&x.department==='Painting'&&x.jobCard===no))return reply({ok:false,code:'ISSUED_ALREADY_FINISHED'},409);
        if(actuals.some((x:any)=>!x.voided&&x.locked&&x.department==='Painting'&&x.jobCard===no))return reply({ok:false,code:'ACTUAL_ALREADY_FINISHED'},409);
        const lines=[];
        for(const l of requested){
          const m=(cons.materials||[]).find((x:any)=>x.id===l.materialId&&x.active!==false),b=(cons.brands||[]).find((x:any)=>x.id===l.brandId&&x.active!==false);
          if(!m||!b)return reply({ok:false,code:!m?'MATERIAL_NOT_FOUND':'BRAND_NOT_FOUND'},400);
          if(m.department&&!['Unassigned','Painting','Both'].includes(m.department))return reply({ok:false,code:'MATERIAL_DEPARTMENT_FORBIDDEN'},400);
          lines.push({no:lines.length+1,materialId:m.id,brandId:b.id,unit:m.unit,quantity:l.quantity});
        }
        const row={id:kind+'-'+c.clientRequestId,type:kind,department:'Painting',jobCard:job.no,vehicle:String(job.vehicle||job.make||''),colourCode:String(job.colorCode||job.colourCode||''),mainPainterId:String(c.mainPainterId||''),allottedSupervisorId:String(c.allottedSupervisorId||user.id),lines,clientRequestId:c.clientRequestId,requestFingerprint:fingerprint,locked:true,createdAt:Date.now(),createdBy:user.id,createdByName:String(user.name||user.id),createdByRole:user.role};
        const {data:committed,error}=await admin.rpc('zukait_stock_painting_issue_atomic',{p_session_hash:await sha256Hex(token),p_request_id:c.clientRequestId,p_job_card:job.no,p_lines:lines,p_row:row,p_expected_revision:Number(current.revision)});
        if(error){
          if(error.code==='40001')continue;
          throw error;
        }
        if(committed?.ok&&committed.receipt)return reply({ok:true,receipt:committed.receipt,server_revision:committed.revision,replayed:committed.replayed===true});
        return reply({ok:false,code:'ISSUE_COMMIT_UNCONFIRMED'},503);
      }
      return reply({ok:false,code:'ISSUE_RETRY_REQUIRED'},409);
    }

    if(action==='paint_po_command'){
      if(!['Manager','Supervisor'].includes(String(user.role)))return reply({ok:false,code:'paint_po_forbidden'},403);
      const c=body.command;
      if(!c||c.operation!=='CREATE'||typeof c.requestId!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(c.requestId)||JSON.stringify(c).length>32000)return reply({ok:false,code:'paint_po_invalid'},400);
      const no=String(c.jobCard||'').trim().toUpperCase(),kind=c.orderType;
      const nil=c.nilPaintPurchase===true;
      const vendor=nil?'':String(c.vendor||'').trim(),reason=nil?'Leftover Paint':String(c.remarks||'').trim(),colorCode=String(c.colorCode||'').trim();
      if(!no||no==='ID001'||!['MAIN','ADDITIONAL'].includes(kind)||(!nil&&!vendor)||vendor.length>200||reason.length>2000||colorCode.length>100||!Array.isArray(c.lines)||(!nil&&!c.lines.length)||c.lines.length>100||(nil&&(kind!=='MAIN'||c.lines.length!==0))||kind==='ADDITIONAL'&&!reason)return reply({ok:false,code:'paint_po_invalid'},400);
      const lines=c.lines.map((l:any,i:number)=>({id:'paint-line-'+c.requestId+'-'+i,paintType:String(l?.paintType||''),quantity:Number(l?.quantity),unit:'Liter'}));
      if(lines.some((l:any)=>!['2K Paint','Base Coat','Pearl Coat'].includes(l.paintType)||!Number.isFinite(l.quantity)||l.quantity<=0||l.quantity>10000))return reply({ok:false,code:'paint_po_invalid_lines'},400);
      const fingerprint=await sha256Hex(JSON.stringify({no,kind,nil,vendor,reason,colorCode,lines,parentOrderId:c.parentOrderId||null}));
      for(let attempt=0;attempt<3;attempt++){
        const {data:current,error:readError}=await readMaterialWorkshop(admin,[
          ...materialWorkshopFields.paintOrder,...(nil?["paintCosting"]:[]),...(colorCode?["jobIdentityAudit"]:[])
        ]);
        if(readError)throw readError;
        const state=current.data,paint=state.paintPurchasing||{},orders=Array.isArray(paint.orders)?paint.orders:[],audit=Array.isArray(paint.audit)?paint.audit:[];
        const old=audit.find((x:any)=>x.requestId===c.requestId);
        if(old){
          if(old.by!==String(user.id)||old.requestFingerprint!==fingerprint)return reply({ok:false,code:'paint_po_request_conflict'},409);
          return reply({ok:true,receipt:old,server_revision:current.revision,replayed:true});
        }
        const job=(state.jobs||[]).find((j:any)=>String(j.no||'').toUpperCase()===no);
        if(!job)return reply({ok:false,code:'paint_po_job_not_found'},404);
        if(job.deleted||job.archived||job.cancelled||job.delivered||['CANCELLED','ARCHIVED','DELETED','DELIVERED'].includes(String(job.status||'').toUpperCase()))return reply({ok:false,code:'paint_po_job_ineligible'},409);
        if((state.pendingMaterialNil||[]).some((x:any)=>x.active&&x.kind==='paint'&&String(x.jobCard).toUpperCase()===no))return reply({ok:false,code:'paint_po_nil_conflict'},409);
        const parent=paintOrderRules.primaryOrder(orders,no);
        if(kind==='MAIN'&&parent||kind==='ADDITIONAL'&&(!parent||String(parent.id)!==String(c.parentOrderId)))return reply({ok:false,code:'paint_po_parent_conflict'},409);
        const next=Math.max(0,...orders.map((o:any)=>Number(String(o.poNumber||'').match(/^PO-Zi(\d+)$/i)?.[1]||0)))+1;
        const at=Date.now(),id='paint-po-'+c.requestId;
        if(orders.some((o:any)=>o.id===id))return reply({ok:false,code:'paint_po_request_conflict'},409);
        const modelYear=[job.year,job.modelYear,job.vehicleYear,job.model_year,job.vehicle_year,[job.vehicle,job.make,job.model].filter(Boolean).join(' ')].map(v=>String(v??'').match(/\b(19\d{2}|20\d{2})\b/)?.[1]).find(Boolean)||'';
        const assignments=(Array.isArray(state.assign)?state.assign:[]).filter((a:any)=>a&&!a.cancelled&&a.job===job.no).sort((a:any,b:any)=>(b.assignedAt||0)-(a.assignedAt||0));
        const supervisorId=assignments.find((a:any)=>a.assignedBy)?.assignedBy||String(user.id);
        const supervisorName=(Array.isArray(state.users)?state.users:[]).find((u:any)=>u.id===supervisorId)?.name||(supervisorId===String(user.id)?user.name:supervisorId)||supervisorId;
        const order={id,orderType:kind,...(parent?{parentOrderId:parent.id,parentPoNumber:parent.poNumber,additionalReason:reason}:{}),poNumber:'PO-Zi'+String(next).padStart(3,'0'),jobCard:job.no,make:job.vehicle||job.make||'',modelYear,registration:job.reg||job.registration||job.registrationNo||'',vin:job.vin||job.VIN||job.chassis||job.chassisNo||'',colorCode,supervisorId,supervisorName,vendor,remarks:reason,lines,returns:[],status:nil?'NIL – No Purchase Required':'PENDING',nilPaintPurchase:nil,nilDescription:nil?'Leftover Paint':'',locked:true,createdAt:at,createdBy:String(user.id),createdByName:user.name||String(user.id),createdByRole:user.role};
        const issue=paintOrderRules.validateNewOrders([...orders,order],orders);
        if(issue)return reply({ok:false,code:'paint_po_invalid',message:issue},409);
        const receipt={id:'paint-audit-'+c.requestId,requestId:c.requestId,requestFingerprint:fingerprint,type:nil?'NIL_PO_CREATED':kind==='MAIN'?'PO_CREATED':'ADDITIONAL_PO_CREATED',orderId:id,poNumber:order.poNumber,jobCard:job.no,by:String(user.id),byName:user.name||String(user.id),at,reason:reason||'Paint Purchase Order finished',before:null,after:order};
        const sections:any={paintPurchasing:{...paint,schemaVersion:Math.max(1,Number(paint.schemaVersion||0)),orders:[...orders,order],audit:[...audit,receipt]}};
        if(nil){
          const cost=paintOrderRules.costForJob(sections.paintPurchasing.orders,job.no);
          sections.paintCosting={...(state.paintCosting||{}),[job.no]:{...cost,updatedAt:at}};
          sections.jobs=state.jobs.map((j:any)=>j===job?{...j,paintCost:cost.netPaintCost}:j);
        }
        if(colorCode){
          const before=job.colorCode;
          sections.jobs=(sections.jobs||state.jobs).map((j:any)=>j.no===job.no?{...j,colorCode,colourCode:colorCode}:j);
          if(String(before??'')!==colorCode)sections.jobIdentityAudit=[...(Array.isArray(state.jobIdentityAudit)?state.jobIdentityAudit:[]),{id:'paint-color-'+c.requestId,job:job.no,fields:['colorCode'],before:{colorCode:before??null},after:{colorCode},source:'PAINT_PURCHASE_ORDER',by:String(user.id),at}];
        }
        const {data:committed,error}=await admin.rpc('zukait_commit_workshop_state_sections',{p_expected_revision:Number(current.revision),p_changed_by:String(user.id),p_live:[],p_sections:sections,p_removed:[]});
        if(error)throw error;
        if(committed?.ok)return reply({ok:true,receipt,server_revision:committed.revision});
        if(committed?.code!=='conflict')return reply({ok:false,code:'paint_po_commit_unconfirmed'},503);
      }
      return reply({ok:false,code:'paint_po_retry_required'},409);
    }

    // Separate, default-off audited costing route. Never route this through
    // the stock ledger write API or accept browser-supplied workshop state.
    if(action==='consumables_invoice_price_reconcile') {
      const result=await invoicePriceReconcileApi(admin,user,body,{
        enabled:Deno.env.get('ZUKAIT_STOCK_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_STOCK_WRITES_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_PURCHASE_INVOICE_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_INVOICE_PRICE_APPLY_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_INVOICE_PRICE_RECONCILE_ENABLED')==='true',
        sessionHash:await sha256Hex(token),computeLiveStatus
      });
      return reply(result.body,result.status);
    }

    if(action==='consumables_invoice_price_apply') {
      const result=await invoicePriceApplyApi(admin,user,body,{
        enabled:Deno.env.get('ZUKAIT_STOCK_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_STOCK_WRITES_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_PURCHASE_INVOICE_ENABLED')==='true'&&
          Deno.env.get('ZUKAIT_INVOICE_PRICE_APPLY_ENABLED')==='true',
        sessionHash:await sha256Hex(token),computeLiveStatus
      });
      return reply(result.body,result.status);
    }

    // Stock is an isolated, small-table API; NO writes to workshop_state.
    // Both flags default off until the catalog migration and acceptance are complete.
    if(action==='consumables_stock_master') {
      const result=await stockMasterApi(admin,user,body,{enabled:Deno.env.get('ZUKAIT_ACCOUNTANT_STOCK_MASTER_ENABLED')!=='false'&&Deno.env.get('ZUKAIT_STOCK_ENABLED')==='true'&&Deno.env.get('ZUKAIT_STOCK_MASTER_LINK_ENABLED')==='true'&&Deno.env.get('ZUKAIT_STOCK_WRITES_ENABLED')==='true',sessionHash:await sha256Hex(token),computeLiveStatus});
      return reply(result.body,result.status);
    }
    if(action==='consumables_stock') {
      const result=await consumablesStockApi(admin,user,body,{
        enabled:Deno.env.get('ZUKAIT_STOCK_ENABLED')==='true',
        writesEnabled:Deno.env.get('ZUKAIT_STOCK_WRITES_ENABLED')==='true',
        mechanicalWritesEnabled:false,
        masterLinkEnabled:Deno.env.get('ZUKAIT_STOCK_MASTER_LINK_ENABLED')==='true',
        invoiceEnabled:Deno.env.get('ZUKAIT_PURCHASE_INVOICE_ENABLED')==='true',
        countedReads:Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co",
        sessionHash:await sha256Hex(token)
      });
      return reply(result.body,result.status);
    }

    // Notification read acknowledgements are account-scoped. Authentication
    // always resolves the actor from the session, never from a request parameter.
    if (action === 'notification_receipts') {
      // Enforce actor role before validating request fields. Receptionists,
      // Accountants and Mechanical Supervisors have separate API boundaries;
      // no receipt lookup may bypass their existing role restrictions.
      if(user.role==='Receptionist')return reply({ok:false,code:'receptionist_forbidden'},403);
      if(user.role==='Accountant')return reply({ok:false,code:'accountant_forbidden'},403);
      if(user.role==='Mechanical Supervisor')return reply({ok:false,code:'mechanical_role_only'},403);
      if (!['GET','ACK'].includes(body?.operation) ||
          !Object.keys(body||{}).every(k=>['action','operation','ids','through'].includes(k)))
        return reply({ok:false,code:'notification_invalid_request'},400);
      const actorId=String(user.id||'');
      if(!actorId)return reply({ok:false,code:'invalid_session'},401);
      if(body.operation==='GET') {
        const mark=await admin.from('workshop_notification_watermarks')
          .select('read_through_ms').eq('actor_id',actorId).maybeSingle();
        if(mark.error)throw mark.error;
        const ids:string[]=[];
        // PostgREST may cap each request at 1,000 rows regardless of limit().
        // Page the full history so older read events cannot become unread again.
        for(let offset=0;offset<=20000;offset+=1000){
          const receipts=await admin.from('workshop_notification_reads').select('notification_id')
            .eq('actor_id',actorId).order('notification_id',{ascending:true}).range(offset,offset+999);
          if(receipts.error)throw receipts.error;
          const rows=receipts.data||[];
          ids.push(...rows.map((r:any)=>String(r.notification_id)));
          if(rows.length<1000)return reply({ok:true,ids,through:Number(mark.data?.read_through_ms||0)});
        }
        return reply({ok:false,code:'notification_history_limit'},503);
      }
      const ids=body.ids===undefined?[]:body.ids;
      if(!Array.isArray(ids)||ids.length>5000||ids.some((id:any)=>typeof id!=='string'||id.length<1||id.length>256)||
         (body.through!==undefined&&body.through!==null&&(!Number.isSafeInteger(body.through)||body.through<0)))
        return reply({ok:false,code:'notification_invalid_request'},400);
      const {data:ack,error:ackError}=await admin.rpc('zukait_notification_ack',{
        p_actor_id:actorId,p_ids:ids,p_read_through_ms:body.through??null
      });
      if(ackError)throw ackError;
      return reply({ok:true,through:Number(ack?.read_through_ms||0)});
    }

    // Mechanical Supervisors cannot use legacy full-state/bodyshop/financial APIs.
    if (user.role === 'Mechanical Supervisor' && !action.startsWith('mechanical_')) {
      return reply({ok:false,code:'mechanical_role_only'},403);
    }
    if (action.startsWith("mechanical_")) {
      const enabled = Deno.env.get("ZUKAIT_MECHANICAL_ENABLED") === "true";
      if(action==='mechanical_inspection'){
        // V377 is fail-closed until checklist ownership and the atomic
        // inspection RPC are deployed and independently verified.
        // Never route this action through generic Mechanical commands.
        const inspectionEnabled = enabled &&
          Deno.env.get('ZUKAIT_MECHANICAL_INSPECTION_ENABLED') === 'true';
        const storage=inspectionEnabled
          ?createMechanicalInspectionStorage({admin,actor:user,sessionHash:await sha256Hex(token)})
          :{};
        const result=await mechanicalInspectionBoundary(body.command,{
          enabled:inspectionEnabled,policy:{flags:{mechanical:enabled}},
          actor:user,...storage,
          verifySession:createMechanicalInspectionSessionVerifier({
            sessionUser,token,expectedActor:user
          })
        });
        return reply(result.body,result.status);
      }
      if(action==='mechanical_section'){
        const result=await mechanicalSectionApi(admin,user,body,{enabled,qcEnabled:Deno.env.get('ZUKAIT_MECHANICAL_QC_ENABLED')==='true',deliveryEnabled:Deno.env.get('ZUKAIT_MECHANICAL_DELIVERY_ENABLED')==='true',sessionHash:enabled?await sha256Hex(token):'',verifySession:()=>sessionUser(token)});
        if(enabled&&vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_INTAKE_ENABLED')&&result.status===200&&body.command?.operation==='CREATE'){
          try{await captureCommittedVehicleIntake(admin,user,result.body,mechanicalIntakeRecords('CREATE',result.body),{enabled:true,sessionHash:await sha256Hex(token),onFailure:()=>console.warn('vehicle_index_intake_deferred:mechanical')});}
          catch(_){console.warn('vehicle_index_intake_deferred:mechanical');}
        }
        return reply(result.body,result.status);
      }
      if(action==='mechanical_time_management'){
        const result=await mechanicalTimeApi(admin,user,body,{enabled,sessionHash:enabled?await sha256Hex(token):'',verifySession:()=>sessionUser(token),
          commit:async(revision:number,data:any,actorId:string,assignmentId:string)=>{
            const next=Number(revision)+1;
            const {data:committed,error}=await admin.rpc('zukait_mechanical_time_commit',{p_actor:actorId,p_session_hash:await sha256Hex(token),p_expected_revision:Number(revision),p_assignment:assignmentId,p_data:data,p_live:computeLiveStatus(data,next,actorId)});
            if(error)throw error;return committed;
          }});
        return reply(result.body,result.status);
      }
      const result = await mechanicalRoute(admin, user, body, {
        enabled, qcEnabled: Deno.env.get("ZUKAIT_MECHANICAL_QC_ENABLED") === "true", deliveryEnabled: Deno.env.get("ZUKAIT_MECHANICAL_DELIVERY_ENABLED") === "true",
        reportsEnabled: Deno.env.get("ZUKAIT_MECHANICAL_REPORTS_ENABLED") === "true", signaturesEnabled: Deno.env.get("ZUKAIT_MECHANICAL_SIGNATURES_ENABLED") === "true", documentsEnabled: Deno.env.get("ZUKAIT_MECHANICAL_DOCUMENTS_ENABLED") === "true", trackingEnabled: Deno.env.get("ZUKAIT_MECHANICAL_TRACKING_ENABLED") === "true", sessionHash: enabled ? await sha256Hex(token) : "",
        verifySession: () => sessionUser(token)
      });
      return reply(result.body, result.status);
    }

    if (action.startsWith('accountant_bill_')) {
      const enabled = Deno.env.get('ZUKAIT_BILLS_ENABLED') === 'true';
      const result = await billRoute(admin,user,body,{enabled,sessionHash:enabled?await sha256Hex(token):'',secret:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!});
      return reply(result.body,result.status);
    }

    // Owner-approved V398 source includes compact Reception rows and revised one-row browser expectations.
    // V398 exact-source combined QA: Reception compact Delivery Follow-up and Accountant receipts/leave.
    // V398 source gate: the Reception Delivery Follow-up compact table is presentation-only;
    // its server-side promise-date revision guards and permission checks remain unchanged.
    // Accountant leave changes are allowed only through the audited command handler;
    // generic workshop save and Manager operations remain forbidden for Accountant users.
    if(action==="customer_master_search"&&!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
      return reply({ok:false,code:"reception_forbidden"},403);
    if(action==="vehicle_master_history"&&!["Manager","Supervisor","Receptionist"].includes(String(user.role)))return reply({ok:false,code:"vehicle_history_forbidden"},403);
    if(action==="customer_confirm_visit"&&user.role!=="Manager")return reply({ok:false,code:"customer_master_manager_required"},403);
    if(action==="customer_profile_search"&&!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
      return reply({ok:false,code:"reception_forbidden"},403);
    if (user.role === 'Accountant' || action.startsWith('accountant_')) {
      try {const result=await accountantApi(admin,user,body,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,Date.now(),{computeLiveStatus,coalesceContextReads:Deno.env.get('ZUKAIT_ACCOUNTANT_COALESCE_READS')==='true'||(Deno.env.get('SUPABASE_URL')?.replace(/\/$/,'')==='https://pjknotnjkufadqavcmii.supabase.co'&&Deno.env.get('ZUKAIT_ACCOUNTANT_COALESCE_READS')!=='false'),contextProject:Deno.env.get('SUPABASE_URL')||''});return reply(result.body,result.status);}
      catch(error){const result=accountantError(error);return reply(result.body,result.status);}
    }

    if (user.role === "Receptionist" && !receptionistRequestAllowed(action, body)) {
      return reply({ok:false, code:"receptionist_forbidden"}, 403);
    }

    if ((action === "qc_delivery" || action === "receptionist_deliver") && body.operation === "DELIVER" && Deno.env.get("ZUKAIT_MECHANICAL_ENABLED") === "true" && Deno.env.get("ZUKAIT_MECHANICAL_QC_ENABLED") === "true" && Deno.env.get("ZUKAIT_MECHANICAL_DELIVERY_ENABLED") === "true") {
      const decision = await mechanicalLegacyDeliveryCheck(admin,user,body,{enabled:true,qcEnabled:true,deliveryEnabled:true,sessionHash:await sha256Hex(token)});
      if(decision) return reply(decision.body,decision.status);
    }

    if (action === "vehicle_master_direct_job_role") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
        return reply({ok:false,code:"reception_forbidden"},403);
      if (typeof body.request_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.request_id) ||
          !["CUSTOMER","CLAIM_CONTACT","REPRESENTATIVE","UNKNOWN"].includes(body.customer_role) ||
          Object.keys(body).some(k => !["action","request_id","customer_role"].includes(k)))
        return reply({ok:false,code:"invalid_customer_role"},400);
      const {data,error}=await admin.rpc("zukait_vehicle_record_direct_job_role",{
        p_request_id:body.request_id,p_actor_id:String(user.id),p_role:body.customer_role
      });
      if(error) throw error;
      return reply(data,data?.ok?200:403);
    }

    if (action === "vehicle_master_customer_role") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
        return reply({ok:false,code:"reception_forbidden"},403);
      if(typeof body.rc_no!=="string" || body.rc_no.length>80 ||
         typeof body.customer_role!=="string" ||
         !["CUSTOMER","CLAIM_CONTACT","REPRESENTATIVE","UNKNOWN"].includes(body.customer_role) ||
         Object.keys(body).some(k=>!["action","rc_no","customer_role"].includes(k)))
        return reply({ok:false,code:"invalid_customer_role"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_record_customer_role",{
        p_rc_no:body.rc_no,p_actor_id:String(user.id),p_role:body.customer_role
      });
      if(error) {
        if(error.code==="42883"||error.code==="PGRST202")
          return reply({ok:false,code:"vehicle_master_not_ready"},503);
        throw error;
      }
      return reply(data,data?.ok?200:403);
    }

    if (action === "vehicle_master_verify") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
        return reply({ok:false,code:"reception_forbidden"},403);
      if (typeof body.registration!=="string" || body.registration.length>80 ||
          typeof body.vehicle_id!=="string" || !/^[a-f0-9-]{36}$/i.test(body.vehicle_id) ||
          typeof body.vin!=="string" || body.vin.length>64 ||
          Object.keys(body).some(k=>!["action","registration","vehicle_id","vin"].includes(k)))
        return reply({ok:false,code:"invalid_vehicle_confirmation"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_verify_match",{
        p_registration:body.registration,p_vehicle_id:body.vehicle_id,p_vin:body.vin
      });
      if(error) {
        if(error.code==="42883"||error.code==="PGRST202")
          return reply({ok:true,available:false,verified:false});
        throw error;
      }
      return reply({ok:true,available:true,verified:data===true});
    }

    if (action === "customer_confirm_visit") {
      if(user.role!=="Manager")return reply({ok:false,code:"customer_master_manager_required"},403);
      const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
      if(Object.keys(body).some(k=>!["action","source_kind","source_id","customer_id","expected_name","expected_mobile","request_id","reason"].includes(k))||
        !["RECEPTION","DIRECT_JOB"].includes(body.source_kind)||typeof body.source_id!=="string"||body.source_id.trim().length<1||body.source_id.length>80||
        !uuid(body.customer_id)||!uuid(body.request_id)||typeof body.expected_name!=="string"||body.expected_name.trim().length<1||body.expected_name.length>200||
        typeof body.expected_mobile!=="string"||body.expected_mobile.length>80||typeof body.reason!=="string"||body.reason.trim().length<1||body.reason.length>500)
        return reply({ok:false,code:"customer_master_invalid_confirmation"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",{p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed||cap.manager!==true)return reply({ok:false,code:"customer_master_manager_required"},403);
      const {data,error}=await admin.rpc("zukait_customer_confirm_visit",{p_actor:String(user.id),p_source_kind:body.source_kind,p_source_id:body.source_id,
        p_expected_name:body.expected_name,p_expected_mobile:body.expected_mobile,p_customer_id:body.customer_id,p_request_id:body.request_id,p_reason:body.reason});
      if(error){
        if(error.code==="42883"||error.code==="PGRST202")return reply({ok:false,code:"customer_master_not_ready"},503);
        const code=String(error.message||"").match(/customer_master_[a-z_]+/)?.[0];
        if(code)return reply({ok:false,code},code==="customer_master_manager_required"?403:409);
        throw error;
      }
      return reply(data,data?.ok===true?200:409);
    }
    if (action === "customer_profile_search") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"reception_forbidden"},403);
      if(Object.keys(body).some(k=>!["action","query","page"].includes(k))||typeof body.query!=="string"||
         body.query.trim().length<3||body.query.length>80||!Number.isInteger(body.page)||body.page<0||body.page>100)
        return reply({ok:false,code:"customer_master_invalid_search"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",{p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_customer_profile_search",{p_actor:String(user.id),p_query:body.query.trim(),p_page:body.page});
      if(error){if(error.code==="42883"||error.code==="PGRST202")return reply({ok:true,available:false,rows:[]});throw error;}
      return reply({ok:true,available:true,...data});
    }
    if(action==="vehicle_master_history"){
      if(!["Manager","Supervisor","Receptionist"].includes(String(user.role))||(body.section==="ownership"&&user.role!=="Manager"))return reply({ok:false,code:"vehicle_history_forbidden"},403);
      if(Object.keys(body).some(k=>!["action","vehicle_id","section","page"].includes(k))||
        typeof body.vehicle_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.vehicle_id)||
        !["visits","repairs","checklists","registrations","ownership"].includes(body.section)||!Number.isInteger(body.page)||body.page<0||body.page>100)
        return reply({ok:false,code:"vehicle_history_invalid_filter"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",{p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"vehicle_history_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_master_history",{p_actor:String(user.id),p_vehicle:body.vehicle_id,p_section:body.section,p_page:body.page});
      if(error){if(error.code==="42883"||error.code==="PGRST202")return reply({ok:true,available:false,rows:[]});throw error;}
      return reply({ok:true,available:true,...data});
    }
    if (action === "vehicle_model_index") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role)))return reply({ok:false,code:"reception_forbidden"},403);
      if(Object.keys(body).some(k=>!["action","kind","make","model","from","to","list","page"].includes(k))||
       !["makes","models","vehicles","parts","detail"].includes(body.kind)||
       !["make","model","list"].every(k=>typeof body[k]==="string"&&body[k].length<=120)||
       !["from","to","page"].every(k=>Number.isInteger(body[k]))||body.page<0||body.page>100)
       return reply({ok:false,code:"invalid_vehicle_model_filter"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",{p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_model_index",{p_kind:body.kind,p_make:body.make,p_model:body.model,p_from:body.from,p_to:body.to,p_list:body.list,p_page:body.page});
      if(error){if(error.code==="42883"||error.code==="PGRST202")return reply({ok:true,available:false,rows:[]});throw error;}
      return reply({ok:true,available:true,...data});
    }

    if (action === "vehicle_master_search" || action === "vehicle_master_profile") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"reception_forbidden"},403);
      const profile=action==="vehicle_master_profile";
      const allowed=profile?["action","registration","vehicle_id"]:["action","registration","page"];
      if(typeof body.registration!=="string"||body.registration.trim().length<2||body.registration.length>80||
        Object.keys(body).some(k=>!allowed.includes(k))||
        (profile ? typeof body.vehicle_id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.vehicle_id) : !Number.isInteger(body.page)||body.page<0||body.page>100))
        return reply({ok:false,code:"invalid_registration"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",{p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=profile?await admin.rpc("zukait_vehicle_master_selected_profile",{p_actor:String(user.id),p_vehicle:body.vehicle_id,p_registration:body.registration}):
        await admin.rpc("zukait_vehicle_master_number_search",{p_registration:body.registration,p_page:body.page});
      if(error){if(error.code==="42883"||error.code==="PGRST202")return reply({ok:true,available:false,candidates:[]});throw error;}
      return reply(profile?{ok:true,available:true,vehicle:data}:{ok:true,available:true,...data});
    }

    if (action === "vehicle_master_candidates") {
      // Read-only vehicle candidates. Never expose old owners, claims or invoices.
      // The private Vehicle Master schema is an optional separately gated migration.
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role)))
        return reply({ok:false,code:"reception_forbidden"},403);
      if (typeof body.registration !== "string" || body.registration.trim().length < 1 ||
          body.registration.length > 80 || Object.keys(body).some(k => !["action","registration"].includes(k)))
        return reply({ok:false,code:"invalid_registration"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if (capError) throw capError;
      if (!cap?.allowed) return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_lookup_candidates",
        {p_registration:body.registration});
      if(error){
        // No migration yet: do not pretend a match or reveal unrelated records.
        if(error.code==="42883"||error.code==="PGRST202")
          return reply({ok:true,available:false,match:"unavailable",candidates:[]});
        throw error;
      }
      return reply({ok:true,available:true,...data});
    }

    if (action === "vehicle_lookup") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"reception_forbidden"},403);
      if (typeof body.registration !== "string" || body.registration.trim().length < 1 || body.registration.length > 80 ||
          Object.keys(body).some(k => !["action","registration"].includes(k))) return reply({ok:false,code:"invalid_registration"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if (capError) throw capError;
      if (!cap?.allowed) return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_vehicle_lookup",{p_registration:body.registration});
      if (error) throw error;
      return reply({ok:true,...data});
    }

    if (action === "customer_master_search") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"reception_forbidden"},403);
      if (Object.keys(body).some(k=>!["action","source","query","page"].includes(k)) ||
          !["checklists","direct-jobs"].includes(body.source) ||
          typeof body.query!=="string" || body.query.trim().length<3 || body.query.length>80 ||
          !Number.isInteger(body.page) || body.page<0 || body.page>100)
        return reply({ok:false,code:"customer_master_invalid_search"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if(capError)throw capError;
      if(!cap?.allowed)return reply({ok:false,code:"reception_forbidden"},403);
      const {data,error}=await admin.rpc("zukait_customer_visit_search",{
        p_source:body.source,p_query:body.query.trim(),p_page:body.page
      });
      if(error){
        if(error.code==="42883"||error.code==="PGRST202")return reply({ok:true,available:false,rows:[]});
        throw error;
      }
      return reply({ok:true,available:true,...data});
    }

    if (action === "reception_ready_whatsapp_read" || action === "reception_ready_whatsapp_confirm") {
      // Receipts use immutable job IDs and the verified state revision. They do not mutate workshop_state or numbering.
      const result=await readyWhatsappApi(databaseAdmin,user,body);
      return reply(result.body,result.status);
    }

    if (action === "reception_dashboard") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"reception_forbidden"},403);
      if (Object.keys(body).some(k => !["action","section","search","month","from","to","page","missing_only","dated_only","checklist_status","company_filter"].includes(k))
          || JSON.stringify(body).length > 2500) return reply({ok:false,code:"reception_invalid_filter"},400);
      const {data:cap,error:capError}=await admin.rpc("zukait_reception_command",
        {p_actor_id:String(user.id),p_command:{operation:"CAPABILITIES"}});
      if (capError) throw capError;
      if (!cap?.allowed) return reply({ok:false,code:"reception_forbidden"},403);
      const {data:state,error:stateError}=await admin.from("workshop_state")
        .select("jobs:data->jobs,assign:data->assign,sessions:data->sessions").eq("id","main").single();
      if (stateError) throw stateError;
      // Page through authoritative Reception cases; never silently drop old
      // checklist numbers from totals or searches.
      const receptionRows:any[]=[];
      for(let offset=0;offset<=50000;offset+=500){
        const {data:chunk,error}=await admin.from("workshop_receptions")
          .select("rc_no,sequence_no,insurance_id,details,location,outcome,approval_status,job_card,job_type,received_at,repair_status,repair_notes,released_date,release_remark")
          .order("sequence_no",{ascending:false}).range(offset,offset+499);
        if(error)throw error;
        receptionRows.push(...(chunk||[]));
        if((chunk||[]).length<500)break;
        if(offset>=50000)return reply({ok:false,code:"reception_dashboard_limit"},503);
      }
      const {data:insurance,error:insuranceError}=await admin.from("workshop_insurance_companies").select("id,name");
      if(insuranceError)throw insuranceError;
      const insuranceById=new Map((insurance||[]).map((c:any)=>[String(c.id),String(c.name)]));
      const {data:existingLinks,error:linkError}=await admin.from("workshop_reception_existing_job_links").select("rc_no,job_card");
      if(linkError)throw linkError;
      const linkByRc=new Map((existingLinks||[]).map((x:any)=>[String(x.rc_no),String(x.job_card)]));
      const safeCases=receptionRows.map(r=>({...r,job_card:r.job_card||linkByRc.get(String(r.rc_no))||null,manually_linked:linkByRc.has(String(r.rc_no)),insurance_company:insuranceById.get(String(r.insurance_id))||""}));
      const dashboardState=Object.hasOwn(state,"jobs")?{jobs:state.jobs,assign:state.assign,sessions:state.sessions}:state.data;
      const projected=receptionDashboardProjection(dashboardState,safeCases,{
        section:body.section,search:body.search,month:body.month,from:body.from,to:body.to,
        page:body.page,missing_only:body.missing_only,dated_only:body.dated_only,checklist_status:body.checklist_status,company_filter:body.company_filter
      },Date.now(),numberCodec?numberCodec.publicNumber:(value:any)=>value);
      const withWhatsapp=await attachWhatsappStatus(databaseAdmin,user,projected);
      return reply(withWhatsapp,projected.ok?200:400);
    }

    if(action==='insurance_dashboard'){
      if(user.role!=='Manager')return reply({ok:false,code:'insurance_manager_required'},403);
      if(Object.keys(body).some(k=>!['action','section','company','month','from','to','page','search'].includes(k))||JSON.stringify(body).length>2500)return reply({ok:false,code:'insurance_invalid_filter'},400);
      const {data:current,error:readError}=await admin.from('workshop_state').select('jobs:data->jobs').eq('id','main').single();
      if(readError)throw readError;
      // The insurance list uses jobs, not the full workshop JSON payload.
      // Allow old full-state fixtures without changing production projection.
      const insuranceState=Array.isArray(current?.jobs)?{jobs:current.jobs}:current?.data;
      if(!Array.isArray(insuranceState?.jobs))throw Error('insurance_projection_unavailable');
      const cases:any[]=[];
      for(let offset=0;offset<=50000;offset+=500){
        const {data:chunk,error}=await admin.from('workshop_receptions').select('rc_no,job_card,job_type,details,location,outcome,approval_status,repair_status,released_date,insurance_id').order('sequence_no',{ascending:false}).range(offset,offset+499);
        if(error)throw error;cases.push(...(chunk||[]));if((chunk||[]).length<500)break;
        if(offset>=50000)return reply({ok:false,code:'insurance_dashboard_limit'},503);
      }
      const {data:companies,error}=await admin.from('workshop_insurance_companies').select('id,name,active');if(error)throw error;
      const names=new Map((companies||[]).map((c:any)=>[c.id,c.name]));
      const result=insuranceProjection(insuranceState,cases.map(r=>({...r,insurance_company:names.get(r.insurance_id)||''})),{...body,companyNames:(companies||[]).filter((c:any)=>c.active!==false).map((c:any)=>c.name)});
      if(result.ok&&result.rows?.length){
        // Fetch approval evidence only for the visible page: no repeated full-table history scan.
        const rcByJob=new Map(cases.filter(r=>r.job_card).map(r=>[String(r.job_card).toUpperCase(),r.rc_no]));
        const rcNumbers=[...new Set(result.rows.map((r:any)=>rcByJob.get(String(r.job_card).toUpperCase())).filter(Boolean))];
        if(rcNumbers.length){
          const {data:approvals,error:approvalError}=await admin.from('workshop_reception_approvals')
            .select('rc_no,approval_date,id').in('rc_no',rcNumbers).order('id',{ascending:true}).limit(1000);
          if(approvalError)throw approvalError;
          if((approvals||[]).length===1000)return reply({ok:false,code:'insurance_approval_history_limit'},503);
          const firstApproval=new Map();
          for(const a of approvals||[])if(!firstApproval.has(a.rc_no))firstApproval.set(a.rc_no,a.approval_date);
          for(const row of result.rows)row.approval_date=firstApproval.get(rcByJob.get(String(row.job_card).toUpperCase()))||'';
        }
      }
      return reply(result,result.ok?200:400);
    }
    if(action==='insurance_lpo'){
      if(user.role!=='Manager')return reply({ok:false,code:'insurance_manager_required'},403);
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error}=await admin.from('workshop_state').select('revision,data').eq('id','main').single();if(error)throw error;
        const result=insuranceLpoTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},409);
        if(result.duplicate)return reply({ok:true,duplicate:true,job:result.job,server_revision:current.revision});
        const next=Number(current.revision||0)+1;
        const live=computeLiveStatus(result.data,next,user.id);
        if(!live.length)return reply({ok:false,code:'insurance_live_status_unavailable'},503);
        const {data:committed,error:commitError}=await admin.rpc('zukait_commit_workshop_state_sections',{p_expected_revision:Number(current.revision||0),...sharedWorkshopSections(current.data,result.data),p_changed_by:user.id,p_live:live});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,job:result.job,server_revision:committed.revision||next});
        if(committed?.code!=='conflict')return reply({ok:false,code:'insurance_lpo_commit_failed'},409);
      }
      return reply({ok:false,code:'insurance_lpo_conflict'},409);
    }

    if(action==='reception_vehicle_movement'){
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error}=await admin.from('workshop_state').select('revision,data').eq('id','main').single();if(error)throw error;
        const result=vehicleMovement(current.data,user,body);if(!result.ok)return reply({ok:false,code:result.code},409);
        if(result.duplicate)return reply({ok:true,duplicate:true,job:result.job});
        const live=computeLiveStatus(result.data,Number(current.revision)+1,user.id);if(!live.length)return reply({ok:false,code:'movement_live_unavailable'},503);
        const {data:saved,error:saveError}=await admin.rpc('zukait_commit_workshop_state_sections',{p_expected_revision:Number(current.revision),...sharedWorkshopSections(current.data,result.data),p_changed_by:user.id,p_live:live});if(saveError)throw saveError;
        if(saved?.ok)return reply({ok:true,job:result.job});if(saved?.code!=='conflict')return reply({ok:false,code:'movement_save_failed'},409);
      }return reply({ok:false,code:'movement_conflict'},409);
    }
    if (action === "reception_promise_date") {
      if (!["Manager","Supervisor"].includes(String(user.role))) return reply({ok:false,code:"reception_promise_forbidden"},403);
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error:readError}=await admin.from("workshop_state")
          .select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=receptionPromiseTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},/forbidden/.test(result.code)?403:409);
        if(result.duplicate)return reply({ok:true,duplicate:true,job_card:result.job_card,promise_date:result.promise_date,server_revision:current.revision});
        const nextRevision=Number(current.revision||0)+1;
        const live=computeLiveStatus(result.data,nextRevision,String(user.id));
        if(!live.length)return reply({ok:false,code:"reception_live_status_unavailable"},503);
        const {data:committed,error:commitError}=await admin.rpc('zukait_commit_workshop_state_sections',{
          p_expected_revision:Number(current.revision||0),...sharedWorkshopSections(current.data,result.data),p_changed_by:String(user.id),p_live:live});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,job_card:result.job_card,promise_date:result.promise_date,server_revision:committed.revision||nextRevision});
        if(committed?.code!=="conflict")return reply({ok:false,code:"reception_promise_commit_failed"},409);
      }
      return reply({ok:false,code:"reception_promise_conflict"},409);
    }

    if (action === "receptionist_delivery_list" || action === "receptionist_deliver") {
      if (user.role !== "Receptionist") return reply({ok:false, code:"receptionist_forbidden"},403);
      if (action === "receptionist_delivery_list") {
        // Read-only QC readiness needs only jobs, assignments and sessions.
        // Never change the full-state CAS required for delivery mutations.
        const {data:listing,error:listingError}=await admin.from("workshop_state")
          .select("jobs:data->jobs,assign:data->assign,sessions:data->sessions").eq("id","main").single();
        if (listingError) throw listingError;
        const projected=Array.isArray(listing?.jobs)?listing:listing?.data;
        if (!Array.isArray(projected?.jobs)) throw Error("receptionist_delivery_projection_unavailable");
        return reply({ok:true,rows:receptionistDeliveryList(projected)});
      }
      for (let attempt=0; attempt<8; attempt++) {
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if (readError) throw readError;
        const result = receptionistDeliveryTransition(current.data, user, body, Date.now());
        if (!result.ok) return reply({ok:false,code:result.code}, result.code === "receptionist_forbidden"?403:409);
        if (result.duplicate) return reply({ok:true,duplicate:true,job:receptionistDeliveryRow(current.data,result.job)});
        const live=computeLiveStatus(result.data,Number(current.revision||0)+1,user.id);
        if (!live.length) return reply({ok:false,code:"receptionist_live_status_unavailable"},503);
        const {data:committed,error:commitError}=await admin.rpc("zukait_commit_workshop_state_sections",{
          p_expected_revision:Number(current.revision||0),p_sections:{jobs:result.data.jobs},p_removed:[],p_changed_by:user.id,p_live:live});
        if (commitError) throw commitError;
        if (committed?.ok) return reply({ok:true,job:receptionistDeliveryRow(result.data,result.job)});
        if (committed?.code !== "conflict") return reply({ok:false,code:"receptionist_delivery_unavailable"},503);
      }
      return reply({ok:false,code:"receptionist_delivery_conflict"},409);
    }


    if(action==="estimate_delete_draft"){
      if(!["Manager","Supervisor","Receptionist"].includes(String(user.role)))return reply({ok:false,code:"estimate_delete_forbidden"},403);
      const id=String(body.estimate_id||"");
      const {data:allocation,error:allocationError}=await admin.from("workshop_v2_estimate_numbers").select("client_key,estimate_no,created_by").eq("client_key",id).maybeSingle();
      if(allocationError)throw allocationError;
      const {data:links,error:linkError}=await admin.from("workshop_reception_estimates").select("estimate_id").eq("estimate_id",id).limit(1);
      if(linkError)throw linkError;
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();if(error)throw error;
        const change:any=estimateDraftDeleteTransition(current.data,allocation,Boolean(links?.length),user,body,Date.now());
        if(!change.ok)return reply({ok:false,code:change.code},/forbidden/.test(change.code)?403:409);
        if(change.duplicate)return reply({ok:true,deleted_id:id,duplicate:true,server_revision:current.revision});
        const live=computeLiveStatus(change.data,Number(current.revision)+1,user.id);
        if(!live.length)return reply({ok:false,code:"estimate_delete_live_unavailable"},503);
        const {data:committed,error:commitError}=await admin.rpc("zukait_commit_workshop_state_v2",{p_expected_revision:Number(current.revision),p_data:change.data,p_changed_by:user.id,p_live:live});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,deleted_id:id,server_revision:committed.revision});
        if(committed?.code!=="conflict")return reply({ok:false,code:"estimate_delete_unavailable"},409);
      }
      return reply({ok:false,code:"estimate_delete_conflict"},409);
    }

    if(action==='reception_estimate'){
      if(!['Manager','Supervisor','Receptionist'].includes(String(user.role)))return reply({ok:false,code:'reception_forbidden'},403);
      if(!body.command||typeof body.command!=='object'||Array.isArray(body.command)||JSON.stringify(body.command).length>64000)return reply({ok:false,code:'reception_invalid_command'},400);
      const {data:estimateState,error:estimateStateError}=await admin.from('workshop_state').select('estimateDraftDeletes:data->estimateDraftDeletes').eq('id','main').single();if(estimateStateError)throw estimateStateError;
      const deletedDrafts=(Object.hasOwn(estimateState,'estimateDraftDeletes')?estimateState.estimateDraftDeletes:estimateState.data?.estimateDraftDeletes)||[];
      if(['SAVE','ALLOCATE'].includes(body.command.operation)&&deletedDrafts.some((e:any)=>String(e.estimateId)===String(body.command.client_key)))return reply({ok:false,code:'estimate_draft_deleted'},409);
      const {data,error}=await admin.rpc('zukait_reception_estimate_command',{p_actor_id:String(user.id),p_command:body.command});
      if(error){const code=String(error.message||'').match(/job_identity_[a-z0-9_]+|job_number_[a-z0-9_]+|job_edit_manager_required|reception_[a-z0-9_]+|insurance_job_requires_approved_reception/)?.[0]||'reception_unavailable';return reply({ok:false,code},/forbidden/.test(code)?403:409);}
      return reply(body.command.operation==='GET'?{...data,deleted_drafts:deletedDrafts.filter((e:any)=>e.receptionNo===body.command.rc_no||e.createdBy===user.id)}:data);
    }
    if(action==='job_number_available'){
      if(!['Manager','Supervisor','Receptionist','Mechanical Supervisor'].includes(user.role))return reply({ok:false,code:'reception_forbidden'},403);
      if(typeof body.number!=='string'||!/^[A-Za-z0-9][A-Za-z0-9/-]{0,39}$/.test(body.number))return reply({ok:false,code:'job_number_invalid'},400);
      const {data,error}=await admin.rpc('zukait_job_number_available',{p_number:body.number});if(error)throw error;return reply(data);
    }
    if (action === "reception") {
      // Caller identity comes only from the verified, active staff session.
      // SQL validates the current role/designation again and owns all writes.
      const command = body?.command;
      if (!command || typeof command !== "object" || Array.isArray(command) || JSON.stringify(command).length > 24000) {
        return reply({ok:false,code:"reception_invalid_command"},400);
      }
      const operation = String(command.operation||"").toUpperCase();
      const procedure = operation==="LINK_EXISTING_JOB" ? "zukait_reception_link_existing_job" : ["CORRECT_EXISTING_JOB_LINK","UNLINK_EXISTING_JOB"].includes(operation) ? "zukait_reception_correct_existing_job_link" : "zukait_reception_command";
      const {data:rpcData,error} = await admin.rpc(procedure,{p_actor_id:String(user.id),p_command:command});
      let data=rpcData;
      if (error) {
        const code = String(error.message || "").match(/job_identity_[a-z0-9_]+|job_number_[a-z0-9_]+|job_edit_manager_required|reception_[a-z0-9_]+|insurance_job_requires_approved_reception/)?.[0];
        if (code) return reply({ok:false,code:code==='job_number_duplicate'?'reception_job_number_exists':code}, /forbidden|manager_required/.test(code)?403:/not_found/.test(code)?404:409);
        console.error("reception_command_failed",error);
        return reply({ok:false,code:"reception_unavailable"},503);
      }
      if(vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_INTAKE_ENABLED')&&data?.ok===true&&['CREATE','CREATE_DIRECT_JOB','CREATE_EXTERNAL_JOB','CREATE_CHECKLIST_JOB','CREATE_JOB'].includes(operation)){
        try{await captureCommittedVehicleIntake(admin,user,data,receptionIntakeRecords(operation,data),{enabled:true,sessionHash:await sha256Hex(token),onFailure:()=>console.warn('vehicle_index_intake_deferred:reception')});}
        catch(_){console.warn('vehicle_index_intake_deferred:reception');}
      }
      if(String(command.operation||"").toUpperCase()==="GET"&&data?.record&&!data.record.job_card){
        const {data:linked,error:linkReadError}=await admin.from("workshop_reception_existing_job_links").select("job_card").eq("rc_no",String(data.record.rc_no)).maybeSingle();
        if(linkReadError)throw linkReadError;
        if(linked?.job_card)data={...data,record:{...data.record,job_card:linked.job_card}};
      }
      let response=user.role === "Receptionist" ? receptionistProjection(data) : data;
      if(String(command.operation||"").toUpperCase()==="GET"&&data?.record?.job_card){
        const {data:snapshot,error:deliveryError}=await admin.from("workshop_state").select("jobs:data->jobs").eq("id","main").single();
        const job=!deliveryError?((snapshot?.jobs??snapshot?.data?.jobs)||[]).find((j:any)=>String(j.no)===String(data.record.job_card)):null;
        response=job?{...response,linked_job:{no:job.no,delivered:job.delivered===true,status:job.delivered?"Delivered":String(job.status||"Open"),deliveredAt:job.deliveredAt||null,deliveryDate:job.deliveryDate||null}}:{...response,delivery_status_unavailable:true};
      }
      return reply(response);
    }

    // Production row writes require explicit activation after migration and acceptance.
    const timeRowsProject = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
    const qaTimeRows = (timeRowsProject === "https://omqgkqknbdcnotabffek.supabase.co" &&
      Deno.env.get("ZUKAIT_QA_COMPACT_EMPLOYEE_TIME_ENABLED") === "true") ||
      (timeRowsProject === "https://pjknotnjkufadqavcmii.supabase.co" &&
       Deno.env.get("ZUKAIT_PRODUCTION_TIME_ROWS_ENABLED") === "true");

    if (action === "employee_time_action") {
      const projectUrl = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "");
      const compactTimerProject = projectUrl === "https://pjknotnjkufadqavcmii.supabase.co" ||
        (projectUrl === "https://omqgkqknbdcnotabffek.supabase.co" &&
         Deno.env.get("ZUKAIT_QA_COMPACT_EMPLOYEE_TIME_ENABLED") === "true");
      const useCompactTime = compactTimerProject &&
        Deno.env.get("ZUKAIT_COMPACT_EMPLOYEE_TIME_ENABLED") !== "false" &&
        ["START","PAUSE","FINISH","STOP_ID001"].includes(String(body.event_type).toUpperCase());
      const rowWrite = qaTimeRows;
      const reducedRead = rowWrite || (useCompactTime && Deno.env.get("ZUKAIT_EMPLOYEE_TIME_REDUCED_READ_ENABLED") === "true");
      for(let attempt=0;attempt<8;attempt++){
        const {data:raw,error:readError}=await admin.from("workshop_state").select(reducedRead ? ["revision",...timerSections.map(key=>key+":data->"+key)].join(",") : "revision,data").eq("id","main").single();
        const current:any = reducedRead && raw ? {revision:(raw as unknown as {revision:unknown}).revision,data:Object.fromEntries(timerSections.map(key=>[key,(raw as any)[key]]))} : raw;
        if(readError)throw readError;
        if(reducedRead && (!current || !Number.isSafeInteger(Number(current.revision)) || Number(current.revision)<1 || !["users","sessions","assign","jobs"].every(key=>Array.isArray(current.data[key])))) return reply({ok:false,code:"employee_time_reduced_read_invalid_state"},503);
        if(recoverStalePause){
          const d=current.data;
          const actor=String(user.id),job=String(body.job);
          const assignments=(Array.isArray(d?.assign)?d.assign:[]).filter((a:any)=>String(a?.id)===String(body.assignment_id));
          const sessions=(Array.isArray(d?.sessions)?d.sessions:[]).filter((s:any)=>String(s?.id)===String(body.session_id));
          const jobs=(Array.isArray(d?.jobs)?d.jobs:[]).filter((j:any)=>String(j?.no)===job);
          const a=assignments[0],s=sessions[0],at=Number(body.client_time);
          const receipts=(Array.isArray(d?.employeeTimeActionAudit)?d.employeeTimeActionAudit:[]).filter((x:any)=>String(x?.id)===String(body.action_id));
          if(receipts.length || assignments.length!==1 || sessions.length!==1 || jobs.length!==1 ||
             String(a.emp)!==actor || String(s.emp)!==actor || String(a.job)!==job || String(s.job)!==job ||
             String(s.assignmentId)!==String(a.id) || a.cancelled || a.completed || s.cancelled ||
             s.end!=null || !Number.isFinite(Number(s.start)) || at<Number(s.start) || at>Date.now())
            return reply({ok:false,code:"job_identity_stale"},409);
        }
        const recoveryAt=Date.now();
        const result:any=employeeTimeTransition(current.data,user,body,recoverStalePause?Number(body.client_time):recoveryAt);
        if(recoverStalePause&&result.ok&&!result.duplicate&&result.audit){
          result.audit.recoveredAt=recoveryAt;
          result.audit.serverAt=recoveryAt;
        }
        if(!result.ok)return reply({ok:false,code:result.code,server_time:Date.now()},result.code==="employee_time_forbidden"?403:409);
        if(result.duplicate){
          const row=computeLiveStatus(current.data,Number(current.revision||0),String(user.id)).find((x:any)=>String(x.employee_id)===String(user.id))||null;
          const session=(current.data.sessions||[]).find((x:any)=>String(x.emp)===String(user.id)&&String(x.id)===String(result.audit?.sessionId))||null;
          const assignment=(current.data.assign||[]).find((x:any)=>String(x.emp)===String(user.id)&&String(x.id)===String(result.audit?.assignmentId))||null;
          const closed_sessions=(current.data.sessions||[]).filter((x:any)=>String(x.emp)===String(user.id)&&(result.audit?.autoStoppedSessionIds||[]).includes(String(x.id)));
          const closed_assignments=(current.data.assign||[]).filter((x:any)=>String(x.emp)===String(user.id)&&(result.audit?.autoStoppedAssignmentIds||[]).includes(String(x.id)));
          return reply({ok:true,duplicate:true,status:row?.status||result.status,live_row:row,session,assignment,closed_sessions,closed_assignments,audit:result.audit,server_revision:current.revision,server_time:Date.now()});
        }
        const nextRevision=Number(current.revision||0)+1;
        const live=computeLiveStatus(result.data,nextRevision,String(user.id));
        const patch = rowWrite ? workshopTimeRows(current.data,result.data,timerSections.filter(key=>key!=="users")) : null;
        if(rowWrite && !patch) return reply({ok:false,code:"employee_time_row_write_unsupported"},409);
        const sections = !rowWrite && useCompactTime ? employeeTimeSections(current.data, result.data) : null;
        if(reducedRead && !rowWrite && sections === null) return reply({ok:false,code:"employee_time_reduced_read_unsupported"},409);
        const commitArgs = {p_expected_revision:Number(current.revision||0),p_changed_by:String(user.id),p_live:live};
        const {data:committed,error:commitError} = rowWrite
          ? await admin.rpc("zukait_commit_workshop_time_rows",{p_expected_revision:commitArgs.p_expected_revision,p_actor:user.id,p_kind:"employee",p_patch:patch})
          : sections !== null
          ? await admin.rpc("zukait_commit_workshop_employee_time_sections",{...commitArgs,p_sections:sections})
          : await admin.rpc(useCompactTime ? "zukait_commit_workshop_employee_time_supported" : "zukait_commit_workshop_state_v2",{...commitArgs,p_data:result.data});
        if(commitError)throw commitError;
        if(committed?.ok){
          const row=live.find((x:any)=>String(x.employee_id)===String(user.id))||null;
          return reply({ok:true,status:row?.status||result.status,job_no:row?.job_no||"",session_id:row?.session_id||"",assignment_id:row?.assignment_id||"",live_row:row,session:result.session,assignment:result.assignment,closed_sessions:result.closedSessions||[],closed_assignments:result.closedAssignments||[],audit:result.audit,server_revision:committed.revision||nextRevision,server_time:Date.now()});
        }
        if(committed?.code!=="conflict")return reply({ok:false,code:committed?.code||"employee_time_commit_failed"},409);
      }
      return reply({ok:false,code:"employee_time_conflict"},409);
    }

    if (action === "time_management") {
      const rowWrite = qaTimeRows &&
        ["ADD","REDUCE","SPLIT","CANCEL_UNSTARTED","ALLOCATE_NEW"].includes(body.operation);
      if(body.operation==="ALLOCATE_NEW" && !rowWrite) return reply({ok:false,code:"time_allocation_not_enabled"},403);
      for (let attempt=0;attempt<8;attempt++) {
        const {data:raw,error:readError}=await admin.from("workshop_state").select(rowWrite ? ["revision",...allocationSections.map(key=>key+":data->"+key)].join(",") : "revision,data").eq("id","main").single();
        if(readError)throw readError;
        const current:any = rowWrite && raw ? {revision:(raw as any).revision,
          data:Object.fromEntries(allocationSections.filter(key=>(raw as any)[key]!=null).map(key=>[key,(raw as any)[key]]))} : raw;
        if(rowWrite && !["users","jobs","assign","sessions"].every(key=>Array.isArray(current?.data?.[key]))) return reply({ok:false,code:"time_scoped_read_invalid"},503);
        const result=timeManagementTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},result.code==="time_permission_denied"?403:409);
        if(result.duplicate)return reply({ok:true,audit:result.audit,duplicate:true,server_revision:current.revision});
        if(!rowWrite) result.data=normalizeCompletedSessionStatuses(result.data);
        const patch=rowWrite ? workshopTimeRows(current.data,result.data,["assign","additionalActions","suggestedEdits","cancelledAssignments","lastActions"]) : null;
        if(rowWrite && !patch) return reply({ok:false,code:"time_row_write_unsupported"},409);
        const next=Number(current.revision||0)+1;
        const {data:committed,error:commitError}= rowWrite
          ? await admin.rpc("zukait_commit_workshop_time_rows",{p_expected_revision:Number(current.revision),p_actor:user.id,p_kind:"allocation",p_patch:patch})
          : await admin.rpc(
          Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co" &&
          Deno.env.get("ZUKAIT_COMPACT_TIME_MANAGEMENT_ENABLED") !== "false"
            ? "zukait_commit_workshop_time_management" : "zukait_commit_workshop_state_v2",{p_expected_revision:Number(current.revision||0),p_data:result.data,p_changed_by:user.id,p_live:computeLiveStatus(result.data,next,user.id)});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,audit:result.audit,server_revision:committed.revision||next});
        if(committed?.code!=="conflict")return reply({ok:false,code:committed?.code||"time_commit_failed"},409);
      }
      return reply({ok:false,code:"time_conflict"},409);
    }

    if (action === "manager_job_full_edit") {
      if(user.role!=="Manager")return reply({ok:false,code:"job_edit_manager_required"},403);
      if(body.operation!=="FULL_EDIT")return reply({ok:false,code:"job_edit_invalid_fields"},400);
      const numberChange=jobNumberChange(body);
      if(numberChange&&!numberChange.ok)return reply({ok:false,code:numberChange.code},400);
      const compactManagerEdit =
        Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co" &&
        Deno.env.get("ZUKAIT_COMPACT_MANAGER_EDIT_ENABLED") !== "false";
      const requestKey = compactManagerEdit
        ? await sha256Hex(JSON.stringify(body, (_key, value) => {
            if (!value || typeof value !== "object" || Array.isArray(value)) return value;
            return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
          }))
        : null;
      const savedReply = (saved: any) => {
        if (numberChange) {numberCodec=jobNumberCodec(saved.number_rows || [],{currentOnly:identityContext?.enabled===true});if(saved.identity_epoch)identityContext={...identityContext,epoch:saved.identity_epoch};}
        return reply({ok:true,job:saved.job,server_revision:saved.revision,...(numberChange?{data:saved.data}:{})});
      };
      const findReceipt = async () => {
        if (!requestKey) return null;
        const {data,error}=await admin.rpc("zukait_manager_number_receipt",{p_actor_id:user.id,p_request_key:requestKey});
        return error ? null : data;
      };
      const priorReceipt = await findReceipt();
      if (priorReceipt?.ok) return savedReply(priorReceipt);
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=jobEditTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},409);
        const {data:committed,error}=await admin.rpc(
          compactManagerEdit
            ? (numberChange?"zukait_manager_numbered_job_edit_once":"zukait_manager_full_job_edit_once")
            : (numberChange?"zukait_manager_numbered_job_edit":"zukait_manager_full_job_edit"),{p_expected_revision:Number(current.revision||0),p_data:result.data,p_actor_id:user.id,p_job_card:body.jobCard,p_reason:body.reason,p_live:computeLiveStatus(result.data,Number(current.revision||0)+1,user.id),...(numberChange?{p_new_number:numberChange.number,p_expected_number:numberChange.expected,p_confirmed:true}:{}),...(requestKey?{p_request_key:requestKey}:{})});
        if(error && requestKey) {
          for (const pause of [0, 300, 700]) {
            if (pause) await new Promise(resolve => setTimeout(resolve, pause));
            const saved = await findReceipt();
            if (saved?.ok) return savedReply(saved);
          }
        }
        if(error){if(String(error.code||'')==='57014'||/statement timeout|connection timeout/i.test(String(error.message||'')))return reply({ok:false,code:"job_edit_timeout",message:"The database did not confirm the correction. Reopen the Job Card and check its current location before retrying."},503);const code=String(error.message||'').match(/job_identity_[a-z0-9_]+|job_number_[a-z0-9_]+|job_edit_manager_required|reception_[a-z0-9_]+|insurance_job_requires_approved_reception/)?.[0];return reply({ok:false,code:code||"job_edit_unavailable",message:code||'Job Card correction could not be saved.'},409);}
        if(committed?.ok) return savedReply(committed);
        if(committed?.code!=="conflict")return reply({ok:false,code:"job_edit_unavailable"},503);
      }
      return reply({ok:false,code:"job_edit_conflict"},409);
    }

    if (action === "manager_job_cancel") {
      if (user.role !== "Manager") return reply({ok:false,code:"job_cancel_manager_required"},403);
      if (Object.keys(body||{}).some(k=>!["action","jobCard","reason","requestId"].includes(k)))
        return reply({ok:false,code:"job_cancel_invalid_request"},400);
      for(let attempt=0;attempt<5;attempt++){
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=jobCancellationTransition(current.data,user,{jobCard:body.jobCard,reason:body.reason,requestId:body.requestId},Date.now());
        if(!result.ok){
          const status=result.code==="job_cancel_manager_required"?403:result.code==="job_cancel_not_available"?404:result.code==="job_cancel_invalid_request"||result.code==="job_cancel_reason_required"?400:409;
          return reply({ok:false,code:result.code},status);
        }
        if(result.replay)return reply({ok:true,replayed:true,receipt:result.receipt,job:result.job,server_revision:Number(current.revision)});
        const {data:committed,error:commitError}=await admin.rpc("zukait_commit_workshop_state_sections",{
          p_expected_revision:Number(current.revision),p_changed_by:String(user.id),p_live:[],
          p_sections:{jobs:result.data.jobs,assign:result.data.assign,jobCancellationAudit:result.data.jobCancellationAudit},p_removed:[]
        });
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,receipt:result.receipt,job:result.job,server_revision:committed.revision});
        if(committed?.code!=="conflict")return reply({ok:false,code:"job_cancel_commit_unconfirmed"},503);
      }
      return reply({ok:false,code:"job_cancel_conflict"},409);
    }

    if (action === "job_card_edit") {
      if (!["Manager","Supervisor","Receptionist"].includes(String(user.role))) return reply({ok:false,code:"job_edit_forbidden"},403);
      if (!["GET","EDIT","PRE_DELIVERY_FULL_EDIT"].includes(body.operation) || JSON.stringify(body).length>(body.fieldEdit===true?64000:16000)) return reply({ok:false,code:"job_edit_invalid_fields"},400);
      if (Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co" &&
          Deno.env.get("ZUKAIT_COMPACT_JOB_NOTES_ENABLED") !== "false") {
        const saved = await saveWorkshopJobNotes({admin,user,body,transition:jobEditTransition});
        if (saved?.ok) return reply({ok:true,job:jobEditProjection(saved.job),server_revision:saved.revision});
        if (saved && saved.code !== "job_edit_legacy_required") {
          return reply({ok:false,code:saved.code},/forbidden|manager_required/.test(saved.code)?403:409);
        }
      }
      if(body.operation==="GET"){
        const {data:current,error:readError}=await admin.from("workshop_state").select("jobs:data->jobs").eq("id","main").single();
        if(readError)throw readError;
        const job=((current.jobs??current.data?.jobs)||[]).find(j=>String(j.no).trim().toUpperCase()===String(body.jobCard).trim().toUpperCase());
        if(!job||job.deleted||job.archived||job.cancelled||job.no==="ID001")return reply({ok:false,code:"job_not_available"},404);
        return reply({ok:true,job:await jobViewWithIntakeDescription(admin,job),invoice_locked:job.finalInvoiceAmount!=null&&job.finalInvoiceAmount!=="",full_details:staffFullEditAllowed(job,user),edit_baseline:jobFieldEditBaseline(job)});
      }
      for(let attempt=0;attempt<8;attempt++){
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=jobEditTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},/forbidden|manager_required/.test(result.code)?403:409);
        if(body.operation==="PRE_DELIVERY_FULL_EDIT"){
          const compact=Deno.env.get("SUPABASE_URL")?.replace(/\/$/,"")==="https://pjknotnjkufadqavcmii.supabase.co"&&Deno.env.get("ZUKAIT_COMPACT_MANAGER_EDIT_ENABLED")!=="false";
          const {data:saved,error:staffError}=await admin.rpc(compact?"zukait_staff_full_job_edit_compact":"zukait_staff_full_job_edit",{
            p_expected_revision:Number(current.revision||0),p_data:result.data,p_actor_id:user.id,p_job_card:body.jobCard,p_reason:body.reason,
            p_live:computeLiveStatus(result.data,Number(current.revision||0)+1,user.id)});
          if(staffError){const code=String(staffError.message||"").match(/job_edit_[a-z_]+|reception_[a-z_]+/)?.[0];
            if(staffError.code==="57014")return reply({ok:false,code:"job_edit_timeout"},503);
            return reply({ok:false,code:code||"job_edit_unavailable"},/forbidden|manager_required/.test(code||"")?403:409);}
          if(saved?.ok)return reply({ok:true,job:jobViewProjection(saved.job||result.job),server_revision:saved.revision});
          if(saved?.code==="conflict")continue;
          return reply({ok:false,code:"job_edit_unavailable"},503);
        }
        const directEdit=Boolean(result.job.directReceptionJob)&&user.role==="Manager";
        const {data:committed,error}=await admin.rpc(directEdit?"zukait_manager_full_job_edit":"zukait_commit_workshop_state_v2",directEdit
          ?{p_expected_revision:Number(current.revision||0),p_data:result.data,p_actor_id:user.id,p_job_card:body.jobCard,p_reason:body.reason,p_live:computeLiveStatus(result.data,Number(current.revision||0)+1,user.id)}
          :{p_expected_revision:Number(current.revision||0),p_data:result.data,p_changed_by:user.id,p_live:computeLiveStatus(result.data,Number(current.revision||0)+1,user.id)});
        if(error)throw error;
        if(committed?.ok)return reply({ok:true,job:jobEditProjection(result.job),server_revision:committed.revision});
        if(committed?.code!=="conflict")return reply({ok:false,code:"job_edit_unavailable"},503);
      }
      return reply({ok:false,code:"job_edit_conflict"},409);
    }

    if (action === "sublet_add" || action === "sublet_edit") {
      if(!(action==="sublet_edit"?["Manager","Supervisor"]:["Manager","Purchaser","Supervisor"]).includes(String(user.role)))return reply({ok:false,code:"sublet_forbidden"},403);
      for(let attempt=0;attempt<3;attempt++){
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=subletTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},400);
        if(result.duplicate)return reply({ok:true,entry:result.entry,server_revision:current.revision});
        const next=Number(current.revision||0)+1;
        const sections=action==="sublet_edit"?{sublets:result.data.sublets,subletAudit:result.data.subletAudit}:{sublets:result.data.sublets};
        const {data:committed,error:commitError}=await admin.rpc("zukait_commit_workshop_state_sections",{p_expected_revision:Number(current.revision||0),p_sections:sections,p_removed:[],p_changed_by:user.id,p_live:[]});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,entry:result.entry,server_revision:committed.revision||next});
        if(committed?.code!=="conflict")return reply({ok:false,code:"sublet_unavailable"},503);
      }
      return reply({ok:false,code:"sublet_conflict"},409);
    }

    if (action === "qc_delivery") {
      if (body.operation === "PAINTING_QC" || body.operation === "FINAL_QC") {
        const result=await saveTargetedQc(admin,user,body,Date.now(),sha256Hex);
        return reply(result.body,result.status);
      }

      for (let attempt=0;attempt<8;attempt++) {
        const {data:current,error:readError}=await admin.from("workshop_state").select("revision,data").eq("id","main").single();
        if(readError)throw readError;
        const result=qcTransition(current.data,user,body,Date.now());
        if(!result.ok)return reply({ok:false,code:result.code},result.code==="qc_permission_denied"?403:409);
        const next=Number(current.revision||0)+1;
        const commitArgs = {
          p_expected_revision: Number(current.revision || 0),
          p_changed_by: user.id,
          p_live: computeLiveStatus(result.data, next, user.id)
        };
        const {data:committed,error:commitError} = body.operation === "FINAL_INVOICE_ENTRY" && Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co"
          ? await admin.rpc("zukait_commit_workshop_final_invoice", {
              ...commitArgs,
              p_job_index: result.data.jobs.indexOf(result.job),
              p_job: result.job
            })
          : body.operation === "DELIVER"
          ? await admin.rpc("zukait_commit_workshop_state_sections", {
              ...commitArgs,p_sections:{jobs:result.data.jobs},p_removed:[]
            })
          : await admin.rpc("zukait_commit_workshop_state_v2", {...commitArgs,p_data:result.data});
        if(commitError)throw commitError;
        if(committed?.ok)return reply({ok:true,job:result.job,server_revision:committed.revision||next});
      }
      return reply({ok:false,code:"qc_conflict"},409);
    }

    if (action === "revision") {
      if (revisionProbe) return reply({ ...revisionProbe, server_time:Date.now(), user });
      const {data,error} = await admin.from("workshop_state")
        .select("revision,updated_at,updated_by").eq("id","main").single();
      if (error) throw error;
      return reply({ok:true,...data,server_time:Date.now(),user});
    }

    // Monthly follow-up needs job financial/vehicle fields, not the full
    // session/material/audit snapshot. Keep authorization before the DB read.
    if (action === "monthly_followup") {
      if (!["Manager","Supervisor"].includes(String(user.role||""))) return reply({ok:false,code:"forbidden"},403);
      const {data:current,error}=await admin.from("workshop_state")
        .select("revision,jobs:data->jobs").eq("id","main").single();
      if(error)throw error;
      const fields=["no","jobType","createdAt","delivered","deliveredAt","deleted","archived","cancelled","status","amount","finalInvoiceAmount","vehicle","reg","year","insuranceCompany","claimNo"];
      const jobs=(Array.isArray(current?.jobs)?current.jobs:[]).filter((j:any)=>j&&typeof j==="object").map((j:any)=>{
        const row:any=Object.fromEntries(fields.filter(k=>Object.hasOwn(j,k)).map(k=>[k,j[k]]));
        if(j.insuranceLpo&&typeof j.insuranceLpo==="object")row.insuranceLpo=Object.fromEntries(
          ["amount","receivedDate"].filter(k=>Object.hasOwn(j.insuranceLpo,k)).map(k=>[k,j.insuranceLpo[k]]));
        return row;
      });
      return reply({ok:true,revision:Number(current?.revision||0),data:{jobs},server_time:Date.now()});
    }

    if (action === "job_edit_audit_page") {
      // Manager-only read, with the same authenticated number translation as Job Card reads.
      const result = await jobEditAuditPage(databaseAdmin, body);
      return reply(result.body, result.status);
    }

    if (action === "load") {
      // Opt-in only: older clients continue to receive the full response.
      if (Number.isSafeInteger(body.known_revision) && body.known_revision >= 0) {
        const {data: metadata,error: metadataError} = await admin.from("workshop_state")
          .select("revision,updated_at,updated_by").eq("id","main").single();
        if (metadataError) throw metadataError;
        if (Number(metadata.revision) === body.known_revision) {
          return reply({ok:true,...metadata,not_modified:true,user,supervisor_row_allocation:qaTimeRows&&user.role==="Supervisor"});
        }
      }
      const { data, error } = await admin.from("workshop_state")
        .select("revision,data,updated_at,updated_by").eq("id","main").single();
      if (error) throw error;
      return reply({ ok: true, ...data, user, supervisor_row_allocation:qaTimeRows&&user.role==="Supervisor" });
    }

    if (action === "live_status") {
      const live = await loadAuthoritativeLiveStatus();
      const rows = String(user.role || "") === "Employee"
        ? (live.rows || []).filter((r:any)=>String(r?.employee_id || "") === String(user.id || ""))
        : live.rows;
      return reply({ ok: true, ...live, rows, server_time: Date.now(), user });
    }

    if (action === "v2_pilot_status") {
      if (String(user.role || "") !== "Manager") return reply({ok:false,code:"forbidden"},403);
      const deviceId=String(body?.device_id||"").trim();
      if(!deviceId) return reply({ok:false,code:"device_id_required"},400);
      const {data,error}=await admin.from("workshop_v2_pilot").select("device_id,actor_id,active,claimed_at").eq("id","manager-pilot").maybeSingle();
      if(error) throw error;
      return reply({ok:true,claimed:!!data,active:data?.active===true,is_pilot:!!data&&data.active===true&&String(data.device_id)===deviceId,claimed_at:data?.claimed_at||null,user});
    }

    if (action === "v2_pilot_claim") {
      if (String(user.role || "") !== "Manager") return reply({ok:false,code:"forbidden"},403);
      const deviceId=String(body?.device_id||"").trim();
      if(!deviceId) return reply({ok:false,code:"device_id_required"},400);
      const {data,error}=await admin.rpc("zukait_v2_claim_manager_pilot",{p_device_id:deviceId,p_actor_id:String(user.id)});
      if(error) throw error;
      const row=Array.isArray(data)?data[0]:data;
      return reply({ok:true,is_pilot:row?.is_pilot===true,active:row?.active===true,claimed_at:row?.claimed_at||null,user});
    }

    if (action === "v2_allocate_spare_part_list") {
      if (!["Manager","Supervisor"].includes(String(user.role || ""))) return reply({ok:false,code:"forbidden"},403);
      const jobCard=String(body?.job_card||"").trim().toUpperCase();
      const clientKey=String(body?.client_key||"").trim();
      if(!jobCard) return reply({ok:false,code:"job_card_required"},400);
      if(!clientKey) return reply({ok:false,code:"client_key_required"},400);
      const {data:workshop,error:workshopError}=await admin.from("workshop_state").select("jobs:data->jobs").eq("id","main").single();
      if(workshopError) throw workshopError;
      const jobs=workshop?.jobs??workshop?.data?.jobs;
      const existingJob=(Array.isArray(jobs)?jobs:[]).find((j:any)=>String(j?.no||"").trim().toUpperCase()===jobCard);
      if(!existingJob) return reply({ok:false,code:"job_card_not_found"},404);
      const {data,error}=await admin.rpc("zukait_v2_allocate_spare_part_list",{p_job_card:jobCard,p_actor_id:String(user.id),p_client_key:clientKey});
      if(error){console.error("spare_part_allocator_failed",error);return reply({ok:false,code:"spare_part_allocator_unavailable"},503);}
      const row=Array.isArray(data)?data[0]:data;
      if(!row?.list_no) return reply({ok:false,code:"allocation_failed"},409);
      return reply({ok:true,list:{...row,vehicle:existingJob.vehicle||existingJob.make||"",model:existingJob.model||"",year:existingJob.year||"",registration:existingJob.reg||existingJob.registration||""},user});
    }

    if (action === "v2_allocate_estimate_no") {
      if (!["Manager","Supervisor"].includes(String(user.role || ""))) return reply({ok:false,code:"forbidden"},403);
      const clientKey=String(body?.client_key||"").trim();
      if(!clientKey) return reply({ok:false,code:"client_key_required"},400);
      const {data,error}=await admin.rpc("zukait_v2_allocate_estimate_no",{p_actor_id:String(user.id),p_client_key:clientKey});
      if(error) throw error;
      const row=Array.isArray(data)?data[0]:data;
      if(!row?.estimate_no) return reply({ok:false,code:"allocation_failed"},409);
      return reply({ok:true,estimate:row,user});
    }

    if (action === "v2_commit_event") {
      const event = body?.event && typeof body.event === "object" ? body.event : null;
      if (!event || !String(event.eventId || "").trim() || !String(event.entityId || "").trim() || !String(event.type || "").trim()) {
        return reply({ ok:false, code:"bad_event" },400);
      }
      const eventId = String(event.eventId).trim();
      const entityId = String(event.entityId).trim();
      const eventType = String(event.type).trim();
      const callerRole=String(user?.role||"");
      if (eventType==="JOB_CREATED" && !optionalJobAmount(event.payload?.amount).ok) return reply({ok:false,code:"job_edit_invalid_amount"},400);
      if (eventType==="JOB_CREATED" && !["Manager","Supervisor"].includes(callerRole)) {
        return reply({ok:false,code:"job_create_forbidden"},403);
      }
      if (callerRole==="Denter" && eventType.startsWith("SPARE_PART") && eventType!=="SPARE_PART_DENTER_NOTICE") {
        return reply({ok:false,code:"denter_spare_parts_read_only"},403);
      }
      if (eventType==="SPARE_PART_DENTER_NOTICE" && callerRole!=="Denter") {
        return reply({ok:false,code:"denter_notice_forbidden"},403);
      }
      if (eventType==="SPARE_PART_LIST_CREATED") {
        const p=event.payload && typeof event.payload==="object" && !Array.isArray(event.payload) ? event.payload : {};
        const allowedKeys=new Set(["jobCard","partId","listNo","vehicle","registration","model","year","customer","targetRole"]);
        const invalidKey=Object.keys(p).some(k=>!allowedKeys.has(k));
        const invalidIdentity=!String(p.jobCard||"").trim()||!String(p.listNo||"").trim()||String(p.partId||"")!==String(p.listNo||"");
        const invalidTargetRole=String(p.targetRole||"")!=="Purchaser";
        const invalidYear=p.year!=null&&p.year!==""&&(!/^\d{4}$/.test(String(p.year))||Number(p.year)<1900||Number(p.year)>2100);
        if (!["Manager","Supervisor"].includes(callerRole) || invalidKey || invalidIdentity || invalidTargetRole || invalidYear) {
          return reply({ok:false,code:"spare_list_create_forbidden_or_invalid"},403);
        }
      }
      if (eventType==="SPARE_PART_LISTED") {
        const p=event.payload && typeof event.payload==="object" && !Array.isArray(event.payload) ? event.payload : {};
        const allowedKeys=new Set(["partId","listNo","jobCard","name","partNo","qty","targetRole"]);
        const invalidKey=Object.keys(p).some(k=>!allowedKeys.has(k));
        const qty=Number(p.qty);
        const invalidIdentity=!String(p.partId||"").trim()||!String(p.listNo||"").trim()||!String(p.jobCard||"").trim();
        const invalidName=!String(p.name||"").trim();
        const invalidQty=!Number.isInteger(qty)||qty<=0||qty>100000;
        const invalidTargetRole=String(p.targetRole||"")!=="Purchaser";
        if (!["Manager","Supervisor"].includes(callerRole) || invalidKey || invalidIdentity || invalidName || invalidQty || invalidTargetRole) {
          return reply({ok:false,code:"spare_part_create_forbidden_or_invalid"},403);
        }
      }
      if (eventType==="SPARE_PART_ITEM_EDITED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const before=p.before && typeof p.before==="object" && !Array.isArray(p.before) ? p.before : {};
        const after=p.after && typeof p.after==="object" && !Array.isArray(p.after) ? p.after : {};
        const allowedPayloadKeys=new Set(["partId","listNo","jobCard","reason","before","after"]);
        const allowedAfterKeys=new Set(["deletedAt","deletedBy"]);
        const invalidPayloadKey=Object.keys(p).some(k=>!allowedPayloadKeys.has(k));
        const invalidAfterKey=Object.keys(after).some(k=>!allowedAfterKeys.has(k));
        const deletionOnly=Object.keys(after).length>0&&Object.keys(after).every(k=>allowedAfterKeys.has(k));
        const invalidDeletedAt=!String(after.deletedAt||"").trim()||Number.isNaN(Date.parse(String(after.deletedAt||"")));
        const invalidDeletedBy=String(after.deletedBy||"")!==String(user.id);
        if (!["Manager","Supervisor"].includes(callerRole) || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || !String(p.reason||"").trim() || !Object.keys(before).length || invalidPayloadKey || invalidAfterKey || !deletionOnly || invalidDeletedAt || invalidDeletedBy) {
          return reply({ok:false,code:"spare_item_edit_forbidden_or_invalid"},403);
        }
      }
      if (eventType==="SPARE_PART_MANAGER_CORRECTED" || eventType==="SPARE_PART_SUPERVISOR_CORRECTED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const before=p.before && typeof p.before==="object" ? p.before : {};
        const after=p.after && typeof p.after==="object" ? p.after : {};
        const allowedStatuses=new Set(["LISTED","ENQUIRY","QUOTED","ORDERED","RECEIVED","SUPERVISOR_VERIFIED","SUPERVISOR_CONFIRMED","FITTED","RETURNED","UNAVAILABLE","CUSTOMER_SETTLEMENT"]);
        const allowedAfterKeys=new Set(["name","partNo","qty","supplier","purchaseAmount","finalPrice","purchaseRecordedAt","status"]);
        const allowedBeforeKeys=new Set(["name","partNo","qty","supplier","purchaseAmount","status","editRevision","updatedAt","updatedBy","managerCorrectionReason","correctedByRole","receivedQty","supervisorVerifiedAt","denterCheckedAt","confirmedAt","fittedAt"]);
        const invalidAfterKey=Object.keys(after).some(k=>!allowedAfterKeys.has(k));
        const invalidBeforeKey=Object.keys(before).some(k=>!allowedBeforeKeys.has(k));
        const purchaseAmount=after.purchaseAmount==null?null:Number(after.purchaseAmount);
        const qtyAfter=Number(after.qty);
        const invalidPurchaseAmount=purchaseAmount!=null&&(!Number.isFinite(purchaseAmount)||purchaseAmount<0||purchaseAmount>1000000);
        const invalidQty=Object.prototype.hasOwnProperty.call(after,"qty")&&(!Number.isInteger(qtyAfter)||qtyAfter<=0||qtyAfter>100000);
        const invalidPurchaseDate=after.purchaseRecordedAt!=null&&after.purchaseRecordedAt!==""&&Number.isNaN(Date.parse(String(after.purchaseRecordedAt)));
        const price=after.finalPrice==null?null:Number(after.finalPrice);
        const beforeStatus=String(before.status||""),afterStatus=String(after.status||"");
        const qty=Number(after.qty??before.qty??0),receivedQty=Number(after.receivedQty??before.receivedQty??0);
        const promotesReceipt=["SUPERVISOR_VERIFIED","SUPERVISOR_CONFIRMED","FITTED"].includes(afterStatus)&&!["SUPERVISOR_VERIFIED","SUPERVISOR_CONFIRMED","FITTED"].includes(beforeStatus);
        const incompletePromotion=promotesReceipt&&(!(Number.isFinite(qty)&&qty>0)||!(Number.isFinite(receivedQty)&&receivedQty>=qty));
        const directReturnedRestore=beforeStatus==="RETURNED"&&afterStatus!=="RETURNED";
        const missingVerification=afterStatus==="SUPERVISOR_CONFIRMED"&&!["SUPERVISOR_CONFIRMED","FITTED"].includes(beforeStatus)&&!before.supervisorVerifiedAt&&!before.denterCheckedAt;
        const missingConfirmation=afterStatus==="FITTED"&&beforeStatus!=="FITTED"&&(!before.confirmedAt||(!before.supervisorVerifiedAt&&!before.denterCheckedAt));
        if (!((eventType==="SPARE_PART_MANAGER_CORRECTED" && callerRole==="Manager") || (eventType==="SPARE_PART_SUPERVISOR_CORRECTED" && callerRole==="Supervisor")) || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || !String(p.reason||"").trim() || !p.before || !p.after || invalidAfterKey || invalidBeforeKey || invalidPurchaseAmount || invalidQty || invalidPurchaseDate || !allowedStatuses.has(afterStatus) || (price!=null&&(!Number.isFinite(price)||price<0||price>1000000)) || directReturnedRestore || incompletePromotion || missingVerification || missingConfirmation) {
          return reply({ok:false,code:"spare_manager_correction_forbidden_or_invalid"},403);
        }
      }
      if (eventType==="SPARE_PART_RETURN_CANCELLED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const before=p.before && typeof p.before==="object" ? p.before : {};
        const after=p.after && typeof p.after==="object" ? p.after : {};
        const allowedAfterKeys=new Set(["status","receivedQty","receivedAt","receivedBy","lastReceivedQty","partialReceipt","arrivalAccepted","arrivalAcceptedAt","supervisorVerifiedAt","supervisorVerifiedBy","denterCheckedAt","denterCheckedBy","confirmedAt","confirmedBy","fittedAt","fittedBy","purchaseAmount","purchaseRecordedAt","purchaseAmountRevision","billAmount","supplierCost","quoteAmount","price","supplier","quotationOffers","commercialRevision"]);
        const allowedRestoredStatuses=new Set(["LISTED","ENQUIRY","QUOTED","ORDERED","RECEIVED","SUPERVISOR_VERIFIED","DENTER_CHECKED","SUPERVISOR_CONFIRMED","FITTED","UNAVAILABLE","CUSTOMER_SETTLEMENT"]);
        const invalidAfterKey=Object.keys(after).some(k=>!allowedAfterKeys.has(k));
        const invalidNumeric=["receivedQty","lastReceivedQty","purchaseAmount","billAmount","supplierCost","quoteAmount","price"].some(k=>after[k]!=null&&(!Number.isFinite(Number(after[k]))||Number(after[k])<0||Number(after[k])>1000000));
        if (callerRole!=="Manager" || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || !String(p.reason||"").trim() || String(before.status||"")!=="RETURNED" || !allowedRestoredStatuses.has(String(after.status||"")) || invalidAfterKey || invalidNumeric) {
          return reply({ok:false,code:"spare_return_cancel_forbidden_or_invalid"},403);
        }
        const {data:latestStatusEvent,error:returnEventError}=await admin.from("workshop_v2_events").select("payload,event_type").eq("entity_id",String(p.partId)).eq("event_type","SPARE_PART_STATUS_CHANGED").order("server_time",{ascending:false}).order("event_id",{ascending:false}).limit(1).maybeSingle();
        if(returnEventError) throw returnEventError;
        const latestStatusPayload=latestStatusEvent?.payload&&typeof latestStatusEvent.payload==="object"?latestStatusEvent.payload:null;
        if(!latestStatusPayload||String(latestStatusPayload.to||"")!=="RETURNED") return reply({ok:false,code:"spare_return_cancel_cycle_mismatch"},409);
        const snap=latestStatusPayload.preReturnSnapshot && typeof latestStatusPayload.preReturnSnapshot==="object" ? latestStatusPayload.preReturnSnapshot : null;
        const same=(a:any,b:any)=>JSON.stringify(a??null)===JSON.stringify(b??null);
        const financialKeys=["purchaseAmount","purchaseRecordedAt","purchaseAmountRevision","billAmount","supplierCost","quoteAmount","price","supplier","quotationOffers","commercialRevision"];
        if(!snap || financialKeys.some(k=>!same(after[k],snap[k]))) return reply({ok:false,code:"spare_return_cancel_financial_mismatch"},409);
      }
      if (eventType==="SPARE_PART_ARRIVAL_ACCEPTED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const allowedKeys=new Set(["partId","listNo","jobCard"]);
        if (!["Manager","Purchaser"].includes(callerRole) || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || Object.keys(p).some(k=>!allowedKeys.has(k))) {
          return reply({ok:false,code:"spare_arrival_acceptance_forbidden"},403);
        }
        const {data:arrivalState,error:arrivalStateError}=await admin.from("workshop_v2_spare_part_state").select("part_id,list_no,job_card,status").eq("part_id",String(p.partId)).maybeSingle();
        if(arrivalStateError) throw arrivalStateError;
        const arrivalEligibleStatuses=new Set(["SUPERVISOR_VERIFIED","DENTER_CHECKED","SUPERVISOR_CONFIRMED","FITTED"]);
        if(!arrivalState||String(arrivalState.list_no||"")!==String(p.listNo)||String(arrivalState.job_card||"")!==String(p.jobCard)||!arrivalEligibleStatuses.has(String(arrivalState.status||"").toUpperCase())) return reply({ok:false,code:"spare_arrival_acceptance_not_eligible"},409);
      }
      if (eventType==="SPARE_PART_FINAL_PRICE_RECORDED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const price=Number(p.finalPrice);
        const invalidExpected=p.expectedPurchaseAmount!=null&&(!Number.isFinite(Number(p.expectedPurchaseAmount))||Number(p.expectedPurchaseAmount)<0||Number(p.expectedPurchaseAmount)>1000000);
        const allowedKeys=new Set(["partId","listNo","jobCard","finalPrice","expectedPurchaseAmount"]);
        if (!["Manager","Supervisor"].includes(callerRole) || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || !Number.isFinite(price) || price<=0 || price>1000000 || invalidExpected || Object.keys(p).some(k=>!allowedKeys.has(k))) {
          return reply({ok:false,code:"spare_final_price_forbidden_or_invalid"},403);
        }
        const {data:partState,error:partStateError}=await admin.from("workshop_v2_spare_part_state").select("part_id,list_no,job_card,status").eq("part_id",String(p.partId)).maybeSingle();
        if(partStateError) throw partStateError;
        const invoiceEligibleStatuses=new Set(["SUPERVISOR_VERIFIED","DENTER_CHECKED","SUPERVISOR_CONFIRMED","FITTED"]);
        if(!partState||String(partState.list_no||"")!==String(p.listNo)||String(partState.job_card||"")!==String(p.jobCard)||!invoiceEligibleStatuses.has(String(partState.status||"").toUpperCase())){
          return reply({ok:false,code:"spare_final_price_not_eligible"},409);
        }
      }
      if (eventType==="SPARE_PART_COMMERCIAL_UPDATED") {
        const p=event.payload && typeof event.payload==="object" ? event.payload : {};
        const allowedKeys=new Set(["partId","listNo","jobCard","supplier","quoteAmount","purchaseAmount","quotationOffers"]);
        const invalidKey=Object.keys(p).some(k=>!allowedKeys.has(k));
        const invalidMoney=["quoteAmount","purchaseAmount"].some(k=>p[k]!=null&&p[k]!==""&&(!Number.isFinite(Number(p[k]))||Number(p[k])<0||Number(p[k])>1000000));
        const offers=p.quotationOffers;
        const invalidOffers=offers!=null&&(!Array.isArray(offers)||offers.length>3||offers.some((o:any)=>{
          if(!o||typeof o!=="object"||Array.isArray(o)) return true;
          if(Object.keys(o).some(k=>!["supplier","amount","at"].includes(k))) return true;
          if(!String(o.supplier||"").trim()||!Number.isFinite(Number(o.amount))||Number(o.amount)<0||Number(o.amount)>1000000) return true;
          return o.at!=null&&o.at!==""&&Number.isNaN(Date.parse(String(o.at)));
        }));
        if (!["Manager","Purchaser"].includes(callerRole) || !String(p.partId||"") || !String(p.listNo||"") || !String(p.jobCard||"") || invalidKey || invalidMoney || invalidOffers) {
          return reply({ok:false,code:"spare_commercial_forbidden_or_invalid"},403);
        }
      }
      if (eventType==="SPARE_PART_STATUS_CHANGED") {
        const p=event.payload && typeof event.payload==="object" && !Array.isArray(event.payload) ? event.payload : {};
        const allowedKeys=new Set(["partId","listNo","jobCard","name","from","to","reason","receivedQty","lastReceivedQty","targetRole","preReturnSnapshot","returnedQty"]);
        const invalidKey=Object.keys(p).some(k=>!allowedKeys.has(k));
        const invalidIdentity=!String(p.partId||"").trim()||!String(p.listNo||"").trim()||!String(p.jobCard||"").trim();
        const invalidQty=["receivedQty","lastReceivedQty","returnedQty"].some(k=>p[k]!=null&&(!Number.isFinite(Number(p[k]))||Number(p[k])<0||Number(p[k])>100000));
        const invalidTargetRole=p.targetRole!=null&&p.targetRole!==""&&!["Supervisor","Purchaser"].includes(String(p.targetRole));
        if(invalidKey||invalidIdentity||invalidQty||invalidTargetRole) return reply({ok:false,code:"spare_transition_payload_invalid"},400);
        const from=String(p.from||"").toUpperCase(),to=String(p.to||"").toUpperCase();
        const allowedTransitions=new Map([
          ["LISTED",new Set(["ENQUIRY","UNAVAILABLE"])],["ENQUIRY",new Set(["QUOTED","ORDERED","LISTED","UNAVAILABLE"])],["QUOTED",new Set(["ORDERED","ENQUIRY","UNAVAILABLE"])],
          ["ORDERED",new Set(["RECEIVED","ENQUIRY","RETURNED","UNAVAILABLE"])],["RECEIVED",new Set(["RECEIVED","ORDERED","SUPERVISOR_VERIFIED","RETURNED"])],
          ["SUPERVISOR_VERIFIED",new Set(["SUPERVISOR_CONFIRMED","RETURNED"])],["DENTER_CHECKED",new Set(["SUPERVISOR_CONFIRMED","RETURNED"])],
          ["SUPERVISOR_CONFIRMED",new Set(["FITTED","RETURNED"])],["FITTED",new Set(["RETURNED"])],["UNAVAILABLE",new Set(["CUSTOMER_SETTLEMENT"])],["RETURNED",new Set(["ENQUIRY","UNAVAILABLE"])]
        ]);
        const directManagerArrival=callerRole==="Manager"&&["LISTED","ENQUIRY","QUOTED"].includes(from)&&to==="RECEIVED";
        if(!allowedTransitions.get(from)?.has(to)&&!directManagerArrival) return reply({ok:false,code:"spare_transition_sequence_invalid"},409);
        if(directManagerArrival&&!String(p.reason||"").trim())return reply({ok:false,code:"spare_direct_arrival_reason_required"},400);
        const purchaserTargets=new Set(["ENQUIRY","QUOTED","ORDERED","RECEIVED","RETURNED","UNAVAILABLE"]);
        const supervisorTargets=new Set(["SUPERVISOR_VERIFIED","SUPERVISOR_CONFIRMED","FITTED","RETURNED","UNAVAILABLE","CUSTOMER_SETTLEMENT"]);
        const arrivalRejected=from==="RECEIVED"&&to==="ORDERED";
        if(p.targetRole==="Purchaser"&&!arrivalRejected)return reply({ok:false,code:"spare_transition_payload_invalid"},400);
        if(arrivalRejected&&["Supervisor","Manager"].includes(callerRole)&&!String(p.reason||"").trim())return reply({ok:false,code:"spare_arrival_rejection_reason_required"},400);
        const supervisorWaitingStep=callerRole==="Supervisor"&&((from==="LISTED"&&to==="ENQUIRY")||(["ENQUIRY","QUOTED"].includes(from)&&to==="ORDERED")||(["ORDERED","RECEIVED"].includes(from)&&to==="RECEIVED"));
        const allowed = supervisorWaitingStep || (callerRole==="Supervisor"&&arrivalRejected) || callerRole==="Manager" || (callerRole==="Purchaser" && purchaserTargets.has(to)) || (callerRole==="Supervisor" && supervisorTargets.has(to));
        if(!allowed) return reply({ok:false,code:"spare_transition_forbidden"},403);
        if(to==="RETURNED"){
          if(["SUPERVISOR_VERIFIED","DENTER_CHECKED","SUPERVISOR_CONFIRMED","FITTED"].includes(from)&&!["Manager","Supervisor"].includes(callerRole)) return reply({ok:false,code:"spare_return_manager_or_supervisor_required"},403);
          const snapshot=event?.payload?.preReturnSnapshot;
          const allowedSnapshotKeys=new Set(["status","receivedQty","receivedAt","receivedBy","lastReceivedQty","partialReceipt","arrivalAccepted","arrivalAcceptedAt","supervisorVerifiedAt","supervisorVerifiedBy","denterCheckedAt","denterCheckedBy","confirmedAt","confirmedBy","fittedAt","fittedBy","purchaseAmount","purchaseRecordedAt","purchaseAmountRevision","billAmount","supplierCost","quoteAmount","price","supplier","quotationOffers","commercialRevision"]);
          const allowedSnapshotStatuses=new Set(["LISTED","ENQUIRY","QUOTED","ORDERED","RECEIVED","SUPERVISOR_VERIFIED","DENTER_CHECKED","SUPERVISOR_CONFIRMED","FITTED","UNAVAILABLE","CUSTOMER_SETTLEMENT"]);
          const hasSnapshot=snapshot!=null;
          const snapshotInvalid=hasSnapshot&&(typeof snapshot!=="object"||Array.isArray(snapshot)||Object.keys(snapshot).some(k=>!allowedSnapshotKeys.has(k))||!allowedSnapshotStatuses.has(String(snapshot.status||"")));
          const snapshotNumericInvalid=hasSnapshot&&!snapshotInvalid&&["receivedQty","lastReceivedQty","purchaseAmount","billAmount","supplierCost","quoteAmount","price"].some(k=>snapshot[k]!=null&&(!Number.isFinite(Number(snapshot[k]))||Number(snapshot[k])<0||Number(snapshot[k])>1000000));
          if(snapshotInvalid||snapshotNumericInvalid) return reply({ok:false,code:"spare_return_snapshot_invalid"},403);
        }
      }
      if (eventType==="ID001_PRELIMINARY_LINKED" && !["Manager","Supervisor"].includes(callerRole)) return reply({ok:false,code:"preliminary_link_forbidden"},403);
      if (eventType==="ID001_PRELIMINARY_REVERSED" && callerRole!=="Manager") return reply({ok:false,code:"preliminary_reverse_forbidden"},403);
      if (event.actorId && String(event.actorId) !== String(user.id)) return reply({ok:false,code:"actor_mismatch"},403);
      // V2_EVENT_WRITE_BEGIN
      const jobCreation=eventType==='JOB_CREATED'&&identityContext?.enabled===true;
      const outcome=jobCreation
        ? await admin.rpc('zukait_v2_commit_job_identity',{p_actor_id:String(user.id),p_event:event})
        : await admin.rpc("zukait_v2_commit_event", {
        p_event_id:eventId, p_entity_id:entityId, p_actor_id:String(user.id),
        p_device_id:String(event.deviceId||""), p_event_type:eventType, p_client_time:event.clientTime||null,
        p_revision:event.serverRevision==null?null:Number(event.serverRevision),
        p_payload:event.payload && typeof event.payload==="object" ? event.payload : {}
      });
      const {error}=outcome;
      const data=jobCreation?outcome.data?.events:outcome.data;
      if (error) {
        const message=String(error.message||"");
        if (message.includes("insurance_job_requires_approved_reception")) return reply({ok:false,code:"insurance_job_requires_approved_reception"},409);
        if (message.includes("stale_jobcard_revision")) return reply({ok:false,code:"job_card_exists"},409);
        if (message.includes("preliminary_session_already_linked")) return reply({ok:false,code:"preliminary_session_already_linked"},409);
        if (message.includes("preliminary_link_not_active")) return reply({ok:false,code:"preliminary_link_not_active"},409);
        if (message.includes("event_id_conflict")) return reply({ok:false,code:"event_id_conflict"},409);
        if (message.includes("stale_spare_manager_correction")) return reply({ok:false,code:"stale_spare_manager_correction"},409);
         if (message.includes("stale_spare_return_financial_snapshot")) return reply({ok:false,code:"stale_spare_return_financial_snapshot"},409);
        if (message.includes("stale_spare_final_price")) return reply({ok:false,code:"stale_spare_final_price"},409);
        if (message.includes("spare_final_price_not_eligible")) return reply({ok:false,code:"spare_final_price_not_eligible"},409);
        if (message.includes("duplicate_active_spare_part")) return reply({ok:false,code:"duplicate_active_spare_part"},409);
        if (message.includes("stale_spare_part_status")) return reply({ok:false,code:"stale_spare_part_status"},409);
        if (message.includes("spare_receipt_incomplete")) return reply({ok:false,code:"spare_receipt_incomplete"},409);
        if (message.includes("spare_arrival_acceptance_not_eligible")) return reply({ok:false,code:"spare_arrival_acceptance_not_eligible"},409);
        if (message.includes("spare_quantity_below_received")) return reply({ok:false,code:"spare_quantity_below_received"},409);
        if (message.includes("spare_verified_quantity_increase_requires_reopen")) return reply({ok:false,code:"spare_verified_quantity_increase_requires_reopen"},409);
        if (message.includes("spare_returned_quantity_mismatch")) return reply({ok:false,code:"spare_returned_quantity_mismatch"},409);
        if (message.includes("spare_return_restore_quantity_invalid")) return reply({ok:false,code:"spare_return_restore_quantity_invalid"},409);
        if (message.includes("spare_return_cancel_financial_mismatch")) return reply({ok:false,code:"spare_return_cancel_financial_mismatch"},409);
        if (message.includes("spare_return_cancel_cycle_mismatch")) return reply({ok:false,code:"spare_return_cancel_cycle_mismatch"},409);
        if (message.includes("stale_work_revision")) return reply({ok:false,code:"stale_work_revision"},409);
        if (message.includes("employee_already_active")) return reply({ok:false,code:"employee_already_active"},409);
        if (message.includes("stale_assignment_revision")) return reply({ok:false,code:"stale_assignment_revision"},409);
        if (message.includes("work_session_exists")) return reply({ok:false,code:"work_session_exists"},409);
        if (message.includes("work_not_paused")) return reply({ok:false,code:"work_not_paused"},409);
        throw error;
      }
      const row=Array.isArray(data)?data[0]:data;
      return reply({ok:true,event_id:row?.event_id||eventId,server_time:row?.server_time||null,server_revision:row?.revision??null,inserted:row?.inserted===true,user});
    }

    if (action === "v2_event_history") {
      const requested = Number(body?.limit || 100);
      const limit = Math.max(1, Math.min(Number.isFinite(requested) ? requested : 100, 500));
      const before = body?.before ? String(body.before) : null;
      const beforeId = body?.before_id ? String(body.before_id) : null;
      const entityId = body?.entity_id ? String(body.entity_id) : null;
      const eventType = body?.event_type ? String(body.event_type) : null;
      const { data, error } = await admin.rpc("zukait_v2_event_page", {
        p_before: before,
        p_limit: limit,
        p_entity_id: entityId,
        p_event_type: eventType,
        p_before_id: beforeId
      });
      if (error) throw error;
      const rows = Array.isArray(data) ? data : [];
      const last=rows[rows.length-1];
      const nextCursor = rows.length === limit && last?.server_time && last?.event_id ? { before:String(last.server_time), before_id:String(last.event_id) } : null;
      return reply({ ok: true, rows, next_cursor: nextCursor, limit, user });
    }




    if (action === "v2_upsert_jobcard") {
      const j=body?.jobcard||{};
      if(!String(j.jobCard||"").trim()) return reply({ok:false,code:"job_card_required"},400);
      const revision=Math.max(0,Number(j.revision||0));
      const {data,error}=await admin.rpc("zukait_v2_upsert_jobcard",{
        p_job_card:String(j.jobCard).trim(),p_registration:String(j.registration||""),p_vin:String(j.vin||""),p_vehicle_make:String(j.vehicleMake||""),p_vehicle_model:String(j.vehicleModel||""),
        p_vehicle_year:j.vehicleYear==null?null:Number(j.vehicleYear),p_workflow_stage:String(j.workflowStage||"CREATED"),p_status:String(j.status||"OPEN"),
        p_revision:revision,p_event_id:j.eventId?String(j.eventId):null,p_completed_at:j.completedAt||null
      });
      if(error) throw error;
      return reply({ok:true,jobcard:data,user});
    }

    if (action === "v2_report_page" || action === "v2_search_jobcards") {
      const requested = Number(body?.limit || (action === "v2_search_jobcards" ? 50 : 100));
      const limit = Math.max(1, Math.min(Number.isFinite(requested) ? requested : 100, 500));
      const before = body?.before ? String(body.before) : null;
      const beforeId = body?.before_id ? String(body.before_id) : null;
      const report = String(body?.report || "").toUpperCase();
      const query = String(body?.query || "").trim();
      const filters = body?.filters && typeof body.filters === "object" ? body.filters : {};
      if (action === "v2_report_page" && !["WIP","AUDIT","CYCLE_TIME","EFFICIENCY","REPEAT","ID001","OVERTIME","PARTS_DELAY","SPARE_PARTS","CONSUMABLES_VARIANCE","JOB_COST","COMPLETION_TARGET"].includes(report)) {
        return reply({ ok:false, code:"unsupported_report" },400);
      }
      if (action === "v2_search_jobcards" && !query) return reply({ ok:true, rows:[], next_cursor:null, limit, user });
      const { data, error } = action === "v2_search_jobcards"
        ? await admin.rpc("zukait_v2_jobcard_page", { p_query: query, p_before: before, p_limit: limit, p_status: null, p_before_id: beforeId })
        : report === "WIP" || report === "COMPLETION_TARGET"
          ? await admin.rpc("zukait_v2_wip_page", { p_before: before, p_limit: limit, p_stage: filters.stage || null, p_risk: report === "COMPLETION_TARGET" ? (filters.risk || null) : null, p_before_id: beforeId })
          : ["ID001","OVERTIME","REPEAT","JOB_COST","EFFICIENCY"].includes(report)
            ? await admin.rpc("zukait_v2_operational_report_page", { p_report: report, p_before: before, p_limit: limit, p_filters: filters, p_before_id: beforeId })
            : await admin.rpc("zukait_v2_report_page", { p_report: report, p_before: before, p_limit: limit, p_filters: filters, p_before_id: beforeId });
      if (error) throw error;
      let rows = Array.isArray(data) ? data : [];
      if (action === "v2_report_page" && report === "SPARE_PARTS" && !["Manager","Purchaser"].includes(String(user?.role||""))) {
        const financialKeys=new Set(["purchaseAmount","purchaseRecordedAt","purchaseAmountRevision","billAmount","supplierCost","quoteAmount","price","supplier","quotationOffers","commercialRevision","finalPrice","preReturnSnapshot"]);
        // Supervisors enter invoice amounts and must read them back after refresh.
        // Keep quotation, supplier and other commercial fields private.
        if(String(user?.role||"")==="Supervisor"){
          for(const key of ["purchaseAmount","purchaseRecordedAt","purchaseAmountRevision","finalPrice"])financialKeys.delete(key);
        }
        const scrub=(value:any):any=>{
          if(Array.isArray(value)) return value.map(scrub);
          if(!value||typeof value!=="object") return value;
          const out:any={};
          for(const [k,v] of Object.entries(value)) if(!financialKeys.has(k)) out[k]=scrub(v);
          return out;
        };
        rows=rows.map((row:any)=>scrub(row));
      }
      const cursorValue = action === "v2_search_jobcards" || report === "WIP" || report === "COMPLETION_TARGET"
        ? rows[rows.length - 1]?.updated_at
        : rows[rows.length - 1]?.sort_time || rows[rows.length - 1]?.updated_at;
      const lastRow=rows[rows.length-1];
      const cursorId = action === "v2_search_jobcards" || report === "WIP" || report === "COMPLETION_TARGET" ? lastRow?.job_card : ["ID001","OVERTIME","REPEAT","JOB_COST","EFFICIENCY"].includes(report) ? lastRow?.session_id : lastRow?.event_id;
      const nextCursor = rows.length === limit && cursorValue && cursorId ? { before:String(cursorValue), before_id:String(cursorId) } : null;
      return reply({ ok:true, rows, next_cursor:nextCursor, limit, report:action === "v2_search_jobcards" ? "JOB_SEARCH" : report, user });
    }

    if (action === "save") {
      const originalExpected = Number(body.expected_revision);
      const originalProposed = body.data;
      if (!Number.isFinite(originalExpected) || !originalProposed || typeof originalProposed !== "object" || Array.isArray(originalProposed)) {
        return reply({ ok: false, code: "bad_request" }, 400);
      }

      // Multi-version compatibility authority:
      // stale full-state clients are rebased on the server using the exact historical
      // snapshot they originally edited. This prevents revision-conflict ping-pong
      // between old/new app versions and multiple devices.
      let baseData:any = null;
      let lastCurrent:any = null;

      // Bound conflict work per request: old 8-pass rebases multiplied wide
      // snapshot reads while all devices retried the same shared revision.
      const saveStartedAt=Date.now();
      for (let attempt = 0; attempt < 3 && Date.now()-saveStartedAt<5000; attempt++) {
        const { data: current, error: currentError } = await admin.from("workshop_state")
          .select("revision,data").eq("id","main").single();
        if (currentError) throw currentError;
        lastCurrent = current;

        let candidate:any;
        const currentRevision = Number(current.revision || 0);
        const archivedAudit = Object.hasOwn(current.data, "jobEditArchive");
        if (Object.hasOwn(originalProposed, "jobEditArchive") &&
            (!archivedAudit || !same(originalProposed.jobEditArchive, current.data.jobEditArchive))) {
          return reply({ ok:false, code:"job_edit_archive_marker_changed", revision:currentRevision, data:current.data }, 409);
        }

        // A V446 snapshot can contain the old full prefix, omit the marker, or
        // carry a stale tail. Job Card commands and preserveJobEditAuthority
        // create new audit entries; client snapshots cannot supply audit records
        // once the archive is active.
        const local = { ...originalProposed };
        if (archivedAudit) {
          delete local.jobEditArchive;
          delete local.jobEdits;
        }
        const translated = numberCodec ? jobNumberRequest(numberCodec, { action, data:local }).data : local;
        const proposed = withServerJobEditAudit(translated, current.data);
        if (currentRevision === originalExpected) {
          candidate = cloneValue(proposed);
        } else {
          if (!baseData) baseData = await baseStateForRevision(originalExpected, currentRevision, current.data);
          if (!baseData) {
            // Very old revisions created before history was enabled still fall back
            // to the legacy client conflict path once. The next retry will use a
            // revision that exists in history.
            return reply({ ok: false, code: "conflict", revision: current.revision, data: current.data }, 409);
          }
          candidate = threeWayMerge(withServerJobEditAudit(baseData, current.data), current.data, proposed);
        }

        candidate = preservePaintPurchasingHistory(preserveConsumablesHistory(preserveOperationalHistory(reconcileAutoOvertime(preserveClosedSessions(candidate, current.data), current.data), current.data, user), current.data), current.data);
        // Sublets are append-only through the authenticated command; old full-state clients cannot erase or forge them.
        try { candidate = preserveMaterialNilAuthority(candidate,current.data); }
        catch (error) {
          if (error instanceof Error && error.message === "material_nil_assignment_conflict")
            return reply({ok:false,code:"material_nil_assignment_conflict",message:"Reverse the confirmed NIL status before assigning materials.",revision:current.revision,data:current.data},409);
          throw error;
        }
        candidate.sublets = cloneValue(current.data?.sublets || []);
        candidate.subletAudit = cloneValue(current.data?.subletAudit || []);
        const consumablesCorrectionIssue=validateConsumablesManagerCorrections(candidate,current.data,user);
        if(consumablesCorrectionIssue) return reply({ok:false,code:"consumables_correction_forbidden",message:consumablesCorrectionIssue,revision:current.revision,data:current.data},403);
        candidate = preserveEstimateHistory(candidate, current.data);
        if (user.role !== "Manager") {
          const existingLeaves = mapById(current.data?.leaves || []);
          const forgedApproval = Array.isArray(candidate.leaves) && candidate.leaves.some((row:any) =>
            (row?.approvalType || row?.approvalId) && !existingLeaves.has(String(row.id)));
          if (forgedApproval) return reply({ok:false,code:"leave_approval_forbidden"},403);
        }
        candidate = preserveLeaveAuthority(candidate, current.data, user);
        candidate = preserveManagerTimeAuthority(candidate, current.data);
      candidate = preserveAuthoritativeReopens(candidate, current.data);
        candidate = preserveJobTypeAuthority(candidate, current.data, user);
        // Old phones must never erase or forge the server-owned promise-date audit.
        candidate = preserveReceptionPromiseAuthority(candidate, current.data);

        const idleConflict=id001AssignmentConflict(candidate,current.data);
        if(idleConflict)return reply({ok:false,code:"id001_already_assigned",message:"This technician already has an unfinished ID001 assignment. Review the existing assignment; pending changes are preserved.",employee:idleConflict.employee,revision:current.revision,data:current.data},409);

        const paintCorrectionIssue=validatePaintManagerCorrections(candidate,current.data,user);
        if (paintCorrectionIssue) return reply({ok:false,code:"paint_correction_forbidden",message:paintCorrectionIssue,revision:current.revision,data:current.data},403);

        const paintOrderIssue=paintOrderRules.validateNewOrders(candidate.paintPurchasing?.orders || [],current.data?.paintPurchasing?.orders || []);
        if (paintOrderIssue) return reply({ok:false,code:"paint_po_invalid",message:paintOrderIssue,revision:current.revision,data:current.data},409);

        // Keep profiles whose credentials are still active. Inactive staff may be
        // intentionally removed; an old full-state save must not remove active staff.
        const proposedUsers = Array.isArray(candidate.users) ? candidate.users : [];
        const presentUsers = new Set(proposedUsers.map((u: any) => String(u?.id || "")));
        const missingUsers = (Array.isArray(current.data?.users) ? current.data.users : [])
          .filter((u: any) => u?.id && !presentUsers.has(String(u.id)));
        if (missingUsers.length) {
          const { data: activeStaff, error: staffError } = await admin.from("staff_credentials")
            .select("user_id").eq("active", true)
            .in("user_id", missingUsers.map((u: any) => String(u.id)));
          if (staffError) throw staffError;
          const activeIds = new Set((activeStaff || []).map((x: any) => String(x.user_id)));
          for (const profile of missingUsers) {
            if (activeIds.has(String(profile.id))) proposedUsers.push(cloneValue(profile));
          }
          candidate.users = proposedUsers;
        }

        const unsafeIdeal = (candidate.assign || []).some((a: any) =>
          a && a.job === "ID001" && !a.cancelled && !a.completed && Number(a.idealSafeVersion || 0) < 1
        );
        if (unsafeIdeal) {
          return reply({ ok: false, code: "id001_update_required", revision: current.revision, data: current.data }, 409);
        }

        if (user.role === "Employee" && !validateEmployeeChange(user.id, current.data, candidate)) {
          return reply({ ok: false, code: "forbidden_change" }, 403);
        }

        candidate = preserveJobEditAuthority(candidate, current.data, user);
        candidate = preserveQcAuthority(candidate, current.data, user);
        candidate = normalizeCompletedSessionStatuses(reconcilePaintOrderCosts(candidate));

        const next = currentRevision + 1;
        const live = computeLiveStatus(candidate, next, user.id);
        const sections = Deno.env.get("SUPABASE_URL")?.replace(/\/$/, "") === "https://pjknotnjkufadqavcmii.supabase.co" &&
          Deno.env.get("ZUKAIT_SHARED_SECTION_SAVE_ENABLED") !== "false"
          ? sharedWorkshopSections(current.data, candidate) : null;
        const commitArgs = {p_expected_revision:currentRevision,p_changed_by:user.id,p_live:live};
        const { data: committed, error } = sections !== null
          ? await admin.rpc("zukait_commit_workshop_state_sections", {...commitArgs,...sections})
          : await admin.rpc("zukait_commit_workshop_state_v2", {...commitArgs,p_data:candidate});
        if (error) throw error;

        if (committed?.ok) {
          if(vehicleIndexLiveEnabled('ZUKAIT_VEHICLE_INDEX_INTAKE_ENABLED')&&['Manager','Supervisor'].includes(String(user.role))){
            try{const records=newSavedJobs(current.data?.jobs,candidate.jobs);
              if(records.length)await captureCommittedVehicleIntake(admin,user,committed,records,{enabled:true,sessionHash:await sha256Hex(token),onFailure:()=>console.warn('vehicle_index_intake_deferred:workshop')});}
            catch(_){console.warn('vehicle_index_intake_deferred:workshop');}
          }
          const committedRevision = Number(committed.revision || next);
          const rebased = currentRevision !== originalExpected;
          const auditReconciled = archivedAudit &&
            (!same(originalProposed.jobEditArchive, current.data.jobEditArchive) ||
             !same(originalProposed.jobEdits, numberCodec ? numberCodec.toPublic(current.data.jobEdits) : current.data.jobEdits));
          const reconciled = auditReconciled || !same(candidate, proposed);
          return reply({
            ok: true,
            // Backward compatibility: legacy clients only understand "revision".
            // When the server had to rebase, keep that field at the client's base
            // so its existing poller is forced to reload the authoritative state.
            revision: rebased ? originalExpected : committedRevision,
            server_revision: committedRevision,
            data: rebased || reconciled ? candidate : undefined,
            force_pull: rebased || reconciled,
            updated_by: user.id,
            rebased,
            original_revision: originalExpected,
            committed_from_revision: currentRevision,
            attempts: attempt + 1
          });
        }

        if (committed?.code !== "conflict") {
          return reply({ ok: false, code: committed?.code || "save_failed" }, 409);
        }
        // Another device committed between our read and RPC. Loop entirely on the
        // server and rebase the same original user change onto the newest state.
      }

      const latest = lastCurrent || (await admin.from("workshop_state").select("revision,data").eq("id","main").single()).data;
      return reply({ ok: false, code: "conflict_busy", revision: latest?.revision, data: latest?.data, retryable:true, retry_after_ms:3000 }, 409);
    }

    if (action === "backup") {
      if (user.role !== "Manager") return reply({ ok:false, code:"forbidden" }, 403);
      const { data: current, error } = await admin.from("workshop_state")
        .select("revision,data").eq("id","main").single();
      if (error) throw error;
      const { data: created, error: backupError } = await admin.from("workshop_backups").insert({
        created_by: user.id,
        revision: current.revision,
        data: current.data
      }).select("id,created_at,revision").single();
      if (backupError) throw backupError;
      return reply({ ok:true, backup:created });
    }

    if (action === "backup_list") {
      if (user.role !== "Manager") return reply({ ok:false, code:"forbidden" }, 403);
      const { data, error } = await admin.from("workshop_backups")
        .select("id,created_at,created_by,revision").order("created_at",{ascending:false}).limit(20);
      if (error) throw error;
      return reply({ ok:true, backups:data || [] });
    }

    return reply({ ok:false, code:"unknown_action" }, 400);
  } catch (e) {
    if(isStockWriteFrozen(e))return reply({ok:false,code:"stock_writes_frozen"},423);
    if((e as any)?.code==="42501"&&(e as any)?.message==="PAINTING_ISSUE_ATOMIC_MUTATION_REQUIRED")
      return reply({ok:false,code:"painting_issue_atomic_mutation_required",retryable:false},403);
    console.error(e);
    if(['job_identity_stale','job_number_retired','job_identity_allocation_required'].includes(String((e as any)?.message||'')))return reply({ok:false,code:String((e as any).message),retryable:false},409);
    // Old clients already preserve 403 queues rather than retry them forever.
    // New clients can explicitly reconcile this authority conflict from Sync.
    if (["mechanical_authority_conflict","mechanical_live_authority_conflict","mechanical_delivery_authority_conflict","mechanical_job_identity_conflict","mechanical_mixed_job_not_allowed"].includes(String((e as any)?.message||""))) {
      return reply({ok:false,code:String((e as any).message),retryable:false},403);
    }
    // A database deadline is temporary server pressure, not a broken network.
    const databaseCode=String((e as any)?.code||"");
    if(["57014","55P03","53300","53400","PGRST003"].includes(databaseCode)){
      return reply({ok:false,code:"database_busy",retryable:true,retry_after_ms:5000},503);
    }
    return reply({ ok:false, code:"server_error" }, 500);
  }
});

