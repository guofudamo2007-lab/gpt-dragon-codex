# 架构与实现边界（v0.5.0）

## 组件总览

本插件采用零第三方 npm 依赖架构（仅需 Node.js >= 20 标准库与 Windows 系统内置 .NET WPF），包含四层：多入口界面层（MCP 面板 / 浏览器控制台 / Web 陪伴小窗 / Windows 原生透明桌宠）、共享纯状态机、本地 Node 服务，以及由该服务按需启动的独立 Codex App Server 进程。

| 组件 | 实际职责 |
| --- | --- |
| `plugin.json` / `mcp.json` | Agent Plugins 1.0 插件身份声明与本地 stdio MCP 启动配置 |
| `server.mjs` | 处理 MCP JSON-RPC、提供面板资源，以及本机 HTTP 服务（`/` 控制台、`/pet` 陪伴小窗、`/api/*` 真实接口、`/api/demo` 外观演示同步） |
| `src/service.mjs` | 保存插件独立会话、任务、模型、输出与待处理审批；校验任务输入 |
| `src/app-server.mjs` | 以参数数组启动 `codex app-server --listen stdio://`，处理逐行 JSON-RPC、通知、错误与关闭 |
| `ui/dragon-state.js` | 前后端共享纯逻辑模块：三形态映射、五种状态动作、Max／Ultra 光效层级、鼠标跟随偏移限制、摸头台词与演示态清洗 |
| `ui/bridge.js` | 自动选择 MCP 宿主桥接、HTTP 或纯离线外观预览模式 |
| `ui/app.js` / `ui/index.html` | 控制台 UI、零额度演示台、鼠标跟随、摸头反馈与真实任务操作 |
| `ui/pet.js` / `ui/pet.html` | 独立 Web 陪伴小窗，与控制台及 `/api/status`、`/api/demo` 实时同步，支持柔底／透明／绿幕与三档尺寸 |
| `scripts/pet.ps1` | Windows 原生透明置顶可拖动桌宠（WPF `AllowsTransparency=True`），支持右键菜单、透明度、鼠标跟随与本地服务双向同步 |
| `scripts/build-ui.mjs` | 将脚本、样式、立绘、表情差分与光核内联构建为单文件 `dist/panel.html` 与 `dist/pet.html`，并生成 `dist/build-manifest.json` 校验源码一致性 |
| `scripts/pack-release.mjs` | 在产物一致性校验通过后导出干净交付目录与 `.zip` 安装包 |
| `scripts/install.mjs` / `install.ps1` / `uninstall.ps1` / `doctor.mjs` | 环境校验、独立 marketplace 管理、官方 CLI 注册与安全卸载（不创建桌面快捷方式） |

## 一次真实任务怎样执行

1. 打开控制台或陪伴小窗时，只读取当前状态或进入外观演示，**绝不自动提交模型任务**。
2. 用户点击「连接」，服务启动 `codex app-server`，完成初始化并读取认证状态与真实模型目录。
3. 用户选择模型、该模型返回的推理档位、已存在的项目绝对路径和任务文本。
4. 点击「开始任务」后，服务校验输入，按需调用 `thread/start` 与 `turn/start`（参数通过 JSON-RPC 流发送，不拼 shell 字符串）。
5. 仅接收属于本插件 thread/turn 的事件，实时驱动控制台和陪伴小窗切换「工作中」「等待确认」「已完成」「出错」动作。
6. 点击「停止」时调用 `turn/interrupt`；处理授权请求时按请求 ID 回传用户选择。

## 会话所有权与真实／演示边界

