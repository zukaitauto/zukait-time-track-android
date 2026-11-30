'use strict';
const assert=require('node:assert/strict');
const {checkChangedPaths}=require('../scripts/reusable-release-stock-policy.cjs');
assert.equal(checkChangedPaths(['app/src/main/assets/purchaser.js','app/build.gradle','tests/purchaser.mjs','release-manifest.json']),true);
assert.equal(checkChangedPaths([]),true);
for(const p of ['supabase/functions/workshop-api/index.ts','supabase/staged/new.sql','.github/workflows/deploy.yml','scripts/deploy.cjs','package.json','app/src/main/assets/migrations/new.js','app/src/main/assets/new.sql','tests/deploy.sh','../app/build.gradle','/app/build.gradle','app/src/main/assets/../../supabase/x','app/src/main/assets/x.ps1'])assert.throws(()=>checkChangedPaths([p]),p);
console.log('PASS: 14 client-only Stock/backend path policy checks.');
