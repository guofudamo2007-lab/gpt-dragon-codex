# 架构与实现边界

## 组件

本插件包含三层：宿主中的 MCP 面板或本机浏览器界面、本地 Node 服务，以及由该服务启动的独立 Codex App Server 进程。两种界面入口调用同一套任务服务，不需要额外的云端中转服务器。

| 组件 | 实际职责 |
| --- | --- |
| Agent Plugins 清单 | 标识插件并声明本地 stdio MCP 服务 |
| `server.mjs` | 处理 MCP JSON-RPC、提供面板资源，或运行本机 HTTP 界面 |
| `src/service.mjs` | 保存本插件当前会话、任务、模型、输出及待处理请求；验证任务输入 |
| `src/app-server.mjs` | 以参数数组启动 `codex app-server --listen stdio://`，处理逐行 JSON-RPC、通知、错误和关闭 |
| `ui/bridge.js` | 选择 MCP 宿主桥接、HTTP 或仅外观预览模式 |
| `ui/app.js` | 渲染界面、保存待发送的选择、提交明确操作并刷新真实状态 |
| `scripts/build-ui.mjs` | 将脚本、CSS 和图片内联到 `dist/panel.html` |
| 安装器与 doctor | 校验本机环境，准备本地 marketplace，调用官方 CLI 管理自身注册 |

Node 运行时要求至少为 20。运行时与构建使用 Node 标准库，不依赖外部 npm 包。

## 一次任务怎样执行

1. 打开面板，只读取插件当前状态；尚未产生模型任务。
2. 用户点击「连接」，服务启动 App Server，完成初始化，并读取认证状态和模型目录。
3. 用户选择模型、该模型返回的推理档位、已存在的项目绝对路径和任务文本。
4. 点击「开始任务」后，服务验证输入。首次提交或用户要求新会话时调用 `thread/start`。
5. 服务调用 `turn/start`，明确传入所选模型与推理设置。任务文本通过 JSON-RPC 输入流发送，不插入 shell 命令行。
6. 只接收属于本插件 thread/turn 的事件，更新输出、活动状态和授权请求。
7. 点击「停止」时调用 `turn/interrupt`；回复请求时使用对应请求编号回传用户选择。

如果任务提交超时而结果不确定，不自动重发，以免重复执行用户的操作。

## 会话所有权

服务只持有它自己创建的会话。没有扫描本机完整历史、读取其他客户端的全部日志、任意恢复原生聊天或修改其他客户端模型配置的功能。

一个服务进程同时管理一项活动任务。新的模型或推理选择是待发送配置，只有下一次显式提交才生效。工作目录变更需要新会话。关闭服务后，当前面板状态不会被用来静默接管其他会话。

MCP stdio 入口和独立 HTTP 入口分别启动时，它们属于不同进程、不同插件会话；本版不提供跨进程共享一项任务的后台守护服务。

## 推理与动画

真实模型列表及 `supportedReasoningEfforts` 由 Codex 返回。服务检查模型与档位，界面保留原始枚举值，并对已知值提供中文显示。不能把视觉强度直接解释成新增的模型能力。

外观预览使用独立的视觉档位，不提交 `turn/start`。呼吸、轻微漂浮、眼睛亮度和表情过渡在浏览器内执行。预览不是模型的内部思考过程，也不构成推理进度计量。

## MCP 与浏览器传输

### MCP

标准输入输出采用逐行 JSON-RPC。标准输出只用于协议消息；诊断不混入协议流。`dragon_open` 返回当前数据并关联 `ui://gpt-dragon-codex/panel.html`，HTML 资源使用 `text/html;profile=mcp-app`。

后续工具包括连接、模型读取、状态、开始、停止和回复请求。任务操作面向面板交互，不能因单纯展示角色而自动开始推理。

MCP UI 与扩展入口需要宿主实际支持。本包实现相关接口，但桌面客户端的最终渲染仍需目标机器验收。

### HTTP

`--http` 入口仅监听 `127.0.0.1`。页面与服务同源，调用 API 需要本进程生成的随机令牌。服务同时校验 Host 和 Origin，不开放跨站 CORS。页面内联自身脚本、样式与图片，没有运行时 CDN 依赖。

这个入口服务于本机浏览器，不提供公网部署、局域网访问或远程多用户认证功能。直接从文件系统打开构建好的 HTML 时仅进入外观预览。

## 项目权限和数据

当前任务服务向 Codex 请求工作目录写入范围以及按请求审批；支持的授权由用户逐项处理，不自动批准，也不重写全局权限配置。具体执行仍受到本机 Codex 与组织策略约束。

安装器只复制包内明确列出的目录，不复制用户主目录、Codex 登录文件或完整日志。服务不转发 App Server 的完整 stderr，也不把进程环境写到浏览器。用户主动提交给 Codex 的任务及项目访问遵循 Codex 自身的处理方式。

## 安装布局

安装目标是一个独立目录：根目录保存所有权记录，`.agents/plugins/marketplace.json` 声明独立来源，`plugins/gpt-dragon-codex/` 保存实际插件包。Codex 会按自身规则创建安装缓存。

源码 `mcp.json` 使用标准的 `node` 与 `${PLUGIN_ROOT}`。本机安装器生成一个插件相对启动器，内部使用已检查的 Node 完整路径。这样 `command` 仍符合 Agent Plugins 只允许裸可执行名或 `./` 相对路径的规则。实际 Codex 路径通过 `CODEX_DRAGON_CODEX_BIN` 传入，`PLUGIN_ROOT` 与 `PLUGIN_DATA` 留给宿主管理。

注册和卸载通过 `codex plugin` 官方命令完成。安装器保留自身创建条目的记录，不直接手工重写 TOML。目标目录、marketplace 所有权、真实路径和包文件列表都会检查，以免覆盖其他项目或删掉无关条目。

## 本版没有覆盖的能力

- 系统级透明悬浮窗、托盘、自启动、桌宠走动和 Live2D；
- 直接控制其他原生聊天的模型、当前推理回合或私有思维过程；
- 任意历史任务恢复、跨进程持久后台、多设备同步；
- 额度补充、订阅变更、额外推理服务；
- 全部 App Server 交互类型的通用客户端。

## 官方接口依据

- [Plugin packaging](https://developers.openai.com/plugins/build/plugins)
- [Local MCP / desktop-only plugins](https://developers.openai.com/plugins/deploy/desktop-only)
- [Codex App Server](https://developers.openai.com/codex/app-server)
- [MCP UI](https://developers.openai.com/plugins/build/chatgpt-ui)
- [Agent Plugins 1.0 specification](https://agent-plugins.org/specification)

清单与安装命令按 2026-11-27 读取的官方文档及本环境 `codex-cli 0.172.0-alpha.2` 的只读帮助核对。用户电脑的实际客户端版本可能不同，因此运行前仍需环境检查。