- **会话边界**：服务严格只管理**插件自己创建的会话**。不扫描本机历史记录、不读取原生聊天日志、不接管或修改其他客户端的模型与配置。
- **真实数据优先**：真实模型与 `supportedReasoningEfforts` 严格以 Codex 返回为准；不会为未声明 `max`/`ultra` 的模型伪造任务参数。
- **演示态完全隔离**：
  - 演示配置（形态、档位、五态动作、开关）独立保存在浏览器 `localStorage`（`gpt-dragon-demo-v2`）与内存中的 `/api/demo` 状态中。
  - `/api/demo` 只影响视觉表现，永不调用 `codex app-server`、永不修改真实任务设置。
  - 控制台与陪伴小窗之间通过 `BroadcastChannel('gpt-dragon-sync')`、`storage` 事件和同源 `/api/demo` 保持实时联动；界面清晰标注「外观演示」与真实状态。

## 动画与资源占用策略

- 角色舞台使用多层嵌套变换（`.dragon-motion-layer` → `.dragon-pat-layer` → `.dragon-tilt-layer` → `.dragon-rig`），避免呼吸动画、摸头挤压和鼠标倾斜互相覆盖 `transform`。
- 鼠标跟随使用阻尼 `requestAnimationFrame` 循环，到达目标值后自动停止调度，指针静止后停止跟随循环。
- Windows 原生桌宠 `scripts/pet.ps1` 在高能态或交互时约 31fps、静止待机时约 10fps，按经过时间驱动 WPF 位移和光效。

身体的 13 节点骨架由 `art/build-rig.py` 烘焙。Web 的 `ui/body-rig.js` 与 WPF 的 `scripts/BodySkin.cs` 读取同一组矩阵、纹理坐标与蒙皮权重。Web 通过 WebGL 绘制三角形，在无 WebGL 的宿主中使用 Canvas 2D。WPF 使用正交投影的 MeshGeometry3D。躯干的脚部顶点锁定在根节点；浮空与欢呼的整体位移由外层舞台承担。

## 连播、桌面与恢复

服务接收经原有令牌和同源校验的 `POST /api/demo` 连播命令。七个镜头共享 `SHOW` 与 `showFrame`，每镜 2750ms。服务器计时，发起的网页关闭后其他窗口继续播放。手动调整会取消服务端连播。离线 HTML 使用同一镜头表和本地定时器。

表情差分、双眼光核和立绘共用 1254 单位正方形舞台。WPF 的偏好与托盘交互在 `scripts/pet-desktop.ps1`。原生定位通过 `DesktopWindow.cs` 按显示器工作区的物理像素吸附和纠偏，指针经 WPF 的 PointFromScreen 转回局部坐标。HttpClient 并行读取状态与演示，单次超时 1250ms、每 700ms 发起轮询、每 100ms 检查完成。重启后从本次启动器提供的就绪文件重新取得回环端口与令牌。

## 传输安全模型

- **MCP stdio**：标准输出仅传输逐行 JSON-RPC；`dragon_open` 关联 `ui://gpt-dragon-codex/panel.html`（`text/html;profile=mcp-app`）；UI 内嵌模式下隐藏无效 `/pet` 相对链接并提供本机桌宠启动指引。
- **本机 HTTP 默认模式（`127.0.0.1` / `localhost` / `::1`，默认 `--port 0`）**：仅绑定回环地址，所有 `/api/*`（含 `/api/demo`）均校验进程随机令牌 `X-Dragon-Token`、Host 与同源 Origin，不开放跨站 CORS。
- **演示模式隔离（`--demo`）**：禁用 `/api/action` 并隔离真实会话状态，`/api/demo` 带单调递增 `revision` 供跨窗口／原生桌宠无回环循环广播同步。
- **非回环预览模式（`--host 0.0.0.0 --allow-network-preview --demo`）**：必须显式同时传入 `--allow-network-preview` 与 `--demo` 才会启动，只开放演示界面且严格禁用真实 Codex 后台操作；缺少标志直接拒绝启动。

## 当前明确不覆盖的能力

- 接管或修改原生 Codex 聊天的模型设置与当前回合；
- 展示或编造模型私有思维链；
- 任意历史会话恢复、多设备云同步、后台跨进程任务接管；
- 额度补充、订阅绕过或自动批准危险权限请求。
