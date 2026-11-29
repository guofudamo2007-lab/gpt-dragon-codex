#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const TEXT_INPUTS = [
  'package.json',
  'plugin.json',
  'ui/index.html',
  'ui/pet.html',
  'ui/app.js',
  'ui/pet.js',
  'ui/bridge.js',
  'ui/dragon-state.js',
  'ui/body-rig.js',
  'assets/body-rig.json',
  'ui/style.css',
];

const BINARY_INPUTS = [
  'assets/dragon-awake.png',
  'assets/body-atlas.png',
  'assets/dragon-idle.png',
  'assets/face-blink.png',
  'assets/face-pat.png',
  'assets/iris-max.png',
  'assets/iris-ultra.png',
  'assets/face-running.png',
  'assets/face-completed.png',
  'assets/face-failed.png',
  'assets/face-needs_input.png',
];

function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function normalizeText(text) {
  return String(text).replace(/\r\n/g, '\n');
}

function stripModuleBoilerplate(source) {
  return source
    .replace(/^export\s+(?=(?:async\s+)?(?:class|function|const|let|var)\b)/gm, '')
    .replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
}

async function computeSourceFingerprint(targetRoot) {
  const inputs = {};
  const hasher = createHash('sha256');
  for (const rel of TEXT_INPUTS) {
    const raw = await readFile(path.join(targetRoot, rel), 'utf8');
    const norm = Buffer.from(normalizeText(raw), 'utf8');
    const digest = sha256Buffer(norm);
    inputs[rel] = digest;
    hasher.update(`${rel}:${digest}\n`);
  }
  for (const rel of BINARY_INPUTS) {
    const raw = await readFile(path.join(targetRoot, rel));
    const digest = sha256Buffer(raw);
    inputs[rel] = digest;
    hasher.update(`${rel}:${digest}\n`);
  }
  return { sourceHash: hasher.digest('hex'), inputs };
}

async function readVersions(targetRoot) {
  const pkg = JSON.parse(await readFile(path.join(targetRoot, 'package.json'), 'utf8'));
  const plugin = JSON.parse(await readFile(path.join(targetRoot, 'plugin.json'), 'utf8'));
  const serverJs = await readFile(path.join(targetRoot, 'server.mjs'), 'utf8');
  const appServerJs = await readFile(path.join(targetRoot, 'src/app-server.mjs'), 'utf8');
  const bridgeJs = await readFile(path.join(targetRoot, 'ui/bridge.js'), 'utf8');
  const indexHtml = await readFile(path.join(targetRoot, 'ui/index.html'), 'utf8');

  const serverMatch = serverJs.match(/export const VERSION = ['"]([^'"]+)['"]/);
  const appServerMatch = appServerJs.match(/clientInfo:\s*\{[^}]*version:\s*['"]([^'"]+)['"]/);
  const bridgeMatch = bridgeJs.match(/appInfo:\s*\{[^}]*version:\s*['"]([^'"]+)['"]/);
  const footerMatch = indexHtml.match(/GPT 龙娘 · 独立创作 · v([^<]+)<\/span>/);

  return {
    'package.json': pkg.version || '',
    'plugin.json': plugin.version || '',
    'server.mjs': serverMatch?.[1] || '',
    'src/app-server.mjs': appServerMatch?.[1] || '',
    'ui/bridge.js': bridgeMatch?.[1] || '',
    'ui/index.html': footerMatch?.[1] || '',
  };
}

