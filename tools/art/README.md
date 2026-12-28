# Crush Block 美术资源

直接用浏览器打开 [素材验收页](../../tests/art-preview.html)。在开发服务上也可以访问 `/lahai-blocks/tests/art-preview.html`。页面仅引用游戏样式来测量当前棋盘格，未载入游戏脚本。点击素材可以检查单图、尺寸和原文件，切换底色也会改变放大图的背景。

## 资源清单

以下文件均在 [src/assets/art/](../../src/assets/art/) 下，尺寸单位为像素。矢量图列出默认尺寸。

| 文件 | 画布 | 有效范围或用途 |
| --- | --- | --- |
| [tiles/tile-yellow.png](../../src/assets/art/tiles/tile-yellow.png) | 128 × 128 | 122 × 122 |
| [tiles/tile-rose.png](../../src/assets/art/tiles/tile-rose.png) | 128 × 128 | 122 × 122 |
| [tiles/tile-cyan.png](../../src/assets/art/tiles/tile-cyan.png) | 128 × 128 | 122 × 122 |
| [tiles/tile-orange.png](../../src/assets/art/tiles/tile-orange.png) | 128 × 128 | 122 × 122 |
| [tiles/tile-violet.png](../../src/assets/art/tiles/tile-violet.png) | 128 × 128 | 122 × 122 |
| [tiles/tile-indigo.png](../../src/assets/art/tiles/tile-indigo.png) | 128 × 128 | 122 × 122 |
| [icons/bomb-normal.png](../../src/assets/art/icons/bomb-normal.png) | 128 × 128 | 82 × 100 |
| [icons/bomb-star.png](../../src/assets/art/icons/bomb-star.png) | 128 × 128 | 100 × 98 |
| [stickers/avatar-hud.png](../../src/assets/art/stickers/avatar-hud.png) | 160 × 160 | 152 × 150 |
| [stickers/mascot-cheer.png](../../src/assets/art/stickers/mascot-cheer.png) | 256 × 256 | 244 × 242 |
| [stickers/badge-1.png](../../src/assets/art/stickers/badge-1.png) | 160 × 160 | 152 × 100 |
| [stickers/badge-2.png](../../src/assets/art/stickers/badge-2.png) | 160 × 160 | 152 × 144 |
| [ui/logo-mark.svg](../../src/assets/art/ui/logo-mark.svg) | 48 × 48 | 四色徽标 |
| [ui/icon-rotate.svg](../../src/assets/art/ui/icon-rotate.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/icon-sound-on.svg](../../src/assets/art/ui/icon-sound-on.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/icon-sound-off.svg](../../src/assets/art/ui/icon-sound-off.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/icon-restart.svg](../../src/assets/art/ui/icon-restart.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/icon-trophy.svg](../../src/assets/art/ui/icon-trophy.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/icon-check.svg](../../src/assets/art/ui/icon-check.svg) | 24 × 24 | 白色描边 2.25 |
| [ui/bg-pattern.svg](../../src/assets/art/ui/bg-pattern.svg) | 288 × 288 | 横向和纵向平铺 |
| [vfx/spark-star.png](../../src/assets/art/vfx/spark-star.png) | 64 × 64 | 60 × 60 |
| [vfx/pixel-cube.png](../../src/assets/art/vfx/pixel-cube.png) | 64 × 64 | 54 × 54 |
| [vfx/pixel-frame.png](../../src/assets/art/vfx/pixel-frame.png) | 64 × 64 | 58 × 58，中心镂空 |

六色共用同一张母版，透明边每侧 3 像素。按 42 像素格距无额外间隔排列时，砖面之间的空隙为 `42 × 6 / 128 ≈ 1.97` 像素。其他格距按相同比例缩放。炸弹图已经留出安全边，显示时与方块共用相同大小的画布，避免重复缩小。

## 重新生成或校验

[prepare.cjs](prepare.cjs) 使用 Node.js 和 sharp。本次使用 Node.js 24.18.0 与 sharp 0.35.6。输入保存在 [source/](source/) 内，保留单色底供脚本抠图。重跑不会调用生图服务。SVG 是独立绘制的矢量文件，脚本只写入 15 张 PNG。

