import { copyFile, lstat, mkdir, mkdtemp, rm, readFile, readdir, realpath, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { inspectPackage, requireSupportedNode, resolveCodex, runCodex } from './doctor.mjs';

const SOURCE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OWNER = 'gpt-dragon-codex';
const MARKETPLACE = 'gpt-dragon-local';
const PLUGIN_ID = `${OWNER}@${MARKETPLACE}`;
const MARKER = '.gpt-dragon-install.json';
const CONTENT = ['plugin.json', 'mcp.json', 'package.json', 'server.mjs', 'README.md', '.gitignore', 'src', 'ui', 'dist', 'assets', 'scripts', 'docs', 'tests'];

const normalize = value => process.platform === 'win32' ? resolve(value).toLowerCase() : resolve(value);
const samePath = (a, b) => normalize(a) === normalize(b);
const inside = (parent, child) => {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path));
};

async function exists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}

async function writeJson(path, value) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, path);
}

async function destinationPath(value, { allowInstalledSource = false } = {}) {
  const requested = resolve(value);
  let existing = requested;
  const parts = [];
  while (!await exists(existing)) {
    parts.unshift(parse(existing).base);
    const parent = dirname(existing);
    if (parent === existing) throw new Error('无法解析安装路径。');
    existing = parent;
  }
  const resolved = join(await realpath(existing), ...parts);
  const runningOwnedUninstaller = allowInstalledSource
    && samePath(SOURCE_ROOT, join(resolved, 'plugins', OWNER));
  if (samePath(resolved, parse(resolved).root) || samePath(resolved, homedir())
      || (!runningOwnedUninstaller && (inside(resolved, SOURCE_ROOT) || inside(SOURCE_ROOT, resolved)))) {
    throw new Error('安装位置必须是独立目录，不能是磁盘根目录、用户主目录、源码目录或源码的父/子目录。');
  }
  if (await exists(requested) && (await lstat(requested)).isSymbolicLink()) {
    throw new Error('安装目标不能是符号链接或目录联接。请选择实际目录。');
  }
  return resolved;
}

async function safeChild(root, child, { allowMissing = false } = {}) {
  const path = resolve(root, child);
  if (!inside(root, path) || samePath(root, path)) throw new Error(`不安全的安装文件路径：${child}`);
  let current = path;
  while (!await exists(current)) {
    if (!allowMissing) throw new Error(`安装文件不存在：${child}`);
    current = dirname(current);
    if (!inside(root, current)) throw new Error(`文件路径离开安装目录：${child}`);
  }
  const actual = await realpath(current);
  if (!inside(root, actual)) throw new Error(`安装文件通过链接指向其他目录：${child}`);
  return path;
}

async function safeChildOrNew(destination, file) {
  return await exists(destination) ? safeChild(destination, file, { allowMissing: true }) : join(destination, file);
}

async function getState(destination) {
  const file = join(destination, MARKER);
  if (!await exists(file)) {
    if (await exists(destination) && (await readdir(destination)).length) {
      throw new Error('目标目录已有文件，但没有本插件的安装记录。为避免覆盖其他项目，安装已停止。');
    }
    return null;
  }
  await safeChild(destination, MARKER);
  const state = await readJson(file);
  if (state.owner !== OWNER || state.format !== 1 || !samePath(state.destination, destination)
      || state.marketplaceName !== MARKETPLACE || state.pluginId !== PLUGIN_ID
      || !Array.isArray(state.managedFiles)) {
    throw new Error('安装记录与本插件或目录不匹配；不会覆盖或删除这些文件。');
  }
  for (const path of state.managedFiles) {
    if (typeof path !== 'string' || !inside(destination, resolve(destination, path)) || isAbsolute(path)) {
      throw new Error('安装记录包含无效文件路径；请保留文件并人工检查。');
    }
  }
  return state;
}

