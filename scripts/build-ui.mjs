#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function stripModuleBoilerplate(source) {
  return source
    .replace(/^export\s+(?=(?:async\s+)?(?:class|function|const|let|var)\b)/gm, '')
    .replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
}

async function bundleHtml({ templateFile, entryScript, outputFile, css, dragonState, bridge, assets }) {
  let html = await readFile(path.join(root, templateFile), 'utf8');
  const entry = await readFile(path.join(root, entryScript), 'utf8');
  html = html.replace(/<link\b[^>]*href=["']\.\/style\.css["'][^>]*>/i, () => `<style>${css}</style>`);
  const stateLocal = stripModuleBoilerplate(dragonState);
  const bridgeLocal = stripModuleBoilerplate(bridge);
  const entryLocal = entry.replace(/^import\s+[\s\S]*?from\s*["']\.\/(?:bridge|dragon-state)\.js["'];?\s*$/gm, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/dragon-state\.js["'][^>]*><\/script>/gi, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/bridge\.js["'][^>]*><\/script>/gi, '');
  const entryRegex = new RegExp(`<script\\b[^>]*src=["']\\./${path.basename(entryScript).replace('.', '\\.')}["'][^>]*><\\/script>`, 'i');
  html = html.replace(entryRegex, () => `<script type="module">\n${stateLocal}\n${bridgeLocal}\n${entryLocal}\n</script>`);
  for (const [assetName, dataUri] of assets) {
    html = html.replaceAll(`../assets/${assetName}`, dataUri);
  }
  if (/href=["']\.\/style\.css|\.\.\/assets\/dragon-/.test(html)) throw new Error(`${outputFile} 资源尚未全部内联。`);
  if (/<script[^>]*\bsrc=/.test(html) || /from\s*["']\.\/(?:bridge|dragon-state)\.js/.test(html)) throw new Error(`${outputFile} 打包后仍有外部脚本引用。`);
  const fullOutput = path.join(root, outputFile);
  await writeFile(fullOutput, html);
  return { file: fullOutput, bytes: Buffer.byteLength(html) };
}

export async function buildUi() {
  const css = await readFile(path.join(root, 'ui/style.css'), 'utf8');
  const dragonState = await readFile(path.join(root, 'ui/dragon-state.js'), 'utf8');
  const bridge = await readFile(path.join(root, 'ui/bridge.js'), 'utf8');
  const assets = [];
  for (const asset of ['dragon-awake.png', 'dragon-idle.png']) {
    const bytes = await readFile(path.join(root, 'assets', asset));
    assets.push([asset, `data:image/png;base64,${bytes.toString('base64')}`]);
  }
  await mkdir(path.join(root, 'dist'), { recursive: true });
  const panel = await bundleHtml({
    templateFile: 'ui/index.html',
    entryScript: 'ui/app.js',
    outputFile: 'dist/panel.html',
    css, dragonState, bridge, assets,
  });
  const pet = await bundleHtml({
    templateFile: 'ui/pet.html',
    entryScript: 'ui/pet.js',
    outputFile: 'dist/pet.html',
    css, dragonState, bridge, assets,
  });
  return { file: panel.file, bytes: panel.bytes, petFile: pet.file, petBytes: pet.bytes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  buildUi()
    .then(r => console.log(`Built dist/panel.html (${r.bytes} bytes) and dist/pet.html (${r.petBytes} bytes)`))
    .catch(e => { console.error(e.message); process.exitCode = 1; });
}
