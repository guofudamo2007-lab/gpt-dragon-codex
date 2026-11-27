# GPT 龙娘 · Codex

带白紫龙娘形象的本地 Codex 插件。面板可以读取当前账号实际可用的模型与推理档位，把选择用于插件自己创建的 Codex 会话，并显示任务输出、运行状态和待处理请求。

**版本：0.1.0-preview.1。** 本版提供真实的 MCP 服务、面板、Codex App Server 连接和安装脚本。Windows 安装、目标桌面客户端的 MCP 面板渲染与带额度的真实任务，需要在用户本机完成最后验收；本项目的开发环境是 Linux。

## 能做什么

- 在面板中拖动离散档位滑块，龙娘表情和眼睛亮度随选择改变。
- 连接本机 Codex 后，读取模型列表与每个模型实际支持的推理档位。
- 选择项目目录、输入任务，通过「开始任务」提交到插件会话。
- 在同一插件进程中继续该会话，或勾选「新建会话」开始另一项工作。
- 查看回复和任务状态，停止正在运行的任务，处理支持的单次授权请求。
- 使用 MCP 内嵌面板，或在本机浏览器打开同一套控制界面。
- 单独预览龙娘外观。打开页面、预览动画和拖动外观滑块不会提交模型任务。

外观预览的 **Max** 档已经是明显的双眼白紫发光；**Ultra** 再加强光核、扩大紫色光晕，并加入横向光芒与缓慢的亮度起伏。真实模型返回 `max` / `ultra` 时分别使用对应效果；模型没有返回的推理档位不会被新增到任务设置中。

### 控制范围

控制对象是**本插件创建的会话**。面板中的模型和推理设置在下一次点击「开始任务」时提交；正在运行的一轮保持原设置。原生 Codex 聊天、其他插件会话与全局配置不在面板的控制范围内。

真实推理档位来自 Codex 返回的数据。界面的「呆萌／清醒／专注」是视觉表现，不是 IQ 数值，也不承诺某个模型具有未返回的 `Ultra`、`max` 等枚举。预览档位与真实模型设置分别保存。

## 最快看见效果

解压后，在项目目录中运行：

```powershell
node server.mjs --http --port 0
```

打开终端打印的 `http://127.0.0.1:端口/`。端口 `0` 表示让系统选择空闲端口。保持终端打开，使用完毕按 `Ctrl+C` 结束。

页面不会自动连接或提交任务。可以先点「试试外观」查看效果；需要运行任务时再连接本机 Codex。HTTP 服务仅绑定 `127.0.0.1`。

也可以直接打开 `dist/panel.html` 查看离线外观预览。这个文件在 `file:` 下不会连接 Codex，任务发送不可用。

## 安装为本地 Codex 插件

运行环境为 **Node.js 20 或更新版本**，以及可正常运行、已登录的 Codex CLI。无需安装本项目的第三方依赖。

在解压后的项目目录中，用 PowerShell 执行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

安装器会检查 Node 与 Codex，复制插件文件，创建独立本地 marketplace，再调用官方 `codex plugin` 命令完成注册。省略 `-Destination` 时使用 `%LOCALAPPDATA%\GPTDragonCodex`；不会创建桌面快捷方式。

安装后重启桌面应用，在插件目录中检查「GPT 龙娘 · Codex」，并在本地新会话中打开它。可以说：

> 打开 GPT 龙娘控制台。

宿主应调用 `dragon_open` 展示面板。各版本桌面客户端对自定义 MCP 面板和入口的支持可能不同，**这里的内嵌呈现仍待目标客户端验证**。若工具已加载而面板未显示，可以使用本机浏览器入口。

详细的安装、路径指定、只检查不安装、卸载和排障说明见 [Windows 安装说明](docs/INSTALL_WINDOWS.md)。

## 使用顺序

1. 点击「连接」，让插件启动本地 `codex app-server` 并读取模型列表。
2. 选择模型和它实际提供的推理档位。
3. 输入已经存在的项目绝对路径，例如 `D:\Projects\my-project`。
4. 填写任务，点击「开始任务」。这一步才提交模型任务，并使用当前 Codex 登录方式和可用额度。
5. 查看输出；若出现待确认请求，查看具体内容后处理。需要中断时点击「停止」。

更换项目目录时需要新建会话。正在执行任务时可以准备下一条文本或下一轮档位，但不会因此修改当前回合。服务重启后需要重新连接，本版不提供任意历史会话的恢复或接管。

## 本地检查与开发

```powershell
node scripts/doctor.mjs
node scripts/build-ui.mjs
node --test tests/app-server.test.mjs tests/service.test.mjs tests/transports.test.mjs
```

也可以使用 `npm run doctor`、`npm run build`、`npm test`。不需要执行 `npm install`。

`doctor` 检查文件、Node 版本和 Codex 命令能力。它只执行帮助或版本查询，不登录、不提交推理、不修改 Codex 配置，不能代替桌面客户端和 Windows 的实际验收。

主要目录：

| 位置 | 作用 |
| --- | --- |
| `plugin.json` / `mcp.json` | Agent Plugins 1.0 插件身份与本地 MCP 启动配置 |
| `server.mjs` | MCP stdio 与回环地址 HTTP 入口 |
| `src/` | 插件会话状态与 Codex App Server 协议连接 |
| `ui/` | 面板 HTML、样式、交互和宿主桥接源码 |
| `assets/` | 龙娘图片 |
| `dist/panel.html` | 内联脚本、样式与图片的可交付面板 |
| `scripts/` | 构建、检查、安装、卸载与启动入口 |
| `tests/` | 协议和状态行为的自动测试 |

实现范围、传输方式和会话边界见 [架构说明](docs/ARCHITECTURE.md)。角色素材与生成提示词见 [素材说明](docs/ASSETS.md)；已通过的 36 项自动检查及尚未完成的本机验收见 [验证记录](docs/VERIFICATION.md)。

## 当前边界

- 本版是本地插件与浏览器控制面板，尚未制作系统桌面的透明常驻窗口。
- MCP 面板需要宿主支持相应 UI 协议；CLI 终端自身不会渲染 HTML 角色界面。
- 插件不提供额度、不绕过订阅限制；Codex 无额度时仍能预览外观，但真实任务受 Codex 账号限制。
- 面板显示真实返回的回复与状态，不展示或编造模型私有思维过程。
- 本版处理已实现的授权请求，其他需要完整客户端能力的交互会明确报告不支持。
- 插件不读取其他客户端的完整会话日志，也不导出登录凭据。用户主动提交的任务仍由本机 Codex 按其正常方式发送和处理。

## 接口依据

- [OpenAI：插件打包与本地 marketplace](https://developers.openai.com/plugins/build/plugins)
- [OpenAI：本地 MCP 插件与 PLUGIN_ROOT](https://developers.openai.com/plugins/deploy/desktop-only)
- [OpenAI：Codex App Server](https://developers.openai.com/codex/app-server)
- [Agent Plugins 1.0 规范](https://agent-plugins.org/specification)
- [OpenAI：为 MCP 服务添加 UI](https://developers.openai.com/plugins/build/chatgpt-ui)

本包用于本地安装与验证，没有提交到公共插件目录。

