import sharp from 'sharp';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

const root = process.cwd();
const svg = await fs.readFile(path.join(root, 'build', 'icon.svg'));
const sizes = [16, 24, 32, 48, 64, 128, 256];

const pngs = [];
for (const size of sizes) {
  const buf = await sharp(svg, { density: 384 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  pngs.push(buf);
}

await sharp(svg, { density: 192 }).resize(512, 512).png().toFile(path.join(root, 'build', 'icon.png'));

// Pack PNG images into a multi-size .ico (PNG-compressed entries, supported since Vista).
const count = sizes.length;
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(count, 4);

const dir = Buffer.alloc(16 * count);
let offset = 6 + 16 * count;
sizes.forEach((size, i) => {
  const entry = dir.subarray(i * 16, i * 16 + 16);
  entry.writeUInt8(size >= 256 ? 0 : size, 0);
  entry.writeUInt8(size >= 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngs[i].length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += pngs[i].length;
});

await fs.writeFile(path.join(root, 'build', 'icon.ico'), Buffer.concat([header, dir, ...pngs]));
console.log(`wrote build/icon.ico (${sizes.join(', ')} px) and build/icon.png`);
