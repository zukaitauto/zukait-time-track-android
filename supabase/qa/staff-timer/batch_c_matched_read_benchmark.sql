-- Isolated QA synthetic matched session read benchmark. No application table changes.
BEGIN;
SET LOCAL statement_timeout='20s';
CREATE TEMP TABLE batchc_rows ON COMMIT DROP AS SELECT i AS id, (i%40)::int AS emp, jsonb_build_object('id',i,'emp',i%40,'start',i*60000::bigint,'end',i*60000::bigint+30000,'job','QA-'||i,'note',repeat(md5(i::text),4)) AS record FROM generate_series(1,10000) i;
CREATE INDEX ON batchc_rows(emp,id);
CREATE TEMP TABLE batchc_snapshot ON COMMIT DROP AS SELECT jsonb_agg(record ORDER BY id) AS data FROM batchc_rows;
ANALYZE batchc_rows;
ANALYZE batchc_snapshot;
CREATE TEMP TABLE batchc_results(kind text, elapsed_ms numeric, bytes integer, digest text) ON COMMIT DROP;
DO $bench$ DECLARE a jsonb; b jsonb; t timestamptz; k integer; BEGIN
FOR k IN 1..11 LOOP
 t:=clock_timestamp(); SELECT jsonb_agg(r ORDER BY (r->>'id')::int) INTO a FROM batchc_snapshot s CROSS JOIN LATERAL jsonb_array_elements(s.data) r WHERE (r->>'emp')::int=7;
 IF k>1 THEN INSERT INTO batchc_results VALUES('snapshot',extract(epoch FROM clock_timestamp()-t)*1000,octet_length(a::text),md5(a::text)); END IF;
 t:=clock_timestamp(); SELECT jsonb_agg(record ORDER BY id) INTO b FROM batchc_rows WHERE emp=7;
 IF k>1 THEN INSERT INTO batchc_results VALUES('row_level',extract(epoch FROM clock_timestamp()-t)*1000,octet_length(b::text),md5(b::text)); END IF;
 IF a IS DISTINCT FROM b OR jsonb_array_length(a)<>250 THEN RAISE EXCEPTION 'matched result mismatch'; END IF;
END LOOP; END $bench$;
SELECT kind,count(*) trials,round(avg(elapsed_ms),3) mean_ms,round(min(elapsed_ms),3) min_ms,round(max(elapsed_ms),3) max_ms,min(bytes) matched_bytes,count(distinct digest) digest_variants FROM batchc_results GROUP BY kind ORDER BY kind;
COMMIT;
