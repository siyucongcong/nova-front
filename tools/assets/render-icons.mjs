// renders the traced icons on a dark tile grid to check them: node render-icons.mjs icons.json out.png
import sharp from 'sharp'; import fs from 'node:fs';
const [inp, out] = process.argv.slice(2), icons = JSON.parse(fs.readFileSync(inp, 'utf8')), names = Object.keys(icons), cols = 9, T = 110;
const rows = Math.ceil(names.length / cols);
let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * T}" height="${rows * (T + 16) + 70}" style="background:#0b141b"><rect width="100%" height="100%" fill="#0b141b"/>`;
names.forEach((n, i) => { const x = (i % cols) * T + 11, y = Math.floor(i / cols) * (T + 16) + 8; svg += `<rect x="${x}" y="${y}" width="88" height="88" fill="#143340" stroke="#4fe3ff" stroke-width="1.5"/><g transform="translate(${x + 14},${y + 14}) scale(1.25)" fill="#4fe3ff" fill-rule="evenodd"><path d="${icons[n]}"/></g><text x="${x + 44}" y="${y + 104}" fill="#9fb" font-size="12" text-anchor="middle" font-family="sans-serif">${n}</text>`; });
names.slice(0, 18).forEach((n, i) => { svg += `<g transform="translate(${10 + i * 54},${rows * (T + 16) + 14}) scale(0.9)" fill="#e6f1f5" fill-rule="evenodd"><path d="${icons[n]}"/></g>`; });
svg += '</svg>'; await sharp(Buffer.from(svg)).png().toFile(out);
