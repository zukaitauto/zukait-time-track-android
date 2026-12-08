#!/usr/bin/env bash
# Disposable local cluster only. No hosted database credentials.
set -euo pipefail
export PATH="/usr/lib/postgresql/17/bin:$PATH"
scratch=$(mktemp -d)
export PGHOST="$scratch" PGPORT=55482 PGUSER="$(id -un)"
trap 'pg_ctl -D "$scratch/db" -m fast -w stop >/dev/null 2>&1 || true; rm -rf "$scratch"' EXIT
initdb -D "$scratch/db" --no-locale --encoding=UTF8 -A trust >/dev/null
pg_ctl -D "$scratch/db" -l "$scratch/server.log" -o "-h '' -k $scratch -p $PGPORT" -w start >/dev/null
createdb source
createdb restored
export PGDATABASE=source
psql -X -v ON_ERROR_STOP=1 <<'SQL'
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE SCHEMA qa_b1;
CREATE TABLE public.workshop_state(id text PRIMARY KEY,revision bigint,data jsonb);
INSERT INTO public.workshop_state VALUES('main',10,'{"jobs":[{"no":"J1"}],"assign":[{"id":"A1","emp":"E1","job":"J1"}],"sessions":[{"id":"S1","assignmentId":"A1","start":100,"end":null}],"employeeTimeActionAudit":[{"id":"START1"}],"parts":[]}');
SQL
for phase in b8_identity_backfill b8_row_write_rehearsal b8_snapshot_write_fence; do
 psql -X -v ON_ERROR_STOP=1 -f "supabase/qa/staff-timer/$phase.sql"
done
psql -X -v ON_ERROR_STOP=1 <<'SQL'
SELECT qa_b8.stage_workshop_snapshot(10);
SELECT qa_b8.open_row_rehearsal(10);
CREATE TRIGGER rehearsal_row_fence BEFORE INSERT OR UPDATE OR DELETE ON public.workshop_state FOR EACH ROW EXECUTE FUNCTION qa_b1.fence_legacy_workshop_state();
CREATE TRIGGER rehearsal_truncate_fence BEFORE TRUNCATE ON public.workshop_state FOR EACH STATEMENT EXECUTE FUNCTION qa_b1.fence_legacy_workshop_state();
UPDATE public.workshop_state SET revision=11,data=data||'{"parts":[{"id":"P1"}]}';
SQL
finish="SELECT qa_b8.commit_row_rehearsal('b8000000-0000-4000-8000-000000000001','E1',10,'[{\"section\":\"sessions\",\"id\":\"S1\",\"record\":{\"id\":\"S1\",\"assignmentId\":\"A1\",\"start\":100,\"end\":200}},{\"section\":\"employeeTimeActionAudit\",\"id\":\"FINISH1\",\"record\":{\"id\":\"FINISH1\"}}]');"
PGAPPNAME=batchc_writer psql -X -v ON_ERROR_STOP=1 -At -c "BEGIN; $finish SELECT pg_sleep(2); COMMIT;" >"$scratch/writer" &
pid=$!
ready=false
for i in {1..50}; do
 if [[ "$(psql -X -At -c "SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='batchc_writer' AND wait_event='PgSleep')")" == t ]]; then ready=true; break; fi
 sleep .04
done
[[ "$ready" == true ]]
[[ "$(psql -X -v ON_ERROR_STOP=1 -At -c "$finish")" == 11 ]]
wait "$pid"
[[ "$(psql -X -At -c 'SELECT count(*) FROM qa_b8.write_receipts')" == 1 ]]
if psql -X -v ON_ERROR_STOP=1 -c "UPDATE public.workshop_state SET data=data||'{\"sessions\":[]}'" >"$scratch/fence" 2>&1; then exit 1; fi
grep -q 'row_authority_legacy_write_blocked: sessions' "$scratch/fence"
pg_dump -Fc -f "$scratch/backup.dump" source
pg_restore --exit-on-error --single-transaction -d restored "$scratch/backup.dump"
query="SELECT qa_b8.project_latest_recovery(),qa_b8.reconstruct_snapshot(10),(SELECT jsonb_agg(to_jsonb(r) ORDER BY request_id) FROM qa_b8.write_receipts r),has_function_privilege('authenticated','qa_b8.commit_row_rehearsal(uuid,text,bigint,jsonb)','EXECUTE');"
for db in source restored; do psql -X -v ON_ERROR_STOP=1 -At -d "$db" -c "$query" >"$scratch/$db.json"; done
cmp "$scratch/source.json" "$scratch/restored.json"
psql -X -v ON_ERROR_STOP=1 -d restored <<'SQL'
BEGIN;
LOCK public.workshop_state IN ACCESS EXCLUSIVE MODE;
LOCK qa_b8.row_head IN ACCESS EXCLUSIVE MODE;
CREATE TEMP TABLE recovery_image ON COMMIT DROP AS SELECT qa_b8.project_latest_recovery() image;
DROP TRIGGER rehearsal_row_fence ON public.workshop_state;
DROP TRIGGER rehearsal_truncate_fence ON public.workshop_state;
UPDATE public.workshop_state w SET revision=w.revision+1,data=r.image->'data' FROM recovery_image r WHERE w.id='main' AND w.revision=(r.image->>'legacy_revision')::bigint;
SELECT 1 / CASE WHEN w.revision=12 AND w.data=r.image->'data' AND w.data->'sessions'->0->>'end'='200' AND jsonb_array_length(w.data->'employeeTimeActionAudit')=2 AND w.data->'parts'->0->>'id'='P1' THEN 1 ELSE 0 END FROM public.workshop_state w,recovery_image r WHERE w.id='main';
COMMIT;
SQL
echo 'PASS native PostgreSQL dump/restore, concurrent exact retry, legacy fence and reverse projection with latest session, audit and parts retained'
