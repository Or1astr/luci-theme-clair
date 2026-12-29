// SPDX-License-Identifier: Apache-2.0
// Optional artwork export. Both package builders use the checked-in PNGs.
'use strict';
const fs = require('node:fs'), path = require('node:path'), sharp = require('sharp');
const dir = path.resolve(__dirname, '../htdocs/luci-static/clair');
const mark = fs.readFileSync(path.join(dir, 'mark.svg'), 'utf8');
// Leave the C's lens in place. iOS supplies its own outer mask and rim.
const square = mark.replace(' clip-path="url(#tile)"', '');
const full = square.replace(/<use id="rim" [^>]*\/>/, '');
if (square === mark || full === square) throw new Error('Missing icon outline or rim');
async function exportIcon(svg, name, size) {
    const icon = sharp(Buffer.from(svg), { density: 576 }).resize(size, size);
    if (svg === full) icon.removeAlpha();
    await icon.png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(path.join(dir, name + '.png'));
}
Promise.all([exportIcon(mark,'icon-16',16),exportIcon(mark,'icon-32',32),
    exportIcon(full,'touch-icon',180)]).catch(e => { console.error(e); process.exitCode=1 });
