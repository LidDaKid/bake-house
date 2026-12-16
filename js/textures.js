// procedural canvas textures
const TX = (() => {
  // ---- value noise ----
  const P = new Uint8Array(512);
  (() => { const p = []; for (let i = 0; i < 256; i++) p[i] = i;
    let s = 1337; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 512; i++) P[i] = p[i & 255]; })();
  const fade = t => t * t * (3 - 2 * t);
  function vn(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const X = xi & 255, Y = yi & 255;
    const a = P[P[X] + Y] / 255, b = P[P[X + 1] + Y] / 255, c = P[P[X] + Y + 1] / 255, d = P[P[X + 1] + Y + 1] / 255;
    const u = fade(xf), v = fade(yf);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm(x, y, oct = 4) { let s = 0, a = .5, f = 1, n = 0;
    for (let i = 0; i < oct; i++) { s += vn(x * f, y * f) * a; n += a; a *= .5; f *= 2; } return s / n; }

  function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, srgb = true, rep) {
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
    return t;
  }
  const hex = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const clamp = (v, a = 0, b = 255) => v < a ? a : v > b ? b : v;

  function pixels(w, h, fn) {
    const c = cv(w, h), g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [r, gg, b] = fn(x, y); const i = (y * w + x) * 4;
      d[i] = clamp(r); d[i + 1] = clamp(gg); d[i + 2] = clamp(b); d[i + 3] = 255;
    }
    g.putImageData(id, 0, 0); return c;
  }

  // ---- wood floor planks ----
  function woodFloor() {
    const W = 1024, H = 1024, rows = 8, ph = H / rows;
    const tones = [[122, 78, 48], [138, 90, 55], [110, 70, 44], [131, 86, 52], [118, 74, 46]];
    const off = []; for (let r = 0; r < rows; r++) off.push(((r * 377) % 1000) / 1000 * W);
    const c = pixels(W, H, (x, y) => {
      const r = Math.floor(y / ph), yy = y - r * ph;
      const xx = (x + off[r]) % W; const seg = Math.floor(xx / (W / 2));
      const t = tones[(r * 3 + seg * 2) % tones.length];
      const grain = fbm(xx * .004, (y) * .09 + r * 10, 4);
      const ring = Math.sin((grain * 18 + xx * .002) * 3.1) * .5 + .5;
      let k = .82 + grain * .3 + ring * .08;
      if (yy < 2 || (xx % (W / 2)) < 2) k *= .55;
      return [t[0] * k, t[1] * k, t[2] * k];
    });
    return tex(c, true, [3, 3]);
  }

  // ---- white marble ----
  function marble() {
    const W = 1024, H = 512;
    const c = pixels(W, H, (x, y) => {
      const n = fbm(x * .006, y * .006, 5);
      const v = Math.abs(Math.sin((x * .004 + y * .002 + n * 5.5) * 3.0));
      const vein = Math.pow(1 - v, 14) * .5 + Math.pow(1 - Math.abs(Math.sin((x * .011 - y * .007 + n * 7) * 2)), 30) * .25;
      const base = 238 + (fbm(x * .03, y * .03, 3) - .5) * 14;
      return [base - vein * 120, base - vein * 118, base - vein * 112 + 2];
    });
    return tex(c, true, [2, 1]);
  }

  // ---- subway tiles ----
  function tiles(bg = [30, 26, 30], grout = [205, 196, 192]) {
    const W = 512, H = 512, tw = 128, th = 64;
    const c = cv(W, H), g = c.getContext('2d');
    g.fillStyle = `rgb(${grout})`; g.fillRect(0, 0, W, H);
    for (let r = 0; r < H / th; r++) for (let i = -1; i < W / tw + 1; i++) {
      const x = i * tw + (r % 2 ? tw / 2 : 0), y = r * th;
      const k = .9 + Math.random() * .2;
      const grd = g.createLinearGradient(x, y, x, y + th);
      grd.addColorStop(0, `rgb(${bg.map(v => v * k + 22)})`);
      grd.addColorStop(.15, `rgb(${bg.map(v => v * k)})`);
      grd.addColorStop(1, `rgb(${bg.map(v => v * k * .85)})`);
      g.fillStyle = grd; g.beginPath(); g.roundRect ? g.roundRect(x + 3, y + 3, tw - 6, th - 6, 6) : g.rect(x + 3, y + 3, tw - 6, th - 6); g.fill();
    }
    return tex(c, true, [6, 2]);
  }

  // ---- plaster wall ----
  function wall(col = [236, 226, 220]) {
    const c = pixels(512, 512, (x, y) => { const n = fbm(x * .02, y * .02, 4) - .5; return col.map(v => v + n * 16); });
    return tex(c, true, [4, 2]);
  }

  // ---- cabinet paint ----
  function paint(col) {
    const c = pixels(256, 256, (x, y) => { const n = fbm(x * .05, y * .4, 3) - .5; return col.map(v => v + n * 8); });
    return tex(c, true);
  }

  // ---- bump: lumpy / cracks ----
  function lumps(scale = .05, cracks = 0) {
    const S = 256;
    const c = pixels(S, S, (x, y) => {
      let n = fbm(x * scale, y * scale, 5);
      if (cracks) { const r = Math.abs(fbm(x * .03 + 9, y * .03, 3) - .5); n -= Math.max(0, .04 - r) * cracks * 20; }
      const v = n * 255; return [v, v, v];
    });
    const t = tex(c, false); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }

  // ---- speckle color (for doughs) ----
  function speckle(base = [255, 255, 255], amt = 30, dots = null) {
    const S = 256;
    const c = pixels(S, S, (x, y) => { const n = fbm(x * .06, y * .06, 4) - .5; return base.map(v => v + n * amt); });
    if (dots) { const g = c.getContext('2d'); g.fillStyle = dots;
      for (let i = 0; i < 250; i++) { g.globalAlpha = .3 + Math.random() * .5; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, .6 + Math.random() * 1.4, 0, 7); g.fill(); } }
    const t = tex(c, true); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }

  // ---- parchment ----
  function parchment() {
    const c = pixels(256, 256, (x, y) => { const n = fbm(x * .03, y * .03, 4) - .5; return [236 + n * 20, 224 + n * 20, 200 + n * 16]; });
    return tex(c, true);
  }

  // ---- checked towel ----
  function towel(a = '#7a1f2e', b = '#fff7f2') {
    const c = cv(256, 256), g = c.getContext('2d');
    g.fillStyle = b; g.fillRect(0, 0, 256, 256);
    g.globalAlpha = .55; g.fillStyle = a;
    for (let i = 0; i < 8; i++) { g.fillRect(i * 32, 0, 16, 256); g.fillRect(0, i * 32, 256, 16); }
    g.globalAlpha = .12; g.fillStyle = '#000';
    for (let y = 0; y < 256; y += 2) g.fillRect(0, y, 256, 1);
    return tex(c, true, [2, 2]);
  }

  // ---- package labels ----
  function label(o) {
    const W = o.w || 256, H = o.h || 256, c = cv(W, H), g = c.getContext('2d');
    g.fillStyle = o.bg; g.fillRect(0, 0, W, H);
    if (o.band) { g.fillStyle = o.band; g.fillRect(0, H * .28, W, H * .44); }
    if (o.stripe) { g.fillStyle = o.stripe; g.fillRect(0, H * .08, W, H * .06); g.fillRect(0, H * .86, W, H * .06); }
    g.fillStyle = o.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const lines = o.text.split('\n');
    let fs = o.size || 48; g.font = `700 ${fs}px Fredoka, Arial`;
    const maxW = Math.max(...lines.map(l => g.measureText(l).width));
    if (maxW > W * .88) { fs = fs * W * .88 / maxW; g.font = `700 ${fs}px Fredoka, Arial`; }
    lines.forEach((l, i) => g.fillText(l, W / 2, H / 2 + (i - (lines.length - 1) / 2) * fs * 1.05));
    if (o.sub) { g.font = `500 ${fs * .42}px Fredoka, Arial`; g.globalAlpha = .8; g.fillText(o.sub, W / 2, H * .8); g.globalAlpha = 1; }
    // wear
    const id = g.getImageData(0, 0, W, H), d = id.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, n = (fbm(x * .05, y * .05, 3) - .5) * 14;
      d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(id, 0, 0);
    return tex(c, true);
  }

  // ---- night window w/ snow ----
  function nightSky() {
    const W = 512, H = 512, c = cv(W, H), g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, '#0e1430'); grd.addColorStop(.7, '#2a2c55'); grd.addColorStop(1, '#5a5578');
    g.fillStyle = grd; g.fillRect(0, 0, W, H);
    // distant snowy roofs + trees
    g.fillStyle = '#e8ecf6';
    g.beginPath(); g.moveTo(0, H); for (let x = 0; x <= W; x += 8) g.lineTo(x, H * .82 + Math.sin(x * .02) * 10 + fbm(x * .02, 1) * 20); g.lineTo(W, H); g.fill();
    g.fillStyle = '#1a2236';
    for (let i = 0; i < 7; i++) { const x = 30 + i * 75 + Math.sin(i * 7) * 20, hh = 60 + (i % 3) * 30, y = H * .84;
      g.beginPath(); g.moveTo(x, y - hh); g.lineTo(x - hh * .3, y); g.lineTo(x + hh * .3, y); g.fill(); }
    // lit house window
    g.fillStyle = '#ffd27a'; g.fillRect(380, H * .74, 16, 14); g.fillRect(400, H * .74, 16, 14);
    // stars
    g.fillStyle = '#fff'; for (let i = 0; i < 60; i++) { g.globalAlpha = Math.random() * .8; g.fillRect(Math.random() * W, Math.random() * H * .6, 1.5, 1.5); }
    g.globalAlpha = 1;
    return tex(c, true);
  }

  // ---- baked-goods mottle (multiplies the food color) ----
  let _mot = null;
  function mottle() {
    if (_mot) return _mot;
    const S = 256;
    const c = pixels(S, S, (x, y) => {
      const n = fbm(x * .045, y * .045, 4), n2 = fbm(x * .16 + 50, y * .16, 2);
      const v = 232 + (n - .5) * 70 + (n2 - .5) * 34;
      return [v + 6, v + 2, v - 2];
    });
    const g = c.getContext('2d');
    for (let i = 0; i < 220; i++) { g.fillStyle = `rgba(255,252,244,${.25 + Math.random() * .45})`; g.beginPath(); g.arc(Math.random() * S, Math.random() * S, .5 + Math.random() * 1.3, 0, 7); g.fill(); }
    for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(90,60,40,${.08 + Math.random() * .1})`; g.lineWidth = .8; g.beginPath();
      let x = Math.random() * S, y = Math.random() * S; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (Math.random() - .5) * 22; y += (Math.random() - .5) * 22; g.lineTo(x, y); } g.stroke(); }
    _mot = tex(c); _mot.wrapS = _mot.wrapT = THREE.RepeatWrapping; return _mot;
  }
  let _pan = null;
  function pancakeLace() {
    if (_pan) return _pan;
    const S = 256, c = cv(S, S), g = c.getContext('2d');
    g.fillStyle = '#fffaf2'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 320; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * 112, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, rad = 3 + Math.random() * 13;
      const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, `rgba(120,70,30,${.06 + Math.random() * .14})`); gr.addColorStop(1, 'rgba(120,70,30,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
    }
    const rim = g.createRadialGradient(128, 128, 96, 128, 128, 128); rim.addColorStop(0, 'rgba(255,250,240,0)'); rim.addColorStop(1, 'rgba(255,250,240,.75)');
    g.fillStyle = rim; g.fillRect(0, 0, S, S);
    _pan = tex(c); return _pan;
  }
  // mottle + colored bits (sprinkles, berries, chips) for batters
  function spots(cols, n, w, h, round) {
    const S = 256, c = cv(S, S), g = c.getContext('2d');
    g.drawImage(mottle().image, 0, 0);
    for (let i = 0; i < n; i++) { g.save(); g.translate(Math.random() * S, Math.random() * S); g.rotate(Math.random() * 6.3);
      g.fillStyle = cols[i % cols.length]; if (round) { g.beginPath(); g.ellipse(0, 0, w * (0.7 + Math.random() * .6), h * (0.7 + Math.random() * .6), 0, 0, 7); g.fill(); } else g.fillRect(-w / 2, -h / 2, w, h); g.restore(); }
    const t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }

  // ---- inside-of-cake/bread crumb ----
  let _crumb = null;
  function crumb() {
    if (_crumb) return _crumb;
    const S = 256;
    const c = pixels(S, S, (x, y) => { const n = fbm(x * .05, y * .05, 3) - .5; const v = 248 + n * 14; return [v, v - 4, v - 12]; });
    const g = c.getContext('2d');
    for (let i = 0; i < 900; i++) { const r = Math.random() < .93 ? .6 + Math.random() * 1.8 : 2.5 + Math.random() * 3.5;
      g.fillStyle = `rgba(150,115,70,${.2 + Math.random() * .35})`; g.beginPath(); g.ellipse(Math.random() * S, Math.random() * S, r, r * (.5 + Math.random() * .6), Math.random() * 3, 0, 7); g.fill(); }
    _crumb = tex(c); _crumb.wrapS = _crumb.wrapT = THREE.RepeatWrapping; return _crumb;
  }

  // ---- waffle grid / bacon stripes ----
  let _waf = null, _bac = null;
  function waffleTex() { if (_waf) return _waf; const c = cv(128, 128), g = c.getContext('2d'); g.drawImage(mottle().image, 0, 0, 128, 128);
    g.fillStyle = 'rgba(120,80,40,.45)'; for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) g.fillRect(6 + i * 24, 6 + j * 24, 18, 18); return _waf = tex(c); }
  function baconTex() { if (_bac) return _bac; const c = cv(128, 64), g = c.getContext('2d'); g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 64);
    [8, 26, 44].forEach(y => { g.fillStyle = 'rgba(255,235,225,1)'; g.fillRect(0, y, 128, 7); }); g.fillStyle = 'rgba(180,60,50,.55)'; [0, 16, 34, 52].forEach(y => g.fillRect(0, y, 128, 8)); return _bac = tex(c); }
  // ---- cheesecake cracks ----
  let _cr = null;
  function cracks() {
    if (_cr) return _cr;
    const S = 256, c = cv(S, S), g = c.getContext('2d'); g.drawImage(mottle().image, 0, 0);
    g.strokeStyle = 'rgba(120,85,50,.75)'; g.lineWidth = 2.2; g.lineCap = 'round';
    for (let k = 0; k < 4; k++) { g.beginPath(); let x = 128, y = 128, a = k * 1.7 + Math.random(); g.moveTo(x, y);
      for (let i = 0; i < 9; i++) { a += (Math.random() - .5) * .9; x += Math.cos(a) * 13; y += Math.sin(a) * 13; g.lineTo(x, y); } g.stroke(); }
    _cr = tex(c); return _cr;
  }
  // ---- pie top crust with vent slits ----
  function slits() {
    const S = 256, c = cv(S, S), g = c.getContext('2d'); g.drawImage(mottle().image, 0, 0);
    g.fillStyle = 'rgba(90,50,25,.85)';
    for (let i = 0; i < 5; i++) { g.save(); g.translate(128, 128); g.rotate(i * Math.PI * 2 / 5); g.beginPath(); g.ellipse(0, -48, 4, 22, 0, 0, 7); g.fill(); g.restore(); }
    return tex(c);
  }

  // ---- pastel unicorn swirl ----
  let _uni = null;
  function pastelSwirl() {
    if (_uni) return _uni;
    const cols = [[247, 172, 205], [200, 172, 245], [164, 212, 246]];
    const c = pixels(256, 256, (x, y) => {
      const v = fbm(x * .018, y * .018, 3) * 5 + (x + y) * .006 + Math.sin(fbm(x * .03 + 9, y * .03, 2) * 9) * .3;
      const f = ((v % 3) + 3) % 3, i = Math.floor(f), t = f - i, a = cols[i], b = cols[(i + 1) % 3];
      const k = t > .82 ? (t - .82) / .18 : 0, n = 1 + (fbm(x * .1, y * .1, 2) - .5) * .12;
      return [0, 1, 2].map(j => (a[j] + (b[j] - a[j]) * k) * n);
    });
    _uni = tex(c); _uni.wrapS = _uni.wrapT = THREE.RepeatWrapping; return _uni;
  }

  // ---- canvas for cookie decoration top ----
  function blank(w, h, col) { const c = cv(w, h), g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, w, h); return c; }

  return { waffleTex, baconTex, cracks, slits, crumb, pastelSwirl, mottle, pancakeLace, spots, fbm, vn, cv, tex, woodFloor, marble, tiles, wall, paint, lumps, speckle, parchment, towel, label, nightSky, blank, hex };
})();
