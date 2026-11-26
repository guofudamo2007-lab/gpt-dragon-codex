# Windows 安装与验收

本说明适用于本地运行的 Codex 插件。Windows 安装和桌面客户端内嵌面板尚需在目标电脑验证；当前开发、自动检查环境为 Linux。

## 1. 检查已有环境

在 PowerShell 中运行：

```powershell
node --version
codex --version
codex plugin add --help
```

需要 Node.js 20 或更新版本，以及支持 `codex plugin`、`codex app-server` 的 Codex CLI。插件沿用本机 CLI 的登录方式；如尚未登录，先在正常的 Codex 客户端完成登录。

本项目没有 npm 第三方依赖，不需要运行 `npm install`，也不会替你下载 Node、Codex 或修改系统 PATH。

## 2. 先检查安装计划

将下载包解压到一个普通文件夹，在该文件夹打开 PowerShell。下面的命令不会写入文件，也不会改变 Codex 配置：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex" -DryRun
```

目标目录必须是独立目录。已有文件但不属于本插件的目录会被拒绝，不会覆盖其他项目。也不能将解压源码本身、源码的父目录或子目录作为安装目标。

如果运行时不在 PATH，明确指定实际路径：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 `
  -Destination "D:\Tools\GPTDragonCodex" `
  -NodePath "C:\Program Files\nodejs\node.exe" `
  -CodexPath "$env:APPDATA\npm\codex.cmd" `
  -DryRun
```

示例路径只用于说明，请换成电脑上真实存在的文件。Codex 可以是 `codex.exe`，或标准 npm 安装的 `codex.cmd`／`@openai/codex/bin/codex.js`。对于 npm shim，安装器直接通过 Node 运行其官方 JavaScript 入口，不拼接 shell 命令字符串。

## 3. 完成注册

去掉 `-DryRun`，执行相同命令：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

安装器会：

1. 校验包文件、Node、Codex 以及同名 marketplace 冲突。
2. 将明确列出的代码、图片和面板复制到安装目录。
3. 创建独立的 `gpt-dragon-local` marketplace。
4. 将本机 Node 的实际路径写入安装副本的启动器，把实际 Codex 路径传给服务。
5. 调用以下官方命令注册：

```powershell
codex plugin marketplace add "D:\Tools\GPTDragonCodex" --json
codex plugin add gpt-dragon-codex@gpt-dragon-local --json
```

安装器不直接编辑 `config.toml`，原有插件设置由 Codex 官方命令维护。它不会复制你的登录凭据或完整会话日志，不创建桌面快捷方式，也不配置开机自启。

`-ExecutionPolicy Bypass` 只用于这次 PowerShell 进程的脚本执行，不永久修改电脑的执行策略。

只想准备文件、稍后注册时，可使用 `-PrepareOnly`。再次运行不带此参数的安装器即可继续。为保持卸载记录准确，建议由安装器完成最终注册。

## 4. 在桌面客户端检查

重启桌面应用，在插件目录查找本地来源「GPT 龙娘本地插件」，检查「GPT 龙娘 · Codex」已安装、可用。在运行于本机的新会话中打开插件：

> 打开 GPT 龙娘控制台。

预期宿主调用 `dragon_open`，显示内嵌面板。若当前客户端只能调用工具、不能呈现本地 MCP UI，继续使用下一节的浏览器入口。成功注册不等于已经验证每个桌面版本的面板支持。

## 5. 本机浏览器入口

在安装副本中启动：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "D:\Tools\GPTDragonCodex\plugins\gpt-dragon-codex\scripts\start.ps1"
```

或者在解压后的项目目录直接运行：

```powershell
node server.mjs --http --port 0
```

打开打印出来的完整 `http://127.0.0.1:端口/` 地址。服务只监听回环地址；它不是局域网共享服务。保持终端打开，退出时按 `Ctrl+C`。

需要固定端口时：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Port 8765
```

如果端口被占用，换一个端口或改用 `0`。使用终端打印的 `127.0.0.1` 地址，不要自行换成其他主机名；服务会校验主机与同源请求。

## 6. 最小验收

| 检查 | 预期结果 |
| --- | --- |
| 首次打开 | 显示未连接状态，不自动开始任务 |
| 「试试外观」 | 可以预览表情，真实任务发送被停用 |
| 「连接」 | 能读取当前 Codex 实际模型与推理档位；无有效登录时显示明确错误 |
| 提交一个简短任务 | 在存在的测试目录中要求“只回复一句已连接，不读取或修改文件”，收到真实响应 |
| 下一轮档位 | 更换档位后，下一次提交使用新设置；本轮运行参数不被追改 |
| 停止任务 | 状态按 Codex 的中断事件更新；不影响其他客户端的会话 |
| 若遇授权请求 | 展示请求详情与支持的单次选项；不会自动接受 |
| 关闭与重开 | 关闭服务结束该连接，重开后重新连接；不会偷偷接管历史原生聊天 |

简短真实任务仍会使用 Codex 额度；额度暂不可用时，可以先完成安装、外观和连接层检查。没有跑过真实任务时，不应把验收写成“Windows 全部通过”。

## 7. 卸载

先关闭该插件打开的任务和本机服务，再在原解压目录运行：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -Destination "D:\Tools\GPTDragonCodex" -DryRun
```

确认显示的是本安装目录后，去掉 `-DryRun`：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

卸载器只移除安装记录中由它创建的插件、独立 marketplace 和包文件。其他插件、Codex 登录信息、会话记录以及额外放入安装目录的文件会保留。如果同名 marketplace 已被改指向其他目录，或者发现手动注册而不属于安装器的条目，卸载会停止并解释原因。

升级时可先卸载此版本，再用新包安装到相同目标目录。不要直接删除 Codex 的整个插件缓存或整个配置文件。

## 常见问题

| 情况 | 处理 |
| --- | --- |
| 找不到 `node` | 指定真实 `-NodePath`；Node 版本至少为 20 |
| 找不到 Codex / 非标准 `.cmd` | 指定实际 `codex.exe` 或官方 `bin/codex.js`；不支持任意命令包装字符串 |
| `plugin` 子命令不存在 | 更新本机 Codex CLI；当前版本可先通过浏览器入口验证面板 |
| 报包文件不完整 | 在源码目录运行 `node scripts/build-ui.mjs`，或重新解压完整包 |
| 桌面应用看不到插件 | 重启，检查使用的是同一个本地 Codex 环境，执行 `codex plugin list --marketplace gpt-dragon-local --json` 查看注册情况 |
| 工具可用但没有内嵌面板 | 可能是宿主的本地 MCP UI 兼容性问题；使用浏览器入口，保留错误信息供后续修正 |
| 登录或额度错误 | 按 Codex 正常登录和额度状态处理；插件不会改变订阅或绕过限制 |
| 移动了 Node 或 Codex 安装位置 | 用正确路径重新安装本插件；安装副本保存的是经验证的实际路径 |
| 更换项目目录被拒绝 | 勾选「新建会话」，避免将不同项目混入同一插件会话 |

官方打包规则与命令依据：[OpenAI 插件打包](https://developers.openai.com/plugins/build/plugins)、[本地 MCP 插件](https://developers.openai.com/plugins/deploy/desktop-only)、[Agent Plugins 1.0](https://agent-plugins.org/specification)。
