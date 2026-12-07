#!/usr/bin/env node
/**
 * Scrape the product pages of marwa.com listed in products.json (field "source") and save,
 * for every product: colours (label + hex), sizes (with stock), the gallery of every colour,
 * the "Détails" text and the "Matières" text. Images are downloaded into ./gallery.
 *
 *   node var/marwa-import/scrape-details.js            # everything (resumes: done SKUs are skipped)
 *   ONLY_SKUS=M948H27,R5513H27 node scrape-details.js   # a few products
 *
 * Output: details.json  { "<our sku>": { colors:[...], sizes:[...], combos:{...}, description, materials } }
 * Then run import-variants.php inside the container.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DIR = __dirname;
const OUT = path.join(DIR, 'details.json');
const IMG_DIR = path.join(DIR, 'gallery');
// marwa.com answers 503 when hit too fast: lower these if many products fail (they are retried on the next run)
const CONCURRENCY = Math.max(1, +(process.env.CONCURRENCY || 4));
const DELAY_MS = Math.max(0, +(process.env.DELAY_MS || 0));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

fs.mkdirSync(IMG_DIR, { recursive: true });
const products = JSON.parse(fs.readFileSync(path.join(DIR, 'products.json'), 'utf8'));
const details = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : {};
const only = (process.env.ONLY_SKUS || '').split(',').filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url, asBuffer, tries = 3) {
    for (let i = 1; i <= tries; i++) {
        try {
            const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9' }, redirect: 'follow' });
            if (res.status === 404) { return null; }
            if (!res.ok) { throw new Error('HTTP ' + res.status); }
            // (503 = rate limited: the retry below waits longer each time)
            return asBuffer ? Buffer.from(await res.arrayBuffer()) : await res.text();
        } catch (e) {
            if (i === tries) { throw e; }
            await sleep(2000 * i);
        }
    }
    return null;
}

/** JSON object that follows `key` in the page (balanced braces, strings respected). */
function grabObject(html, key, from = 0) {
    const at = html.indexOf(key, from);
    if (at < 0) { return null; }
    const start = html.indexOf('{', at + key.length);
    if (start < 0) { return null; }
    let depth = 0, inStr = false, esc = false;
    for (let j = start; j < html.length; j++) {
        const c = html[j];
        if (inStr) {
            if (esc) { esc = false; } else if (c === '\\') { esc = true; } else if (c === '"') { inStr = false; }
            continue;
        }
        if (c === '"') { inStr = true; } else if (c === '{') { depth++; } else if (c === '}') {
            depth--;
            if (!depth) {
                try { return JSON.parse(html.slice(start, j + 1)); } catch (e) { return null; }
            }
        }
    }
    return null;
}

/** inner HTML of the first element whose opening tag contains `marker` (div nesting aware). */
function innerHtml(html, marker) {
    const at = html.indexOf(marker);
    if (at < 0) { return ''; }
    const open = html.lastIndexOf('<', at);
    const tag = (html.slice(open + 1).match(/^([a-z0-9]+)/i) || [])[1] || 'div';
    const bodyStart = html.indexOf('>', at) + 1;
    const re = new RegExp('<(/?)' + tag + '\\b[^>]*>', 'gi');
    re.lastIndex = bodyStart;
    let depth = 1, m;
    while ((m = re.exec(html))) {
        depth += m[1] ? -1 : 1;
        if (!depth) { return html.slice(bodyStart, m.index); }
    }
    return '';
}

/** Keep simple, safe markup: p, strong, em, u, br, ul, li, h3; drop styles, scripts and attributes. */
function cleanHtml(html) {
    return html
        .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        .replace(/<(\/?)(p|strong|b|em|i|u|br|ul|ol|li|h3|h4)\b[^>]*>/gi, (m, slash, t) => {
            t = t.toLowerCase();
            if (t === 'b') { t = 'strong'; }
            if (t === 'i') { t = 'em'; }
            if (t === 'h4') { t = 'h3'; }
            return '<' + slash + t + '>';
        })
        .replace(/<(?!\/?(p|strong|em|u|br|ul|ol|li|h3)>)[^>]+>/gi, '')
        .replace(/(<br>\s*){2,}/g, '<br>')
        .replace(/<(strong|em|u|p|li)>\s*(<br>)?\s*<\/\1>/g, '')
        .replace(/[ \t\r\n]+/g, ' ')
        .replace(/>\s+</g, '><')
        .trim();
}

