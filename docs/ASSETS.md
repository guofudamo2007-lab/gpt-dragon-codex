# 角色素材说明（v0.2.0-preview.2）

## 仓库核对结论

在接收本工作区时，已核对全部文件与资源目录：
- 仓库内**实际存在两张**白紫龙娘基础立绘：`assets/dragon-awake.png` 与 `assets/dragon-idle.png`。
- 工作区内不存在其他分支、24 帧精灵表或额外独立动作图。
- 因此本轮（v0.2.0-preview.2）坚持**复用现有两张高分辨率透明 PNG**，保持白紫龙娘原有形象、头身比与透明边缘不变，通过程序化分层骨架动画实现三形态、五种任务动作（含形态×状态双维度差异）、鼠标跟随、摸头反馈与 Max／Ultra 眼部光效。

## 现有交付素材

| 文件 | 形态 | 尺寸与格式 | 实测有效画面包围盒 |
| --- | --- | --- | --- |
| `assets/dragon-awake.png` | 紫色瞳孔、清醒表情 | 1254 × 1254，RGBA PNG | `x: 17.9%..81.6%`，`y: 3.3%..89.4%` |
| `assets/dragon-idle.png` | 空白眼睛、流口水的呆萌表情 | 1254 × 1254，RGBA PNG | 与清醒态对齐，供无缝交叉淡入淡出 |

两张图片均保留真实 alpha 通道，没有重新绘制、裁切或压扁原图。

## 双眼发光坐标实测校准

为避免 Max／Ultra 眼部光效错位、缩放漂移或糊住脸部，已直接对 `assets/dragon-awake.png`（1254 × 1254）的紫色瞳孔像素区域做中心测量，并在 `ui/dragon-state.js`、`ui/style.css` 与 `scripts/pet.ps1` 中统一采用同一组百分比坐标：

| 锚点 | X 坐标 | Y 坐标 | 瞳孔宽高占比 |
| --- | --- | --- | --- |
| 左眼瞳孔中心 | `42.37%` | `39.89%` | `5.5% × 5.0%` |
| 右眼瞳孔中心 | `56.81%` | `39.92%` | `5.5% × 5.0%` |

- **网页端（控制台 & Web 陪伴小窗）**：将立绘与 `.dragon-eyes` 共同放入 `aspect-ratio: 1; container-type: size;` 的 `.dragon-rig` 容器中，全部光核、光晕模糊半径与横向光束使用 `cqw` 相对单位。因此无论窗口缩放、小窗切换 `178px / 244px / 312px`、形态切换或执行缩放／倾斜动画，光效始终锁死在双眼瞳孔中心，且收紧垂直扩散避免遮挡嘴部。
- **Windows 原生桌宠（`scripts/pet.ps1`）**：WPF Canvas 按同一百分比公式实时映射双眼光核、光晕与 Ultra 横向激光束。

## 现阶段程序动画覆盖范围与缺失素材记录

### 已通过程序动画实现（不依赖新增图片）
- **三形态**：呆萌（`dragon-idle.png` 慢摇呼吸 + `Zzz`）、清醒（`dragon-awake.png` 轻呼吸）、觉醒（`dragon-awake.png` 悬浮漂浮 + 紫韵外圈 + Max／Ultra 发光眼）。
- **五种任务状态动作**：待机（idle）、工作中（running，轻快左右摆动 + 运转星芒）、等待确认（needs_input，歪头提醒 + `?` 气泡）、完成（completed，两次弹性欢呼跳跃 + 闪耀星光）、出错（failed，受惊抖动微缩 + `!` 提示）。
- **交互反馈**：阻尼鼠标跟随（微小水平位移与倾角）、摸头反馈（头顶点击 Q 弹压扁回弹、双颊红晕、漂浮爱心与语录气泡）。

### 准确记录的可选后续美术素材缺口
当前程序动效已可清晰区分各形态与状态；若未来希望进一步提升演出表现力，建议以现有两张 PNG 为母版补充以下独立帧素材（本版本不含以下图片）：
1. **闭眼眨眼帧**（`dragon-blink.png`）：用于待机自然眨眼与摸头开心眯眼（`^ ^`）。
2. **专属工作／思考微表情帧**（`dragon-working.png`）：微皱眉或专注盯屏幕眼神。
3. **专属完成欢呼帧**（`dragon-happy.png`）：微笑张嘴／举手欢呼姿势。
4. **专属出错委屈帧**（`dragon-error.png`）：螺旋眼或委屈汗滴表情。

