# v0.2.0-preview.1 验证与验收记录

记录日期：2026-11-27。开发与自动化验证环境：Linux 容器，Node.js v22.23.5，无头 Chromium（Playwright）。

---

## 一、仓库与前序成果核对结果

- **分支与提交检查**：当前导入工作区不含 `.git` 目录，因此不存在其他本地分支、历史提交记录或远程 GitHub 凭据。
- **素材与交付包核对**：工作区包含两张基础透明立绘（`assets/dragon-awake.png`、`assets/dragon-idle.png`，1254 × 1254 RGBA），没有 24 帧精灵表或现成的透明常驻窗口脚本。
- **本次补齐与统一版本（`v0.2.0-preview.1`）**：
  - 统一 `package.json`、`plugin.json`、`server.mjs`、`src/app-server.mjs`、`ui/bridge.js`、构建产物与全部文档至 `0.2.0-preview.1`。
  - 复用既有双立绘，通过 `ui/dragon-state.js` 与 `ui/style.css` 分层骨架补齐三形态（呆萌／清醒／觉醒）、五种状态动作（待机／工作／等待确认／完成／出错）、鼠标跟随与摸头反馈。
  - 实测校准双眼瞳孔中心（左 `42.37%, 39.89%`，右 `56.81%, 39.92%`）并使用 `cqw` 相对光效，验证 Max 与 Ultra 一眼可辨且不遮挡嘴部。
  - 新增独立 Web 陪伴小窗（`/pet`、`dist/pet.html`）、控制台↔小窗实时联动（`/api/demo` + `BroadcastChannel` + `localStorage`）以及 Windows 原生透明置顶桌宠（`scripts/pet.ps1` + `scripts/start.ps1 -Demo -Pet / -PetOnly`）。

---

## 二、构建通过

| 检查命令 | 结果 | 说明 |
| --- | --- | --- |
| `npm run build`（`node scripts/build-ui.mjs`） | **通过** | 生成完整内联单文件 `dist/panel.html` 与 `dist/pet.html`（均含双 PNG 立绘、CSS、共享状态机与交互脚本，支持离线 `file://` 直接打开） |
| `npm run lint` | **通过** | 使用 `node --check` 校验全部服务端、构建脚本、测试与前端 JS 模块，0 语法错误 |
| `npm run doctor` | **包与 Node 检查 12/12 通过** | Node 版本、清单、服务、状态机、`dist/panel.html`、`dist/pet.html`、`scripts/pet.ps1` 全部通过；Codex CLI 项在本 Linux 容器标记为「待处理」（本容器未安装 Codex CLI） |

---

## 三、自动测试通过（44 / 44）

运行命令：

```text
npm test
# 等价于：node --test tests/app-server.test.mjs tests/dragon-state.test.mjs tests/service.test.mjs tests/transports.test.mjs
```

结果：**44 项通过、0 项失败、0 项跳过**。覆盖范围：
- 原有 37 项 Codex App Server 协议、插件独立会话边界、模型与推理档位、流式文本校正、单次审批、MCP 协议与 HTTP 安全检查（全部保持通过）。
- 新增 `tests/dragon-state.test.mjs`（6 项）：三形态映射、Max／Ultra 光效层级区分、演示态与真实态隔离、非法输入清洗、鼠标偏移限幅、摸头台词循环。
- 扩充 `tests/transports.test.mjs`：验证 `/pet` 陪伴小窗页面返回、`GET/POST /api/demo` 令牌鉴权与演示状态同步（确认不触发任何 Codex 请求），以及 `0.0.0.0` 容器代理预览模式。

> 说明：App Server 自动测试使用仓库内独立仿真子进程（`tests/fixtures/fake-app-server.mjs`），用于验证协议与边界逻辑，不代表真实 Codex 账号已消耗额度执行任务。

---

## 四、无头 Chromium 真实界面与动效验收

在本地运行服务（`http://localhost:3000`）并使用无头 Chromium 进行了两轮视觉、交互、缩放与录屏检查：

- **控制台与演示模式（`/?demo=1`）**：0 控制台错误、0 未捕获异常；三形态、五种动作、Max／Ultra、摸头反馈与独立演示开关均正常响应。
- **Max vs Ultra 双眼发光核验**：
  - Round 1 截图发现 Ultra 外层阴影在浅色模式下略微向下漫射至嘴部附近，且摸头气泡 2.4 秒消失偏快，`/pet` 展开抽屉时外光环与弹窗顶边轻微重叠。
  - 已针对性收紧 Ultra 垂直光晕扩散并压扁横向激光束、将摸头气泡停留延长至 3.6 秒、按 `sm / md / lg` 尺寸约束 `.pet-stage` 光环尺寸并提升控制栏层级。
  - Round 2 复验确认：Max 已有清晰白紫发光，Ultra 光核更强且具横向星芒与脉冲，两档一眼区分，嘴部与五官清晰不被糊住；`/pet` 展开控制抽屉无任何重叠；390 × 844 窄屏暗色模式无横向溢出。
- **视觉交付物**（保存在工作区交付目录 `.aistudio/artifacts/computer_use/`）：
  - `console-max.png`（控制台 Max 档发光效果）
  - `console-ultra.png`（控制台 Ultra 档发光 + 摸头气泡效果）
  - `pet-companion-ultra.png`（陪伴小窗 Ultra 档 + 控制面板）
  - `dragon-motion-demo.webm`（短录屏：三形态、Max→Ultra、五种动作状态与摸头演示）

---

## 五、环境中无法验证、需本机完成的项目（明确未宣称完成）

| 项目 | 未在本环境完成的原因 | 本机验收方式 |
| --- | --- | --- |
| Windows `install.ps1` / `uninstall.ps1` 实机执行 | 当前容器为 Linux，无 Windows 与 PowerShell 运行时（已人工逐行核对路径、不创建桌面快捷方式与注册逻辑） | 在 Windows PowerShell 按 `docs/INSTALL_WINDOWS.md` 先跑 `-DryRun`，再实测安装、检查桌面无快捷方式并测试卸载 |
| Windows 原生 WPF 透明桌宠（`scripts/pet.ps1`） | 当前容器无 Windows .NET WPF 桌面图形子系统 | 在 Windows 执行 `scripts\start.ps1 -PetOnly` 与 `-Demo -Pet`，检查透明边缘、拖动、置顶、摸头、右键菜单与资源占用 |
| 真实 Codex CLI 登录、模型读取与带额度任务 | 当前容器未安装 Codex CLI 且无用户登录凭据 | 在已登录 Codex 的 Windows 电脑启动控制台点击「连接」并提交一条简单测试任务 |
| Codex 桌面客户端内嵌 MCP UI 面板渲染 | 当前环境无目标 Codex 桌面宿主 | 完成插件安装后重启客户端，在新会话触发 `dragon_open` 检验内嵌呈现 |
| Git 提交并推送到 `guofudamo2007-lab/gpt-dragon-codex` (`main`) | 本工作区不含 `.git` 仓库历史与 GitHub 推送凭据，无法执行 `git commit` / `git push` | 将本次交付的完整源码覆盖回本地 `gpt-dragon-codex` 仓库的 `main` 分支后提交推送 |
