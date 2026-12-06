#!/usr/bin/env bash
# Rehearse a full backup and restore of synthetic B1–B8 data in a temporary
# local cluster. Run from the repository with PostgreSQL 17 binaries on PATH.
set -euo pipefail
qa_dir="$(cd "$(dirname "$0")" && pwd)"
scratch="$(mktemp -d)"
export PGHOST=127.0.0.1 PGPORT="${B8_TEST_PORT:-55482}" PGUSER="$(id -un)"
cleanup() {
  pg_ctl -D "$scratch/cluster" -m fast -w stop >/dev/null 2>&1 || true
  rm -rf -- "$scratch"
}
trap cleanup EXIT
initdb -D "$scratch/cluster" --no-locale --encoding=UTF8 -A trust >/dev/null
pg_ctl -D "$scratch/cluster" -l "$scratch/server.log" \
  -o "-h $PGHOST -p $PGPORT -c unix_socket_directories=''" -w start >/dev/null
createdb b8_source
createdb b8_restore

psql -X -v ON_ERROR_STOP=1 -d b8_source >/dev/null <<'SQL'
create role anon;
create role authenticated;
create role service_role;
create schema private;
create table private.qa_timer_assignment_records(id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
create table private.qa_timer_session_records(like private.qa_timer_assignment_records including all);
create table private.qa_timer_audit_records(request_id text primary key,source_revision bigint,record jsonb,record_position bigint,record_revision bigint default 1);
create table public.staff_credentials(user_id text primary key,display_name text,role text,department text,active boolean,must_change boolean);
create table public.staff_sessions(user_id text,token_hash text primary key,revoked_at timestamptz);
create table public.workshop_state(id text primary key,data jsonb,revision bigint);
insert into public.workshop_state values ('main','{"jobs":[],"assign":[],"sessions":[],"employeeTimeActionAudit":[]}',3);
SQL
for phase in b1_start_resume b2_pause_finish b3_duty b4_management b5_reporting b6_job_cards b7_qc b8_live_preview b8_identity_backfill b8_row_write_rehearsal b8_snapshot_write_fence; do
  psql -X -v ON_ERROR_STOP=1 -d b8_source -f "$qa_dir/$phase.sql" >/dev/null
done
psql -X -v ON_ERROR_STOP=1 -d b8_source >/dev/null <<'SQL'
insert into public.staff_credentials values
 ('qa-b4-b8-manager-restore','QA Manager','Manager','Management',true,false),
 ('qa-b1-emp-b8-restore','QA Technician','Employee','Denter',true,false);
insert into public.staff_sessions values ('qa-b4-b8-manager-restore','restore-manager-token',null);
select qa_b1.job_save_commit('restore-manager-token',
 '{"requestId":"b8000000-0000-4000-8000-000000000001","operation":"CREATE","department":"Bodyshop","number":"B8RESTORE","jobType":"CASH","received":true,"reason":"Synthetic restore fixture","details":{"make":"QA","model":"Car","reg":"QA1","customer":"Fixture","mobile":"1000"}}',
 null,null);
insert into qa_b1.assignment_records(id,record,source_revision,record_position) values
 ('qa-b1-assignment-b8-restore','{"id":"qa-b1-assignment-b8-restore","job":"qa-b1-job-b8000000-0000-4000-8000-000000000001","emp":"qa-b1-emp-b8-restore","suggested":60,"completed":false}',1,1);
insert into qa_b1.session_records(id,record,source_revision,record_position) values
 ('qa-b1-session-b8-restore','{"id":"qa-b1-session-b8-restore","job":"qa-b1-job-b8000000-0000-4000-8000-000000000001","emp":"qa-b1-emp-b8-restore","assignmentId":"qa-b1-assignment-b8-restore","start":1796184000000,"end":null}',1,1);
insert into qa_b1.audit_records(request_id,record,source_revision,record_position) values
 ('qa-b1-request-b8-restore','{"id":"qa-b1-request-b8-restore","type":"START","serverAt":1796184000000}',1,1);
SQL
psql -X -v ON_ERROR_STOP=1 -d b8_source >/dev/null <<'SQL'
select qa_b8.stage_workshop_snapshot(3);
update public.workshop_state set revision=4, data='{
 "jobs":[{"no":"12219"}],
 "assign":[{"id":"legacy-A","job":"12219","emp":"EMP001"}],
 "sessions":[{"id":"legacy-S","assignmentId":"legacy-A","start":1796184000000,"end":1796187600000}],
 "employeeTimeActionAudit":[{"id":"legacy-T","assignmentId":"legacy-A","sessionId":"legacy-S"}],
 "parts":[{"id":"legacy-P","jobCard":"12219"}]
}' where id='main';
select qa_b8.stage_workshop_snapshot(4);
select qa_b8.open_row_rehearsal(4);
create trigger rehearsal_row_fence before insert or update or delete on public.workshop_state
 for each row execute function qa_b1.fence_legacy_workshop_state();
