#!/usr/bin/env node
import { copyFile, lstat, mkdir, readFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyBuildArtifacts } from './build-ui.mjs';
import { inspectPackage } from './doctor.mjs';

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DELIVERABLES = [
  'plugin.json',
  'mcp.json',
  'package.json',
  'server.mjs',
  'README.md',
  '.env.example',
  '.gitignore',
  'src',
  'ui',
  'dist',
  'assets',
  'scripts',
  'docs',
  'tests',
];

async function collectFiles(rootDir) {
  const files = [];
  const walk = async (rel) => {
    const abs = join(rootDir, rel);
    let stat;
    try {
      stat = await lstat(abs);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
    if (stat.isSymbolicLink()) throw new Error(`交付包不允许包含符号链接：${rel}`);
    if (stat.isDirectory()) {
      for (const entry of await readdir(abs)) {
        if (entry === '.git' || entry === 'node_modules' || entry === 'coverage' || entry === 'test-results') continue;
        if (/^(auth\.json|credentials\.json|launch\.cmd|launch\.sh)$/i.test(entry)) continue;
        if (/\.(log|tmp)$/i.test(entry) || entry.startsWith('.gpt-dragon-')) continue;
        await walk(join(rel, entry));
      }
    } else if (stat.isFile()) {
      files.push(rel);
    }
  };
  for (const item of DELIVERABLES) await walk(item);
  return files;
}

export async function packRelease({ outDir, createZip = true } = {}) {
  const buildCheck = await verifyBuildArtifacts(SOURCE_ROOT);
  if (!buildCheck.ok) {
    throw new Error(`构建产物未通过一致性检查，无法打包：\n- ${buildCheck.errors.join('\n- ')}`);
  }
  const pkg = JSON.parse(await readFile(join(SOURCE_ROOT, 'package.json'), 'utf8'));
  const defaultBase = process.platform === 'win32' ? 'E:\\GPTDragonCodex-release' : join(dirname(SOURCE_ROOT), 'release');
  const targetDir = resolve(outDir || join(defaultBase, `gpt-dragon-codex-v${pkg.version}`));
  if (targetDir === SOURCE_ROOT || targetDir.startsWith(SOURCE_ROOT + pathSep()) || SOURCE_ROOT.startsWith(targetDir + pathSep())) {
    throw new Error('交付目录必须独立于源码树。');
  }
  await mkdir(dirname(targetDir), { recursive: true });
  await mkdir(targetDir);

  const files = await collectFiles(SOURCE_ROOT);
  for (const rel of files) {
    const dest = join(targetDir, rel);
    await mkdir(dirname(dest), { recursive: true });
    await copyFile(join(SOURCE_ROOT, rel), dest);
  }

  const pkgChecks = await inspectPackage(targetDir);
  const failed = pkgChecks.filter(item => !item.ok);
  if (failed.length) {
    throw new Error(`导出目录校验失败：${failed.map(item => `${item.name}: ${item.detail}`).join('；')}`);
  }
  const distCheck = await verifyBuildArtifacts(targetDir);
  if (!distCheck.ok) {
    throw new Error(`导出目录构建产物校验失败：${distCheck.errors.join('；')}`);
  }

  let zipPath = '';
  if (createZip && process.platform === 'win32') {
    zipPath = `${targetDir}.zip`;
    if (await lstat(zipPath).catch(error => { if (error.code !== 'ENOENT') throw error; })) throw new Error('ZIP 已存在，请选择新的导出目录。');
    const ps = spawnSync('powershell.exe', [
      '-NoProfile',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `Compress-Archive -LiteralPath '${targetDir.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
    ], { encoding: 'utf8', windowsHide: true });
    if (ps.status !== 0) {
      throw new Error(`生成 ZIP 压缩包失败：${(ps.stderr || ps.stdout || '').trim()}`);
    }
  }

  return {
    version: pkg.version,
    outDir: targetDir,
    zipPath,
    fileCount: files.length,
    sourceHash: buildCheck.sourceHash,
  };
}

function pathSep() {
  return process.platform === 'win32' ? '\\' : '/';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let outDir = '';
  let createZip = true;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i];
    else if (args[i] === '--no-zip') createZip = false;
    else if (args[i] === '--help') {
      console.log('node scripts/pack-release.mjs [--out DIRECTORY] [--no-zip]');
      process.exit(0);
    } else {
      console.error(`未知参数：${args[i]}`);
      process.exit(1);
    }
  }
  packRelease({ outDir, createZip })
    .then(res => {
      console.log(`Packed v${res.version} (${res.fileCount} files, hash ${res.sourceHash.slice(0, 12)}) -> ${res.outDir}`);
      if (res.zipPath) console.log(`ZIP archive -> ${res.zipPath}`);
    })
    .catch(err => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