function injectBuildMeta(html, version, sourceHash) {
  const cleaned = html
    .replace(/\s*<meta\s+name=["']dragon-build-version["'][^>]*>\s*/gi, '\n')
    .replace(/\s*<meta\s+name=["']dragon-source-hash["'][^>]*>\s*/gi, '\n');
  const metaBlock = `  <meta name="dragon-build-version" content="${version}">\n  <meta name="dragon-source-hash" content="${sourceHash}">\n`;
  if (!/<\/head>/i.test(cleaned)) throw new Error('HTML 模板缺少 </head> 标签。');
  return cleaned.replace(/<\/head>/i, `${metaBlock}</head>`);
}

function extractMeta(html, name) {
  const regex = new RegExp(`<meta\\s+name=["']${name}["']\\s+content=["']([^"']+)["']`, 'i');
  return html.match(regex)?.[1] || '';
}

async function bundleHtml({ templateFile, entryScript, outputFile, css, dragonState, bridge, assets, version, sourceHash, targetRoot }) {
  let html = await readFile(path.join(targetRoot, templateFile), 'utf8');
  const entry = await readFile(path.join(targetRoot, entryScript), 'utf8');
  html = html.replace(/<link\b[^>]*href=["']\.\/style\.css["'][^>]*>/i, () => `<style>${css}</style>`);
  const rigData = await readFile(path.join(targetRoot, 'assets/body-rig.json'), 'utf8');
  html = html.replace('id="body-rig-data"></script>', () => 'id="body-rig-data">' + rigData.trim() + '</script>');
  const skin = await readFile(path.join(targetRoot, 'ui/body-rig.js'), 'utf8');
  const stateLocal = stripModuleBoilerplate(skin) + '\n' + stripModuleBoilerplate(dragonState.replace("import { mountBodyRig } from './body-rig.js';", ''));
  const bridgeLocal = stripModuleBoilerplate(bridge);
  const entryLocal = entry.replace(/^import\s+[\s\S]*?from\s*["']\.\/(?:bridge|dragon-state)\.js["'];?\s*$/gm, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/dragon-state\.js["'][^>]*><\/script>/gi, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/bridge\.js["'][^>]*><\/script>/gi, '');
  const entryRegex = new RegExp(`<script\\b[^>]*src=["']\\./${path.basename(entryScript).replace('.', '\\.')}["'][^>]*><\\/script>`, 'i');
  html = html.replace(entryRegex, () => `<script type="module">\n${stateLocal}\n${bridgeLocal}\n${entryLocal}\n</script>`);
  for (const [assetName, dataUri] of assets) {
    html = html.replaceAll(`../assets/${assetName}`, dataUri);
  }
  html = injectBuildMeta(html, version, sourceHash);
  if (/href=["']\.\/style\.css|\.\.\/assets\/dragon-/.test(html)) throw new Error(`${outputFile} 资源尚未全部内联。`);
  if (/<script[^>]*\bsrc=/.test(html) || /from\s*["']\.\/(?:bridge|dragon-state)\.js/.test(html)) throw new Error(`${outputFile} 打包后仍有外部脚本引用。`);
  const fullOutput = path.join(targetRoot, outputFile);
  const buffer = Buffer.from(normalizeText(html), 'utf8');
  await writeFile(fullOutput, buffer);
  return { file: fullOutput, bytes: buffer.length, sha256: sha256Buffer(buffer) };
}

export async function buildUi(targetRoot = root) {
  const pkg = JSON.parse(await readFile(path.join(targetRoot, 'package.json'), 'utf8'));
  const version = pkg.version;
  const { sourceHash, inputs } = await computeSourceFingerprint(targetRoot);
  const css = await readFile(path.join(targetRoot, 'ui/style.css'), 'utf8');
  const dragonState = await readFile(path.join(targetRoot, 'ui/dragon-state.js'), 'utf8');
  const bridge = await readFile(path.join(targetRoot, 'ui/bridge.js'), 'utf8');
  const assets = [];
  for (const asset of BINARY_INPUTS.map(file => path.basename(file))) {
    const bytes = await readFile(path.join(targetRoot, 'assets', asset));
    assets.push([asset, `data:image/png;base64,${bytes.toString('base64')}`]);
  }
  await mkdir(path.join(targetRoot, 'dist'), { recursive: true });
  const panel = await bundleHtml({
    templateFile: 'ui/index.html',
    entryScript: 'ui/app.js',
    outputFile: 'dist/panel.html',
    css, dragonState, bridge, assets, version, sourceHash, targetRoot,
  });
  const pet = await bundleHtml({
    templateFile: 'ui/pet.html',
    entryScript: 'ui/pet.js',
    outputFile: 'dist/pet.html',
    css, dragonState, bridge, assets, version, sourceHash, targetRoot,
  });
  const manifest = {
    format: 1,
    version,
    sourceHash,
    files: {
      'dist/panel.html': { sha256: panel.sha256, bytes: panel.bytes },
      'dist/pet.html': { sha256: pet.sha256, bytes: pet.bytes },
    },
    inputs,
  };
  const manifestPath = path.join(targetRoot, 'dist', 'build-manifest.json');
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return { file: panel.file, bytes: panel.bytes, petFile: pet.file, petBytes: pet.bytes, manifestFile: manifestPath, version, sourceHash };
}

export async function verifyBuildArtifacts(targetRoot = root) {
  const errors = [];
  const warnings = [];
  let version = '';
  let versions = {};
  try {
    versions = await readVersions(targetRoot);
    version = versions['package.json'];
    for (const [file, found] of Object.entries(versions)) {
      if (!found || found !== version) {
        errors.push(`版本号不一致：${file} 为 "${found || '缺失'}"，package.json 为 "${version || '缺失'}"。`);
      }
    }
  } catch (error) {
    errors.push(`无法校验版本号：${error.message}`);
  }

  let computed;
  try {
    computed = await computeSourceFingerprint(targetRoot);
  } catch (error) {
    errors.push(`无法读取源码与资源输入：${error.message}`);
  }

  let manifest = null;
  try {
    manifest = JSON.parse(await readFile(path.join(targetRoot, 'dist/build-manifest.json'), 'utf8'));
  } catch (error) {
    errors.push(`缺少或损坏的构建清单 dist/build-manifest.json（${error.code === 'ENOENT' ? '文件不存在' : error.message}）。请运行 node scripts/build-ui.mjs。`);
  }

  if (manifest && computed) {
    if (manifest.version !== version) {
      errors.push(`dist/build-manifest.json 版本（${manifest.version}）与源码版本（${version}）不一致，构建产物已陈旧。请运行 node scripts/build-ui.mjs。`);
    }
    if (manifest.sourceHash !== computed.sourceHash) {
      errors.push('dist/build-manifest.json 的源码摘要与当前 ui/ 或 assets/ 不一致，构建产物已陈旧。请运行 node scripts/build-ui.mjs。');
    }
  }

  for (const rel of ['dist/panel.html', 'dist/pet.html']) {
    let rawBuf;
    try {
      rawBuf = await readFile(path.join(targetRoot, rel));
    } catch (error) {
      errors.push(`缺少构建产物 ${rel}（${error.code === 'ENOENT' ? '文件不存在' : error.message}）。请运行 node scripts/build-ui.mjs。`);
      continue;
    }
    const text = rawBuf.toString('utf8');
    const builtVersion = extractMeta(text, 'dragon-build-version');
    const builtHash = extractMeta(text, 'dragon-source-hash');
    if (!builtVersion || builtVersion !== version) {
      errors.push(`${rel} 构建版本（${builtVersion || '缺失'}）与源码版本（${version}）不一致，请重新运行 node scripts/build-ui.mjs。`);
    }
    if (computed && (!builtHash || builtHash !== computed.sourceHash)) {
      errors.push(`${rel} 源码摘要与当前源码不一致（构建产物已陈旧），请重新运行 node scripts/build-ui.mjs。`);
    }
    if (manifest?.files?.[rel]?.sha256) {
      const actualSha = sha256Buffer(Buffer.from(normalizeText(text), 'utf8'));
      if (actualSha !== manifest.files[rel].sha256) {
        errors.push(`${rel} 内容校验和与 dist/build-manifest.json 不符（可能被手动篡改或陈旧），请重新运行 node scripts/build-ui.mjs。`);
      }
    }
  }

  return { ok: errors.length === 0, version, versions, sourceHash: computed?.sourceHash || '', errors, warnings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const rootIndex = args.indexOf('--root');
  const targetRoot = rootIndex >= 0 && args[rootIndex + 1] ? path.resolve(args[rootIndex + 1]) : root;
  if (args.includes('--check')) {
    verifyBuildArtifacts(targetRoot)
      .then(result => {
        if (result.ok) {
          console.log(`Build artifacts verified: v${result.version} (${result.sourceHash.slice(0, 12)})`);
        } else {
          for (const err of result.errors) console.error(err);
          process.exitCode = 1;
        }
      })
      .catch(e => { console.error(e.message); process.exitCode = 1; });
  } else {
    buildUi(targetRoot)
      .then(r => console.log(`Built v${r.version}: dist/panel.html (${r.bytes} bytes), dist/pet.html (${r.petBytes} bytes), dist/build-manifest.json`))
      .catch(e => { console.error(e.message); process.exitCode = 1; });
  }
}
