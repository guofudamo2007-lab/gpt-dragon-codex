import { access, lstat, readFile, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, delimiter, isAbsolute, join, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { verifyBuildArtifacts } from './build-ui.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function requireSupportedNode() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 20) throw new Error(`需要 Node.js 20 或更新版本，当前为 ${process.version}。`);
}

async function regularFile(path) {
  try { return (await lstat(path)).isFile() || (await lstat(path)).isSymbolicLink(); }
  catch { return false; }
}

// A Windows npm shim is resolved to its JavaScript entry point. No shell is
// used to combine command paths, user text, or configuration arguments.
export async function resolveCodex(binary = process.env.CODEX_DRAGON_CODEX_BIN) {
  const requested = binary || 'codex';
  const candidates = [];
  if (isAbsolute(requested) || /[\\/]/.test(requested)) {
    candidates.push(resolve(requested));
  } else {
    // npm also installs an extensionless POSIX shell shim. Prefer the native
    // Windows executable or npm .cmd before that file.
    const suffixes = process.platform === 'win32' && !extname(requested)
      ? ['.exe', '.cmd', '.ps1', ''] : [''];
    for (const folder of (process.env.PATH || '').split(delimiter).filter(Boolean)) {
      for (const suffix of suffixes) candidates.push(join(folder, requested + suffix));
    }
  }
  for (const candidate of candidates) {
    if (!await regularFile(candidate)) continue;
    const full = await realpath(candidate);
    if (process.platform === 'win32' && /\.(cmd|bat|ps1)$/i.test(candidate)) {
      const entry = join(dirname(candidate), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (!await regularFile(entry)) continue;
      const script = await realpath(entry);
      return { command: process.execPath, argsPrefix: [script], binary: script };
    }
    if (['.js', '.mjs', '.cjs'].includes(extname(full).toLowerCase())) {
      return { command: process.execPath, argsPrefix: [full], binary: full };
    }
    if (process.platform !== 'win32') {
      try { await access(full, constants.X_OK); } catch { continue; }
    }
    return { command: full, argsPrefix: [], binary: full };
  }
  throw new Error('找不到可直接运行的 Codex CLI。请用 --codex 指定 codex.exe，或标准 npm 安装的 codex.cmd / bin/codex.js。');
}

export function runCodex(cli, args, { timeout = 15000, json = false } = {}) {
  const result = spawnSync(cli.command, [...cli.argsPrefix, ...args], {
    encoding: 'utf8', shell: false, windowsHide: true, timeout,
    maxBuffer: 4 * 1024 * 1024,
    env: process.env,
  });
  if (result.error) throw new Error(`Codex 命令无法运行：${result.error.message}`);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().slice(0, 1800);
    throw new Error(`Codex ${args.slice(0, 3).join(' ')} 失败（${result.status}）${detail ? `：${detail}` : ''}`);
  }
  const output = result.stdout.trim();
  if (!json) return output;
  try { return JSON.parse(output); }
  catch { throw new Error('Codex 返回的结果不是预期的 JSON；请先升级 CLI，再重试。'); }
}

export async function inspectPackage(root = packageRoot) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok, detail });
  add('Node.js', Number(process.versions.node.split('.')[0]) >= 20, process.version);
  let manifest;
  let mcp;
  try {
    manifest = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
    const allowed = new Set(['$schema', 'name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'extensions']);
    const ok = manifest.$schema === 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json'
      && manifest.name === 'gpt-dragon-codex'
      && Object.keys(manifest).every(key => allowed.has(key));
    add('插件清单', ok, `${manifest.name || '缺少 name'} ${manifest.version || ''}`.trim());
  } catch (error) { add('插件清单', false, error.message); }
  try {
    mcp = JSON.parse(await readFile(join(root, 'mcp.json'), 'utf8'));
    const server = mcp.mcpServers?.['gpt-dragon'];
    const allowed = new Set(['type', 'command', 'args', 'env', 'cwd']);
    const ok = mcp.$schema === 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json'
      && Object.keys(mcp).every(key => ['$schema', 'mcpServers'].includes(key))
      && server?.type === 'stdio'
      && typeof server.command === 'string'
      && (server.command.startsWith('./') || !/[\\/]/.test(server.command))
      && Object.keys(server).every(key => allowed.has(key))
      && !(server.env && ('PLUGIN_ROOT' in server.env || 'PLUGIN_DATA' in server.env))
      && Array.isArray(server.args) && server.args.every(value => typeof value === 'string')
      && server.cwd === '${PLUGIN_ROOT}';
    add('MCP 清单', ok, server ? `${server.type}: ${server.command}` : '缺少 gpt-dragon server');
    if (server?.command?.startsWith('./')) {
      add('本机启动器', await regularFile(join(root, server.command)), server.command);
    }
  } catch (error) { add('MCP 清单', false, error.message); }
  for (const path of ['server.mjs', 'src/app-server.mjs', 'src/service.mjs', 'ui/dragon-state.js', 'dist/panel.html', 'dist/pet.html', 'dist/build-manifest.json', 'scripts/build-ui.mjs', 'scripts/install.mjs', 'scripts/pet.ps1', 'scripts/pet-desktop.ps1', 'scripts/DesktopWindow.cs', 'assets/tray.ico']) {
    add(path, await regularFile(join(root, path)), '应随安装包提供');
  }
  const buildCheck = await verifyBuildArtifacts(root);
  add('构建产物一致性', buildCheck.ok, buildCheck.ok ? `v${buildCheck.version} (${buildCheck.sourceHash.slice(0, 12)})` : buildCheck.errors.join('；'));
  return checks;
}

export async function doctor({ root = packageRoot, binary } = {}) {
  const checks = await inspectPackage(root);
  let cli;
  try {
    cli = await resolveCodex(binary);
    checks.push({ name: 'Codex CLI', ok: true, detail: runCodex(cli, ['--version']) });
    const serverHelp = runCodex(cli, ['app-server', '--help']);
    checks.push({ name: 'Codex App Server', ok: /app-server/.test(serverHelp), detail: '仅检查 help，不启动任务' });
    const pluginHelp = runCodex(cli, ['plugin', 'add', '--help']);
    checks.push({ name: '插件安装命令', ok: /marketplace/i.test(pluginHelp), detail: '支持 codex plugin add' });
  } catch (error) {
    checks.push({ name: 'Codex CLI', ok: false, detail: error.message });
  }
  return { ok: checks.every(check => check.ok), platform: process.platform, checks };
}

async function main() {
  const argv = process.argv.slice(2);
  const options = {};
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--codex' && argv[i + 1]) options.binary = argv[++i];
    else if (argv[i] === '--root' && argv[i + 1]) options.root = resolve(argv[++i]);
    else if (argv[i] === '--json') json = true;
    else if (argv[i] === '--help') {
      console.log('node scripts/doctor.mjs [--codex ABSOLUTE_PATH] [--root PACKAGE_PATH] [--json]\n只检查文件和 CLI 能力；不登录、不运行推理、不更改 Codex 配置。');
      return;
    } else throw new Error(`不支持的参数：${argv[i]}`);
  }
  const result = await doctor(options);
  if (json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const check of result.checks) console.log(`${check.ok ? '通过' : '待处理'}  ${check.name}：${check.detail}`);
    console.log('\n发行版的桌面 MCP、Windows 实机与真实任务验收结果见 docs/VERIFICATION.md。');
  }
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
