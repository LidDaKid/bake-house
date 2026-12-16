// builds the 3D kitchen + all objects
const K = (() => {
  const TOP = 0.94;          // counter top height
  const BACK = -1.6;         // back wall z
  const FRONT = -0.96;       // counter front z
  let renderer, scene, camera;
  const pickables = [];
  const R = {};              // references

  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const views = {
    title:  {pos: V3(-0.2, 1.75, 1.6),  tgt: V3(0.1, 1.15, -1.3)},
    prep:   {pos: V3(-1.2, 1.55, 0.0), tgt: V3(-1.2, 0.98, -1.3)},
    bowl:   {pos: V3(0.08, 1.48, -0.45), tgt: V3(0.08, 0.95, -1.2)},
    work:   {pos: V3(0.5, 1.62, -0.28),  tgt: V3(0.5, 0.94, -1.22)},
    stove:  {pos: V3(1.78, 1.62, -0.38), tgt: V3(1.95, 0.94, -1.25)},
    oven:   {pos: V3(1.78, 0.98, 0.25),  tgt: V3(1.78, 0.42, -1.25)},
    rack:   {pos: V3(2.62, 1.45, -0.55), tgt: V3(2.62, 0.95, -1.27)},
    fridge: {pos: V3(-3.05, 1.3, 0.25), tgt: V3(-3.6, 1.0, -1.2)},
    cabinet: {pos: V3(-2.0, 1.74, -0.12), tgt: V3(-2.0, 1.84, -1.5)},
    dinner: {pos: V3(2.6, 1.5, -0.45), tgt: V3(2.6, 1.18, -1.45)},
  };

  // ---------- helpers ----------
  function std(color, rough = .6, metal = 0, extra = {}) {
    return new THREE.MeshStandardMaterial(Object.assign({color, roughness: rough, metalness: metal}, extra));
  }
  function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    (parent || scene).add(m); return m;
  }
  function box(w, h, d, mat, x, y, z, parent) { return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent); }
  function cyl(rt, rb, h, mat, x, y, z, parent, seg = 32) { return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat, x, y, z, parent); }
  function group(x = 0, y = 0, z = 0, parent) { const g = new THREE.Group(); g.position.set(x, y, z); (parent || scene).add(g); return g; }
  function pick(obj, id, tip) {
    obj.userData.pick = id; obj.userData.tip = tip;
    obj.traverse(o => { if (o.isMesh) { o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone(); } });
    pickables.push(obj); return obj;
  }
  function highlight(obj, on) {
    if (!obj) return;
    obj.traverse(o => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      if (!m.emissive) return;
      if (on) { if (m.userData.e0 === undefined) m.userData.e0 = m.emissive.getHex(); m.emissive.setHex(0x3a1a28); }
      else if (m.userData.e0 !== undefined) m.emissive.setHex(m.userData.e0);
    }); });
  }

  // ---------- init ----------
  function init(el) {
    THREE.ColorManagement.legacyMode = false;
    let gfx = 'low'; try { gfx = localStorage.getItem('bakehouse-gfx') || 'low'; } catch (e) {}
    if (!['low', 'med', 'high'].includes(gfx)) gfx = 'low';
    const low = gfx === 'low'; R.low = low; R.gfx = gfx;
    renderer = new THREE.WebGLRenderer({antialias: !low, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
    renderer.setPixelRatio(low ? Math.min(devicePixelRatio, 1) * 0.75 : Math.min(devicePixelRatio, 1));
    renderer.setSize(innerWidth, innerHeight);
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !low;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    el.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x1a1214);
    camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.02, 40);
    camera.position.copy(views.title.pos); camera.lookAt(views.title.tgt);
    addEventListener('resize', () => {
      renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    });

    envMap(); lights(); room(); counters(); range(); ingredients(); bowlAndScale(); tools(); bakeware(); decor();
    addContacts();
    return {renderer, scene, camera};
  }

  function envMap() {
    const pm = new THREE.PMREMGenerator(renderer);
    const es = new THREE.Scene();
    const roomM = new THREE.MeshBasicMaterial({color: 0x6a5048, side: THREE.BackSide});
    const r = new THREE.Mesh(new THREE.BoxGeometry(10, 5, 10), roomM); r.position.y = 2; es.add(r);
    const panel = (c, x, y, z, w, h, ry = 0, rx = 0) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({color: c, side: THREE.DoubleSide})); p.position.set(x, y, z); p.rotation.set(rx, ry, 0); es.add(p); };
    panel(0xfff0dd, 0, 4.4, 0, 4, 2, 0, Math.PI / 2);
    panel(0xb0c4ff, 0, 2, -4.9, 2, 1.5);
    panel(0xffe0c0, 4.9, 2, 0, 3, 1.5, -Math.PI / 2);
    panel(0xffe8d8, -4.9, 2, 1, 2, 1.5, Math.PI / 2);
    const t = pm.fromScene(es, 0.04).texture;
    scene.environment = t;
  }

  function lights() {
    scene.add(new THREE.HemisphereLight(0xfff2e8, 0x3a2a24, 0.85));
    const mk = (x, z, tx, tz, inten, shadow) => {
      const s = new THREE.SpotLight(0xffe3c4, inten, 7, 0.95, 0.7, 1.2);
      s.position.set(x, 2.62, z); s.target.position.set(tx, TOP, tz); scene.add(s, s.target);
      if (shadow) { s.castShadow = true; s.shadow.mapSize.set(R.gfx === 'high' ? 2048 : 1024, R.gfx === 'high' ? 2048 : 1024); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.01; }
      return s;
    };
    mk(-1.2, 0.2, -1.2, -1.2, 1.35, false);
    mk(0.9, 0.2, 0.8, -1.2, 1.45, true);
    // under-cabinet warm strips
    // window moonlight
    // oven interior light
    R.ovenLight = new THREE.PointLight(0xffb060, 0, 0.9, 2); R.ovenLight.position.set(1.78, 0.7, -1.25); scene.add(R.ovenLight);
  }

  // ---------- room ----------
  function room() {
    const floor = mesh(new THREE.PlaneGeometry(9, 6), std(0xffffff, .55, 0, {map: TX.woodFloor()}), 0, 0, 1.2);
    floor.rotation.x = -Math.PI / 2;
    const wallTex = TX.wall([238, 226, 222]);
    const wm = std(0xffffff, .9, 0, {map: wallTex});
    const wallPiece = (w, h, x, y) => { const m = mesh(new THREE.PlaneGeometry(w, h), wm, x, y, BACK); m.castShadow = false; };
    // window opening x -0.8..0.8, y 1.15..2.1
    wallPiece(3.2, 2.8, -2.4, 1.4); wallPiece(3.2, 2.8, 2.4, 1.4);
    wallPiece(1.6, 1.15, 0, 0.575); wallPiece(1.6, 0.7, 0, 2.45);
    const side = (x, ry) => { const m = mesh(new THREE.PlaneGeometry(6, 2.8), wm, x, 1.4, 1.4); m.rotation.y = ry; };
    side(-4, Math.PI / 2); side(4, -Math.PI / 2);
    const ceil = mesh(new THREE.PlaneGeometry(9, 6), std(0xf4ece6, .95), 0, 2.8, 1.4); ceil.rotation.x = Math.PI / 2;

    // backsplash tiles (black w/ light grout)
    const tm = std(0xffffff, .25, 0, {map: TX.tiles()});
    const sp = (w, h, x, y) => { const t = TX.tiles(); t.repeat.set(w * 4.2, h * 4.2); const m = mesh(new THREE.PlaneGeometry(w, h),
      std(0xffffff, .22, 0, {map: t}), x, y, BACK + 0.004); m.castShadow = false; };
    sp(2.4, 0.61, -2.0, TOP + .305); sp(2.4, 0.61, 2.0, TOP + .305); sp(1.6, 0.21, 0, TOP + .105);

    // window
    const sky = mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshBasicMaterial({map: TX.nightSky()}), 0, 1.65, BACK - 0.45);
    sky.castShadow = sky.receiveShadow = false;
    const fr = std(0xf7f1ec, .5);
    box(1.7, 0.06, 0.12, fr, 0, 2.12, BACK + 0.01); box(1.72, 0.04, 0.2, std(0xf7f1ec, .4), 0, 1.15, BACK + 0.04);
    box(0.06, 1.0, 0.12, fr, -0.82, 1.63, BACK + 0.01); box(0.06, 1.0, 0.12, fr, 0.82, 1.63, BACK + 0.01);
    box(0.03, 0.95, 0.06, fr, 0, 1.63, BACK + 0.01); box(1.6, 0.03, 0.06, fr, 0, 1.63, BACK + 0.01);
    const glass = mesh(new THREE.PlaneGeometry(1.6, 0.95), new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .05,
      transmission: 0, transparent: true, opacity: .12, metalness: 0}), 0, 1.63, BACK - 0.01);
    glass.castShadow = false;
    // snow outside
    const N = 500, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - .5) * 2.2; pos[i * 3 + 1] = 1.0 + Math.random() * 1.4; pos[i * 3 + 2] = BACK - 0.1 - Math.random() * 0.3; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    R.snow = new THREE.Points(sg, new THREE.PointsMaterial({color: 0xffffff, size: 0.012, transparent: true, opacity: .85}));
    scene.add(R.snow);
  }

  // ---------- cabinets / counters ----------
  function counters() {
    const cabCol = 0x6b1a26; // oxblood
    const cab = std(0xffffff, .55, 0, {map: TX.paint([70, 16, 26])});
    const handle = std(0x1c1418, .35, .6);
    const top = std(0xffffff, .18, 0, {map: TX.marble()});
    const cabIn = std(0xe2e2e2, .6, 0, {map: TX.paint([70, 16, 26])});
    const shaker = (w, h, x, y, z, parent) => {
      const g = group(x, y, z, parent), fw = Math.min(0.055, w * 0.16, h * 0.2);
      box(w - 0.004, h - 0.004, 0.012, cabIn, 0, 0, -0.004, g);
      box(w, fw, 0.022, cab, 0, h / 2 - fw / 2, 0, g); box(w, fw, 0.022, cab, 0, -h / 2 + fw / 2, 0, g);
      box(fw, h - 2 * fw, 0.022, cab, -w / 2 + fw / 2, 0, 0, g); box(fw, h - 2 * fw, 0.022, cab, w / 2 - fw / 2, 0, 0, g);
      // little bevel strip inside the frame
      const bv = std(0xd0d0d0, .6, 0, {map: TX.paint([60, 12, 20])}), iw = w - 2 * fw, ih = h - 2 * fw;
      box(iw, 0.006, 0.014, bv, 0, ih / 2 - 0.003, 0.001, g); box(iw, 0.006, 0.014, bv, 0, -ih / 2 + 0.003, 0.001, g);
      box(0.006, ih, 0.014, bv, -iw / 2 + 0.003, 0, 0.001, g); box(0.006, ih, 0.014, bv, iw / 2 - 0.003, 0, 0.001, g);
      return g;
    };
    const pull = (len, vertical, x, y, z, parent) => {
      const g = group(x, y, z, parent), bar = cyl(0.0055, 0.0055, len, handle, 0, 0, 0.024, g, 12);
      if (!vertical) bar.rotation.z = Math.PI / 2;
      [-1, 1].forEach(s => { const p = cyl(0.0042, 0.005, 0.026, handle, vertical ? 0 : s * len * 0.38, vertical ? s * len * 0.38 : 0, 0.012, g, 10); p.rotation.x = Math.PI / 2; });
      return g;
    };
    const baseCab = (x0, x1) => {
      const w = x1 - x0, cx = (x0 + x1) / 2;
      box(w, 0.1, 0.58, std(0x1c1418, .8), cx, 0.05, (BACK + FRONT) / 2 - 0.02);
      box(w, TOP - 0.14, 0.6, cab, cx, 0.1 + (TOP - 0.14) / 2, (BACK + FRONT) / 2 - 0.02);
      const n = Math.max(1, Math.round(w / 0.5)), dw = w / n;
      for (let i = 0; i < n; i++) {
        const dx = x0 + dw * (i + .5);
        shaker(dw - 0.012, 0.16, dx, TOP - 0.13, FRONT + 0.006);
        shaker(dw - 0.012, 0.58, dx, 0.42, FRONT + 0.006);
        pull(0.13, false, dx, TOP - 0.13, FRONT + 0.017);
        pull(0.13, true, dx + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), 0.6, FRONT + 0.017);
      }
      const t = box(w + 0.02, 0.04, 0.66, top, cx, TOP - 0.02, (BACK + FRONT) / 2 + 0.01);
      t.material = top.clone(); t.material.map = t.material.map.clone(); t.material.map.needsUpdate = true;
      t.material.map.repeat.set(w / 2, 0.7);
      const edge = cyl(0.02, 0.02, w + 0.02, std(0xf1eeea, .2), cx, TOP - 0.02, (BACK + FRONT) / 2 + 0.34, null, 20); edge.rotation.z = Math.PI / 2;
    };
    baseCab(-3.2, 1.4); baseCab(2.16, 3.2);
    // upper cabinets
    const up = (x0, x1) => { const w = x1 - x0, cx = (x0 + x1) / 2;
      box(w, 0.78, 0.34, cab, cx, 1.95, BACK + 0.17);
      const n = Math.max(1, Math.round(w / 0.5)), dw = w / n;
      for (let i = 0; i < n; i++) { const dx = x0 + dw * (i + .5);
        shaker(dw - 0.012, 0.76, dx, 1.95, BACK + 0.346);
        pull(0.13, true, dx + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), 1.66, BACK + 0.357); }
    };
    // left upper cabinet opens up into the big pantry
    { const x0 = -3.2, x1 = -1.0, w = x1 - x0, cx = (x0 + x1) / 2, inner = std(0xe8d9c4, .85);
      box(w, 0.78, 0.02, inner, cx, 1.95, BACK + 0.01);
      box(w, 0.02, 0.34, cab, cx, 1.56, BACK + 0.17); box(w, 0.02, 0.34, cab, cx, 2.34, BACK + 0.17);
      box(0.02, 0.78, 0.34, cab, x0 + 0.01, 1.95, BACK + 0.17); box(0.02, 0.78, 0.34, cab, x1 - 0.01, 1.95, BACK + 0.17);
      [1.82, 2.08].forEach(y => box(w - 0.04, 0.015, 0.3, inner, cx, y, BACK + 0.16));
      R.cabShelves = [1.57, 1.828, 2.088]; R.cabDoors = [];
      const n = 4, dw = w / n;
      for (let i = 0; i < n; i++) { const g = group(x0 + dw * i, 1.95, BACK + 0.345); shaker(dw - 0.012, 0.76, dw / 2, 0, 0, g); pull(0.13, true, dw - 0.05, -0.29, 0.011, g); R.cabDoors.push(g); }
      const cl = new THREE.PointLight(0xfff2e0, 0, 1.6, 2); cl.position.set(cx, 2.2, BACK + 0.25); scene.add(cl); R.cabLight = cl; }
    up(2.25, 3.2);
    // fridge
    const fm = std(0xf6f1ee, .3, .1), fin = std(0xf4f6f7, .5);
    const fz = BACK + 0.36, fx = -3.6;
    box(0.76, 1.85, 0.03, fm, fx, 0.93, BACK + 0.015);                 // back
    box(0.03, 1.85, 0.7, fm, fx - 0.365, 0.93, fz); box(0.03, 1.85, 0.7, fm, fx + 0.365, 0.93, fz); // sides
    box(0.76, 0.05, 0.7, fm, fx, 1.835, fz); box(0.76, 0.1, 0.7, fm, fx, 0.05, fz);           // top / base
    box(0.7, 1.7, 0.01, fin, fx, 0.93, BACK + 0.035);
    const glass = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .1, transparent: true, opacity: .35});
    R.fridgeShelves = [0.5, 0.82, 1.14, 1.46];
    R.fridgeShelves.forEach(y => box(0.7, 0.008, 0.6, glass, fx, y, fz - 0.02));
    const fl = new THREE.PointLight(0xfff6e8, 0, 1.2, 2); fl.position.set(fx, 1.6, fz); scene.add(fl); R.fridgeLight = fl;
    const door = group(fx - 0.38, 0, BACK + 0.72);
    box(0.76, 1.85, 0.05, fm, 0.38, 0.93, 0.0, door);
    box(0.03, 0.4, 0.04, handle, 0.7, 1.5, 0.045, door); box(0.03, 0.4, 0.04, handle, 0.7, 0.95, 0.045, door);
    [0.45, 0.95, 1.4].forEach(y => box(0.6, 0.06, 0.08, fin, 0.38, y, -0.06, door));
    R.fridgeDoor = door;
  }

  // ---------- range (stove + oven) ----------
  function range() {
    const x0 = 1.4, x1 = 2.16, cx = 1.78, w = x1 - x0;
    const steel = std(0xc9c6c4, .32, .85);
    const dark = std(0x18161a, .35, .3);
    R.oven = {};
    // body sides/back/bottom (hollow cavity visible through door)
    box(0.02, 0.9, 0.62, steel, x0 + 0.01, 0.47, -1.28); box(0.02, 0.9, 0.62, steel, x1 - 0.01, 0.47, -1.28);
    box(w, 0.12, 0.62, steel, cx, 0.06, -1.28);
    box(w, 0.12, 0.04, steel, cx, 0.86, FRONT + 0.0); // control strip
    // cavity
    const cav = std(0x2a2628, .7, .2);
    box(w - 0.04, 0.66, 0.02, cav, cx, 0.46, -1.57); box(w - 0.04, 0.02, 0.58, cav, cx, 0.13, -1.28);
    box(w - 0.04, 0.02, 0.58, cav, cx, 0.79, -1.28);
    box(0.02, 0.66, 0.58, cav, x0 + 0.03, 0.46, -1.28); box(0.02, 0.66, 0.58, cav, x1 - 0.03, 0.46, -1.28);
    // heating element glow (bottom)
    R.oven.element = mesh(new THREE.TorusGeometry(0.2, 0.006, 8, 40), std(0x331a10, .5, .3, {emissive: 0x000000}), cx, 0.15, -1.28);
    R.oven.element.rotation.x = Math.PI / 2; R.oven.element.scale.set(1.3, 1, 1);
    // racks
    const wire = std(0xbdb8b4, .3, .9);
    for (let i = 0; i < 9; i++) cyl(0.003, 0.003, 0.54, wire, cx, 0.37, -1.03 - i * 0.065, null, 6).rotation.z = Math.PI / 2;
    box(0.66, 0.006, 0.006, wire, cx, 0.37, -1.03); box(0.66, 0.006, 0.006, wire, cx, 0.37, -1.55);
    R.oven.rackY = 0.375; R.oven.center = V3(cx, 0.375, -1.29);
    // door (hinged at bottom front)
    const door = group(cx, 0.12, FRONT + 0.02);
    const glassM = new THREE.MeshPhysicalMaterial({color: 0x221a18, roughness: .05, metalness: .1, transparent: true, opacity: .38});
    box(w - 0.01, 0.1, 0.035, dark, 0, 0.05, 0, door);
    box(w - 0.01, 0.13, 0.035, dark, 0, 0.6, 0, door);
    box(0.11, 0.45, 0.035, dark, -(w / 2 - 0.06), 0.325, 0, door); box(0.11, 0.45, 0.035, dark, (w / 2 - 0.06), 0.325, 0, door);
    const g = mesh(new THREE.PlaneGeometry(w - 0.22, 0.45), glassM, 0, 0.325, 0.012, door); g.castShadow = false;
    const hb = cyl(0.012, 0.012, w - 0.12, steel, 0, 0.6, 0.06, door); hb.rotation.z = Math.PI / 2;
    box(0.02, 0.02, 0.05, steel, -(w / 2 - 0.1), 0.6, 0.035, door); box(0.02, 0.02, 0.05, steel, (w / 2 - 0.1), 0.6, 0.035, door);
    R.oven.door = pick(door, 'ovenDoor', 'Oven door');
    // control panel with display
    const lcd = TX.cv(256, 64); R.oven.lcd = lcd; R.oven.lcdTex = TX.tex(lcd);
    const lp = mesh(new THREE.PlaneGeometry(0.16, 0.04), new THREE.MeshBasicMaterial({map: R.oven.lcdTex}), cx, 0.86, FRONT + 0.022);
    lp.castShadow = false;
    drawOvenLCD('OFF', '');
    // cooktop
    box(w, 0.025, 0.62, std(0x121014, .12, .2), cx, TOP - 0.012, -1.28);
    R.burners = [];
    const bpos = [[cx - 0.18, -1.12], [cx + 0.18, -1.12], [cx - 0.18, -1.43], [cx + 0.18, -1.43]];
    bpos.forEach(([bx, bz], i) => {
      const r = i < 2 ? 0.1 : 0.075;
      const ring = mesh(new THREE.TorusGeometry(r, 0.006, 8, 48), std(0x301810, .6, .1, {emissive: 0x000000}), bx, TOP + 0.002, bz);
      ring.rotation.x = Math.PI / 2;
      const ring2 = mesh(new THREE.TorusGeometry(r * .6, 0.005, 8, 40), ring.material, bx, TOP + 0.002, bz); ring2.rotation.x = Math.PI / 2;
      R.burners.push(ring);
    });
    // knobs
    R.knobs = [];
    for (let i = 0; i < 4; i++) {
      const k = cyl(0.018, 0.02, 0.025, dark, cx - 0.27 + i * 0.07 + (i > 1 ? 0.27 : 0), 0.86, FRONT + 0.03, null, 20);
      k.rotation.x = Math.PI / 2; R.knobs.push(k);
    }
    // hood
    const hood = std(0xc9c6c4, .35, .8);
    box(0.8, 0.16, 0.48, hood, cx, 1.62, BACK + 0.24);
    const hc = cyl(0.12, 0.2, 0.5, hood, cx, 1.95, BACK + 0.2, null, 4); hc.rotation.y = Math.PI / 4; hc.scale.set(1.6, 1, 0.9);
  }

  function drawOvenLCD(main, sub, hot) {
    const c = R.oven.lcd, g = c.getContext('2d');
    g.fillStyle = '#0c0f0d'; g.fillRect(0, 0, 256, 64);
    g.fillStyle = hot ? '#ff8a4a' : '#7df0a0'; g.font = '700 34px Courier New, monospace'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.fillText(main, 14, 33);
    g.textAlign = 'right'; g.font = '700 24px Courier New, monospace'; g.fillText(sub, 244, 33);
    R.oven.lcdTex.needsUpdate = true;
  }

  // ---------- ingredients ----------
  function ingredients() {
    R.ing = {};
    const place = {
      // back row (z -1.42)
      flour: [-1.72, -1.42], sugar: [-1.54, -1.42], brown_sugar: [-1.37, -1.42], cocoa: [-1.22, -1.43], chips: [-1.08, -1.42],
      milk: [-0.92, -1.43], oil: [-0.78, -1.44], water: [-0.64, -1.43], molasses: [-0.5, -1.44],
      // front row (z -1.13)
      butter: [-1.7, -1.13], egg: [-1.45, -1.12], vanilla: [-1.25, -1.12], baking_soda: [-1.12, -1.12], baking_powder: [-0.99, -1.12],
      salt: [-0.87, -1.12], yeast: [-0.76, -1.1], cinnamon: [-0.66, -1.1], ginger: [-0.56, -1.1],
      // shelves (z -1.53)
      oats: [-1.8, -1.53], powdered_sugar: [-1.63, -1.53], pumpkin: [-1.48, -1.53], cornmeal: [-1.34, -1.53], cake_mix: [-1.19, -1.53], red_coloring: [-1.065, -1.53], vinegar: [-0.975, -1.53],
      blueberries: [-0.27, -1.12],
      // fridge
      cream_cheese: [-3.78, -1.3], sour_cream: [-3.6, -1.3], strawberries: [-3.42, -1.28],
      lemon: [-3.78, -1.3], lime: [-3.6, -1.3], apple: [-3.42, -1.3],
      condensed_milk: [-3.78, -1.3], egg_whites: [-3.6, -1.3], almond_flour: [-3.42, -1.3],
      poppy: [-3.78, -1.3],
      // dinner shelves (right of the stove)
      pasta_fettuccine: [2.36, -1.53], pasta_spaghetti: [2.45, -1.53], pasta_penne: [2.54, -1.53], pasta_elbow: [2.63, -1.53], crushed_tomatoes: [2.74, -1.53], heavy_cream: [2.86, -1.53],
      garlic: [2.37, -1.53], parmesan: [2.5, -1.53], cheddar: [2.63, -1.53], pepper: [2.75, -1.53], olive_oil: [2.86, -1.53], basil: [2.27, -1.5],
      peanut_butter: [-1.79, -1.53], honey: [-1.63, -1.53], cream_of_tartar: [-1.49, -1.53], sprinkles: [-1.35, -1.53], evap_milk: [-1.2, -1.53], white_chips: [-1.05, -1.53], gel_colors: [-0.95, -1.53],
    };
    const lab = (text, bg, fg, extra = {}) => std(0xffffff, .65, 0, {map: TX.label(Object.assign({text, bg, fg}, extra))});
    const plain = c => std(c, .6);
    const clampN = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;
    const deform = (geo, fn) => { const p = geo.attributes.position, v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); fn(v); p.setXYZ(i, v.x, v.y, v.z); } geo.computeVertexNormals(); return geo; };
    const roundBox = (w, h, d, r, seg = 6) => { const inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r), c = new THREE.Vector3();
      return deform(new THREE.BoxGeometry(w, h, d, seg, seg, seg), v => { c.set(clampN(v.x, -inner.x, inner.x), clampN(v.y, -inner.y, inner.y), clampN(v.z, -inner.z, inner.z));
        const off = v.clone().sub(c); if (off.lengthSq() > 1e-12) v.copy(c.add(off.setLength(r))); }); };
    const lathe = (pts, seg = 40) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
    const boxPkg = (id, w, h, d, labelMat, sideCol, topCol) => {
      const [x, z] = place[id]; const g = group(x, TOP, z);
      const side = plain(sideCol), topm = plain(topCol || sideCol);
      mesh(roundBox(w, h, d, Math.min(w, d) * 0.07), [side, side, topm, topm, labelMat, side], 0, h / 2, 0, g);
      return g;
    };
    // slouchy paper bag: bulgy sides, pinched + folded top, a little crumpled
    const bag = (id, w, h, d, text, bg, fg, band) => {
      const [x, z] = place[id]; const g = group(x, TOP, z);
      const lm = lab(text, bg, fg, {band, w: 256, h: 384, size: 54}), side = std(new THREE.Color(bg), .8);
      const geo = deform(new THREE.BoxGeometry(w, h, d, 6, 16, 5), v => {
        const ny = (v.y + h / 2) / h, top = ny > 0.8 ? (ny - 0.8) / 0.2 : 0;
        const bulge = 1 + 0.09 * Math.sin(Math.PI * Math.min(ny, 0.85) / 0.85);
        v.x *= bulge * (1 + 0.05 * top); v.z *= bulge * (1 - 0.86 * top);
        v.z += (TX.fbm(v.x * 70 + 3, v.y * 70, 2) - .5) * 0.006; v.x += (TX.fbm(v.z * 70, v.y * 60 + 9, 2) - .5) * 0.004;
      });
      const m = mesh(geo, [side, side, side, side, lm, side], 0, h / 2, 0, g); m.rotation.z = (Math.random() - .5) * 0.04;
      const fold = mesh(roundBox(w * 1.06, 0.022, 0.01, 0.003, 3), side, 0, h - 0.006, 0.003, g); fold.rotation.x = -0.35;
      return g;
    };
    // tin / jar: rims + lid
    const can = (id, r, h, text, bg, fg, lidCol, opt = {}) => {
      const [x, z] = place[id]; const g = group(x, TOP, z);
      const lm = lab(text, bg, fg, Object.assign({w: 512, h: 256, size: 64}, opt));
      lm.map.wrapS = THREE.RepeatWrapping; lm.map.repeat.x = 1; lm.map.offset.x = 0.25;
      const metal = std(lidCol, .3, .6);
      mesh(new THREE.CylinderGeometry(r, r, h, 40, 1, true), lm, 0, h / 2, 0, g);
      mesh(lathe([[0, 0], [r * 0.98, 0], [r, 0.004], [r, 0.006]]), metal, 0, 0, 0, g);
      mesh(lathe([[0, 0.01], [r * 1.03, 0.01], [r * 1.05, 0.004], [r * 1.05, -0.006], [r * 1.0, -0.008]]), metal, 0, h + 0.004, 0, g);
      const rim = mesh(new THREE.TorusGeometry(r * 1.01, 0.0022, 6, 40), metal, 0, 0.004, 0, g); rim.rotation.x = Math.PI / 2;
      return g;
    };
    const jar = (id, r, h, text, bg, fg, lidCol, bodyCol) => {
      const [x, z] = place[id]; const g = group(x, TOP, z);
      mesh(lathe([[0, 0], [r * 0.9, 0], [r, 0.008], [r, h * 0.8], [r * 0.88, h * 0.9], [r * 0.82, h * 0.92], [r * 0.82, h]]), std(bodyCol, .35), 0, 0, 0, g);
      const lm = lab(text, bg, fg, {w: 512, h: 256, size: 60}); lm.map.wrapS = THREE.RepeatWrapping; lm.map.offset.x = .25;
      mesh(new THREE.CylinderGeometry(r * 1.004, r * 1.004, h * 0.5, 40, 1, true), lm, 0, h * 0.42, 0, g);
      const lid = mesh(lathe([[0, 0.022], [r * 0.86, 0.022], [r * 0.88, 0.019], [r * 0.88, 0], [r * 0.84, 0]], 40), std(lidCol, .4), 0, h - 0.004, 0, g);
      return g;
    };
    // glass bottle with a real shoulder + neck
    const bottle = (id, r, h, neckR, text, bg, fg, glassCol, liquidCol, capCol) => {
      const [x, z] = place[id]; const g = group(x, TOP, z);
      const gm = new THREE.MeshPhysicalMaterial({color: glassCol, roughness: .08, metalness: 0, transparent: true, opacity: .5, side: THREE.DoubleSide});
      mesh(lathe([[0, 0], [r * 0.94, 0], [r, 0.006], [r, h * 0.66], [r * 0.93, h * 0.76], [neckR * 1.3, h * 0.92], [neckR, h * 1.0], [neckR, h * 1.14]]), gm, 0, 0, 0, g);
      if (liquidCol) mesh(lathe([[0, 0.003], [r * 0.9, 0.003], [r * 0.92, 0.008], [r * 0.92, h * 0.6], [0, h * 0.6]]), std(liquidCol, .15), 0, 0, 0, g);
      mesh(lathe([[0, h * 0.1], [neckR * 1.18, h * 0.1], [neckR * 1.18, 0.002], [neckR * 1.1, 0]], 24), std(capCol, .45), 0, h * 1.1, 0, g);
      if (text) { const lm = lab(text, bg, fg, {w: 512, h: 256, size: 70}); lm.map.offset.x = .25; lm.map.wrapS = THREE.RepeatWrapping;
        mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, h * .42, 40, 1, true), lm, 0, h * .34, 0, g); }
      return g;
    };
    R.kitHelpers = {roundBox, lathe, deform};

    R.ing.flour = bag('flour', 0.15, 0.24, 0.09, 'FLOUR', '#f4f0e8', '#2a4f8a', '#cfdcf0');
    R.ing.sugar = bag('sugar', 0.14, 0.22, 0.085, 'SUGAR', '#fbfbfb', '#d23e6e', '#f8d2df');
    R.ing.brown_sugar = bag('brown_sugar', 0.13, 0.2, 0.08, 'BROWN\nSUGAR', '#c79a68', '#3a2112', '#e7cfa8');
    R.ing.cocoa = can('cocoa', 0.045, 0.13, 'COCOA', '#5a3322', '#f3e2c8', 0xc0a070);
    R.ing.chips = bag('chips', 0.12, 0.18, 0.05, 'CHOC\nCHIPS', '#3a2113', '#ffd34a', '#5a3622');
    // milk jug
    { const [x, z] = place.milk; const g = group(x, TOP, z);
      const lm = lab('MILK', '#ffffff', '#3a6fb8', {band: '#dbe8f8', w: 256, h: 384});
      const wm = new THREE.MeshPhysicalMaterial({color: 0xfbfbf6, roughness: .35, transmission: 0, clearcoat: .3});
      mesh(roundBox(0.1, 0.19, 0.1, 0.02), [wm, wm, wm, wm, lm, wm], 0, 0.095, 0, g);
      mesh(lathe([[0.045, 0], [0.04, 0.02], [0.022, 0.045], [0.02, 0.055]], 28), wm, 0, 0.185, 0, g);
      mesh(lathe([[0, 0.02], [0.022, 0.02], [0.023, 0.017], [0.023, 0], [0.021, 0]], 24), std(0x3a6fb8, .4), 0, 0.238, 0, g);
      const hd = mesh(new THREE.TorusGeometry(0.035, 0.009, 8, 20, Math.PI * 0.95), wm, 0.03, 0.15, 0, g); hd.rotation.set(0, Math.PI / 2, -Math.PI / 2 + 0.3);
      R.ing.milk = g; }
    R.ing.oil = bottle('oil', 0.035, 0.2, 0.014, 'OIL', '#f6e7a8', '#6b5a10', 0xfff3b0, 0xe8c94f, 0xe8c94f);
    // water pitcher
    { const [x, z] = place.water; const g = group(x, TOP, z);
      const gm = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .05, transparent: true, opacity: .3});
      mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.18, 32, 1, true), gm, 0, 0.09, 0, g);
      mesh(new THREE.CylinderGeometry(0.05, 0.046, 0.13, 32), new THREE.MeshPhysicalMaterial({color: 0xbfe0f0, roughness: .05, transparent: true, opacity: .45}), 0, 0.068, 0, g);
      const h = mesh(new THREE.TorusGeometry(0.04, 0.008, 8, 20, Math.PI), gm, 0.055, 0.1, 0, g); h.rotation.z = -Math.PI / 2;
      R.ing.water = g; }
    R.ing.molasses = jar('molasses', 0.04, 0.12, 'MOLASSES', '#f0e0b0', '#4a2008', 0x2b1408, 0x2a1408);
    // butter dish
    { const [x, z] = place.butter; const g = group(x, TOP, z);
      const dish = mesh(lathe([[0, 0], [0.075, 0], [0.085, 0.008], [0.09, 0.012], [0.087, 0.013], [0.074, 0.005], [0, 0.005]], 48), std(0xffffff, .15), 0, 0, 0, g); dish.scale.z = .6;
      R.butterBlock = mesh(roundBox(0.12, 0.032, 0.032, 0.004), std(0xf6dd86, .42), 0, 0.022, 0, g);
      const wrap = mesh(roundBox(0.055, 0.035, 0.035, 0.003, 3), std(0xffffff, .7, 0, {map: TX.label({text: 'BUTTER', bg: '#ffffff', fg: '#2c63b8', w: 256, h: 128, size: 40})}), 0.034, 0, 0, R.butterBlock);
      R.ing.butter = g; }
    // egg carton
    { const [x, z] = place.egg; const g = group(x, TOP, z);
      const pulp = std(0xcdc4b6, .98, 0, {bumpMap: TX.lumps(.2), bumpScale: 0.001});
      mesh(roundBox(0.2, 0.035, 0.1, 0.008), pulp, 0, 0.0175, 0, g);
      const lid = mesh(roundBox(0.2, 0.03, 0.1, 0.008), pulp, 0, 0.05, -0.08, g); lid.rotation.x = -1.2;
      R.eggs = [];
      const eggPts = []; for (let i = 0; i <= 18; i++) { const a = i / 18 * Math.PI, y = -Math.cos(a); eggPts.push([Math.sin(a) * (1 - 0.13 * y) * 0.021, (y + 1) * 0.0285]); }
      const eg = lathe(eggPts, 28), em = std(0xf1e4d2, .5);
      for (let i = 0; i < 6; i++) { const e = mesh(eg, em, -0.06 + (i % 3) * 0.06, 0.02, i < 3 ? -0.022 : 0.022, g); e.rotation.z = (Math.random() - .5) * .2; R.eggs.push(e); }
      R.ing.egg = g; }
    // two floating shelves
    { const S1 = TOP + 0.3, S2 = TOP + 0.48, wood = std(0x6a4630, .6), iron = std(0x1c1418, .4, .5);
      [S1, S2].forEach(y => { box(1.0, 0.022, 0.16, wood, -1.4, y - 0.011, -1.52); [-1.86, -0.94].forEach(x => box(0.018, 0.07, 0.11, iron, x, y - 0.05, -1.545)); });
      R.ing.oats = can('oats', 0.048, 0.15, 'OATS', '#f2e6cf', '#7a4a1a', 0xc93b32);
      R.ing.powdered_sugar = bag('powdered_sugar', 0.1, 0.13, 0.055, 'POWDERED\nSUGAR', '#ffffff', '#7a1f2e', '#f3dde2');
      R.ing.pumpkin = can('pumpkin', 0.038, 0.1, 'PUMPKIN', '#e07a1e', '#ffffff', 0xb8b4b2);
      R.ing.cornmeal = bag('cornmeal', 0.1, 0.13, 0.055, 'CORN\nMEAL', '#f0c850', '#7a3a10', '#fbe7a8');
      R.ing.cake_mix = boxPkg('cake_mix', 0.11, 0.14, 0.035, lab('STRAWBERRY\nCAKE MIX', '#f4a3b8', '#7a1f2e', {w: 256, h: 384, size: 44}), '#f4a3b8');
      R.ing.peanut_butter = jar('peanut_butter', 0.04, 0.09, 'PEANUT\nBUTTER', '#f4e2c0', '#8a4a1a', 0xd23e3e, 0xc8873e);
      R.ing.honey = bottle('honey', 0.028, 0.075, 0.011, 'HONEY', '#ffe7a0', '#8a5a10', 0xffc040, 0xe0a020, 0x222222);
      R.ing.cream_of_tartar = bottle('cream_of_tartar', 0.02, 0.065, 0.018, 'TARTAR', '#ffffff', '#555555', 0xffffff, 0xf4f4f4, 0x2b1d22);
      R.ing.sprinkles = bottle('sprinkles', 0.022, 0.07, 0.02, 'SPRINKLES', '#ffffff', '#e8679a', 0xffffff, 0xff7aa8, 0x5ad18a);
      R.ing.evap_milk = can('evap_milk', 0.036, 0.085, 'EVAP\nMILK', '#2c63b8', '#ffffff', 0xb8b4b2, {size: 52});
      R.ing.white_chips = bag('white_chips', 0.09, 0.085, 0.04, 'WHITE\nCHIPS', '#f3ead6', '#7a1f2e', '#ffffff');
      R.ing.red_coloring = bottle('red_coloring', 0.014, 0.055, 0.007, 'RED', '#ffffff', '#c8102e', 0xffffff, 0xc8102e, 0xc8102e);
      R.ing.vinegar = bottle('vinegar', 0.02, 0.08, 0.009, 'VINEGAR', '#ffffff', '#555555', 0xffffff, 0xf2efe4, 0xd23e3e);
      ['oats', 'powdered_sugar', 'pumpkin', 'cornmeal', 'cake_mix', 'red_coloring', 'vinegar'].forEach(id => R.ing[id].position.y = S1);
      { const [x, z] = place.gel_colors; const g = group(x, TOP, z);
        [0xf7acd0, 0xc9acf5, 0xa4d4f6].forEach((c, i) => { cyl(0.009, 0.009, 0.045, std(c, .35), -0.02 + i * 0.02, 0.0225, 0, g, 12); cyl(0.005, 0.007, 0.012, std(0xffffff, .4), -0.02 + i * 0.02, 0.051, 0, g, 10); });
        R.ing.gel_colors = g; }
      ['peanut_butter', 'honey', 'cream_of_tartar', 'sprinkles', 'evap_milk', 'white_chips', 'gel_colors'].forEach(id => R.ing[id].position.y = S2); }
    // blueberry carton
    { const [x, z] = place.blueberries; const g = group(x, TOP, z);
      box(0.1, 0.045, 0.075, new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .1, transparent: true, opacity: .35}), 0, 0.0225, 0, g);
      const n = 30, im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.0075, 12, 9), std(0xffffff, .62), n), cr = new THREE.InstancedMesh(new THREE.TorusGeometry(0.0024, 0.0009, 4, 8), std(0x1a1630, .8), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), up = new THREE.Vector3();
      for (let i = 0; i < n; i++) { const s = 0.85 + Math.random() * 0.3, pos = new THREE.Vector3(-0.04 + (i % 6) * 0.016 + (Math.random() - .5) * 0.004, 0.009 + Math.floor(i / 12) * 0.011 + Math.random() * 0.002, -0.026 + Math.floor((i % 12) / 6) * 0.017 + ((i * 7) % 3) * 0.006);
        e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); q.setFromEuler(e); m4.compose(pos, q, new THREE.Vector3(s, s * 0.9, s)); im.setMatrixAt(i, m4);
        im.setColorAt(i, c.setHSL(0.66 + Math.random() * 0.04, 0.3 + Math.random() * 0.2, 0.22 + Math.random() * 0.12));
        up.set(0, 0, 1).applyQuaternion(q).multiplyScalar(0.0072 * s); m4.compose(pos.clone().add(up), q, new THREE.Vector3(s, s, s)); cr.setMatrixAt(i, m4); }
      g.add(im); g.add(cr);
      R.ing.blueberries = g; }
    // dinner shelves
    { const S1 = TOP + 0.3, S2 = TOP + 0.48, wood = std(0x6a4630, .6), iron = std(0x1c1418, .4, .5);
      [S1, S2].forEach(y => { box(0.7, 0.022, 0.16, wood, 2.61, y - 0.011, -1.52); [2.3, 2.93].forEach(x => box(0.018, 0.07, 0.11, iron, x, y - 0.05, -1.545)); });
      [['pasta_fettuccine', 'FETTUCCINE', '#1f4e9a'], ['pasta_spaghetti', 'SPAGHETTI', '#2c63b8'], ['pasta_penne', 'PENNE', '#c8202e'], ['pasta_elbow', 'ELBOWS', '#e08a1e']].forEach(([id, t, c]) => {
        R.ing[id] = boxPkg(id, 0.065, 0.15, 0.045, lab(t, c, '#ffffff', {w: 256, h: 384, size: 40, band: '#f6e7b8'}), c); });
      R.ing.crushed_tomatoes = can('crushed_tomatoes', 0.036, 0.11, 'CRUSHED\nTOMATOES', '#c8202e', '#ffffff', 0xb8b4b2, {size: 46});
      { const [x, z] = place.heavy_cream; const g = group(x, TOP, z); const lm = lab('HEAVY\nCREAM', '#ffffff', '#2c63b8', {w: 256, h: 384, size: 46}), wm = std(0xffffff, .5);
        mesh(roundBox(0.06, 0.1, 0.06, 0.004), [wm, wm, wm, wm, lm, wm], 0, 0.05, 0, g);
        const roof = mesh(new THREE.CylinderGeometry(0.0425, 0.0425, 0.06, 3), wm, 0, 0.115, 0, g); roof.rotation.set(0, 0, Math.PI / 2); roof.scale.set(0.55, 1, 1);
        R.ing.heavy_cream = g; }
      { const [x, z] = place.garlic; const g = group(x, TOP, z);
        const gg = deform(new THREE.SphereGeometry(0.025, 24, 16), v => { const a = Math.atan2(v.z, v.x); const k = 1 + 0.08 * Math.abs(Math.sin(a * 4)); v.x *= k; v.z *= k; if (v.y > 0) { const t = v.y / 0.025; v.x *= 1 - .55 * t * t; v.z *= 1 - .55 * t * t; v.y *= 1.25; } });
        mesh(gg, std(0xf4eedf, .7), 0, 0.022, 0, g); cyl(0.003, 0.005, 0.015, std(0xd8c9a0, .8), 0, 0.058, 0, g, 8); R.ing.garlic = g; }
      { const [x, z] = place.parmesan; const g = group(x, TOP, z);
        const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0.08, 0); sh.lineTo(0, 0.05); sh.closePath();
        const wg = new THREE.ExtrudeGeometry(sh, {depth: 0.045, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2}); wg.translate(-0.03, 0, -0.022);
        mesh(wg, [std(0xf0dc9a, .75, 0, {bumpMap: TX.lumps(.2), bumpScale: .0015}), std(0xd8b866, .6)], 0, 0.002, 0, g); R.ing.parmesan = g; }
      { const [x, z] = place.cheddar; const g = group(x, TOP, z); mesh(roundBox(0.085, 0.04, 0.05, 0.004), std(0xf0a030, .55), 0, 0.02, 0, g); R.ing.cheddar = g; }
      { const [x, z] = place.pepper; const g = group(x, TOP, z);
        mesh(lathe([[0, 0], [0.022, 0], [0.024, 0.01], [0.018, 0.04], [0.02, 0.07], [0.016, 0.09], [0.02, 0.1], [0.008, 0.115], [0, 0.118]], 24), std(0x3a2418, .45), 0, 0, 0, g); R.ing.pepper = g; }
      R.ing.olive_oil = bottle('olive_oil', 0.024, 0.08, 0.009, 'OLIVE OIL', '#2a4a22', '#e8d48a', 0x3a5a20, 0xb8a030, 0x1c1418);
      { const [x, z] = place.basil; const g = group(x, TOP, z);
        mesh(lathe([[0, 0], [0.035, 0], [0.042, 0.055], [0.046, 0.06], [0, 0.06]], 24), std(0xb5683a, .8), 0, 0, 0, g);
        const lm = std(0x3c8a3a, .5); for (let i = 0; i < 16; i++) { const a = i * 2.4, r = 0.012 + (i % 4) * 0.008; const l = mesh(new THREE.SphereGeometry(0.014, 10, 6), lm, Math.cos(a) * r, 0.075 + (i % 3) * 0.012, Math.sin(a) * r, g); l.scale.set(1, 0.25, 0.6); l.rotation.set(0.4, a, 0.3); }
        R.ing.basil = g; }
      ['pasta_fettuccine', 'pasta_spaghetti', 'pasta_penne', 'pasta_elbow', 'crushed_tomatoes', 'heavy_cream'].forEach(id => R.ing[id].position.y = S1);
      ['garlic', 'parmesan', 'cheddar', 'pepper', 'olive_oil'].forEach(id => R.ing[id].position.y = S2); }
    // fridge contents
    { const sh = R.fridgeShelves;
      { const [x, z] = place.cream_cheese; const g = group(x, TOP, z); const lm = lab('CREAM\nCHEESE', '#d8e8f6', '#1f4e9a', {w: 256, h: 192, size: 44});
        for (let i = 0; i < 3; i++) { const m = mesh(roundBox(0.085, 0.03, 0.05, 0.003), [std(0xd8e8f6, .6), std(0xd8e8f6, .6), lm, std(0xd8e8f6, .6), std(0xd8e8f6, .6), std(0xd8e8f6, .6)], 0, 0.015 + i * 0.031, 0, g); }
        R.ing.cream_cheese = g; }
      R.ing.sour_cream = jar('sour_cream', 0.045, 0.08, 'SOUR\nCREAM', '#ffffff', '#2c63b8', 0x2c63b8, 0xffffff);
      { const [x, z] = place.strawberries; const g = group(x, TOP, z); box(0.11, 0.05, 0.09, new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .1, transparent: true, opacity: .35}), 0, 0.025, 0, g);
        const sm = std(0xd2232e, .35, 0, {map: TX.speckle([255, 255, 255], 10, '#f6e27a')}), lf = std(0x2e8b3a, .6);
        for (let i = 0; i < 12; i++) { const s = mesh(new THREE.ConeGeometry(0.011, 0.02, 10), sm, -0.042 + (i % 4) * 0.028, 0.018 + Math.floor(i / 8) * 0.016, -0.025 + (Math.floor(i / 4) % 2) * 0.028, g); s.rotation.x = Math.PI + (Math.random() - .5) * .6;
          const l = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.002, 6), lf, 0, -0.011, 0, s); }
        R.ing.strawberries = g; }
      const fruit = (id, col, r, n, sx, sy) => { const [x, z] = place[id]; const g = group(x, TOP, z); const fm2 = std(col, .35, 0, {map: TX.speckle([255, 255, 255], 18, null)});
        for (let i = 0; i < n; i++) { const f = mesh(new THREE.SphereGeometry(r, 18, 14), fm2, (i - (n - 1) / 2) * r * 2.1, r * sy, (i % 2) * 0.01, g); f.scale.set(sx, sy, 1); }
        return g; };
      R.ing.lemon = fruit('lemon', 0xf2d84a, 0.026, 2, 1.25, 1);
      R.ing.lime = fruit('lime', 0x7ab83a, 0.022, 3, 1.15, 1);
      R.ing.apple = fruit('apple', 0xc8202e, 0.035, 2, 1, 0.92);
      R.ing.condensed_milk = can('condensed_milk', 0.036, 0.08, 'CONDENSED\nMILK', '#f2dfae', '#7a1f2e', 0xb8b4b2, {size: 44});
      R.ing.egg_whites = boxPkg('egg_whites', 0.07, 0.13, 0.07, lab('EGG\nWHITES', '#ffffff', '#e08a1e', {w: 256, h: 384, size: 46}), '#ffffff');
      R.ing.almond_flour = bag('almond_flour', 0.11, 0.15, 0.06, 'ALMOND\nFLOUR', '#efe3c8', '#7a4a1a', '#ffffff');
      R.ing.poppy = bottle('poppy', 0.018, 0.06, 0.016, 'POPPY', '#ffffff', '#2a2a35', 0xffffff, 0x2a2a35, 0x2b1d22);
      [['cream_cheese', 0], ['sour_cream', 0], ['strawberries', 0], ['lemon', 1], ['lime', 1], ['apple', 1], ['condensed_milk', 2], ['egg_whites', 2], ['almond_flour', 2], ['poppy', 3]]
        .forEach(([id, i]) => R.ing[id].position.y = sh[i] + 0.004); }
    // big pantry cabinet + fridge front row (auto-built)
    { const fruitish = (id, col, r, n, sx, sy, rough) => { const [x, z] = place[id]; const g = group(x, TOP, z); const fm2 = std(col, rough || .45, 0, {map: TX.speckle([255, 255, 255], 16, null)});
        for (let i = 0; i < n; i++) { const f = mesh(new THREE.SphereGeometry(r, 16, 12), fm2, (i - (n - 1) / 2) * r * 2.05, r * sy, (i % 2) * 0.008, g); f.scale.set(sx, sy, 1); } return g; };
      const meat = (id, col, lumps) => { const [x, z] = place[id]; const g = group(x, TOP, z);
        mesh(roundBox(0.11, 0.014, 0.08, 0.004), std(0xf4f4f0, .9), 0, 0.007, 0, g);
        const mm = std(col, .55, 0, {bumpMap: TX.lumps(.15), bumpScale: .002});
        for (let i = 0; i < lumps; i++) { const l = mesh(new THREE.SphereGeometry(0.026, 14, 10), mm, -0.03 + (i % 3) * 0.03, 0.022, -0.012 + Math.floor(i / 3) * 0.024, g); l.scale.set(1.2, 0.45, 0.9); }
        mesh(roundBox(0.112, 0.04, 0.082, 0.008), new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .05, transparent: true, opacity: .22}), 0, 0.022, 0, g);
        return g; };
      const SPEC = {
        // fridge front
        chicken: () => meat('chicken', 0xf2c4b0, 2), ground_beef: () => meat('ground_beef', 0xb5463c, 4), beef_chunks: () => meat('beef_chunks', 0x9a3a30, 6),
        bacon: () => meat('bacon', 0xd07a70, 3), sausage: () => meat('sausage', 0xc07a6a, 4), salmon: () => meat('salmon', 0xf08a6a, 1),
        shrimp: () => meat('shrimp', 0xf2a898, 6), meatballs: () => meat('meatballs', 0x8a4a36, 6),
        mozzarella: () => bag('mozzarella', 0.09, 0.11, 0.035, 'MOZZ', '#ffffff', '#2c63b8', '#e6eef8'),
        ricotta: () => jar('ricotta', 0.04, 0.07, 'RICOTTA', '#ffffff', '#2e8b57', 0x2e8b57, 0xffffff),
        ice_cream: () => jar('ice_cream', 0.05, 0.1, 'ICE\nCREAM', '#fbf3dc', '#7a1f2e', 0x7a1f2e, 0xfbf3dc),
        broccoli: () => { const [x, z] = place.broccoli; const g = group(x, TOP, z); const st = std(0x8ab85a, .6), hd = std(0x2e7a2e, .8, 0, {bumpMap: TX.lumps(.3), bumpScale: .003});
          for (let i = 0; i < 3; i++) { cyl(0.008, 0.01, 0.04, st, (i - 1) * 0.03, 0.02, 0, g, 8); const h = mesh(new THREE.SphereGeometry(0.022, 12, 8), hd, (i - 1) * 0.03, 0.05, 0, g); h.scale.y = 0.8; } return g; },
        // cabinet
        potato: () => fruitish('potato', 0xb08a58, 0.03, 3, 1.3, 0.85, .9), onion: () => fruitish('onion', 0xc8963a, 0.032, 2, 1, 0.95, .6),
        carrot: () => { const [x, z] = place.carrot; const g = group(x, TOP, z); const cm = std(0xe8782a, .55);
          for (let i = 0; i < 3; i++) { const c = mesh(new THREE.ConeGeometry(0.012, 0.13, 10), cm, 0, 0.012 + i * 0.002, (i - 1) * 0.022, g); c.rotation.z = Math.PI / 2; } return g; },
        celery: () => { const [x, z] = place.celery; const g = group(x, TOP, z); const cm = std(0x9cc86a, .6);
          for (let i = 0; i < 3; i++) { const c = cyl(0.008, 0.008, 0.14, cm, (i - 1) * 0.018, 0.07, 0, g, 8); } return g; },
        bell_pepper: () => fruitish('bell_pepper', 0xd6303a, 0.032, 2, 1, 1.05, .3),
        mushrooms: () => { const [x, z] = place.mushrooms; const g = group(x, TOP, z); const cm = std(0xe0d0b8, .7);
          for (let i = 0; i < 4; i++) { const c = mesh(new THREE.SphereGeometry(0.018, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), cm, (i % 2 - .5) * 0.04, 0.02, (Math.floor(i / 2) - .5) * 0.035, g); cyl(0.006, 0.007, 0.02, cm, (i % 2 - .5) * 0.04, 0.01, (Math.floor(i / 2) - .5) * 0.035, g, 8); } return g; },
        veggies: () => bag('veggies', 0.1, 0.14, 0.04, 'PEAS +\nCARROTS', '#7ab83a', '#ffffff', '#ffffff'),
        beans: () => can('beans', 0.036, 0.1, 'BEANS', '#7a3a2a', '#ffffff', 0xb8b4b2),
        broth: () => boxPkg('broth', 0.075, 0.17, 0.05, lab('CHICKEN\nBROTH', '#e6c27a', '#7a3a10', {w: 256, h: 384, size: 46}), '#e6c27a'),
        soy_sauce: () => bottle('soy_sauce', 0.022, 0.1, 0.009, 'SOY', '#f6e7b8', '#3a1a0a', 0x2a1a10, 0x2a1408, 0xd6303a),
        orange_juice: () => boxPkg('orange_juice', 0.07, 0.16, 0.07, lab('ORANGE\nJUICE', '#f6a21a', '#ffffff', {w: 256, h: 384, size: 46}), '#f6a21a'),
        cornstarch: () => can('cornstarch', 0.034, 0.1, 'CORN\nSTARCH', '#f6e7b8', '#c8202e', 0xc8202e, {size: 48}),
        chili_powder: () => bottle('chili_powder', 0.02, 0.08, 0.018, 'CHILI', '#ffffff', '#a8341a', 0xffffff, 0xa8341a, 0x2b1d22),
        cumin: () => bottle('cumin', 0.02, 0.08, 0.018, 'CUMIN', '#ffffff', '#9a6a2a', 0xffffff, 0x9a6a2a, 0x2b1d22),
        rice: () => bag('rice', 0.1, 0.15, 0.05, 'RICE', '#ffffff', '#c8202e', '#f6e7b8'),
        noodles: () => bag('noodles', 0.1, 0.14, 0.05, 'EGG\nNOODLES', '#f6e7b8', '#7a3a10', '#ffffff'),
        tortilla: () => boxPkg('tortilla', 0.12, 0.03, 0.12, lab('TORTILLAS', '#f6e7b8', '#2e8b57', {w: 256, h: 128, size: 36}), '#efdcae'),
        bread: () => { const [x, z] = place.bread; const g = group(x, TOP, z); const bm = std(0xd9a060, .6), bag2 = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .1, transparent: true, opacity: .3});
          mesh(roundBox(0.1, 0.08, 0.13, 0.03), bm, 0, 0.04, 0, g); mesh(roundBox(0.105, 0.085, 0.15, 0.03), bag2, 0, 0.0425, 0, g); return g; },
        breadcrumbs: () => can('breadcrumbs', 0.036, 0.11, 'BREAD\nCRUMBS', '#2c63b8', '#ffffff', 0x2c63b8, {size: 46}),
        ketchup: () => bottle('ketchup', 0.024, 0.11, 0.01, 'KETCHUP', '#ffffff', '#b8201a', 0xb8201a, 0xa8181a, 0xffffff),
        pecans: () => bag('pecans', 0.09, 0.12, 0.04, 'PECANS', '#8a5228', '#ffffff', '#f6e7b8'),
        cherries: () => jar('cherries', 0.035, 0.1, 'CHERRIES', '#ffffff', '#8a1020', 0x8a1020, 0x6a0818),
        coconut: () => bag('coconut', 0.09, 0.13, 0.04, 'COCONUT', '#ffffff', '#2c63b8', '#e6eef8'),
        marshmallows: () => bag('marshmallows', 0.1, 0.13, 0.05, 'MARSH\nMALLOWS', '#ffffff', '#2c63b8', '#e6eef8'),
        rice_cereal: () => boxPkg('rice_cereal', 0.1, 0.16, 0.04, lab('CRISPY\nRICE', '#2c63b8', '#ffd24a', {w: 256, h: 384, size: 46}), '#2c63b8'),
        corn_syrup: () => bottle('corn_syrup', 0.025, 0.1, 0.011, 'CORN\nSYRUP', '#ffffff', '#2c63b8', 0xffffff, 0xfbf2d0, 0xd6303a),
        gelatin: () => boxPkg('gelatin', 0.07, 0.05, 0.03, lab('GELATIN', '#ffffff', '#c8202e', {w: 256, h: 192, size: 40}), '#ffffff'),
        peppermint: () => jar('peppermint', 0.035, 0.09, 'MINTS', '#ffffff', '#e8303a', 0xe8303a, 0xfff0f0),
        pesto: () => jar('pesto', 0.032, 0.07, 'PESTO', '#f6e7b8', '#2e6b2a', 0x2e6b2a, 0x4a7a2a),
        pasta_cooked: () => jar('pasta_cooked', 0.045, 0.08, 'COOKED\nPASTA', '#ffffff', '#7a3a10', 0x7a1f2e, 0xf0d9a0),
        lasagna_noodles: () => boxPkg('lasagna_noodles', 0.13, 0.06, 0.04, lab('LASAGNA', '#1f4e9a', '#ffffff', {w: 256, h: 128, size: 40}), '#1f4e9a'),
        shells: () => boxPkg('shells', 0.08, 0.13, 0.04, lab('JUMBO\nSHELLS', '#c8202e', '#ffffff', {w: 256, h: 384, size: 44}), '#c8202e'),
        candies: () => bag('candies', 0.09, 0.13, 0.04, 'CANDY\nGEMS', '#ffd24a', '#c8202e', '#ffffff'),
        graham: () => boxPkg('graham', 0.09, 0.14, 0.04, lab('GRAHAM', '#c08a52', '#ffffff', {w: 256, h: 384, size: 44}), '#c08a52'),
      };
      const FR = ['chicken', 'ground_beef', 'beef_chunks', 'bacon', 'sausage', 'salmon', 'shrimp', 'meatballs', 'mozzarella', 'ricotta', 'ice_cream', 'broccoli'];
      FR.forEach((id, i) => { place[id] = [[-3.82, -3.62, -3.42][i % 3], -1.06]; R.ing[id] = SPEC[id](); R.ing[id].position.y = R.fridgeShelves[Math.floor(i / 3)] + 0.004; });
      const CB = Object.keys(SPEC).filter(k => !FR.includes(k));
      CB.forEach((id, i) => { const shelf = Math.floor(i / 12), slot = i % 12; place[id] = [-2.95 + slot * 0.166, BACK + 0.17];
        R.ing[id] = SPEC[id](); R.ing[id].position.y = R.cabShelves[Math.min(2, shelf)] + 0.004; }); }
    // bananas
    { const g = group(-0.4, TOP, -1.16); R.bananas = [];
      const bm = std(0xf0cf45, .5, 0, {map: TX.speckle([255, 255, 255], 20, '#6a4a20')}), tip = std(0x3a2a14, .7), stem = std(0x8a7a3a, .7);
      for (let i = 0; i < 3; i++) {
        const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.085, 0, 0), new THREE.Vector3(0, 0, 0.055), new THREE.Vector3(0.085, 0, 0.01));
        const tg = new THREE.TubeGeometry(curve, 32, 0.016, 10, false), p = tg.attributes.position, v = new THREE.Vector3();
        for (let k = 0; k <= 32; k++) { const t = k / 32, c = curve.getPointAt(t), f = Math.pow(Math.sin(Math.PI * (0.06 + t * 0.88)), 0.55);
          for (let j = 0; j <= 10; j++) { const idx = k * 11 + j, ridge = j % 2 ? 0.93 : 1.04; v.fromBufferAttribute(p, idx).sub(c).multiplyScalar(f * ridge).add(c); p.setXYZ(idx, v.x, v.y, v.z); } }
        tg.computeVertexNormals();
        const b = mesh(tg, bm, 0, 0.016 + i * 0.013, i * 0.014 - 0.02, g); b.rotation.y = (i - 1) * 0.12;
        const st = cyl(0.004, 0.006, 0.02, stem, -0.093, 0, 0, b, 8); st.rotation.z = Math.PI / 2 + 0.3;
        mesh(new THREE.SphereGeometry(0.004, 8, 6), tip, 0.087, 0, 0.01, b); R.bananas.push(b); }
      R.ing.banana = g; }
    R.ing.vanilla = bottle('vanilla', 0.02, 0.08, 0.009, 'VANILLA', '#f2e6d0', '#4a2a14', 0x5a3018, null, 0x222222);
    R.ing.baking_soda = boxPkg('baking_soda', 0.07, 0.1, 0.045, lab('BAKING\nSODA', '#f07a1a', '#ffffff', {w: 256, h: 384, size: 56}), '#f07a1a');
    R.ing.baking_powder = can('baking_powder', 0.035, 0.1, 'BAKING\nPOWDER', '#d6303a', '#ffffff', 0xd6303a, {size: 52});
    R.ing.salt = can('salt', 0.035, 0.12, 'SALT', '#2c63b8', '#ffffff', 0x2c63b8);
    R.ing.yeast = can('yeast', 0.03, 0.06, 'YEAST', '#f6c64a', '#7a3a10', 0x7a3a10);
    R.ing.cinnamon = bottle('cinnamon', 0.022, 0.08, 0.02, 'CINNAMON', '#ffffff', '#8a4d24', 0xffffff, 0x8a4d24, 0x2b1d22);
    R.ing.ginger = bottle('ginger', 0.022, 0.08, 0.02, 'GINGER', '#ffffff', '#a07030', 0xffffff, 0xc49a4f, 0x2b1d22);

    for (const id in R.ing) {
      const g = R.ing[id];
      g.userData.home = g.position.clone(); g.userData.homeRot = g.rotation.clone();
      pick(g, 'ing:' + id, ING[id].name);
    }
  }

  // ---------- bowl + scale ----------
  const BOWL_POS = V3(0.08, TOP + 0.026, -1.2);
  const inner = [[0.06, 0.012], [0.068, 0.016], [0.10, 0.05], [0.13, 0.10], [0.142, 0.124]];
  function bowlR(y) {
    if (y <= inner[0][1]) return inner[0][0];
    for (let i = 1; i < inner.length; i++) if (y <= inner[i][1]) {
      const [r0, y0] = inner[i - 1], [r1, y1] = inner[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0);
    }
    return inner[inner.length - 1][0];
  }
  // volume (ml) -> fill height
  const volTable = [];
  (() => { let v = 0; const dy = 0.0005; for (let y = 0.012; y <= 0.124; y += dy) { const r = bowlR(y); v += Math.PI * r * r * dy * 1e6; volTable.push([y, v]); } })();
  function fillHeight(ml) {
    for (const [y, v] of volTable) if (v >= ml) return y;
    return 0.124;
  }

  function bowlAndScale() {
    // scale
    const sg = group(BOWL_POS.x, TOP, BOWL_POS.z);
    box(0.24, 0.022, 0.24, std(0x1e1a1c, .3, .2), 0, 0.011, 0, sg);
    box(0.2, 0.004, 0.2, std(0xd8d4d2, .25, .8), 0, 0.024, 0, sg);
    const lcd = TX.cv(256, 80); R.scaleLCD = lcd; R.scaleTex = TX.tex(lcd);
    const lp = mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshBasicMaterial({map: R.scaleTex}), 0, 0.012, 0.1205, sg);
    lp.castShadow = false;
    const btn = cyl(0.008, 0.008, 0.006, std(0x7a1f2e, .4), 0.08, 0.012, 0.121, sg, 16); btn.rotation.x = Math.PI / 2;
    R.scale = pick(sg, 'scale', 'Scale — tare');
    drawScale(0);

    // bowl
    const pts = [[0, 0], [0.06, 0], [0.075, 0.01], [0.11, 0.05], [0.14, 0.10], [0.152, 0.126], [0.149, 0.131], [0.143, 0.125],
      [0.13, 0.10], [0.10, 0.05], [0.068, 0.016], [0.06, 0.012], [0, 0.012]].map(([r, y]) => new THREE.Vector2(r, y));
    const bg = group(BOWL_POS.x, BOWL_POS.y, BOWL_POS.z);
    const bm = std(0xf3ebe4, .18, 0, {side: THREE.DoubleSide});
    mesh(new THREE.LatheGeometry(pts, 64), bm, 0, 0, 0, bg);
    R.bowl = pick(bg, 'bowl', 'Bowl');
    R.bowlHome = bg.position.clone();

    // contents
    const cg = group(0, 0, 0, bg); R.contents = cg;
    R.surfMat = std(0xf2ede1, .7, 0, {bumpMap: TX.lumps(.04), bumpScale: 0.002});
    R.surface = mesh(new THREE.CircleGeometry(1, 48), R.surfMat, 0, 0.02, 0, cg);
    R.surface.rotation.x = -Math.PI / 2; R.surface.visible = false; R.surface.castShadow = false;
    // dough ball (lumpy sphere)
    const dg = new THREE.SphereGeometry(1, 48, 32), p = dg.attributes.position;
    for (let i = 0; i < p.count; i++) { const v = V3(p.getX(i), p.getY(i), p.getZ(i));
      const n = TX.fbm(v.x * 2 + 5, v.y * 2 + v.z * 1.7, 3); v.multiplyScalar(0.9 + n * 0.22); p.setXYZ(i, v.x, v.y, v.z); }
    dg.computeVertexNormals(); R.doughGeo = dg;
    R.doughMat = std(0xe8d8b8, .72, 0, {bumpMap: TX.lumps(.06), bumpScale: 0.003});
    R.doughBall = mesh(dg, R.doughMat, 0, 0.05, 0, cg); R.doughBall.visible = false;
    R.blobs = group(0, 0, 0, cg);
    // pour particles
    const N = 600, pos = new Float32Array(N * 3);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    R.pour = {N, pos, vel: new Float32Array(N * 3), life: new Float32Array(N), geo: pg, next: 0,
      pts: new THREE.Points(pg, new THREE.PointsMaterial({color: 0xffffff, size: 0.007, transparent: true, opacity: .95}))};
    R.pour.pts.frustumCulled = false; scene.add(R.pour.pts);
    for (let i = 0; i < N; i++) pos[i * 3 + 1] = -10;
  }

  function drawScale(g, unit = 'g') {
    const c = R.scaleLCD, x = c.getContext('2d');
    x.fillStyle = '#a9c1a2'; x.fillRect(0, 0, 256, 80);
    x.fillStyle = '#1d2a1c'; x.font = '700 54px Courier New, monospace'; x.textAlign = 'right'; x.textBaseline = 'middle';
    x.fillText(unit === 'oz' ? Math.max(0, g).toFixed(1) : String(Math.round(g)), 205, 42); x.font = '700 30px Courier New, monospace'; x.fillText(unit, 245, 48);
    R.scaleTex.needsUpdate = true;
  }

  // ---------- tools ----------
  function tools() {
    R.tools = {};
    const {roundBox, lathe} = R.kitHelpers;
    const steelM = std(0xdad6d4, .22, .95), woodM = std(0xffffff, .6, 0, {map: TX.speckle([200, 154, 104], 12, '#8a5a30')});
    // stoneware crock with a lip + glaze
    const crock = group(0.42, TOP, -1.46);
    mesh(lathe([[0, 0.004], [0.05, 0.002], [0.054, 0.01], [0.058, 0.07], [0.06, 0.128], [0.064, 0.136], [0.066, 0.142], [0.061, 0.144], [0.055, 0.135], [0.053, 0.012]], 40), std(0x2b1d22, .22, 0, {side: THREE.DoubleSide}), 0, 0, 0, crock);
    // wooden spoon + ladle living in the crock
    { const sg = group(-0.02, 0.05, 0.015, crock); cyl(0.0045, 0.0055, 0.23, woodM, 0, 0.1, 0, sg, 10);
      const bw = mesh(new THREE.SphereGeometry(0.022, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), woodM, 0, 0.235, 0, sg); bw.scale.set(0.8, 0.35, 1.25); bw.rotation.x = Math.PI;
      sg.rotation.set(0.25, 0, -0.32);
     }
    const teardrop = (w, h, seg = 40) => { const pts = []; for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2; pts.push(new THREE.Vector3(Math.sin(t) * w * (0.55 + 0.45 * Math.cos(t * 0.5) ** 2) * (1 - 0.6 * Math.max(0, Math.cos(t))), -h * (1 - Math.cos(t)) / 2, 0)); } return new THREE.CatmullRomCurve3(pts, true); };
    // whisk: tapered handle, steel ferrule, teardrop wires
    const wk = group(0.42, TOP + 0.05, -1.46);
    mesh(lathe([[0.009, 0.055], [0.0115, 0.065], [0.0125, 0.15], [0.0105, 0.18], [0.011, 0.186], [0.006, 0.19], [0, 0.19]], 20), std(0x7a1f2e, .35), 0, 0, 0, wk);
    cyl(0.0095, 0.008, 0.022, steelM, 0, 0.046, 0, wk, 16);
    { const wg = new THREE.TubeGeometry(teardrop(0.032, 0.115), 48, 0.0011, 4, true);
      for (let i = 0; i < 6; i++) { const t = mesh(wg, steelM, 0, 0.038, 0, wk); t.rotation.y = i * Math.PI / 6; } }
    wk.rotation.z = 0.25; R.tools.whisk = pick(wk, 'tool:whisk', 'Whisk');
    // silicone spatula
    const sp = group(0.44, TOP + 0.05, -1.44);
    mesh(lathe([[0.006, 0.03], [0.0075, 0.06], [0.0085, 0.2], [0.009, 0.215], [0.006, 0.222], [0, 0.222]], 14), std(0xf4efe9, .35), 0, 0, 0, sp);
    { const bl = mesh(roundBox(0.056, 0.078, 0.007, 0.0032, 4), std(0x7a1f2e, .5), 0, 0.0, 0, sp);
      bl.geometry.attributes.position.array.forEach((v, i, a) => { if (i % 3 === 0) { const y = a[i + 1]; if (y < -0.025 && v > 0.012) a[i] = v - (-0.025 - y) * 0.5; } });
      bl.geometry.computeVertexNormals(); }
    sp.rotation.z = -0.3; R.tools.spatula = pick(sp, 'tool:spatula', 'Spatula');
    // hand mixer: rounded motor body, loop handle, speed slider, eject button, vents, real wire beaters
    const mx = group(0.6, TOP, -1.36);
    const shell = std(0xf7f1ec, .28, 0, {}), accent = std(0x7a1f2e, .35), dark = std(0x231a1d, .5);
    mesh(roundBox(0.17, 0.072, 0.074, 0.03, 6), shell, 0, 0.12, 0, mx);
    mesh(roundBox(0.03, 0.06, 0.076, 0.012, 4), accent, -0.083, 0.12, 0, mx);
    mesh(roundBox(0.125, 0.024, 0.036, 0.011, 4), shell, -0.012, 0.188, 0, mx);
    mesh(roundBox(0.028, 0.05, 0.034, 0.012, 4), shell, -0.062, 0.162, 0, mx);
    mesh(roundBox(0.024, 0.04, 0.034, 0.01, 4), shell, 0.044, 0.165, 0, mx);
    mesh(roundBox(0.04, 0.006, 0.014, 0.0025, 3), dark, 0.0, 0.2, 0, mx);
    mesh(roundBox(0.01, 0.009, 0.012, 0.003, 3), accent, -0.006, 0.203, 0, mx);
    mesh(roundBox(0.018, 0.008, 0.02, 0.004, 3), dark, 0.07, 0.158, 0, mx);
    for (let i = 0; i < 4; i++) box(0.002, 0.04, 0.03, dark, -0.098 + 0.0, 0.12, -0.03 + i * 0.02, mx);
    mesh(roundBox(0.06, 0.008, 0.05, 0.004, 3), dark, 0.0035, 0.084, 0, mx);
    { const cord = new THREE.CatmullRomCurve3([new THREE.Vector3(-0.1, 0.12, 0), new THREE.Vector3(-0.15, 0.1, 0.02), new THREE.Vector3(-0.17, 0.02, 0.06), new THREE.Vector3(-0.12, 0.004, 0.12), new THREE.Vector3(-0.02, 0.004, 0.14)]);
      mesh(new THREE.TubeGeometry(cord, 30, 0.003, 6, false), shell, 0, 0, 0, mx); }
    { const loop = new THREE.TubeGeometry(teardrop(0.016, 0.05, 32), 36, 0.0011, 4, true);
      [-0.017, 0.024].forEach(bx => { cyl(0.0028, 0.0028, 0.05, steelM, bx, 0.06, 0, mx, 8); cyl(0.0045, 0.0045, 0.008, steelM, bx, 0.082, 0, mx, 10);
        for (let i = 0; i < 4; i++) { const l = mesh(loop, steelM, bx, 0.044, 0, mx); l.rotation.y = i * Math.PI / 4; } }); }
    R.tools.mixer = pick(mx, 'tool:mixer', 'Hand mixer');
    for (const k in R.tools) R.tools[k].userData.home = R.tools[k].position.clone(), R.tools[k].userData.homeRot = R.tools[k].rotation.clone();
    // rolling pin
    const rp = group(0.9, TOP + 0.03, -1.47);
    { const pin = mesh(lathe([[0, -0.13], [0.024, -0.13], [0.0275, -0.125], [0.028, -0.11], [0.028, 0.11], [0.0275, 0.125], [0.024, 0.13], [0, 0.13]], 28), std(0xffffff, .55, 0, {map: TX.speckle([212, 168, 120], 10, '#a0703a')}), 0, 0, 0, rp); pin.rotation.z = Math.PI / 2;
      [-1, 1].forEach(s => { const h = mesh(lathe([[0, 0], [0.008, 0], [0.01, 0.008], [0.013, 0.03], [0.014, 0.055], [0.011, 0.07], [0, 0.072]], 18), std(0xb88a58, .45), s * 0.13, 0, 0, rp); h.rotation.z = -s * Math.PI / 2; }); }
    R.pin = rp; rp.userData.home = rp.position.clone();
  }

  // ---------- bakeware ----------
  function bakeware() {
    const metal = std(0xb8b4b2, .38, .85);
    // baking sheet
    const tr = group(0.9, TOP, -1.2);
    box(0.46, 0.008, 0.33, metal, 0, 0.004, 0, tr);
    [[0, .165], [0, -.165]].forEach(([x, z]) => box(0.46, 0.018, 0.008, metal, x, 0.012, z, tr));
    [[.23, 0], [-.23, 0]].forEach(([x, z]) => box(0.008, 0.018, 0.33, metal, x, 0.012, z, tr));
    const parch = mesh(new THREE.PlaneGeometry(0.44, 0.31), std(0xffffff, .85, 0, {map: TX.parchment()}), 0, 0.0085, 0, tr);
    parch.rotation.x = -Math.PI / 2; parch.castShadow = false;
    R.trayItems = group(0, 0.009, 0, tr);
    R.tray = pick(tr, 'tray', 'Baking sheet'); tr.visible = false;
    R.trayHome = tr.position.clone();

    // pans: square 8in, round 9in, loaf 9x5
    const dk = std(0x5a5658, .45, .7);
    R.pans = {};
    const sq = group(0.85, TOP, -1.2);
    { const s = 0.203, h = 0.05; box(s, 0.004, s, dk, 0, 0.002, 0, sq);
      [[0, s / 2], [0, -s / 2]].forEach(([x, z]) => box(s + 0.006, h, 0.004, dk, x, h / 2, z, sq));
      [[s / 2, 0], [-s / 2, 0]].forEach(([x, z]) => box(0.004, h, s, dk, x, h / 2, z, sq));
      sq.userData.area = s * s * 1e4; sq.userData.shape = 'square'; sq.userData.size = s; sq.userData.h = h; }
    const rd = group(0.85, TOP, -1.2);
    { const r = 0.115, h = 0.05;
      cyl(r, r, 0.004, dk, 0, 0.002, 0, rd, 48);
      mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, true), std(0x5a5658, .45, .7, {side: THREE.DoubleSide}), 0, h / 2, 0, rd);
      rd.userData.area = Math.PI * r * r * 1e4; rd.userData.shape = 'round'; rd.userData.size = r; rd.userData.h = h; }
    const lf = group(0.85, TOP, -1.2);
    { const w = 0.229, d = 0.127, h = 0.07; box(w, 0.004, d, dk, 0, 0.002, 0, lf);
      [[0, d / 2], [0, -d / 2]].forEach(([x, z]) => box(w + 0.006, h, 0.004, dk, x, h / 2, z, lf));
      [[w / 2, 0], [-w / 2, 0]].forEach(([x, z]) => box(0.004, h, d, dk, x, h / 2, z, lf));
      lf.userData.area = w * d * 1e4; lf.userData.shape = 'loaf'; lf.userData.w = w; lf.userData.d = d; lf.userData.h = h; }
    const pie = group(0.85, TOP, -1.2);
    { const dish = [[0, 0], [0.095, 0], [0.12, 0.036], [0.13, 0.037], [0.13, 0.041], [0.118, 0.04], [0.093, 0.005], [0, 0.005]].map(([a, b]) => new THREE.Vector2(a, b));
      mesh(new THREE.LatheGeometry(dish, 64), std(0xf3ebe4, .2, 0, {side: THREE.DoubleSide}), 0, 0, 0, pie);
      const cm = std(0xecd3a0, .7, 0, {side: THREE.DoubleSide});
      const crust = [[0, 0.006], [0.091, 0.006], [0.116, 0.039], [0.124, 0.043], [0.12, 0.047], [0.108, 0.043], [0.086, 0.013], [0, 0.013]].map(([a, b]) => new THREE.Vector2(a, b));
      mesh(new THREE.LatheGeometry(crust, 64), cm, 0, 0, 0, pie);
      for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 2; const f = mesh(new THREE.SphereGeometry(0.008, 8, 6), cm, Math.cos(a) * 0.119, 0.045, Math.sin(a) * 0.119, pie); f.scale.set(1, .7, 1.3); f.rotation.y = -a; }
      pie.userData.crustMat = cm;
      pie.userData.area = Math.PI * 0.092 * 0.092 * 1e4; pie.userData.shape = 'round'; pie.userData.size = 0.092; pie.userData.h = 0.035; }
    // muffin tin (12 cups) with paper liners
    const mt = group(0.9, TOP, -1.2);
    { const cups = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) cups.push([-0.105 + c * 0.07, -0.07 + r * 0.07]);
      const sh = new THREE.Shape(); sh.moveTo(-0.15, -0.11); sh.lineTo(0.15, -0.11); sh.lineTo(0.15, 0.11); sh.lineTo(-0.15, 0.11); sh.closePath();
      cups.forEach(([x, z]) => { const hp = new THREE.Path(); hp.absarc(x, -z, 0.0285, 0, Math.PI * 2, true); sh.holes.push(hp); });
      const tg = new THREE.ExtrudeGeometry(sh, {depth: 0.004, bevelEnabled: false, curveSegments: 20}); tg.rotateX(-Math.PI / 2);
      mesh(tg, std(0x4a4648, .4, .7), 0, 0.03, 0, mt);
      const wall = std(0x4a4648, .4, .7);
      [[0, -0.11, 0.3, 0.004], [0, 0.11, 0.3, 0.004]].forEach(([x, z, w, d]) => box(w, 0.034, d, wall, x, 0.017, z, mt));
      [[-0.15, 0], [0.15, 0]].forEach(([x, z]) => box(0.004, 0.034, 0.22, wall, x, 0.017, z, mt));
      const lg = new THREE.CylinderGeometry(0.0285, 0.022, 0.034, 40, 1, true), lp = lg.attributes.position;
      for (let i = 0; i < lp.count; i++) { const x = lp.getX(i), z = lp.getZ(i), a = Math.atan2(z, x), k = 1 + 0.045 * Math.cos(a * 24); lp.setX(i, x * k); lp.setZ(i, z * k); }
      lg.computeVertexNormals();
      const lm = std(0xf6dfe6, .8, 0, {side: THREE.DoubleSide});
      cups.forEach(([x, z]) => { mesh(lg, lm, x, 0.019, z, mt); const bt = mesh(new THREE.CircleGeometry(0.022, 24), lm, x, 0.0025, z, mt); bt.rotation.x = -Math.PI / 2; });
      mt.userData.cups = cups; mt.userData.area = Math.PI * 2.35 * 2.35 * 12; mt.userData.shape = 'muffin'; }
    const rmk = group(0.9, TOP, -1.2);
    { const cups = [[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]];
      const rg = new THREE.LatheGeometry([[0, 0], [0.04, 0], [0.043, 0.004], [0.043, 0.05], [0.04, 0.052], [0.038, 0.05], [0.038, 0.006], [0, 0.006]].map(([a, b]) => new THREE.Vector2(a, b)), 40);
      const pp = rg.attributes.position; for (let i = 0; i < pp.count; i++) { const x = pp.getX(i), z = pp.getZ(i), r = Math.hypot(x, z); if (r > 0.041) { const a = Math.atan2(z, x), k = 1 + 0.03 * Math.cos(a * 20); pp.setX(i, x * k); pp.setZ(i, z * k); } }
      rg.computeVertexNormals();
      const wm = std(0xf8f6f2, .15, 0, {side: THREE.DoubleSide});
      cups.forEach(([x, z]) => mesh(rg, wm, x, 0, z, rmk));
      rmk.userData.cups = cups; rmk.userData.cupR = 0.036; rmk.userData.shape = 'muffin'; rmk.userData.area = Math.PI * 3.6 * 3.6 * 4; }
    const spf = group(0.85, TOP, -1.2);
    { const r = 0.115, h = 0.07; cyl(r, r, 0.004, dk, 0, 0.002, 0, spf, 48);
      mesh(new THREE.CylinderGeometry(r, r, h, 48, 1, true), std(0x5a5658, .4, .75, {side: THREE.DoubleSide}), 0, h / 2, 0, spf);
      const latch = box(0.02, 0.03, 0.012, std(0x8a8688, .4, .8), r + 0.004, h * 0.5, 0, spf);
      const gm = std(0xb07a45, .85, 0, {side: THREE.DoubleSide, bumpMap: TX.lumps(.2), bumpScale: 0.0015});
      mesh(new THREE.LatheGeometry([[0, 0.004], [r - 0.002, 0.004], [r - 0.002, 0.03], [r - 0.008, 0.03], [r - 0.008, 0.012], [0, 0.012]].map(([a, b]) => new THREE.Vector2(a, b)), 48), gm, 0, 0, 0, spf);
      spf.userData.area = Math.PI * 0.109 * 0.109 * 1e4; spf.userData.shape = 'round'; spf.userData.size = 0.109; spf.userData.h = h; }
    const pz = group(0.85, TOP, -1.2);
    { cyl(0.165, 0.165, 0.006, std(0x6a6668, .35, .75), 0, 0.003, 0, pz, 56); pz.userData.area = Math.PI * 0.15 * 0.15 * 1e4; pz.userData.shape = 'round'; pz.userData.size = 0.15; pz.userData.h = 0.02; }
    const bd = group(0.85, TOP, -1.2);
    { const pts = []; const ri = 0.042, ro = 0.118, h = 0.085;
      pts.push([ri, h], [ri, 0.004], [ro, 0.004], [ro, h], [ro + 0.004, h + 0.004]);
      const bg = new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 64), bp = bg.attributes.position;
      for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), z = bp.getZ(i), r = Math.hypot(x, z); if (r > ri + 0.01) { const a = Math.atan2(z, x), k = 1 + 0.035 * Math.cos(a * 12); bp.setX(i, x * k); bp.setZ(i, z * k); } }
      bg.computeVertexNormals(); mesh(bg, std(0x8a7a6a, .35, .7, {side: THREE.DoubleSide}), 0, 0, 0, bd);
      cyl(ri, ri, h, std(0x8a7a6a, .35, .7), 0, h / 2, 0, bd, 32);
      bd.userData.area = Math.PI * (ro * ro - ri * ri) * 1e4; bd.userData.shape = 'ring'; bd.userData.ri = ri + 0.003; bd.userData.ro = ro - 0.004; bd.userData.size = ro; bd.userData.h = h; }
    R.pans = {square: sq, round: rd, loaf: lf, pie, muffin: mt, ramekins: rmk, springform: spf, pizza: pz, bundt: bd};
    // waffle iron (swaps in for the skillet)
    { const wi = group(1.6, TOP, -1.12); const bm = std(0x1c1a1c, .35, .5);
      mesh(R.kitHelpers.roundBox(0.24, 0.05, 0.24, 0.02), bm, 0, 0.025, 0, wi);
      const gc = TX.cv(128, 128), gg = gc.getContext('2d'); gg.fillStyle = '#2a2628'; gg.fillRect(0, 0, 128, 128); gg.fillStyle = '#121012';
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) gg.fillRect(6 + i * 20, 6 + j * 20, 16, 16);
      const plate = mesh(new THREE.PlaneGeometry(0.19, 0.19), std(0xffffff, .4, .6, {map: TX.tex(gc)}), 0, 0.0505, 0, wi); plate.rotation.x = -Math.PI / 2; plate.castShadow = false;
      const lid = group(0, 0.05, -0.12, wi); mesh(R.kitHelpers.roundBox(0.24, 0.04, 0.24, 0.02), bm, 0, 0.02, 0.12, lid); lid.rotation.x = -1.9;
      cyl(0.008, 0.008, 0.1, std(0xd6303a, .5), 0, 0.03, 0.17, wi, 8).rotation.x = Math.PI / 2;
      R.waffleIron = wi; R.waffleLid = lid; wi.visible = false; }
    for (const k in R.pans) { const p = R.pans[k]; p.visible = false; p.userData.home = p.position.clone();
      p.userData.fill = group(0, k === 'pie' ? 0.013 : k === 'springform' ? 0.012 : k === 'pizza' ? 0.006 : 0, 0, p); pick(p, 'pan', 'Pan'); }
    R.pans.springform.userData.crustMesh = R.pans.springform.children[3]; R.pans.springform.userData.crustMat = R.pans.springform.children[3].material;
    { const pc = R.pans.pie.children, cm2 = pc[1].material; pc.forEach((c, i) => { if (i >= 2 && c.isMesh) c.material = cm2; }); R.pans.pie.userData.crustMat = cm2; }

    // skillet on front-left burner
    const sk = group(1.6, TOP + 0.004, -1.12);
    const prof = [[0, 0], [0.12, 0], [0.13, 0.008], [0.145, 0.035], [0.14, 0.036], [0.125, 0.009], [0.115, 0.006], [0, 0.006]].map(([r, y]) => new THREE.Vector2(r, y));
    mesh(new THREE.LatheGeometry(prof, 64), std(0x222024, .45, .6, {side: THREE.DoubleSide}), 0, 0, 0, sk);
    const hdl = box(0.16, 0.014, 0.026, std(0x1a1416, .6), 0.21, 0.03, 0, sk); hdl.rotation.z = 0.12;
    R.skilletTop = mesh(new THREE.CircleGeometry(0.118, 48), std(0x2a2628, .35, .55), 0, 0.0065, 0, sk);
    R.skilletTop.rotation.x = -Math.PI / 2; R.skilletTop.castShadow = false;
    R.skillet = pick(sk, 'skillet', 'Skillet'); sk.visible = false;
    R.pancakeGroup = group(0, 0.007, 0, sk);

    // pasta pot (front-right burner) + sauce in the skillet
    const pot = group(1.96, TOP + 0.003, -1.12);
    { const steel = std(0xd2cfcc, .28, .85, {side: THREE.DoubleSide});
      mesh(new THREE.LatheGeometry([[0, 0], [0.098, 0], [0.104, 0.006], [0.104, 0.13], [0.11, 0.134], [0.106, 0.136], [0.1, 0.13], [0.1, 0.008], [0, 0.006]].map(([a, b]) => new THREE.Vector2(a, b)), 56), steel, 0, 0, 0, pot);
      [-1, 1].forEach(sd => { const h = mesh(new THREE.TorusGeometry(0.02, 0.005, 6, 14, Math.PI), std(0x1c1418, .5), sd * 0.118, 0.11, 0, pot); h.rotation.set(Math.PI / 2, 0, sd > 0 ? -Math.PI / 2 : Math.PI / 2); });
      R.potWater = mesh(new THREE.CircleGeometry(0.099, 40), new THREE.MeshPhysicalMaterial({color: 0xcfe3ea, roughness: .05, transparent: true, opacity: .6}), 0, 0.095, 0, pot);
      R.potWater.rotation.x = -Math.PI / 2; R.potWater.castShadow = false;
      R.potBubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.004, 6, 4), new THREE.MeshStandardMaterial({color: 0xffffff, transparent: true, opacity: .75, roughness: .1}), 40);
      R.potBubbles.count = 0; pot.add(R.potBubbles);
      const N = 70, sp = new Float32Array(N * 3); for (let i = 0; i < N; i++) { sp[i * 3] = (Math.random() - .5) * 0.15; sp[i * 3 + 1] = 0.1 + Math.random() * 0.3; sp[i * 3 + 2] = (Math.random() - .5) * 0.15; }
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      R.potSteam = new THREE.Points(sg, new THREE.PointsMaterial({color: 0xffffff, size: 0.02, transparent: true, opacity: 0, depthWrite: false})); pot.add(R.potSteam); }
    R.pot = pot; pot.visible = false;
    R.sauce = mesh(new THREE.CircleGeometry(0.112, 40), std(0xf4ecd9, .35), 0, 0.0085, 0, R.skillet); R.sauce.rotation.x = -Math.PI / 2; R.sauce.visible = false; R.sauce.castShadow = false;
    R.garlicBits = group(0, 0.0095, 0, R.skillet); { const gm = std(0xf3ead2, .6); for (let i = 0; i < 26; i++) { const b = mesh(new THREE.BoxGeometry(0.004, 0.002, 0.004), gm, (Math.random() - .5) * 0.15, 0, (Math.random() - .5) * 0.15, R.garlicBits); b.rotation.y = Math.random() * 3; } }
    R.garlicBits.visible = false; R.garlicMat = R.garlicBits.children[0].material;
    R.butterBlob = mesh(new THREE.SphereGeometry(0.02, 16, 10), std(0xf6dd86, .4), 0.02, 0.012, 0, R.skillet); R.butterBlob.scale.set(1.4, 0.5, 1); R.butterBlob.visible = false;
    // plate (for pancakes / results)
    const pl = group(2.62, TOP, -1.22);
    const pp = [[0, 0], [0.07, 0], [0.075, 0.004], [0.12, 0.014], [0.122, 0.018], [0.118, 0.018], [0.07, 0.008], [0, 0.008]].map(([r, y]) => new THREE.Vector2(r, y));
    mesh(new THREE.LatheGeometry(pp, 64), std(0xffffff, .15, 0, {side: THREE.DoubleSide}), 0, 0, 0, pl);
    R.plate = pl; pl.visible = false; R.plateItems = group(0, 0.009, 0, pl);

    // cooling rack spot
    const rk = group(2.62, TOP, -1.25);
    const wire = std(0xc8c4c2, .3, .9);
    for (let i = 0; i < 12; i++) cyl(0.002, 0.002, 0.34, wire, -0.22 + i * 0.04, 0.025, 0, rk, 5).rotation.x = Math.PI / 2;
    for (let i = 0; i < 9; i++) cyl(0.002, 0.002, 0.46, wire, 0, 0.026, -0.16 + i * 0.04, rk, 5).rotation.z = Math.PI / 2;
    [[-.22, -.16], [.22, -.16], [-.22, .16], [.22, .16]].forEach(([x, z]) => cyl(0.003, 0.003, 0.025, wire, x, 0.0125, z, rk, 5));
    R.rack = rk; rk.visible = false;

    // floured counter work surface (cutouts / kneading)
    R.dough = group(0.2, TOP, -1.2);
    R.doughDisc = mesh(new THREE.CylinderGeometry(1, 1, 1, 64), std(0xe8d8b8, .75, 0, {bumpMap: TX.lumps(.05), bumpScale: 0.002}), 0, 0.5, 0, R.dough);
    R.dust = mesh(new THREE.CircleGeometry(0.22, 40), std(0xfaf7f0, 1, 0, {transparent: true, opacity: .0}), 0, 0.0015, 0, R.dough);
    R.dust.rotation.x = -Math.PI / 2; R.dust.castShadow = false;
    pick(R.dough, 'dough', 'Dough'); R.dough.visible = false;

    // proof towel
    R.towel = mesh(new THREE.PlaneGeometry(0.34, 0.34, 12, 12), std(0xffffff, .9, 0, {map: TX.towel(), side: THREE.DoubleSide}), 0.85, TOP + 0.13, -1.2);
    R.towel.rotation.x = -Math.PI / 2; R.towel.visible = false;
  }

  // ---------- decor ----------
  function decor() {
    // string lights around window
    const cols = [0xff4d6d, 0xffd24a, 0x5ad18a, 0x6ab8ff, 0xff9ad0];
    R.bulbs = [];
    const path = [];
    for (let i = 0; i <= 16; i++) path.push([-0.86 + i * 0.1075, 2.17 - Math.sin(i / 16 * Math.PI * 4) * 0.025]);
    for (let i = 1; i <= 8; i++) path.push([0.88, 2.17 - i * 0.1]);
    for (let i = 1; i <= 8; i++) path.unshift([-0.88, 2.17 - i * 0.1]);
    path.forEach(([x, y], i) => {
      const c = cols[i % cols.length];
      const b = mesh(new THREE.SphereGeometry(0.011, 10, 8), new THREE.MeshStandardMaterial({color: c, emissive: c, emissiveIntensity: 2.2, roughness: .3}), x, y, BACK + 0.06);
      b.scale.y = 1.4; b.castShadow = false; R.bulbs.push(b);
    });
    // little tree on right counter
    const tg = group(3.0, TOP, -1.42), {lathe} = R.kitHelpers;
    mesh(lathe([[0, 0], [0.034, 0], [0.04, 0.05], [0.046, 0.052], [0.047, 0.064], [0.042, 0.065], [0.04, 0.058], [0, 0.058]], 32), std(0x7a1f2e, .35), 0, 0, 0, tg);
    cyl(0.009, 0.012, 0.05, std(0x5a3a24, .85), 0, 0.08, 0, tg, 10);
    const TT = 8, treeR = y => 0.125 * (1 - (y - 0.08) / 0.3);
    for (let i = 0; i < TT; i++) {
      const t = i / TT, r = 0.13 * (1 - t * 0.86), h = 0.075 - t * 0.02, y = 0.115 + t * 0.235;
      const geo = new THREE.ConeGeometry(r, h, 56, 4, true), p = geo.attributes.position, v = new THREE.Vector3();
      for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k); const ny = (v.y + h / 2) / h, a = Math.atan2(v.z, v.x), kk = 1 - ny;
        const tuft = 0.5 + 0.5 * Math.sin(a * 11 + i * 1.7) * Math.sin(a * 4 - i);
        v.x *= 1 + 0.2 * kk * tuft; v.z *= 1 + 0.2 * kk * tuft; v.y -= kk * 0.014 * (0.4 + tuft) + TX.fbm(v.x * 90, v.z * 90 + i, 2) * 0.004; p.setXYZ(k, v.x, v.y, v.z); }
      geo.computeVertexNormals();
      const col = new THREE.Color(0x1d5234).offsetHSL((i % 2) * 0.01, 0, -0.02 + (i % 3) * 0.015);
      mesh(geo, std(col, .92, 0, {side: THREE.DoubleSide, bumpMap: TX.speckle([255, 255, 255], 60, '#000000'), bumpScale: 0.002}), 0, y, 0, tg);
    }
    // gold garland spiral
    { const pts = []; for (let k = 0; k <= 90; k++) { const t = k / 90, y = 0.1 + t * 0.24, r = 0.13 * (1 - (y - 0.1) / 0.27) * 0.92 + 0.008, a = t * Math.PI * 7; pts.push(new THREE.Vector3(Math.cos(a) * r, y - 0.012 * Math.abs(Math.sin(a * 2)), Math.sin(a) * r)); }
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 220, 0.0028, 5, false), std(0xd9b040, .3, .85), 0, 0, 0, tg); }
    // glass ornaments with caps
    { const oc = [0x7a1f2e, 0xc9a227, 0xd8d8e0, 0x1a1214, 0xb3203a];
      for (let i = 0; i < 20; i++) { const y = 0.11 + (i / 20) * 0.22, a = i * 2.39 + 0.5, r = 0.125 * (1 - (y - 0.1) / 0.28) * 0.9 + 0.01;
        const og = group(Math.cos(a) * r, y - 0.012, Math.sin(a) * r, tg), s = 0.006 + (1 - i / 20) * 0.003;
        mesh(new THREE.SphereGeometry(s, 14, 10), new THREE.MeshPhysicalMaterial({color: oc[i % oc.length], metalness: .7, roughness: .18, clearcoat: 1}), 0, 0, 0, og);
        cyl(s * 0.35, s * 0.35, s * 0.4, std(0xd9b040, .3, .9), 0, s, 0, og, 8); } }
    // 5 point star
    { const sh = new THREE.Shape(); for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 0.009 : 0.022; k ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      const sg = new THREE.ExtrudeGeometry(sh, {depth: 0.004, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1}); sg.center();
      mesh(sg, new THREE.MeshStandardMaterial({color: 0xffd24a, emissive: 0xffb020, emissiveIntensity: 1.4, metalness: .5, roughness: .3}), 0, 0.375, 0, tg); }
    // presents
    [[0.1, 0.07, 0.055, 0.05, 0x7a1f2e, 0xd9b040], [-0.085, 0.06, 0.05, 0.04, 0x1a1214, 0xb3203a], [0.02, 0.11, 0.045, 0.035, 0xf2ede4, 0x7a1f2e]].forEach(([px, pz, w, h, c, rc]) => {
      const pg = group(px, 0, pz, tg); pg.rotation.y = px * 6;
      box(w, h, w, std(c, .5), 0, h / 2, 0, pg); box(w + 0.001, h + 0.001, 0.008, std(rc, .35, .3), 0, h / 2, 0, pg); box(0.008, h + 0.001, w + 0.001, std(rc, .35, .3), 0, h / 2, 0, pg);
      [-1, 1].forEach(s => { const bw = mesh(new THREE.TorusGeometry(0.008, 0.0025, 6, 14), std(rc, .35, .3), s * 0.007, h + 0.004, 0, pg); bw.scale.set(1, .7, .5); bw.rotation.z = s * 0.5; }); });
    for (let i = 0; i < 18; i++) { const a = i * 2.4 + 1.2, y = 0.12 + i * 0.0125, r = 0.125 * (1 - (y - 0.1) / 0.28) * 0.95 + 0.006;
      const c = cols[i % cols.length];
      const b = mesh(new THREE.SphereGeometry(0.007, 8, 6), new THREE.MeshStandardMaterial({color: c, emissive: c, emissiveIntensity: 2}), Math.cos(a) * r, y, Math.sin(a) * r, tg);
      R.bulbs.push(b); }
    // utensil jar + plant on left
    const pot = group(-2.75, TOP, -1.45);
    { const {lathe} = R.kitHelpers;
      mesh(lathe([[0, 0], [0.036, 0], [0.044, 0.07], [0.052, 0.072], [0.053, 0.09], [0.047, 0.091], [0.045, 0.08], [0, 0.08]], 32), std(0x2b1d22, .35), 0, 0, 0, pot);
      const soil = mesh(new THREE.CircleGeometry(0.045, 24), std(0x2a1c14, .95, 0, {bumpMap: TX.lumps(.5), bumpScale: 0.002}), 0, 0.084, 0, pot); soil.rotation.x = -Math.PI / 2;
      const leaf = new THREE.PlaneGeometry(1, 1, 4, 6), lp = leaf.attributes.position;
      for (let k = 0; k < lp.count; k++) { const x = lp.getX(k), y = lp.getY(k) + 0.5, w = Math.pow(Math.sin(Math.PI * Math.min(1, y * 1.05)), 0.8) * 0.5;
        lp.setXYZ(k, x * 2 * w, y, (x * x) * 0.5 - y * y * 0.12); }
      leaf.computeVertexNormals();
      const lm = [std(0x3e8a42, .5, 0, {side: THREE.DoubleSide}), std(0x4f9c4a, .5, 0, {side: THREE.DoubleSide}), std(0x2f7438, .55, 0, {side: THREE.DoubleSide})], stemM = std(0x4a7a34, .7);
      for (let s = 0; s < 6; s++) { const a = s * 1.05, sx = Math.cos(a) * 0.018, sz = Math.sin(a) * 0.018, hgt = 0.06 + (s % 3) * 0.02;
        const st = cyl(0.0018, 0.0022, hgt, stemM, sx, 0.084 + hgt / 2, sz, pot, 6); st.rotation.set(Math.sin(a) * 0.25, 0, -Math.cos(a) * 0.25);
        for (let l = 0; l < 4; l++) { const ly = 0.09 + hgt * (0.35 + l * 0.22), sc = 0.03 - l * 0.004, la = a + l * 1.9;
          const lf = mesh(leaf, lm[(s + l) % 3], sx * (1.3 + l * 0.2), ly, sz * (1.3 + l * 0.2), pot); lf.scale.setScalar(sc);
          lf.rotation.set(-1.0 + l * 0.15, -la + Math.PI / 2, 0, 'YXZ'); } } }
    // cookbook stand
    const cb = box(0.18, 0.24, 0.025, std(0x7a1f2e, .6), -2.95, TOP + 0.12, -1.48); cb.rotation.x = -0.25;
    // dish towel on oven handle
    const tw = mesh(new THREE.PlaneGeometry(0.16, 0.26), std(0xffffff, .9, 0, {map: TX.towel(), side: THREE.DoubleSide}), -0.1, 0.48, 0.075, R.oven.door);
    // rug
    const rug = mesh(new THREE.PlaneGeometry(1.6, 0.7), std(0xffffff, .95, 0, {map: TX.towel('#1a1214', '#6b1a26')}), 0, 0.003, -0.4);
    rug.rotation.x = -Math.PI / 2; rug.castShadow = false;
  }

  // ---------- soft contact shadows (fake ambient occlusion) ----------
  let _ctex = null;
  function contactTex() {
    if (_ctex) return _ctex;
    const c = TX.cv(128, 128), g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return _ctex = new THREE.CanvasTexture(c);
  }
  function contact(obj, w, d, op = 1) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({map: contactTex(), transparent: true, depthWrite: false, opacity: op}));
    m.rotation.x = -Math.PI / 2; m.scale.set(w, d, 1); m.position.y = 0.0012; m.renderOrder = 1; m.castShadow = m.receiveShadow = false;
    obj.add(m); obj.userData.contact = m; return m;
  }
  function addContacts() {
    const sz = o => { const b = new THREE.Box3().setFromObject(o); return [b.max.x - b.min.x, b.max.z - b.min.z]; };
    for (const id in R.ing) { const g = R.ing[id]; const [w, d] = sz(g); contact(g, w * 1.35 + 0.02, d * 1.35 + 0.02, 0.9); }
    [R.scale, R.tray, R.skillet, R.pot, R.plate, R.rack, R.waffleIron].forEach(o => { if (!o) return; const v = o.visible; o.visible = true; const [w, d] = sz(o); o.visible = v; contact(o, w * 1.25, d * 1.25, 0.7); });
    for (const k in R.pans) { const p = R.pans[k], v = p.visible; p.visible = true; const [w, d] = sz(p); p.visible = v; contact(p, w * 1.3, d * 1.3, 0.75); }
  }

  // ---------- steam wisps ----------
  let _stex = null;
  function steamTex() { if (_stex) return _stex; const c = TX.cv(64, 64), g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return _stex = new THREE.CanvasTexture(c); }
  const steamPool = [];
  function steam(pos, amt = 1) {
    let s = steamPool.find(p => !p.visible);
    if (!s) { if (steamPool.length > 70) return; s = new THREE.Sprite(new THREE.SpriteMaterial({map: steamTex(), transparent: true, depthWrite: false, opacity: 0})); scene.add(s); steamPool.push(s); }
    s.visible = true; s.position.copy(pos).add(new THREE.Vector3((Math.random() - .5) * 0.03, 0.01, (Math.random() - .5) * 0.03));
    s.userData = {life: 1, vx: (Math.random() - .5) * 0.01, amt}; s.scale.setScalar(0.02);
  }
  function steamTick(dt) {
    steamPool.forEach(s => { if (!s.visible) return; const u = s.userData; u.life -= dt * 0.45; if (u.life <= 0) { s.visible = false; return; }
      s.position.y += dt * 0.05; s.position.x += u.vx * dt + Math.sin(u.life * 9) * 0.0004; s.scale.setScalar(0.02 + (1 - u.life) * 0.07);
      s.material.opacity = Math.sin(u.life * Math.PI) * 0.45 * u.amt; });
  }

  // ---------- raycast ----------
  const ray = new THREE.Raycaster(), mv = new THREE.Vector2();
  function pickAt(x, y) {
    mv.set(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1);
    ray.setFromCamera(mv, camera);
    const hits = ray.intersectObjects(pickables.filter(p => p.visible), true);
    for (const h of hits) { let o = h.object; let vis = true;
      while (o) { if (!o.visible) vis = false; if (o.userData.pick) return vis ? {obj: o, point: h.point, id: o.userData.pick} : null; o = o.parent; } }
    return null;
  }
  function rayPlane(x, y, planeY) {
    mv.set(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1);
    ray.setFromCamera(mv, camera);
    const p = new THREE.Plane(V3(0, 1, 0), -planeY), out = V3();
    return ray.ray.intersectPlane(p, out) ? out : null;
  }

  return {steam, steamTick, init, views, R, TOP, BACK, FRONT, pickAt, rayPlane, highlight, drawScale, drawOvenLCD, bowlR, fillHeight,
    std, mesh, box, cyl, group, pick, BOWL_POS, get camera() { return camera; }, get scene() { return scene; }, get renderer() { return renderer; }};
})();
