import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const read = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const workflow = read('.github/workflows/ns2-clean-install-pg17.yml');
const order = step => {
  const start = workflow.indexOf('name: '+step);
  assert.notEqual(start, -1);
  const list = workflow.slice(start).match(/for f in ([^\n]+); do/);
  assert.ok(list, step);
  return list[1].split(' ');
};
const prerequisites = order('Install prerequisite schema');
const migrations = order('Install seven ordered migrations');
assert.equal(migrations.length, 7);
assert.deepEqual(migrations, [...new Set(migrations)].sort());

const db = new PGlite();
try {
  for (const file of prerequisites) {
    // The fixture uses core gen_random_uuid; PGlite does not bundle pgcrypto.
    await db.exec(read(file).replace('create extension if not exists pgcrypto;', ''));
  }
  const accountantAuthority = async () => (await db.query(`
    SELECT oid::regprocedure::text signature, pg_get_functiondef(oid) definition, proacl
    FROM pg_proc
    WHERE pronamespace='public'::regnamespace AND proname IN (
      'zukait_purchase_invoice_save','zukait_purchase_invoice_list',
      'zukait_purchase_invoice_correct_header','zukait_purchase_invoice_audit_list',
      'zukait_invoice_price_apply_commit','zukait_invoice_price_reconcile_commit')
    ORDER BY signature`)).rows;
  const before = await accountantAuthority();
  assert.equal(before.length, 6);

  for (const pass of ['install', 'reapply']) {
    if (pass === 'reapply') {
      await db.exec('UPDATE public.zukait_ns2_write_control SET frozen=true WHERE id');
    }
    await db.transaction(async tx => {
      for (const file of migrations) {
        try {
          await tx.exec(read('supabase/migrations/'+file));
        } catch (error) {
          throw new Error(pass+' failed at '+file+': '+error.message, {cause:error});
        }
      }
      await tx.exec(read('tests/ns2-migration-invariants.sql'));
    });
    assert.deepEqual(await accountantAuthority(), before);
    const {rows} = await db.query('SELECT frozen FROM public.zukait_ns2_write_control WHERE id');
    assert.deepEqual(rows, [{frozen:pass === 'reapply'}]);
    console.log('PASS NS2 '+pass+' — all seven migrations, Accountant authority, execution grants and freeze state');
  }
} finally {
  await db.close();
}
