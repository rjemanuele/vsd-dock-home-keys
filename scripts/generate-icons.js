'use strict';
// Generates plugin icons as PNG files using only Node.js built-ins.
// Output: com.rje.homekit.sdPlugin/static/{name}.png and {name}@2x.png

const zlib = require('zlib');
const fs   = require('fs');
const path = require('path');

// ── PNG encoder ───────────────────────────────────────────────────────────────

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c;
    }
    return t;
})();

function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function pngChunk(type, data) {
    const tb = Buffer.from(type);
    const db = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const lb = Buffer.allocUnsafe(4); lb.writeUInt32BE(db.length);
    const cb = Buffer.allocUnsafe(4); cb.writeUInt32BE(crc32(Buffer.concat([tb, db])));
    return Buffer.concat([lb, tb, db, cb]);
}

function encodePNG(size, rgba) {
    const ihdr = Buffer.allocUnsafe(13);
    ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = ihdr[11] = ihdr[12] = 0; // 8-bit RGBA

    const rows = [];
    for (let y = 0; y < size; y++) {
        rows.push(0); // filter: None
        for (let x = 0; x < size * 4; x++) rows.push(rgba[y * size * 4 + x]);
    }

    return Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        pngChunk('IHDR', ihdr),
        pngChunk('IDAT', zlib.deflateSync(Buffer.from(rows), { level: 9 })),
        pngChunk('IEND', Buffer.alloc(0)),
    ]);
}

// ── Rasterizer ────────────────────────────────────────────────────────────────

class Canvas {
    constructor(size) {
        this.size = size;
        this.buf  = new Uint8Array(size * size * 4); // RGBA, all zero/transparent
    }

    _put(x, y, r, g, b, a) {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || x >= this.size || y < 0 || y >= this.size) return;
        const i  = (y * this.size + x) * 4;
        const sa = a / 255, da = this.buf[i + 3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa < 1e-6) return;
        this.buf[i]     = (r * sa + this.buf[i]     * da * (1 - sa)) / oa;
        this.buf[i + 1] = (g * sa + this.buf[i + 1] * da * (1 - sa)) / oa;
        this.buf[i + 2] = (b * sa + this.buf[i + 2] * da * (1 - sa)) / oa;
        this.buf[i + 3] = oa * 255;
    }

    background(r, g, b) {
        for (let i = 0; i < this.size * this.size; i++) {
            this.buf[i*4]=r; this.buf[i*4+1]=g; this.buf[i*4+2]=b; this.buf[i*4+3]=255;
        }
        return this;
    }

    disc(cx, cy, radius, [r, g, b], a = 255) {
        for (let y = Math.floor(cy-radius)-1; y <= Math.ceil(cy+radius)+1; y++)
        for (let x = Math.floor(cx-radius)-1; x <= Math.ceil(cx+radius)+1; x++) {
            const alpha = Math.min(1, Math.max(0, radius - Math.hypot(x-cx, y-cy) + 0.5));
            if (alpha > 0) this._put(x, y, r, g, b, a * alpha);
        }
        return this;
    }

    ring(cx, cy, radius, thick, [r, g, b], a = 255) {
        const inner = radius - thick;
        for (let y = Math.floor(cy-radius)-1; y <= Math.ceil(cy+radius)+1; y++)
        for (let x = Math.floor(cx-radius)-1; x <= Math.ceil(cx+radius)+1; x++) {
            const d = Math.hypot(x-cx, y-cy);
            const alpha = Math.min(
                Math.min(1, Math.max(0, radius - d + 0.5)),
                Math.min(1, Math.max(0, d - inner + 0.5))
            );
            if (alpha > 0) this._put(x, y, r, g, b, a * alpha);
        }
        return this;
    }

    fillRect(x1, y1, x2, y2, [r, g, b], a = 255) {
        for (let y = Math.ceil(y1); y <= Math.floor(y2); y++)
        for (let x = Math.ceil(x1); x <= Math.floor(x2); x++)
            this._put(x, y, r, g, b, a);
        return this;
    }

    roundRect(x1, y1, x2, y2, rad, color, a = 255) {
        this.fillRect(x1 + rad, y1, x2 - rad, y2, color, a);
        this.fillRect(x1, y1 + rad, x2, y2 - rad, color, a);
        this.disc(x1 + rad, y1 + rad, rad, color, a);
        this.disc(x2 - rad, y1 + rad, rad, color, a);
        this.disc(x1 + rad, y2 - rad, rad, color, a);
        this.disc(x2 - rad, y2 - rad, rad, color, a);
        return this;
    }

    line(x1, y1, x2, y2, thick, color, a = 255) {
        const steps = Math.ceil(Math.hypot(x2-x1, y2-y1) * 2) + 1;
        for (let i = 0; i <= steps; i++) {
            const t = i / steps;
            this.disc(x1 + (x2-x1)*t, y1 + (y2-y1)*t, thick/2, color, a);
        }
        return this;
    }

    // Filled convex polygon (scanline)
    fillPoly(pts, color, a = 255) {
        const [r, g, b] = color;
        let minY = Infinity, maxY = -Infinity;
        for (const [, y] of pts) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
        for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
            const xs = [];
            for (let i = 0; i < pts.length; i++) {
                const [x1, y1] = pts[i], [x2, y2] = pts[(i+1) % pts.length];
                if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y))
                    xs.push(x1 + (y - y1) * (x2 - x1) / (y2 - y1));
            }
            xs.sort((a, b) => a - b);
            for (let k = 0; k < xs.length - 1; k += 2)
                for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k+1]); x++)
                    this._put(x, y, r, g, b, a);
        }
        return this;
    }

    // Polygon outline
    strokePoly(pts, thick, color, a = 255) {
        for (let i = 0; i < pts.length; i++) {
            const [x1, y1] = pts[i], [x2, y2] = pts[(i+1) % pts.length];
            this.line(x1, y1, x2, y2, thick, color, a);
        }
        return this;
    }

    png() { return encodePNG(this.size, this.buf); }
}

