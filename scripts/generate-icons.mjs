// Rasterises the Titan mark from src/components/brand/frames.ts into the app icon, the Android
// adaptive and monochrome layers, the splash images and the favicon. The mark is pixel art, so a
// tiny PNG encoder is all it takes. Run with Node 23.6 or later (it imports TypeScript directly):
//   node scripts/generate-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

import { markRects, markSize } from '../src/components/brand/frames.ts';
import { colors } from '../src/theme/tokens.ts';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

const crc32 = (bytes) => {
  let c = 0xffffffff;
  for (const byte of bytes) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const chunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
};

/** `channels` 3 writes RGB (no alpha, as the App Store requires for the icon), 4 writes RGBA. */
const encodePng = (size, channels, pixels) => {
  const stride = size * channels;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) pixels.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = channels === 4 ? 6 : 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
};

const rgba = (hex, alpha = 255) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(alpha);
const clear = [0, 0, 0, 0];

/**
 * Draws the mark centred on a square `cells` wide, sampling each pixel's centre.
 * `tones` maps the mark's tones to colours; `background` fills everything else.
 */
const render = ({ size, cells, tones, background, channels }) => {
  const cellPx = size / cells;
  const left = (cells - markSize.width) / 2;
  const top = (cells - markSize.height) / 2;
  const pixels = Buffer.alloc(size * size * channels);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const x = (px + 0.5) / cellPx - left;
      const y = (py + 0.5) / cellPx - top;
      const rect = markRects.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
      const color = rect ? tones[rect.tone] : background;
      pixels.set(color.slice(0, channels), (py * size + px) * channels);
    }
  }
  return encodePng(size, channels, pixels);
};

const out = (name, png) => writeFileSync(new URL(`../assets/images/${name}`, import.meta.url), png);
const ink = rgba(colors.light.ink);
const solidInk = { bar: ink, plate: ink };

// iOS masks the corners itself, so the icon is a full orange square with the mark at about 64%.
out('icon.png', render({ size: 1024, cells: 22, tones: solidInk, background: rgba(colors.light.accent), channels: 3 }));
out('favicon.png', render({ size: 48, cells: 24, tones: solidInk, background: rgba(colors.light.accent), channels: 3 }));

// Android shows the middle 72 of the layer's 108 dp and may mask to a 66 dp circle; 32 cells keeps
// the plate corners inside that circle. The background is `adaptiveIcon.backgroundColor`.
out('android-icon-foreground.png', render({ size: 1024, cells: 32, tones: solidInk, background: clear, channels: 4 }));
const white = rgba('#ffffff');
out('android-icon-monochrome.png', render({ size: 1024, cells: 32, tones: { bar: white, plate: white }, background: clear, channels: 4 }));

// The splash draws this square at `imageWidth` 200 pt, so 20 cells make 10 pt cells, which is what
// SplashHandoff draws in the app, keeping the handoff seamless.
for (const [name, theme] of [['splash-icon.png', colors.light], ['splash-icon-dark.png', colors.dark]]) {
  out(name, render({ size: 1000, cells: 20, tones: { bar: rgba(theme.ink), plate: rgba(theme.accent) }, background: clear, channels: 4 }));
}
