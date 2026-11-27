# GPT 龙娘 · Codex

带白紫龙娘形象的本地 Codex 插件、浏览器控制台与陪伴小窗。面板可以读取当前账号实际可用的模型与推理档位，把选择用于插件自己创建的 Codex 会话，并让龙娘随着任务状态做出动作反馈；无 Codex 额度时也可以直接打开本地演示与陪伴小窗录制展示视频。

**版本：0.2.0-preview.1。** 本版提供真实 MCP 服务、浏览器控制台、独立陪伴小窗（Web `/pet`、离线 `dist/pet.html` 以及 Windows 原生透明置顶桌宠 `scripts/pet.ps1`）、三形态与五态程序动效、精确校准的 Max／Ultra 双眼发光，以及零额度演示模式。Windows 实机安装／卸载、原生 WPF 桌宠实机体验、桌面客户端 MCP 内嵌面板与带额度真实任务仍需在用户 Windows 电脑完成最终验收（当前开发与浏览器自动化验证环境为 Linux）。

## 能做什么

- **三形态程序动效**：基于既有白紫龙娘双立绘，通过程序化分层骨架呈现 **呆萌（Sleepy）**、**清醒（Awake）**、**觉醒（Awakened）** 三种形态的呼吸、轻微摆动与漂浮。
- **五种任务状态动作**：**待机（idle）**、**工作中（running）**、**等待确认（needs_input）**、**已完成（completed）**、**出错（failed）** 均有可辨认的动作循环与头顶状态特效。
- **鼠标跟随与摸头反馈**：鼠标经过角色时有阻尼微倾跟随（空闲自动休眠、不空转 CPU）；点击角色头顶或「摸头」触发 Q 弹压缩、双颊红晕、漂浮爱心与互动气泡。
- **校准后的 Max／Ultra 发光眼睛**：基于 `dragon-awake.png` 实测瞳孔坐标与容器等比 `cqw` 单位定位，缩放、改窗、切形态与播动画时持续贴合双眼；**Max** 呈现清晰明亮的白紫双眼发光，**Ultra** 在此基础上增强光核、星芒闪烁、横向激光束与亮度呼吸脉冲，且不糊住嘴部。
- **陪伴小窗（Web + Windows 原生透明桌宠）**：
  - 浏览器小窗 `http://127.0.0.1:端口/pet` 与离线单文件 `dist/pet.html`，支持小／中／大三档尺寸、柔底／透明／绿幕背景（方便 OBS 录屏抠像），并与控制台实时同步演示或真实状态。
  - Windows 原生透明常驻置顶桌宠 `scripts/pet.ps1`（基于系统内置 .NET WPF，零额外依赖），支持透明边缘、左键拖动、单击头顶摸头、右键菜单切换形态／档位／状态／尺寸／置顶／透明度与关闭，也可跟随本地服务真实任务状态。
- **零额度直接预览与演示**：无需发送「打开龙娘控制台」模型消息，不消耗任何 Codex 推理额度，即可在控制台与陪伴小窗中自由切换三形态、五状态、Max／Ultra 与摸头交互。
- **真实 Codex 会话控制**：连接本机 Codex 后读取真实模型列表与 `supportedReasoningEfforts`，仅控制**插件自己创建的会话**，支持继续会话、新建会话、停止任务与单次授权审批。

### 控制范围与边界

- 控制对象始终是**本插件创建的独立会话**。面板中的模型与推理档位在下一次点击「开始任务」时提交；正在运行的一轮保持原设置。原生 Codex 聊天、其他插件会话与全局配置不在面板控制范围内。
- 真实模型与推理档位严格以 Codex 返回的数据为准；外观演示状态独立保存在本地，不会改动真实任务配置，也不会向 Codex 发送任何请求。界面顶部徽标明确区分「外观演示」与真实连接状态。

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
npm run doctor
npm run build
npm run lint
npm test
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
| `dist/panel.html` / `dist/pet.html` | 单文件内联可交付控制台与陪伴小窗 |
| `scripts/` | 构建、检查、安装、卸载、启动脚本与 Windows 原生透明桌宠（`pet.ps1`） |
| `tests/` | 协议、服务、传输与龙娘视觉状态机的 44 项自动测试 |

详细架构边界见 [架构说明](docs/ARCHITECTURE.md)，角色素材与缺口记录见 [素材说明](docs/ASSETS.md)，自动化测试、Chromium 视觉验证及待实机验收清单见 [验证记录](docs/VERIFICATION.md)。

## 接口依据

- [OpenAI：插件打包与本地 marketplace](https://developers.openai.com/plugins/build/plugins)
- [OpenAI：本地 MCP 插件与 PLUGIN_ROOT](https://developers.openai.com/plugins/deploy/desktop-only)
- [OpenAI：Codex App Server](https://developers.openai.com/codex/app-server)
- [Agent Plugins 1.0 规范](https://agent-plugins.org/specification)
- [OpenAI：为 MCP 服务添加 UI](https://developers.openai.com/plugins/build/chatgpt-ui)