// ── Icon renderers ────────────────────────────────────────────────────────────

const BG = [0x14, 0x14, 0x14];

function garageDoor(size) {
    const c  = new Canvas(size).background(...BG);
    const k  = size / 72;
    const cx = size / 2;
    const fg = [0xfa, 0x5c, 0x00]; // orange
    const dm = [0x60, 0x2a, 0x00]; // dim orange

    // House pentagon
    const house = [
        [cx,          6  * k],
        [size - 8*k,  22 * k],
        [size - 8*k,  64 * k],
        [8*k,         64 * k],
        [8*k,         22 * k],
    ];
    c.fillPoly(house, dm, 100);
    c.strokePoly(house, 2*k, fg, 220);

    // Door panel lines (4 rows)
    const dl = 10*k, dr = size-10*k, dt = 24*k, db = 62*k;
    const ph = (db - dt) / 4;
    for (let i = 1; i < 4; i++) {
        const y = dt + ph * i;
        c.line(dl, y, dr, y, 1.5*k, fg, 150);
    }

    // Handle
    c.disc(cx, dt + ph * 3.5, 2.5*k, fg, 210);

    return c.png();
}

function lightBulb(size) {
    const c  = new Canvas(size).background(...BG);
    const k  = size / 72;
    const cx = size / 2;
    const fg = [0xff, 0xd0, 0x00]; // gold
    const dm = [0x70, 0x58, 0x00]; // dim gold

    // Outer glow
    c.disc(cx, 28*k, 26*k, dm, 35);
    c.disc(cx, 28*k, 22*k, dm, 50);

    // Bulb body
    c.disc(cx, 27*k, 19*k, fg, 230);

    // Neck trapezoid
    c.fillPoly([
        [cx - 14*k, 41*k],
        [cx + 14*k, 41*k],
        [cx +  8*k, 47*k],
        [cx -  8*k, 47*k],
    ], fg, 230);

    // Screw thread stripes
    for (let i = 0; i < 3; i++) {
        const y = 47*k + i * 4.5*k;
        c.line(cx - 8*k, y, cx + 8*k, y, 2*k, fg, 220);
        c.line(cx - 8*k, y + 2.5*k, cx + 8*k, y + 2.5*k, 1.5*k, BG, 180);
    }

    // Highlight gleam
    c.disc(cx - 6*k, 19*k, 4.5*k, [0xff, 0xff, 0xff], 90);
    c.disc(cx - 6*k, 19*k, 2.5*k, [0xff, 0xff, 0xff], 150);

    return c.png();
}

