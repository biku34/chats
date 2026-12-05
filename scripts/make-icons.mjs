// Draws the SAM brand assets. Run `node scripts/make-icons.mjs` after changing the mark.
import { mkdirSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const S = 'M41.5 22.5C39.8 19 36.3 17 31.8 17c-6 0-10.3 3.2-10.3 7.9 0 11 21.8 5.4 21.8 16.9 0 5-4.8 8.2-11.3 8.2-5.2 0-9.4-2.2-11.5-5.9';
const gradient =
  '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#8b83ff"/><stop offset="1" stop-color="#3f33b8"/></linearGradient></defs>';
const glyph = `<path d="${S}" fill="none" stroke="#fff" stroke-width="6.6" stroke-linecap="round"/><circle cx="49" cy="16" r="4.6" fill="#5eead4"/>`;

const svg = (body, box = '0 0 64 64') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${body}</svg>\n`;
const mark = svg(`${gradient}<rect width="64" height="64" rx="17" fill="url(#g)"/>${glyph}`);
// Full bleed with the glyph inside the safe zone, for platforms that apply their own mask.
const maskable = svg(`${gradient}<rect width="64" height="64" fill="url(#g)"/><g transform="translate(32 32) scale(.78) translate(-32 -32)">${glyph}</g>`);

/** The wordmark is drawn as strokes so it never depends on an installed font. */
const wordmark = (ink) =>
  svg(
    `${gradient}<rect width="64" height="64" rx="17" fill="url(#g)"/>${glyph}` +
      `<g fill="none" stroke="${ink}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">` +
      '<path d="M101 23c-1.5-2.6-4.3-4-7.8-4-4.6 0-7.8 2.4-7.8 6 0 8.4 16.4 4.2 16.4 12.8 0 3.8-3.6 6.2-8.6 6.2-4 0-7.2-1.6-8.8-4.4"/>' +
      '<path d="M114 44l11-25 11 25M118.5 35h13"/><path d="M149 44V19l12 15 12-15v25"/></g>',
    '0 0 180 64',
  );

mkdirSync('public/brand', { recursive: true });
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/brand/sam-mark.svg', mark);
writeFileSync('public/brand/sam-logo.svg', wordmark('#17171c'));
writeFileSync('public/brand/sam-logo-dark.svg', wordmark('#ececf1'));
writeFileSync('src/app/icon.svg', mark);

const png = (source, size, file) => sharp(Buffer.from(source), { density: 900 }).resize(size, size).png().toFile(file);
await png(mark, 192, 'public/icons/icon-192.png');
await png(mark, 512, 'public/icons/icon-512.png');
await png(maskable, 512, 'public/icons/maskable-512.png');
await png(maskable, 180, 'src/app/apple-icon.png');
await png(mark, 96, 'public/icons/badge-96.png');
console.log('brand assets written');