async function sourceFiles() {
  const files = [];
  const walk = async path => {
    const absolute = join(SOURCE_ROOT, path);
    if (!await exists(absolute)) return;
    const stat = await lstat(absolute);
    if (stat.isSymbolicLink()) throw new Error(`安装包不能包含符号链接：${path}`);
    if (stat.isDirectory()) {
      for (const item of await readdir(absolute)) {
        if (item.startsWith('.') || /^(node_modules|auth\.json|credentials\.json)$/i.test(item)
            || /\.(log|tmp)$/i.test(item)) continue;
        await walk(join(path, item));
      }
    } else if (stat.isFile()) files.push(path);
  };
  for (const path of CONTENT) await walk(path);
  return files;
}

function marketplaceCatalog() {
  return {
    name: MARKETPLACE,
    interface: { displayName: 'GPT 龙娘本地插件' },
    plugins: [{
      name: OWNER,
      source: { source: 'local', path: `./plugins/${OWNER}` },
      policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
      category: 'Productivity',
    }],
  };
}

function listMarketplaces(cli) {
  const response = runCodex(cli, ['plugin', 'marketplace', 'list', '--json'], { json: true });
  if (!Array.isArray(response.marketplaces)) throw new Error('无法识别当前 Codex 的 marketplace list 输出。');
  return response.marketplaces;
}

function checkMarketplace(list, destination, state) {
  const found = list.find(item => item.name === MARKETPLACE);
  if (found && (!state || typeof found.root !== 'string'
      || !samePath(found.root, state.marketplaceRoot || destination))) {
    throw new Error(`已存在同名 marketplace「${MARKETPLACE}」，且不属于本安装目录。不会替换。`);
  }
  return found;
}

function listInstalled(cli) {
  const response = runCodex(cli, ['plugin', 'list', '--marketplace', MARKETPLACE, '--json'], { json: true });
  if (!Array.isArray(response.installed)) throw new Error('无法识别当前 Codex 的 plugin list 输出。');
  return response.installed.some(item => item.pluginId === PLUGIN_ID
    || (item.name === OWNER && item.marketplaceName === MARKETPLACE));
}

