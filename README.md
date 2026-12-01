# GPT 龙娘 · Codex

带白紫龙娘形象的本地 Codex 插件、浏览器控制台与陪伴小窗。面板可以读取当前账号实际可用的模型与推理档位，把选择用于插件自己创建的 Codex 会话，并让龙娘随着任务状态做出动作反馈；无 Codex 额度时也可以直接打开本地演示与陪伴小窗录制展示视频。

**版本 0.6.3。** 解压后双击 `dist/panel.html` 就能看角色演示。日常陪伴与三端联动可直接运行下面的命令，然后打开终端打印的控制台地址。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Demo -Pet
```

点击「自动演示连播」后，服务按七个镜头驱动控制台、Web 小窗和原生桌宠。顺序为呆萌待机、清醒待机、Max 工作、Ultra 待确认、Ultra 摸头、完成、出错。录屏可打开 `/pet?capture=1&size=lg`。

## 跟随当前 Codex 聊天（Windows）

在当前 Codex 聊天里启动 `scripts/start.ps1 -Pet` 会使用该聊天的 `CODEX_THREAD_ID`，直接打开原生桌宠。也可以显式运行 `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -FollowThreadId <聊天 UUID>`。鼠标移上角色即可看到当前档位与状态。这只桌宠固定跟随启动时指定的聊天，切换到其他聊天不会串台。

推理档位控制眼睛与形态，当前工作控制手上的动作。读文件或查看题图时龙娘捧卷翻页，编辑文件时落笔。连续读多页会保留同一段动作，换道具时先收手。完成后欢呼五秒，带聊天名的便签留到点开或开始下一轮。点击便签会通过 Codex 的聊天链接回到绑定的聊天，取消会显示已停止。

本机跟随器从指定聊天读取工作事件。插件还随包提供 Codex 生命周期钩子；在客户端的 Hooks 页面审阅并信任本插件的三个钩子后，新会话或刷新后的会话可在工具执行前显示动作，并在真实权限请求时显示便签。确认始终由原聊天处理。钩子仅为正在跟随的聊天写入动作类别与请求标记，不保存命令、参数正文或工具结果。桌宠未运行时无须启动服务。普通跟随与完成提醒不依赖钩子。独立控制台模式使用 `scripts/start.ps1 -Pet -Port 0`，隔离演示使用 `-Pet -Demo`。

## 能做什么

- 13 个二维骨骼节点带动脊柱、颈部、双臂、双翼与尾巴。完成时两只手从肩头依次抬起，摸头时收拢袖口，尾尖跟在尾根后面摆动。三种形态各有五套状态动作。六张与母版配准的局部表情让龙娘眨眼、思考、探看、欢呼、委屈和开心眯眼。Max 与 Ultra 使用同一套双眼光核素材，Ultra 加十字星芒、横向光束和动态粒子。
- WPF 透明桌宠默认在系统托盘常驻。按住龙娘拖动，她会收手、展翅，尾巴随拖动方向慢半拍摆动。连续快速来回摇动会让她短暂眼冒金星，停下约两秒半就会缓过来。停住仍可拎着她，松手后回弹，靠边会吸附。滚轮或上下拖动状态条的 ↕ 调整大小，轻点头部摸头。右键可以调整尺寸、透明度、置顶、跟随、鼠标穿透、纯净模式与提示音，重新启动时恢复偏好。
- Web 小窗支持柔底、透明与绿幕。演示服务与真实后台隔离，连播无需模型额度。真实任务的审批、完成或错误会触发原生桌宠提醒。
- 控制台通过本机 Codex 获取真实模型与推理档位，只操作插件创建的会话。选择模型与项目、提交任务、停止或处理单次审批都由用户操作。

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
