# v0.2.0-preview.2 验证与验收记录

记录日期：2026-11-28。验证环境：Windows 10/11 本机、Node.js v24.19.0、Windows PowerShell 5.1（.NET WPF）、Google Chrome（Headless Playwright）、Codex CLI `codex-cli 0.149.0`。

---

## 一、构建与交付完整性验证

| 检查命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm run build`（`node scripts/build-ui.mjs`） | **通过** | 生成内联单文件 `dist/panel.html` 与 `dist/pet.html`，写入版本号 meta、源码摘要 meta 与 `dist/build-manifest.json` |
| `npm run verify:dist`（`node scripts/build-ui.mjs --check`） | **通过** | 校验 6 处版本号一致、源码 SHA-256 摘要与 `dist/build-manifest.json` / `dist/*.html` 匹配 |
| `npm run lint` | **通过** | 使用 `node --check` 校验服务端、构建/打包/安装脚本、状态机与全部前端 JS 模块，0 语法错误 |
| `npm run doctor` | **17 / 17 通过** | Node.js v24.19.0、清单、核心文件、`dist/panel.html`、`dist/pet.html`、`dist/build-manifest.json`、构建产物一致性、`Codex CLI`（`0.149.0`）、`app-server --help`、`plugin add --help` 全部通过（未登录发起推理） |
| `npm run pack:release` | **通过** | 校验通过后导出干净交付目录 `E:\GPTDragonCodex-release\gpt-dragon-codex-v0.2.0-preview.2` 与 `.zip` 安装包 |

---

## 二、自动化单元测试与仿真边界验证（51 / 51）

运行命令：`npm test`（`node --test tests/dragon-state.test.mjs tests/app-server.test.mjs tests/service.test.mjs tests/transports.test.mjs tests/delivery.test.mjs`）。

结果：**51 项通过、0 项失败、0 项跳过**。核心覆盖：
- **网络访问与后台隔离（`tests/transports.test.mjs`）**：普通启动默认绑定回环地址与 `--port 0`；直接传 `--host 0.0.0.0` 拒绝启动；`0.0.0.0` 仅在显式同时传入 `--allow-network-preview --demo` 时允许，且 `--demo` 模式禁用 `/api/action`（返回 `403`）并隔离 `/api/status`；缺失 `dist/pet.html` 时 `/pet` 返回 `503` 修复指引，不再静默回退 `panel.html`；`/api/demo` 返回单调递增 `revision`。
- **交付与 Windows 兼容性（`tests/delivery.test.mjs`）**：校验 `package.json` 的 `start`/`dev`/`demo` 不含 `0.0.0.0` 且使用 `--port 0`；验证 `verifyBuildArtifacts` 能准确捕获缺失 `dist/pet.html` 或陈旧源码；验证 `packRelease` 输出到含中文与空格的临时目录后可通过 `inspectPackage` 并正常启动 `--ready-file`；验证 4 个 `.ps1` 脚本均带 UTF-8 BOM、在 Windows PowerShell 5.1 AST 解析 0 错误且不含 `-Math.Abs`。
- **状态机与协议（`tests/dragon-state.test.mjs`、`app-server.test.mjs`、`service.test.mjs`）**：验证三形态、五种动作在不同形态下的 `motionProfile` 差异、Max／Ultra 光效层级、鼠标偏移限幅，以及独立仿真进程（`tests/fixtures/fake-app-server.mjs`）上的会话所有权、流式文本与单次审批边界。

> 说明：涉及 Codex App Server 的测试均使用本地仿真子进程 `tests/fixtures/fake-app-server.mjs`，不代表已消耗真实 Codex 额度完成任务。

---

## 三、真实 Chromium 浏览器视觉、跨窗口同步与断线验收

从全新打包目录 `gpt-dragon-codex-v0.2.0-preview.2` 复制到临时路径启动 `server.mjs --http --port 0 --demo`，使用 Chrome Headless Playwright 完成验证（0 控制台错误）：

- **控制台与演示隔离（`console-max.png`、`console-ultra.png`、`dragon-demo.webm`）**：
  - 演示模式下真实「连接」「开始任务」处于禁用隔离态；滑块切换 Max／Ultra、三形态、五动作与摸头交互正常。
  - 实机截屏核验：Max 双眼已明显发亮且无激光束，Ultra 光核更强且带横向光束与星芒，两档一眼区分，双眼定位准确且不遮挡嘴部。
- **跨独立上下文实时同步与断线处理（`pet-ultra-drawer.png`、`pet-disconnect-stale.png`）**：
  - 两个完全隔离的 Playwright `BrowserContext`（不共享 `BroadcastChannel` 与 `localStorage`）通过 `/api/demo` 实时同步，`/pet` 同步切换到 `演示 · Ultra · 完成` 与摸头气泡。
  - 停止服务后，`/pet` 不再保留旧状态，立即切换为 `演示 · 服务已失联` / `服务失联 · 状态待确认` 并显示最后同步时间与 `?` 提示。
- **仿真真实会话联动与断线（`pet-live-sim-completed.png`、`pet-live-disconnect.png`）**：
  - 使用 `fake-app-server.mjs`（`DRAGON_TEST_SCENARIO=events-before-response`）启动普通回环服务，控制台连接并提交仿真任务后，`/pet` 自动跟随进入 `真实 · 已完成` + `觉醒态` + `Max`；关闭服务后 `/pet` 立即转为 `服务失联 · 状态待确认`。
- **MCP 内嵌面板指引与离线单文件（`console-mcp-guide.png`）**：
  - 模拟 MCP iframe 宿主加载未注入 HTTP 令牌的 `dist/panel.html`，顶部入口自动切换为「桌宠指引」，点击展开本机 Windows 桌宠启动命令，不再错误跳转宿主 `/pet`。
  - 直接通过 `file://` 打开打包后的 `dist/panel.html` 与 `dist/pet.html` 均可离线完整演示。

---

## 四、Windows PowerShell 5.1 实机与原生 WPF 透明桌宠验收

在含中文与空格的全新解压目录（`%TEMP%\龙娘 测试 验收-...\含空格 目录\gpt-dragon-codex`）实机运行：

- **`scripts\start.ps1 -PetOnly`**：成功弹出原生透明置顶 WPF 窗口（`龙龙 · 陪伴小窗`），无异常并可正常关闭。
- **`scripts\start.ps1 -Demo -Pet`**：自动校验构建产物、监听回环空闲端口并写入 `--ready-file`，将真实地址与令牌安全传入 `pet.ps1`，启动成功。
- **双向同步、Max/Ultra 与等待确认动作（`native-pet-max.png`、`native-pet-ultra.png`）**：
  - 经 `POST /api/demo` 推送 `Max + running` 与 `Ultra + needs_input + patCount=1`，`pet.ps1` 无报错（已修复 `-[Math]::Abs` 语法及 StrictMode 变量作用域问题）。
  - WPF `RenderTargetBitmap` 实测截图确认：透明背景无白边/黑底；Max 为清晰白紫眼核 + `✦` 徽标（`演示同步 · 觉醒 · 工作中 · Max`）；Ultra 明显增强并叠加横向光束 + `!` 待确认徽标 + 摸头气泡（`演示同步 · 觉醒 · 等确认 · Ultra`）。
- **服务断线检测（`native-pet-disconnect.png`）**：
  - 真实模式连接后停止 `server.mjs`，`pet.ps1` 在 2 次轮询失败后立即转为 `服务已失联 · 状态待确认 · HH:mm:ss` 并亮起 `?` 警示徽标，不再继续显示旧的运行状态。
- **安装准备与无桌面快捷方式（`scripts\install.ps1 -PrepareOnly`）**：
  - 在含中文与空格的目标安装目录完成预安装检查与文件复制，确认包含 `dist/panel.html`、`dist/pet.html`、`dist/build-manifest.json`，且桌面文件列表前后完全一致（未创建任何桌面快捷方式）。

---

## 五、当前仍需用户本机最终确认的事项（明确标为待验收，不以仿真替代）

| 待验收项 | 现状说明 | 建议本机验收方式 |
| --- | --- | --- |
| 真实 Codex 账号带额度执行任务 | 本轮已用 `fake-app-server.mjs` 验证完整连接、模型/档位读取与状态同步链路，但未消耗你的真实 Codex 账号额度运行线上任务 | 执行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Pet`，在控制台点击「连接」并提交一次简单任务，确认模型/档位列表与桌宠动作联动 |
| 目标 Codex 桌面端内嵌 MCP UI 面板渲染 | 本机验证了 MCP stdio 协议与 Chromium 模拟 MCP iframe 宿主下的表现，但未在正式桌面端新会话中实际宿主渲染 | 运行 `.\scripts\install.ps1` 安装到独立目录，重启 Codex 桌面端并在新会话触发 `dragon_open`，确认内嵌面板渲染与「桌宠指引」可用 |
| 右键菜单与鼠标拖动/摸头手工交互体验 | 已验证 WPF 窗口启动、透明、关闭、动画与状态联动；菜单点击与人工鼠标拖动手感建议手工点按复核 | 运行 `.\scripts\start.ps1 -PetOnly`，实际左键拖动、单击头顶摸头、右键测试各形态/档位/透明度/尺寸/置顶/关闭 |