function launcherText() {
  if (process.platform === 'win32') {
    // Percent signs are doubled in a .cmd literal; delayed expansion is off.
    const node = process.execPath.replaceAll('%', '%%');
    if (/[\r\n"]/.test(node)) throw new Error('Node.js 路径不能包含引号或换行。');
    return `@echo off\r\nsetlocal DisableDelayedExpansion\r\n"${node}" "%~dp0..\\server.mjs" %*\r\nexit /b %errorlevel%\r\n`;
  }
  const quote = value => `'${value.replaceAll("'", "'\"'\"'")}'`;
  return `#!/bin/sh\nscript_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd) || exit 1\nexec ${quote(process.execPath)} "$script_dir/../server.mjs" "$@"\n`;
}

async function install(options) {
  const destination = await destinationPath(options.destination);
  const state = await getState(destination);
  const checks = await inspectPackage();
  const failed = checks.filter(check => !check.ok);
  if (failed.length) {
    const details = failed.map(check => `${check.name}（${check.detail}）`).join('；');
    throw new Error(`安装包不完整或构建产物已陈旧：${details}。请先运行 node scripts/build-ui.mjs。`);
  }
  const cli = await resolveCodex(options.binary || state?.codexPath);
  const version = runCodex(cli, ['--version']);
  runCodex(cli, ['app-server', '--help']);
  runCodex(cli, ['plugin', 'add', '--help']);
  const marketplace = checkMarketplace(listMarketplaces(cli), destination, state);
  const wasInstalled = listInstalled(cli);
  if (wasInstalled && !state) throw new Error('存在不属于本安装器的同名插件，安装已停止。');
  const catalogPath = join(destination, '.agents', 'plugins', 'marketplace.json');
  if (await exists(catalogPath)) {
    await safeChild(destination, '.agents/plugins/marketplace.json');
    const existing = await readJson(catalogPath);
    if (JSON.stringify(existing) !== JSON.stringify(marketplaceCatalog())) {
      throw new Error('本安装目录中的 marketplace 内容已改变；不会覆盖额外插件或配置。');
    }
  }
  const newVersion = (await readJson(join(SOURCE_ROOT, 'package.json'))).version;
  const files = await sourceFiles();
  const managed = new Set((state?.managedFiles || []).map(file => normalize(join(destination, file))));
  for (const file of files) {
    const target = await safeChildOrNew(destination, join('plugins', OWNER, file));
    if (await exists(target) && !managed.has(normalize(target))) {
      throw new Error("升级目标含有未登记的同名文件，已保留：" + file);
    }
  }
  console.log(state ? `升级：${state.version} → ${newVersion}` : `安装：${newVersion}`);
  console.log(`Node.js：${process.execPath}\nCodex：${cli.binary}\nCLI 版本：${version}\n安装目录：${destination}`);
  if (options.dryRun) {
    console.log(`\n检查通过。计划：复制插件 → 写入本机启动路径${options.prepareOnly ? ' → 完成准备（不注册）' : ` → codex plugin marketplace add <安装目录> → codex plugin add ${PLUGIN_ID}`}。\n这是 dry-run，没有写入文件或更改 Codex 配置。`);
    return;
  }

  const pluginDir = join(destination, 'plugins', OWNER);
  const wrapper = process.platform === 'win32' ? 'scripts/launch.cmd' : 'scripts/launch.sh';
  const managedFiles = [...new Set([
    ...(state?.managedFiles || []),
    ...files.map(path => join('plugins', OWNER, path)),
    join('plugins', OWNER, wrapper),
    '.agents/plugins/marketplace.json',
  ])];
  const record = {
    ...state,
    format: 1, owner: OWNER, destination, pluginId: PLUGIN_ID,
    marketplaceName: MARKETPLACE,
    marketplaceRoot: state?.marketplaceRoot || destination,
    createdAt: state?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: (await readJson(join(SOURCE_ROOT, 'plugin.json'))).version,
    nodePath: process.execPath, codexPath: cli.binary,
    ownsMarketplace: state?.ownsMarketplace || false,
    ownsPlugin: state?.ownsPlugin || false,
    managedFiles,
  };
  await mkdir(destination, { recursive: true });
  const stage = await mkdtemp(join(destination, '.gpt-dragon-stage-'));
  const stagedPlugin = join(stage, 'plugins', OWNER);
  const replaced = [];
  let preserveBackups = false;
  try {
    for (const file of files) {
      const target = join(stagedPlugin, file);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(SOURCE_ROOT, file), target);
    }
    await writeFile(join(stagedPlugin, wrapper), launcherText(), { mode: 0o700 });
    const mcp = await readJson(join(stagedPlugin, 'mcp.json'));
    mcp.mcpServers['gpt-dragon'] = {
      type: 'stdio', command: './' + wrapper.replaceAll('\\', '/'),
      args: ['--stdio'], cwd: '${PLUGIN_ROOT}', env: { CODEX_DRAGON_CODEX_BIN: cli.binary }
    };
    await writeJson(join(stagedPlugin, 'mcp.json'), mcp);
    const checked = await inspectPackage(stagedPlugin);
    if (checked.some(item => !item.ok)) throw new Error('安装副本校验失败：' + checked.filter(x => !x.ok).map(x => x.name).join('、'));
    const catalog = '.agents/plugins/marketplace.json';
    await mkdir(dirname(join(stage, catalog)), { recursive: true });
    await writeJson(join(stage, catalog), marketplaceCatalog());
    await writeJson(join(stage, MARKER), record);
    // Commit ready files on the same volume, with the ownership marker last.
    for (const rel of [...files.map(f => join('plugins', OWNER, f)), join('plugins', OWNER, wrapper), catalog, MARKER]) {
      const target = await safeChild(destination, rel, { allowMissing:true });
      await mkdir(dirname(target), { recursive:true });
      const present = await exists(target);
      if (present && !managed.has(normalize(target)) && !(rel === MARKER && state)) throw new Error('保留未登记文件：' + rel);
      const backup = join(stage, 'previous', rel);
      if (present) {
        if (!(await lstat(target)).isFile()) throw new Error('原安装文件类型已改变：' + rel);
        await mkdir(dirname(backup), { recursive:true });
        await copyFile(target, backup);
      }
      await rename(join(stage, rel), target);
      replaced.push({ target, backup:present ? backup : null });
    }
  } catch (error) {
    preserveBackups = true;
    for (const { target, backup } of replaced.reverse()) {
      if (backup) await rename(backup, target); else await unlink(target);
    }
    preserveBackups = false;
    throw error;
  } finally {
    if (!preserveBackups) await rm(stage, { recursive:true, force:true });
  }
  if (options.prepareOnly) {
    console.log('\n插件文件和 marketplace 已准备；没有注册到 Codex。再次运行安装器即可完成注册。');
    return;
  }
  try {
    const added = runCodex(cli, ['plugin', 'marketplace', 'add', destination, '--json'], { json: true, timeout: 30000 });
    if (added.marketplaceName !== MARKETPLACE) throw new Error('Codex 返回了不同的 marketplace 名称，停止后续步骤。');
    record.marketplaceRoot = added.installedRoot || destination;
    record.ownsMarketplace = record.ownsMarketplace || !marketplace;
    await writeJson(join(destination, MARKER), record);
    const installed = runCodex(cli, ['plugin', 'add', PLUGIN_ID, '--json'], { json: true, timeout: 30000 });
    if (installed.pluginId !== PLUGIN_ID) throw new Error('Codex 返回了不同的插件 ID，停止后续步骤。');
    record.ownsPlugin = record.ownsPlugin || !wasInstalled;
    record.installedPath = installed.installedPath;
    await writeJson(join(destination, MARKER), record);
  } catch (error) {
    throw new Error(`${error.message}\n文件已保留，安装记录已保存。未完成的注册可重试；卸载器只处理本安装器已登记的条目。`);
  }
  console.log(`\n已由 Codex CLI 注册 ${PLUGIN_ID}。请重启桌面应用并在新会话启用插件。\n独立浏览器入口：在 ${pluginDir} 运行 node server.mjs --http --port 0。\n未启动模型推理，也未创建桌面快捷方式。`);
}

async function uninstall(options) {
  const destination = await destinationPath(options.destination, { allowInstalledSource: true });
  const state = await getState(destination);
  if (!state) throw new Error('没有找到本插件的安装记录；未更改任何文件或配置。');
  const cli = await resolveCodex(options.binary || state.codexPath);
  const marketplace = checkMarketplace(listMarketplaces(cli), destination, state);
  const installed = listInstalled(cli);
  if ((marketplace && !state.ownsMarketplace) || (installed && !state.ownsPlugin)) {
    throw new Error('发现由其他方式注册的本目录 marketplace 或插件。卸载器不会移除不属于自己的条目；请先通过 Codex 官方命令移除这些手动注册项，再运行卸载。');
  }
  for (const path of state.managedFiles) {
    await safeChild(destination, path, { allowMissing: true });
  }
  if (options.dryRun) {
    console.log(`将移除本安装器登记的 ${PLUGIN_ID}、其独立 marketplace 与 ${state.managedFiles.length} 个包文件。\n不会删除其他插件、登录信息、Codex 会话或用户额外放入目录的文件。\n这是 dry-run，没有更改配置或文件。`);
    return;
  }
  if (state.ownsPlugin && installed) {
    runCodex(cli, ['plugin', 'remove', PLUGIN_ID, '--json'], { json: true, timeout: 30000 });
    state.ownsPlugin = false;
    await writeJson(join(destination, MARKER), state);
  }
  if (state.ownsMarketplace && marketplace) {
    runCodex(cli, ['plugin', 'marketplace', 'remove', MARKETPLACE, '--json'], { json: true, timeout: 30000 });
    state.ownsMarketplace = false;
    await writeJson(join(destination, MARKER), state);
  }
  const directories = new Set();
  for (const relativePath of state.managedFiles) {
    const path = await safeChild(destination, relativePath, { allowMissing: true });
    if (await exists(path)) {
      if ((await lstat(path)).isDirectory()) throw new Error(`原本的文件变成目录，已保留：${relativePath}`);
      await unlink(path);
    }
    let parent = dirname(path);
    while (inside(destination, parent) && !samePath(parent, destination)) {
      directories.add(parent); parent = dirname(parent);
    }
  }
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const profiles = join(process.env.LOCALAPPDATA, 'GPTDragonCompanion');
    for (const root of [join(destination, 'plugins', OWNER), state.installedPath].filter(Boolean)) {
      const key = createHash('sha256').update(normalize(root)).digest('hex').slice(0, 24);
      const file = join(profiles, 'pet-' + key + '.json');
      if (await exists(file) && !(await lstat(profiles)).isSymbolicLink()) await unlink(file);
    }
    try { await rmdir(profiles); } catch (error) { if (!['ENOTEMPTY','ENOENT','EEXIST'].includes(error.code)) throw error; }
  }
  await unlink(join(destination, MARKER));
  for (const path of [...directories].sort((a, b) => b.length - a.length)) {
    try { await rmdir(path); } catch (error) { if (!['ENOTEMPTY', 'ENOENT', 'EEXIST'].includes(error.code)) throw error; }
  }
  try { await rmdir(destination); } catch (error) { if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error; }
  console.log('已卸载本安装器登记的插件与包文件。其他插件、登录信息和会话未更改；额外文件所在目录会保留。');
}