在本机可于项目根目录的 PowerShell 中使用已有的 sharp。

```powershell
$runtime = Get-Content "$HOME/.cache/codex-runtimes/codex-primary-runtime/selected-framework"
$env:NODE_PATH = "$runtime/dependencies/node/node_modules"
node tools/art/prepare.cjs
```

其他环境可在工具目录独立安装 sharp。项目的运行与构建无需安装此依赖。

```sh
npm install --prefix tools/art --no-save --no-package-lock sharp@0.35.6
node tools/art/prepare.cjs
```

只读检查可运行 `node tools/art/prepare.cjs --check`。检查涵盖文件清单、画布、透明通道、四角、居中、有效范围、六色透明轮廓逐像素一致、指定主色和高光的取样，以及方框中心透明。

## 内置生图提示词

内置模型分别生成 10 张单主体源图。工具目录保留经过等比例缩小的单色底输入，母版宽 768 像素，吉祥物宽 960 像素，其他输入宽 640 像素。每组的通用描述与对应文件的专属描述按顺序拼接，每张单独调用。

### 方块母版 `tile-master.png`

Use case: stylized-concept. Production source art for a single 2D web puzzle game sprite. One perfectly square, axis-aligned, front-facing glossy turquoise jelly block on a completely flat solid chroma MAGENTA #ff00ff background for keying. Leave about 10% clear magenta on all four sides. No magenta reflection on the block. Perfectly straight long sides, corners rounded to 12% of the side, no perspective. Bright, clean Y2K retro pop arcade candy acrylic. Smooth large calm teal central face #44b6c0, top 15% is a lighter soft cyan panel #5ccbcd with a crisp narrow milky specular streak right along top edge, softly domed corners, narrow darker side bevels, bottom 18% is polished transparent candy with luminous internal aqua bounce light along its lower lip. In the very center a subtle tiny debossed angular lightning bolt, monochrome tone-on-tone light teal watermark-like engraving, about one third of the face height, extremely low contrast, no bright white bolt. Highlights broad and graphic, clear at 40 px. Clean vector-like shading with silky gradients and crisp edges. Single subject, orthographic flat view straight ahead. No writing, letters, numbers, typographic characters, branding, watermarks, frame, border ornaments, extra objects, face, floating glints, texture, floor or cast shadow. Opaque vivid solid magenta backdrop, never checkerboard.

### 炸弹与贴纸通用描述

Use case: stylized-concept. ONE original production sprite, 2D straight-on orthographic arcade puzzle game icon. Big simple silhouette, polished Y2K candy pop toy, clean graphic cel shading with soft gradients, glossy highlights from upper left. Centered in a square canvas with 12% margin all around, fills most of image, the entire subject visible. On a solid flat vivid chroma GREEN #00ff00 backdrop for keying, zero green color or reflected green in subject. No lettering, text, numbers, monogram, watermark, frame, border decorations, surroundings, free floating details, particles, perspective, tilt, floor, glow outside or cast shadows.

#### 炸弹

- `bomb-normal.png` — An iconic cute round arcade bomb with a very short curved fuse ending in ONE bold warm gold four-point spark at top right, physically touching the fuse. Deep black-purple grape glossy round sphere #2c2051, a single broad icy cyan crescent shine on its upper left and violet bounced light at base, a chunky dark purple fuse cap with a small lavender shine. A bold clean pure WHITE die-cut stroke tightly hugs the complete silhouette including the spark and fuse. The sphere should be ~78% of total icon height, spark a chunky quarter of the diameter. Very simple and readable at just 16px tall. NO face, no eyes, no spikes, no little marks around it.
- `bomb-star.png` — An upgraded five-point STAR energy bomb icon. One very plump puffy upright golden-yellow five point star with rounded tips, rich hot orange lower bevel, bright golden lemon yellow #ffe072 glowing core. Chunky continuous very dark plum purple silhouette stroke around the star with a thin bright berry pink inner bevel. A clear white four-point specular star glint INSIDE its upper-left shoulder, polished shiny white streak. Star apex directly up. One single bold distinct five-point star shape, no fuse, no ball, no face or eyes. Highly legible at 16px. No additional outline outside the dark plum. No other stars.

#### 贴纸

