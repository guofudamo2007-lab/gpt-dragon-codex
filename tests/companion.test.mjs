import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { startHttp } from '../server.mjs';
import { SHOW, showFrame, normalizeDemoState } from '../ui/dragon-state.js';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the seven-shot show carries exactly one pet interaction and finishes on failure', () => {
  let state = normalizeDemoState({ patCount: 7 });
  const frames = SHOW.map((_, i) => state = showFrame(i, state));
  assert.deepEqual(frames.map(f => [f.effortIndex, f.activity, f.patCount]), [
    [0,'idle',7], [2,'idle',7], [3,'running',7], [4,'needs_input',7],
    [4,'needs_input',8], [2,'completed',8], [2,'failed',8]
  ]);
  assert.ok(frames.every(f => f.active && f.form === 'auto'));
});

test('show runs on the service after the sender leaves and a manual edit cancels it', async t => {
  const http = await startHttp({ initialDemo:true, service:{ async close() {} } });
  t.after(() => http.close());
  const headers = { 'Content-Type':'application/json', 'X-Dragon-Token':http.token };
  const post = patch => fetch(http.url+'api/demo', {method:'POST', headers, body:JSON.stringify(patch)}).then(r=>r.json());
  const first = await post({playback:'start'});
  assert.equal(first.showStep, 0);
  await new Promise(r=>setTimeout(r, 2900));
  const next = await fetch(http.url+'api/demo',{headers}).then(r=>r.json());
  assert.equal(next.showStep, 1);
  assert.ok(next.revision > first.revision);
  assert.equal((await post({activity:'failed'})).showStep,-1);
  await new Promise(r=>setTimeout(r, 2850));
  assert.equal((await fetch(http.url+'api/demo',{headers}).then(r=>r.json())).activity,'failed');
});

test('all face plates share the master canvas and enter both signed bundles', async () => {
  const manifest = JSON.parse(await readFile(path.join(root,'dist/build-manifest.json')));
  const master = await readFile(path.join(root,'assets/dragon-awake.png'));
  const digests = new Set();
  for (const name of ['blink','pat','completed','running','failed','needs_input']) {
    const asset = 'assets/face-'+name+'.png';
    const png = await readFile(path.join(root,asset));
    assert.deepEqual(png.subarray(16,26), master.subarray(16,26));
    assert.equal(png[25],6);
    digests.add(manifest.inputs[asset]);
    for (const page of ['index','pet']) assert.ok((await readFile(path.join(root,'ui',page+'.html'),'utf8')).includes('../'+asset));
  }
  assert.equal(digests.size,6);
  assert.ok(!digests.has(undefined));
});

test('owned legacy layout upgrades through dry-run, preserves foreign files, then uninstalls', async t => {
  const temp = await mkdtemp(path.join(tmpdir(),'龙娘 升级测试 '));
  t.after(()=>rm(temp,{recursive:true,force:true}));
  const dest=path.join(temp,'旧版 安装');
  const cli=path.join(temp,'fixture-cli.mjs');
  await writeFile(cli, `const args=process.argv.slice(2);
    console.log(args.includes('--json') ? JSON.stringify({marketplaces:[],installed:[]}) : 'fixture CLI');`);
  function invoke(...args) {
    return spawnSync(process.execPath,[path.join(root,'scripts/install.mjs'),'--dest',dest,'--codex',cli,...args],{encoding:'utf8',windowsHide:true});
  }
  let result=invoke('--prepare-only');
  assert.equal(result.status,0,result.stderr);
  const marker=path.join(dest,'.gpt-dragon-install.json');
  const legacy=JSON.parse(await readFile(marker));
  legacy.version='0.1.0-preview.1';
  await writeFile(marker,JSON.stringify(legacy));
  const pet=path.join(dest,'plugins','gpt-dragon-codex','dist','pet.html');
  await rm(pet);
  const extra=path.join(dest,'personal.txt');
  await writeFile(extra,'keep me');
  result=invoke('--dry-run');
  assert.equal(result.status,0,result.stderr);
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  assert.ok(result.stdout.includes('0.1.0-preview.1 → ' + pkg.version), result.stdout);
  await assert.rejects(access(pet));
  result=invoke('--prepare-only');
  assert.equal(result.status,0,result.stderr);
  assert.equal((await readFile(pet)).compare(await readFile(path.join(root,'dist/pet.html'))),0);
  result=invoke('--uninstall');
  assert.equal(result.status,0,result.stderr);
  await assert.rejects(access(marker));
  await assert.rejects(access(pet));
  assert.equal(await readFile(extra,'utf8'),'keep me');
});

test('DPI placement clamps negative monitors and snaps only inside the threshold', {skip:process.platform!=='win32'}, () => {
  const code = `Add-Type -Path (Join-Path (Get-Location) 'scripts/DesktopWindow.cs')
    if ([DragonDesktop]::Snap(-1921,300,-1920,0,12) -ne -1920) { exit 1 }
    if ([DragonDesktop]::Snap(-310,300,-1920,0,12) -ne -300) { exit 2 }
    if ([DragonDesktop]::Snap(-850,300,-1920,0,12) -ne -850) { exit 3 }
    if ([DragonDesktop]::Snap(2999,600,0,1920,0) -ne 1320) { exit 4 }`;
  const result=spawnSync('powershell.exe',['-NoProfile','-Command',code],{cwd:root,encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
});

test('current-chat follower handles native events without starting a model task', {skip:process.platform!=='win32'}, () => {
  const result=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'tests/chat-follow.ps1')],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
});

test('desktop carry detects sustained shaking, ignores slow motion and jitter, and recovers', {skip:process.platform!=='win32'}, () => {
  const result=spawnSync('powershell.exe',['-NoProfile','-STA','-ExecutionPolicy','Bypass','-File',
    path.join(root,'tests/native-carry.ps1'),'-LogicOnly'],{encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);
});
