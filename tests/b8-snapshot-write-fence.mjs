import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema qa_b1;
    create table workshop_state(id text primary key, revision bigint, data jsonb);
    insert into workshop_state values ('main',1,'{"jobs":[{"no":"J1"}],"assign":[{"id":"A1"}],"sessions":[{"id":"S1"}],"parts":[]}');
  `);
  await db.exec(readFileSync('supabase/qa/staff-timer/b8_snapshot_write_fence.sql','utf8'));
  await db.exec(`
    create trigger row_authority_write_fence before insert or update or delete on workshop_state
      for each row execute function qa_b1.fence_legacy_workshop_state();
    create trigger row_authority_truncate_fence before truncate on workshop_state
      for each statement execute function qa_b1.fence_legacy_workshop_state();
    update workshop_state set revision=2,data=data||'{"parts":[{"id":"P1"}]}';
  `);
  for (const section of ['jobs','assign','sessions','employeeTimeActionAudit','lastActions','jobEdits',
    'suggestedEdits','corrections','reworkLogs','reopenLogs','reworks']) {
    await assert.rejects(db.query('update workshop_state set revision=3,data=data||$1::jsonb',[{[section]:null}]),
      new RegExp('row_authority_legacy_write_blocked: '+section));
  }
  for (const statement of [
    "insert into workshop_state values ('other',1,'{}')", 'delete from workshop_state',
    'truncate workshop_state', "update workshop_state set id='other'",
  ]) await assert.rejects(db.exec(statement),/row_authority_snapshot_replacement_forbidden/);

  const [{revision,data}]=(await db.query('select revision,data from workshop_state')).rows;
  assert.equal(revision,2);
  assert.deepEqual(data.sessions,[{id:'S1'}]);
  assert.deepEqual(data.parts,[{id:'P1'}]);
  assert.equal((await db.query("select has_function_privilege('service_role','qa_b1.fence_legacy_workshop_state()','EXECUTE') allowed")).rows[0].allowed,false);
  console.log('B8 snapshot fence rehearsal passed protected updates, replacement, truncate and legacy parts compatibility.');
} finally {
  await db.close();
}
