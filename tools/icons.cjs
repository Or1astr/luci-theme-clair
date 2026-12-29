// SPDX-License-Identifier: Apache-2.0
// Optional artwork export. Both package builders use the checked-in PNGs.
'use strict';
const fs = require('node:fs'), path = require('node:path'), sharp = require('sharp');
const dir = path.resolve(__dirname, '../htdocs/luci-static/clair');
const mark = fs.readFileSync(path.join(dir, 'mark.svg'), 'utf8');
// iOS masks the whole square itself. Keep the background opaque to its edges.
const full = mark.replace(/<path fill="url\(#sky\)"[^>]*\/>/, '<rect width="64" height="64" fill="url(#sky)"/>');
if (full === mark) throw new Error('Missing icon background');
async function exportIcon(svg, name, size) {
    await sharp(Buffer.from(svg), { density: 576 }).resize(size, size)
        .png({ compressionLevel: 9 }).toFile(path.join(dir, name + '.png'));
}
Promise.all([exportIcon(mark,'icon-16',16),exportIcon(mark,'icon-32',32),
    exportIcon(full,'touch-icon',180)]).catch(e => { console.error(e); process.exitCode=1 });
