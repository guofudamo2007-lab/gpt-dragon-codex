import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { verifyBuildArtifacts } from '../scripts/build-ui.mjs';
import { inspectPackage } from '../scripts/doctor.mjs';
import { packRelease } from '../scripts/pack-release.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('package.json default entrypoints use loopback and free port rather than 0.0.0.0:3000', async () => {
  const pkg = JSON.parse(await readFile(join(ROOT, 'package.json'), 'utf8'));
  for (const key of ['start', 'dev', 'demo']) {
    assert.ok(!pkg.scripts[key].includes('0.0.0.0'), `${key} must not expose 0.0.0.0 by default`);
    assert.ok(pkg.scripts[key].includes('--port 0'), `${key} must use automatic free port 0`);
  }
  assert.ok(pkg.scripts['preview:container'].includes('--allow-network-preview'));
  assert.ok(pkg.scripts['preview:container'].includes('--demo'));
});

test('verifyBuildArtifacts passes on clean repo and catches missing or stale dist files', async (t) => {
  const cleanCheck = await verifyBuildArtifacts(ROOT);
  assert.equal(cleanCheck.ok, true, cleanCheck.errors.join('\n'));

  const tempDir = await mkdtemp(join(tmpdir(), 'gpt-dragon-dist-check-'));
  t.after(() => rm(tempDir, { recursive: true, force: true }));
  await cp(ROOT, tempDir, {
    recursive: true,
    filter: (src) => !src.includes(`${join(ROOT, '.git')}`),
  });

  // 1) Missing dist/pet.html
  await unlink(join(tempDir, 'dist/pet.html'));
  const missingCheck = await verifyBuildArtifacts(tempDir);
  assert.equal(missingCheck.ok, false);
  assert.ok(missingCheck.errors.some(e => e.includes('dist/pet.html')));

  // 2) Stale dist/panel.html (modify UI source without rebuilding)
  await cp(join(ROOT, 'dist/pet.html'), join(tempDir, 'dist/pet.html'));
  const appPath = join(tempDir, 'ui/app.js');
  await writeFile(appPath, (await readFile(appPath, 'utf8')) + '\n// stale test\n', 'utf8');
  const staleCheck = await verifyBuildArtifacts(tempDir);
  assert.equal(staleCheck.ok, false);
  assert.ok(staleCheck.errors.some(e => e.includes('陈旧') || e.includes('不一致')));
});

test('packRelease builds clean standalone package and server --ready-file writes and cleans up lifecycle metadata', async (t) => {
  const workDir = await mkdtemp(join(tmpdir(), '龙娘 测试 交付-'));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  const outDir = join(workDir, 'gpt dragon release');
  const packed = await packRelease({ outDir, createZip: false });
  assert.ok(packed.fileCount > 20);

  const checks = await inspectPackage(outDir);
  assert.equal(checks.every(c => c.ok), true, JSON.stringify(checks.filter(c => !c.ok)));

  const readyFile = join(workDir, 'ready state.json');
  const child = spawn(process.execPath, [join(outDir, 'server.mjs'), '--http', '--port', '0', '--demo', '--ready-file', readyFile], {
    cwd: outDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  t.after(() => { if (!child.killed) child.kill(); });

  let ready = null;
  for (let i = 0; i < 60; i++) {
    try {
      ready = JSON.parse(await readFile(readyFile, 'utf8'));
      break;
    } catch {
      await new Promise(r => setTimeout(r, 100));
    }
  }
  assert.ok(ready, 'server must write --ready-file');
  assert.ok(ready.url.startsWith('http://127.0.0.1:'));
  assert.equal(ready.demoOnly, true);
  assert.ok(ready.token && ready.token.length >= 32);

  const petRes = await fetch(ready.petUrl);
  assert.equal(petRes.status, 200);
  const demoRes = await fetch(ready.url + 'api/demo', { headers: { 'X-Dragon-Token': ready.token } });
  assert.equal(demoRes.status, 200);
  const actionRes = await fetch(ready.url + 'api/action', {
    method: 'POST',
    headers: { 'X-Dragon-Token': ready.token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'connect' }),
  });
  assert.equal(actionRes.status, 403);

  child.kill('SIGTERM');
  await once(child, 'exit');
});

if (process.platform === 'win32') {
  test('PowerShell scripts use UTF-8 BOM, parse cleanly in PowerShell 5.1, and avoid -Math.Abs typo', async () => {
    const scripts = ['pet.ps1', 'start.ps1', 'install.ps1', 'uninstall.ps1'];
    for (const name of scripts) {
      const fullPath = join(ROOT, 'scripts', name);
      const rawBytes = await readFile(fullPath);
      assert.equal(rawBytes[0], 0xef, `${name} must have UTF-8 BOM`);
      assert.equal(rawBytes[1], 0xbb);
      assert.equal(rawBytes[2], 0xbf);
      const text = rawBytes.toString('utf8');
      assert.ok(!text.includes('-Math.Abs'), `${name} must not contain -Math.Abs`);

      const check = spawnSync('powershell.exe', [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `$t=$null;$e=$null;$null=[System.Management.Automation.Language.Parser]::ParseFile('${fullPath.replace(/'/g, "''")}',[ref]$t,[ref]$e); if($e.Count -gt 0){$e|ForEach-Object{Write-Error $_.ToString()}; exit 1}`,
      ], { encoding: 'utf8', windowsHide: true });
      assert.equal(check.status, 0, `${name} PowerShell parse failed: ${check.stderr || check.stdout}`);
    }
  });
}
