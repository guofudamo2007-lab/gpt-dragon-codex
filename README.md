# GPT 龙娘 · Codex

带白紫龙娘形象的本地 Codex 插件、浏览器控制台与陪伴小窗。面板可以读取当前账号实际可用的模型与推理档位，把选择用于插件自己创建的 Codex 会话，并让龙娘随着任务状态做出动作反馈；无 Codex 额度时也可以直接打开本地演示与陪伴小窗录制展示视频。

**版本：0.2.0-preview.2。** 本版提供真实 MCP 服务、仅监听本机回环地址与自动端口的浏览器控制台、独立陪伴小窗（Web `/pet`、离线 `dist/pet.html` 以及 Windows 原生透明置顶桌宠 `scripts/pet.ps1`）、形态×状态双维度程序动效、精确校准的 Max／Ultra 双眼发光，以及后台隔离的零额度演示模式。

## 能做什么

- **三形态程序动效**：基于既有白紫龙娘双立绘，通过程序化分层骨架呈现 **呆萌（Sleepy）**、**清醒（Awake）**、**觉醒（Awakened）** 三种形态的呼吸、轻微摆动与悬浮漂浮。
- **五种任务状态动作（随形态区分）**：**待机（idle）**、**工作中（running）**、**等待确认（needs_input）**、**已完成（completed）**、**出错（failed）** 在三种形态下拥有各自可辨认的幅度、节奏与头顶状态气泡，并明确展示服务失联／状态待确认（`?`）。
- **鼠标跟随与摸头反馈**：鼠标经过角色时有阻尼微倾跟随；点击角色头顶或「摸头」触发 Q 弹压缩、双颊红晕、漂浮爱心与分形态互动气泡。
- **校准后的 Max／Ultra 发光眼睛**：基于 `dragon-awake.png` 实测瞳孔坐标与容器等比 `cqw` 单位定位，缩放、改窗、切形态与播动画时持续贴合双眼；**Max** 呈现清晰明亮的白紫双眼发光，**Ultra** 在此基础上增强光核、星芒闪烁、横向激光束与亮度呼吸脉冲，且不糊住嘴部。
- **陪伴小窗（Web + Windows 原生透明桌宠）**：
  - 浏览器小窗 `http://127.0.0.1:端口/pet` 与离线单文件 `dist/pet.html`，支持小／中／大三档尺寸、柔底／透明／绿幕背景（方便 OBS 录屏抠像），并与控制台实时同步演示或真实状态，断线后立即提示「服务失联 · 状态待确认」。
  - Windows 原生透明常驻置顶桌宠 `scripts/pet.ps1`（基于系统内置 .NET WPF，零额外依赖），支持透明边缘、左键拖动、单击头顶摸头、鼠标跟随、右键菜单切换形态／档位／状态／尺寸／透明度／置顶与关闭，并通过服务连接信息与令牌实时双向同步演示与真实任务状态。
- **零额度直接预览与演示**：无需发送「打开龙娘控制台」模型消息，不消耗任何 Codex 推理额度，即可在控制台与陪伴小窗中自由切换三形态、五状态、Max／Ultra 与摸头交互。演示模式隔离后台真实 Codex 操作。
- **真实 Codex 会话控制**：连接本机 Codex 后读取真实模型列表与 `supportedReasoningEfforts`，仅控制**插件自己创建的会话**，支持继续会话、新建会话、停止任务与单次授权审批。

### 网络与控制边界

- **本机回环默认启动**：`npm start`、`npm run dev`、`npm run demo` 及 `scripts/start.ps1` 默认仅监听 `127.0.0.1` 并自动分配空闲端口（`--port 0`）；普通启动禁止监听 `0.0.0.0`。如需容器或代理预览，需显式使用 `npm run preview:container`（`--host 0.0.0.0 --allow-network-preview --demo`，严格禁用真实 Codex 后台）。
- **演示隔离**：`--demo` 启动的演示服务会禁用 `/api/action` 并隔离真实会话状态；连接真实 Codex 请使用不带 `--demo` 的普通启动。
- **构建产物管理**：仓库与交付包同时提交预构建的单文件产物（`dist/panel.html`、`dist/pet.html`）及校验清单 `dist/build-manifest.json`，内含版本号与源码 SHA-256 摘要，安装与启动前自动校验一致性；缺文件或产物陈旧时准确报错，`/pet` 缺失时返回明确修复指引而不静默退回控制台。

## 最快启动（无需 Codex 额度）

