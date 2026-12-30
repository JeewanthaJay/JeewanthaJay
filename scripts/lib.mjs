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
export const BAT = `M100 30 C96 24 93 12 92 4 C88 12 86 18 84 24 C68 20 44 8 4 12 C20 24 28 34 30 46 C38 40 44 38 48 38 C52 42 56 46 60 50 C62 46 64 40 68 42 C72 36 76 34 80 36 C86 30 92 32 100 40 C108 32 114 30 120 36 C124 34 128 36 132 42 C136 40 138 46 140 50 C144 46 148 42 152 38 C156 38 162 40 170 46 C172 34 180 24 196 12 C156 8 132 20 116 24 C114 18 112 12 108 4 C107 12 104 24 100 30 Z`;

export function bat(cx, cy, scale, opts = {}) {
  const { fill = C.yellow, opacity, rot = 0 } = opts;
  const op = opacity !== undefined ? ` opacity="${opacity}"` : '';
  return `<path d="${BAT}" fill="${fill}"${op} transform="translate(${cx} ${cy}) rotate(${rot}) scale(${scale}) translate(-100 -29)"/>`;
}

export function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export const n = (v) => Number(v.toFixed(2));