## 可复用的原始生成提示词

以下保留初版母版提示词，便于未来补帧时保持角色一致。

### 清醒态母版

```text
Use case: identity-preserve. Asset type: production transparent character sprite for the user's Codex plugin, square 1024x1024 RGBA. Input 1 is the authoritative character model sheet; Input 2 is ONLY a reference for normal lavender iris color, NOT its pose or background. Create ONE isolated FRONT VIEW of the SAME chibi white-and-pale-lavender dragon girl as the FRONT figure at the LEFT of image 1. Preserve her exact cute large-head tiny-body proportions, white long hair with light lavender shadows, curved segmented pale lavender horns, one upward ahoge, pointed elf ears, head knot-shaped ornament and tassels, small bat wings, ornate white/lavender dress and boots, and thick curved scaly dragon tail. Keep both arms relaxed at her sides, feet on a common horizontal baseline, front-facing symmetrical stance. Main change: her eyes are now normally open, soft clear lavender irises with restrained bright highlights, attentive calm expression and small CLOSED mouth, NO drool. Crisp delicate anime linework, same 2D illustrated aesthetic as image 1, clean shapes readable at 220px tall. No new emblems or extra decorations beyond the supplied outfit. True TRANSPARENT alpha background, no sky, no floor, no shadow plate, no white rectangle, no checkerboard drawn into the image, no text, no UI, no extra figures. Entire hair, horn tips, wing tips, dress hem, feet, tail all within frame with at least 6% transparent padding. Character centered at x=512, full visible vertical extent roughly y=65..960. The purpose is a stable mother sprite which will later receive only a face-expression edit; avoid dramatic pose, perspective, lighting or anatomy changes.
```

### 透明边缘修整

```text
Use case: background-extraction / precise-object-edit. Edit ONLY the alpha edges and stray pixels of this existing production sprite. Keep the entire girl, facial expression, pose, body, hair, horns, wings, dress, boots, tail, and every ornament exactly unchanged. Remove ALL detached pixels, magenta/blue/white specks, stray marks and cloud-like debris around the ahoge and anywhere outside the silhouette. The outer background must be completely transparent with alpha=0, including a generous clean margin. Keep smooth clean anti-aliased silhouette edges without bright white or magenta fringes. Preserve the solid white hair and dress inside the character. Do not redraw the girl, change her position, crop or zoom. Output same square canvas and character alignment, genuine transparent RGBA, a single clean professional game sprite; no checkerboard, text, labels, background, cast shadow or additional artwork.
```

### 同姿势呆萌态

```text
Use case: precise-object-edit. Asset type: alternate face-expression state for an interactive character sprite. IMAGE 1 is the EDIT TARGET and its entire canvas, character shape, placement, scale, pose, all clothing, hair, horn, wings, tail, hands and boots MUST stay exactly the same. IMAGE 2 is only an EXPRESSION reference: the front figure's blank white eyes and silly drooling mouth. Change ONLY the eyes and mouth region of image 1: replace lavender irises with comically blank white eyes inside the same dark eyelash shape, with a relaxed vacant sleepy look; change small closed mouth to a small open wavy mouth with two short pale-cyan drool drops like the expression in image 2. No cheek/face reshaping, no new pose, no shift of any head or body feature, no new costume details. Preserve canvas aspect, identical full-body framing and transparency. The character's eye centers, head center, foot baseline and silhouette must register perfectly with image 1 for seamless sprite crossfade. Retain a completely transparent background with clean alpha edges, not white, no scenery, no floor, no shadow, no UI or text. One full-body character only. Keep the edit faithful and small.
```

## 参考视频与范围

视觉交互参考：[正在唤醒赛博大脑](https://www.bilibili.com/video/BV1J8sJ6DE7m/)。参考的是滑块、呆萌到清醒的表情变化以及最高档发光效果；插件会话、陪伴小窗、动作状态机与授权处理由本项目实现。包内没有重新分发视频文件。
