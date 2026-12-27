// SPDX-License-Identifier: Apache-2.0
// Encode the renderer's interleaved 8-bit RGB pixels without resizing.
'use strict';

const fs = require('node:fs');
const sharp = require('sharp');

async function checkOutput(file, raw) {
  const meta = await sharp(file).metadata();
  if (meta.width !== raw.width || meta.height !== raw.height) {
    throw Error('Unexpected output resolution in ' + file);
  }
  if (!meta.hasProfile || !meta.icc || meta.space !== 'srgb' ||
      meta.icc.toString('ascii', 36, 40) !== 'acsp' ||
      meta.icc.toString('ascii', 16, 20) !== 'RGB ') {
    throw Error('Missing sRGB ICC profile in ' + file);
  }
}

async function main() {
  const [name, width, height, quality] = process.argv.slice(2);
  const raw = { width: Number(width), height: Number(height), channels: 3 };
  if (!name || !Number.isInteger(raw.width) || !Number.isInteger(raw.height) ||
      raw.width <= 0 || raw.height <= 0) {
    throw Error('Usage: node encode.cjs path-stem width height [quality]');
  }
  if (quality !== undefined && (!Number.isInteger(+quality) || +quality < 1 || +quality > 100)) {
    throw Error('Expected an integer WebP quality between 1 and 100.');
  }

  const src = fs.readFileSync(name + '.rgb');
  if (src.length !== raw.width * raw.height * raw.channels) {
    throw Error('Expected a complete raw RGB frame at the requested resolution.');
  }
  // The native renderer supplies display-referred RGB. Explicitly tag both
  // formats so wide-gamut screens can interpret the same colors consistently.
  const image = sharp(src, { raw }).withIccProfile('srgb', { attach: true });
  await image.clone().png({ compressionLevel: 6 }).toFile(name + '.png');
  await checkOutput(name + '.png', raw);
  if (quality === undefined) return;

  const result = await image.clone().webp({
    quality: +quality,
    effort: 5,
    smartSubsample: true
  }).toFile(name + '.webp');
  await checkOutput(name + '.webp', raw);
  console.log(name + '.webp', result.width + ' × ' + result.height, result.size + ' bytes');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
