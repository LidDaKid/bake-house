// baking physics, item meshes, judging
const SIM = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const ROOM = 70;

  // ---------- composition ----------
  // ratio of each structural group vs base recipe, normalized by flour (1 = matches)
  function composition(grams, base) {
    const A = groupsOf(grams), T = groupsOf(base.ing);
    const out = {};
    const tot = g => Object.values(g).reduce((a, b) => a + b, 0);
    const useF = T.flour > 0, nT = useF ? T.flour : tot(base.ing), nA = useF ? A.flour : tot(grams);
    for (const k in A) {
      if (k === 'flour') continue;
      const ta = T[k] / nT, aa = nA ? A[k] / nA : (A[k] ? 99 : 0);
      out[k] = ta > 0 ? aa / ta : (aa > 0 ? 2 : 1);
    }
    out.flour = useF ? (A.flour > 0 ? 1 : 0) : 1;
    return out;
  }

  // ---------- color ----------
  const C = s => new THREE.Color(s);
  const STOPS = [[0, null], [1, C('#b36a2b')], [1.8, C('#7e421b')], [2.6, C('#432310')], [3.6, C('#140d09')]];
  // browning as a multiplier on the dough color, so dark doughs only ever get darker
  const REF = C('#efdcb6');
  const FACT = STOPS.map(([b, c]) => [b, c ? new THREE.Color(Math.min(1, c.r / REF.r), Math.min(1, c.g / REF.g), Math.min(1, c.b / REF.b)) : new THREE.Color(1, 1, 1)]);
  const COAT_P = new THREE.Color('#f7f4ef'), COAT_C = new THREE.Color('#b07a48');
  function bakedColor(base, B, dark) {
    const c = base.clone();
    if (dark) { // chocolate stuff only shows burning
      const t = clamp((B - 1.8) / 1.8, 0, 1); return c.lerp(C('#140c08'), t);
    }
    if (B <= 0) return c;
    let f = FACT[FACT.length - 1][1].clone();
    for (let i = 1; i < FACT.length; i++) if (B <= FACT[i][0]) {
      const [b0, f0] = FACT[i - 1], [b1, f1] = FACT[i]; f = f0.clone().lerp(f1, (B - b0) / (b1 - b0)); break; }
    // very dark doughs brown less visibly
    const lum = (base.r + base.g + base.b) / 3, k = clamp(lum / 0.6, 0.35, 1);
    f.lerp(new THREE.Color(1, 1, 1), 1 - k);
    return c.multiply(f);
  }

  // ---------- calibration ----------
  function kRef(recipe) { return Math.log((recipe.oven - ROOM) / (recipe.oven - recipe.target)) / recipe.minutes; }
  function surfTemp(env, m) { return env - Math.max(0, env - 212) * m; }
  function brownRate(Ts) { return Ts > 230 ? Math.exp((Ts - 350) / 40) : 0; }
  function calibrate(recipe) {
    if (!recipe.oven) return {k: 0, cb: 0, dryRate: 0};
    // browning constant such that the reference bake gives recipe.brown
    const dryRate = 1 / (0.35 * recipe.minutes);
    let m = 1, B = 0; const dt = 0.02;
    for (let t = 0; t < recipe.minutes; t += dt) {
      m = Math.max(0, m - dt * dryRate * Math.max(0, recipe.oven - 212) / 140);
      B += brownRate(surfTemp(recipe.oven, m)) * dt;
    }
    return {k: kRef(recipe), cb: recipe.brown / B, dryRate};
  }

  // ---------- item update ----------
  // env = temperature around item (°F). dt in game minutes
  function update(it, dt, env, cal) {
    if (!it.pancake) {
      const k = cal.k * it.kf;
      it.Ti += k * (env - it.Ti) * dt;
      if (it.Ti > 212) it.Ti = Math.min(it.Ti, 212);
      if (env > 212) it.m = Math.max(0, it.m - dt * cal.dryRate * (env - 212) / 140);
      else it.m = Math.min(1, it.m + dt * 0.02);
      const Ts = surfTemp(env, it.m);
      it.B += cal.cb * it.hot * it.bb * brownRate(Ts) * dt;
      if (it.Ti >= it.target - 2 && env > 200) it.overT += dt * env / it.ovenRef;
      it.maxTi = Math.max(it.maxTi, it.Ti);
      if (env > 200) it.ovenTime += dt;
    }
  }

  // ---------- pancake ----------
  const PK = {k: 0.17, cb: 0.8};
  function updatePancake(p, dt, panT) {
    const k = PK.k * p.kf;
    p.Ti += k * (panT - p.Ti) * dt; if (p.Ti > 212) p.Ti = 212;
    const r = panT > 230 ? Math.exp((panT - 375) / 34) : 0;
    if (p.both) { p.side[0] += PK.cb * r * p.bb * dt; p.side[1] += PK.cb * r * p.bb * dt; } else p.side[p.down] += PK.cb * r * p.bb * dt;
    if (p.Ti >= p.target) p.overT += dt * panT / 375;
    p.cookT[p.down] += dt;
    p.maxTi = Math.max(p.maxTi, p.Ti);
  }

  // ---------- geometry helpers ----------
  const cookieGeos = [];
  function cookieGeo(i) {
    if (!cookieGeos.length) for (let v = 0; v < 4; v++) {
      const g = new THREE.SphereGeometry(1, 64, 34), p = g.attributes.position;
      for (let j = 0; j < p.count; j++) {
        const x = p.getX(j), y = p.getY(j), z = p.getZ(j);
        const n = TX.fbm(x * 2.2 + v * 7, z * 2.2 + y * 1.3 + v * 3, 4);
        const s = 0.88 + n * 0.26; let yy = y < 0 ? y * 0.35 : y; // flat bottom
        if (y > 0.15) { const cr = TX.fbm(x * 7 + v * 13, z * 7 - v * 5, 3), ridge = 1 - Math.abs(cr - .5) * 2; yy += (cr - .5) * 0.16 * y - Math.pow(Math.max(0, ridge - 0.82), 1) * 0.5 * y; }
        p.setXYZ(j, x * s, yy * (0.85 + n * .3), z * s);
      }
      const col = new Float32Array(p.count * 3);
      for (let j = 0; j < p.count; j++) { const y = p.getY(j), rh = Math.hypot(p.getX(j), p.getZ(j));
        let k = y > 0 ? 0.74 + 0.26 * Math.pow(Math.max(0, y), 0.6) + (TX.fbm(p.getX(j) * 6, p.getZ(j) * 6, 2) - .5) * .14 : 0.62;
        if (y > -0.05) { const rim = Math.min(1, Math.max(0, (rh - 0.72) / 0.3)); k *= 1 - 0.2 * rim * rim; }
        const cr = TX.fbm(p.getX(j) * 7 + v * 13, p.getZ(j) * 7 - v * 5, 3), crack = Math.max(0, 1 - Math.abs(cr - .5) * 2 - 0.82) * 4;
        if (y > 0.15) k *= 1 + crack * 0.18;
        col[j * 3] = k; col[j * 3 + 1] = k * 0.955; col[j * 3 + 2] = k * 0.9; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals(); cookieGeos.push(g);
    }
    return cookieGeos[i % cookieGeos.length];
  }

  // cutter shapes (cm)
  function cutterShape(kind) {
    const s = new THREE.Shape();
    if (kind === 'circle') { s.absarc(0, 0, 3.6, 0, Math.PI * 2, false); return s; }
    if (kind === 'star') {
      for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 1.9 : 4.3;
        i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      s.closePath(); return s;
    }
    if (kind === 'heart') {
      s.moveTo(0, -3.6); s.bezierCurveTo(-1.2, -2.6, -4.2, -0.6, -3.8, 1.4); s.bezierCurveTo(-3.4, 3.4, -0.8, 3.6, 0, 1.6);
      s.bezierCurveTo(0.8, 3.6, 3.4, 3.4, 3.8, 1.4); s.bezierCurveTo(4.2, -0.6, 1.2, -2.6, 0, -3.6); return s;
    }
    if (kind === 'unicorn') {
      const p = [[0.2, 5.4], [0.9, 2.9], [1.8, 3.8], [2.1, 2.5], [3.1, 2.1], [2.8, 1.2], [3.5, 0.5], [3.1, -0.4], [3.7, -1.2], [3.2, -2.1], [3.5, -3.4], [3.3, -3.8],
        [0.4, -3.8], [0.6, -1.6], [-0.4, -1.0], [-2.5, -0.9], [-3.1, -0.4], [-3.1, 0.4], [-2.4, 1.0], [-0.6, 2.2], [-0.2, 2.9]];
      s.moveTo(p[0][0], p[0][1]); p.slice(1).forEach(([x, y]) => s.lineTo(x, y)); s.closePath(); return s;
    }
    const fromPts = (p, smooth) => { const v = p.map(([x, y]) => new THREE.Vector2(x, y)); if (smooth) { v.push(v[0].clone()); s.setFromPoints(new THREE.SplineCurve(v).getPoints(140)); } else { s.setFromPoints(v); s.closePath(); } return s; };
    const polar = fn => { const p = []; for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2, r = fn(a); p.push([Math.cos(a) * r, Math.sin(a) * r]); } return fromPts(p); };
    const mirror = (half, smooth) => fromPts(half.concat(half.slice(1, -1).reverse().map(([x, y]) => [-x, y])), smooth);
    if (kind === 'flower') return polar(a => 3.0 + 1.0 * Math.pow(Math.abs(Math.cos(a * 2.5)), 0.7));
    if (kind === 'snowflake') return polar(a => 1.9 + 2.5 * Math.pow(Math.abs(Math.cos(a * 3)), 14) + 0.9 * Math.pow(Math.abs(Math.cos(a * 3 + Math.PI / 2 * 0)), 3) * 0.6 + 0.5 * Math.pow(Math.abs(Math.cos(a * 9)), 8));
    if (kind === 'handpie') { const p = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * Math.PI; p.push([Math.cos(a) * 4.4, Math.sin(a) * 4.4 - 1.6]); } return fromPts(p); }
    if (kind === 'croissant' || kind === 'moon') { const p = [], c = 2.2, rho = Math.hypot(4 * Math.cos(0.7) - c, 4 * Math.sin(0.7));
      for (let i = 0; i <= 60; i++) { const a = 0.7 + i / 60 * (Math.PI * 2 - 1.4); p.push([Math.cos(a) * 4, Math.sin(a) * 4]); }
      const a0 = Math.atan2(-4 * Math.sin(0.7), 4 * Math.cos(0.7) - c), a1 = Math.atan2(4 * Math.sin(0.7), 4 * Math.cos(0.7) - c) - Math.PI * 2;
      for (let i = 1; i < 40; i++) { const a = a0 + (a1 - a0) * i / 40; p.push([c + Math.cos(a) * rho, Math.sin(a) * rho]); } return fromPts(p); }
    if (kind === 'ornament') { const p = []; for (let i = 0; i <= 70; i++) { const a = (110 + i / 70 * 320) * Math.PI / 180; p.push([Math.cos(a) * 3.5, Math.sin(a) * 3.5 - 0.7]); }
      p.push([1.0, 3.1], [1.0, 3.8], [-1.0, 3.8], [-1.0, 3.1]); return fromPts(p); }
    if (kind === 'snowman') { const cs = [[0, -1.7, 2.7], [0, 2.3, 1.75]], p = [];
      cs.forEach(([cx, cy, r], ci) => { for (let i = 0; i < 90; i++) { const a = i / 90 * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; if (!cs.some(([ox, oy, orr], oi) => oi !== ci && Math.hypot(x - ox, y - oy) < orr)) p.push([x, y]); } });
      p.sort((u, v) => Math.atan2(u[1] + 0.2, u[0]) - Math.atan2(v[1] + 0.2, v[0])); return fromPts(p); }
    if (kind === 'candycane') { const W = 0.75, path = []; for (let i = 0; i <= 10; i++) path.push([0.9, -4.2 + i * 0.56]);
      for (let i = 1; i <= 24; i++) { const a = i / 24 * Math.PI; path.push([-0.65 + Math.cos(a) * 1.55, 1.4 + Math.sin(a) * 1.55]); } path.push([-2.2, 0.5]);
      const L = [], Rr = []; path.forEach((pt, i) => { const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        L.push([pt[0] - dy / l * W, pt[1] + dx / l * W]); Rr.push([pt[0] + dy / l * W, pt[1] - dx / l * W]); });
      return fromPts(L.concat(Rr.reverse())); }
    if (kind === 'stocking') return fromPts([[-1.3, 4.1], [1.5, 4.1], [1.5, -0.6], [2.6, -1.4], [3.4, -2.6], [2.9, -3.8], [0.6, -3.9], [-1.0, -2.8], [-1.4, -1.0]], true);
    if (kind === 'mitten') return fromPts([[-2.0, -3.9], [2.0, -3.9], [2.3, 0.4], [2.0, 2.8], [0.8, 3.9], [-0.7, 3.5], [-1.4, 2.2], [-1.7, 1.3], [-2.7, 1.8], [-3.5, 1.1], [-3.1, 0.1], [-2.2, -0.7]], true);
    if (kind === 'bell') return mirror([[0, 4.2], [0.9, 3.8], [1.5, 2.6], [1.8, 0.4], [2.5, -1.8], [3.6, -2.7], [3.6, -3.3], [0.8, -3.3], [0.7, -4.2], [0, -4.3]], true);
    if (kind === 'present') return fromPts([[-3, -3.5], [3, -3.5], [3, 1.5], [0.5, 1.5], [1.9, 3.3], [0.7, 3.8], [0, 2.1], [-0.7, 3.8], [-1.9, 3.3], [-0.5, 1.5], [-3, 1.5]]);
    if (kind === 'holly') return mirror([[0, 4.4], [1.0, 3.1], [2.2, 3.0], [1.6, 1.5], [2.6, 0.5], [1.8, -0.5], [2.4, -1.9], [1.2, -2.3], [0.7, -3.6], [0, -4.4]]);
    if (kind === 'house') return fromPts([[-3, -3.7], [3, -3.7], [3, 0.6], [3.7, 0.6], [0, 4.2], [-3.7, 0.6], [-3, 0.6]]);
    if (kind === 'reindeer') return mirror([[0, 1.6], [0.7, 1.9], [1.2, 3.0], [1.0, 4.0], [1.6, 3.6], [1.9, 4.4], [2.3, 3.4], [1.9, 2.3], [2.6, 2.0], [1.6, 1.1], [1.4, -0.6], [1.0, -2.6], [0.6, -3.6], [0, -3.8]], true);
    if (kind === 'angel') return mirror([[0, 4.4], [0.9, 4.0], [1.0, 3.0], [0.6, 2.2], [2.6, 3.2], [3.6, 2.4], [3.0, 0.4], [1.4, 0.6], [2.2, -3.8], [0, -3.8]], true);
    if (kind === 'gift_tag') return fromPts([[-3.4, -2.4], [2.0, -2.4], [3.6, 0], [2.0, 2.4], [-3.4, 2.4]]);
    if (kind === 'butterfly') return polar(a => 1.6 + 2.6 * Math.pow(Math.abs(Math.sin(a * 2 + Math.PI / 2 * 0)), 0.9) * (Math.abs(Math.cos(a)) * 0.8 + 0.2) + 0.4);
    if (kind === 'cat') return mirror([[0, 2.2], [1.0, 2.4], [2.2, 4.0], [2.6, 1.8], [3.0, 0.2], [2.6, -1.8], [1.6, -3.4], [0, -3.8]], true);
    const arcBand = (R1, R2, a0, a1, cy) => { const p = []; for (let i = 0; i <= 48; i++) { const a = a0 + (a1 - a0) * i / 48; p.push([Math.cos(a) * R1, cy + Math.sin(a) * R1]); } for (let i = 48; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 48; p.push([Math.cos(a) * R2, cy + Math.sin(a) * R2]); } return fromPts(p); };
    if (kind === 'turkey') { const p = []; for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2, top = Math.sin(a) > -0.15, r = top ? 3.3 + 0.7 * Math.pow(Math.abs(Math.cos(a * 4.5)), 0.6) : 2.3; p.push([Math.cos(a) * r, Math.sin(a) * r - 0.3]); } return fromPts(p); }
    if (kind === 'leaf') { const p = polar(a => { const x = a - Math.PI / 2; return 2.4 + 1.7 * Math.pow(Math.abs(Math.cos(2.5 * x)), 2.2) + 0.35 * Math.pow(Math.abs(Math.cos(12.5 * x)), 4); }); return p; }
    if (kind === 'acorn') return mirror([[0, 4.4], [0.45, 4.4], [0.5, 3.6], [2.2, 3.2], [3.2, 2.2], [3.2, 1.3], [2.6, 1.0], [2.5, -1.0], [1.7, -2.8], [0, -4.2]], true);
    if (kind === 'pieslice') { const p = [[0, -4.2]]; for (let i = 0; i <= 30; i++) { const a = 1.18 + (Math.PI - 2.36) * i / 30, r = 7.6 + 0.25 * Math.abs(Math.sin(i * 0.9)); p.push([Math.cos(a) * r, -4.2 + Math.sin(a) * r]); } return fromPts(p); }
    if (kind === 'pilgrimhat') return fromPts([[-4.2, -2.6], [4.2, -2.6], [4.2, -1.6], [2.4, -1.5], [2.0, 3.4], [-2.0, 3.4], [-2.4, -1.5], [-4.2, -1.6]]);
    if (kind === 'corn') return mirror([[0, 4.4], [1.3, 3.8], [1.8, 1.5], [1.8, -1.5], [2.8, -2.0], [2.4, -3.6], [1.0, -3.0], [0, -4.2]], true);
    if (kind === 'egg') return mirror([[0, 4.3], [1.8, 3.6], [2.9, 1.4], [3.1, -1.0], [2.5, -3.0], [1.3, -3.9], [0, -4.1]], true);
    if (kind === 'bunny') return mirror([[0, 1.7], [0.45, 2.2], [0.6, 4.1], [1.2, 4.6], [1.8, 4.0], [1.7, 2.0], [2.6, 0.8], [2.7, -0.8], [2.0, -2.4], [0.9, -2.9], [0, -3.0]], true);
    if (kind === 'chick') { const p = []; for (let i = 0; i < 120; i++) { const a = i / 120 * Math.PI * 2; let x = Math.cos(a) * 3.0, y = Math.sin(a) * 3.3 - 0.6; if (y > 1.6) { x *= 0.8; y = 1.6 + (y - 1.6) * 1.5; } p.push([x, y]); if (i === 14) p.push([3.6, 1.6], [2.4, 1.1]); } return fromPts(p); }
    if (kind === 'carrot') return mirror([[0, 4.6], [0.6, 2.8], [1.8, 4.2], [1.2, 2.0], [1.6, 1.6], [0.4, -4.0], [0, -4.4]], true);
    if (kind === 'tulip') return mirror([[0, 2.6], [0.6, 3.6], [1.4, 2.8], [2.2, 4.0], [2.3, 1.6], [1.6, 0], [0.5, -0.3], [0.5, -4.2], [0, -4.3]], true);
    if (kind === 'flag') { const p = [], w = x => 0.45 * Math.sin(x * 0.9); for (let i = 0; i <= 30; i++) { const x = -3.8 + 7.6 * i / 30; p.push([x, -2.4 + w(x)]); } for (let i = 30; i >= 0; i--) { const x = -3.8 + 7.6 * i / 30; p.push([x, 2.4 + w(x)]); } return fromPts(p); }
    if (kind === 'firework') return polar(a => 2.0 + 2.3 * Math.pow(Math.abs(Math.cos(a * 6)), 6));
    if (kind === 'rocketpop') return mirror([[0, 4.4], [0.9, 4.0], [1.2, 3.2], [1.6, 3.0], [1.6, 1.2], [2.1, 1.0], [2.1, -1.6], [0.45, -1.6], [0.45, -4.2], [0, -4.2]]);
    if (kind === 'tophat') return fromPts([[-4, -2.8], [4, -2.8], [4, -1.9], [2.4, -1.8], [2.8, 3.6], [-2.8, 3.6], [-2.4, -1.8], [-4, -1.9]]);
    if (kind === 'icecream') return mirror([[0, 4.3], [1.6, 4.0], [2.6, 2.8], [2.7, 1.6], [2.2, 1.0], [0.2, -4.3], [0, -4.4]], true);
    if (kind === 'lips') return mirror([[0, 1.0], [1.0, 1.8], [2.4, 1.4], [4.0, 0], [2.4, -1.6], [0, -2.0]], true);
    if (kind === 'envelope') return fromPts([[-3.8, -2.6], [3.8, -2.6], [3.8, 2.6], [-3.8, 2.6]]);
    if (kind === 'doily') return polar(a => 3.6 + 0.45 * Math.pow(Math.abs(Math.cos(a * 8)), 0.5));
    if (kind === 'cupcake') return mirror([[0, 4.4], [0.6, 4.2], [1.0, 3.6], [1.8, 3.4], [2.3, 2.6], [3.0, 2.2], [3.3, 1.2], [2.8, 0.7], [2.3, -3.8], [0, -3.8]], true);
    if (kind === 'shamrock') return polar(a => 1.1 + 3.1 * Math.pow(Math.abs(Math.cos(1.5 * (a - Math.PI / 2))), 0.8) - 0.5 * Math.pow(Math.abs(Math.cos(3 * (a - Math.PI / 2) + Math.PI / 2)), 30));
    if (kind === 'rainbow') return arcBand(4.2, 1.9, 0, Math.PI, -1.6);
    if (kind === 'horseshoe') return arcBand(3.7, 1.9, -0.95, Math.PI + 0.95, 0.4);
    if (kind === 'balloon') return mirror([[0, 4.3], [1.8, 3.9], [2.9, 2.2], [2.8, 0.2], [1.6, -1.8], [0.4, -2.6], [0.8, -3.2], [0.3, -3.2], [0.3, -4.4], [0, -4.4]], true);
    if (kind === 'partyhat') return fromPts([[-2.8, -3.6], [2.8, -3.6], [0.6, 3.0], [1.0, 3.4], [0.8, 4.2], [0, 4.5], [-0.8, 4.2], [-1.0, 3.4], [-0.6, 3.0]]);
    if (kind === 'bdaycake') return fromPts([[-3.6, -3.6], [3.6, -3.6], [3.6, 0], [2.4, 0], [2.4, 2.4], [0.3, 2.4], [0.3, 3.4], [0.5, 3.9], [0, 4.6], [-0.5, 3.9], [-0.3, 3.4], [-0.3, 2.4], [-2.4, 2.4], [-2.4, 0], [-3.6, 0]]);
    if (kind === 'glass') return mirror([[0, 4.4], [1.8, 4.4], [1.9, 2.6], [1.5, 0.6], [0.4, 0], [0.4, -3.2], [1.9, -3.6], [1.9, -4.0], [0, -4.0]]);
    if (kind === 'clock') return mirror([[0, 4.4], [0.6, 4.4], [0.6, 3.7], [2.4, 3.0], [3.4, 1.4], [3.5, -0.4], [2.8, -2.2], [3.3, -3.6], [2.2, -3.0], [0, -3.6]], true);
    if (kind === 'dreidel') return fromPts([[0, -4.4], [2.6, -1.2], [2.6, 2.4], [0.45, 2.4], [0.45, 4.4], [-0.45, 4.4], [-0.45, 2.4], [-2.6, 2.4], [-2.6, -1.2]]);
    if (kind === 'star6') { for (let i = 0; i < 12; i++) { const a = Math.PI / 2 + i * Math.PI / 6, r = i % 2 ? 2.5 : 4.3; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } s.closePath(); return s; }
    if (kind === 'mug') return fromPts([[-2.8, -3.4], [1.8, -3.4], [2.0, -1.6], [3.6, -1.2], [4.0, 0.4], [3.4, 1.8], [2.2, 1.6], [2.2, 2.8], [-2.8, 2.8]], true);
    if (kind === 'pumpkin') { const p = []; let st = false; for (let i = 0; i < 160; i++) { const a = i / 160 * Math.PI * 2, r = 3.0 + 0.45 * Math.pow(Math.abs(Math.sin((a - Math.PI / 2) * 3)), 0.5), x = Math.cos(a) * r * 1.22, y = Math.sin(a) * r * 0.92 - 0.5;
      if (y > 0 && Math.abs(x) < 0.6) { if (!st) { st = true; p.push([0.6, 2.4], [0.75, 3.7], [0.3, 4.4], [-0.1, 4.2], [-0.55, 3.8], [-0.6, 2.4]); } continue; } p.push([x, y]); } return fromPts(p); }
    if (kind === 'ghost') return mirror([[0, 4.2], [1.6, 3.8], [2.5, 2.6], [2.8, 0.8], [3.8, 0.6], [3.3, -0.4], [2.9, -0.6], [3.3, -2.6], [3.6, -3.9], [2.6, -3.3], [1.8, -4.0], [0.9, -3.3], [0, -3.9]], true);
    if (kind === 'witchhat') return fromPts([[-3.6, -3.3], [3.6, -3.3], [4.4, -2.6], [1.9, -1.7], [1.2, 1.2], [1.7, 2.9], [2.8, 4.1], [0.6, 3.4], [-0.5, 1.7], [-1.9, -1.7], [-4.4, -2.6]], true);
    if (kind === 'skull') return mirror([[0, 3.9], [1.9, 3.6], [3.1, 2.2], [3.3, 0.4], [2.7, -0.9], [1.9, -1.4], [1.8, -2.9], [1.0, -3.5], [0, -3.6]], true);
    if (kind === 'cauldron') return mirror([[0, 3.0], [0.7, 3.4], [1.3, 2.7], [2.0, 3.1], [2.6, 2.3], [3.3, 2.5], [3.7, 1.9], [3.2, 1.4], [3.6, -0.6], [2.9, -2.4], [2.6, -2.8], [2.8, -3.8], [1.8, -3.6], [1.3, -3.1], [0, -3.2]], true);
    if (kind === 'candycorn') return fromPts([[0, 4.3], [1.3, 2.8], [2.6, -1.4], [3.0, -3.1], [1.9, -3.9], [-1.9, -3.9], [-3.0, -3.1], [-2.6, -1.4], [-1.3, 2.8]], true);
    if (kind === 'tombstone') { const p = [[-2.9, -3.9], [2.9, -3.9], [2.9, 1.0]]; for (let i = 1; i < 40; i++) { const a = i / 40 * Math.PI; p.push([Math.cos(a) * 2.9, 1.0 + Math.sin(a) * 2.9]); } p.push([-2.9, 1.0]); return fromPts(p); }
    if (kind === 'spiderweb') return polar(a => 4.0 - 0.75 * Math.pow(Math.abs(Math.sin(a * 4)), 0.7));
    if (kind === 'coffin') return fromPts([[-1.5, -4.3], [1.5, -4.3], [2.7, 1.9], [1.6, 4.3], [-1.6, 4.3], [-2.7, 1.9]]);
    if (kind === 'monster') return mirror([[0, 3.6], [0.8, 4.1], [1.6, 3.6], [2.6, 3.9], [2.7, 2.6], [2.5, 0.6], [3.7, 0.6], [3.7, -0.6], [2.5, -0.6], [2.4, -3.3], [1.4, -3.9], [0, -3.9]]);
    if (kind === 'spider') return polar(a => 1.9 + 2.3 * Math.pow(Math.abs(Math.cos((a + Math.PI / 8) * 4)), 9) * (Math.abs(Math.sin(a)) > 0.25 ? 1 : 0.2));
    if (kind === 'broom') return fromPts([[-0.35, 4.5], [0.35, 4.5], [0.35, -0.6], [1.4, -1.0], [2.6, -4.3], [0.9, -3.7], [0, -4.4], [-0.9, -3.7], [-2.6, -4.3], [-1.4, -1.0], [-0.35, -0.6]]);
    if (kind === 'bat') return mirror([[0, 2.2], [0.4, 2.9], [0.8, 1.9], [2.2, 2.4], [4.2, 2.6], [3.6, 0.6], [2.8, 0.9], [2.4, -0.4], [1.4, 0.1], [0.6, -1.6], [0, -2.2]]);
    let half;
    if (kind === 'tree') half = [[0, 4.6], [1.5, 2.4], [0.9, 2.4], [2.4, 0.2], [1.4, 0.2], [3.1, -2.2], [0.7, -2.2], [0.7, -3.6]];
    else half = [[0, 4.6], [1.0, 4.3], [1.5, 3.4], [1.3, 2.3], [0.7, 1.8], [2.6, 1.5], [3.5, 1.0], [3.3, 0.3], [2.3, 0.2], [1.4, 0.1],
      [1.5, -1.2], [2.3, -3.4], [2.1, -4.3], [1.2, -4.3], [0.4, -2.4], [0, -2.2]];
    const pts = half.concat(half.slice(1, -1).reverse().map(([x, y]) => [-x, y]));
    const v = pts.map(([x, y]) => new THREE.Vector2(x, y));
    if (kind === 'tree') { s.setFromPoints(v); s.closePath(); return s; }
    v.push(v[0].clone());
    s.setFromPoints(new THREE.SplineCurve(v).getPoints(120)); return s;
  }
  const shapeCache = {};
  function cutterInfo(kind) {
    if (!shapeCache[kind]) {
      const sh = cutterShape(kind), pts = sh.getPoints(60);
      const area = Math.abs(THREE.ShapeUtils.area(pts));
      const bb = new THREE.Box2().setFromPoints(pts);
      shapeCache[kind] = {shape: sh, area, bb, pts};
    }
    return shapeCache[kind];
  }

  // ---------- item factories ----------
  function baseItem(o) {
    return Object.assign({Ti: ROOM, B: 0, m: 1, overT: 0, maxTi: ROOM, ovenTime: 0, hot: 1, bb: 1, kf: 1}, o);
  }

  const RC = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0);
  const CHIP_GEO = (() => { const g = new THREE.SphereGeometry(0.0042, 10, 8); g.scale(1, 0.72, 1);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { if (p.getY(i) > 0) { const k = 1 - p.getY(i) / 0.003 * 0.35; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } }
    g.computeVertexNormals(); return g; })();
  const ITEM_GEO = {};
  function itemGeo(type) {
    if (ITEM_GEO[type]) return ITEM_GEO[type];
    let g;
    if (type === 'potato') { g = cookieGeo(3).clone(); g.scale(1.35, 0.95, 0.95); g.translate(0, 0.25, 0); }
    else if (type === 'blanket') { g = new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.5, 1.6, 6, 14) : new THREE.CylinderGeometry(0.5, 0.5, 2.2, 16); g.rotateZ(Math.PI / 2); g.translate(0, 0.4, 0); }
    else if (type === 'garlicbread') { g = new THREE.BoxGeometry(2.2, 0.55, 1.5, 4, 1, 4); g.translate(0, 0.25, 0); }
    else if (type === 'toastslice') { g = new THREE.BoxGeometry(2.0, 0.45, 1.3, 4, 1, 4); g.translate(0, 0.2, 0); }
    if (g && !g.attributes.color) { const col = new Float32Array(g.attributes.position.count * 3).fill(1); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); }
    return ITEM_GEO[type] = g;
  }
  const _bitMats = {};
  function bitMat(col, rough = .4) { const k = col + ':' + rough; return _bitMats[k] || (_bitMats[k] = new THREE.MeshStandardMaterial({color: col, roughness: rough})); }
  const _bg = {};
  const once = (k, fn) => () => _bg[k] || (_bg[k] = fn());
  const BITS = {
    chips: {geo: () => CHIP_GEO, cols: [0x2a170c, 0x24130a, 0x301b0e], rough: .28, melt: true},
    white_chips: {geo: () => CHIP_GEO, cols: [0xf3e9d2, 0xefe2c4], rough: .45, melt: true},
    oats: {geo: once('oat', () => { const g = new THREE.CylinderGeometry(0.0036, 0.0036, 0.0009, 9); g.scale(1.25, 1, 0.85); return g; }), cols: [0xd9c28e, 0xcdb47c, 0xe2cea0], rough: .85, base: 6, per: 6, tilt: 1.2, sink: 0.04},
    pecans: {geo: once('pecan', () => { const g = new THREE.SphereGeometry(0.0045, 8, 6); g.scale(1.5, 0.55, 0.85); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.sin(p.getX(i) * 2200) * 0.0005); g.computeVertexNormals(); return g; }), cols: [0x6e3a18, 0x5a2e12, 0x7a4420], rough: .6, base: 3, per: 4},
    coconut: {geo: once('coco', () => new THREE.BoxGeometry(0.0065, 0.0007, 0.0012)), cols: [0xfbf6ec, 0xf1e6cc], rough: .7, base: 8, per: 8, tilt: 1.5},
    candies: {geo: once('candy', () => { const g = new THREE.SphereGeometry(0.0058, 12, 8); g.scale(1, 0.45, 1); return g; }), cols: [0xd8262e, 0x1f5fbf, 0x2e9a3e, 0xf2c41a, 0xe8701a, 0x5a3018], rough: .22, base: 4, per: 4, tilt: .6},
    sprinkles: {geo: once('jim', () => { const g = new THREE.CylinderGeometry(0.0008, 0.0008, 0.0055, 5); g.rotateZ(Math.PI / 2); return g; }), cols: [0xff5a8a, 0x5ab8ff, 0xffd24a, 0x6ad48a, 0xb48aff, 0xffffff], rough: .35, base: 10, per: 6},
    peppermint: {geo: once('mint', () => new THREE.DodecahedronGeometry(0.0028, 0)), cols: [0xd8262e, 0xffffff, 0xe84050], rough: .25, base: 4, per: 5, tilt: 3},
    cherries: {geo: once('cher', () => { const g = new THREE.SphereGeometry(0.0055, 10, 8); g.scale(1, 0.8, 1); return g; }), cols: [0x8a0f1a, 0xa0141e], rough: .2, base: 2, per: 2, sink: 0.05},
    marshmallows: {geo: once('mm', () => new THREE.CylinderGeometry(0.004, 0.004, 0.005, 10)), cols: [0xfdfbf6], rough: .8, base: 3, per: 3, sink: 0.05},
    rice_cereal: {geo: once('rc', () => { const g = new THREE.SphereGeometry(0.0022, 6, 4); g.scale(1.5, 0.8, 1); return g; }), cols: [0xe8cf98, 0xdcc080], rough: .7, base: 6, per: 6, tilt: 2},
    blueberries: {geo: once('bb', () => new THREE.SphereGeometry(0.0048, 10, 8)), cols: [0x2e2a5e, 0x3b3570], rough: .5, base: 2, per: 3, sink: 0.08},
    graham: {geo: once('gr', () => new THREE.BoxGeometry(0.006, 0.0015, 0.005)), cols: [0xb87a3e, 0xa86a30], rough: .8, base: 3, per: 4, tilt: 1.5},
  };
  function makeCookie(mass, dough, idx, type) {
    if (type) {
      const vol = mass / 1.1, r0 = Math.cbrt(vol * 3 / (4 * Math.PI)) / 100;
      const map = type === 'garlicbread' ? TX.spots(['#4a8a3a', '#3a7a2a'], 160, 3, 2, true) : type === 'potato' ? TX.speckle([255, 255, 255], 40, '#5a3a20') : TX.crumb();
      const m = new THREE.Mesh(itemGeo(type), new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .75, map, vertexColors: true, bumpMap: dough.bump, bumpScale: 0.002}));
      m.castShadow = m.receiveShadow = true;
      return baseItem({kind: 'cookie', mesh: m, mass, r0, base: type === 'potato' ? new THREE.Color('#c9a26a') : dough.color.clone(), spread: 0, a: 1, b: 0.85, itemType: type});
    }
    const vol = mass / 1.15; // cm3
    const r0 = Math.cbrt(vol * 3 / (4 * Math.PI)) / 100; // m
    const mat = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .55, bumpMap: dough.bump, bumpScale: 0.003, vertexColors: true, map: dough.confetti || dough.marble || TX.mottle()});
    const geo = cookieGeo(idx);
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
    const chipMeshes = [];
    const bitList = (dough.bits && dough.bits.length) ? dough.bits : dough.chips ? [{k: dough.chipColor === 0xf3e9d2 ? 'white_chips' : 'chips', amt: dough.chips}] : [];
    if (bitList.length) {
      // real-size bits sitting ON the surface (found by raycasting the cookie shape), counter-scaled so they keep their shape
      const probe = new THREE.Mesh(geo); probe.updateMatrixWorld();
      let budget = 24;
      bitList.forEach(b => {
        const spec = BITS[b.k]; if (!spec) return;
        const n = Math.min(budget, Math.round((spec.base || 4) + b.amt * (spec.per || 8))); budget -= n;
        for (let i = 0; i < n; i++) {
          const th = Math.random() * Math.PI * 2, u = Math.sqrt(Math.random()) * (spec.reach || 0.82);
          const x = Math.cos(th) * u, z = Math.sin(th) * u;
          RC.set(new THREE.Vector3(x, 3, z), DOWN); const hit = RC.intersectObject(probe)[0];
          const c = new THREE.Mesh(spec.geo(), bitMat(spec.cols[i % spec.cols.length], spec.rough));
          c.userData.local = new THREE.Vector3(x, (hit ? hit.point.y : 0.8) - (spec.sink || 0), z); c.userData.melt = !!spec.melt;
          c.rotation.set((Math.random() - .5) * (spec.tilt || .5), Math.random() * 6, (Math.random() - .5) * (spec.tilt || .5));
          c.castShadow = true; m.add(c); chipMeshes.push(c);
        }
      });
    }
    return baseItem({kind: 'cookie', mesh: m, mass, r0, base: dough.color.clone(), spread: 0, a: 1, b: 0.85, chipMeshes});
  }

  function makeCutout(kind, thickMM, dough, torn) {
    const info = cutterInfo(kind);
    const t = thickMM / 10;
    const g = new THREE.ExtrudeGeometry(info.shape, {depth: t * 0.7, bevelEnabled: true, bevelThickness: t * 0.15, bevelSize: 0.18,
      bevelSegments: 3, curveSegments: 20});
    g.translate(0, 0, t * 0.15);
    g.rotateX(-Math.PI / 2); g.scale(0.01, 0.01, 0.01);
    if (torn) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), n = TX.fbm(x * 90 + 3, z * 90, 2) - .5; p.setX(i, x * (1 + n * .35)); p.setZ(i, z * (1 + n * .35)); } g.computeVertexNormals(); }
    const capTex = null;
    const capMap = (dough.marble || TX.mottle()).clone(); capMap.repeat.set(0.2, 0.2); capMap.needsUpdate = true;
    const cap = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .8, bumpMap: dough.bump, bumpScale: 0.0015, map: capMap});
    const side = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .85, map: dough.marble || TX.mottle()});
    const m = new THREE.Mesh(g, [cap, side]); m.castShadow = m.receiveShadow = true;
    return baseItem({kind: 'cutout', shape: kind, mesh: m, thick: thickMM, base: dough.color.clone(), torn, bb: 1, info});
  }

  // pan fill: box/cylinder with a dome-able top
  function makePanFill(pan, depthCm, dough) {
    const u = pan.userData; let g;
    if (u.shape === 'ring') g = new THREE.LatheGeometry([[u.ri, -0.5], [u.ro, -0.5], [u.ro, 0.5], [u.ri, 0.5], [u.ri, -0.5]].map(([a, b]) => new THREE.Vector2(a, b)), 56);
    else if (u.shape === 'round') g = new THREE.CylinderGeometry(u.size - 0.003, u.size - 0.003, 1, 64, 1);
    else { const w = (u.shape === 'loaf' ? u.w : u.size) - 0.005, d = (u.shape === 'loaf' ? u.d : u.size) - 0.005; g = new THREE.BoxGeometry(w, 1, d, 24, 1, 24); }
    g.translate(0, 0.5, 0);
    const p = g.attributes.position, prof = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { if (p.getY(i) > 0.99) {
      const x = p.getX(i), z = p.getZ(i);
      const rx = u.shape === 'round' || u.shape === 'ring' ? Math.hypot(x, z) / u.size : Math.max(Math.abs(x) / ((u.shape === 'loaf' ? u.w : u.size) / 2), Math.abs(z) / ((u.shape === 'loaf' ? u.d : u.size) / 2));
      prof[i] = Math.max(0, 1 - rx * rx);
    } else prof[i] = -1; }
    const col = new Float32Array(p.count * 3), nz = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); let k;
      if (prof[i] >= 0) { const f = TX.fbm(x * 60 + 2, z * 60, 3); nz[i] = (f - .5) * 0.0025 * Math.min(1, prof[i] * 4); k = (0.8 + 0.2 * Math.min(1, prof[i] * 3.5)) * (0.94 + f * 0.12); }
      else { k = 0.78 + (TX.fbm(x * 40, p.getY(i) * 8 + z * 40, 2) - .5) * 0.1; }
      col[i * 3] = k; col[i * 3 + 1] = k * 0.96; col[i * 3 + 2] = k * 0.92; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: dough.dark ? .3 : .7, bumpMap: dough.dark ? TX.lumps(.05, 2) : dough.bump, bumpScale: dough.dark ? 0.003 : 0.002, map: dough.confetti || dough.panSpots || TX.mottle(), vertexColors: true});
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    m.userData.prof = prof; m.userData.nz = nz; m.userData.y0 = Float32Array.from({length: p.count}, (_, i) => p.getY(i));
    const it = baseItem({kind: 'pan', mesh: m, depth: depthCm, h: depthCm / 100, dome: 0, rise: 0, base: dough.color.clone()});
    setPanShape(it, depthCm / 100, 0);
    return it;
  }
  function setPanShape(it, h, dome) {
    const m = it.mesh, p = m.geometry.attributes.position, prof = m.userData.prof, y0 = m.userData.y0, nz = m.userData.nz;
    for (let i = 0; i < p.count; i++) p.setY(i, prof[i] < 0 ? y0[i] * h : h + prof[i] * dome + (nz ? nz[i] : 0));
    p.needsUpdate = true; m.geometry.computeVertexNormals();
  }

  function makePancake(dough, mass) {
    const r = Math.sqrt(mass / 1.05 / (Math.PI * 0.9)) / 100; // 0.9 cm thick
    const top = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .6});
    const bot = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .6});
    const side = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .7});
    const g = new THREE.CylinderGeometry(r, r * 0.97, 0.008, 56, 4), gp = g.attributes.position;
    for (let i = 0; i < gp.count; i++) { const x = gp.getX(i), y = gp.getY(i), z = gp.getZ(i), t = y / 0.004, a = Math.atan2(z, x);
      const f = (1 - 0.07 * Math.pow(Math.abs(t), 2.2)) * (1 + (TX.fbm(Math.cos(a) * 3 + 9, Math.sin(a) * 3, 2) - .5) * 0.06);
      gp.setXYZ(i, x * f, y + (Math.abs(t) < 0.99 ? 0 : (t > 0 ? 1 : -1) * 0) , z * f); }
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, [side, top, bot]); m.castShadow = m.receiveShadow = true;
    // bubbles
    const bub = new THREE.Group(); m.add(bub);
    const bm = new THREE.MeshBasicMaterial({color: 0x6a4a2a, transparent: true, opacity: .55});
    for (let i = 0; i < 22; i++) { const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * r * 0.85;
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.0015 + Math.random() * 0.002, 8), bm);
      c.rotation.x = -Math.PI / 2; c.position.set(Math.cos(a) * rr, 0.0042, Math.sin(a) * rr); c.visible = false; bub.add(c); }
    m.userData.bub = bub;
    if (dough.pancakeBits) { const pb = dough.pancakeBits, bm2 = new THREE.MeshStandardMaterial({color: pb.color, roughness: .3});
      for (let i = 0; i < pb.n; i++) { const an = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * r * 0.75;
        const bb = new THREE.Mesh(new THREE.SphereGeometry(pb.r, 10, 8), bm2); bb.scale.y = 0.7; bb.position.set(Math.cos(an) * rr, 0.0036, Math.sin(an) * rr); bb.castShadow = true; m.add(bb); } }
    return {kind: 'pancake', pancake: true, mesh: m, r, mass, Ti: ROOM, side: [0, 0], cookT: [0, 0], down: 0, flips: 0,
      overT: 0, maxTi: ROOM, base: dough.color.clone(), bb: 1, kf: 1, target: 198};
  }

  function makeToast(dough, mass) {
    const g = new THREE.BoxGeometry(0.095, 0.016, 0.1, 6, 1, 6);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z < -0.03) { const k = (-0.03 - z) / 0.02; p.setX(i, p.getX(i) * (1 - 0.2 * k * k)); } }
    g.computeVertexNormals();
    g.groups.forEach((gr, i) => gr.materialIndex = i === 2 ? 1 : i === 3 ? 2 : 0);
    const top = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .75, map: TX.crumb()});
    const bot = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .75, map: TX.crumb()});
    const side = new THREE.MeshStandardMaterial({color: 0x9c6630, roughness: .8});
    const m = new THREE.Mesh(g, [side, top, bot]); m.castShadow = m.receiveShadow = true;
    const bub = new THREE.Group(); m.add(bub); m.userData.bub = bub;
    return {kind: 'pancake', pancake: true, toast: true, mesh: m, r: 0.055, mass, Ti: ROOM, side: [0, 0], cookT: [0, 0], down: 0, flips: 0,
      overT: 0, maxTi: ROOM, base: dough.color.clone(), bb: 1, kf: 1, puff: 0, target: 160};
  }

  function makeMacaron(mass, dough, idx) {
    const r = 0.0175 * Math.cbrt(mass / 9);
    const g = new THREE.LatheGeometry([[0, 0], [r, 0], [r * 1.02, r * 0.12], [r * 0.93, r * 0.32], [r * 0.62, r * 0.47], [0, r * 0.52]].map(([a, b]) => new THREE.Vector2(a, b)), 40);
    const mat = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .55, map: TX.mottle()});
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    const fg = new THREE.TorusGeometry(r * 0.94, r * 0.11, 6, 40), fp = fg.attributes.position;
    for (let i = 0; i < fp.count; i++) { const x = fp.getX(i), y = fp.getY(i), a = Math.atan2(y, x), k = 1 + 0.06 * Math.sin(a * 23); fp.setX(i, x * k); fp.setY(i, y * k); }
    fg.computeVertexNormals();
    const foot = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .9, bumpMap: dough.bump, bumpScale: 0.002}));
    foot.rotation.x = -Math.PI / 2; foot.position.y = r * 0.04; foot.visible = false; m.add(foot); m.userData.foot = foot;
    return baseItem({kind: 'macaron', mesh: m, mass, r0: r, base: dough.color.clone()});
  }

  function allGroup(g, idx) { g.clearGroups(); g.addGroup(0, g.index ? g.index.count : g.attributes.position.count, idx); return g; }
  function boxGroups(g) { g.groups.forEach((gr, i) => gr.materialIndex = i === 2 ? 1 : i === 3 ? 2 : 0); return g; }
  function makeGriddleItem(type, dough, mass) {
    if (type === 'toast') return makeToast(dough, mass);
    if (!type || type === 'pancake') return makePancake(dough, mass);
    const Ms = [0, 1, 2].map(() => new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .6}));
    let g, r = 0.05; const ex = {type};
    const meatBump = () => Ms.forEach(m => { m.bumpMap = TX.lumps(.2); m.bumpScale = .003; });
    switch (type) {
      case 'crepe': g = new THREE.CylinderGeometry(0.085, 0.084, 0.0025, 48); r = 0.085; ex.kf = 2.4; break;
      case 'waffle': g = boxGroups(new THREE.BoxGeometry(0.17, 0.024, 0.17)); Ms[1].map = Ms[2].map = TX.waffleTex(); r = 0.09; ex.noFlip = ex.both = true; break;
      case 'egg': g = new THREE.CylinderGeometry(0.045, 0.047, 0.004, 40); r = 0.047; ex.egg = true; ex.bb = 0.4; ex.base = new THREE.Color('#fbfaf6');
        Ms.forEach(m => { m.color.copy(ex.base); m.transparent = true; m.opacity = .55; m.roughness = .25; }); break;
      case 'omelette': g = new THREE.CylinderGeometry(0.075, 0.075, 0.007, 40); r = 0.075; ex.omelette = true; ex.bb = 0.35; break;
      case 'bacon': { g = new THREE.BoxGeometry(0.13, 0.004, 0.026, 16, 1, 1); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.sin(p.getX(i) * 90) * 0.003);
        g.computeVertexNormals(); boxGroups(g); Ms[1].map = Ms[2].map = TX.baconTex(); r = 0.066; ex.bacon = true; ex.noOver = true; ex.base = new THREE.Color('#d0706a'); break; }
      case 'hashbrown': g = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 32); Ms.forEach(m => { m.bumpMap = TX.lumps(.3); m.bumpScale = .004; }); break;
      case 'sandwich': g = boxGroups(new THREE.BoxGeometry(0.1, 0.03, 0.1)); Ms[1].map = Ms[2].map = TX.crumb(); r = 0.06; ex.base = new THREE.Color('#ead2a6'); ex.cheesy = true; break;
      case 'quesadilla': g = new THREE.CylinderGeometry(0.09, 0.09, 0.012, 32, 1, false, 0, Math.PI); r = 0.07; ex.base = new THREE.Color('#efdcae'); break;
      case 'patty': g = new THREE.CylinderGeometry(0.052, 0.052, 0.014, 32); meatBump(); ex.shrink = true; break;
      case 'slider': g = new THREE.CylinderGeometry(0.034, 0.034, 0.013, 28); meatBump(); r = 0.036; ex.shrink = true; break;
      case 'fillet': g = boxGroups(new THREE.BoxGeometry(0.12, 0.024, 0.06, 4, 1, 2)); r = 0.066; break;
      case 'donut': g = allGroup(new THREE.TorusGeometry(0.03, 0.014, 12, 32).rotateX(Math.PI / 2), 1); r = 0.045; ex.both = ex.noFlip = true; break;
      case 'churro': { const s = new THREE.Shape(); for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, rr = i % 2 ? 0.007 : 0.0095; i ? s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } s.closePath();
        g = allGroup(new THREE.ExtrudeGeometry(s, {depth: 0.12, bevelEnabled: false}).translate(0, 0, -0.06).rotateY(Math.PI / 2), 1); r = 0.06; ex.both = ex.noFlip = true; break; }
      case 'funnel': g = allGroup(new THREE.TorusKnotGeometry(0.045, 0.006, 90, 8, 3, 7).scale(1, 1, 0.25).rotateX(Math.PI / 2), 1); r = 0.06; ex.both = ex.noFlip = true; break;
      case 'fries': g = allGroup(new THREE.BoxGeometry(0.008, 0.008, 0.07), 1); r = 0.045; ex.both = ex.noFlip = ex.fries = true; break;
      case 'chicken': g = allGroup(cookieGeo(1).clone().scale(0.05, 0.03, 0.04), 1); r = 0.055; ex.both = ex.noFlip = true; meatBump(); break;
      case 'nugget': g = allGroup(cookieGeo(2).clone().scale(0.02, 0.012, 0.016), 1); r = 0.025; ex.both = ex.noFlip = true; break;
      case 'mozzstick': g = allGroup(new THREE.CylinderGeometry(0.009, 0.009, 0.07, 14).rotateZ(Math.PI / 2), 1); r = 0.04; ex.both = ex.noFlip = true; break;
      default: return makePancake(dough, mass);
    }
    const m = new THREE.Mesh(g, Ms); m.castShadow = m.receiveShadow = true;
    if (ex.cheesy) { const ch = new THREE.Mesh(new THREE.BoxGeometry(0.102, 0.005, 0.102), new THREE.MeshStandardMaterial({color: '#f0a32a', roughness: .35})); m.add(ch); ex.cheese = ch; }
    if (ex.fries) for (let i = 0; i < 9; i++) { const f = new THREE.Mesh(g, Ms); f.position.set((Math.random() - .5) * 0.05, (Math.random() - .5) * 0.006, (Math.random() - .5) * 0.03); f.rotation.y = (Math.random() - .5) * 1.4; m.add(f); }
    if (ex.egg) { const y = new THREE.Mesh(new THREE.SphereGeometry(0.014, 18, 12), new THREE.MeshStandardMaterial({color: '#f6b81a', roughness: .25})); y.scale.y = .6; y.position.set(0.004, 0.004, -0.004); m.add(y); ex.yolk = y; }
    const bub = new THREE.Group(); m.add(bub); m.userData.bub = bub;
    return Object.assign({kind: 'pancake', pancake: true, mesh: m, r, mass, Ti: ROOM, side: [0, 0], cookT: [0, 0], down: 0, flips: 0, overT: 0, maxTi: ROOM,
      base: dough.color.clone(), bb: 1, kf: 1, puff: 0, target: 198}, ex);
  }
  function makeChoux(mass, dough, long) {
    const g = long ? new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.009, 0.07, 6, 14).rotateZ(Math.PI / 2) : new THREE.CylinderGeometry(0.01, 0.01, 0.09, 14).rotateZ(Math.PI / 2)
      : cookieGeo(0).clone().scale(0.018, 0.016, 0.018);
    const mat = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .65, map: TX.mottle(), bumpMap: dough.bump, bumpScale: 0.003});
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; if (long) m.position.y = 0.01;
    return baseItem({kind: 'choux', mesh: m, mass, r0: long ? 0.05 : 0.02, base: dough.color.clone(), long});
  }

  // ---------- visuals per tick ----------
  function visual(it, comp, dark) {
    if (it.kind === 'cookie') {
      const s = clamp((it.maxTi - 92) / 80, 0, 1);
      it.spread = s;
      const a = 1 + it.spreadMax * 0.85 * s, b = (0.85 / Math.pow(a, 1.45)) * (1 + it.puff * s);
      it.mesh.scale.set(it.r0 * a, it.r0 * b * 1.1, it.r0 * a);
      it.mesh.position.y = it.r0 * b * 0.38;
      it.mesh.material.color.copy(bakedColor(it.base, it.B, dark));
      it.mesh.material.bumpScale = 0.003 + s * 0.004;
      it.mesh.material.roughness = 0.55 + s * 0.27;
      if (it.chipMeshes) { const sc = it.mesh.scale, melt = 1 + s * 0.12;
        for (const c of it.chipMeshes) { const mt = c.userData.melt === false ? 1 : melt; c.position.copy(c.userData.local); c.scale.set(mt / sc.x, (2 - mt) / sc.y, mt / sc.z); } }
      if (it.coat === 'powdered') it.mesh.material.color.lerp(COAT_P, 0.55 - s * 0.15);
      else if (it.coat === 'cinsugar') it.mesh.material.color.lerp(COAT_C, 0.3);
      else if (it.coat === 'sugar') { it.mesh.material.color.lerp(COAT_P, 0.14); it.mesh.material.roughness = .45; }
    } else if (it.kind === 'cutout') {
      const s = clamp((it.maxTi - 92) / 80, 0, 1);
      const sp = 1 + it.spreadMax * 0.12 * s, pu = 1 + it.puff * s;
      it.mesh.scale.set(sp, pu, sp);
      const edge = bakedColor(it.base, it.B * 1.35, dark), top = bakedColor(it.base, it.B * 0.85, dark);
      it.mesh.material[0].color.copy(top); it.mesh.material[1].color.copy(edge);
      if (it.mesh.material[0].map) it.mesh.material[0].color.lerp(new THREE.Color(1, 1, 1), 0.0);
    } else if (it.kind === 'pan') {
      const s = clamp((it.maxTi - 100) / 95, 0, 1);
      let h = it.h * (1 + it.riseMax * s), dome = it.h * it.domeMax * s;
      if (it.sunk) { h *= 0.82; dome = -it.h * 0.25; }
      setPanShape(it, h, dome);
      if (it.over) it.mesh.scale.set(1 + 0.18 * s, 1, 1 + 0.18 * s);
      it.mesh.material.color.copy(bakedColor(it.base, it.B, dark));
      if (it.crust) it.crust.color.copy(bakedColor(it.crustBase, it.B * 1.35, false));
      if (it.topCrustMat) it.topCrustMat.color.copy(bakedColor(it.topBase || it.crustBase, it.B * 1.5, false));
      if (it.cheeseMat) it.cheeseMat.color.copy(bakedColor(it.cheeseBase, it.B * 0.75, false));
      if (it.cracked && !it.crackApplied) { it.crackApplied = true; it.mesh.material.map = TX.cracks(); it.mesh.material.needsUpdate = true; }
    } else if (it.kind === 'loaf') {
      const s = clamp((it.maxTi - 100) / 80, 0, 1);
      const spring = 1 + it.springMax * s;
      it.mesh.scale.y = it.proofScale * spring * (it.sunk ? 0.85 : 1);
      it.mesh.userData.crust.material.color.copy(bakedColor(it.base, it.B, false));
    } else if (it.kind === 'choux') {
      const s = clamp((it.maxTi - 110) / 70, 0, 1), fall = it.sunk ? 0.6 : 1;
      it.mesh.scale.set(1 + 0.25 * s, (1 + 0.9 * s) * fall, 1 + 0.25 * s);
      it.mesh.material.color.copy(bakedColor(it.base, it.B, false));
    } else if (it.kind === 'macaron') {
      const s = clamp((it.maxTi - 120) / 60, 0, 1), foot = it.mesh.userData.foot;
      const sp = it.flat ? 1 + 0.25 * s : 1;
      it.mesh.scale.set(sp, (it.flat ? 0.7 : 1) * (1 + (it.feet ? 0.35 * s : 0)), sp);
      foot.visible = !!it.feet && s > 0.35; foot.scale.set(1, 1, 0.6 + s * 0.6);
      const c = bakedColor(it.base, it.B, false); it.mesh.material.color.copy(c); foot.material.color.copy(c);
      if (it.cracked && s > 0.6 && !it.crackApplied) { it.crackApplied = true; it.mesh.material.map = TX.cracks(); it.mesh.material.needsUpdate = true; }
    } else if (it.kind === 'pancake') {
      const m = it.mesh;
      // top (material 1) shows side[1-down] when not flipped; geometry top = +y
      const upSide = 1 - it.down;
      m.material[1].color.copy(bakedColor(it.base, it.side[upSide], false));
      m.material[2].color.copy(bakedColor(it.base, it.side[it.down], false));
      m.material[0].color.copy(it.toast ? new THREE.Color('#9c6630') : bakedColor(it.base, Math.max(it.side[0], it.side[1]) * 0.5, false));
      if (it.egg) { const o = Math.min(1, 0.55 + Math.max(0, it.maxTi - 70) / 80 * 0.45); m.material.forEach(mm => mm.opacity = o); }
      if (it.omelette && it.flips > 0) m.scale.z = 0.52;
      if (it.bacon) m.scale.x = 1 - 0.25 * clamp((it.maxTi - 100) / 80, 0, 1);
      if (it.shrink) { const k = 1 - 0.1 * clamp((it.maxTi - 100) / 60, 0, 1); m.scale.x = m.scale.z = k; }
      if (it.cheese) { const k = 1 + 0.08 * clamp((it.maxTi - 110) / 40, 0, 1); it.cheese.scale.set(k, 1, k); }
      if (it.type && it.type !== 'crepe') return;
      [[1, upSide], [2, it.down]].forEach(([mi, sd]) => { const want = it.side[sd] > 0.25 ? TX.pancakeLace() : null;
        if (m.material[mi].map !== want) { m.material[mi].map = want; m.material[mi].needsUpdate = true; } });
      const bubT = it.flips === 0 ? clamp((it.Ti - 120) / 50, 0, 1) : 0;
      const kids = m.userData.bub.children; kids.forEach((c, i) => c.visible = i < bubT * kids.length);
      const puff = 1 + clamp((it.maxTi - 110) / 60, 0, 1) * it.puff;
      m.scale.y = puff;
    }
  }

  // ---------- bread loaf mesh ----------
  function makeLoaf(pan, dough) {
    // one piece: straight sides in the pan, a crown that puffs over the rim + rounds into a domed top
    const u = pan.userData, w = u.w - 0.008, d = u.d - 0.008, H = 0.052;
    const geo = new THREE.BoxGeometry(w, H, d, 22, 16, 12); geo.translate(0, H / 2, 0);
    const p = geo.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = Math.max(0, (y / H - 0.38) / 0.62);
      const over = k > 0 && k < 0.4 ? 1 + 0.06 * Math.sin(Math.PI * k / 0.4) : 1;
      const sz = Math.pow(Math.max(0, Math.cos(Math.min(1, k) * Math.PI / 2)), 0.5) * over, sx = (1 - 0.14 * k * k) * over;
      const n = (TX.fbm(x * 40 + 3, z * 40, 3) - .5) * 0.003 * k;
      const zr = z / (d / 2), xr = x / (w / 2);
      y += 0.42 * H * k * (1 - zr * zr) * (1 - Math.pow(Math.abs(xr), 4));
      x *= sx; z *= sz; y += n;
      p.setXYZ(i, x, y, z);
      const c = (k > 0 ? 1 - 0.24 * k : 1.04) * (0.93 + TX.fbm(x * 50, z * 50 + y * 30, 2) * 0.14); col[i * 3] = c; col[i * 3 + 1] = c * 0.98; col[i * 3 + 2] = c * 0.95;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .62, bumpMap: dough.bump, bumpScale: 0.002, map: TX.mottle(), vertexColors: true});
    const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true;
    const g = new THREE.Group(); g.add(m);
    g.userData.crust = m; g.userData.body = m;
    return baseItem({kind: 'loaf', mesh: g, base: dough.color.clone(), proofScale: 1});
  }

  // ---------- judging ----------
  function judge(ctx) {
    const notes = [], R = ctx.recipe, free = ctx.free;
    const good = t => notes.push({t, good: true}), bad = t => notes.push({t, good: false});
    // ---- recipe / ratios ----
    let pen = 0;
    const A = groupsOf(ctx.grams), T = groupsOf(R.ing);
    const useF = T.flour > 0, sumG = g => Object.values(g).reduce((a, b) => a + b, 0);
    const nT = useF ? T.flour : sumG(R.ing), nA = useF ? A.flour : sumG(ctx.grams);
    if ((useF && A.flour <= 0.5) || nA <= 0) { bad('No flour… that’s soup'); pen += 1; }
    else {
      const ratios = {};
      for (const g in GROUP_TOL) {
        const ta = T[g] / nT, aa = A[g] / Math.max(nA, 1e-6);
        ratios[g] = {ta, aa, dev: ta > 0 && aa > 0 ? Math.log(aa / ta) : null};
      }
      // common-mode shift = flour error
      const major = ['fat', 'sugar', 'egg', 'liquid'].map(g => ratios[g].dev).filter(d => d !== null).sort((a, b) => a - b);
      let flourDev = 0;
      if (useF && major.length >= 2) { const med = major[Math.floor(major.length / 2)];
        const same = major.filter(d => Math.sign(d) === Math.sign(med) && Math.abs(d) > 0.1).length;
        if (Math.abs(med) > 0.14 && same >= Math.ceil(major.length * 0.6)) flourDev = -med; }
      if (flourDev > 0.14) { bad(GROUP_NOTES.flour[0]); pen += Math.min(.35, (flourDev - .1) * .9); }
      if (flourDev < -0.14) { bad(GROUP_NOTES.flour[1]); pen += Math.min(.35, (-flourDev - .1) * .9); }
      const flavor = {cocoa: 1, spice: 1, chips: 1, vanilla: 1, banana: 1, pb: 1, oats: 1, pumpkin: 1, cornmeal: 1, sprinkles: 1, wchips: 1, berries: 1, redcolor: 1, gel: 1, fruit: 1, citrus: 1, poppy: 1};
      const STRUCT_W = {fat: 1, sugar: .9, egg: .8, liquid: 1, leaven: .8, salt: .5, yeast: 1};
      for (const g in GROUP_TOL) {
        const {ta, aa} = ratios[g]; let dev = ratios[g].dev;
        const tol = GROUP_TOL[g] * (free ? 1.8 : 1);
        const isFlav = flavor[g];
        if (free && isFlav) { // free mode: flavors are creative, only flag extremes
          if (g === 'spice' && aa > 0.05) { bad(GROUP_NOTES.spice[0]); pen += .15; }
          if (g === 'cocoa' && aa > 0.9) { bad(GROUP_NOTES.cocoa[0]); pen += .12; }
          continue;
        }
        if (ta === 0 && aa === 0) continue;
        if (ta === 0) {
          if (isFlav) { if (aa > 0.005) { good('Bonus ' + (g === 'chips' ? 'chocolate chips' : g) + ' — creative'); pen += .03; } }
          else if (g === 'yeast' && aa > 0.002) { bad('Yeast?? in this?? bold'); pen += .12; }
          else if (g === 'liquid' && aa > 0.08) { bad(GROUP_NOTES.liquid[0]); pen += Math.min(.3, aa); }
          else if (g === 'leaven' && aa > 0.01) { bad(GROUP_NOTES.leaven[0]); pen += .15; }
          else if (g === 'egg' && aa > 0.1) { bad(GROUP_NOTES.egg[0]); pen += .1; }
          else if (g === 'fat' && aa > 0.1) { bad(GROUP_NOTES.fat[0]); pen += .1; }
          continue;
        }
        if (aa === 0) { bad(GROUP_NOTES[g][2] || GROUP_NOTES[g][1]); pen += isFlav ? (g === 'vanilla' ? .04 : .14) : .28 * (STRUCT_W[g] || 1); continue; }
        dev -= ['fat', 'sugar', 'egg', 'liquid', 'leaven', 'salt', 'yeast'].includes(g) ? -flourDev : 0;
        if (Math.abs(dev) > tol) {
          bad(GROUP_NOTES[g][dev > 0 ? 0 : 1]);
          pen += Math.min(.3, (Math.abs(dev) - tol) * .7) * (isFlav ? .5 : (STRUCT_W[g] || 1));
        }
      }
    }
    const recipeScore = clamp(1 - pen, 0, 1);
    if (recipeScore > 0.95 && !free) good('Measured like a pro');

    // ---- technique ----
    let tp = 0; const tq = ctx.tech;
    if (R.butter && (ctx.grams.butter || 0) > 0) {
      const st = tq.butterState;
      if (R.butter === 'soft' && st === 'cold') { bad('Cold butter — wouldn’t cream, lumpy dough'); tp += .15; }
      if (R.butter === 'soft' && st === 'melted') { bad('Melted butter — greasy + extra flat'); tp += .1; }
      if (R.butter === 'melted' && st !== 'melted') { bad('Butter should’ve been melted'); tp += .08; }
    }
    if (R.cream && !free) {
      if (tq.creamStrokes < 8) { bad('Skipped creaming — dense'); tp += .15; }
      else if (tq.creamStrokes < 18) { bad('Could’ve creamed longer'); tp += .05; }
      else good('Creamed butter + sugar');
    }
    if (ctx.method !== 'loaf' && ctx.method !== 'rolls' && ctx.method !== 'pizza' && !R.noMix) {
      if (R.lumpy) {
        if (tq.finalMix < 0.5) { bad('Pockets of dry flour'); tp += .15; }
        else if (tq.gluten > R.gluten * 1.6) { bad('Overmixed — flat, rubbery pancakes'); tp += .2; }
        else good('Lumpy batter = fluffy pancakes');
      } else {
        if (tq.finalMix < 0.72) { bad(ctx.grams.flour ? 'Streaks of unmixed flour' : 'Not mixed enough'); tp += .2; }
        else if (tq.finalMix < 0.85) { bad('Not fully mixed'); tp += .07; }
        if (tq.gluten > R.gluten * 1.7) { bad('Overmixed — tough'); tp += .18; }
        else if (tq.gluten > R.gluten * 1.25) { bad('A little overmixed'); tp += .07; }
      }
    }
    if (tq.shell) { bad('Crunchy… that’s eggshell'); tp += .15; }
    if (ctx.method === 'pan' && !tq.greased) { bad('Stuck to the pan'); tp += .12; }
    if (tq.fused) { bad('Cookies spread into each other'); tp += .08; }
    if (tq.notPreheated) { bad('Oven wasn’t preheated'); tp += .1; }
    if (tq.torn) { bad('Dough stuck to the counter'); tp += Math.min(.15, tq.torn * .04); }
    if (R.coat && !free) { const n = ctx.items.filter(i => i.coat === R.coat).length;
      if (!n) { bad(R.coat === 'powdered' ? 'Forgot to roll them in powdered sugar' : 'Forgot the cinnamon sugar coating'); tp += .07; } }
    if (R.topping && !tq.topped) { bad(R.topping === 'kiss' ? 'Forgot the chocolate kisses!' : R.topping === 'frost' ? 'Naked cupcakes — forgot the frosting' : R.topping === 'jam' ? 'Forgot the jam' : R.topping === 'icing' ? 'Forgot the icing' : R.topping === 'macaron' ? 'Never filled + sandwiched them' : 'Forgot the topping'); tp += .1; }
    if (ctx.method === 'rolls') {
      if (!tq.filled) { bad('Forgot the cinnamon filling!'); tp += .2; } else good('Cinnamon swirl');
      if (tq.rollThick > 12) { bad('Rolled too thick — doughy middles'); tp += .06; } else if (tq.rollThick < 3.5) { bad('Rolled super thin — they tore'); tp += .06; }
      if (tq.proof2) good('Second rise — extra fluffy'); else { bad('Skipped the second rise — a bit dense'); tp += .05; }
    }
    if (R.layered && !tq.layered) { bad('Forgot to layer it'); tp += .1; }
    if (R.stuffed && !tq.stuffed) { bad('Never stuffed the shells'); tp += .1; }
    if (R.rolled && !tq.rolled) { bad('Didn’t roll them up'); tp += .1; }
    if (R.laminate) { const f = tq.folds || 0; if (f >= 3) good('Flaky, buttery layers'); else { bad(f ? 'Only ' + f + ' fold' + (f > 1 ? 's' : '') + ' — not very flaky' : 'No butter folds — not flaky at all'); tp += (3 - f) * .06; } }
    if (ctx.method === 'pizza') { if (!tq.sauce) { bad('No sauce?!'); tp += .1; } if (!tq.cheese) { bad('No cheese — a cracker with sauce'); tp += .12; } if (tq.tops) good('Loaded with toppings');
      if (tq.rollThick > 12) { bad('Thick crust — kinda doughy'); tp += .05; } else if (tq.rollThick < 3) { bad('Paper thin — it burned at the edges'); tp += .05; } }
    if (R.after === 'layer') { const L = tq.layer || {}; if (!L.stacked) { bad('Never stacked the layers'); tp += .08; } if (!L.frosted) { bad('Forgot to frost it'); tp += .12; } else good('Frosted + stacked');
      if (R.candles) { if (L.blown) good('Made a wish'); else if (L.candles) { bad('Forgot to blow out the candles'); tp += .03; } } if (R.coconut && !L.coconut) { bad('Coconut cake… with no coconut'); tp += .06; } }
    if (R.after === 'soak') { const L = tq.soak || {}; if (!L.milk) { bad('Forgot the three milks!'); tp += .2; } else good('Soaked in three milks'); if (!L.cream) { bad('No whipped cream on top'); tp += .05; } }
    if (R.tower && tq.tower) good('Cupcake tower!');
    if (ctx.method === 'macaron') {
      const w = tq.whip || 0, f = tq.fold || 0;
      if (w < 10) { bad('Meringue underwhipped — flat shells'); tp += .15; } else if (w > 40) { bad('Overwhipped meringue — lumpy'); tp += .1; } else good('Stiff glossy meringue');
      if (f < 25) { bad('Batter undermixed — bumpy tops'); tp += .12; } else if (f > 75) { bad('Batter overmixed — they spread flat'); tp += .15; } else good('Perfect macaronage');
      if (!tq.rested) { bad('Skipped resting — cracked tops'); tp += .12; }
      if (tq.banged) good('Banged out the air bubbles');
      if (tq.ovenTemp > 325) { bad('Oven too hot — cracked + browned'); tp += .1; }
      if (tq.shells && tq.feetCount / tq.shells >= .5) good('They got feet!'); else { bad('No feet :('); tp += .08; }
    }
    if (R.topCrust && !tq.topCrust) { bad('No top crust — a naked apple pie'); tp += .1; }
    if (R.crust === 'graham' && !tq.crustPressed) { bad('Forgot the graham crust'); tp += .15; }
    if (R.after === 'ghouse') { const h = tq.ghouse || {};
      if (!h.roof) { bad('No roof on the house!'); tp += .2; } else if (h.slid && !h.fixed) { bad('Roof slid off — let the icing set first'); tp += .15; } else if (h.slid) { bad('Roof slid off once — let the icing set first'); tp += .04; } else good('Sturdy house, roof stayed put');
      if (h.few) { bad('Not enough pieces — lopsided house'); tp += .08; }
      if ((h.decor || 0) >= 5) good('Totally decked out'); else if ((h.decor || 0) >= 2) good('Cute decorations'); else { bad('Pretty plain house'); tp += .05; } }
    if (R.cheesecake) { if (tq.cracked) { bad('Cracked down the middle'); tp += .1; } else good('Smooth, no cracks'); if (tq.waterBath) good('Water bath — creamy'); if (tq.overbeat) { bad('Overbeaten — too much air'); tp += .06; } }
    if (R.topping === 'frost' && tq.topped) good(tq.sprinkled ? 'Frosted + sprinkled' : 'Frosted');
    if (tq.overfill) { bad(tq.overfill + ' overflowed — filled too full'); tp += Math.min(.12, tq.overfill * .02); }
    if (tq.underfill) { bad(tq.underfill + ' tiny ones — not filled enough'); tp += Math.min(.08, tq.underfill * .015); }
    if (R.after === 'cakepop') { const P = tq.pop || {};
      if (!P.balls) { bad('Never made the cake pops'); tp += .3; }
      else {
        const f = P.frost || 0;
        if (f < 3) { bad('Not enough frosting — they crumbled'); tp += .12; } else if (f > 6) { bad('Too much frosting — mushy'); tp += .12; } else good('Perfect cake pop texture');
        if (!P.sticks) { bad('No sticks — those are cake balls'); tp += .05; }
        if (!P.dipped) { bad('Forgot to dip them'); tp += .1; }
        if (P.fell) { bad(P.fell + ' fell off the stick — should’ve chilled'); tp += Math.min(.15, P.fell * .03); }
        else if (P.dipped) good('None fell off the sticks');
        if (P.sprinkled) good('Sprinkles!');
      } }
    if (ctx.method === 'cutout' && !tq.chilled) { bad('Didn’t chill the dough — shapes spread'); tp += .08; }
    if (tq.rerolls > 2) { bad('Rerolled the scraps a lot — a bit tough'); tp += .05; }
    if (ctx.method === 'cutout') {
      if (tq.thick < 3.5) { bad('Rolled super thin'); tp += .05; }
      else if (tq.thick > 10) { bad('Rolled really thick'); tp += .05; }
    }
    if (ctx.method === 'loaf' || ctx.method === 'rolls' || ctx.method === 'pizza') {
      const k = tq.kneadMin;
      if (k < 4) { bad('Barely kneaded — dense + tight'); tp += .25; }
      else if (k < 7) { bad('Could’ve kneaded longer'); tp += .1; }
      else if (k > 15) { bad('Kneaded forever (arm workout tho)'); tp += .05; }
      else good('Kneaded until smooth + stretchy');
      const p = tq.proof;
      if (p < 1.4) { bad('Underproofed — tight + dense'); tp += .25; }
      else if (p < 1.7) { bad('A bit underproofed'); tp += .1; }
      else if (p > 2.7) { bad('Overproofed — it collapsed'); tp += .2; }
      else if (p > 2.35) { bad('A little overproofed'); tp += .06; }
      else good('Perfect rise');
    }
    if (ctx.method === 'griddle') {
      if (tq.coldPan) { bad('Pan wasn’t hot enough at first'); tp += .08; }
      if (tq.burntButter) { bad('Butter burned in the pan'); tp += .06; }
    }
    const techScore = clamp(1 - tp, 0, 1);

    // ---- bake + color ----
    const items = ctx.items.filter(i => !i.discard);
    let bake = 0, color = 0, raw = 0, under = 0, over = 0, wayOver = 0, pale = 0, dark = 0, burnt = 0, oneSide = 0, perfect = 0;
    for (const it of items) {
      let b;
      if (it.pancake) {
        const d = it.maxTi - it.target;
        if (it.flips === 0 && !it.noFlip && !it.egg) { oneSide++; b = 0.3; }
        else if (d < -30) { raw++; b = 0.1; }
        else if (d < -10) { under++; b = 0.55; }
        else { const o = it.noOver ? 0 : it.overT; b = o > 3 ? 0.5 : o > 1.5 ? 0.8 : 1; if (o > 3) over++; }
        const sd = it.egg ? [Math.max(it.side[0], it.side[1]), Math.max(it.side[0], it.side[1])] : [it.side[0], it.side[1]];
        const cs = sd.map(x => colorScore(x / R.brown));
        color += (cs[0] + cs[1]) / 2;
        sd.forEach(x => { const r = x / R.brown; if (r < .45) pale++; else if (r > 2.8) burnt++; else if (r > 1.6) dark++; });
      } else if (R.molten) {
        const d = it.maxTi - it.target;
        if (d < -25) { raw++; b = 0.1; } else if (d < -10) { b = 0.75; } else if (d <= 15) { b = 1; perfect++; } else if (d <= 30) { over++; b = 0.5; } else { wayOver++; b = 0.2; }
        const r = it.B / R.brown; color += r > 2.4 ? 0.1 : r > 1.8 ? 0.5 : 1;
      } else {
        const d = it.maxTi - it.target, mins = R.minutes || 10, o = it.overT / mins;
        if (d < -45) { raw++; b = 0.05; }
        else if (d < -15) { under++; b = it.kind === 'cookie' ? 0.65 : 0.4; }
        else if (d < -5) { const fudgy = ['brownies', 'blondies'].includes(ctx.recipe.id); b = it.kind === 'cookie' || fudgy ? 0.95 : 0.8; if (it.kind !== 'cookie' && !fudgy) under++; }
        else if (o > 0.55) { wayOver++; b = 0.25; }
        else if (o > 0.25) { over++; b = 0.65; }
        else { b = 1; perfect++; }
        const r = it.B / R.brown;
        color += R.dark ? (r > 2.4 ? 0.1 : r > 1.8 ? 0.5 : 1) : colorScore(r);
        if (r < .45) pale++; else if (r > 2.8) burnt++; else if (r > 1.6) dark++;
      }
      bake += b;
    }
    const n = Math.max(1, items.length);
    bake /= n; color /= n;
    const many = c => c / n >= 0.5 ? '' : 'Some ';
    if (!items.length) { bad('Nothing made it out of the oven'); bake = 0; color = 0; }
    if (oneSide) bad(many(oneSide) + 'never flipped — raw on top');
    if (raw) bad(many(raw) + (raw / n >= .5 ? 'Raw in the middle' : 'raw in the middle'));
    if (under) bad(many(under) + (under / n >= .5 ? 'Underbaked' : 'underbaked'));
    if (wayOver) bad(many(wayOver) + (wayOver / n >= .5 ? 'Way overbaked — dry + hard' : 'way overbaked'));
    if (over) bad(many(over) + (over / n >= .5 ? 'Overbaked — kinda dry' : 'overbaked'));
    if (!R.dark) { if (pale) bad(pale / n / (items[0] && items[0].pancake ? 2 : 1) >= .5 ? 'Pale — needed more color' : 'Some pale spots'); }
    if (burnt) bad(burnt / n >= .5 ? 'Burnt' : 'Some got burnt');
    else if (dark) bad(dark / n >= .5 ? 'Pretty dark' : 'A few too dark');
    if (perfect / n > 0.8) good(R.molten ? 'Molten, oozy center!' : 'Baked perfectly');
    if (R.molten && (over + wayOver) / n >= .5) bad('No lava — it baked all the way through');
    if (!pale && !dark && !burnt && color > .9 && !R.dark) good('Gorgeous color');
    if (ctx.decorated) good('Decorated');

    const overall = recipeScore * .28 + techScore * .22 + bake * .32 + color * .18 + (ctx.decorated ? .03 : 0);
    const stars = clamp(Math.round(overall * 5 * 2) / 2 - (overall < .3 ? .5 : 0), 0, 5);
    return {stars, overall, scores: {Recipe: recipeScore, Technique: techScore, Bake: bake, Color: color}, notes};
  }
  function judgeSimple(ctx) {
    const notes = [], good = t => notes.push({t, good: true}), bad = t => notes.push({t, good: false});
    const R = ctx.recipe, G = ctx.grams;
    let pen = 0;
    for (const id in R.ing) { const want = R.ing[id], got = G[id] || 0, minor = ['salt', 'vanilla'].includes(id);
      if (!got) { bad('Forgot the ' + ING[id].name.toLowerCase()); pen += minor ? .05 : .2; continue; }
      const dev = Math.log(got / want), tol = ING[id].measure === 'spoon' ? .75 : .3;
      if (Math.abs(dev) > tol) { bad((dev > 0 ? 'Too much ' : 'Not enough ') + ING[id].name.toLowerCase()); pen += Math.min(.15, (Math.abs(dev) - tol) * .4); } }
    const recipeScore = clamp(1 - pen, 0, 1); if (recipeScore > .95) good('Measured like a pro');
    let tp = 0, third = 1;
    (ctx.checks || []).forEach(c => { if (c.pass) { if (c.good) good(c.good); } else { bad(c.bad); tp += c.pen || .1; if (c.third) third -= c.third; } });
    const techScore = clamp(1 - tp, 0, 1); third = clamp(third, 0, 1);
    const overall = recipeScore * .4 + techScore * .35 + third * .25;
    const sc = {Recipe: recipeScore, Technique: techScore}; sc[ctx.thirdLabel || 'Texture'] = third;
    return {stars: clamp(Math.round(overall * 10) / 2, 0, 5), overall, scores: sc, notes};
  }
  function judgeMeal(ctx) {
    if (ctx.recipe.stove) return judgeStove(ctx);
    const notes = [], good = t => notes.push({t, good: true}), bad = t => notes.push({t, good: false});
    const R = ctx.recipe, G = ctx.grams, Mm = ctx.meal, P = Mm.pot, Q = Mm.pan;
    let pen = 0;
    for (const id in R.ing) {
      const want = R.ing[id], got = G[id] || 0, minor = ['salt', 'pepper', 'basil'].includes(id);
      if (!got) { bad('Forgot the ' + ING[id].name.toLowerCase()); pen += minor ? .05 : .2; continue; }
      const dev = Math.log(got / want), tol = ING[id].measure === 'spoon' ? .75 : ING[id].measure === 'count' ? .45 : .3;
      if (Math.abs(dev) > tol) { bad((dev > 0 ? 'Too much ' : 'Not enough ') + ING[id].name.toLowerCase()); pen += Math.min(.15, (Math.abs(dev) - tol) * .4) * (minor ? .5 : 1); }
    }
    for (const id in G) if (!(id in R.ing) && G[id] > 5 && id !== 'pasta_water') { bad('Random ' + ING[id].name.toLowerCase() + ' in there??'); pen += .08; }
    if (!P.added) { bad('No pasta?!'); pen += .5; }
    else if (P.type !== R.pasta) { bad(PASTAS[P.type].name + ' instead of ' + PASTAS[R.pasta].name.toLowerCase() + ' — still good'); pen += .04; }
    const recipeScore = clamp(1 - pen, 0, 1);
    if (recipeScore > .95) good('Measured like a pro');
    let tp = 0;
    if (P.gummy) { bad('Pasta went in before the water boiled — gummy'); tp += .12; }
    const wait = Mm.tossAt && P.drainAt ? (Mm.tossAt - P.drainAt) / 60 : 0;
    if (wait > 4) { bad('Drained pasta sat too long — clumpy'); tp += .1; }
    if (R.ing.garlic) { if (Q.garlic < .2) { bad('Raw garlic bite'); tp += .05; } else if (Q.garlic > 2.6) { bad('Burnt garlic — bitter'); tp += .2; } else good('Garlic golden + fragrant'); }
    if (Q.grainy) { bad('Cheese got grainy — heat was too high'); tp += .15; }
    if (Q.scrambled) { bad('The eggs scrambled — pan was too hot'); tp += .2; }
    tp += meatNotes(G, Q, bad, good);
    if (Q.butterBurn > 1.5) { bad('Butter burned'); tp += .08; }
    if (R.sauce === 'roux' && Q.rouxAtMilk !== null && Q.rouxAtMilk < .5) { bad('Didn’t cook the flour first — pasty'); tp += .08; }
    if (R.sauce === 'tomato' && Q.simmer < 8) { bad('Sauce barely simmered — tastes raw'); tp += .1; }
    const th = ctx.thick;
    if (th < .45) { bad('Sauce is thin + watery'); tp += .12; } else if (th < .7) { bad('Sauce a little thin'); tp += .05; }
    else if (th > 1.8) { bad('Sauce is gloopy'); tp += .12; } else if (th > 1.4) { bad('Sauce a little thick'); tp += .05; } else good('Sauce coats the pasta perfectly');
    if ((G.pasta_water || 0) > 0 && !R.ing.pasta_water) good('Used the pasta water trick');
    if (!Mm.tossed) { bad('Never tossed it together'); tp += .1; }
    const techScore = clamp(1 - tp, 0, 1);
    let cook = 0;
    if (P.added) { const r = P.cook / PASTAS[P.type].min;
      if (r < .6) { bad('Crunchy, raw pasta'); cook = .15; } else if (r < .85) { bad('Pasta a little too firm'); cook = .6; } else if (r < .95) cook = .9;
      else if (r <= 1.12) { cook = 1; good('Perfectly al dente'); } else if (r <= 1.3) { bad('Pasta a bit soft'); cook = .7; } else { bad('Mushy pasta'); cook = .3; } }
    let fp = 0;
    if (P.added && !P.salted) { bad('Didn’t salt the pasta water — bland'); fp += .2; }
    if (Q.garlic > 2.6) fp += .25;
    if (R.sauce === 'tomato' && Q.simmer < 8) fp += .15;
    const flavor = clamp(1 - fp, 0, 1);
    if (flavor > .95 && P.added) good('Seasoned right');
    const overall = recipeScore * .25 + techScore * .25 + cook * .3 + flavor * .2;
    return {stars: clamp(Math.round(overall * 10) / 2, 0, 5), overall, scores: {Recipe: recipeScore, Technique: techScore, Pasta: cook, Flavor: flavor}, notes};
  }
  const MEAT_MIN = {chicken: 7, ground_beef: 6, beef_chunks: 6, bacon: 5, shrimp: 2.5, sausage: 6, meatballs: 4};
  function meatNotes(G, Q, bad, good) {
    let tp = 0;
    for (const id in MEAT_MIN) { if (!G[id]) continue; const c = (Q.meat && Q.meat[id]) || 0, mn = MEAT_MIN[id];
      if (c < mn * 0.6) { bad('Undercooked ' + ING[id].name.toLowerCase() + ' — not safe!'); tp += .3; }
      else if (id === 'shrimp' && c > mn * 3) { bad('Rubbery shrimp — overcooked'); tp += .08; } }
    return tp;
  }
  function judgeStove(ctx) {
    const notes = [], good = t => notes.push({t, good: true}), bad = t => notes.push({t, good: false});
    const R = ctx.recipe, st = R.stove, G = ctx.grams, Q = ctx.meal.pan;
    let pen = 0;
    for (const id in R.ing) {
      const want = R.ing[id], got = G[id] || 0, minor = ['salt', 'pepper', 'basil', 'vanilla'].includes(id);
      if (!got) { bad('Forgot the ' + ING[id].name.toLowerCase()); pen += minor ? .05 : .18; continue; }
      const dev = Math.log(got / want), tol = ING[id].measure === 'spoon' ? .75 : ING[id].measure === 'count' ? .45 : .3;
      if (Math.abs(dev) > tol) { bad((dev > 0 ? 'Too much ' : 'Not enough ') + ING[id].name.toLowerCase()); pen += Math.min(.15, (Math.abs(dev) - tol) * .4) * (minor ? .5 : 1); }
    }
    for (const id in G) if (!(id in R.ing) && G[id] > 5) { bad('Random ' + ING[id].name.toLowerCase() + ' in there??'); pen += .08; }
    const recipeScore = clamp(1 - pen, 0, 1); if (recipeScore > .95) good('Measured like a pro');
    let tp = meatNotes(G, Q, bad, good);
    if (R.ing.garlic) { if (Q.garlic > 2.6) { bad('Burnt garlic — bitter'); tp += .2; } }
    if (Q.grainy) { bad('Cheese got grainy — heat was too high'); tp += .15; }
    if (Q.burn > 1) { bad(st.style === 'melt' ? 'Scorched it — too hot' : 'Burnt on the bottom'); tp += .2; }
    if (st.noBoil && Q.boiled > 1) { bad('Boiled too hard — skin on top'); tp += .06; }
    const techScore = clamp(1 - tp, 0, 1);
    let cook = 1, label = 'Cook';
    if (st.style === 'candy') { label = 'Temp';
      const d = (Q.maxT || 70) - st.temp;
      if (Math.abs(d) <= 4) { cook = 1; good('Hit ' + st.temp + '°F perfectly'); } else if (d < -10) { cook = .3; bad('Didn’t get hot enough — it won’t set'); } else if (d < -4) { cook = .7; bad('A little soft'); }
      else if (d > 12) { cook = .25; bad('Way too hot — hard + burnt sugar'); } else { cook = .7; bad('A little too firm'); } }
    else if (st.style === 'melt') { label = 'Melt';
      if ((Q.maxT || 70) < 100) { cook = .5; bad('Never fully melted'); } else if ((Q.maxT || 0) > 150) { cook = .3; } else { cook = 1; good('Smooth + glossy'); } }
    else {
      const r = (Q.cook || 0) / st.min;
      if (r < .5) { cook = .2; bad('Undercooked'); } else if (r < .8) { cook = .65; bad('A little undercooked'); }
      else if (r <= (st.eggy ? 1.6 : 1.6)) { cook = 1; good(st.eggy ? 'Soft + fluffy' : 'Cooked perfectly'); }
      else if (r <= 2.4) { cook = .65; bad(st.eggy ? 'Rubbery eggs' : 'Overcooked'); } else { cook = .3; bad(st.eggy ? 'Super rubbery eggs' : 'Way overcooked'); }
      if (st.brown !== undefined && st.style === 'fry') { const b = Q.brown || 0;
        if (st.eggy) { if (b > .6) { bad('Browned — scrambled eggs should stay soft'); cook -= .2; } }
        else if (b > st.brown * 2.4) { bad('Burnt'); cook -= .4; } else if (b < st.brown * 0.3 && st.brown > .4) { bad('Pale — needed more sear'); cook -= .15; } else if (b > .3) good('Nice sear'); }
      cook = clamp(cook, 0, 1);
    }
    let fp = 0;
    if (Q.garlic > 2.6) fp += .25; if (Q.burn > 1) fp += .3;
    if (R.ing.salt && !G.salt) fp += .15;
    const flavor = clamp(1 - fp, 0, 1);
    const overall = recipeScore * .3 + techScore * .25 + cook * .3 + flavor * .15;
    const sc = {Recipe: recipeScore, Technique: techScore}; sc[label] = cook; sc.Flavor = flavor;
    return {stars: clamp(Math.round(overall * 10) / 2, 0, 5), overall, scores: sc, notes};
  }
  function colorScore(r) {
    if (r < .3) return .15; if (r < .45) return .4; if (r < .75) return .75;
    if (r <= 1.35) return 1; if (r < 1.9) return .65; if (r < 2.8) return .3; return .05;
  }

  return {composition, bakedColor, calibrate, update, updatePancake, makeCookie, makeCutout, makePanFill, makePancake, makeLoaf,
    visual, judge, judgeMeal, judgeSimple, makeToast, makeMacaron, makeGriddleItem, makeChoux, cutterInfo, setPanShape, ROOM, clamp, lerp};
})();