function fan(size) {
    const c  = new Canvas(size).background(...BG);
    const k  = size / 72;
    const cx = size / 2, cy = size / 2;
    const fg = [0x00, 0xb4, 0xd8]; // cyan
    const dm = [0x00, 0x44, 0x58]; // dim cyan

    // 4 blades, each rotated 90°
    for (let b = 0; b < 4; b++) {
        const ang = (b / 4) * Math.PI * 2 + Math.PI / 8;
        const blen = 22*k, bwid = 9*k, boff = 8*k;
        const local = [
            [ 0,     0     ],
            [ bwid,  boff  ],
            [ bwid * 0.5,  boff + blen ],
            [-bwid * 0.5,  boff + blen ],
            [-bwid,  boff  ],
        ];
        const pts = local.map(([x, y]) => [
            cx + x * Math.cos(ang) - y * Math.sin(ang),
            cy + x * Math.sin(ang) + y * Math.cos(ang),
        ]);
        c.fillPoly(pts, dm, 200);
        c.strokePoly(pts, 1.5*k, fg, 210);
    }

    // Hub
    c.disc(cx, cy, 9*k,  dm, 255);
    c.disc(cx, cy, 6*k,  fg, 255);
    c.disc(cx, cy, 3*k, BG, 255);

    return c.png();
}

function outlet(size) {
    const c  = new Canvas(size).background(...BG);
    const k  = size / 72;
    const cx = size / 2, cy = size / 2;
    const fg = [0x2e, 0xcc, 0x71]; // green
    const dm = [0x0e, 0x44, 0x28]; // dim green

    // Outlet plate
    c.roundRect(cx-22*k, cy-28*k, cx+22*k, cy+28*k, 5*k, dm, 255);
    c.ring(cx-17*k, cy-28*k+5*k, 5*k, 1.5*k, fg, 150);  // corner arcs approx via outline
    c.strokePoly([
        [cx-22*k, cy-23*k],
        [cx+22*k, cy-23*k],
        [cx+22*k, cy+23*k],
        [cx-22*k, cy+23*k],
    ], 1.5*k, fg, 160);

    // Left slot
    c.roundRect(cx-15*k, cy-16*k, cx-8*k, cy-4*k, 2*k, [0x14,0x14,0x14], 255);
    c.ring(cx-11.5*k, cy-10*k, 6.5*k, 1.5*k, fg, 180);  // slot outline

    // Right slot
    c.roundRect(cx+8*k, cy-16*k, cx+15*k, cy-4*k, 2*k, [0x14,0x14,0x14], 255);
    c.ring(cx+11.5*k, cy-10*k, 6.5*k, 1.5*k, fg, 180);

    // Ground hole
    c.disc(cx, cy+12*k, 5.5*k, [0x14,0x14,0x14], 255);
    c.ring(cx, cy+12*k, 5.5*k, 1.5*k, fg, 200);

    return c.png();
}

// Generic plugin/category icon: house silhouette on orange background
function homekitIcon(size) {
    const c  = new Canvas(size).background(0xfa, 0x5c, 0x00);
    const k  = size / 72;
    const cx = size / 2;
    const fg = [0xff, 0xff, 0xff];
    const dm = [0xc0, 0x40, 0x00];

    // House pentagon (filled white, slightly inset)
    const house = [
        [cx,          8  * k],
        [size - 10*k, 28 * k],
        [size - 10*k, 62 * k],
        [10*k,        62 * k],
        [10*k,        28 * k],
    ];
    c.fillPoly(house, fg, 230);
    // Door cutout
    c.roundRect(cx - 9*k, 40*k, cx + 9*k, 62*k, 3*k, [0xfa, 0x5c, 0x00], 255);
    // Window
    c.roundRect(cx - 8*k, 30*k, cx + 8*k, 40*k, 2*k, [0xfa, 0x5c, 0x00], 200);

    return c.png();
}

// ── Write files ───────────────────────────────────────────────────────────────

const icons = [
    { name: 'homekit-icon', fn: homekitIcon },
    { name: 'garage-icon',  fn: garageDoor  },
    { name: 'bulb-icon',    fn: lightBulb   },
    { name: 'fan-icon',     fn: fan         },
    { name: 'outlet-icon',  fn: outlet      },
];

const outDir = path.resolve(__dirname, '..', 'com.rje.homekit.sdPlugin', 'static');
fs.mkdirSync(outDir, { recursive: true });

for (const { name, fn } of icons) {
    fs.writeFileSync(path.join(outDir, `${name}.png`),    fn(72));
    fs.writeFileSync(path.join(outDir, `${name}@2x.png`), fn(144));
    console.log(`  ${name}.png  +  ${name}@2x.png`);
}
console.log('Done — icons written to com.rje.homekit.sdPlugin/static/');
