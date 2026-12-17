/**
 * Generates every brand asset from the master mark SVG:
 *   pnpm brand:assets
 * Outputs: public/brand/*.svg, public/icons/*.png, public/brand/whatsapp-profile.png, app/favicon.ico
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import opentype from "opentype.js";
import sharp from "sharp";

const root = process.cwd();
const INK = "#161616";
const GOLD = "#E9A800";
const WHITE = "#FFFFFF";

// Master mark, exactly as specified in BUILD_PROMPT.md.
export const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" rx="24" fill="#161616"/>
  <rect x="16" y="20" width="14" height="80" fill="#E9A800"/>
  <rect x="16" y="20" width="32" height="13" fill="#E9A800"/>
  <rect x="16" y="54" width="26" height="12" fill="#E9A800"/>
  <path d="M58.5 20 V100" fill="none" stroke="#E9A800" stroke-width="13"/>
  <path d="M62 26.5 H78 a15 15 0 0 1 0 30 H62" fill="none" stroke="#E9A800" stroke-width="13"/>
  <path d="M62 56.5 H81 a18.25 18.25 0 0 1 0 36.5 H62" fill="none" stroke="#E9A800" stroke-width="13"/>
  <rect x="16" y="106" width="26" height="6" fill="#C8102E"/>
  <rect x="47" y="106" width="26" height="6" fill="#E9A800"/>
  <rect x="78" y="106" width="26" height="6" fill="#00704A"/>
</svg>
`;

/** Inner artwork of the mark (everything except the rounded background). */
const MARK_INNER = MARK_SVG.split("\n")
  .filter((l) => l.trim().startsWith("<") && !l.includes("<svg") && !l.includes("</svg") && !l.includes('rx="24"'))
  .join("\n");

/** Full-bleed square (no rounded corners) with the artwork inside the maskable safe zone. */
function fullBleedSvg(scale: number) {
  const offset = (120 - 120 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" fill="${INK}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">
${MARK_INNER}
  </g>
</svg>
`;
}

/** Wordmark "FaBraH" as outlined paths (Space Grotesk Bold, letter-spacing -0.03em). */
function wordmarkPath(fontSize: number, x: number, baseline: number, fill: string) {
  const fontFile = join(root, "node_modules/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff");
  const buf = readFileSync(fontFile);
  const font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const tracking = -0.03 * fontSize;
  let cursor = x;
  const parts: string[] = [];
  const text = "FaBraH";
  for (let i = 0; i < text.length; i++) {
    const glyph = font.charToGlyph(text[i]!);
    parts.push(glyph.getPath(cursor, baseline, fontSize).toPathData(2));
    const kern = i < text.length - 1 ? font.getKerningValue(glyph, font.charToGlyph(text[i + 1]!)) : 0;
    cursor += ((glyph.advanceWidth ?? 0) + kern) * (fontSize / font.unitsPerEm) + tracking;
  }
  return { d: parts.join(" "), width: cursor - x - tracking, fill };
}

function lockupSvg(textFill: string) {
  const markSize = 120;
  const gap = Math.round(0.27 * markSize);
  const fontSize = 84;
  const baseline = 60 + fontSize * 0.35; // optically centred cap height on the mark
  const wm = wordmarkPath(fontSize, markSize + gap, baseline, textFill);
  const width = Math.ceil(markSize + gap + wm.width + 4);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${markSize}" role="img" aria-label="FaBraH">
  <title>FaBraH</title>
  <g>
${MARK_SVG.split("\n").filter((l) => l.trim().startsWith("<") && !l.includes("<svg") && !l.includes("</svg")).join("\n")}
  </g>
  <path d="${wm.d}" fill="${wm.fill}"/>
</svg>
`;
}

/** Minimal ICO container holding PNG images (supported by all modern browsers). */
function pngsToIco(pngs: { size: number; data: Buffer }[]) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngs.length, 4);
  const entries: Buffer[] = [];
  let offset = 6 + 16 * pngs.length;
  for (const p of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(p.size >= 256 ? 0 : p.size, 0);
    e.writeUInt8(p.size >= 256 ? 0 : p.size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(p.data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += p.data.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.data)]);
}

async function png(svg: string, size: number) {
  return sharp(Buffer.from(svg), { density: 72 * (size / 120) * 2 })
    .resize(size, size)
    .png()
    .toBuffer();
}

async function main() {
  mkdirSync(join(root, "public/brand"), { recursive: true });
  mkdirSync(join(root, "public/icons"), { recursive: true });

  writeFileSync(join(root, "public/brand/fabra-mark.svg"), MARK_SVG);
  writeFileSync(join(root, "public/brand/fabra-lockup.svg"), lockupSvg(INK));
  writeFileSync(join(root, "public/brand/fabra-lockup-reversed.svg"), lockupSvg(WHITE));
  writeFileSync(join(root, "app/icon.svg"), MARK_SVG);

  const maskable = fullBleedSvg(0.8);
  const outputs: [string, string, number][] = [
    ["public/icons/icon-192.png", MARK_SVG, 192],
    ["public/icons/icon-512.png", MARK_SVG, 512],
    ["public/icons/icon-maskable-512.png", maskable, 512],
    ["public/icons/apple-touch-icon-180.png", fullBleedSvg(0.86), 180],
    ["public/brand/whatsapp-profile-640.png", maskable, 640],
  ];
  for (const [file, svg, size] of outputs) writeFileSync(join(root, file), await png(svg, size));

  const ico = pngsToIco(await Promise.all([16, 32, 48].map(async (s) => ({ size: s, data: await png(MARK_SVG, s) }))));
  writeFileSync(join(root, "app/favicon.ico"), ico);

  console.log("Brand assets generated (gold used:", GOLD, ")");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
