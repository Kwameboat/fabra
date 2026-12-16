/** Writes simple SVG placeholder images for mock products: pnpm tsx scripts/generate-mock-images.ts */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MOCK_IMAGE_COLOURS, MOCK_PRODUCTS } from "../lib/catalog/fixtures/products";

const dir = join(process.cwd(), "public/mock-products");
mkdirSync(dir, { recursive: true });

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

for (const p of MOCK_PRODUCTS) {
  const colour = MOCK_IMAGE_COLOURS[p.productId] ?? "#555";
  const words = p.titleEn.split(" ");
  const lines: string[] = [];
  for (const w of words) {
    const last = lines.at(-1);
    if (last && (last + " " + w).length <= 18) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  p.images.forEach((_, i) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
  <rect width="400" height="400" fill="${colour}"/>
  <circle cx="${i ? 320 : 80}" cy="${i ? 80 : 320}" r="120" fill="#fff" opacity="0.08"/>
  ${lines.slice(0, 4).map((l, n) => `<text x="200" y="${170 + n * 34}" text-anchor="middle" font-family="Arial, sans-serif" font-size="28" font-weight="700" fill="#fff">${esc(l)}</text>`).join("\n  ")}
  <text x="200" y="370" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" fill="#fff" opacity="0.7">Mock image ${i + 1}</text>
</svg>
`;
    writeFileSync(join(dir, `${p.productId}-${i + 1}.svg`), svg);
  });
}
console.log(`Wrote ${MOCK_PRODUCTS.length * 2} mock images.`);