async function defaultDestination() {
  const ancestor = resolve(SOURCE_ROOT, '..', '..');
  if (await exists(join(ancestor, MARKER))) return ancestor;
  if (process.platform === 'win32') return join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'GPTDragonCodex');
  return join(homedir(), '.local', 'share', 'gpt-dragon-codex');
}

async function main() {
  requireSupportedNode();
  const args = process.argv.slice(2);
  const options = { destination: await defaultDestination() };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dest' && args[i + 1]) options.destination = args[++i];
    else if (args[i] === '--codex' && args[i + 1]) options.binary = args[++i];
    else if (args[i] === '--dry-run') options.dryRun = true;
    else if (args[i] === '--prepare-only') options.prepareOnly = true;
    else if (args[i] === '--uninstall') options.uninstall = true;
    else if (args[i] === '--help') {
      console.log('node scripts/install.mjs [--dest ABSOLUTE_DIRECTORY] [--codex ABSOLUTE_PATH] [--dry-run] [--prepare-only]\nnode scripts/install.mjs --uninstall [--dest ABSOLUTE_DIRECTORY] [--dry-run]\n使用官方 Codex plugin CLI 管理独立 marketplace，不直接编辑 config.toml。');
      return;
    } else throw new Error(`不支持的参数：${args[i]}`);
  }
  if (!args.includes('--dest') && !await exists(join(options.destination, MARKER))) {
    const cli = await resolveCodex(options.binary);
    const prior = listMarketplaces(cli).find(item => item.name === MARKETPLACE);
    if (prior?.root && await exists(join(prior.root, MARKER))) {
      const owned = await getState(prior.root);
      if (owned?.ownsMarketplace) options.destination = prior.root;
    }
  }
  if (options.uninstall && options.prepareOnly) throw new Error('--uninstall 不能与 --prepare-only 合用。');
  if (options.uninstall) await uninstall(options); else await install(options);
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
