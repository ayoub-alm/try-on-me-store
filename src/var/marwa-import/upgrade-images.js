#!/usr/bin/env node
/**
 * Replaces the 466x700 pictures in ./gallery with marwa.com's original files (about 770x1150),
 * same file names. Then run (in the container) apply-hd-images.php to copy them into pub/media.
 *
 *   CONCURRENCY=2 DELAY_MS=300 node var/marwa-import/upgrade-images.js
 * Resumable: files already upgraded are listed in gallery-hd.json.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'gallery');
const DONE = path.join(__dirname, 'gallery-hd.json');
const CONCURRENCY = Math.max(1, +(process.env.CONCURRENCY || 2));
const DELAY_MS = Math.max(0, +(process.env.DELAY_MS || 300));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const done = fs.existsSync(DONE) ? JSON.parse(fs.readFileSync(DONE, 'utf8')) : {};

function jpegSize(buf) {
    let i = 2;
    while (i < buf.length - 9) {
        if (buf[i] !== 0xFF) { i++; continue; }
        const m = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) {
            return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
        }
        i += 2 + len;
    }
    return null;
}

async function upgrade(file) {
    const url = `https://www.marwa.com/media/catalog/product/${file[0]}/${file[1]}/${file}`;
    for (let attempt = 1; attempt <= 3; attempt++) {
        const res = await fetch(url, { headers: { 'User-Agent': UA } });
        if (res.status === 404) { return 'missing'; }
        if (res.ok) {
            const buf = Buffer.from(await res.arrayBuffer());
            const now = jpegSize(fs.readFileSync(path.join(DIR, file))) || [0, 0];
            const hd = /\.jpe?g$/i.test(file) ? jpegSize(buf) : [Infinity, Infinity];
            if (hd && hd[0] > now[0]) {
                fs.writeFileSync(path.join(DIR, file), buf);
                return 'upgraded';
            }
            return 'kept';
        }
        await sleep(2000 * attempt);
    }
    throw new Error('HTTP error');
}

(async () => {
    const queue = fs.readdirSync(DIR).filter((f) => !done[f]);
    console.log(`to check: ${queue.length}`);
    const stats = {};
    let n = 0;
    async function runner() {
        while (queue.length) {
            const f = queue.shift();
            if (DELAY_MS) { await sleep(DELAY_MS); }
            try {
                const r = await upgrade(f);
                done[f] = r;
                stats[r] = (stats[r] || 0) + 1;
            } catch (e) {
                stats.failed = (stats.failed || 0) + 1;
            }
            if (++n % 100 === 0) {
                fs.writeFileSync(DONE, JSON.stringify(done));
                console.log(`  ${n} checked`, JSON.stringify(stats));
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, runner));
    fs.writeFileSync(DONE, JSON.stringify(done));
    console.log('finished', JSON.stringify(stats));
})();