function decode(s) {
    return String(s || '').replace(/&amp;/g, '&').replace(/&#039;|&#x27;/g, "'").replace(/&quot;/g, '"')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').trim();
}

/** marwa.com original file (about 770x1150) instead of its resized cache copy */
function imageUrl(img) {
    const url = img.full || img.img || img.thumb;
    return url ? url.replace(/\/cache\/[0-9a-f]{32}\//, '/') : url;
}

function parse(html) {
    const out = { colors: [], sizes: [], combos: {}, description: '', materials: '' };
    const config = grabObject(html, '"jsonConfig"');
    const swatch = grabObject(html, '"jsonSwatchConfig"') || {};
    let gallery = [];
    const g = grabObject(html, '"mage/gallery/gallery"');
    if (g && Array.isArray(g.data)) { gallery = g.data.map(imageUrl).filter(Boolean); }

    if (config && config.attributes) {
        const attrs = Object.values(config.attributes).sort((a, b) => (+a.position) - (+b.position));
        const colorAttr = attrs.find((a) => /clr|color|couleur/i.test(a.code));
        const sizeAttr = attrs.find((a) => /size|taille/i.test(a.code));
        const images = config.images || {};
        const productsOf = (opt) => (opt.products || []).map(String);

        if (colorAttr) {
            const sw = swatch[colorAttr.id] || {};
            colorAttr.options.forEach((opt) => {
                const pids = productsOf(opt);
                if (!pids.length) { return; }
                const withImg = pids.find((id) => images[id] && images[id].length);
                const imgs = withImg ? images[withImg].slice().sort((a, b) => (+a.position) - (+b.position)).map(imageUrl) : [];
                const s = sw[opt.id] || {};
                out.colors.push({
                    label: decode(opt.label),
                    hex: s.type === '1' && /^#[0-9a-f]{3,8}$/i.test(s.value || '') ? s.value : null,
                    images: imgs.length ? imgs : gallery,
                    products: pids,
                });
            });
        }
        if (sizeAttr) {
            const sw = swatch[sizeAttr.id] || {};
            // Sizes shown by marwa.com = the ones in its swatch config (same order as the attribute options)
            sizeAttr.options.forEach((opt) => {
                if (!sw[opt.id] && !productsOf(opt).length) { return; }
                out.sizes.push({ label: decode((sw[opt.id] && sw[opt.id].label) || opt.label), products: productsOf(opt) });
            });
        }
        // combos[color][size] = true when that variant exists and is in stock on marwa.com
        const colors = out.colors.length ? out.colors : [{ label: '', products: null }];
        colors.forEach((c) => {
            out.combos[c.label] = {};
            out.sizes.forEach((s) => {
                out.combos[c.label][s.label] = c.products === null ? s.products.length > 0
                    : s.products.some((id) => c.products.includes(id));
            });
        });
        out.colors.forEach((c) => delete c.products);
        out.sizes.forEach((s) => delete s.products);
    }
    if (!out.colors.length && gallery.length) {
        out.colors.push({ label: '', hex: null, images: gallery });
    }

    out.description = cleanHtml(innerHtml(html, 'itemprop="description"'));
    const mat = innerHtml(html, 'class="matiere-container"');
    out.materials = cleanHtml(mat);
    const crumbName = html.match(/<span class="base" data-ui-id="page-title-wrapper"[^>]*>([^<]+)</);
    if (crumbName) { out.name = decode(crumbName[1]); }
    return out;
}

async function download(url) {
    const file = path.basename(new URL(url).pathname).toLowerCase();
    const dest = path.join(IMG_DIR, file);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) { return file; }
    const buf = await fetchRetry(url, true);
    if (!buf) { return null; }
    fs.writeFileSync(dest, buf);
    return file;
}

async function work(p) {
    const html = await fetchRetry(p.source, false);
    if (!html) { return { error: '404' }; }
    const d = parse(html);
    for (const c of d.colors) {
        const files = [];
        for (const u of c.images) {
            try { const f = await download(u); if (f) { files.push(f); } } catch (e) { /* skip one image */ }
        }
        c.files = files;
        delete c.images;
    }
    return d;
}

(async () => {
    const queue = products.filter((p) => p.source && (only.length ? only.includes(p.sku) : !details[p.sku]));
    console.log(`to scrape: ${queue.length} (already done: ${Object.keys(details).length})`);
    let done = 0, failed = 0, last = Date.now();
    const save = () => fs.writeFileSync(OUT, JSON.stringify(details, null, 1));
    async function runner() {
        while (queue.length) {
            const p = queue.shift();
            if (DELAY_MS) { await sleep(DELAY_MS); }
            try {
                details[p.sku] = await work(p);
            } catch (e) {
                failed++;
                console.log('FAIL', p.sku, e.message);
            }
            done++;
            if (done % 20 === 0 || Date.now() - last > 30000) {
                save();
                last = Date.now();
                console.log(`  ${done} done, ${failed} failed, ${queue.length} left`);
            }
        }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, runner));
    save();
    console.log(`finished: ${done} scraped, ${failed} failed`);
})();