create trigger rehearsal_truncate_fence before truncate on public.workshop_state
 for each statement execute function qa_b1.fence_legacy_workshop_state();
update public.workshop_state set revision=5,data=data||'{"parts":[{"id":"latest-part"}]}' where id='main';
SQL
finish_sql="$(cat <<'SQL'
select qa_b8.commit_row_rehearsal('b8000000-0000-4000-8000-000000000002','synthetic-rehearsal',4,
 '[{"section":"sessions","id":"legacy-S","record":{"id":"legacy-S","assignmentId":"legacy-A","start":1796184000000,"end":1796191200000}},
   {"section":"employeeTimeActionAudit","id":"legacy-finish","record":{"id":"legacy-finish","sessionId":"legacy-S","type":"FINISH"}}]');
SQL
)"
PGAPPNAME=b8_first_writer psql -X -v ON_ERROR_STOP=1 -At -d b8_source \
 -c "begin; ${finish_sql} select pg_sleep(2); commit;" > "$scratch/writer" &
writer_pid=$!
writer_ready=false
for ((attempt=0;attempt<50;attempt++)); do
  if [[ "$(psql -X -At -d b8_source -c "select exists(select from pg_stat_activity where application_name='b8_first_writer' and wait_event='PgSleep')")" == "t" ]]; then
    writer_ready=true
    break
  fi
  sleep 0.04
done
[[ "$writer_ready" == true ]]
psql -X -v ON_ERROR_STOP=1 -At -d b8_source -c "$finish_sql" > "$scratch/replay"
wait "$writer_pid"
grep -qx '5' "$scratch/replay"
[[ "$(psql -X -At -d b8_source -c 'select count(*) from qa_b8.write_receipts')" == "1" ]]
if psql -X -v ON_ERROR_STOP=1 -d b8_source -c "update public.workshop_state set data=data||'{\"sessions\":[]}'" > "$scratch/fence" 2>&1; then
  echo "Legacy overwrite unexpectedly succeeded" >&2
  exit 1
fi
grep -q 'row_authority_legacy_write_blocked: sessions' "$scratch/fence"
pg_dump -Fc -f "$scratch/b8.dump" b8_source
pg_restore --exit-on-error --single-transaction -d b8_restore "$scratch/b8.dump"

query="select public.zukait_qa_b8_live_status('restore-manager-token'), (select jsonb_agg(to_jsonb(r) order by request_id) from qa_b1.job_save_history r), (select jsonb_agg(to_jsonb(a) order by request_id) from qa_b1.audit_records a), (select data from public.workshop_state where id='main'), qa_b8.reconstruct_snapshot(3), qa_b8.reconstruct_snapshot(4), qa_b8.project_latest_recovery(), (select qa_b8.project_latest_recovery()->'data'->'sessions'->0->>'end'='1796191200000' and qa_b8.project_latest_recovery()->'data'->'parts'->0->>'id'='latest-part'), has_function_privilege('authenticated','public.zukait_qa_b8_live_status(text)','EXECUTE');"
for db in b8_source b8_restore; do
  psql -X -v ON_ERROR_STOP=1 -At -d "$db" -c "$query" > "$scratch/$db.json"
done
cmp "$scratch/b8_source.json" "$scratch/b8_restore.json"
grep -q '"status": "Working"' "$scratch/b8_restore.json"
grep -q '|t|f$' "$scratch/b8_restore.json"
psql -X -v ON_ERROR_STOP=1 -At -d b8_restore > "$scratch/reverse" <<'SQL'
begin;
lock public.workshop_state in access exclusive mode;
lock qa_b8.row_head in access exclusive mode;
create temp table recovery_image on commit drop as select qa_b8.project_latest_recovery() image;
drop trigger rehearsal_row_fence on public.workshop_state;
drop trigger rehearsal_truncate_fence on public.workshop_state;
update public.workshop_state w set revision=w.revision+1,data=r.image->'data'
 from recovery_image r where w.id='main' and w.revision=(r.image->>'legacy_revision')::bigint;
select w.revision=6 and w.data=r.image->'data' from public.workshop_state w,recovery_image r where w.id='main';
commit;
SQL
grep -qx 't' "$scratch/reverse"
echo "B8 local custom-format backup and restore passed: source snapshot, working status, Job Card and timer receipts, latest committed row write, concurrent retry, legacy fence and reverse projection reproduced."
