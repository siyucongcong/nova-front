# 外滩招牌的原图和打包脚本

游戏里外滩 1950 的招牌、霓虹、海报、墙面广告都是图片，不是程序写的字。这里是原图和把它们切成贴图集的脚本。

- `sheet_h1 … h5.webp`：横匾，每张 6 块（店招、大楼名牌、里弄门额、电车站、军事重地、书报亭）。
- `sheet_v1.webp`：6 块竖招牌（木牌、搪瓷牌）。
- `sheet_n1 / n2.webp`：12 块霓虹灯箱，黑底，点亮的样子。白天的样子由脚本从同一张图算出来（熄灭的灯管和铁箱）。
- `sheet_a1.webp`：4 张月份牌风格的海报。`sheet_a2.webp`：3 幅刷在砖墙上的广告。

原图是用 ChatGPT 的图片生成功能做的。横匾按当年的习惯从右往左读，繁体字。

## 重新打包

```
pip install pillow numpy
python3 build_signs.py ../../../client/assets/tex ../../../client/js/gfx/hd/signs-atlas.js
```

输出 `signs_a / signs_p / signs_n / signs_nd.webp`（各带一张半尺寸的 `_lo`，给「流畅」画质用）和 `signs-atlas.js`（每一块在贴图集里的位置，`hd/signs.js` 按名字取用）。
脚本还会在本目录写几张 `preview_*.jpg`，用来检查抠图，不用保留。

## 加新招牌

让 ChatGPT 按下面的格式再画一张，存成 `sheet_xx.webp`，在 `build_signs.py` 的 `names` 里登记每一块的名字，再在 `hd/signs.js` 的 `BOARD` 表里把店名对到这个名字。

提示词的要点（横匾一张 6 块）：

> Generate an image, portrait 2:3. A texture sheet for a video game: six antique Chinese shop signboards from 1940s Shanghai, stacked vertically in one column, each one a wide horizontal rectangle (about 4.5:1) spanning almost the full width, with equal narrow gaps of plain flat mid-grey background between them. Perfectly flat, front-on orthographic view, no perspective, no cast shadows on the background, even neutral daylight. Each board has its own style and reads RIGHT-TO-LEFT in traditional Chinese characters, hand-written brush calligraphy, photorealistic, aged and weathered. From top to bottom, the characters exactly as they appear from left to right: (1) … on black lacquered wood with carved gilded characters; (2) … Every character must be written correctly. No other text, no watermark, no extra objects.

霓虹换成「纯黑背景、竖长灯箱一排 6 个、玻璃灯管发光」；海报和墙面广告换成对应的描述。生成后要逐字核对，错字就让它重画那一张。
