# Windows 安装与桌宠 · 0.5.0

解压 ZIP，在含有 `server.mjs` 的目录打开 PowerShell。需要 Node.js 20 或更新版本。只有连接账号或注册插件时需要 Codex CLI。

## 打开桌宠

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\start.ps1 -Demo -Pet
```

启动器打印控制台和 Web 小窗的本机回环地址，端口自动分配。打开任一地址点击「自动演示连播」，即可在三个窗口同步播放约 19 秒。角色演示可离线使用。只想挂桌宠时运行 `scripts\start.ps1 -PetOnly`。连接真实账号时使用 `scripts\start.ps1 -Pet`。

- 托盘龙娘图标单击唤起并置顶，双击打开控制台。右键托盘或角色可打开完整菜单。点「退出陪伴小窗」可同时移除托盘图标。
- 在角色上按住并移动可拖拽，松开时靠近边缘会吸附。轻点头部触发眯眼、腮红、爱心与回弹。桌面上透明区域可以直接点到后面的应用。
- 「鼠标穿透」让整个窗口让出鼠标。右键托盘取消勾选即可恢复。「纯净陪伴模式」默认开启，胶囊在悬停、状态变化和断线时出现。右键还可切换任务栏图标、提示音、尺寸、跟随与透明度。
- 任务需要审批、完成或出错会出现可点击的提示。默认关闭插件提示音。点击打开本机控制台，由你处理审批。
- 偏好在 `%LOCALAPPDATA%\GPTDragonCompanion\pet-<路径摘要>.json`。从同一目录再启动会恢复。不同解压目录独立记忆。若屏幕布局改变，桌宠会回到最近显示器的工作区。
- 服务暂时断开时显示最后同步时间。配套启动器可在服务异常退出后以新端口和令牌重启，原桌宠会重新配对。服务进程退出后，原 Codex 会话的内存状态随之结束。
- 用浏览器直接打开 `dist\panel.html` 或 `dist\pet.html` 可离线演示。录屏可用同步小窗地址 `/pet?capture=1&size=lg`，也可在「演示」菜单切换录屏视图。录屏视图底部停留鼠标会显示控制条。

## 安装或就地升级

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1 -DryRun
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

已有本安装器登记的本地 marketplace 时，安装器识别其路径和版本。也可以在两条命令中都加 `-Destination "E:\GPTDragonCodex"`。预演显示旧版本、目标版本与实际目录。文件先在同卷暂存、校验，再替换登记的文件。安装器保留用户额外文件，遇到未登记的同名文件会指出冲突。注册走官方 `codex plugin` 命令，安装期间不会创建桌面快捷方式。运行中的旧会话可能仍使用旧进程，新会话可以重新加载插件。

仅准备文件时使用 `-PrepareOnly`。显式指定可执行路径时使用 `-NodePath` 与 `-CodexPath`。可用 `node scripts/doctor.mjs` 检查环境，或 `node scripts/build-ui.mjs --check` 验证源码与交付物。

## 卸载

先退出托盘桌宠并停止该插件的服务，然后在解压包中执行下面两条命令。若安装时指定目录，卸载时可用同一个 `-Destination`。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -DryRun
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1
```

卸载依据本插件安装标记移除它拥有的注册、marketplace、包文件以及对应安装路径的桌宠偏好。放在安装目录的个人文件会保留。单独解压使用的便携副本有自己的位置偏好。

按住龙娘拖动可以移动位置，松手靠边会吸附。滚轮每格调整 16 个逻辑像素，也可以上下拖动底部状态条的 ↕，范围 140 到 560。位置与尺寸会在下次打开时恢复。轻点头部可摸头。若已打开鼠标穿透，在托盘右键取消即可恢复交互。
