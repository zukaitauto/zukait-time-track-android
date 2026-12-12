import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { chromium, webkit } from 'playwright';

const run = promisify(execFile);
const base = 'https://omqgkqknbdcnotabffek.supabase.co/functions/v1/';
const asset = readFileSync('app/src/main/assets/cloud_sync.js', 'utf8');
const endpoint = /const API_URL='([^']+)'/.exec(asset)?.[1];
const fakeHost = 'https://b8-fixture.invalid/';
const staff = 'qa-b4-b8-manager-http';
const employee = 'qa-b1-emp-b8-http';
const key = process.env.ZUKAIT_B8_TEST_KEY;
const managerToken = process.env.ZUKAIT_B8_TEST_MANAGER;
assert.ok(key && managerToken && endpoint,'QA fixture credentials and client endpoint required');

async function call(path, action, token) {
  const { stdout } = await run('curl', [
    '--silent', '--show-error', '--max-time', '20',
    '--header', 'apikey: ' + key, '--header', 'Content-Type: application/json',
    ...token ? ['--header','x-zukait-session: ' + token] : [],
    '--data',JSON.stringify({ action }), '--write-out','\n%{http_code} %{time_total} %{size_download}',
    base + path
  ], { maxBuffer: 5 * 1024 * 1024 });
  const last = stdout.lastIndexOf('\n'), raw = stdout.slice(0,last);
  const [status,seconds,bytes]=stdout.slice(last+1).trim().split(' ').map(Number);
  let data={};
  try { data=JSON.parse(raw); } catch {}
  return { status, seconds, bytes, data };
}
const preview='workshop-api-b8-preview';
for (const [name, engine] of [['Chromium',chromium],['WebKit',webkit]]) {
  const browser = await engine.launch({ headless:true });
  try {
    const page=await browser.newPage();
    await page.route(fakeHost,route=>route.fulfill({ contentType:'text/html',body:'<!doctype html><title>B8 fixture</title>' }));
    await page.route(endpoint,async route=>{
      // Send the native and Web client's unchanged request body through the
      // separate QA deployment so this test cannot contact production.
      const request=route.request();
      if (request.method()==='OPTIONS') {
        await route.fulfill({status:204,headers:{'access-control-allow-origin':'*',
          'access-control-allow-methods':'POST','access-control-allow-headers':'content-type,apikey,x-zukait-session'}});
        return;
      }
      const body=request.postDataJSON();
      assert.equal(body.action,'live_status');
      assert.equal((await request.allHeaders())['x-zukait-session'],managerToken);
      const response=await call(preview,body.action,managerToken);
      await route.fulfill({ status:response.status,json:response.data,headers:{'access-control-allow-origin':'*'} });
    });
    await page.goto(fakeHost);
    await page.evaluate(({staff,token})=>{
      window.me={id:staff,role:'Manager'};
      window.zukaitAuth={getToken:()=>token};
    },{staff,token:managerToken});
    await page.addScriptTag({ content:asset });
    const state=await page.evaluate(async()=>{
      const confirmed=await window.zukaitCloud.pullLiveStatus();
      return { confirmed, rows:window.zukaitServerLive?.rows, fresh:window.zukaitServerLive?.fresh };
    });
    assert.equal(state.confirmed,true);
    assert.equal(state.fresh,true);
    assert.equal(state.rows.length,1);
    assert.equal(state.rows.find(row=>row.employee_id===employee)?.status,'Working');
    await page.context().setOffline(true);
    const offline = await page.evaluate(() => window.zukaitCloud.pullLiveStatus());
    assert.equal(offline,false);
    assert.equal(await page.evaluate(() => window.zukaitCloud.liveFresh),false);
    console.log(name+' authenticated application live-status and offline read guard passed.');
  } finally {
    await browser.close();
  }
}
