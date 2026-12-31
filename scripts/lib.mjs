import opentype from 'opentype.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
const FONT_DIR = path.join(HERE, 'fonts');

const cache = new Map();
function font(name) {
  if (!cache.has(name)) {
    const buf = fs.readFileSync(path.join(FONT_DIR, name));
    cache.set(name, opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
  }
  return cache.get(name);
}

export const F = {
  anton: () => font('Anton-Regular.ttf'),
  monoBold: () => font('SpaceMono-Bold.ttf'),
  barlow: () => font('BarlowCondensed-Medium.ttf'),
  barlowSB: () => font('BarlowCondensed-SemiBold.ttf'),
};

export const C = {
  ink: '#05070B',
  bg: '#0B0E14',
  bg2: '#11151D',
  line: '#242B39',
  text: '#F2F5FA',
  muted: '#97A2B4',
  dim: '#5D6879',
  yellow: '#FFD60A',
  gold: '#F2B705',
  amber: '#FFE566',
};

export const SANS = `'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif`;

function layout(fnt, text, size, tracking = 0) {
  const glyphs = fnt.stringToGlyphs(text);
  const scale = size / fnt.unitsPerEm;
  let x = 0;
  const items = [];
  for (let i = 0; i < glyphs.length; i++) {
    const g = glyphs[i];
    if (i > 0) x += fnt.getKerningValue(glyphs[i - 1], g) * scale;
    items.push({ g, x });
    x += g.advanceWidth * scale + tracking;
  }
  const width = glyphs.length ? x - tracking : 0;
  return { items, width };
}

export function textWidth(fnt, text, size, tracking = 0) {
  return layout(fnt, text, size, tracking).width;
}

/** Text rendered as vector paths (identical on every platform). y = baseline. */
export function tp(fnt, text, x, y, size, opts = {}) {
  const { tracking = 0, anchor = 'start', fill = C.text, opacity, attrs = '' } = opts;
  const { items, width } = layout(fnt, text, size, tracking);
  let ox = x;
  if (anchor === 'middle') ox -= width / 2;
  else if (anchor === 'end') ox -= width;
  const d = items.map((it) => it.g.getPath(ox + it.x, y, size).toPathData(2)).join(' ');
  const op = opacity !== undefined ? ` opacity="${opacity}"` : '';
  return `<path d="${d}" fill="${fill}"${op} ${attrs}/>`;
}

/** Custom bat emblem silhouette (200x100 box, visual centre ~100,29). */
export const BAT = `M 100 22 L 104 6 L 108 20 C 124 10 160 0 200 2 C 190 16 184 28 178 46 C 172 34 166 28 158 27 C 148 36 144 46 142 56 C 134 42 128 36 122 34 C 116 38 112 44 109 54 C 105 46 103 44 100 44 C 97 44 95 46 91 54 C 88 44 84 38 78 34 C 72 36 66 42 58 56 C 56 46 52 36 42 27 C 34 28 28 34 22 46 C 16 28 10 16 0 2 C 40 0 76 10 92 20 L 96 6 Z`;

export function bat(cx, cy, scale, opts = {}) {
  const { fill = C.yellow, opacity, rot = 0 } = opts;
  const op = opacity !== undefined ? ` opacity="${opacity}"` : '';
  return `<path d="${BAT}" fill="${fill}"${op} transform="translate(${cx} ${cy}) rotate(${rot}) scale(${scale}) translate(-100 -29)"/>`;
}

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const n = (v) => Number(v.toFixed(2));
