import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { Pool } from 'pg';

const databaseUrl = new URL(process.env.DATABASE_URL);
assert.ok(['127.0.0.1','localhost'].includes(databaseUrl.hostname), 'smoke may only create a disposable local database');
const admin = new Pool({connectionString:databaseUrl.toString()});
const databaseName = 'foodle_probe_' + randomUUID().replaceAll('-', '');
databaseUrl.pathname = '/' + databaseName;
let app, probePool;
try {
  await admin.query('create database "' + databaseName + '"');
  const env = { ...process.env, DATABASE_URL:databaseUrl.toString(), NEXT_TELEMETRY_DISABLED:'1' };
  execFileSync('pnpm',['db:migrate'],{env,stdio:['ignore','ignore','inherit']});
  execFileSync('pnpm',['db:seed'],{env,stdio:['ignore','ignore','inherit']});
  probePool = new Pool({connectionString:databaseUrl.toString()});
  const freePort = net.createServer();
  freePort.listen(0,'127.0.0.1');
  await once(freePort,'listening');
  const {port} = freePort.address();
  await new Promise((resolve,reject) => freePort.close((error) => error ? reject(error) : resolve()));
  app = spawn(process.execPath,['node_modules/next/dist/bin/next','start','--hostname','127.0.0.1','--port',String(port)],{
    env,stdio:['ignore','ignore','inherit'],
  });
  const base = 'http://127.0.0.1:' + port;
  async function fetchApi(path, options = {}) {
    const response = await fetch(base + path, { ...options, signal: AbortSignal.timeout(16000) });
    return {status:response.status,body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';',1)[0]};
  }
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(base)).ok) break; } catch {}
    if (app.exitCode !== null || i === 99) throw Error('Production app did not start');
    await wait(100);
  }
  async function session() {
    const current = await fetchApi('/api/puzzles/today');
    assert.equal(current.body.status, 'available');
    const {puzzle} = current.body;
    const selections = puzzle.slots.map((slot) => ({slotId:slot.id,optionId:slot.options[1].id}));
    return {cookie:current.cookie,puzzleId:puzzle.id,selections,submissionId:randomUUID()};
  }
  function submit({cookie,...input}) {
    return fetchApi('/api/cook',{method:'POST',headers:{cookie,'content-type':'application/json'},body:JSON.stringify(input)});
  }
  function status({cookie,puzzleId,submissionId}) {
    return fetchApi('/api/cook/' + submissionId + '?puzzleId=' + puzzleId, {headers:{cookie}});
  }
  const [first, second] = await Promise.all([session(), session()]);
  const start = performance.now();
  const accepted = await Promise.all([submit(first),submit(second)]);
  const missAcceptanceMs = Math.round((performance.now() - start) * 100) / 100;
  assert.ok(accepted.every((r) => r.status === 202), JSON.stringify(accepted.map((r) => r.status)));
  const waitForResult = async (request) => {
    while (performance.now() - start < 105000) {
      const result = await status(request);
      if (result.status === 200) return result.body;
      assert.equal(result.status, 202, JSON.stringify(result.body));
      await wait(2000);
    }
    throw Error('Foodle image status did not complete within the smoke window');
  };
  const [result1,result2] = await Promise.all([waitForResult(first),waitForResult(second)]);
  const generationElapsed = Math.round(performance.now() - start);
  assert.equal(result1.imageUrl,result2.imageUrl);
  assert.ok([result1,result2].every((result)=>result.attemptNumber===1 && result.remainingAttempts===2));
  const image = await fetch(result1.imageUrl, {headers:{Range:'bytes=0-31'},signal:AbortSignal.timeout(15000)});
  assert.ok(image.ok && image.headers.get('content-type')?.startsWith('image/'));
  await image.body?.cancel();
  const times = [];
  for (let i = 0; i < 30; i++) {
    const fresh = await session();
    const at = performance.now();
    const cached = await submit(fresh);
    times.push(performance.now() - at);
    assert.equal(cached.status,200);
    assert.equal(cached.body.imageUrl,result1.imageUrl);
  }
  const {rows} = await probePool.query('select image_url, provider_request_id, use_count, status from image_cache');
  assert.equal(rows.length,1);
  assert.equal(rows[0].image_url,result1.imageUrl);
  assert.ok(rows[0].provider_request_id);
  assert.equal(rows[0].use_count,32);
  assert.equal(rows[0].status,'ready');
  const sorted = times.sort((a,b)=>a-b);
  const p95 = Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1] * 100) / 100;
  console.log(JSON.stringify({
    smoke:'pass', environment:'local Next.js production server and PostgreSQL', provider:'production Leesfield',
    missAcceptanceMs, frontendObservedMissMs:generationElapsed, imageHost:new URL(result1.imageUrl).host,
    anonymousAssetStatus:image.status, cacheRuns:sorted.length, cacheSamplesMs:times, cacheP95Ms:p95, distinctStoredProviderRequests:rows.length,
  },null,2));
} finally {
  if (app && app.exitCode === null && app.signalCode === null) {
    const stopped = once(app,'exit');
    app.kill('SIGTERM');
    await stopped;
  }
  await probePool?.end();
  await admin.query('drop database if exists "' + databaseName + '" with (force)');
  await admin.end();
}