### 方式 1：双点击离线单文件（零命令）

构建产物已全部内联图片、样式与脚本，直接用浏览器打开即可演示与录屏：

- 控制台：`dist/panel.html`
- 陪伴小窗：`dist/pet.html`

### 方式 2：启动本地演示控制台 + 陪伴小窗（推荐录屏）

在项目目录执行：

```powershell
npm run demo
# 等价于：node server.mjs --http --demo --port 0
```

终端会直接打印两个本机回环地址：
- 控制台（默认打开演示面板）：`http://127.0.0.1:端口/?demo=1`
- 陪伴小窗（与控制台实时同步）：`http://127.0.0.1:端口/pet?demo=1`

### 方式 3：Windows 一键启动（控制台 + 原生透明置顶桌宠）

```powershell
# 同时启动本机演示控制台 + Windows 原生透明置顶桌宠
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Demo -Pet

# 仅启动 Windows 原生透明置顶桌宠（无需打开浏览器，也无需 Codex 额度）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -PetOnly
```

## 安装为本地 Codex 插件

运行环境为 **Node.js 20 或更新版本**，以及可正常运行、已登录的 Codex CLI。无需安装第三方 npm 依赖。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

安装器会校验包文件、Node 与 Codex，复制插件文件，创建独立本地 marketplace，并调用官方 `codex plugin` 命令完成注册。省略 `-Destination` 时使用 `%LOCALAPPDATA%\GPTDragonCodex`；**不会创建桌面快捷方式**，也不设置开机自启。

详细安装、路径指定、`-DryRun`、原生桌宠使用、卸载与排障说明见 [Windows 安装说明](docs/INSTALL_WINDOWS.md)。

## 连接真实 Codex 的使用顺序

1. 点击「连接」，启动本地 `codex app-server` 并读取真实模型与推理档位（连接成功后自动退出演示覆盖，回到真实状态）。
2. 选择模型与它实际返回的推理档位。
3. 输入已经存在的项目绝对路径（例如 `D:\Projects\my-project`）。
4. 填写任务并点击「开始任务」——只有这一步才会消耗当前 Codex 账号额度。
5. 龙娘与陪伴小窗会自动随任务状态切换为「工作中」「等待确认」「已完成」或「出错」；需要中断时点击「停止」。

## 本地检查与开发

```powershell
npm run build
npm run verify:dist
npm run doctor
npm run lint
npm test
npm run pack:release
```

不需要执行 `npm install`。

主要目录：

| 位置 | 作用 |
| --- | --- |
| `plugin.json` / `mcp.json` | Agent Plugins 1.0 插件清单与本地 MCP 启动配置 |
| `server.mjs` | MCP stdio 与回环 HTTP 入口（`/`、`/pet`、`/api/*`、`/api/demo`） |
| `src/` | 插件会话状态（`service.mjs`）与 Codex App Server 协议连接（`app-server.mjs`） |
| `ui/` | 共享纯状态逻辑（`dragon-state.js`）、控制台（`index.html`/`app.js`）、陪伴小窗（`pet.html`/`pet.js`）、桥接（`bridge.js`）与样式（`style.css`） |
| `assets/` | 白紫龙娘立绘素材（`dragon-awake.png`、`dragon-idle.png`） |
| `dist/` | 单文件内联可交付 `panel.html`、`pet.html` 与一致性清单 `build-manifest.json` |
| `scripts/` | 构建、校验、打包、检查、安装、卸载、启动脚本与 Windows 原生透明桌宠（`pet.ps1`） |
| `tests/` | 协议、服务、传输、交付完整性与视觉状态机自动测试 |

详细架构边界见 [架构说明](docs/ARCHITECTURE.md)，角色素材与缺口记录见 [素材说明](docs/ASSETS.md)，自动化测试、Chromium 视觉验证及待实机验收清单见 [验证记录](docs/VERIFICATION.md)。

## 接口依据

- [OpenAI：插件打包与本地 marketplace](https://developers.openai.com/plugins/build/plugins)
- [OpenAI：本地 MCP 插件与 PLUGIN_ROOT](https://developers.openai.com/plugins/deploy/desktop-only)
- [OpenAI：Codex App Server](https://developers.openai.com/codex/app-server)
- [Agent Plugins 1.0 规范](https://agent-plugins.org/specification)
- [OpenAI：为 MCP 服务添加 UI](https://developers.openai.com/plugins/build/chatgpt-ui)
