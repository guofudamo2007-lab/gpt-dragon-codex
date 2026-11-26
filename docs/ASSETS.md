# 角色素材说明

## 交付素材

| 文件 | 形态 | 尺寸与格式 |
| --- | --- | --- |
| `assets/dragon-awake.png` | 紫色瞳孔、清醒表情 | 1254 × 1254，RGBA PNG |
| `assets/dragon-idle.png` | 空白眼睛、流口水的呆萌表情 | 1254 × 1254，RGBA PNG |

依据用户提供的白紫龙娘三视图和云海城堡角色图生成。保留白紫配色、双角、长发、尖耳、翅膀、尾巴与服装轮廓。两张素材使用同一站姿和相近的角色边界，供面板在档位变化时交叉淡入淡出。

清醒态先生成，再通过图像工具修整透明边缘；呆萌态由同一清醒母版与用户三视图联合参考生成。没有手工改绘或程序重绘原图。图片具有真实 alpha 通道；极低 alpha 的外围像素仍可能存在，运行时以透明合成显示。

面板中的呼吸起伏、发光眼睛和光晕由 CSS 实现；未生成新的中间表情、3D 模型或 Live2D 骨骼。最高视觉档位的发光强度是表现效果；真实可用推理档位由连接后的 Codex 模型列表确定。

## 可复用的生成提示词

下面保留实际提示词，便于后续续图时保持角色一致。后续制作建议以这两张最终 PNG 为视觉参考，按需补充眨眼、嘴型、完成动作和错误反馈；这些素材不属于当前版本。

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

视觉交互参考：[正在唤醒赛博大脑](https://www.bilibili.com/video/BV1J8sJ6DE7m/)。参考的是滑块、呆萌到清醒的表情变化以及最高档发光效果；插件会话、任务执行和授权处理由本项目实现。包内没有重新分发视频文件。

