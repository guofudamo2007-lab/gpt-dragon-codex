#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export async function buildUi() {
  let html = await readFile(path.join(root, 'ui/index.html'), 'utf8');
  const css = await readFile(path.join(root, 'ui/style.css'), 'utf8');
  const bridge = await readFile(path.join(root, 'ui/bridge.js'), 'utf8');
  const app = await readFile(path.join(root, 'ui/app.js'), 'utf8');
  html = html.replace(/<link\b[^>]*href=["']\.\/style\.css["'][^>]*>/i, () => `<style>${css}</style>`);
  // Both sources deliberately share a single module; no network dependency is needed in the host iframe.
  const bridgeLocal = bridge.replace(/^export\s+(?=(?:async\s+)?(?:class|function|const|let|var)\b)/gm, '').replace(/^export\s*\{[^}]*\};?\s*$/gm, '');
  const appLocal = app.replace(/^import\s+[\s\S]*?from\s*["']\.\/bridge\.js["'];?\s*$/gm, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/bridge\.js["'][^>]*><\/script>/gi, '');
  html = html.replace(/<script\b[^>]*src=["']\.\/app\.js["'][^>]*><\/script>/i, () => `<script type="module">\n${bridgeLocal}\n${appLocal}\n</script>`);
  for (const asset of ['dragon-awake.png', 'dragon-idle.png']) {
    const bytes = await readFile(path.join(root, 'assets', asset));
    html = html.replaceAll(`../assets/${asset}`, `data:image/png;base64,${bytes.toString('base64')}`);
  }
  if (/src=["']\.\/app\.js|href=["']\.\/style\.css|\.\.\/assets\/dragon-/.test(html)) throw new Error('面板资源尚未全部内联。');
  if (/<script[^>]*\bsrc=/.test(html) || /from\s*["']\.\/bridge\.js/.test(html)) throw new Error('打包后仍有外部脚本引用。');
  await mkdir(path.join(root, 'dist'), { recursive: true });
  await writeFile(path.join(root, 'dist/panel.html'), html);
  return { file: path.join(root, 'dist/panel.html'), bytes: Buffer.byteLength(html) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) buildUi().then(r => console.log(`Built dist/panel.html (${r.bytes} bytes)`)).catch(e => { console.error(e.message); process.exitCode = 1; });