四张贴纸在通用描述后追加以下风格要求，再拼接各自的主体描述。

Series art direction for a collectible die-cut sticker: compact bubbly chibi proportions, chunky very dark grape purple #302052 ink with round line endings, lavender lower edge, limited saturated candy palette of periwinkle, ice cyan, warm ivory, strawberry pink and sunny golden yellow, tiny bright white glints, few large graphic shapes. Very clean simple high-end Japanese Y2K retro arcade pixel pop aesthetic, subtle stepped pixel accents mixed with smooth curves. ONE uniform bold pure WHITE cutline about 4.5% of the sticker width all around the outside hugging the entire silhouette. No surrounding confetti or detached shapes.

- `avatar-hud.png` — A very cute original little pixel robot HEAD avatar. Chunky softly rounded stair-stepped 16-bit silhouette. Ivory enamel square head with two periwinkle ear cups and one short central antenna ending in a shiny golden orb. A rounded deep grape-purple screen for its face containing two tall glowing aqua pixel eyes and a tiny happy pixel smile, little pink cheek pixels. No body or neck. Friendly, clear and recognizable at 32px.
- `mascot-cheer.png` — One original lovable cheering round mochi creature. Whole body is a big warm white soft circular ball with light pink lower shading, two tiny stubby arms thrown high in delight on each side, two short strawberry-pink oval feet, a single playful curled tuft of warm white fluff on top. No ears. Two wide-set glossy dark round bean eyes with a single glint each, pink blush ovals, a joyful open little laughing mouth with pink tongue. A small bright golden star hairpin attached to one side of the tuft. View straight ahead. Clear large face full of joy.
- `badge-1.png` — One original retro GAME CONTROLLER sticker, thick squat rounded silhouette facing directly forward with two small stubby grips. Periwinkle lavender candy plastic, chunky very dark purple cross d-pad to left, two glossy pink and golden round action buttons on right. A bright strawberry pink pixel heart inlay at the upper middle, white shine flecks. No buttons with writing, no cord, no joystick. Absolutely horizontal and symmetrical controller body. Simple, clear and iconic.
- `badge-2.png` — One puffy golden arcade champion CROWN sticker. Wide open three points with a small glossy golden orb at the end of each point and middle one highest. A big shiny strawberry pink pixel heart gem inset in front surrounded by a dark grape outline, cornflower lavender and ice cyan band around the lower rim. Warm orange cel shade on gold. Strong chunky silhouette, very simple and iconic. Horizontal symmetrical straight-on view, perfectly upright.

### 粒子通用描述

Use case: stylized-concept. A single luminous MICRO PARTICLE sprite texture for a Y2K pixel pop arcade puzzle game. Square image. Isolated on a perfectly pure flat solid black #000000 backdrop including any holes. One compact high-contrast subject exactly at center, fills 70% of image with 15% margins on four sides. Straight-on flat orthographic view, perfectly upright axis aligned. Minimal, clean, bold and very readable at 12px. No text, letters, numbers, watermarks, logos, decorative borders, ornament, other objects, dots, perspective, tilt, floor, long rays, lens flare, shadow or noise.

- `spark-star.png` — A single razor sharp pure white four-point sparkle with four equal-length needle tips pointing up down left right. Solid white core, smooth four concave sides tapering to fine tips, narrow soft white glow close to silhouette on black. Perfect fourfold symmetry. Only white and black.
- `pixel-cube.png` — A tiny solid shiny square ice-cyan and white hard candy chip. Pixel art: a single flat square with clipped one-pixel stepped corners, thick bright white top bevel and left edges, a big white L-shaped specular highlight in upper left, a flat pale cyan front face, glowing periwinkle bottom bevel. Only a few large pixel steps, 10 by 10 pixel aesthetic with crisp square pixels. No outline or exterior glow. Front face only, no 3D, no isometric.
- `pixel-frame.png` — A single bright glowing hollow square pixel ring. Equal sides and perfectly centered. Pure white thick square stroke with one square pixel step cropped off each outer corner. Big completely black square empty center spanning 65 percent of the width, outline only. Blocky 12 by 12 pixel aesthetic, crisp edges, very slight icy white glow hugging just the edges of the square. No other marks. Only black and white.
