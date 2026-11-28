# Windows 安装、启动与实机验收指南（v0.2.0-preview.2）

本说明适用于 Windows 10 / 11 本机使用。以下为从全新交付包直接启动、安装、连接桌宠与验收的最短指引（支持含中文及空格的目录路径）。

## 1. 最快体验（无需 Codex 额度，也无需先安装插件）

解压交付包并进入目录后，有三种直接启动方式，都不消耗推理额度：

### A. 仅打开 Windows 原生透明置顶桌宠（推荐日常陪伴）

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -PetOnly
```

特性：
- 系统原生透明窗口、无边框、始终置顶（可随时在右键菜单取消置顶）。
- **左键按住拖动**到桌面任意位置；**轻点角色头顶**触发摸头回弹与气泡；**鼠标跟随**可随时在右键菜单开关。
- **右键菜单**：一键切换演示档位（轻度／较低／中等／Max／Ultra）、三形态（自动／呆萌／清醒／觉醒）、眼部光效（关闭／Max／Ultra）、五种动作（待机／工作中／等待确认／已完成／出错）、三档窗口大小（小／中／大）、窗口透明度（100%／85%／70%／55%）、鼠标跟随、始终置顶与退出关闭。

### B. 一键启动演示控制台 + 原生透明桌宠（推荐录屏展示与联动）

```powershell
# 无额度演示模式（与控制台、Web 小窗双向同步；禁用真实 Codex 后台）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Demo -Pet

# 普通本机模式（初始未连接真实任务，支持在控制台连接真实 Codex 并让桌宠跟随）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Pet
```

启动后：
- 服务仅监听本机回环地址 `127.0.0.1` 并自动分配空闲端口（通过 `--ready-file` 将真实地址与连接令牌安全传入 `pet.ps1`）。
- 终端打印本机控制台地址 `http://127.0.0.1:端口/` 与 Web 陪伴小窗地址 `http://127.0.0.1:端口/pet`。
- 控制台、Web 小窗与原生透明桌宠双向同步演示状态；当服务停止或断开时，小窗与桌宠会立即显示「服务失联 · 状态待确认」。
- Web 陪伴小窗支持切换「柔底 / 透明 / 绿幕」，便于 OBS 浏览器源或绿幕抠像录屏。

### C. 双击离线单文件（零命令）

直接用 Edge / Chrome 打开：
- `dist\panel.html`（离线控制台）
- `dist\pet.html`（离线陪伴小窗）

## 2. 检查 Codex 环境（仅连接真实任务时需要）

```powershell
node --version
codex --version
codex plugin add --help
```

需要 **Node.js 20 或更新版本**，以及可正常运行、已登录的 Codex CLI。本项目无第三方 npm 依赖，**无需执行 `npm install`**。

## 3. 检查并安装为本地 Codex 插件（不创建桌面快捷方式）

先执行只读预演（不写文件、不改 Codex 配置）：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex" -DryRun
```

确认无冲突后去掉 `-DryRun` 执行安装：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

如需显式指定 Node 或 Codex 路径：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 `
  -Destination "D:\Tools\GPTDragonCodex" `
  -NodePath "C:\Program Files\nodejs\node.exe" `
  -CodexPath "$env:APPDATA\npm\codex.cmd"
```

安装器保证：
- 只复制明确列出的项目文件与目录，不复制登录凭据或会话日志。
- 创建独立本地 marketplace `gpt-dragon-local`，调用官方 `codex plugin` 命令注册，不手改 `config.toml`。
- **不创建任何桌面快捷方式**，也不添加开机自启项。

安装完成后重启 Codex 桌面端，在插件目录确认「GPT 龙娘 · Codex」已启用，可在本地新会话中说「打开 GPT 龙娘控制台」测试内嵌面板；若当前客户端版本不支持内嵌 MCP UI，可直接运行已安装目录中的 `scripts\start.ps1` 使用本机控制台与桌宠。

## 4. 卸载

先关闭运行中的控制台、陪伴小窗与桌宠，再执行预演与卸载：

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -Destination "D:\Tools\GPTDragonCodex" -DryRun
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -Destination "D:\Tools\GPTDragonCodex"
```

卸载器仅移除自身记录创建的插件注册、独立 marketplace 与安装文件，保留其他插件、Codex 账号与非安装器创建的文件。

## 5. Windows 实机验收清单

| 检查项 | 操作方式 | 预期结果 |
| --- | --- | --- |
| 零额度演示控制台 | 运行 `scripts\start.ps1 -Demo` 并打开 `/?demo=1` | 无需额度即可切换三形态、五动作、Max／Ultra 与摸头 |
| Web 陪伴小窗同步 | 同时打开 `/pet?demo=1` 与 `/?demo=1` | 控制台切换状态时小窗同步响应；切小／中／大尺寸双眼发光持续对齐 |
| 原生 WPF 透明桌宠 | 运行 `scripts\start.ps1 -PetOnly` | 背景透明无白边、左键拖动顺滑、点头部摸头有反馈、右键菜单可切 Max／Ultra 与置顶／关闭 |
| 无快捷方式安装与卸载 | 执行 `install.ps1` → 检查桌面 → 执行 `uninstall.ps1` | 注册与卸载均成功，桌面不新增快捷方式，其他 Codex 配置不受影响 |
| 真实 Codex 联动（有额度时） | 点击「连接」→ 输入项目路径 → 提交简单任务 | 读取真实模型与档位，执行期间龙娘与桌宠自动切「工作中」「等待确认」「已完成」；停止后恢复 |

## 6. 常见问题

| 情况 | 处理 |
| --- | --- |
| 找不到 `node` 或 `codex` | 在 `install.ps1` 中通过 `-NodePath` / `-CodexPath` 显式指定真实路径 |
| 原生桌宠无法弹出 WPF 窗口 | 确认使用的是 Windows 自带 `powershell.exe`（Windows PowerShell 5.1 内置 WPF）；不要在 WSL 中运行 `pet.ps1` |
| 端口被占用 | 使用默认 `-Port 0` 自动分配空闲端口，或指定其他 `-Port` |
| 额度不足或未登录 Codex | 不影响所有外观演示、控制台预览与桌宠陪伴功能；仅真实任务受账号限制 |
| 更换项目目录被拒绝 | 勾选「新建会话」，避免把不同项目混入同一插件会话 |
