// game state + interaction + UI
(() => {
  const $ = id => document.getElementById(id);
  const clamp = SIM.clamp, lerp = SIM.lerp;
  const {renderer, scene, camera} = K.init($('view'));
  const R = K.R;
  const TOP = K.TOP;
  const discGeo = R.doughDisc.geometry;

  // ---------- state ----------
  let S = null;            // current session
  let metric = false; try { metric = localStorage.getItem('bakehouse-units') === 'metric'; } catch (e) {}
  let speed = 10;          // game seconds per real second
  const SPEEDS = [1, 10, 30, 60];
  let camAnim = null, curView = 'title';
  let hover = null, mouse = {x: 0, y: 0, down: false};

  function newSession(recipe, free) {
    return {
      recipe, free, method: free ? null : recipe.method,
      phase: 'prep', clock: 0,
      grams: {}, order: [],
      mix: 1, gluten: 0, creamStrokes: 0, totalStrokes: 0, flourIn: false,
      butterState: 'cold', shell: false, tareOff: 0,
      held: null, tool: null, pour: null, spoon: '1/2',
      blobs: [], residue: 0,
      items: [], tech: {}, cal: null,
      oven: {set: 0, temp: SIM.ROOM, on: false, heating: false, open: false, light: false, timer: 0, timerRun: false, items: [], loaded: false, beeped: false, preheatedAt: null},
      stove: {level: 0, temp: SIM.ROOM, buttered: 0},
    };
  }

  // ---------- unit helpers ----------
  const fmtT = f => metric ? Math.round((f - 32) * 5 / 9) + '°C' : Math.round(f) + '°F';
  const fmtClock = s => { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const total = () => Object.values(S.grams).reduce((a, b) => a + b, 0);

  // ---------- camera ----------
  function goView(name, instant) {
    const v = K.views[name]; curView = name; $('tip').style.display = 'none';
    if (instant) { camera.position.copy(v.pos); camTarget.copy(v.tgt); camera.lookAt(camTarget); camAnim = null; return; }
    camAnim = {from: camera.position.clone(), fromT: camTarget.clone(), to: v.pos.clone(), toT: v.tgt.clone(), t: 0};
    renderViews();
  }
  const camTarget = K.views.title.tgt.clone();

  // ---------- toast / tip ----------
  let toastTimer;
  function toast(t, ms = 2200) { const el = $('toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), ms); }

  // ---------- title ----------
  function bestStars() { try { return JSON.parse(localStorage.getItem('bakehouse-best') || '{}'); } catch (e) { return {}; } }
  function saveBest(id, s) { try { const b = bestStars(); if (!b[id] || b[id] < s) { b[id] = s; localStorage.setItem('bakehouse-best', JSON.stringify(b)); } } catch (e) {} }
  function starStr(s) { let o = ''; for (let i = 1; i <= 5; i++) o += s >= i ? '★' : s >= i - .5 ? '⯪' : '☆'; return o; }
  let titleCat = 'all', titleHol = 'xmas';
  function buildTitle() {
    const cats = $('recipeCats'); cats.innerHTML = '';
    CATS.forEach(([id, l]) => { const b = document.createElement('button'); b.className = 'chip' + (titleCat === id ? ' on' : ''); b.textContent = l;
      b.onclick = () => { titleCat = id; SFX.click(); buildTitle(); }; cats.appendChild(b); });
    if (titleCat === 'hol') { const br = document.createElement('div'); br.style.flexBasis = '100%'; br.style.height = '0'; cats.appendChild(br);
      HOLIDAYS.forEach(([id, l]) => { const b = document.createElement('button'); b.className = 'chip' + (titleHol === id ? ' on' : ''); b.textContent = l;
        b.onclick = () => { titleHol = id; SFX.click(); buildTitle(); }; cats.appendChild(b); }); }
    const grid = $('recipeGrid'); grid.innerHTML = '';
    const best = bestStars();
    RECIPES.filter(r => titleCat === 'all' || (titleCat === 'hol' ? (r.hol || []).includes(titleHol) : r.cat === titleCat)).forEach(r => {
      const b = document.createElement('button'); b.className = 'rcard';
      b.innerHTML = `${r.name}<div class="meta"><span>${'●'.repeat(r.diff)}${'○'.repeat(3 - r.diff)}</span><span class="best">${best[r.id] ? starStr(best[r.id]) : ''}</span></div>`;
      b.onclick = () => start(r, false);
      grid.appendChild(b);
    });
  }
  $('btnFree').onclick = () => start(RECIPES[0], true);

  // ---------- start ----------
  function start(recipe, free) {
    resetWorld();
    S = newSession(recipe, free);
    $('title').classList.add('hidden'); $('results').classList.add('hidden'); $('btnBackRes').classList.add('hidden');
    $('hud').classList.remove('hidden');
    $('recipeCard').classList.toggle('hidden', free);
    buildRecipeCard();
    goView('prep');
    if (recipe.method === 'meal') setupMeal();
    renderAll();
  }

  function resetWorld() {
    // ingredients home
    for (const id in R.ing) { const g = R.ing[id]; g.position.copy(g.userData.home); g.rotation.copy(g.userData.homeRot); g.visible = true; if (g.userData.contact) g.userData.contact.visible = true; }
    R.eggs.forEach(e => e.visible = true); R.bananas.forEach(b => b.visible = true);
    R.butterBlock.scale.set(1, 1, 1);
    for (const k in R.tools) { const t = R.tools[k]; t.position.copy(t.userData.home); t.rotation.copy(t.userData.homeRot); t.visible = true; }
    R.pin.position.copy(R.pin.userData.home); R.pin.rotation.set(0, 0, 0);
    R.bowl.position.copy(R.bowlHome); R.bowl.rotation.set(0, 0, 0); R.bowl.visible = true; R.scale.visible = true;
    R.surface.visible = false; R.doughBall.visible = false; clearGroup(R.blobs);
    R.tray.visible = false; R.tray.position.copy(R.trayHome); clearGroup(R.trayItems);
    for (const k in R.pans) { const p = R.pans[k]; p.visible = false; p.position.copy(p.userData.home); clearGroup(p.userData.fill); }
    R.skillet.visible = false; clearGroup(R.pancakeGroup);
    R.plate.visible = false; clearGroup(R.plateItems);
    R.rack.visible = false; R.dough.visible = false; R.towel.visible = false;
    if (R.popGroup) { scene.remove(R.popGroup); R.popGroup = null; }
    if (R.resultGroup) { scene.remove(R.resultGroup); R.resultGroup = null; }
    if (R.decoGroup) { scene.remove(R.decoGroup); R.decoGroup = null; }
    if (R.chillGroup) { scene.remove(R.chillGroup); R.chillGroup = null; }
    if (R.fryGroup) { R.pot.remove(R.fryGroup); R.fryGroup = null; } R.flames = null; R.smoke = null; R.waffleIron.visible = false;
    R.potWater.material.color.set(0xcfe3ea); R.potWater.material.opacity = 0.6; R.potWater.position.y = 0.095; R.potBubbles.count = 0;
    R.pot.visible = false; R.potWater.visible = false; R.sauce.visible = false; R.garlicBits.visible = false; R.butterBlob.visible = false;
    if (R.pastaIM) { R.pastaIM.parent && R.pastaIM.parent.remove(R.pastaIM); R.pastaIM = null; }
    if (R.mealExtras) { R.mealExtras.forEach(o => o.parent && o.parent.remove(o)); R.mealExtras = null; }
    R.burners.forEach(b => b.material.emissive.setHex(0)); SFX.boil(0); SFX.sizzle(0);
    for (const k in R.pans) R.pans[k].children.forEach(ch => ch.visible = true);
    R.doughDisc.geometry = discGeo; R.dust.material.opacity = 0; R.tray.rotation.set(0, 0, 0);
    R.plate.position.set(2.62, TOP, -1.22);
    R.oven.door.rotation.x = 0; R.ovenLight.intensity = 0; R.oven.element.material.emissive.setHex(0);
    R.burners.forEach(b => b.material.emissive.setHex(0));
    K.drawOvenLCD('OFF', ''); K.drawScale(0);
  }
  function clearGroup(g) { while (g.children.length) { const c = g.children.pop(); c.parent = null; } }

  // ---------- recipe card ----------
  function buildRecipeCard() {
    const r = S.recipe; $('rcTitle').textContent = r.name;
    const t = $('rcIng'); t.innerHTML = '';
    for (const id of Object.keys(r.ing)) {
      const tr = document.createElement('tr'); tr.dataset.id = id;
      const sh = r.show && r.show[id];
      const show = sh && !/\d+ g/.test(sh) ? sh : amountStr(id, r.ing[id]) + (sh && sh.includes(',') ? sh.slice(sh.indexOf(',')) : '');
      tr.innerHTML = `<td>${ING[id].name}</td><td class="amt">${show}</td><td class="got"></td>`;
      t.appendChild(tr);
    }
    if (r.pasta) { const tr = document.createElement('tr'); tr.dataset.id = 'pasta'; tr.innerHTML = `<td>${PASTAS[r.pasta].name}</td><td class="amt">${metric ? '227 g' : '½ lb'}</td><td class="got"></td>`; t.insertBefore(tr, t.firstChild); }
    const ol = $('rcSteps'); ol.innerHTML = '';
    r.steps.forEach(s => { const li = document.createElement('li'); li.textContent = metric ? s.replace(/(\d+)°F/g, (_, f) => Math.round((f - 32) * 5 / 9) + '°C') : s; ol.appendChild(li); });
  }
  $('rcToggle').onclick = () => { const b = $('rcBody'); b.classList.toggle('hidden'); $('rcToggle').textContent = b.classList.contains('hidden') ? '+' : '–'; };
  function updateRecipeCard() {
    if (!S || S.free) return;
    document.querySelectorAll('#rcIng tr').forEach(tr => {
      const id = tr.dataset.id;
      if (id === 'pasta') { const P = S.meal && S.meal.pot; tr.querySelector('.got').textContent = P && P.added ? PASTAS[P.type].name.split(' ')[0] : ''; tr.className = P && P.added ? (P.type === S.recipe.pasta ? 'ok' : 'part') : ''; return; }
      const want = S.recipe.ing[id], got = S.grams[id] || 0;
      const cell = tr.querySelector('.got');
      if (!got) { cell.textContent = ''; tr.className = ''; return; }
      cell.textContent = amountStr(id, got);
      const d = got / want;
      tr.className = Math.abs(d - 1) <= 0.06 ? 'ok' : d > 1.06 ? 'over' : 'part';
    });
  }
  function fmtCups(c) {
    if (c < 0.22) { const tb = Math.round(c * 16 * 2) / 2; if (tb >= 1) return (tb % 1 ? Math.floor(tb) + '½' : tb) + ' tbsp'; return fmtTsp(c * 48); }
    const fr = [[0, ''], [.25, '¼'], [1 / 3, '⅓'], [.5, '½'], [2 / 3, '⅔'], [.75, '¾']];
    const whole = Math.floor(c + 1e-6), f = c - whole;
    let best = [1, '']; for (const x of fr) if (Math.abs(x[0] - f) < Math.abs(best[0] - f)) best = x;
    const cupWord = (w, lab) => (w > 1 || (w >= 1 && lab)) ? ' cups' : ' cup';
    if (Math.abs(f - best[0]) * 16 < 0.75) { const w = best[0] === 1 ? whole + 1 : whole, lab = best[0] === 1 ? '' : best[1]; return ((w || '') + lab || '0') + cupWord(w, lab); }
    let lo = fr[0]; for (const x of fr) if (x[0] <= f + 1e-6) lo = x;
    const tb = Math.round((f - lo[0]) * 16), base = (whole || '') + lo[1];
    return base ? base + cupWord(whole, lo[1]) + ' + ' + tb + ' tbsp' : tb + ' tbsp';
  }
  function fmtButter(g) {
    const tb = g / 14.2, st = tb / 8, half = Math.round(st * 2) / 2;
    if (half >= 0.5 && Math.abs(st - half) * 8 < 0.6) return (half === 0.5 ? '½' : half % 1 ? Math.floor(half) + '½' : half) + (half > 1 ? ' sticks' : ' stick');
    const rr = Math.round(tb * 2) / 2; return (rr % 1 ? Math.floor(rr) + '½' : rr) + ' tbsp';
  }
  function amountStr(id, g) {
    const ing = ING[id];
    if (ing.measure === 'count') { const n = Math.round(g / (ing.each || 50)), u = ing.unit || 'egg'; return n + ' ' + (n === 1 ? u : u === 'box' ? 'boxes' : u === 'leaf' ? 'leaves' : u + 's'); }
    if (ing.measure === 'spoon') return fmtTsp(g / ing.gpt);
    if (metric) return Math.round(g) + ' g';
    if (ing.measure === 'special') return fmtCups(g / ing.gpc);
    if (id === 'butter') return fmtButter(g);
    return fmtCups(g / ing.gpc);
  }
  function fmtTsp(t) {
    if (t >= 2.9 && Math.abs(t / 3 - Math.round(t / 3)) < .05) return Math.round(t / 3) + ' tbsp';
    const whole = Math.floor(t + 1e-6), fr = t - whole;
    const map = [[0, ''], [.125, '⅛'], [.25, '¼'], [.375, '⅜'], [.5, '½'], [.625, '⅝'], [.75, '¾'], [.875, '⅞'], [1, '']];
    let best = map[0]; for (const m of map) if (Math.abs(m[0] - fr) < Math.abs(best[0] - fr)) best = m;
    const w = best[0] === 1 ? whole + 1 : whole;
    return ((w ? w : '') + best[1] || '0') + ' tsp';
  }

  // ---------- phases ----------
  const PHASES = [['prep', 'Mix'], ['shape', 'Shape'], ['bake', 'Bake'], ['done', 'Taste']];
  function renderPhases() {
    const el = $('phases'); el.innerHTML = '';
    const PH = S.method === 'meal' ? [['cook', 'Cook'], ['done', 'Eat']] : PHASES;
    const idx = PH.findIndex(p => p[0] === S.phase);
    PH.forEach(([id, l], i) => { const d = document.createElement('div'); d.className = 'ph' + (i === idx ? ' on' : i < idx ? ' done' : '');
      d.textContent = (S.method === 'griddle' && id === 'bake') ? 'Cook' : l; el.appendChild(d); });
  }

  // ---------- speeds ----------
  function renderSpeeds() {
    const el = $('speeds'); el.innerHTML = '';
    SPEEDS.forEach(s => { const b = document.createElement('button'); b.className = 'chip' + (s === speed ? ' on' : ''); b.textContent = s + '×';
      b.onclick = () => { speed = s; renderSpeeds(); }; el.appendChild(b); });
  }
  $('btnUnits').textContent = metric ? 'Metric' : 'US';
  $('btnUnits').onclick = () => { metric = !metric; $('btnUnits').textContent = metric ? 'Metric' : 'US';
    try { localStorage.setItem('bakehouse-units', metric ? 'metric' : 'us'); } catch (e) {}
    if (S) { buildRecipeCard(); updateRecipeCard(); renderActions(); renderReadouts(); } };
  $('btnMusic').textContent = SFX.musicOn ? 'Music on' : 'Music off';
  $('btnMusic').onclick = () => { SFX.setMusic(!SFX.musicOn); $('btnMusic').textContent = SFX.musicOn ? 'Music on' : 'Music off'; };
  addEventListener('pointerdown', () => SFX.startMusic(), {once: true});
  $('btnSound').textContent = SFX.muted ? 'Sound off' : 'Sound on';
  $('btnSound').onclick = () => { SFX.setMuted(!SFX.muted); $('btnSound').textContent = SFX.muted ? 'Sound off' : 'Sound on'; };
  $('btnMenu').onclick = () => toMenu();
  $('btnGfx').textContent = {low: 'Low gfx', med: 'Med gfx', high: 'High gfx'}[R.gfx];
  $('btnGfx').onclick = () => { try { localStorage.setItem('bakehouse-gfx', {low: 'med', med: 'high', high: 'low'}[R.gfx]); } catch (e) {} location.reload(); };

  // ---------- views (camera buttons) ----------
  function renderViews() {
    const el = $('views'); el.innerHTML = '';
    if (!S) return;
    let list = [];
    if (S.phase === 'cook') list = [['stove', 'Stove'], ['dinner', 'Dinner shelf'], ['cabinet', 'Cabinet'], ['fridge', 'Fridge'], ['prep', 'Pantry']];
    else if (S.phase === 'prep') list = [['prep', 'Pantry'], ['cabinet', 'Cabinet'], ['fridge', 'Fridge'], ['dinner', 'Dinner shelf'], ['bowl', 'Bowl']];
    else if (S.phase === 'shape') list = S.method === 'griddle' ? [] : [['work', 'Counter']];
    else if (S.phase === 'bake') list = S.method === 'griddle' ? [['stove', 'Stove']] : [['oven', 'Oven'], ['work', 'Counter']];
    list.forEach(([v, l]) => { const b = document.createElement('button'); b.className = 'chip' + (curView === v ? ' on' : ''); b.textContent = l;
      b.onclick = () => goView(v); el.appendChild(b); });
  }

  // ---------- action bar ----------
  function btn(label, fn, cls = '', opts = {}) {
    const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls;
    if (opts.hold) {
      const on = e => { e.preventDefault(); b.classList.add('holding'); opts.hold(true); };
      const off = () => { if (b.classList.contains('holding')) { b.classList.remove('holding'); opts.hold(false); } };
      b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
    } else b.onclick = e => { SFX.click(); fn(e); };
    if (opts.disabled) b.disabled = true;
    return b;
  }
  function grp(label, ...kids) { const g = document.createElement('div'); g.className = 'grp';
    if (label) { const s = document.createElement('span'); s.className = 'lbl'; s.textContent = label; g.appendChild(s); }
    kids.flat().filter(Boolean).forEach(k => g.appendChild(k)); return g; }

  function renderActions() {
    const el = $('actions'); el.innerHTML = '';
    if (!S) return;
    const add = g => el.appendChild(g);
    if (S.phase === 'cook') { if (S.held) heldActions(add); else mealActions(add); return; }
    if (S.phase === 'prep') {
      if (S.held) {
        const ing = ING[S.held];
        if (S.held === 'butter') add(grp('Butter', ['cold', 'soft', 'melted'].map(st => btn(st === 'soft' ? 'Softened' : st[0].toUpperCase() + st.slice(1),
          () => { S.butterState = st; renderActions(); }, S.butterState === st ? 'on' : ''))));
        if (ing.measure === 'pour' && metric) add(grp(null, btn(S.held === 'butter' ? 'Add' : 'Pour', null, 'primary hold', {hold: on => setPour(on)})));
        if (ing.measure === 'pour' && !metric) add(grp(null, (S.held === 'butter' ? US_BUTTER : US_CUPS).map(m => btn(m.label, () => cupAdd(m)))));
        if (ing.measure === 'spoon') add(grp(null, SPOONS.map(sp => btn(sp.label, () => spoonAdd(sp)))));
        if (S.held === 'banana') add(grp(null, btn('Mash in a banana', mashBanana, 'primary')));
        else if (S.held !== 'egg' && ing.measure === 'count') add(grp(null, btn(ing.addLabel, () => addWhole(S.held), 'primary')));
        else if (ing.measure === 'count') add(grp(null, btn('Crack egg', crackEgg, 'primary'), S.shell ? btn('Fish out shell', () => { S.shell = false; toast('Got it'); renderActions(); }) : null));
        add(grp(null, btn('Put back', putBack)));
      } else if (S.tool) {
        add(grp('Mix', [['whisk', 'Whisk'], ['spatula', 'Spatula'], ['mixer', 'Hand mixer']].map(([k, l]) => btn(l, () => setTool(k), S.tool === k ? 'on' : ''))));
        add(grp(null, btn('Put down', () => setTool(null))));
      } else {
        add(grp('Mix', btn('Whisk', () => setTool('whisk')), btn('Spatula', () => setTool('spatula')), btn('Hand mixer', () => setTool('mixer'))));
        add(grp(null, btn('Tare', tare), btn('Dump bowl', dumpBowl)));
        const canNext = total() > 0;
        add(grp(null, btn(S.free ? 'Done mixing' : 'Next', () => S.free ? chooseMethod() : tryNext(), 'primary', {disabled: !canNext})));
      }
    } else if (S.phase === 'method') {
      add(grp('Make', [['scoop', 'Cookies'], ['cutout', 'Cutouts'], ['pan:square', 'Square pan'], ['pan:round', 'Cake pan'], ['pan:loaf', 'Loaf pan'], ['muffin', 'Muffin tin'], ['griddle', 'Pancakes'], ['loaf', 'Bread']]
        .map(([m, l]) => btn(l, () => pickMethod(m)))));
      add(grp(null, btn('Back', () => { S.phase = 'prep'; renderAll(); })));
    } else if (S.phase === 'shape') shapeActions(add);
    else if (S.phase === 'bake') bakeActions(add);
    else if (S.phase === 'topping') toppingActions(add);
    else if (S.phase === 'cakepop') popActions(add);
    else if (S.phase === 'layer') layerActions(add);
    else if (S.phase === 'ghouse') ghouseActions(add);
    else if (S.phase === 'soak') soakActions(add);
    else if (S.phase === 'decorate') decoActions(add);
  }

  function tryNext() {
    const missing = Object.keys(S.recipe.ing).filter(k => !(S.grams[k] > 0));
    if (missing.length) { toast('Still need: ' + missing.map(k => ING[k].name.toLowerCase()).join(', '), 3000); return; }
    if (S.mix < 0.5 && !S.recipe.noMix) { toast('Mix it first', 2000); return; }
    toShape();
  }

  // ---------- readouts ----------
  function renderReadouts() {
    const el = $('readouts'); if (!S) { el.innerHTML = ''; return; }
    let h = '';
    const ro = (l, v) => `<div class="ro"><span class="lbl">${l}</span><span>${v}</span></div>`;
    const meter = (v, col) => `<div class="meter"><i style="width:${clamp(v, 0, 1) * 100}%;${col ? 'background:' + col : ''}"></i></div>`;
    if (S.phase === 'cook') h += mealReadouts(ro);
    else if (S.phase === 'prep' || S.phase === 'method') {
      h += `<div class="ro"><span class="lbl">Scale</span><b class="lcd">${scaleStr()}</b></div>`;
      if (total() > 0) { h += ro('Mixed', Math.round(S.mix * 100) + '%') + meter(S.mix); }
      const R0 = S.recipe;
      if ((S.grams.butter || 0) > 0 && R0.butter) { const want = R0.butter === 'melted' ? 'melted' : 'soft', bs = S.butterState || 'soft';
        h += ro('Butter', `<b style="color:${bs === want ? 'var(--good)' : 'var(--bad)'}">${{cold: 'Cold', soft: 'Softened', melted: 'Melted'}[bs]}</b>`); }
      if (R0.cream && !S.free && (S.grams.butter || 0) > 0) {
        const c = S.creamStrokes, lbl = c < 4 ? 'Grainy' : c < 10 ? 'Smooshed' : c < 18 ? 'Getting creamy' : 'Light + fluffy';
        h += ro(S.creamClosed ? 'Creamed' : 'Creaming', `<b style="color:${c >= 18 ? 'var(--good)' : c >= 8 ? 'var(--warn)' : 'var(--bad)'}">${lbl}</b>`) + meter(c / 18, c >= 18 ? 'var(--good)' : 'var(--warn)'); }
      if (S.flourIn && R0.gluten && !R0.noMix && !S.free) {
        const G0 = R0.gluten, gl = S.gluten / G0; let lbl, col;
        if (R0.lumpy) { if (S.mix < 0.5) [lbl, col] = ['Dry flour pockets', 'var(--warn)']; else if (gl <= 1.6) [lbl, col] = ['Lumpy, perfect', 'var(--good)']; else [lbl, col] = ['Overmixed', 'var(--bad)']; }
        else if (gl > 1.7) [lbl, col] = ['Overmixed, tough', 'var(--bad)'];
        else if (gl > 1.25) [lbl, col] = ['Getting overmixed', 'var(--bad)'];
        else if (S.mix < 0.72) [lbl, col] = ['Floury streaks', 'var(--warn)'];
        else if (S.mix < 0.85) [lbl, col] = ['Almost mixed', 'var(--warn)'];
        else [lbl, col] = ['Just combined', 'var(--good)'];
        h += ro('Batter', `<b style="color:${col}">${lbl}</b>`) + meter(Math.min(1, gl / 1.8), col); }
      if (R0.cheesecake && S.grams.egg) { const e = S.eggStrokes || 0; h += ro('Eggs', `<b style="color:${e > 30 ? 'var(--bad)' : 'var(--good)'}">${e > 30 ? 'Overbeaten' : 'Gently mixed'}</b>`); }
      if (S.tool) h += ro('Tool', {whisk: 'Whisk', spatula: 'Spatula', mixer: 'Hand mixer'}[S.tool]);
      if (S.recipe.method === 'macaron' && S.grams.egg_whites) { if (!S.grams.almond_flour) { const w = S.whip || 0; h += ro('Meringue', w < 4 ? 'Foamy' : w < 10 ? 'Soft peaks' : w <= 40 ? 'Stiff peaks' : 'Overwhipped'); }
        else { const f = S.fold || 0; h += ro('Batter', f < 15 ? 'Stiff + lumpy' : f < 25 ? 'Thick' : f <= 75 ? 'Flows like lava' : 'Runny'); } }
    } else if (S.phase === 'shape') {
      h += ro('Dough left', Math.round(S.doughLeft) + ' g');
      if (S.method === 'cutout') h += ro('Thickness', metric ? S.thick.toFixed(1) + ' mm' : inchStr(S.thick)) + ro('Cut', S.cuts.length) + ro('On tray', S.items.length);
      if (S.method === 'scoop') h += ro('Cookies', S.items.length);
      if (S.method === 'rolls' || S.method === 'pizza') { h += ro('Kneaded', fmtClock(S.kneadSec)); if (S.rollStage !== 'knead') h += ro('Rise', S.rise1.toFixed(2) + '×') + ro('Thickness', metric ? S.thick.toFixed(1) + ' mm' : inchStr(S.thick)); }
      if (S.method === 'macaron') h += ro('Shells', S.items.length);
      if (S.method === 'muffin') h += ro('Cups filled', S.cups.filter(g => g > 0).length + ' / ' + S.cups.length);
      if (S.method === 'pan') h += ro('In pan', Math.round(S.panGrams || 0) + ' g') + ro('Depth', ((S.panDepth || 0)).toFixed(1) + ' cm');
      if (S.method === 'loaf') { h += ro('Kneaded', fmtClock(S.kneadSec)); if (S.loafStage === 'proof') h += ro('Risen', S.proof.toFixed(2) + '×') + meter(S.proof / 3, S.proof > 2.4 ? 'var(--bad)' : S.proof > 1.8 ? 'var(--good)' : null); }
    } else if (S.phase === 'cakepop') {
      h += ro('Frosting', S.pop.frost + ' tbsp') + ro('Cake pops', S.pop.balls.length + ' / ' + popMax());
    } else if (S.phase === 'bake') {
      if (S.method === 'griddle') {
        h += ro('Burner', ['Off', 'Low', 'Med-low', 'Medium', 'Med-high', 'High'][S.stove.level]);
        if (S.recipe.fry) h += `<div class="ro"><span class="lbl">Oil</span><b class="lcd ${S.stove.temp > 150 ? 'hot' : ''}">${fmtT(S.stove.temp)}</b></div>`;
        h += ro('Batter left', Math.round(S.doughLeft) + ' g') + ro('On plate', S.plated.length);
      } else {
        const o = S.oven;
        h += `<div class="ro"><span class="lbl">Oven</span><b class="lcd ${o.temp > 150 ? 'hot' : ''}">${fmtT(o.temp)}</b></div>`;
        h += ro('Set to', o.set ? fmtT(o.set) : 'Off');
        h += ro('Timer', `<span class="lcd">${fmtClock(o.timer)}</span>`);
        if (o.loaded) h += ro('Baking', fmtClock(S.items[0] ? S.items[0].ovenTime * 60 : 0));
        if (S.probe) h += ro(S.probe.l, S.probe.v);
      }
    }
    el.innerHTML = h;
    el.classList.toggle('hidden', !h);
  }

  function inchStr(mm) {
    let n = Math.round(mm / 25.4 * 16), d = 16; if (n <= 0) return 'paper thin';
    while (n % 2 === 0 && d > 1) { n /= 2; d /= 2; }
    const whole = Math.floor(n / d), rem = n % d;
    return (whole ? whole + (rem ? ' ' : '') : '') + (rem ? rem + '/' + d : '') + ' in';
  }
  function scaleStr() { const g = total() - S.tareOff; return metric ? Math.round(g) + ' g' : (g / 28.35).toFixed(1) + ' oz'; }
  function renderAll() { renderPhases(); renderSpeeds(); renderViews(); renderActions(); renderReadouts(); updateRecipeCard(); }

  // =====================================================================
  //                               PREP
  // =====================================================================
  function holdIngredient(id) {
    if (ING[id].measure === 'pasta') { if (S.method === 'meal' && S.phase === 'cook') choosePasta(ING[id].pasta); else toast('That’s for dinner'); return; }
    if (S.held) putBack();
    S.heldFrom = curView;
    setTool(null, true);
    S.held = id; if (R.ing[id].userData.contact) R.ing[id].userData.contact.visible = false;
    if (id === 'butter' && S.recipe && !S.free && S.butterState === 'cold') {} // player chooses
    goView(S.method === 'meal' ? 'stove' : 'bowl');
    renderActions(); renderReadouts();
  }
  function putBack() {
    const g = R.ing[S.held]; if (g) { g.position.copy(g.userData.home); g.rotation.copy(g.userData.homeRot); if (g.userData.contact) g.userData.contact.visible = true; }
    S.held = null; setPour(false); goView(S.method === 'meal' ? (S.heldFrom || 'stove') : 'prep'); renderActions();
  }
  function heldPose(g, tilt, dt) {
    // hover over the bowl, tilted toward it
    const tp = tgtPos(); const tgt = new THREE.Vector3(tp.x - 0.16, TOP + 0.33, tp.z + 0.02);
    g.position.lerp(tgt, 1 - Math.pow(0.0001, dt));
    g.rotation.z = lerp(g.rotation.z, -tilt, 1 - Math.pow(0.001, dt));
    g.rotation.y = lerp(g.rotation.y, 0, 1 - Math.pow(0.01, dt));
  }

  function tgtPos() { return S && S.method === 'meal' ? (S.recipe.stove && S.recipe.stove.vessel === 'pot' ? R.pot.position : R.skillet.position) : R.bowl.position; }
  function setPour(on) {
    if (on && S.held && !S.pour) { S.pour = {t: 0, id: S.held}; SFX.pourStart(ING[S.held].liquid); }
    else if (!on && S.pour) { const p = S.pour; S.pour = null; SFX.pourStop();
      // a little extra falls after you stop
      const ing = ING[p.id]; const extra = Math.min(p.t, 1.2) * ing.rate * (0.03 + Math.random() * 0.05);
      if (p.t > 0.05) addIng(p.id, extra, true); }
  }
  function pourTick(dt) {
    const p = S.pour, ing = ING[p.id]; p.t += dt;
    const rate = ing.rate * Math.min(1, 0.2 + p.t * 0.7) * (0.85 + Math.random() * 0.3);
    addIng(p.id, rate * dt, true);
    // particles
    const g = R.ing[p.id]; const spout = new THREE.Vector3(0.06, 0.2, 0).applyMatrix4(g.matrixWorld);
    emit(spout, ing, ing.liquid ? 8 : 6);
  }
  function emit(at, ing, n) {
    const P = R.pour; P.pts.material.color.set(ing.color);
    P.pts.material.size = ing.liquid ? 0.009 : 0.006;
    for (let i = 0; i < n; i++) { const j = P.next; P.next = (P.next + 1) % P.N;
      P.pos[j * 3] = at.x + (Math.random() - .5) * 0.012; P.pos[j * 3 + 1] = at.y; P.pos[j * 3 + 2] = at.z + (Math.random() - .5) * 0.012;
      P.vel[j * 3] = 0.25 + Math.random() * 0.1; P.vel[j * 3 + 1] = -0.1; P.vel[j * 3 + 2] = (Math.random() - .5) * 0.06; P.life[j] = 1; }
  }
  function particles(dt) {
    const P = R.pour, floor = S.method === 'meal' ? TOP + 0.01 : R.bowl.position.y + bowlLevel();
    for (let i = 0; i < P.N; i++) { if (P.life[i] <= 0) continue;
      P.vel[i * 3 + 1] -= 9.8 * dt * 0.6; P.vel[i * 3] *= 0.92;
      P.pos[i * 3] += P.vel[i * 3] * dt; P.pos[i * 3 + 1] += P.vel[i * 3 + 1] * dt; P.pos[i * 3 + 2] += P.vel[i * 3 + 2] * dt;
      if (P.pos[i * 3 + 1] < floor) { P.life[i] = 0; P.pos[i * 3 + 1] = -10; } }
    P.geo.attributes.position.needsUpdate = true;
  }

  function spoonAdd(sp) {
    const ing = ING[S.held]; const g = sp.tsp * ing.gpt * (0.94 + Math.random() * 0.1);
    addIng(S.held, g);
    const at = new THREE.Vector3(tgtPos().x, TOP + 0.2, tgtPos().z);
    emit(at, ing, 25); SFX.sprinkle();
    toast('+ ' + sp.label + ' ' + ing.name.toLowerCase(), 1200);
  }
  function cupAdd(m) {
    const ing = ING[S.held];
    const v = S.held === 'flour' ? 0.95 + Math.random() * 0.1 : 0.97 + Math.random() * 0.06;
    addIng(S.held, m.c * ing.gpc * v);
    S.dumpT = 0.55;
    emit(new THREE.Vector3(tgtPos().x, TOP + 0.22, tgtPos().z), ing, 45);
    SFX.dump(ing.liquid);
    toast('+ ' + m.label + ' ' + ing.name.toLowerCase(), 1200);
  }
  function addWhole(id) {
    const ing = ING[id];
    addIng(id, ing.each * (0.99 + Math.random() * 0.02));
    SFX.dump(!!ing.liquid); emit(new THREE.Vector3(tgtPos().x, TOP + 0.22, tgtPos().z), ing, 50);
    toast('+ 1 ' + ing.unit + ' ' + ing.name.toLowerCase(), 1200);
  }
  function sprinkleCoatTex() {
    const c = TX.cv(256, 256), g = c.getContext('2d'); g.drawImage((dough.marble || dough.confetti || TX.mottle()).image, 0, 0);
    const cols = ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ffffff', '#ff9ad0', '#b07ae0'];
    for (let i = 0; i < 520; i++) { g.save(); g.translate(Math.random() * 256, Math.random() * 256); g.rotate(Math.random() * 6.3);
      g.fillStyle = cols[i % cols.length]; g.beginPath(); g.roundRect ? g.roundRect(-7, -2, 14, 4, 2) : g.rect(-7, -2, 14, 4); g.fill(); g.restore(); }
    const t = TX.tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
  }
  function confettiTex() {
    const c = TX.cv(256, 256), g = c.getContext('2d'); g.drawImage(TX.mottle().image, 0, 0);
    const cols = ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ff9ad0', '#b07ae0', '#ff8a3a'];
    for (let i = 0; i < 120; i++) { g.save(); g.translate(Math.random() * 256, Math.random() * 256); g.rotate(Math.random() * 6.3);
      g.fillStyle = cols[i % cols.length]; g.fillRect(-5, -1.5, 10, 3); g.restore(); }
    const t = TX.tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, 1.5); return t;
  }
  function mashBanana() {
    const left = R.bananas.filter(b => b.visible); if (!left.length) { toast('Out of bananas'); return; }
    left[left.length - 1].visible = false;
    addIng('banana', 118 * (0.9 + Math.random() * 0.2));
    SFX.plop(); emit(new THREE.Vector3(R.bowl.position.x, TOP + 0.2, R.bowl.position.z), ING.banana, 30);
    toast('Squish', 900);
  }
  function crackEgg() {
    const left = R.eggs.filter(e => e.visible); if (!left.length) { toast('Out of eggs'); return; }
    left[left.length - 1].visible = false;
    addIng('egg', 50 * (0.94 + Math.random() * 0.12)); SFX.crack();
    if (Math.random() < 0.12) { S.shell = true; toast('Oops — a bit of shell fell in'); }
    else toast('Crack!', 900);
    const at = new THREE.Vector3(R.bowl.position.x, TOP + 0.2, R.bowl.position.z);
    emit(at, ING.egg, 30);
    renderActions();
  }

  function addIng(id, g, quiet) {
    if (g <= 0) return;
    const before = total();
    const nonCream = !['butter', 'sugar', 'brown_sugar', 'peanut_butter', 'powdered_sugar'].includes(id);
    S.grams[id] = (S.grams[id] || 0) + g;
    if (id === 'flour' || id === 'cocoa') S.flourIn = true;
    if (id === 'butter' && !quiet && S.recipe.butter && !S.free) { const want = S.recipe.butter === 'melted' ? 'melted' : 'soft', bs = S.butterState || 'soft';
      if (bs !== want) toast(`That butter is ${bs}! This recipe wants it ${want === 'soft' ? 'softened' : 'melted'}. Pick that when you grab it`, 4200); }
    if (nonCream && !S.creamClosed && S.recipe.cream && !S.free && !quiet && S.creamStrokes < 18)
      toast((S.grams.butter || 0) > 0 ? 'Wait! You didn’t cream the butter + sugar yet. Dump bowl to redo it' : 'Heads up: butter + sugar go in FIRST so you can cream them', 4200);
    if (nonCream) S.creamClosed = true;
    // dilute mix
    if (before > 0) S.mix = S.mix * (before / (before + g * 1.2)); else S.mix = 1;
    if (S.order[S.order.length - 1] !== id) S.order.push(id);
    // blob
    addBlob(id);
    if (S.method === 'meal') mealAdd(id, g);
    if (Math.random() < 0.2 || !quiet) { renderReadouts(); updateRecipeCard(); }
    if (id === 'butter') R.butterBlock.scale.x = Math.max(0.1, 1 - (S.grams.butter || 0) / 250);
    contentsDirty = true;
  }
  function addBlob(id) {
    const last = S.blobs[S.blobs.length - 1];
    if (last && last.id === id) { last.g = Math.min(last.g + 0.15, 10); return; }
    const ing = ING[id];
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({color: ing.color, roughness: ing.liquid ? .15 : .8}));
    const a = Math.random() * 6.28, r = Math.random() * 0.4;
    m.userData = {a, r, id}; R.blobs.add(m);
    S.blobs.push({id, mesh: m, g: 1, a, r});
  }
  function tare() { S.tareOff = total(); toast(metric ? '0 g' : '0.0 oz', 900); SFX.click(); renderReadouts(); }
  function dumpBowl() {
    S.warnOver = S.warnDone = S.warnCream = S.warnEgg = false; S.grams = {}; S.order = []; S.mix = 1; S.gluten = 0; S.creamStrokes = 0; S.totalStrokes = 0; S.flourIn = false; S.creamClosed = false; S.shell = false; S.tareOff = 0;
    S.blobs.forEach(b => R.blobs.remove(b.mesh)); S.blobs = [];
    contentsDirty = true; toast('Fresh start'); renderAll();
  }

  // ---------- bowl contents visual ----------
  let contentsDirty = true;
  function mixedColor(grams) {
    // log-average: dark ingredients (molasses, cocoa) darken the mix like real pigments
    const c = new THREE.Color(0, 0, 0); let w = 0;
    const pig = {gel_colors: 0, red_coloring: 40, blueberries: 0, vinegar: 0, sprinkles: 0, white_chips: 0, cake_mix: 3, evap_milk: .8, pumpkin: 1.4, cocoa: 25, molasses: 1.6, brown_sugar: 1, vanilla: 1.5, cinnamon: 4, ginger: 1.5, chips: 0, egg: 1.3, butter: 1, yeast: .5, water: .2, milk: .6, oil: .6};
    for (const id in grams) { const ww = grams[id] * (pig[id] ?? 1); if (!ww) continue; const col = new THREE.Color(ING[id].color);
      c.r += Math.log(Math.max(col.r, .004)) * ww; c.g += Math.log(Math.max(col.g, .004)) * ww; c.b += Math.log(Math.max(col.b, .004)) * ww; w += ww; }
    if (!w) return new THREE.Color(ING.flour.color);
    c.r = Math.exp(c.r / w); c.g = Math.exp(c.g / w); c.b = Math.exp(c.b / w);
    // cooked doughs are a touch warmer than raw flour white
    c.multiply(new THREE.Color(1, 0.96, 0.88));
    if (grams.gel_colors && S.recipe && S.recipe.tint) c.lerp(new THREE.Color(S.recipe.tint), 0.82);
    // flour + wet = slightly creamier/darker
    return c;
  }
  function wetness(grams) {
    const g = groupsOf(grams);
    const wet = g.liquid + g.egg * 0.75 + (S.butterState === 'melted' ? g.fat * 0.6 : 0) + (grams.oil || 0) * 0.6 + g.sugar * 0.15;
    return g.flour > 0 ? wet / g.flour : 10;
  }
  function bowlLevel() { const ml = total() / 1.0; return K.fillHeight(ml * 0.95); }
  function updateContents() {
    const tot = total();
    if (tot <= 0) { R.surface.visible = false; R.doughBall.visible = false; return; }
    const h = bowlLevel(), r = K.bowlR(h) - 0.002;
    const col = mixedColor(S.grams);
    const firstCol = new THREE.Color(ING[S.order[0]].color);
    const showCol = firstCol.clone().lerp(col, clamp(S.mix * 1.1, 0, 1));
    const wet = wetness(S.grams);
    const isDough = S.flourIn && wet < 0.95 && S.mix > 0.45;
    R.surface.visible = !isDough; R.doughBall.visible = isDough;
    if (!isDough) {
      R.surface.position.y = h; R.surface.scale.set(r, r, 1);
      R.surfMat.color.copy(showCol);
      R.surfMat.roughness = wet > 1.2 || (!S.flourIn && (S.grams.egg || S.grams.milk || S.grams.oil || S.grams.molasses)) ? 0.25 : 0.75;
      R.surfMat.bumpScale = S.mix > 0.9 ? 0.0006 : 0.002;
    } else {
      const ml = tot / 1.1 * 1e-6, rad = Math.cbrt(ml * 3 / (4 * Math.PI));
      R.doughBall.scale.set(rad * 1.25, rad * 0.8, rad * 1.25);
      R.doughBall.position.y = 0.012 + rad * 0.55;
      R.doughMat.color.copy(showCol);
      R.doughMat.bumpScale = 0.004 * (1.2 - S.mix);
    }
    // blobs
    const fade = clamp(1 - (S.mix - 0.25) / 0.6, 0, 1);
    for (const b of S.blobs) {
      const rr = K.bowlR(h) * b.r;
      const s = 0.012 + Math.min(b.g, 8) * 0.0035;
      b.mesh.position.set(Math.cos(b.a) * rr, (isDough ? R.doughBall.position.y + R.doughBall.scale.y * 0.7 : h) + 0.002, Math.sin(b.a) * rr);
      b.mesh.scale.set(s * fade, s * fade * 0.45, s * fade);
      b.mesh.visible = fade > 0.03;
    }
  }

  // ---------- mixing ----------
  function setTool(t, silent) {
    if (S.tool && R.tools[S.tool]) { const g = R.tools[S.tool]; g.position.copy(g.userData.home); g.rotation.copy(g.userData.homeRot); }
    S.tool = t;
    if (t) { if (S.held) putBack(); goView('bowl'); }
    if (!silent) renderActions(); renderReadouts();
  }
  let lastMix = null, mixerOn = false, stirAngle = 0;
  function stroke(amount) {
    // amount = fraction of a full stroke
    const tot = total(); if (tot <= 0) return;
    const wet = wetness(S.grams);
    let eff = {whisk: 0.13, spatula: 0.09, mixer: 0.22}[S.tool];
    if (S.tool === 'whisk' && S.flourIn && wet < 0.9) { eff *= 0.25; if (!S.warnedWhisk) { S.warnedWhisk = true; toast('Too stiff for the whisk'); } }
    if (S.tool === 'mixer' && S.flourIn && wet < 0.6) eff *= 0.6;
    S.mix += (1 - S.mix) * (1 - Math.exp(-eff * amount));
    S.blobs.forEach(b => { b.a += amount * 2.2; b.r = Math.max(0.05, b.r * (1 - amount * 0.02)); });
    if (R.surfMat.bumpMap) { R.surfMat.bumpMap.center.set(0.5, 0.5); R.surfMat.bumpMap.rotation += amount * 5; }
    R.doughBall.rotation.y += amount * 3;
    S.totalStrokes += amount;
    const onlyCream = !S.creamClosed && (S.grams.butter || 0) > 0 && ((S.grams.sugar || 0) + (S.grams.brown_sugar || 0) + (S.grams.powdered_sugar || 0)) > 0;
    if (onlyCream) {
      const k = S.butterState === 'soft' ? 1 : S.butterState === 'cold' ? 0.3 : 0.5;
      S.creamStrokes += amount * k * (S.tool === 'mixer' ? 1.6 : S.tool === 'whisk' ? 0.4 : 1);
    }
    if (S.flourIn) S.gluten += amount * (S.tool === 'mixer' ? 1.6 : 1) * clamp(wet, 0.3, 1.5);
    { const R0 = S.recipe, G0 = R0.gluten;
      if (G0 && S.flourIn && !R0.noMix && !S.free) {
        const lim = R0.lumpy ? 1.6 : 1.25;
        if (S.gluten > G0 * lim && !S.warnOver) { S.warnOver = true; toast('Stop mixing! Any more and it gets tough', 3000); SFX.timer(); }
        if (!R0.lumpy && S.mix >= 0.85 && S.gluten <= G0 && !S.warnDone) { S.warnDone = true; toast('Just combined, you can stop', 2000); }
        if (R0.lumpy && S.mix >= 0.5 && !S.warnDone) { S.warnDone = true; toast('A few lumps = fluffy. Stop here', 2400); }
      }
      if (!S.creamClosed && R0.cream && (S.grams.butter || 0) > 0 && S.creamStrokes >= 18 && !S.warnCream) { S.warnCream = true; toast('Light + fluffy! Creamed', 2000); SFX.ding(); }
      if (R0.cheesecake && (S.eggStrokes || 0) > 30 && !S.warnEgg) { S.warnEgg = true; toast('Easy! Beating the eggs too much makes it crack', 3000); } }
    if (S.grams.egg) S.eggStrokes = (S.eggStrokes || 0) + amount * (S.tool === 'mixer' ? 2 : 1);
    if (S.recipe && S.recipe.method === 'macaron') { if (!S.grams.almond_flour && S.grams.egg_whites) S.whip = (S.whip || 0) + amount * (S.tool === 'mixer' ? 1 : S.tool === 'whisk' ? 0.35 : 0.08);
      else if (S.grams.almond_flour) S.fold = (S.fold || 0) + amount * (S.tool === 'spatula' ? 1 : S.tool === 'whisk' ? 2.5 : 5); }
    contentsDirty = true;
  }

  // =====================================================================
  //                         METHOD (free mode)
  // =====================================================================
  function chooseMethod() { S.phase = 'method'; renderAll(); }
  function pickMethod(m) {
    let base;
    if (m === 'scoop') base = RECIPES.find(r => r.id === 'ccc');
    else if (m === 'cutout') base = RECIPES.find(r => r.id === 'sugar');
    else if (m === 'pan:square') base = RECIPES.find(r => r.id === 'brownies');
    else if (m === 'pan:round') base = RECIPES.find(r => r.id === 'cake');
    else if (m === 'pan:loaf') base = RECIPES.find(r => r.id === 'banana');
    else if (m === 'muffin') base = RECIPES.find(r => r.id === 'vcupcakes');
    else if (m === 'griddle') base = RECIPES.find(r => r.id === 'pancakes');
    else base = RECIPES.find(r => r.id === 'bread');
    S.recipe = base; S.method = base.method;
    toShape();
  }

  // =====================================================================
  //                               SHAPE
  // =====================================================================
  let dough = null; // {color, bump, chips, dark}
  function makeDough() {
    const col = mixedColor(S.grams);
    const g = groupsOf(S.grams);
    const dark = g.cocoa / Math.max(1, g.flour) > 0.15 || (S.grams.molasses || 0) / Math.max(1, g.flour) > 0.25;
    if (S.grams.gel_colors && !S.recipe.tint) col.lerp(new THREE.Color(1, 1, 1), 0.8); // tinted doughs: let the pastels show true
    const ch = (S.grams.chips || 0) + (S.grams.white_chips || 0);
    const bits = [];
    ['chips', 'white_chips', 'oats', 'pecans', 'coconut', 'candies', 'sprinkles', 'peppermint', 'cherries', 'marshmallows', 'rice_cereal', 'graham'].forEach(k => {
      const gr = S.grams[k] || 0; if (gr > 0) bits.push({k, amt: clamp(gr / Math.max(1, g.flour) / 1.2, .2, 2)}); });
    dough = {color: col, bits, bump: TX.lumps(.07, 1), chips: ch ? clamp(ch / Math.max(1, g.flour) / 1.2, .2, 2) : 0, dark,
      chipColor: (S.grams.white_chips || 0) > (S.grams.chips || 0) ? 0xf3e9d2 : 0x2a170c, confetti: S.grams.sprinkles ? confettiTex() : null, marble: S.grams.gel_colors && !S.recipe.tint ? TX.pastelSwirl() : null,
      pancakeBits: S.grams.blueberries ? {color: 0x2e2a5e, n: 9, r: 0.0045} : (S.grams.chips || S.grams.white_chips) ? {color: (S.grams.white_chips || 0) > (S.grams.chips || 0) ? 0xf3e9d2 : 0x2a170c, n: 10, r: 0.003} : null,
      panSpots: S.grams.blueberries ? TX.spots(['#3a2f6e', '#4b3f8a', '#2e2550', '#5b3a78'], 40, 13, 11, true)
        : (S.grams.chips || S.grams.white_chips) ? TX.spots([(S.grams.white_chips || 0) > (S.grams.chips || 0) ? '#f3e9d2' : '#2a170c'], 46, 7, 6, true) : null};
  }
  function toShape() {
    if (S.held) putBack(); setTool(null, true);
    S.tech.finalMix = S.mix; S.tech.gluten = S.gluten; S.tech.creamStrokes = S.creamStrokes;
    S.tech.butterState = S.butterState; S.tech.shell = S.shell;
    S.comp = SIM.composition(S.grams, S.recipe);
    S.cal = SIM.calibrate(S.recipe);
    makeDough();
    S.doughLeft = total() * 0.97; // a little stays on the bowl
    S.phase = 'shape';
    const m = S.method;
    if (m === 'scoop') {
      R.tray.visible = true; R.bowl.position.set(0.25, R.bowlHome.y, -1.2);
      S.scoop = S.recipe.refSize || 50; goView('work');
    } else if (m === 'cutout') {
      R.bowl.visible = false; R.scale.visible = false; R.tray.visible = true; R.tray.position.set(0.95, TOP, -1.22);
      R.dough.visible = true; R.dough.position.set(0.28, TOP, -1.2);
      S.thick = 22; S.dusted = false; S.torn = 0; S.cutter = S.recipe.cutter || (S.recipe.id === 'unicorncut' ? 'unicorn' : 'gingerbread'); S.folds = 0; S.rollWork = 0; S.cuts = []; S.rerolls = 0; S.sheetGrams = S.doughLeft;
      updateDoughDisc(); goView('work');
    } else if (m === 'pan') {
      S.pan = R.pans[S.recipe.pan || 'square']; S.pan.visible = true; S.greased = false; S.topCrust = null; S.crustPressed = false; S.waterBath = false;
      if (S.pan.userData.crustMat) S.pan.userData.crustMat.color.set(S.recipe.crust === 'graham' ? '#b07a45' : '#ecd3a0');
      if (S.recipe.pan === 'pie') S.pan.children.forEach((c, i) => { if (i >= 1 && c !== S.pan.userData.fill) c.visible = S.recipe.crust !== 'graham' || false; });
      if (S.recipe.pan === 'springform') S.pan.userData.crustMesh.visible = false; S.panGrams = 0; S.panDepth = 0;
      R.bowl.position.set(0.5, R.bowlHome.y + 0.06, -1.25); S.pan.position.set(0.9, TOP, -1.2); goView('work');
    } else if (m === 'pizza') {
      R.bowl.visible = false; R.scale.visible = false; R.dough.visible = true; R.dough.position.set(0.28, TOP, -1.2);
      S.kneadSec = 0; S.rollStage = 'knead'; S.rise1 = 1; S.thick = 25; S.pizza = {sauce: false, cheese: false, tops: {}};
      updateKneadBall(); goView('work');
    } else if (m === 'choux') {
      R.tray.visible = true; R.bowl.position.set(0.25, R.bowlHome.y, -1.2); goView('work');
    } else if (m === 'chill' || m === 'drink') {
      R.bowl.position.set(0.25, R.bowlHome.y, -1.2); S.chillStep = {}; goView('work');
    } else if (m === 'rolls') {
      R.bowl.visible = false; R.scale.visible = false; R.dough.visible = true; R.dough.position.set(0.28, TOP, -1.2);
      S.kneadSec = 0; S.rollStage = 'knead'; S.rise1 = 1; S.thick = 25; S.filled = false; S.proof2 = false;
      updateKneadBall(); goView('work');
    } else if (m === 'macaron') {
      R.tray.visible = true; R.bowl.position.set(0.25, R.bowlHome.y, -1.2);
      S.shellColor = null; S.rested = false; S.banged = false; goView('work');
    } else if (m === 'muffin') {
      S.pan = R.pans[S.recipe.pan || 'muffin']; S.pan.visible = true; S.pan.position.set(0.9, TOP, -1.2);
      S.cups = Array(S.pan.userData.cups.length).fill(0); S.cupItems = []; S.cupScoop = S.recipe.pan === 'ramekins' ? S.recipe.cupGrams : 60; S.tech.greased = true;
      R.bowl.position.set(0.42, R.bowlHome.y, -1.2); goView('work');
    } else if (m === 'griddle') {
      R.bowl.position.set(1.98, TOP + 0.002, -1.43); R.skillet.visible = !S.recipe.fry && !S.recipe.waffle;
      if (S.recipe.waffle) R.waffleIron.visible = true;
      if (S.recipe.fry) { R.bowl.position.set(1.6, TOP + 0.002, -1.43); R.pot.visible = true; R.potWater.visible = true; R.potWater.material.color.set('#d9a43a'); R.potWater.material.opacity = 0.85; R.potWater.position.y = 0.085;
        if (!R.fryGroup) { R.fryGroup = new THREE.Group(); R.fryGroup.position.y = 0.083; R.pot.add(R.fryGroup); } } R.plate.visible = true; R.plate.position.set(2.42, TOP, -1.15);
      S.plated = []; S.phase = 'bake'; S.stove.level = 0; S.tech.coldPan = false;
      goView('stove');
    } else if (m === 'loaf') {
      R.bowl.visible = false; R.scale.visible = false; R.dough.visible = true; R.dough.position.set(0.28, TOP, -1.2);
      S.kneadSec = 0; S.loafStage = 'knead'; S.proof = 1; S.warm = false;
      updateKneadBall(); goView('work');
    }
    renderAll();
  }

  // ----- scoop -----
  const SCOOPS = [['Small', 30], ['Medium', 50], ['Large', 75]];
  function scoopSlots(size) { // grid by size
    const cols = size <= 32 ? 5 : size <= 55 ? 4 : 3, rows = size <= 32 ? 4 : 3;
    const out = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) out.push([(-0.5 + (c + .5) / cols) * 0.42, (-0.5 + (r + .5) / rows) * 0.29]);
    return {out, dx: 0.42 / cols, dz: 0.29 / rows};
  }
  const ballR = m => Math.cbrt(m / 1.15 * 3 / (4 * Math.PI)) / 100;
  const tooClose = (x, z, r0) => S.items.some(it => Math.hypot(it.mesh.position.x - x, it.mesh.position.z - z) < (it.r0 + r0) * 1.05);
  function scoopOne(point) {
    const size = S.scoop * (0.92 + Math.random() * 0.16);
    if (S.doughLeft < size * 0.5) { toast('Out of dough'); return; }
    const mass = Math.min(size, S.doughLeft), r0 = ballR(mass);
    let x, z;
    if (point) { const lp = R.tray.worldToLocal(point.clone()); x = lp.x; z = lp.z; }
    else { const spot = scoopSlots(S.scoop).out.find(([a, b]) => !tooClose(a, b, r0)); if (!spot) { toast('Tray’s full'); return; } [x, z] = spot; }
    x = clamp(x, -0.215 + r0, 0.215 - r0); z = clamp(z, -0.15 + r0, 0.15 - r0);
    if (tooClose(x, z, r0)) { toast('Too close to another one'); return; }
    S.doughLeft -= mass;
    const it = SIM.makeCookie(mass, dough, S.items.length, S.recipe.item);
    it.coat = S.coat || null;
    if (it.coat === 'sprinkles') { if (!S.sprCoatTex) S.sprCoatTex = sprinkleCoatTex(); it.mesh.material.map = S.sprCoatTex; it.mesh.material.needsUpdate = true; }
    it.mesh.position.set(x, 0, z); it.mesh.rotation.y = Math.random() * 6; it.dropT = 0;
    SFX.plop();
    prepItem(it);
    R.trayItems.add(it.mesh); S.items.push(it); SIM.visual(it, S.comp, dough.dark);
    renderReadouts();
  }

  function prepItem(it) {
    const c = S.comp, R0 = S.recipe;
    it.target = R0.target; it.ovenRef = R0.oven;
    const fl = c.flour || 1;
    const bs = S.butterState === 'melted' ? 1.35 : S.butterState === 'cold' ? 0.8 : 1;
    const leav = c.leaven;
    if (it.kind === 'cookie') {
      let pot = Math.pow(c.fat, .8) * Math.pow(c.sugar, .35) * bs * (S.grams.flour ? 1 : 2);
      // flour error appears as everything scaled; use egg/liquid as moisture too
      pot *= Math.pow(c.liquid || 1, .2);
      it.spreadMax = clamp(0.8 * pot * (R0.spread ?? 1), 0.1, 1.8);
      it.puff = clamp(0.15 * Math.min(leav, 2) + (leav > 0 ? .05 : -0.1), -0.1, 0.5);
      it.kf = Math.pow((R0.refSize || 50) / it.mass, 0.45);
    } else if (it.kind === 'cutout') {
      it.spreadMax = clamp(Math.pow(c.fat, .8) * bs * (S.chilled ? 1 : 1.6), .2, 3.5);
      it.puff = clamp(0.12 * Math.min(leav, 2.5), 0, 0.5);
      it.kf = Math.pow((R0.refThick || 6) / it.thick, 1.0);
    } else if (it.kind === 'pan') {
      const cream = R0.cream ? clamp(S.creamStrokes / 18, 0.3, 1) : 1;
      const hasLeav = groupsOf(R0.ing).leaven > 0;
      it.riseMax = hasLeav ? clamp((R0.id === 'brownies' ? 0.25 : 0.75) * Math.sqrt(Math.min(leav, 2)) * cream + (S.grams.egg ? 0.08 : 0), 0.04, 1.2) : 0.03;
      it.domeMax = !hasLeav || R0.id === 'brownies' ? 0.02 : clamp(0.18 * Math.min(leav, 2), 0, 0.4);
      it.crust = S.pan.userData.crustMat || null; it.crustBase = new THREE.Color(R0.crust === 'graham' ? '#b07a45' : '#ecd3a0');
      it.topCrustMat = S.topCrust ? S.topCrust.material : null; if (S.mashBase) it.topBase = S.mashBase;
      if (R0.puff) { it.riseMax = 1.3; it.domeMax = -0.25; }
      if (R0.cheeseTop) { it.mesh.material.map = TX.spots(['#f6e2a8', '#f8f0d0', '#e8c070'], 260, 9, 7, true); it.mesh.material.needsUpdate = true; it.mesh.material.roughness = 0.45; }
      if (R0.topBits && !it.bitsAdded) { it.bitsAdded = true; const [col, n] = R0.topBits, im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.009, 10, 8), new THREE.MeshStandardMaterial({color: col, roughness: .5}), n);
        const m4 = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.085; m4.makeScale(1.3, 0.45, 0.8).premultiply(new THREE.Matrix4().makeRotationY(Math.random() * 6)).setPosition(Math.cos(a) * r, it.h + 0.003, Math.sin(a) * r); im.setMatrixAt(i, m4); }
        im.castShadow = true; S.pan.userData.fill.add(im); }
      if (R0.cheesecake && !S.waterBath) it.kf *= 1.12;
      it.overLeaven = leav > 1.9;
    }
    it.bb = Math.pow(clamp(c.sugar, 0.2, 3), .5) * (S.grams.baking_soda ? 1 + 0.12 * Math.min(c.leaven, 3) : 1) * (S.grams.egg ? 1 : 0.85);
    if (S.free && !S.grams.flour) it.kf *= 2;
  }

  // ----- cutout -----
  function updateDoughDisc() {
    const vol = S.sheetGrams / 1.15; // cm3
    const t = S.thick / 10; const area = vol / t; const r = Math.sqrt(area / Math.PI) / 100;
    R.doughDisc.scale.set(r, S.thick / 1000, r); R.doughDisc.position.y = S.thick / 2000 + 0.001;
    R.doughDisc.material.color.copy(dough.color);
    R.doughDisc.visible = S.sheetGrams > 5;
    S.discR = r;
    R.dust.scale.setScalar(Math.max(r / 0.22 * 1.25, 0.4));
  }
  function rollTick(dist) {
    if (S.thick <= 2) return;
    const work = dist * 6;
    S.thick = Math.max(2, S.thick - (S.thick - 1.5) * 0.06 * work);
    updateDoughDisc(); renderReadouts();
  }
  const SLOTS12 = []; for (let rr = 0; rr < 3; rr++) for (let c = 0; c < 4; c++) SLOTS12.push([(-0.5 + (c + .5) / 4) * 0.42, (-0.5 + (rr + .5) / 3) * 0.29]);
  function cutterRad(kind) { const bb = SIM.cutterInfo(kind).bb; return Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y) / 200; }
  function cutFits(lx, lz, rad) {
    if (Math.hypot(lx, lz) + rad * 0.85 > S.discR) return 'edge';
    if (S.cuts.some(c => Math.hypot(c.lx - lx, c.lz - lz) < (c.rad + rad) * 0.82)) return 'overlap';
    return null;
  }
  function cutAt(point) {
    const info = SIM.cutterInfo(S.cutter), rad = cutterRad(S.cutter);
    let lx, lz;
    if (point) { lx = point.x - R.dough.position.x; lz = point.z - R.dough.position.z; }
    else { // auto spot (for tests)
      let found = null;
      for (let y = -S.discR; y <= S.discR && !found; y += rad * 2) for (let x = -S.discR; x <= S.discR; x += rad * 2) if (!cutFits(x, y, rad)) { found = [x, y]; break; }
      if (!found) { toast('No room left'); return; } [lx, lz] = found;
    }
    const why = cutFits(lx, lz, rad);
    if (why === 'edge') { toast('Too close to the edge'); return; }
    if (why === 'overlap') { toast('That overlaps another cut'); return; }
    if (S.items.length + S.cuts.length >= 12) { toast('Tray’s full'); return; }
    const torn = Math.random() < (S.dusted ? 0 : 0.45) + (S.chilled ? 0 : 0.15);
    if (torn) S.torn++;
    const it = SIM.makeCutout(S.cutter, S.thick, dough, torn);
    it.lx = lx; it.lz = lz; it.rad = rad; it.mass = info.area * (S.thick / 10) * 1.15;
    it.mesh.position.set(lx, 0.0006, lz); it.mesh.scale.set(1, 1.05, 1);
    const pts = info.pts.map(p => new THREE.Vector3(p.x * 0.01, S.thick / 1000 + 0.0006, -p.y * 0.01));
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color: 0x2a1610, transparent: true, opacity: .7}));
    it.mesh.add(line); it.outline = line;
    R.dough.add(it.mesh); S.cuts.push(it);
    SFX.stamp();
    if (torn) toast('It stuck to the counter');
    renderAll();
  }
  function moveToTray() {
    if (!S.cuts.length) return;
    S.cuts.forEach(it => {
      R.dough.remove(it.mesh); it.mesh.remove(it.outline); it.mesh.scale.set(1, 1, 1);
      const [x, z] = SLOTS12[S.items.length]; it.mesh.position.set(x, 0, z); it.mesh.rotation.y = (Math.random() - .5) * .3;
      prepItem(it); R.trayItems.add(it.mesh); S.items.push(it); SIM.visual(it, S.comp, dough.dark);
      S.doughLeft -= it.mass;
    });
    S.cuts = []; S.warnRoll = false;
    S.doughLeft = Math.max(0, S.doughLeft);
    S.sheetGrams = S.doughLeft;
    if (S.doughLeft > 40) { S.thick = Math.min(20, S.thick * 2.2 + 4); S.rerolls++; toast('Scraps balled up — roll it out again'); }
    updateDoughDisc(); SFX.tray(); renderAll();
  }
  function cutterGhost(e) {
    const show = S && S.phase === 'shape' && S.method === 'cutout' && S.tool === 'cutter';
    if (!show) { if (R.ghost) R.ghost.visible = false; return; }
    if (!R.ghost || R.ghost.userData.kind !== S.cutter) {
      if (R.ghost) scene.remove(R.ghost);
      const pts = SIM.cutterInfo(S.cutter).pts.map(p => new THREE.Vector3(p.x * 0.01, 0, -p.y * 0.01));
      R.ghost = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({color: 0xffffff}));
      R.ghost.userData.kind = S.cutter; scene.add(R.ghost);
    }
    const p = K.rayPlane(e.clientX, e.clientY, TOP + S.thick / 1000 + 0.002);
    const ok = p && cutFits(p.x - R.dough.position.x, p.z - R.dough.position.z, cutterRad(S.cutter)) === null;
    R.ghost.visible = !!p; if (p) R.ghost.position.copy(p);
    R.ghost.material.color.set(ok ? 0xffffff : 0xd4504f);
  }

  // ----- pan -----
  function pourPan(on) { S.panPour = on ? {t: 0} : null; if (on) SFX.pourStart(true); else { SFX.pourStop(); renderActions(); } }
  function panTick(dt) {
    const p = S.panPour; p.t += dt;
    const rate = 120 * Math.min(1, 0.3 + p.t);
    const g = Math.min(rate * dt, S.doughLeft - S.residue); if (g <= 0) { S.panPour = null; toast('Bowl’s empty'); renderActions(); return; }
    S.doughLeft -= g; S.panGrams += g;
    R.bowl.rotation.z = lerp(R.bowl.rotation.z, -0.9, 0.1);
    updatePanFill();
    const at = new THREE.Vector3(S.pan.position.x - 0.06, TOP + 0.16, S.pan.position.z);
    emit(at, {color: '#' + dough.color.getHexString(), liquid: true}, 4);
  }
  function updatePanFill() {
    const pan = S.pan, u = pan.userData;
    const depth = S.panGrams / 1.0 / u.area; S.panDepth = depth;
    if (!S.panItem) { S.panItem = SIM.makePanFill(pan, Math.max(depth, 0.05), dough); u.fill.add(S.panItem.mesh); }
    S.panItem.h = depth / 100; S.panItem.depth = depth;
    SIM.setPanShape(S.panItem, Math.max(depth, 0.05) / 100, 0);
    if (!S.smoothed) S.panItem.mesh.material.bumpScale = 0.004;
    renderReadouts();
  }

  // ----- pizza -----
  function pizzaTop(k) {
    const Z = S.pizza; if (k === 'sauce' ? Z.sauce : k === 'cheese' ? Z.cheese : Z.tops[k]) return;
    const {L} = sheetDims(), r = L / 200, y = S.thick / 1000 + 0.0015;
    S.tech.rollThick = S.thick;
    const add = m => { m.castShadow = true; R.dough.add(m); (Z.meshes = Z.meshes || []).push(m); };
    if (k === 'sauce') { Z.sauce = true; const sg = new THREE.CircleGeometry(r * 0.86, 64), sp = sg.attributes.position; for (let i = 1; i < sp.count; i++) { const x = sp.getX(i), z = sp.getY(i), a = Math.atan2(z, x), w = 1 + (TX.fbm(Math.cos(a) * 3 + 5, Math.sin(a) * 3, 3) - .5) * 0.12; sp.setXY(i, x * w, z * w); }
      const m = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({color: '#a8261a', roughness: .3, bumpMap: TX.lumps(.12), bumpScale: 0.0012})); m.rotation.x = -Math.PI / 2; m.position.y = y; add(m); SFX.dump(true); }
    else if (k === 'cheese') { Z.cheese = true; const mat = new THREE.MeshStandardMaterial({color: '#f6ead0', roughness: .38, map: TX.spots(['#fbf3dc', '#f3e2b0', '#ecd08a', '#fff8e6'], 420, 14, 9, true), bumpMap: TX.lumps(.07), bumpScale: 0.0022}); Z.cheeseMat = mat;
      const cg = new THREE.CircleGeometry(r * 0.82, 64), cp = cg.attributes.position; for (let i = 1; i < cp.count; i++) { const x = cp.getX(i), z = cp.getY(i), a = Math.atan2(z, x), w = 1 + (TX.fbm(Math.cos(a) * 4 + 1, Math.sin(a) * 4 + 7, 3) - .5) * 0.16; cp.setXY(i, x * w, z * w); }
      const m = new THREE.Mesh(cg, mat); m.rotation.x = -Math.PI / 2; m.position.y = y + 0.0012; add(m); SFX.sprinkle(); }
    else { Z.tops[k] = true; const spec = {pepperoni: ['#a8281e', 12, 'disc'], peppers: ['#2e8b3a', 18, 'bit'], mushrooms: ['#d8c8b0', 14, 'bit'], olives: ['#1c1418', 16, 'ring']}[k];
      const L2 = pts => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 20);
      const geo = spec[2] === 'disc' ? L2([[0, 0.0016], [0.008, 0.0022], [0.0128, 0.0036], [0.0142, 0.0042], [0.0146, 0.0028], [0.0128, 0.0012], [0, 0]]) : spec[2] === 'ring' ? new THREE.TorusGeometry(0.005, 0.0022, 6, 12).rotateX(Math.PI / 2) : k === 'peppers' ? new THREE.TorusGeometry(0.009, 0.0016, 4, 10, Math.PI * 0.75).rotateX(Math.PI / 2).scale(1, 0.45, 1) : L2([[0, 0], [0.007, 0], [0.008, 0.0015], [0.0075, 0.003], [0.002, 0.003], [0.0025, 0.006], [0, 0.0062]]).scale(1, 1, 0.35).rotateX(Math.PI / 2);
      const tmat = k === 'pepperoni' ? new THREE.MeshStandardMaterial({color: '#9e2418', roughness: .28, bumpMap: TX.lumps(.3), bumpScale: 0.0008}) : new THREE.MeshStandardMaterial({color: spec[0], roughness: .45});
      const im = new THREE.InstancedMesh(geo, tmat, spec[1]); const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      for (let i = 0; i < spec[1]; i++) { const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * r * 0.72, s = 0.85 + Math.random() * 0.3; e.set((Math.random() - .5) * 0.15, Math.random() * 6, (Math.random() - .5) * 0.15); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(Math.cos(a) * rr, y + 0.0025, Math.sin(a) * rr), q, new THREE.Vector3(s, k === 'peppers' ? 1 : s, s)); im.setMatrixAt(i, m4); }
      add(im); SFX.plop(); }
    renderActions();
  }
  function pizzaToOven() {
    const Z = S.pizza, {L} = sheetDims(), r = L / 200;
    S.tech.rollThick = S.thick; S.pan = R.pans.pizza; S.pan.visible = true; S.pan.position.set(0.85, TOP, -1.2);
    const it = SIM.makePanFill({userData: {shape: 'round', size: r + 0.003, h: 0.02}}, S.thick / 10, dough); S.pan.userData.fill.add(it.mesh);
    it.depth = S.thick / 10; it.h = S.thick / 1000;
    const rg = new THREE.TorusGeometry(r - 0.004, 0.0095, 12, 72).rotateX(Math.PI / 2), rp = rg.attributes.position, rv = new THREE.Vector3(), rc = new THREE.Vector3();
    for (let i = 0; i < rp.count; i++) { rv.fromBufferAttribute(rp, i); const a = Math.atan2(rv.z, rv.x); rc.set(Math.cos(a) * (r - 0.004), 0, Math.sin(a) * (r - 0.004)); const puff = 1 + (TX.fbm(Math.cos(a) * 4 + 3, Math.sin(a) * 4, 3) - .5) * 0.7; rv.sub(rc).multiplyScalar(puff); rv.y = Math.max(rv.y, -0.006); rv.add(rc); rp.setXYZ(i, rv.x, rv.y, rv.z); }
    rg.computeVertexNormals(); const rim = new THREE.Mesh(rg, it.mesh.material); rim.position.y = it.h + 0.002; rim.castShadow = true; S.pan.userData.fill.add(rim);
    (Z.meshes || []).forEach(m => { R.dough.remove(m); m.position.y += it.h * 0.4; S.pan.userData.fill.add(m); });
    R.dough.visible = false; S.items = [it];
    prepItem(it); it.kf = 6 / Math.max(2, S.thick); it.riseMax = 0.6; it.domeMax = 0;
    if (Z.cheeseMat) { it.cheeseMat = Z.cheeseMat; it.cheeseBase = new THREE.Color('#f6ead0'); }
    toBake();
  }
  // ----- no-bake (chill) -----
  function chillActions(add) {
    const R0 = S.recipe, C = S.chillStep, f = R0.form;
    if (f === 'jar') add(grp(null, btn(C.made ? 'In the jar' : 'Pour into a jar', () => chillMake(), C.made ? 'on' : '')));
    if (f === 'balls') add(grp(null, btn(C.made ? 'Rolled' : 'Roll into bites', () => chillMake(), C.made ? 'on' : '')));
    if (f === 'dip') add(grp(null, btn(C.made ? 'Lined up' : 'Line up the strawberries', () => chillMake(), C.made ? 'on' : ''),
      btn(C.dipped ? 'Dipped' : 'Dip in chocolate', () => chillDip(), C.dipped ? 'on' : '', {disabled: !C.made}), btn(C.drizzled ? 'Drizzled' : 'Drizzle white chocolate', () => chillDrizzle(), C.drizzled ? 'on' : '', {disabled: !C.dipped})));
    if (f === 'cake') add(grp(null, btn(C.made ? 'Layered' : 'Layer it in the pan', () => chillMake(), C.made ? 'on' : '')));
    add(grp(null, btn(C.chilled ? 'Chilled' : f === 'cake' ? 'Freeze 4 hrs' : f === 'jar' ? 'Chill overnight' : 'Chill', () => { if (C.chilled) return; C.chilled = true; S.clock += f === 'jar' ? 8 * 3600 : 3600; SFX.door(true); toast('Nice + cold'); renderActions(); }, C.chilled ? 'on' : '', {disabled: !C.made}),
      btn('Done', () => finish(), 'primary', {disabled: !C.made})));
  }
  function chillGroup() { if (!R.chillGroup) { R.chillGroup = new THREE.Group(); R.chillGroup.position.set(0.85, TOP, -1.2); scene.add(R.chillGroup); } return R.chillGroup; }
  function chillMake() {
    const C = S.chillStep, f = S.recipe.form, g = chillGroup(); if (C.made) return; C.made = true;
    const col = dough.color.clone();
    if (f === 'jar') { const gl = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .05, transparent: true, opacity: .3, side: THREE.DoubleSide});
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.038, 0.11, 32, 1, true).translate(0, 0.055, 0), gl));
      const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.036, 0.07, 32).translate(0, 0.036, 0), new THREE.MeshStandardMaterial({color: col, roughness: .8, bumpMap: TX.lumps(.2), bumpScale: .003})); g.add(fill);
      if (S.grams.strawberries) for (let i = 0; i < 6; i++) { const s2 = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.014, 8), new THREE.MeshStandardMaterial({color: '#d2232e', roughness: .3})); s2.position.set(Math.cos(i) * 0.02, 0.075, Math.sin(i) * 0.02); s2.rotation.x = Math.PI; g.add(s2); } }
    if (f === 'balls') { const n = Math.max(1, Math.min(16, Math.floor(S.doughLeft / (S.recipe.portion || 20)))); const mat = new THREE.MeshStandardMaterial({color: col, roughness: .8, bumpMap: dough.bump, bumpScale: .003});
      for (let i = 0; i < n; i++) { const b = new THREE.Mesh(R.doughGeo, mat); b.scale.setScalar(0.016); b.position.set(-0.09 + (i % 4) * 0.06, 0.015, -0.075 + Math.floor(i / 4) * 0.05); b.castShadow = true; g.add(b); }
      if (dough.chips) { const cm = new THREE.MeshStandardMaterial({color: '#2a170c', roughness: .3}); g.children.slice().forEach(b => { for (let k = 0; k < 4; k++) { const c = new THREE.Mesh(new THREE.SphereGeometry(0.003, 6, 4), cm); const d = new THREE.Vector3(Math.random() - .5, Math.random() * .8, Math.random() - .5).normalize(); c.position.copy(b.position).addScaledVector(d, 0.015); g.add(c); } }); } }
    if (f === 'dip') { const n = Math.max(1, Math.min(14, Math.round((S.grams.strawberries || 0) / 32))); const sm = new THREE.MeshStandardMaterial({color: '#d2232e', roughness: .3, map: TX.speckle([255, 255, 255], 10, '#f6e27a')});
      C.berries = []; for (let i = 0; i < n; i++) { const s2 = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.034, 14), sm); s2.rotation.z = Math.PI / 2; s2.position.set(-0.12 + (i % 7) * 0.04, 0.014, -0.04 + Math.floor(i / 7) * 0.08); s2.castShadow = true; g.add(s2);
        const lf = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.003, 7), new THREE.MeshStandardMaterial({color: '#2e8b3a'})); lf.position.y = 0.017; lf.rotation.z = Math.PI; s2.add(lf); C.berries.push(s2); } }
    if (f === 'cake') { const pan = R.pans.round; pan.visible = true; pan.position.set(0.85, TOP, -1.2);
      [[col, 0.02, 0], ['#3a2014', 0.006, 0.02], ['#fbf7ef', 0.015, 0.026]].forEach(([c, h, y], i) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, h, 48).translate(0, h / 2 + y, 0), new THREE.MeshStandardMaterial({color: c, roughness: i === 2 ? .6 : .5, map: i === 1 ? TX.spots(['#2a170c'], 200, 6, 6, true) : null}));
        m.castShadow = true; pan.userData.fill.add(m); }); }
    S.doughLeft = 0; SFX.plop(); renderActions();
  }
  function chillDip() { const C = S.chillStep; if (C.dipped || !C.berries) return; C.dipped = true; const cm = new THREE.MeshStandardMaterial({color: '#3a2014', roughness: .2});
    C.berries.forEach(b => { const c = new THREE.Mesh(new THREE.ConeGeometry(0.0155, 0.022, 14, 1, true).translate(0, -0.006, 0), cm); b.add(c); }); SFX.dump(true); renderActions(); }
  function chillDrizzle() { const C = S.chillStep; if (C.drizzled) return; C.drizzled = true; const wm = new THREE.MeshStandardMaterial({color: '#f7f0e0', roughness: .3});
    C.berries.forEach(b => { for (let i = 0; i < 4; i++) { const d = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0012, 4, 12, Math.PI), wm); d.position.set(0, -0.006 - i * 0.003, 0); d.rotation.set(Math.PI / 2, 0, i); b.add(d); } }); SFX.swish(1); renderActions(); }
  // ----- drinks -----
  function drinkActions(add) {
    const C = S.chillStep, R0 = S.recipe;
    if (R0.drink === 'shake') add(grp(null, btn('Pour into a glass', () => { drinkServe(); finish(); }, 'primary')));
    else { add(grp(null, btn(C.churned ? 'Churned' : 'Churn 25 min', () => { if (C.churned) return; C.churned = true; S.clock += 1500; SFX.mixer(true); setTimeout(() => SFX.mixer(false), 900); toast('Thick + creamy'); renderActions(); }, C.churned ? 'on' : ''),
        btn(C.frozen ? 'Frozen' : 'Freeze 2 hrs', () => { if (C.frozen) return; C.frozen = true; S.clock += 7200; SFX.door(true); renderActions(); }, C.frozen ? 'on' : '', {disabled: !C.churned})));
      add(grp(null, btn('Scoop it', () => { drinkServe(); finish(); }, 'primary'))); }
  }
  function drinkServe() {
    const g = chillGroup(), col = dough.color.clone(), R0 = S.recipe;
    if (R0.drink === 'shake') { const gl = new THREE.MeshPhysicalMaterial({color: 0xffffff, roughness: .05, transparent: true, opacity: .28, side: THREE.DoubleSide});
      g.add(new THREE.Mesh(new THREE.LatheGeometry([[0.022, 0], [0.026, 0.01], [0.036, 0.16], [0.038, 0.17]].map(([a, b]) => new THREE.Vector2(a, b)), 32), gl));
      const f = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.006], [0.023, 0.006], [0.034, 0.15], [0, 0.152]].map(([a, b]) => new THREE.Vector2(a, b)), 32), new THREE.MeshStandardMaterial({color: col, roughness: .55})); g.add(f);
      const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.2, 8), new THREE.MeshStandardMaterial({color: '#e8303a'})); straw.position.set(0.012, 0.15, 0); straw.rotation.z = 0.2; g.add(straw); }
    else { const bowl = new THREE.Mesh(new THREE.LatheGeometry([[0, 0], [0.03, 0], [0.055, 0.035], [0.056, 0.038], [0.052, 0.036], [0.028, 0.004], [0, 0.004]].map(([a, b]) => new THREE.Vector2(a, b)), 40), new THREE.MeshStandardMaterial({color: '#7a1f2e', roughness: .3, side: THREE.DoubleSide})); g.add(bowl);
      const sm = new THREE.MeshStandardMaterial({color: col, roughness: .7, bumpMap: TX.lumps(.2), bumpScale: .004});
      [[-0.015, 0.035, 0], [0.016, 0.035, 0.004], [0, 0.055, -0.005]].forEach(([x, y, z]) => { const s2 = new THREE.Mesh(R.doughGeo, sm); s2.scale.setScalar(0.022); s2.position.set(x, y, z); s2.castShadow = true; g.add(s2); }); }
    goView('work');
  }

  // ----- cinnamon rolls -----
  function rollsRise() {
    const c = S.comp, gl = clamp(S.kneadSec / 60 / 7, 0.3, 1);
    const tau = 70 * Math.pow(clamp(c.yeast, 0.1, 4), -0.7);
    S.rise1 = S.grams.yeast ? 1 + 2.3 * gl * (1 - Math.exp(-Math.pow(60 / tau, 1.6))) : 1.05;
    S.tech.kneadMin = S.kneadSec / 60; S.tech.proof = S.rise1; S.clock += 3600;
    updateKneadBall();
    toast(S.rise1 >= 1.8 ? 'Doubled in size!' : S.rise1 >= 1.4 ? 'Rose a little' : 'Barely rose…', 2000);
    setTimeout(() => {
      S.rollStage = 'roll'; S.tool = 'pin'; R.doughDisc.visible = false;
      S.sheet = new THREE.Mesh(S.method === 'pizza' ? new THREE.CylinderGeometry(0.5, 0.5, 1, 56) : new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .75, bumpMap: TX.lumps(.05), bumpScale: 0.002}));
      S.sheet.castShadow = S.sheet.receiveShadow = true; R.dough.add(S.sheet); updateSheet(); SFX.thud(); renderAll();
    }, 900);
    renderAll();
  }
  function sheetDims() { const vol = S.doughLeft / 1.1, area = vol / (S.thick / 10); if (S.method === 'pizza') { const d = Math.min(34, 2 * Math.sqrt(area / Math.PI)); return {L: d, W: d, vol}; } const L = Math.sqrt(area * 1.6), W = area / L; return {L, W, vol}; }
  function updateSheet() { if (!S.sheet) return; const {L, W} = sheetDims(); S.sheet.scale.set(L / 100, S.thick / 1000, W / 100); S.sheet.position.y = S.thick / 2000 + 0.001; }
  function spiralTex(filled) {
    const k = filled ? 'f' : 'p'; spiralTex.c = spiralTex.c || {}; if (spiralTex.c[k]) return spiralTex.c[k];
    const c = TX.cv(256, 256), g = c.getContext('2d'); g.drawImage(TX.mottle().image, 0, 0);
    g.strokeStyle = filled ? 'rgba(120,60,20,.85)' : 'rgba(170,140,100,.5)'; g.lineWidth = filled ? 9 : 3; g.lineCap = 'round'; g.beginPath();
    for (let a = 0; a < Math.PI * 8; a += 0.05) { const r = 6 + a * 4.6, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r; a ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    return spiralTex.c[k] = TX.tex(c);
  }
  function spreadFilling() {
    if (S.filled || !S.sheet) return; S.filled = true;
    S.sheet.material.map = TX.spots(['#8a4a20', '#a0602a', '#6a3a18', '#c98a4a'], 600, 6, 4, true); S.sheet.material.roughness = 0.35; S.sheet.material.needsUpdate = true;
    SFX.swish(1); renderActions();
  }
  function rollUp() {
    S.rollStage = 'log'; S.tech.rollThick = S.thick; S.tech.filled = S.filled; S.tool = null;
    const {L, vol} = sheetDims(), r = Math.sqrt(vol / (Math.PI * L)) / 100;
    S.sheet.visible = false;
    const cap = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .7, map: spiralTex(S.filled)});
    const side = new THREE.MeshStandardMaterial({color: dough.color.clone(), roughness: .7, bumpMap: TX.lumps(.05), bumpScale: 0.002});
    S.log = new THREE.Mesh(new THREE.CylinderGeometry(r, r, Math.min(L / 100, 0.42), 36), [side, cap, cap]);
    S.log.rotation.z = Math.PI / 2; S.log.position.y = r; S.log.castShadow = true; R.dough.add(S.log);
    SFX.swish(1); renderAll();
  }
  function sliceRolls() {
    S.rollStage = 'pan'; S.log.visible = false; R.dough.visible = false;
    S.pan = R.pans.square; S.pan.visible = true; S.pan.position.set(0.85, TOP, -1.2);
    const each = S.doughLeft / 9, area = Math.PI * 3.1 * 3.1;
    S.items = [];
    for (let i = 0; i < 9; i++) {
      const depth = each / 1.1 / area;
      const it = SIM.makePanFill({userData: {shape: 'round', size: 0.033, h: 0.04}}, depth, dough);
      it.mesh.material.map = spiralTex(S.filled); it.mesh.material.needsUpdate = true;
      it.mesh.position.set(-0.066 + (i % 3) * 0.066, 0.002, -0.066 + Math.floor(i / 3) * 0.066);
      S.pan.userData.fill.add(it.mesh); it.depth = depth; it.h = depth / 100; S.items.push(it);
    }
    SFX.stamp(); renderAll();
  }
  function rollsToOven() {
    S.tech.proof2 = S.proof2;
    S.items.forEach(it => { prepItem(it); it.kf = 3.1 / Math.max(1, it.depth * (S.proof2 ? 1.25 : 1)); it.riseMax = S.proof2 ? 0.3 : 0.1; it.domeMax = 0.12; });
    toBake();
  }
  function addIcing() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    const im = new THREE.MeshStandardMaterial({color: '#fbf7ef', roughness: .2});
    S.items.forEach(it => {
      const bb = new THREE.Box3().setFromObject(it.mesh), top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2);
      const parent = it.mesh.parent; parent.worldToLocal(top);
      const ic = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), im); ic.scale.set(0.027, 0.005, 0.027); ic.position.copy(top); ic.castShadow = true; parent.add(ic);
      for (let d = 0; d < 3; d++) { const a = Math.random() * 6.28, dr = new THREE.Mesh(new THREE.SphereGeometry(0.004, 8, 6), im); dr.scale.y = 1.6;
        dr.position.set(top.x + Math.cos(a) * 0.026, top.y - 0.006, top.z + Math.sin(a) * 0.026); parent.add(dr); }
    });
    SFX.batter(); renderAll();
  }
  // ----- macarons -----
  function tintShell(it) {
    it.base = dough.color.clone().lerp(new THREE.Color(1, 1, 1), 0.3);
    if (S.shellColor) it.base.multiply(new THREE.Color(S.shellColor));
    it.mesh.material.color.copy(it.base); it.mesh.userData.foot.material.color.copy(it.base);
  }
  function pipeShell(point) {
    const choux = S.method === 'choux', mass = (choux ? S.recipe.refSize : 9) * (0.95 + Math.random() * 0.1);
    if (S.doughLeft < mass * 0.6) { toast('Out of batter'); return; }
    const r0 = choux ? (S.recipe.long ? 0.05 : 0.024) : 0.0175 * Math.cbrt(mass / 9);
    let x, z;
    if (point) { const lp = R.tray.worldToLocal(point.clone()); x = lp.x; z = lp.z; }
    else { let found = null; const sx = choux ? (S.recipe.long ? 0.13 : 0.07) : 0.052, sz = choux ? (S.recipe.long ? 0.05 : 0.07) : 0.048; for (let rr = 0; rr < 6 && !found; rr++) for (let c = 0; c < 8; c++) { const px = -0.18 + c * sx, pz = -0.12 + rr * sz; if (px > 0.2 || pz > 0.13) continue; if (!S.items.some(it => Math.hypot(it.mesh.position.x - px, it.mesh.position.z - pz) < (it.r0 + r0) * 1.15)) { found = [px, pz]; break; } }
      if (!found) { toast('Tray’s full'); return; } [x, z] = found; }
    x = clamp(x, -0.215 + r0, 0.215 - r0); z = clamp(z, -0.15 + r0, 0.15 - r0);
    if (S.items.some(it => Math.hypot(it.mesh.position.x - x, it.mesh.position.z - z) < (choux && S.recipe.long ? 0.045 : (it.r0 + r0) * 1.1))) { toast('Too close to another one'); return; }
    S.doughLeft -= mass;
    const it = choux ? SIM.makeChoux(mass, dough, S.recipe.long) : SIM.makeMacaron(mass, dough, S.items.length); it.mesh.position.set(x, it.mesh.position.y, z);
    if (choux) { it.target = S.recipe.target; it.ovenRef = S.recipe.oven; it.kf = 1; it.bb = 1; } else tintShell(it); R.trayItems.add(it.mesh); S.items.push(it); SIM.visual(it, S.comp, false);
    SFX.plop(); renderReadouts();
  }
  function macFlags(it) {
    const R0 = S.recipe, w = S.whip || 0, f = S.fold || 0;
    it.target = R0.target; it.ovenRef = R0.oven; it.kf = 1; it.bb = 1;
    it.feet = S.rested && w >= 10 && w <= 40 && f >= 25 && f <= 75;
    it.cracked = !S.rested || w < 10;
    it.flat = f > 75 || w > 40;
  }
  function sandwichMacarons() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    const fm = new THREE.MeshStandardMaterial({color: S.frostColor || '#f6efe2', roughness: .5});
    for (let i = 0; i + 1 < S.items.length; i += 2) {
      const a = S.items[i], b = S.items[i + 1];
      const ah = new THREE.Box3().setFromObject(a.mesh), bh = new THREE.Box3().setFromObject(b.mesh);
      const aTop = ah.max.y - ah.min.y, bHt = bh.max.y - bh.min.y;
      const fill = new THREE.Mesh(new THREE.CylinderGeometry(a.r0 * 0.85, a.r0 * 0.85, 0.006, 28), fm); fill.position.set(a.mesh.position.x, aTop + 0.003, a.mesh.position.z); fill.castShadow = true; R.trayItems.add(fill);
      b.mesh.position.set(a.mesh.position.x, aTop + 0.006 + bHt, a.mesh.position.z); b.mesh.rotation.x = Math.PI;
    }
    SFX.plop(); renderAll();
  }

  // ----- muffin tin -----
  const cupR = () => S.pan.userData.cupR || 0.0235;
  const cupArea = () => Math.PI * Math.pow(cupR() * 100, 2);
  function addCup(i) {
    if (i == null || i < 0) return;
    const g = Math.min(S.cupScoop * (0.93 + Math.random() * 0.14), S.doughLeft);
    if (g < 5) { toast('Bowl’s empty'); return; }
    S.doughLeft -= g; S.cups[i] += g;
    let it = S.cupItems[i];
    if (!it) { it = SIM.makePanFill({userData: {shape: 'round', size: cupR(), h: 0.032}}, 1, dough); it.cup = i; const [x, z] = S.pan.userData.cups[i];
      it.mesh.position.set(x, S.recipe.pan === 'ramekins' ? 0.007 : 0.002, z); S.pan.userData.fill.add(it.mesh); S.cupItems[i] = it; }
    const depth = S.cups[i] / cupArea(); it.depth = depth; it.h = depth / 100; it.grams = S.cups[i];
    SIM.setPanShape(it, Math.min(depth, 4.2) / 100, 0);
    SFX.plop(); renderReadouts(); renderActions();
  }
  function nextCup() { const i = S.cups.findIndex(g => g === 0); if (i < 0) { toast('Every cup has batter'); return; } addCup(i); }
  function muffinToOven() {
    S.items = S.cupItems.filter(Boolean);
    S.items.forEach(it => { prepItem(it); it.kf = (S.recipe.cupGrams / cupArea()) / Math.max(0.8, it.depth);
      it.domeMax = (S.recipe.dome ?? 0.4) * clamp(S.comp.leaven, 0.3, 1.5); it.over = it.grams > S.recipe.cupGrams * 1.45; it.under = it.grams < S.recipe.cupGrams * 0.58; });
    S.tech.overfill = S.items.filter(i => i.over).length; S.tech.underfill = S.items.filter(i => i.under).length;
    toBake();
  }

  // ----- loaf -----
  function updateKneadBall() {
    const vol = S.doughLeft / 1.1 * 1e-6 * (S.rise1 || 1), rad = Math.cbrt(vol * 3 / (4 * Math.PI));
    R.doughDisc.visible = true;
    const sq = 1 + Math.sin(kneadPhase) * 0.15;
    R.doughDisc.geometry = R.doughGeo;
    R.doughDisc.scale.set(rad * 1.3 * sq, rad * 0.75 / sq, rad * 1.3);
    R.doughDisc.position.y = rad * 0.6;
    const smooth = clamp(S.kneadSec / 480, 0, 1);
    R.doughDisc.material.color.copy(dough.color);
    R.doughDisc.material.bumpScale = 0.004 * (1 - smooth * .85);
    R.doughDisc.material.roughness = 0.8 - smooth * 0.3;
  }
  let kneadPhase = 0;
  function kneadTick(dist) {
    if (dist <= 0) return;
    S.kneadSec += dist * 60; kneadPhase += dist * 8;
    updateKneadBall(); renderReadouts();
  }
  function windowpane() {
    const k = S.kneadSec / 60;
    toast(k < 3 ? 'Tears right away' : k < 6 ? 'Stretches a bit, then tears' : k < 8 ? 'Almost see-through…' : 'Thin + see-through — ready', 2600);
  }
  function toLoafPan() {
    S.tech.kneadMin = S.kneadSec / 60;
    R.dough.visible = false; S.pan = R.pans.loaf; S.pan.visible = true; S.pan.position.set(0.85, TOP, -1.2);
    const it = SIM.makeLoaf(S.pan, dough); S.pan.userData.fill.add(it.mesh); S.loaf = it;
    it.target = S.recipe.target; it.ovenRef = S.recipe.oven;
    it.bb = 1; S.items = [it]; S.loafStage = 'proof'; S.proof = 1; S.proofT = 0; S.greased = true;
    setLoafScale(); renderAll();
  }
  function setLoafScale() {
    const vol = S.doughLeft / 1.1 * S.proof; // cm3
    const base = S.pan.userData.w * S.pan.userData.d * 1e4;
    const h = vol / base / 100; // m
    S.loaf.proofScale = Math.max(0.3, h / 0.052);
    S.loaf.mesh.scale.y = S.loaf.proofScale;
  }
  function proofTick(dtMin) {
    const c = S.comp, yeast = S.grams.yeast || 0;
    if (!yeast) return;
    const temp = S.warm ? 82 : 72;
    const tau = 70 * Math.pow(clamp(c.yeast, 0.1, 4), -0.7) * Math.pow(2, (75 - temp) / 15) * (S.grams.salt ? 1 : 0.8);
    const gl = clamp(S.tech.kneadMin / 7, 0.3, 1);
    S.proofT += dtMin;
    const vmax = 1 + 2.3 * gl;
    S.proof = 1 + (vmax - 1) * (1 - Math.exp(-Math.pow(S.proofT / tau, 1.6)));
    setLoafScale();
  }

  // ---------- shape actions ----------
  function shapeActions(add) {
    const m = S.method;
    if (m === 'scoop') {
      add(grp('Scoop', SCOOPS.map(([l, g]) => btn(l, () => { S.scoop = g; renderActions(); }, S.scoop === g ? 'on' : ''))));
      if (S.recipe.coat || S.free) add(grp('Roll in', btn('Cinnamon sugar', () => { S.coat = S.coat === 'cinsugar' ? null : 'cinsugar'; renderActions(); }, S.coat === 'cinsugar' ? 'on' : ''),
        btn('Powdered sugar', () => { S.coat = S.coat === 'powdered' ? null : 'powdered'; renderActions(); }, S.coat === 'powdered' ? 'on' : ''),
        btn('Sugar', () => { S.coat = S.coat === 'sugar' ? null : 'sugar'; renderActions(); }, S.coat === 'sugar' ? 'on' : ''),
        btn('Sprinkles', () => { S.coat = S.coat === 'sprinkles' ? null : 'sprinkles'; renderActions(); }, S.coat === 'sprinkles' ? 'on' : '')));
      add(grp(null, btn('Scoop', () => scoopOne(), 'primary')));
      add(grp(null, btn('To the oven', toBake, '', {disabled: !S.items.length})));
    } else if (m === 'cutout') {
      add(grp(null, btn(S.chilled ? 'Chilled' : 'Chill 1 hr', () => { if (S.chilled) return; S.chilled = true; S.clock += 3600; SFX.door(true); toast('Chilled — nice and firm'); renderActions(); }, S.chilled ? 'on' : '')));
      add(grp(null, btn(S.dusted ? 'Dusted' : 'Dust flour', () => { S.dusted = true; R.dust.material.opacity = .85; renderActions(); }, S.dusted ? 'on' : '')));
      const cutBtn = ([k, l]) => btn(l, () => { S.cutter = k; S.tool = 'cutter'; renderActions(); }, S.cutter === k && S.tool === 'cutter' ? 'on' : '');

      if (!S.cutSet || !CUT_SETS[S.cutSet] || !CUT_SETS[S.cutSet].some(([c]) => c === S.cutter)) S.cutSet = Object.keys(CUT_SETS).find(k => CUT_SETS[k].some(([c]) => c === S.cutter)) || 'Classic';
      add(grp('Cutters', Object.keys(CUT_SETS).map(k => btn(k, () => { S.cutSet = k; renderActions(); }, S.cutSet === k ? 'on' : ''))));
      add(grp('Shape', CUT_SETS[S.cutSet].map(cutBtn)));
      if (S.recipe.laminate) add(grp(null, btn('Fold in butter (' + S.folds + '/3)', () => { if (S.folds < 3) { S.folds++; SFX.thud(); toast(S.folds === 3 ? 'Flaky layers locked in' : 'Folded'); renderActions(); } }, S.folds >= 3 ? 'on' : '')));
      add(grp(null, btn('Rolling pin', () => { S.tool = 'pin'; renderActions(); }, S.tool === 'pin' ? 'on' : '')));
      add(grp(null, btn('Move to tray', moveToTray, 'primary', {disabled: !S.cuts.length})));
      add(grp(null, btn('To the oven', () => { if (S.cuts.length) moveToTray(); toBake(); }, '', {disabled: !S.items.length && !S.cuts.length})));
    } else if (m === 'pan') {
      if (S.recipe.layered) add(grp(null, btn(S.layered ? 'Layered' : 'Layer it', () => { S.layered = true; SFX.thud(); renderActions(); }, S.layered ? 'on' : '')));
      if (S.recipe.stuffed) add(grp(null, btn(S.stuffed ? 'Stuffed' : 'Stuff the shells', () => { S.stuffed = true; SFX.plop(); renderActions(); }, S.stuffed ? 'on' : '')));
      if (S.recipe.rolled) add(grp(null, btn(S.rolledUp ? 'Rolled' : 'Roll + line them up', () => { S.rolledUp = true; SFX.swish(1); renderActions(); }, S.rolledUp ? 'on' : '')));
      if (S.recipe.crust === 'graham') add(grp('Crust', btn(S.crustPressed ? 'Crust pressed' : 'Press in graham crust', pressCrust, S.crustPressed ? 'on' : '')));
      if (S.recipe.topCrust) add(grp('Crust', btn(S.topCrust ? 'Done' : S.recipe.topCrust === 'lattice' ? 'Weave a lattice' : S.recipe.topCrust === 'mash' ? 'Spread mashed potatoes' : 'Add top crust', addTopCrust, S.topCrust ? 'on' : '', {disabled: !S.panGrams})));
      if (S.recipe.cheesecake) add(grp('Oven', btn(S.waterBath ? 'Water bath on' : 'Water bath', () => { S.waterBath = !S.waterBath; SFX.dump(true); renderActions(); }, S.waterBath ? 'on' : '')));
      if (S.recipe.pan !== 'pie' && S.recipe.pan !== 'springform') add(grp('Pan', btn(S.greased ? 'Greased' : 'Grease + line', () => { S.greased = true; toast('Greased + lined'); renderActions(); }, S.greased ? 'on' : '')));
      add(grp(null, btn('Pour', null, 'primary hold', {hold: pourPan}),
        btn('Scrape bowl', () => { const g = Math.min(S.doughLeft, total() * 0.03); S.doughLeft -= g; S.panGrams += g; S.residue = 0; updatePanFill(); toast('Scraped clean'); })));
      add(grp(null, btn('Smooth top', () => { S.smoothed = true; if (S.panItem) S.panItem.mesh.material.bumpScale = 0.0008; toast('Smooth'); })));
      add(grp(null, btn('To the oven', () => { S.tech.greased = S.greased || S.recipe.pan === 'pie' || S.recipe.pan === 'springform' || S.recipe.pan === 'bundt' || S.recipe.noMix; S.tech.topCrust = !!S.topCrust; S.tech.crustPressed = S.crustPressed; S.tech.waterBath = S.waterBath; S.tech.overbeat = S.recipe.cheesecake && (S.eggStrokes || 0) > 30; S.items = [S.panItem]; prepItem(S.panItem);
        S.panItem.kf = (S.recipe.ing ? refDepth() : 2) / Math.max(0.4, S.panItem.depth); toBake(); }, '', {disabled: !S.panGrams})));
    } else if (m === 'pizza') {
      const st = S.rollStage, Z = S.pizza;
      if (st === 'knead') add(grp(null, btn('Windowpane test', windowpane), btn('Let it rise 1 hr', rollsRise, 'primary')));
      else if (st === 'roll') {
        if (!Z.sauce) add(grp(null, btn('Rolling pin', () => { S.tool = 'pin'; renderActions(); }, 'on')));
        add(grp('Top it', btn(Z.sauce ? 'Sauced' : 'Spread sauce', () => pizzaTop('sauce'), Z.sauce ? 'on' : '', {disabled: S.thick > 14}), btn(Z.cheese ? 'Cheesed' : 'Add cheese', () => pizzaTop('cheese'), Z.cheese ? 'on' : '', {disabled: !Z.sauce && S.thick > 14})));
        add(grp('Toppings', [['pepperoni', 'Pepperoni'], ['peppers', 'Peppers'], ['mushrooms', 'Mushrooms'], ['olives', 'Olives']].map(([k, l]) => btn(l, () => pizzaTop(k), Z.tops[k] ? 'on' : '', {disabled: S.thick > 14}))));
        add(grp(null, btn('To the oven', pizzaToOven, 'primary', {disabled: S.thick > 14})));
      }
    } else if (m === 'choux') {
      add(grp(null, btn('Pipe', () => pipeShell(), 'primary'), btn('To the oven', toBake, '', {disabled: !S.items.length})));
    } else if (m === 'chill') chillActions(add);
    else if (m === 'drink') drinkActions(add);
    else if (m === 'rolls') {
      const st = S.rollStage;
      if (st === 'knead') add(grp(null, btn('Windowpane test', windowpane), btn('Let it rise 1 hr', rollsRise, 'primary')));
      else if (st === 'roll') { add(grp(null, btn('Rolling pin', () => { S.tool = 'pin'; renderActions(); }, 'on')));
        add(grp(null, btn(S.filled ? 'Filling spread' : 'Spread butter + cinnamon sugar', spreadFilling, S.filled ? 'on' : '', {disabled: S.thick > 13 || S.filled}), btn('Roll it up', rollUp, 'primary', {disabled: S.thick > 14}))); }
      else if (st === 'log') add(grp(null, btn('Slice into 9 rolls', sliceRolls, 'primary')));
      else if (st === 'pan') add(grp(null, btn(S.proof2 ? 'Puffy' : 'Second rise 30 min', () => { if (S.proof2) return; S.proof2 = true; S.clock += 1800;
        S.items.forEach(it => { it.h *= 1.25; SIM.setPanShape(it, it.h, 0.004); }); toast('Puffy + touching'); renderActions(); }, S.proof2 ? 'on' : ''), btn('To the oven', rollsToOven, 'primary')));
    } else if (m === 'macaron') {
      add(grp('Shell color', [['Plain', null], ['Pink', '#f4a6c0'], ['Lavender', '#c9b4f0'], ['Mint', '#b8e6cc'], ['Yellow', '#f6e08a'], ['Blue', '#a8d4f0']]
        .map(([l, c]) => btn(l, () => { S.shellColor = c; S.items.forEach(tintShell); renderActions(); }, S.shellColor === c ? 'on' : ''))));
      add(grp(null, btn('Pipe', () => pipeShell(), 'primary'), btn(S.banged ? 'Banged' : 'Bang the tray', () => { S.banged = true; SFX.thud(); setTimeout(() => SFX.thud(), 150); renderActions(); }, S.banged ? 'on' : ''),
        btn(S.rested ? 'Rested' : 'Rest 30 min', () => { if (S.rested) return; S.rested = true; S.clock += 1800; toast('Skin formed — they feel dry to the touch'); renderActions(); }, S.rested ? 'on' : '')));
      add(grp(null, btn('To the oven', toBake, '', {disabled: !S.items.length})));
    } else if (m === 'muffin') {
      if (S.recipe.pan === 'ramekins') add(grp('Fill', btn('Full ramekin', () => { S.cupScoop = S.recipe.cupGrams; renderActions(); }, 'on'))); else add(grp('Scoop', btn('2 tbsp', () => { S.cupScoop = 30; renderActions(); }, S.cupScoop === 30 ? 'on' : ''), btn('¼ cup', () => { S.cupScoop = 60; renderActions(); }, S.cupScoop === 60 ? 'on' : '')));
      add(grp(null, btn('Fill next cup', nextCup, 'primary')));
      add(grp(null, btn('To the oven', muffinToOven, '', {disabled: !S.cupItems.some(Boolean)})));
    } else if (m === 'loaf') {
      if (S.loafStage === 'knead') {
        add(grp(null, btn('Windowpane test', windowpane)));
        add(grp(null, btn('Shape into pan', toLoafPan, 'primary')));
      } else {
        add(grp('Proof', btn('Counter', () => { S.warm = false; renderActions(); }, !S.warm ? 'on' : ''), btn('Warm spot', () => { S.warm = true; renderActions(); }, S.warm ? 'on' : '')));
        add(grp(null, btn('Skip 15 min', () => skipProof(15))));
        add(grp(null, btn('To the oven', () => { S.tech.proof = S.proof; prepLoaf(); toBake(); }, 'primary')));
      }
    }
  }
  function pressCrust() {
    if (S.crustPressed) return; S.crustPressed = true;
    if (S.recipe.pan === 'springform') S.pan.userData.crustMesh.visible = true;
    else S.pan.children[1].visible = true;
    SFX.thud(); toast('Crust pressed in'); renderActions();
  }
  function addTopCrust() {
    if (S.topCrust || !S.panItem) return;
    const tc = S.recipe.topCrust;
    if (tc === 'lattice' || tc === 'mash') {
      const h = S.panItem.h + 0.004, mat = new THREE.MeshStandardMaterial({color: tc === 'mash' ? '#f6efe0' : '#ecd3a0', roughness: .75, map: TX.mottle(), bumpMap: TX.lumps(.15), bumpScale: tc === 'mash' ? 0.006 : 0.001});
      const g = new THREE.Group(); g.material = mat;
      if (tc === 'lattice') { for (let i = -2; i <= 2; i++) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.005, 0.022), mat); a.position.set(0, h + 0.006, i * 0.042); a.castShadow = true; g.add(a);
          const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.005, 0.23), mat); b2.position.set(i * 0.042, h + 0.009, 0); b2.castShadow = true; g.add(b2); }
        const pc = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.03, 48), mat); pc.visible = false; g.add(pc); }
      else { const u = S.pan.userData, w = (u.size || 0.2) - 0.006; const top = new THREE.Mesh(R.doughGeo, mat); top.scale.set(w * 0.62, 0.012, w * 0.62); top.position.y = h + 0.006; top.castShadow = true; g.add(top);
        S.mashBase = new THREE.Color('#f6efe0'); }
      g.traverse(o => o.castShadow = true); S.pan.userData.fill.add(g); S.topCrust = g;
      SFX.thud(); renderActions(); return;
    }
    const h = S.panItem.h + 0.01;
    const g = new THREE.LatheGeometry([[0, h + 0.012], [0.05, h + 0.01], [0.095, h + 0.002], [0.122, 0.03], [0.124, 0.028]].map(([a, b]) => new THREE.Vector2(a, b)), 48);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({color: '#ecd3a0', roughness: .7, map: TX.slits(), side: THREE.DoubleSide}));
    m.castShadow = true; S.pan.userData.fill.add(m); S.topCrust = m;
    SFX.thud(); toast('Top crust on + slits cut'); renderActions();
  }
  function refDepth() {
    const tot = Object.values(S.recipe.ing).reduce((a, b) => a + b, 0) * 0.97;
    const pan = R.pans[S.recipe.pan || 'square']; return tot / pan.userData.area;
  }
  function prepLoaf() {
    const it = S.loaf, p = S.proof;
    it.kf = Math.pow(2 / Math.max(1, p), 0.3) * (S.grams.yeast ? 1 : 0.8);
    it.springMax = p > 2.7 ? -0.1 : clamp(0.25 * (2.6 - p), 0.02, 0.3);
    if (p > 2.7) it.sunk = true;
    it.bb = Math.pow(clamp(S.comp.sugar, .2, 3), .5);
  }

  // =====================================================================
  //                               BAKE (oven)
  // =====================================================================
  function toBake() {
    S.phase = 'bake'; S.tool = null; if (R.ghost) R.ghost.visible = false;
    if (S.method === 'macaron') { S.items.forEach(macFlags); S.tech.whip = S.whip || 0; S.tech.fold = S.fold || 0; S.tech.rested = S.rested; S.tech.banged = S.banged; S.tech.shells = S.items.length; }
    if (S.method === 'scoop') {
      // crowding check later during bake
    }
    goView('oven'); renderAll();
  }
  function ovenDoor(open) {
    if (S.oven.open !== open) SFX.door(open);
    S.oven.open = open; renderActions();
  }
  function bakeHolder() { return S.method === 'pan' || S.method === 'loaf' || S.method === 'muffin' || S.method === 'rolls' || S.method === 'pizza' ? S.pan : R.tray; }
  function loadOven() {
    const o = S.oven, h = bakeHolder();
    if (!o.open) { toast('Open the door first'); return; }
    o.loaded = true; S.loadedTemp = o.temp; SFX.tray();
    if (S.method === 'macaron') { S.tech.ovenTemp = o.set; if (o.set > 325) S.items.forEach(it => { it.cracked = true; it.feet = false; }); }
    if (o.temp < (o.set || 0) - 40 || !o.set) S.tech.notPreheated = true;
    h.position.set(R.oven.center.x, R.oven.rackY, R.oven.center.z);
    // hot spot: back of the oven runs hotter
    S.items.forEach(it => { const zl = it.mesh.position.z || 0; it.hot = 1 + (-zl / 0.15) * 0.08 + (Math.random() - .5) * 0.04; });
    renderAll();
  }
  function unloadOven() {
    const o = S.oven, h = bakeHolder();
    if (!o.open) { toast('Open the door first'); return; }
    o.loaded = false; SFX.tray();
    h.position.set(2.62, TOP + 0.03, -1.25); R.rack.visible = true;
    S.coolT = 0; S.phase = 'cooling';
    // judge sinking
    S.items.forEach(it => {
      if (it.kind === 'pan' && (it.maxTi < it.target - 15 || it.overLeaven)) it.sunk = true;
      if (it.kind === 'loaf' && it.maxTi < it.target - 20) it.sunk = true;
      if (S.recipe.cheesecake && (it.maxTi > 166 || (!S.waterBath && it.maxTi > 156) || S.tech.overbeat)) it.cracked = true;
      if (S.recipe.molten) it.sunk = false;
    });
    S.tech.cracked = S.items.some(i => i.cracked);
    if (S.recipe.molten) lavaPlate();
    if (S.method === 'scoop') checkFused();
    S.items.forEach(it => SIM.visual(it, S.comp, dough.dark));
    goView('rack');
    if (S.method === 'choux') S.items.forEach(it => { if (it.maxTi < it.target - 15) it.sunk = true; });
    if (S.recipe.after === 'layer') { S.phase = 'layer'; S.layer = {}; S.frostColor = S.recipe.frosting || FROST[0][1]; renderAll(); }
    else if (S.recipe.after === 'soak') { S.phase = 'soak'; S.soak = {}; renderAll(); }
    else if (S.recipe.after === 'ghouse') { S.phase = 'ghouse'; S.gh = {}; renderAll(); }
    else if (S.recipe.after === 'cakepop') { S.phase = 'cakepop'; S.pop = {stage: 'crumble', frost: 0, balls: [], chilled: false, fell: 0}; renderAll(); }
    else if (S.recipe.topping) { S.phase = 'topping'; S.frostColor = S.frostColor || FROST[0][1]; renderAll(); } else setTimeout(() => finish(), 1300);
  }
  const FROST = [['Vanilla', '#f6efe2'], ['Pink', '#f4a6c0'], ['Chocolate', '#5b3420'], ['Blue', '#9fd0f0'], ['Mint', '#bfe6cf'], ['Oxblood', '#7a1f2e']];
  function toppingActions(add) {
    const tp = S.recipe.topping;
    if (tp === 'frost') {
      add(grp('Frosting', FROST.map(([l, c]) => btn(l, () => { S.frostColor = c; if (S.swirlMat) S.swirlMat.color.set(c); renderActions(); }, S.frostColor === c ? 'on' : ''))));
      add(grp(null, btn('Pipe frosting', addFrosting, 'primary', {disabled: S.topped}), btn('Sprinkles', addFrostSprinkles, '', {disabled: !S.topped || S.sprinkled}),
        S.recipe.tower ? btn(S.tower ? 'Stacked' : 'Stack on the tower', buildTower, S.tower ? 'on' : '', {disabled: !S.topped}) : null, btn('Taste', finish)));
    } else if (tp === 'icing') add(grp(null, btn('Drizzle icing', addIcing, 'primary', {disabled: S.topped}), btn('Taste', finish)));
    else if (tp === 'macaron') { add(grp('Filling', FROST.map(([l, c]) => btn(l, () => { S.frostColor = c; renderActions(); }, S.frostColor === c ? 'on' : ''))));
      add(grp(null, btn('Fill + sandwich', sandwichMacarons, 'primary', {disabled: S.topped}), btn('Taste', finish))); }
    else if (TOPS[tp]) { add(grp(null, btn(TOPS[tp][0], () => { if (S.topped) return; S.topped = true; S.tech.topped = true; TOPS[tp][1](); SFX.plop(); renderAll(); }, 'primary', {disabled: S.topped}),
      tp === 'meringue' ? btn(S.torched ? 'Torched' : 'Torch it', () => { if (S.torched || !S.meringueMat) return; S.torched = true; S.meringueMat.color.set('#f6e6c8'); S.meringueMat.map = TX.spots(['#c8822a', '#e0a050', '#a8641e'], 260, 14, 10, true); S.meringueMat.needsUpdate = true; SFX.hiss(1); renderActions(); }, S.torched ? 'on' : '', {disabled: !S.topped}) : null,
      btn('Taste', finish))); }
    else if (tp === 'shortcake') add(grp(null, btn('Split + fill with strawberries + cream', addShortcake, 'primary', {disabled: S.topped}), btn('Taste', finish)));
    else if (tp === 'cinsugar') add(grp(null, btn('Dip in butter + cinnamon sugar', addCinSugar, 'primary', {disabled: S.topped}), btn('Taste', finish)));
    else add(grp(null, btn(tp === 'kiss' ? 'Press in kisses' : 'Fill with jam', addTopping, 'primary', {disabled: S.topped}), btn('Taste', finish)));
  }
  const SWIRL_PROF = [[0, 0], [0.025, 0], [0.026, 0.004], [0.022, 0.01], [0.023, 0.013], [0.017, 0.019], [0.018, 0.021], [0.011, 0.028], [0.011, 0.03], [0.004, 0.036], [0, 0.039]];
  let swirlG = null;
  function swirlGeo() {
    if (swirlG) return swirlG;
    const g = new THREE.LatheGeometry(SWIRL_PROF.map(([a, b]) => new THREE.Vector2(a, b)), 56), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), th = Math.atan2(z, x), k = 1 + 0.1 * Math.cos(th * 7 + y * 260);
      p.setX(i, x * k); p.setZ(i, z * k); }
    g.computeVertexNormals(); return swirlG = g;
  }
  function swirlR(y) { for (let i = 1; i < SWIRL_PROF.length; i++) { const [r0, y0] = SWIRL_PROF[i - 1], [r1, y1] = SWIRL_PROF[i]; if (y <= y1) return r0 + (r1 - r0) * (y - y0) / Math.max(1e-6, y1 - y0); } return 0; }
  function sprinkleMesh(points) {
    const cols = ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ffffff', '#ff9ad0', '#b07ae0'];
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.0045, 0.0013, 0.0013), new THREE.MeshStandardMaterial({roughness: .4}), points.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), col = new THREE.Color();
    points.forEach((pt, i) => { e.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3); q.setFromEuler(e); m4.compose(pt, q, one);
      im.setMatrixAt(i, m4); im.setColorAt(i, col.set(cols[i % cols.length])); });
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; im.castShadow = true;
    return im;
  }
  function addFrosting() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    S.swirlMat = new THREE.MeshStandardMaterial({color: S.frostColor, roughness: .5});
    S.swirls = [];
    S.items.forEach(it => {
      const bb = new THREE.Box3().setFromObject(it.mesh), top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y - 0.005, (bb.min.z + bb.max.z) / 2);
      const m = new THREE.Mesh(swirlGeo(), S.swirlMat); m.castShadow = true; m.rotation.y = Math.random() * 6;
      const parent = it.mesh.parent; parent.worldToLocal(top); m.position.copy(top); parent.add(m); S.swirls.push(m);
    });
    SFX.batter(); renderAll();
  }
  function buildTower() {
    if (S.tower) return; S.tower = true;
    const G = resultGroup(), base = new THREE.Vector3(2.62, TOP, -1.2), sm = new THREE.MeshStandardMaterial({color: '#f4f0ea', roughness: .25, metalness: .2});
    const tiers = [[0.16, 0.0, 6], [0.11, 0.09, 4], [0.06, 0.18, 2]];
    tiers.forEach(([r, y]) => { const d = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.006, 40), sm); d.position.set(base.x, base.y + y + 0.003, base.z); d.castShadow = true; G.add(d); });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 10), sm); pole.position.set(base.x, base.y + 0.1, base.z); G.add(pole);
    let k = 0; const all = S.items.slice();
    tiers.forEach(([r, y, n]) => { for (let i = 0; i < n && k < all.length; i++, k++) { const it = all[k], a = i / n * Math.PI * 2 + 0.3, rr = n > 1 ? r * 0.62 : 0;
      const grpCake = new THREE.Group(); const p = it.mesh.parent, wp = it.mesh.getWorldPosition(new THREE.Vector3());
      const moves = [it.mesh].concat((S.swirls || []).filter(s => s.position.distanceTo(it.mesh.position) < 0.03));
      moves.forEach(o => { const off = o.position.clone().sub(it.mesh.position); o.parent.remove(o); grpCake.add(o); o.position.copy(off); });
      grpCake.position.set(base.x + Math.cos(a) * rr, base.y + y + 0.006, base.z + Math.sin(a) * rr); G.add(grpCake); } });
    S.pan.visible = false; SFX.plop(); renderActions();
  }
  function addFrostSprinkles() {
    if (!S.swirls || S.sprinkled) return; S.sprinkled = true; S.tech.sprinkled = true;
    const pts = [];
    S.swirls.forEach(sw => { for (let i = 0; i < 26; i++) { const y = 0.006 + Math.random() * 0.03, r = swirlR(y) * 1.06, a = Math.random() * 6.283;
      pts.push(new THREE.Vector3(sw.position.x + Math.cos(a) * r, sw.position.y + y, sw.position.z + Math.sin(a) * r)); } });
    S.swirls[0].parent.add(sprinkleMesh(pts)); SFX.sprinkle(); renderActions();
  }

  // ----- cake pops -----
  const MELTS = [['Pink', '#f4a6c0'], ['White', '#f7f3ea'], ['Chocolate', '#4a2a18'], ['Red', '#c8202e'], ['Blue', '#8fc8f0'], ['Oxblood', '#6e1a28']];
  const POP_R = 0.015;
  function popMax() { return Math.max(1, Math.min(16, Math.floor((S.panGrams || 0) / 35))); }
  function popGroup() {
    if (!R.popGroup) { R.popGroup = new THREE.Group(); R.popGroup.position.set(2.84, TOP, -1.17); scene.add(R.popGroup);
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.2), new THREE.MeshStandardMaterial({color: 0xefe2c8, roughness: .9}));
      sheet.rotation.x = -Math.PI / 2; sheet.position.y = 0.001; sheet.receiveShadow = true; R.popGroup.add(sheet); R.popSheet = sheet; }
    return R.popGroup;
  }
  function popActions(add) {
    const P = S.pop;
    if (P.stage === 'crumble') add(grp(null, btn('Crumble the cake', popCrumble, 'primary')));
    else if (P.stage === 'frost') { add(grp('Frosting', btn('+ 1 tbsp', () => { P.frost++; SFX.plop(); renderReadouts(); renderActions(); })));
      add(grp(null, btn('Mix it in', popMix, 'primary', {disabled: !P.frost}))); }
    else if (P.stage === 'roll') {
      add(grp(null, btn('Roll a ball', () => popRoll(), 'primary'), btn('Roll the rest', () => { while (P.balls.length < popMax()) popRoll(true); renderAll(); })));
      add(grp(null, btn(P.chilled ? 'Chilled' : 'Chill 30 min', () => { if (P.chilled) return; P.chilled = true; S.clock += 1800; SFX.door(true); toast('Chilled + firm'); renderActions(); }, P.chilled ? 'on' : ''),
        btn('Insert sticks', popSticks, '', {disabled: !P.balls.length})));
    } else if (P.stage === 'dip') {
      add(grp('Candy melts', MELTS.map(([l, c]) => btn(l, () => { P.melt = c; renderActions(); }, (P.melt || MELTS[0][1]) === c ? 'on' : ''))));
      add(grp(null, btn('Dip them', popDip, 'primary', {disabled: P.dipped}), btn('Sprinkles', popSprinkles, '', {disabled: !P.dipped || P.sprinkled}), btn('Taste', finish)));
    }
  }
  function crumbColor() { return SIM.bakedColor(S.panItem.base, S.panItem.B * 0.35, dough.dark); }
  function popCrumble() {
    const P = S.pop; P.stage = 'frost';
    S.panItem.mesh.visible = false;
    const m = new THREE.Mesh(R.doughGeo, new THREE.MeshStandardMaterial({color: crumbColor(), roughness: .95, bumpMap: TX.lumps(.12), bumpScale: 0.004, map: dough.confetti || TX.mottle()}));
    m.scale.set(0.09, 0.022, 0.09); m.position.y = 0.02; m.castShadow = true; S.pan.userData.fill.add(m); P.crumbs = m;
    SFX.thud(); setTimeout(() => SFX.thud(), 180); renderAll();
  }
  function popMix() {
    const P = S.pop; P.stage = 'roll';
    P.crumbs.material.color.lerp(new THREE.Color('#f6efe2'), clamp(P.frost * 0.05, 0, 0.4)); P.crumbs.material.bumpScale = 0.0025;
    SFX.swish(1); renderAll();
  }
  function popRoll(quiet) {
    const P = S.pop, max = popMax();
    if (P.balls.length >= max) { if (!quiet) toast('Out of cake'); return; }
    const g = popGroup(); const i = P.balls.length, x = -0.09 + (i % 4) * 0.06, z = -0.075 + Math.floor(i / 4) * 0.05;
    const mat = P.crumbs.material.clone(); mat.bumpScale = 0.0015;
    const b = new THREE.Mesh(R.doughGeo, mat); b.scale.setScalar(POP_R); b.position.set(x, POP_R * 0.9, z); b.castShadow = true;
    g.add(b); P.balls.push({mesh: b, x, z});
    P.crumbs.scale.multiplyScalar(Math.pow(1 - 1 / (max + 1 - i), 1 / 3));
    if (!quiet) { SFX.plop(); renderAll(); }
  }
  function popSticks() {
    const P = S.pop, g = popGroup(); P.stage = 'dip'; P.sticks = true;
    R.popSheet.visible = false;
    const block = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.045, 0.2), new THREE.MeshStandardMaterial({color: 0xf4f2ee, roughness: .95}));
    block.position.y = 0.0225; block.castShadow = block.receiveShadow = true; g.add(block);
    const sm = new THREE.MeshStandardMaterial({color: 0xfaf7f0, roughness: .6});
    P.balls.forEach(b => {
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.1, 8), sm); st.position.set(b.x, 0.045 + 0.04, b.z); st.castShadow = true; g.add(st); b.stick = st;
      b.mesh.position.set(b.x, 0.045 + 0.09 + POP_R * 0.7, b.z);
      b.loose = !P.chilled && Math.random() < 0.35;
    });
    SFX.click(); renderAll();
  }
  function popDip() {
    const P = S.pop; P.dipped = true; const melt = P.melt || MELTS[0][1];
    const cm = new THREE.MeshStandardMaterial({color: melt, roughness: .2});
    const sg = new THREE.SphereGeometry(1, 32, 20);
    P.balls.forEach((b, i) => {
      if (b.loose) { P.fell++; b.fallen = true; b.mesh.position.set(b.x + 0.012, 0.045 + POP_R * 0.85, b.z + 0.01); b.mesh.material.color.lerp(new THREE.Color(melt), 0.5); return; }
      b.mesh.geometry = sg; b.mesh.material = cm; b.mesh.scale.setScalar(POP_R * 1.12);
      const drip = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.006, 12), cm); drip.position.set(b.x, b.mesh.position.y - POP_R * 1.12, b.z); drip.rotation.x = Math.PI; popGroup().add(drip);
    });
    SFX.dump(true);
    if (P.fell) toast(P.fell + (P.fell === 1 ? ' fell off the stick' : ' fell off the sticks'), 2200);
    renderAll();
  }
  function popSprinkles() {
    const P = S.pop; if (!P.dipped || P.sprinkled) return; P.sprinkled = true;
    const pts = [];
    P.balls.filter(b => !b.fallen).forEach(b => { for (let i = 0; i < 24; i++) {
      const d = new THREE.Vector3(Math.random() - .5, Math.random() * .9 + .05, Math.random() - .5).normalize();
      pts.push(b.mesh.position.clone().addScaledVector(d, POP_R * 1.16)); } });
    if (pts.length) popGroup().add(sprinkleMesh(pts));
    SFX.sprinkle(); renderActions();
  }
  const CUT_SETS = {
        Classic: [['circle', 'Circle'], ['heart', 'Heart'], ['star', 'Star'], ['flower', 'Flower'], ['unicorn', 'Unicorn'], ['butterfly', 'Butterfly'], ['cat', 'Cat'], ['moon', 'Moon'], ['doily', 'Scallop'], ['handpie', 'Half moon'], ['gift_tag', 'Tag'], ['icecream', 'Ice cream'], ['cupcake', 'Cupcake']],
        Christmas: [['gingerbread', 'Gingerbread'], ['tree', 'Tree'], ['snowflake', 'Snowflake'], ['candycane', 'Candy cane'], ['stocking', 'Stocking'], ['ornament', 'Ornament'], ['snowman', 'Snowman'], ['mitten', 'Mitten'], ['bell', 'Bell'], ['present', 'Present'], ['holly', 'Holly'], ['house', 'House'], ['reindeer', 'Reindeer'], ['angel', 'Angel'], ['mug', 'Cocoa mug']],
        Halloween: [['pumpkin', 'Pumpkin'], ['ghost', 'Ghost'], ['bat', 'Bat'], ['witchhat', 'Witch hat'], ['skull', 'Skull'], ['cauldron', 'Cauldron'], ['candycorn', 'Candy corn'], ['tombstone', 'Tombstone'], ['spiderweb', 'Spiderweb'], ['spider', 'Spider'], ['coffin', 'Coffin'], ['monster', 'Monster'], ['broom', 'Broom'], ['cat', 'Black cat'], ['moon', 'Moon']],
        Thanksgiving: [['turkey', 'Turkey'], ['leaf', 'Leaf'], ['acorn', 'Acorn'], ['pumpkin', 'Pumpkin'], ['pieslice', 'Pie slice'], ['pilgrimhat', 'Pilgrim hat'], ['corn', 'Corn']],
        Easter: [['egg', 'Egg'], ['bunny', 'Bunny'], ['chick', 'Chick'], ['carrot', 'Carrot'], ['tulip', 'Tulip'], ['flower', 'Flower'], ['butterfly', 'Butterfly']],
        'July 4th': [['flag', 'Flag'], ['star', 'Star'], ['firework', 'Firework'], ['rocketpop', 'Rocket pop'], ['tophat', 'Top hat'], ['icecream', 'Ice cream']],
        "Valentine's": [['heart', 'Heart'], ['lips', 'Lips'], ['envelope', 'Love letter'], ['doily', 'Doily'], ['cupcake', 'Cupcake'], ['flower', 'Flower']],
        "St. Patrick's": [['shamrock', 'Shamrock'], ['rainbow', 'Rainbow'], ['horseshoe', 'Horseshoe'], ['cauldron', 'Pot of gold'], ['tophat', 'Hat']],
        Hanukkah: [['dreidel', 'Dreidel'], ['star6', 'Star'], ['circle', 'Gelt'], ['present', 'Present']],
        "New Year's": [['glass', 'Glass'], ['clock', 'Clock'], ['firework', 'Firework'], ['partyhat', 'Party hat'], ['star', 'Star']],
        Birthday: [['bdaycake', 'Cake'], ['balloon', 'Balloon'], ['partyhat', 'Party hat'], ['cupcake', 'Cupcake'], ['present', 'Present'], ['star', 'Star']]};
  // ----- hands-on 3D decorating -----
  const DECO_COLORS = [['White', '#ffffff'], ['Baby pink', '#f8c8d8'], ['Pink', '#f4a6c0'], ['Hot pink', '#e8478a'], ['Red', '#d6303a'], ['Oxblood', '#7a1f2e'],
    ['Peach', '#f8c0a0'], ['Orange', '#f08a30'], ['Yellow', '#f6d24a'], ['Mint', '#a8e6c8'], ['Green', '#2e8b57'], ['Teal', '#2aa0a0'],
    ['Sky', '#bfe3f8'], ['Blue', '#4a8ad8'], ['Lavender', '#cdb4f0'], ['Purple', '#8a4ad0'], ['Slime', '#8fd13a'], ['Brown', '#8a5a3a'], ['Chocolate', '#5b3420'],
    ['Gray', '#9a9498'], ['Black', '#2b1d22'], ['Gold', '#d4a838'], ['Silver', '#c8ccd2']];
  const METALLIC = {'#d4a838': 1, '#c8ccd2': 1};
  const decoMat = (c, rough = .35) => new THREE.MeshStandardMaterial({color: c, roughness: METALLIC[c] ? .22 : rough, metalness: METALLIC[c] ? .85 : 0});
  const SPR_SETS = {rainbow: ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ffffff', '#ff9ad0', '#b07ae0'], christmas: ['#d6303a', '#2e8b57', '#ffffff', '#d6303a', '#2e8b57'],
    pastel: ['#f8c8d8', '#bfe3f8', '#a8e6c8', '#fbe7a0', '#cdb4f0'], chocolate: ['#3a2014', '#5b3420', '#2a170c'], spooky: ['#1a1214', '#7a1f2e', '#8a4ad0', '#f08a30', '#8fd13a'], candycorn: ['#ffffff', '#f6d24a', '#f08a30'], usa: ['#d6303a', '#ffffff', '#2a4fa8'], fall: ['#b5651d', '#f08a30', '#d6a238', '#7a1f2e'], lucky: ['#2e8b57', '#8fd13a', '#ffffff', '#d4a838'], valentine: ['#e8478a', '#f4a6c0', '#d6303a', '#ffffff'], hanukkah: ['#2a4fa8', '#bfe3f8', '#ffffff', '#c8ccd2'],
    gold: ['#d4a838', '#f0d070', '#ffffff'], emo: ['#141014', '#7a1f2e', '#f4a6c0', '#ffffff'], unicorn: ['#f8c8d8', '#cdb4f0', '#bfe3f8', '#a8e6c8', '#fbe7a0', '#ffffff']};
  const SPR_SHAPES = {jimmies: () => new THREE.BoxGeometry(0.0045, 0.0013, 0.0013), nonpareils: () => new THREE.SphereGeometry(0.0008, 6, 4), sanding: () => new THREE.BoxGeometry(0.0009, 0.0009, 0.0009),
    confetti: () => new THREE.CylinderGeometry(0.0016, 0.0016, 0.0005, 10)};
  const _sprGeo = {}; const sprGeo = k => _sprGeo[k] || (_sprGeo[k] = SPR_SHAPES[k]());
  const shapeGeo = (() => { const c = {}; return k => { if (c[k]) return c[k]; const sh = new THREE.Shape();
    if (k === 'star') { for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.4 : 1; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); } }
    else if (k === 'heart') { sh.moveTo(0, -1); sh.bezierCurveTo(-.3, -.7, -1.1, -.2, -1, .4); sh.bezierCurveTo(-.9, 1, -.2, 1, 0, .45); sh.bezierCurveTo(.2, 1, .9, 1, 1, .4); sh.bezierCurveTo(1.1, -.2, .3, -.7, 0, -1); }
    else if (k === 'bat') { const h = [[0, .35], [.15, .6], [.25, .3], [.6, .55], [1.1, .6], [.95, .1], [.75, .2], [.6, -.15], [.35, 0], [.15, -.45], [0, -.6]]; const pts = h.concat(h.slice(1, -1).reverse().map(([x, y]) => [-x, y])); sh.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(([x, y]) => sh.lineTo(x, y)); }
    else if (k === 'pumpkin') { for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2, r = .8 + .14 * Math.sqrt(Math.abs(Math.sin((a - Math.PI / 2) * 3))); i ? sh.lineTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * .9) : sh.moveTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * .9); } }
    else if (k === 'flower') { for (let i = 0; i < 60; i++) { const a = i / 60 * Math.PI * 2, r = .5 + .5 * Math.abs(Math.cos(a * 2.5)); i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); } }
    else if (k === 'moon') { const d = Math.PI / 180; sh.absarc(0, 0, 1, 57.8 * d, 302.2 * d, false); sh.absarc(0.45, 0, 0.85, -84.4 * d, -275.6 * d, true); }
    else if (k === 'bow') { const pts = [[-.15, .22], [-1, .7], [-.85, 0], [-1, -.7], [-.15, -.22], [.15, -.22], [1, -.7], [.85, 0], [1, .7], [.15, .22]]; sh.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(([x, y]) => sh.lineTo(x, y)); }
    else if (k === 'leaf') { sh.moveTo(0, -1); sh.quadraticCurveTo(.95, 0, 0, 1); sh.quadraticCurveTo(-.95, 0, 0, -1); }
    else if (k === 'snowflake') { for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, r = i % 2 ? 0.3 : 1; i ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); } }
    const g = new THREE.ExtrudeGeometry(sh, {depth: 0.35, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 2}); g.rotateX(-Math.PI / 2); g.scale(0.0035, 0.0035, 0.0035); return c[k] = g; }; })();

  const SPR_COLS = ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ffffff', '#ff9ad0', '#b07ae0'];
  const BEAD_GEO = new THREE.SphereGeometry(1, 8, 6), SPR_GEO = new THREE.BoxGeometry(0.0045, 0.0013, 0.0013);
  const UP = new THREE.Vector3(0, 1, 0), dray = new THREE.Raycaster();
  function decoGroup() { if (!R.decoGroup) { R.decoGroup = new THREE.Group(); scene.add(R.decoGroup); } return R.decoGroup; }
  function enterDeco() {
    const targets = [];
    S.items.forEach(i => { if (i.mesh.visible) i.mesh.traverse(o => { if (o.isMesh && o.visible) targets.push(o); }); });
    (S.swirls || []).forEach(m => targets.push(m));
    if (R.popGroup) R.popGroup.traverse(o => { if (o.isMesh && !o.isInstancedMesh) targets.push(o); });
    if (R.resultGroup) R.resultGroup.traverse(o => { if (o.isMesh) targets.push(o); });
    R.trayItems.children.forEach(o => { if (o.isMesh && !targets.includes(o)) targets.push(o); });
    if (R.decoGroup) R.decoGroup.children.forEach(o => { if (o.userData.decoTarget) targets.push(o); });
    if (!targets.length) { toast('Nothing to decorate'); return; }
    const box = new THREE.Box3(); targets.forEach(t => box.expandByObject(t));
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    S.deco = Object.assign(S.deco || {tool: 'icing', color: '#ffffff', tip: 'thick', history: [], zoom: 1}, {targets, center: c, span: Math.max(size.x, size.z), allC: c.clone(), allSpan: Math.max(size.x, size.z), focus: -1, picking: false});
    S.phaseBefore = S.phase; S.phase = 'decorate';
    $('results').classList.add('hidden'); $('btnBackRes').classList.add('hidden');
    decoView(); renderAll();
  }
  function decoView() {
    const D = S.deco, d = (D.focus >= 0 ? Math.max(0.06, D.span * 1.4) : Math.max(0.22, D.span * 0.9)) * D.zoom;
    const tgt = D.center.clone(); if (D.focus >= 0) tgt.z += d * 0.42; // keep the cookie above the tool panel
    K.views.deco = {pos: tgt.clone().add(new THREE.Vector3(0, d * 1.05, d * 0.75)), tgt};
    goView('deco');
  }
  function decoActions(add) {
    const D = S.deco;
    add(grp('Tool', [['icing', 'Icing'], ['fill', 'Fill'], ['flood', 'Flood'], ['dots', 'Dots'], ['sprinkles', 'Sprinkles'], ['pearls', 'Pearls'], ['candies', 'Candies'], ['stars', 'Stars'], ['hearts', 'Hearts'], ['flowers', 'Flowers'], ['moons', 'Moons'], ['bows', 'Bows'], ['leaves', 'Leaves'], ['flakes', 'Snowflakes'], ['eyes', 'Candy eyes'], ['bats', 'Bats'], ['pumpkins', 'Pumpkins'], ['swirl', 'Frosting swirl'], ['rosette', 'Rosette']].map(([k, l]) => btn(l, () => { D.tool = k; renderActions(); }, D.tool === k ? 'on' : ''))));
    D.tip = D.tip || 'thick'; D.sprSet = D.sprSet || 'rainbow'; D.sprShape = D.sprShape || 'jimmies';
    if (['stars', 'hearts', 'flakes', 'flowers', 'moons', 'bows', 'leaves'].includes(D.tool)) { D.size = D.size || 'med'; add(grp('Size', [['small', 'Small'], ['med', 'Medium'], ['big', 'Big']].map(([k, l]) => btn(l, () => { D.size = k; renderActions(); }, D.size === k ? 'on' : '')))); }
    if (D.tool === 'icing') add(grp('Tip', [['fine', 'Fine'], ['thin', 'Thin'], ['thick', 'Thick'], ['big', 'Big']].map(([k, l]) => btn(l, () => { D.tip = k; renderActions(); }, D.tip === k ? 'on' : ''))));
    if (D.tool === 'sprinkles') { add(grp('Kind', [['jimmies', 'Jimmies'], ['nonpareils', 'Nonpareils'], ['sanding', 'Sanding sugar'], ['confetti', 'Confetti']].map(([k, l]) => btn(l, () => { D.sprShape = k; renderActions(); }, D.sprShape === k ? 'on' : ''))));
      add(grp('Mix', [['rainbow', 'Rainbow'], ['christmas', 'Christmas'], ['pastel', 'Pastel'], ['chocolate', 'Chocolate'], ['gold', 'Gold'], ['emo', 'Emo'], ['unicorn', 'Unicorn'], ['spooky', 'Spooky'], ['candycorn', 'Candy corn'], ['fall', 'Fall'], ['valentine', 'Valentine'], ['lucky', 'Lucky'], ['usa', 'Red white blue'], ['hanukkah', 'Hanukkah']].map(([k, l]) => btn(l, () => { D.sprSet = k; renderActions(); }, D.sprSet === k ? 'on' : '')))); }
    if (D.tool !== 'sprinkles' && D.tool !== 'candies') add(grp('Color', DECO_COLORS.map(([l, c]) => { const b = btn('', () => { D.color = c; renderActions(); }, 'sw' + (D.color === c ? ' on' : '')); b.title = l; b.style.background = METALLIC[c] ? `linear-gradient(135deg, ${c}, #fff8, ${c})` : c; return b; })));
    const many = focusList().length > 1;
    add(grp('Zoom', btn('Closer', () => { D.zoom = Math.max(0.35, D.zoom * 0.75); decoView(); }), btn('Wider', () => { D.zoom = Math.min(2, D.zoom / 0.75); decoView(); }),
      many ? btn('Pick one', () => { D.picking = !D.picking; renderActions(); }, D.picking ? 'on' : '') : null,
      many && D.focus >= 0 ? btn('Prev', () => focusItem(D.focus - 1)) : null, many && D.focus >= 0 ? btn('Next', () => focusItem(D.focus + 1)) : null,
      D.focus >= 0 ? btn('Whole tray', wholeTray) : null));
    if (S.together) add(grp('Room ' + MP.code + '  ·  ' + MP.count + (MP.count === 1 ? ' player' : ' players')));
    add(grp(null, btn('Undo', decoUndo, '', {disabled: !D.history.length}), btn('Start over', () => { if (applyClear(D)) mpOp({t: 'clr'}); renderActions(); }, '', {disabled: !D.history.length}), btn('Save picture', decoPicture), S.together ? btn('Leave', () => { mpLeave(); toMenu(); }, 'primary') : btn('Done', decoDone, 'primary')));
  }
  function decoHit(e) {
    dray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    const h = dray.intersectObjects(S.deco.targets, false)[0]; if (!h) return null;
    const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : UP.clone();
    if (n.dot(dray.ray.direction) > 0) n.negate();
    return {p: h.point, n, obj: h.object};
  }
  function focusList() { return S.items.filter(it => it.mesh && it.mesh.visible && it.mesh.parent); }
  function focusItem(i) {
    const D = S.deco, L = focusList(); if (!L.length) return;
    D.focus = (i + L.length) % L.length; D.picking = false;
    const b = new THREE.Box3().setFromObject(L[D.focus].mesh), sz = b.getSize(new THREE.Vector3());
    D.center = b.getCenter(new THREE.Vector3()); D.span = Math.max(sz.x, sz.z); D.zoom = 1; decoView(); renderActions();
  }
  function wholeTray() { const D = S.deco; D.focus = -1; D.picking = false; D.center = D.allC.clone(); D.span = D.allSpan; D.zoom = 1; decoView(); renderActions(); }
  function pickAt(e) {
    dray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
    const L = focusList(), h = dray.intersectObjects(L.map(it => it.mesh), true)[0]; if (!h) return;
    let o = h.object; while (o && !L.some(it => it.mesh === o)) o = o.parent;
    const i = L.findIndex(it => it.mesh === o); if (i >= 0) focusItem(i);
  }
  const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  function newStroke(C, kind) {
    const cap = 1500, shiny = C.sprShape === 'sanding';
    const im = kind === 'icing' ? new THREE.InstancedMesh(BEAD_GEO, decoMat(C.color, C.tool === 'flood' ? .18 : .35), cap)
      : new THREE.InstancedMesh(sprGeo(C.sprShape || 'jimmies'), new THREE.MeshStandardMaterial({roughness: shiny ? .15 : .4, metalness: shiny ? .35 : 0}), cap);
    im.count = 0; im.castShadow = true; im.frustumCulled = false; decoGroup().add(im); C.history.push(im);
    C.stroke = {im, kind, n: 0, cap, last: null}; return C.stroke;
  }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _sc = new THREE.Vector3(), _col = new THREE.Color();
  function addBead(C, st, p, n, r) {
    if (st.n >= st.cap) { const last = st.last; st = newStroke(C, 'icing'); st.last = last; }
    _q.setFromUnitVectors(UP, n); _sc.set(r, r * (C.tool === 'flood' ? 0.22 : 0.75), r);
    _m4.compose(p.clone().addScaledVector(n, r * 0.4), _q, _sc); st.im.setMatrixAt(st.n++, _m4); st.im.count = st.n; st.im.instanceMatrix.needsUpdate = true;
    return st;
  }
  function addSprinkles(C, st, p, n) {
    const t1 = new THREE.Vector3().crossVectors(n, Math.abs(n.y) > .9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), t2 = new THREE.Vector3().crossVectors(n, t1);
    const rnd = C.rng;
    for (let i = 0; i < 4; i++) {
      if (st.n >= st.cap) st = newStroke(C, 'sprinkles');
      const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * 0.007, set = SPR_SETS[C.sprSet] || SPR_COLS;
      const q = p.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr).addScaledVector(n, 0.0012);
      _q.setFromUnitVectors(UP, n); _q2.setFromAxisAngle(UP, rnd() * 6.283); _q.multiply(_q2);
      _m4.compose(q, _q, _sc.set(1, 1, 1)); st.im.setMatrixAt(st.n, _m4); st.im.setColorAt(st.n, _col.set(set[(rnd() * set.length) | 0])); st.n++;
    }
    st.im.count = st.n; st.im.instanceMatrix.needsUpdate = true; if (st.im.instanceColor) st.im.instanceColor.needsUpdate = true;
    return st;
  }
  // one tap = smooth glossy icing over the whole cutout cookie
  function fillLayer(hit, color) {
    let best = null, bd = 1e9; const v = new THREE.Vector3();
    S.items.forEach(it => { if (!it.mesh || !it.mesh.parent) return; it.mesh.getWorldPosition(v); const d = Math.hypot(v.x - hit.p.x, v.z - hit.p.z); if (d < bd) { bd = d; best = it; } });
    if (!best || best.kind !== 'cutout' || !best.info || bd > (best.rad || 0.05) * 1.3) return null;
    const t = best.thick / 10, g = new THREE.ExtrudeGeometry(best.info.shape, {depth: 0.05, bevelEnabled: true, bevelThickness: 0.07, bevelSize: 0.06, bevelSegments: 4, curveSegments: 24});
    g.computeBoundingBox(); const c = g.boundingBox.getCenter(new THREE.Vector3());
    g.translate(-c.x, -c.y, 0); g.scale(0.9, 0.9, 1); g.translate(c.x, c.y, 0);
    g.rotateX(-Math.PI / 2); g.scale(0.01, 0.01, 0.01);
    const m = new THREE.Mesh(g, decoMat(color, .16)); m.position.y = t * 0.01 + 0.0002; m.castShadow = true; m.userData.decoTarget = true;
    best.mesh.add(m); return m;
  }
  function applyClear(C) { let n = 0; while (applyUndo(C)) n++; return n; }
  function decoPicture() {
    $('hud').classList.add('hidden');
    requestAnimationFrame(() => { renderer.render(scene, camera);
      const a = document.createElement('a'); a.download = 'my-cookies.png'; a.href = renderer.domElement.toDataURL('image/png'); a.click();
      $('hud').classList.remove('hidden'); });
  }
  function applyDown(C, hit) {
    const rnd = C.rng, T = S.deco.targets, loud = C === S.deco;
    const place = (m, lift) => { m.position.copy(hit.p).addScaledVector(hit.n, lift); m.quaternion.setFromUnitVectors(UP, hit.n); m.rotateY(rnd() * 6.28); m.castShadow = true; decoGroup().add(m); C.history.push(m); if (loud) { SFX.click(); renderActions(); } };
    if (C.tool === 'pearls') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0026, 14, 10), new THREE.MeshPhysicalMaterial({color: C.color, roughness: .12, metalness: METALLIC[C.color] ? .9 : .25, clearcoat: 1})); place(m, 0.0016); return; }
    if (C.tool === 'dots') { const m = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 14, 8), decoMat(C.color, .3)); m.scale.y = 0.35; place(m, 0.0006); return; }
    if (C.tool === 'candies') { const cs = ['#d8262e', '#1f5fbf', '#2e9a3e', '#f2c41a', '#e8701a', '#5a3018'], m = new THREE.Mesh(new THREE.SphereGeometry(0.0056, 14, 8), new THREE.MeshPhysicalMaterial({color: cs[(rnd() * cs.length) | 0], roughness: .2, clearcoat: 1})); m.scale.y = 0.45; place(m, 0.0018); return; }
    if (C.tool === 'eyes') { const sz = 0.0028 + rnd() * 0.0018, m = new THREE.Mesh(new THREE.SphereGeometry(sz, 16, 10), new THREE.MeshPhysicalMaterial({color: '#fbf8f2', roughness: .25, clearcoat: .8}));
      m.scale.y = 0.45; const pu = new THREE.Mesh(new THREE.SphereGeometry(sz * 0.5, 12, 8), new THREE.MeshPhysicalMaterial({color: '#141014', roughness: .15, clearcoat: 1})); pu.position.set(sz * 0.32, sz * 0.62, 0); pu.scale.y = 0.4; m.add(pu); place(m, 0.0012); return; }
    if (C.tool === 'bats' || C.tool === 'pumpkins') { const m = new THREE.Mesh(shapeGeo(C.tool === 'bats' ? 'bat' : 'pumpkin'), decoMat(C.tool === 'pumpkins' && C.color === '#ffffff' ? '#f08a30' : C.color, .3)); place(m, 0.0004); return; }
    const SHP = {stars: 'star', hearts: 'heart', flakes: 'snowflake', flowers: 'flower', moons: 'moon', bows: 'bow', leaves: 'leaf'};
    if (SHP[C.tool]) { const m = new THREE.Mesh(shapeGeo(SHP[C.tool]), decoMat(C.color, .3)); m.scale.setScalar(C.size === 'big' ? 2.2 : C.size === 'med' ? 1.5 : 1); place(m, 0.0004); return; }
    if (C.tool === 'fill') { const m = fillLayer(hit, C.color); if (m) { C.history.push(m); T.push(m); if (loud) { SFX.batter(); renderActions(); } } else if (loud) toast('Fill works on cutout cookies'); return; }
    if (C.tool === 'rosette') { const pts = []; for (let k = 0; k <= 70; k++) { const t = k / 70, a = t * Math.PI * 4.5, r = 0.0075 * (1 - t * 0.75); pts.push(new THREE.Vector3(Math.cos(a) * r, t * 0.006, Math.sin(a) * r)); }
      const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 140, 0.0022, 8, false), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.sin(i * 0.9) * 0.0003); g.computeVertexNormals();
      const m = new THREE.Mesh(g, decoMat(C.color, .45)); m.userData.decoTarget = true; T.push(m); place(m, 0.0004); return; }
    if (C.tool === 'swirl') {
      const m = new THREE.Mesh(swirlGeo(), new THREE.MeshStandardMaterial({color: C.color, roughness: .5}));
      const big = S.method === 'muffin' || S.method === 'pan' || S.method === 'loaf';
      m.scale.setScalar(big ? 1 : 0.62); m.position.copy(hit.p).y -= 0.002; m.rotation.y = rnd() * 6; m.castShadow = true; m.userData.decoTarget = true;
      decoGroup().add(m); C.history.push(m); T.push(m); if (loud) { SFX.batter(); renderActions(); } return;
    }
    const st = newStroke(C, C.tool === 'flood' ? 'icing' : C.tool);
    if (C.tool === 'icing' || C.tool === 'flood') { st.last = {p: hit.p.clone(), n: hit.n.clone()}; C.stroke = addBead(C, st, hit.p, hit.n, beadR(C)); }
    else { C.stroke = addSprinkles(C, st, hit.p, hit.n); C.sprT = performance.now(); if (loud) SFX.sprinkle(); }
    if (loud) renderActions();
  }
  // returns true when the move changed something (so it is worth sending to the room)
  function applyMove(C, hit) {
    if (!C.stroke) return false;
    const loud = C === S.deco;
    if (!hit) return false;
    if (C.stroke.kind === 'icing') {
      const r = beadR(C), sp = r * (C.tool === 'flood' ? 0.45 : 0.7);
      let st = C.stroke;
      if (!st.last) { st.last = {p: hit.p.clone(), n: hit.n.clone()}; C.stroke = addBead(C, st, hit.p, hit.n, r); return true; }
      const dist = st.last.p.distanceTo(hit.p); if (dist < sp) return false;
      if (dist > 0.02) { st.last = {p: hit.p.clone(), n: hit.n.clone()}; C.stroke = addBead(C, st, hit.p, hit.n, r); return true; }
      const steps = Math.min(200, Math.floor(dist / sp)), from = st.last;
      for (let i = 1; i <= steps; i++) { const t = i / steps; st = addBead(C, st, from.p.clone().lerp(hit.p, t), from.n.clone().lerp(hit.n, t).normalize(), r); }
      st.last = {p: hit.p.clone(), n: hit.n.clone()}; C.stroke = st; return true;
    }
    if (loud) { const now = performance.now(); if (now - (C.sprT || 0) < 30) return false; C.sprT = now; SFX.sprinkle(); }
    C.stroke = addSprinkles(C, C.stroke, hit.p, hit.n); return true;
  }
  function applyUndo(C) {
    const o = C.history.pop(); if (!o) return false;
    if (o.parent) o.parent.remove(o); const T = S.deco.targets, i = T.indexOf(o); if (i >= 0) T.splice(i, 1); return true;
  }
  function beadR(C) { return C.tool === 'flood' ? 0.0075 : C.tip === 'fine' ? 0.0013 : C.tip === 'thin' ? 0.002 : C.tip === 'big' ? 0.0052 : 0.0033; }
  const snapHit = h => MP.on && h ? deHit(serHit(h)) : h;
  function decoDown(e) {
    const D = S.deco; D.stroke = null;
    if (D.picking) { pickAt(e); return; }
    const hit = snapHit(decoHit(e)); D.down = true; if (!hit) return;
    const seed = (Math.random() * 2147483647) | 0; D.rng = mulberry(seed);
    applyDown(D, hit);
    mpOp({t: 'd', s: {tool: D.tool, color: D.color, tip: D.tip, sprSet: D.sprSet, sprShape: D.sprShape, size: D.size}, h: serHit(hit), seed});
  }
  function decoMove(e) {
    const D = S.deco; if (!D.down || !D.stroke) return;
    const hit = snapHit(decoHit(e));
    if (applyMove(D, hit)) mpOp({t: 'm', h: serHit(hit)});
  }
  function decoUp() { if (S && S.deco) { if (S.deco.down) mpOp({t: 'up'}); S.deco.down = false; S.deco.stroke = null; } }
  function decoUndo() { if (applyUndo(S.deco)) mpOp({t: 'u'}); renderActions(); }

  // ----- decorate together (live rooms) -----
  const MP_URL = 'https://ejxfdvzsgezwjkauszox.supabase.co';
  const MP_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVqeGZkdnpzZ2V6d2prYXVzem94Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIzMTAzMzYsImV4cCI6MjEwNzg4NjMzNn0.pyx7B9Uz3Tk92YDhuWUTIjnzNGlPrZ1j6gidoz5wzUQ';
  const MP = {on: false, id: Math.random().toString(36).slice(2, 10), host: false, code: '', set: 'Classic', log: [], peers: {}, seen: {}, q: [], n: 0, ch: null, count: 1, synced: false};
  const PEER_COLS = ['#ff6b9a', '#6ab8ff', '#8fd13a', '#f6d24a', '#b07ae0', '#f08a30'];
  let sbClient = null;
  function loadSB() {
    if (sbClient) return Promise.resolve(sbClient);
    return new Promise((ok, no) => { const sc = document.createElement('script'); sc.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js';
      sc.onload = () => { sbClient = window.supabase.createClient(MP_URL, MP_KEY); ok(sbClient); }; sc.onerror = no; document.head.appendChild(sc); });
  }
  const r4 = v => Math.round(v * 1e4) / 1e4;
  function serHit(h) { return h ? [r4(h.p.x), r4(h.p.y), r4(h.p.z), r4(h.n.x), r4(h.n.y), r4(h.n.z)] : null; }
  function deHit(a) { return a ? {p: new THREE.Vector3(a[0], a[1], a[2]), n: new THREE.Vector3(a[3], a[4], a[5]).normalize()} : null; }
  function peerCtx(from) {
    let c = MP.peers[from];
    if (!c) { const col = PEER_COLS[Object.keys(MP.peers).length % PEER_COLS.length];
      const mk = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 12, 8), new THREE.MeshBasicMaterial({color: col})); mk.visible = false; decoGroup().add(mk);
      c = MP.peers[from] = {history: [], stroke: null, marker: mk, rng: Math.random, tool: 'icing', color: '#ffffff', tip: 'thin'}; }
    return c;
  }
  function applyOp(from, op) {
    if (from === MP.id || !S || !S.deco) return;
    const C = peerCtx(from), h = op.h ? deHit(op.h) : null;
    if (h) { C.marker.position.copy(h.p).addScaledVector(h.n, 0.006); C.marker.visible = true; }
    if (op.t === 'd') { Object.assign(C, op.s); C.rng = mulberry(op.seed); C.stroke = null; if (h) applyDown(C, h); }
    else if (op.t === 'm') applyMove(C, h);
    else if (op.t === 'up') C.stroke = null;
    else if (op.t === 'u') { applyUndo(C); }
    else if (op.t === 'clr') applyClear(C);
  }
  function takeBatch(p) {
    if ((MP.seen[p.from] || 0) >= p.n) return;
    MP.seen[p.from] = p.n;
    p.ops.forEach(op => { MP.log.push([p.from, p.n, op]); applyOp(p.from, op); });
  }
  function mpOp(op) { if (!MP.on) return; MP.q.push(op); if (!MP.ft) MP.ft = setTimeout(mpFlush, 60); }
  function mpFlush() {
    MP.ft = null; if (!MP.on || !MP.ch || !MP.q.length) return;
    const ops = MP.q, n = ++MP.n; MP.q = [];
    ops.forEach(op => MP.log.push([MP.id, n, op])); MP.seen[MP.id] = n;
    MP.ch.send({type: 'broadcast', event: 'ops', payload: {from: MP.id, n, ops}});
  }
  function sendState(to) {
    const L = MP.log, per = 1000, parts = Math.max(1, Math.ceil(L.length / per));
    for (let i = 0; i < parts; i++) MP.ch.send({type: 'broadcast', event: 'state', payload: {to, set: MP.set, i, parts, log: L.slice(i * per, (i + 1) * per)}});
  }
  function buildTogetherTray(set) {
    const rec = RECIPES.find(r => r.id === 'sugar') || RECIPES.find(r => r.method === 'cutout');
    resetWorld(); S = newSession(rec, false); S.method = 'cutout'; S.together = true; S.phase = 'done';
    $('title').classList.add('hidden'); $('together').classList.add('hidden'); $('results').classList.add('hidden'); $('btnBackRes').classList.add('hidden');
    $('hud').classList.remove('hidden'); $('recipeCard').classList.add('hidden');
    R.tray.visible = true;
    const d = {color: new THREE.Color('#f1dcb2'), bump: TX.lumps(.07, 1), marble: null};
    const shapes = (CUT_SETS[set] || CUT_SETS.Classic).map(x => x[0]);
    for (let i = 0; i < 12; i++) {
      const it = SIM.makeCutout(shapes[i % shapes.length], 6, d, false);
      it.maxTi = 172; it.B = 0.35; it.spreadMax = 0; it.puff = 0.06;
      const [x, z] = SLOTS12[i]; it.mesh.position.set(x, 0, z); it.mesh.rotation.y = 0;
      R.trayItems.add(it.mesh); S.items.push(it); SIM.visual(it, null, false);
    }
    MP.peers = {};
    enterDeco();
  }
  async function mpConnect(code, host, set) {
    let sb; try { sb = await loadSB(); } catch (e) { toast('Could not connect'); if (host) MP.on = false; return; }
    Object.assign(MP, {on: true, host, code, set: set || 'Classic', log: [], seen: {}, q: [], n: 0, count: 1, synced: host, parts: null, pending: []});
    const ch = MP.ch = sb.channel('bakehouse-deco-' + code, {config: {broadcast: {self: false}, presence: {key: MP.id}}});
    ch.on('broadcast', {event: 'ops'}, ({payload}) => { if (!MP.synced) MP.pending.push(payload); else takeBatch(payload); });
    ch.on('broadcast', {event: 'hello'}, ({payload}) => { if (MP.host && MP.synced) { mpFlush(); sendState(payload.from); } });
    ch.on('broadcast', {event: 'state'}, ({payload: p}) => {
      if (MP.synced || p.to !== MP.id) return;
      if (!MP.parts) MP.parts = new Array(p.parts);
      MP.parts[p.i] = p.log; MP.set = p.set;
      if (MP.parts.filter(Boolean).length < p.parts) return;
      clearTimeout(MP.wait); buildTogetherTray(p.set);
      MP.parts.flat().forEach(([from, n, op]) => { MP.log.push([from, n, op]); MP.seen[from] = Math.max(MP.seen[from] || 0, n); applyOp(from, op); });
      Object.values(MP.peers).forEach(c => c.stroke = null);
      MP.synced = true; MP.parts = null;
      MP.pending.forEach(takeBatch); MP.pending = [];
      renderActions();
    });
    ch.on('presence', {event: 'sync'}, () => { MP.count = Math.max(1, Object.keys(ch.presenceState()).length); if (S && S.together && S.phase === 'decorate') renderActions(); });
    ch.subscribe(st => {
      if (st === 'SUBSCRIBED') {
        ch.track({at: Date.now()});
        if (!host) { ch.send({type: 'broadcast', event: 'hello', payload: {from: MP.id}});
          MP.wait = setTimeout(() => { if (!MP.synced) { toast('Room not found'); mpLeave(); } }, 8000); }
      } else if ((st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') && !MP.synced) { toast('Could not connect'); mpLeave(); }
    });
  }
  function mpLeave() {
    clearTimeout(MP.wait); if (MP.ft) { clearTimeout(MP.ft); MP.ft = null; }
    if (MP.ch && sbClient) sbClient.removeChannel(MP.ch);
    MP.ch = null; MP.on = false; MP.synced = false; MP.peers = {};
  }
  const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let togSet = 'Classic';
  function buildTogether() {
    const row = $('togSets'); row.innerHTML = '';
    Object.keys(CUT_SETS).forEach(k => { const b = document.createElement('button'); b.className = 'chip' + (togSet === k ? ' on' : ''); b.textContent = k;
      b.onclick = () => { togSet = k; SFX.click(); buildTogether(); }; row.appendChild(b); });
  }
  $('btnTogether').onclick = () => { SFX.click(); $('title').classList.add('hidden'); $('together').classList.remove('hidden'); buildTogether(); };
  $('togBack').onclick = () => { SFX.click(); $('together').classList.add('hidden'); $('title').classList.remove('hidden'); };
  $('togMake').onclick = () => {
    SFX.click(); let code = ''; for (let i = 0; i < 4; i++) code += CODE_CH[(Math.random() * CODE_CH.length) | 0];
    MP.code = code; MP.on = true; buildTogetherTray(togSet); mpConnect(code, true, togSet);
  };
  $('togJoin').onclick = () => {
    const code = $('togCode').value.trim().toUpperCase(); if (code.length !== 4) { toast('Type the 4-letter code'); return; }
    SFX.click(); MP.code = code; toast('Joining ' + code); mpConnect(code, false);
  };
  $('togCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('togJoin').click(); });

  function decoDone() {
    const D = S.deco;
    S.decorated = S.decorated || D.history.length > 0;
    S.phase = 'done';
    const res = SIM.judge({recipe: S.recipe, free: S.free, method: S.method, grams: S.grams, tech: S.tech, items: S.items, decorated: S.decorated});
    S.result = res; if (!S.free) saveBest(S.recipe.id, res.stars);
    goView(S.method === 'griddle' ? 'rack' : 'rack'); renderAll(); showResults();
  }

  // ----- cut a slice (results) -----
  function sliceKind() {
    if (!S || !S.items.length || S.recipe.after === 'cakepop') return null;
    if (S.method === 'loaf' || (S.method === 'pan' && S.recipe.pan === 'loaf')) return 'loaf';
    if (S.method === 'pan' && (S.recipe.pan === 'round' || S.recipe.pan === 'springform')) return 'round';
    if (S.method === 'pan' && S.recipe.pan === 'square') return 'square';
    return null;
  }
  function resultGroup() { if (!R.resultGroup) { R.resultGroup = new THREE.Group(); scene.add(R.resultGroup); } return R.resultGroup; }
  function crumbMat(it, scale) {
    const base = it.base.clone(); const c = dough.dark ? base.multiplyScalar(0.9) : SIM.bakedColor(base, it.B * 0.1, false).lerp(new THREE.Color(1, 1, 1), 0.08);
    if (S.recipe.cheesecake) { const c2 = TX.cv(64, 256), g2 = c2.getContext('2d'); g2.fillStyle = '#f6eedc'; g2.fillRect(0, 0, 64, 256); g2.fillStyle = '#b07a45'; g2.fillRect(0, 205, 64, 51);
      return new THREE.MeshStandardMaterial({map: TX.tex(c2), roughness: .6, side: THREE.DoubleSide}); }
    const t = (dough.confetti || TX.crumb()).clone(); t.repeat.set(scale, scale); t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({color: c, roughness: .9, map: t, side: THREE.DoubleSide});
  }
  function cutSlice() {
    const kind = sliceKind(); if (!kind || S.sliced) return; S.sliced = true;
    const it = S.items[0], target = it.mesh;
    const b = new THREE.Box3().setFromObject(target), c = b.getCenter(new THREE.Vector3());
    const crustCol = (target.userData.crust ? target.userData.crust.material : target.material).color.clone();
    const crust = new THREE.MeshStandardMaterial({color: crustCol, roughness: .65, map: TX.mottle()});
    if (kind !== 'square') S.pan.children.forEach(ch => { if (ch !== S.pan.userData.fill) ch.visible = false; });
    if (S.topCrust) S.topCrust.visible = false;
    const G = resultGroup();
    if (kind === 'loaf') {
      const len = b.max.x - b.min.x, w = (b.max.z - b.min.z) * 0.96, tot = (b.max.y - b.min.y) * 0.97, bodyH = tot * 0.6;
      const sh = new THREE.Shape(); sh.moveTo(-w / 2, 0); sh.lineTo(w / 2, 0); sh.lineTo(w / 2, bodyH);
      sh.quadraticCurveTo(w / 2 * 0.98, tot * 1.05, 0, tot); sh.quadraticCurveTo(-w / 2 * 0.98, tot * 1.05, -w / 2, bodyH); sh.closePath();
      target.scale.x *= 0.86; target.position.x -= len * 0.07;
      const endX = b.min.x + len * 0.86;
      const face = new THREE.Mesh(new THREE.ShapeGeometry(sh), crumbMat(it, 9)); face.rotation.y = Math.PI / 2; face.position.set(endX + 0.0006, b.min.y, c.z); G.add(face);
      const sg = new THREE.ExtrudeGeometry(sh, {depth: 0.014, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.0015, bevelSegments: 2});
      const slice = new THREE.Mesh(sg, [crumbMat(it, 9), crust]); slice.rotation.x = -Math.PI / 2; slice.rotation.z = 0.25;
      slice.position.set(c.x + len * 0.38, b.min.y + 0.002, b.max.z + tot * 0.75); slice.castShadow = true; G.add(slice);
    } else if (kind === 'round') {
      target.visible = false;
      const r = (b.max.x - b.min.x) / 2 * 0.99, h = (b.max.y - b.min.y) * 0.93, gap = 0.75;
      const top = new THREE.MeshStandardMaterial({color: crustCol, roughness: .7, map: TX.mottle()}), cm = crumbMat(it, 6);
      const cake = (start, len) => { const g2 = new THREE.Group();
        const cy = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 64, 1, false, start, len).translate(0, h / 2, 0), [crust, top, top]); cy.castShadow = true; g2.add(cy);
        [start, start + len].forEach(th => { const f = new THREE.Mesh(new THREE.PlaneGeometry(r, h).translate(r / 2, h / 2, 0), cm); f.rotation.y = th - Math.PI / 2; g2.add(f); });
        return g2; };
      const main = cake(gap / 2, Math.PI * 2 - gap); main.position.set(c.x, b.min.y, c.z); G.add(main);
      const wedge = cake(-gap / 2, gap); wedge.position.set(c.x, b.min.y, c.z + 0.07); G.add(wedge);
    } else if (kind === 'square') {
      target.visible = false;
      const W = b.max.x - b.min.x, Dp = b.max.z - b.min.z, h = (b.max.y - b.min.y), n = 4, gp = 0.003, pw = (W - gp * (n - 1)) / n, pd = (Dp - gp * (n - 1)) / n;
      const cm = crumbMat(it, 12), top = new THREE.MeshStandardMaterial({color: crustCol, roughness: dough.dark ? .4 : .7, map: TX.mottle(), bumpMap: dough.bump, bumpScale: 0.002});
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const pc = new THREE.Mesh(new THREE.BoxGeometry(pw, h, pd), [cm, cm, top, top, cm, cm]); pc.castShadow = true;
        pc.position.set(b.min.x + pw / 2 + i * (pw + gp), b.min.y + h / 2, b.min.z + pd / 2 + j * (pd + gp));
        if (i === n - 1 && j === n - 1) { pc.position.x += 0.02; pc.position.z += 0.06; pc.position.y = TOP + 0.03 + h / 2; pc.rotation.y = 0.3; }
        G.add(pc);
      }
    }
    SFX.stamp();
    $('results').classList.add('hidden'); $('btnBackRes').classList.remove('hidden'); $('btnSlice').classList.add('hidden');
  }
  function lavaPlate() {
    const it = S.items[0]; if (!it) return;
    R.plate.visible = true; R.plate.position.set(2.3, TOP, -1.12);
    R.mealExtras = R.mealExtras || [];
    const molten = clamp((175 - it.maxTi) / 25, 0, 1);
    const col = it.mesh.material.color.clone();
    const cake = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.038, 0.045, 40), [new THREE.MeshStandardMaterial({color: col, roughness: .5}),
      new THREE.MeshStandardMaterial({color: col, roughness: .6, map: TX.spots(['#ffffff', '#f7f3ea'], 520, 2.5, 2.5, true)}), new THREE.MeshStandardMaterial({color: col})]);
    cake.position.y = 0.0315; cake.castShadow = true; R.plateItems.add(cake); R.mealExtras.push(cake);
    if (molten > 0.05) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.03 + molten * 0.045, 32), new THREE.MeshStandardMaterial({color: '#2a140a', roughness: .12}));
      pool.rotation.x = -Math.PI / 2; pool.position.set(0.02, 0.0092, 0.025); pool.scale.set(1, 0.75, 1); R.plateItems.add(pool); R.mealExtras.push(pool);
    }
  }
  function addShortcake() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    const sm = new THREE.MeshStandardMaterial({color: '#d2232e', roughness: .3}), cm = new THREE.MeshStandardMaterial({color: '#fbf7ef', roughness: .55});
    S.items.forEach(it => {
      const bb = new THREE.Box3().setFromObject(it.mesh), top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y - 0.006, (bb.min.z + bb.max.z) / 2);
      const parent = it.mesh.parent; parent.worldToLocal(top);
      for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.004, 14, 1, false, 0, Math.PI), sm);
        const a = i * 1.26; s.position.set(top.x + Math.cos(a) * 0.015, top.y + 0.002, top.z + Math.sin(a) * 0.015); s.rotation.set(0.2, a, 0.15); s.castShadow = true; parent.add(s); }
      const w = new THREE.Mesh(swirlGeo(), cm); w.scale.setScalar(0.62); w.position.set(top.x, top.y + 0.004, top.z); w.castShadow = true; parent.add(w);
    });
    SFX.batter(); renderAll();
  }
  function addCinSugar() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    S.items.forEach(it => { const m = matOf(it); m.color.lerp(new THREE.Color('#b07a48'), 0.35); m.roughness = 0.45; m.map = TX.spots(['#f7f0e0', '#c89a6a'], 400, 2, 2, true); m.needsUpdate = true; });
    SFX.sprinkle(); renderAll();
  }
  // ----- layer cakes -----

  // ----- gingerbread house -----
  function ghouseActions(add) {
    const H = S.gh, dis = (c) => ({disabled: c});
    add(grp('Build', btn(H.icing ? 'Royal icing made' : 'Make royal icing', () => { if (H.icing) return; H.icing = true; SFX.batter(); toast('Egg whites + powdered sugar, beaten stiff', 2000); renderActions(); }, H.icing ? 'on' : ''),
      btn(H.walls ? 'Walls up' : 'Glue the walls', ghWalls, H.walls ? 'on' : '', dis(!H.icing || H.walls)),
      btn(H.set ? 'Icing set' : 'Let it set 20 min', () => { if (H.set) return; H.set = true; S.clock += 1200; SFX.ding(); toast('Rock solid', 1500); renderActions(); }, H.set ? 'on' : '', dis(!H.walls || H.set)),
      H.slid && !H.fixed ? btn('Fix the roof', ghFixRoof, 'primary', dis(!H.set)) : btn(H.roof ? 'Roof on' : 'Add the roof', ghRoof, H.roof ? 'on' : '', dis(!H.walls || H.roof || H.slid))));
    const up = H.roof && (!H.slid || H.fixed);
    add(grp('Decorate', btn('Snowy roof', ghSnow, H.snow ? 'on' : '', dis(!up || H.snow)), btn('Icicles', ghIcicles, H.icicles ? 'on' : '', dis(!up || H.icicles)),
      btn('Door + windows', ghDoor, H.door ? 'on' : '', dis(!H.walls || H.door)), btn('Gumdrops', ghGum, H.gum ? 'on' : '', dis(!up || H.gum)),
      btn('Peppermints', ghMint, H.mint ? 'on' : '', dis(!up || H.mint)), btn('Candy canes', ghCanes, H.canes ? 'on' : '', dis(!H.walls || H.canes)), btn('Snowy yard', ghYard, H.yard ? 'on' : '', dis(!H.walls || H.yard))));
    add(grp(null, btn('Done', () => { S.tech.ghouse = Object.assign({}, H, {decor: ['snow', 'icicles', 'door', 'gum', 'mint', 'canes', 'yard'].filter(k => H[k]).length, pieces: S.items.length}); delete S.tech.ghouse.g; delete S.tech.ghouse.panels; finish(); }, 'primary', dis(!H.walls))));
  }
  const GH = {W: 0.13, D: 0.17, Hw: 0.085, P: 0.06, T: 0.007};
  function ghBase() { const p = R.tray.getWorldPosition(new THREE.Vector3()); p.y += 0.012; return p; }
  function ghMat() { const it = S.items[0], cap = Array.isArray(it.mesh.material) ? it.mesh.material[0] : it.mesh.material;
    return new THREE.MeshStandardMaterial({color: cap.color.clone(), roughness: .8, bumpMap: dough.bump, bumpScale: 0.0015, map: TX.mottle()}); }
  const ICE = () => new THREE.MeshStandardMaterial({color: '#fbfaf6', roughness: .55});
  function icingLine(pts, r = 0.0022, closed = false, mat) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed), Math.max(8, pts.length * 12), r, 6, closed), mat || ICE()); m.castShadow = true; return m; }
  function ghWalls() {
    const H = S.gh; if (H.walls) return; H.walls = true;
    if (S.items.length < 6) { H.few = true; toast('Only ' + S.items.length + ' pieces… it’s gonna be a little lopsided', 2600); }
    S.items.forEach(i => i.mesh.visible = false); R.trayItems.visible = false;
    const g = new THREE.Group(), {W, D: Dp, Hw, P, T} = GH, mat = ghMat(); g.position.copy(ghBase()); resultGroup().add(g); H.g = g;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.006, 0.3), new THREE.MeshStandardMaterial({color: '#f4f1ec', roughness: .4})); board.position.y = 0.003; board.receiveShadow = true; g.add(board);
    const sh = new THREE.Shape(); sh.moveTo(-W / 2, 0); sh.lineTo(W / 2, 0); sh.lineTo(W / 2, Hw); sh.lineTo(0, Hw + P); sh.lineTo(-W / 2, Hw); sh.closePath();
    const eg = new THREE.ExtrudeGeometry(sh, {depth: T, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 1});
    [-1, 1].forEach(s => { const e = new THREE.Mesh(eg, mat); e.position.set(0, 0.006, s * Dp / 2 - (s > 0 ? T : 0)); e.castShadow = e.receiveShadow = true; g.add(e); });
    [-1, 1].forEach(s => { const w = new THREE.Mesh(new THREE.BoxGeometry(T, Hw, Dp - 2 * T), mat); w.position.set(s * (W / 2 - T / 2), 0.006 + Hw / 2, 0); w.castShadow = w.receiveShadow = true; g.add(w); });
    // icing seams oozing at the corners + along the base
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => g.add(icingLine([new THREE.Vector3(sx * W / 2, 0.008, sz * Dp / 2), new THREE.Vector3(sx * W / 2, 0.006 + Hw / 2, sz * Dp / 2 + sz * 0.0005), new THREE.Vector3(sx * W / 2, 0.004 + Hw, sz * Dp / 2)], 0.0018)));
    g.add(icingLine([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => new THREE.Vector3(sx * (W / 2 + 0.002), 0.008, sz * (Dp / 2 + 0.002))), 0.0022, true));
    SFX.thud(); renderActions();
  }
  function ghRoofPanels(g, slid) {
    const {W, D: Dp, Hw, P, T} = GH, mat = ghMat(), a = Math.atan2(P, W / 2), L = Math.hypot(W / 2, P) + 0.022, panels = [];
    [-1, 1].forEach(s => { const pg = new THREE.Group(); pg.position.set(0, 0.006 + Hw + P, 0); pg.rotation.z = -s * a; g.add(pg);
      const r = new THREE.Mesh(new THREE.BoxGeometry(L, T, Dp + 0.04), mat); r.position.set(s * L / 2, T / 2, 0); r.castShadow = r.receiveShadow = true; pg.add(r);
      pg.userData.s = s; panels.push(pg); });
    if (slid) { const pg = panels[1]; pg.rotation.z = -0.25; pg.position.set(0.15, 0.03, 0.02); pg.rotation.x = 0.2; }
    return panels;
  }
  function ghRoof() {
    const H = S.gh; if (H.roof || H.slid) return;
    if (!H.set) { H.slid = true; H.panels = ghRoofPanels(H.g, true); SFX.thud(); setTimeout(() => SFX.thud(), 250); toast('The roof slid off! The icing wasn’t set yet', 3000); renderActions(); return; }
    H.roof = true; H.panels = ghRoofPanels(H.g, false); ghRidge(); SFX.thud(); renderActions();
  }
  function ghFixRoof() { const H = S.gh; H.panels.forEach(p => H.g.remove(p)); H.fixed = true; H.roof = true; H.panels = ghRoofPanels(H.g, false); ghRidge(); SFX.thud(); toast('Fixed. Way sturdier now', 1600); renderActions(); }
  function ghRidge() { const {D: Dp, Hw, P} = GH, y = 0.006 + Hw + P + GH.T; S.gh.g.add(icingLine([new THREE.Vector3(0, y, -Dp / 2 - 0.02), new THREE.Vector3(0, y + 0.001, 0), new THREE.Vector3(0, y, Dp / 2 + 0.02)], 0.0028)); }
  function eaves(fn) { const {W, D: Dp, Hw, P} = GH, a = Math.atan2(P, W / 2), L = Math.hypot(W / 2, P) + 0.022;
    [-1, 1].forEach(s => { const x = s * Math.cos(a) * L, y = 0.006 + Hw + P - Math.sin(a) * L; fn(s, x, y, Dp + 0.04); }); }
  function ghSnow() { const H = S.gh; H.snow = true; const m = new THREE.MeshStandardMaterial({color: '#ffffff', roughness: .9, bumpMap: TX.lumps(.2), bumpScale: 0.002});
    H.panels.forEach(pg => { const s = pg.userData.s, L = Math.hypot(GH.W / 2, GH.P) + 0.022, geo = new THREE.BoxGeometry(L * 0.96, 0.004, GH.D + 0.036, 12, 1, 12), p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + TX.fbm(p.getX(i) * 60, p.getZ(i) * 60, 2) * 0.004); geo.computeVertexNormals();
      const sn = new THREE.Mesh(geo, m); sn.position.set(s * L / 2, GH.T + 0.002, 0); sn.castShadow = true; pg.add(sn); });
    SFX.sprinkle(); renderActions(); }
  function ghIcicles() { const H = S.gh; H.icicles = true; const m = new THREE.MeshPhysicalMaterial({color: '#f4fbff', roughness: .15, clearcoat: 1});
    eaves((s, x, y, len) => { for (let i = 0; i < 18; i++) { const h = 0.006 + Math.random() * 0.012, c = new THREE.Mesh(new THREE.ConeGeometry(0.0022, h, 6), m); c.rotation.x = Math.PI; c.position.set(x, y - h / 2 - 0.001, -len / 2 + 0.006 + i * (len - 0.012) / 17); H.g.add(c); } });
    SFX.click(); renderActions(); }
  function ghDoor() { const H = S.gh, {W, D: Dp, Hw} = GH; H.door = true; const z = Dp / 2 + 0.003, g = H.g;
    g.add(icingLine([new THREE.Vector3(-0.016, 0.008, z), new THREE.Vector3(-0.016, 0.042, z), new THREE.Vector3(0, 0.052, z), new THREE.Vector3(0.016, 0.042, z), new THREE.Vector3(0.016, 0.008, z)], 0.0016));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0025, 10, 8), new THREE.MeshStandardMaterial({color: '#d4a838', metalness: .8, roughness: .3})); knob.position.set(0.01, 0.028, z); g.add(knob);
    const win = (x, y, zz, rotY) => { const w = new THREE.Group(); w.position.set(x, y, zz); w.rotation.y = rotY; g.add(w);
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.026, 0.024), new THREE.MeshStandardMaterial({color: '#ffd780', emissive: '#ffb040', emissiveIntensity: .8})); w.add(glass);
      const r = 0.0014; [[[-0.013, -0.012], [0.013, -0.012], [0.013, 0.012], [-0.013, 0.012]]].forEach(q => w.add(icingLine(q.map(([a, b]) => new THREE.Vector3(a, b, 0.001)), r, true)));
      w.add(icingLine([new THREE.Vector3(0, -0.012, 0.001), new THREE.Vector3(0, 0.012, 0.001)], r)); w.add(icingLine([new THREE.Vector3(-0.013, 0, 0.001), new THREE.Vector3(0.013, 0, 0.001)], r)); };
    [-1, 1].forEach(s => { win(s * (W / 2 + 0.0015), 0.05, -0.04, s * Math.PI / 2); win(s * (W / 2 + 0.0015), 0.05, 0.04, s * Math.PI / 2); });
    win(0, Hw + 0.02, z, 0);
    SFX.click(); renderActions(); }
  function ghGum() { const H = S.gh; H.gum = true; const cols = ['#d8262e', '#2e9a3e', '#f2c41a', '#e8478a', '#8a4ad0', '#f08a30'], geo = new THREE.CylinderGeometry(0.0035, 0.0058, 0.008, 12, 2), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.003) { p.setX(i, p.getX(i) * 0.8); p.setZ(i, p.getZ(i) * 0.8); } geo.computeVertexNormals();
    const put = (x, y, z, k) => { const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({color: cols[k % cols.length], roughness: .95, bumpMap: TX.lumps(.6), bumpScale: 0.0008})); m.position.set(x, y + 0.004, z); m.castShadow = true; H.g.add(m); };
    const {W, D: Dp, Hw, P} = GH; for (let i = 0; i < 9; i++) put(0, 0.006 + Hw + P + GH.T + 0.002, -Dp / 2 + i * Dp / 8, i);
    let k = 3; [-1, 1].forEach(sz => { for (let i = 0; i < 6; i++) put(-W / 2 + 0.008 + i * (W - 0.016) / 5, 0.006, sz * (Dp / 2 + 0.01), k++); });
    SFX.plop(); renderActions(); }
  function ghMint() { const H = S.gh; H.mint = true;
    const c = TX.cv(64, 64), x = c.getContext('2d'); x.fillStyle = '#fff'; x.beginPath(); x.arc(32, 32, 31, 0, 7); x.fill(); x.fillStyle = '#d8262e';
    for (let i = 0; i < 8; i++) { x.beginPath(); x.moveTo(32, 32); x.arc(32, 32, 31, i * Math.PI / 4, i * Math.PI / 4 + 0.32); x.fill(); }
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; const m = new THREE.MeshPhysicalMaterial({map: t, roughness: .2, clearcoat: 1}), geo = new THREE.CylinderGeometry(0.0065, 0.0065, 0.003, 20);
    H.panels.forEach(pg => { const s = pg.userData.s, L = Math.hypot(GH.W / 2, GH.P) + 0.022; for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) { const d = new THREE.Mesh(geo, m); d.position.set(s * L * (0.3 + r * 0.38), GH.T + (H.snow ? 0.007 : 0.002), -GH.D / 2 + 0.025 + i * (GH.D - 0.05) / 3 + r * 0.012); d.castShadow = true; pg.add(d); } });
    SFX.click(); renderActions(); }
  function ghCanes() { const H = S.gh; H.canes = true;
    const c = TX.cv(16, 128), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 16, 128); x.fillStyle = '#d8262e'; for (let i = 0; i < 10; i++) { x.save(); x.translate(0, i * 13); x.transform(1, 0.6, 0, 1, 0, 0); x.fillRect(-20, 0, 60, 5); x.restore(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); t.encoding = THREE.sRGBEncoding; const m = new THREE.MeshStandardMaterial({map: t, roughness: .3});
    const pts = []; for (let i = 0; i <= 8; i++) pts.push(new THREE.Vector3(0, i * 0.008, 0)); for (let i = 1; i <= 10; i++) { const a = i / 10 * Math.PI; pts.push(new THREE.Vector3(-0.008 + Math.cos(a) * 0.008, 0.064 + Math.sin(a) * 0.008, 0)); }
    const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0025, 8, false);
    const {W, D: Dp} = GH; [-1, 1].forEach(s => { const cn = new THREE.Mesh(geo, m); cn.position.set(s * (W / 2 + 0.008), 0.006, Dp / 2 + 0.008); cn.rotation.y = s > 0 ? Math.PI : 0; cn.castShadow = true; H.g.add(cn); });
    SFX.click(); renderActions(); }
  function ghYard() { const H = S.gh; H.yard = true; const m = new THREE.MeshStandardMaterial({color: '#ffffff', roughness: .95, bumpMap: TX.lumps(.15), bumpScale: 0.003});
    for (let i = 0; i < 14; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.012 + Math.random() * 0.01, 12, 8), m); b.scale.y = 0.3; const a = Math.random() * 6.28, r = 0.1 + Math.random() * 0.03;
      b.position.set(Math.cos(a) * r * 0.9, 0.006, Math.sin(a) * r * 1.05); H.g.add(b); }
    // two little trees
    const tm = new THREE.MeshStandardMaterial({color: '#1d5234', roughness: .9}); [[-0.1, 0.11], [0.1, -0.11]].forEach(([x, z]) => { for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.018 - k * 0.004, 0.025, 12), tm); c.position.set(x, 0.018 + k * 0.012, z); c.castShadow = true; H.g.add(c); } });
    SFX.sprinkle(); renderActions(); }
  function layerActions(add) {
    const L = S.layer, R0 = S.recipe;
    add(grp(null, btn(L.split ? 'Split' : 'Split into 2 layers', layerSplit, L.split ? 'on' : ''), btn(L.stacked ? 'Stacked' : 'Fill + stack', layerStack, L.stacked ? 'on' : '', {disabled: !L.split})));
    add(grp('Frosting', FROST.concat([['Cream cheese', '#f8f3ea']]).map(([l, c]) => btn(l, () => { S.frostColor = c; if (L.frostMat) L.frostMat.color.set(c); renderActions(); }, S.frostColor === c ? 'on' : ''))));
    add(grp(null, btn(L.frosted ? 'Frosted' : 'Frost it', layerFrost, L.frosted ? 'on' : '', {disabled: !L.stacked}),
      R0.coconut ? btn(L.coconut ? 'Coconut on' : 'Coat in coconut', () => { if (L.coconut || !L.frostMat) return; L.coconut = true; L.frostMat.map = TX.spots(['#ffffff', '#f4efe6'], 800, 6, 2, false); L.frostMat.needsUpdate = true; SFX.sprinkle(); renderActions(); }, L.coconut ? 'on' : '', {disabled: !L.frosted}) : null));
    if (R0.candles) add(grp('Candles', btn(L.candles ? 'Candles in' : 'Add candles', layerCandles, L.candles ? 'on' : '', {disabled: !L.frosted}),
      btn(L.lit ? 'Lit' : 'Light them', () => { if (!L.candles || L.lit) return; L.lit = true; R.flames.forEach(f => f.visible = true); SFX.click(); renderActions(); }, L.lit ? 'on' : '', {disabled: !L.candles}),
      btn(L.blown ? 'Wish made' : 'Blow out candles', layerBlow, L.blown ? 'on' : '', {disabled: !L.lit || L.blown})));
    add(grp(null, btn('Taste', finish, 'primary')));
  }
  function layerSplit() {
    const L = S.layer; if (L.split) return; L.split = true;
    const it = S.items[0], b = new THREE.Box3().setFromObject(it.mesh), c = b.getCenter(new THREE.Vector3());
    L.r = (b.max.x - b.min.x) / 2 * 0.98; L.h = (b.max.y - b.min.y) * 0.9; L.base = new THREE.Vector3(c.x, b.min.y, c.z);
    S.pan.children.forEach(ch => ch.visible = false); S.pan.userData.fill.visible = true; it.mesh.visible = false;
    const G = resultGroup(), mat = it.mesh.material.clone(); mat.map = TX.mottle();
    L.layers = [0, 1].map(i => { const m = new THREE.Mesh(new THREE.CylinderGeometry(L.r, L.r, L.h / 2, 56).translate(0, L.h / 4, 0), mat); m.position.set(L.base.x + (i ? 0.26 : 0), L.base.y, L.base.z + (i ? 0.04 : 0)); m.castShadow = true; G.add(m); return m; });
    SFX.stamp(); renderActions();
  }
  function layerStack() {
    const L = S.layer; if (L.stacked) return; L.stacked = true;
    const fm = new THREE.MeshStandardMaterial({color: S.frostColor, roughness: .5}); L.fillMat = fm;
    const fill = new THREE.Mesh(new THREE.CylinderGeometry(L.r * 0.97, L.r * 0.97, 0.008, 56).translate(0, 0.004, 0), fm); fill.position.set(L.base.x, L.base.y + L.h / 2, L.base.z); resultGroup().add(fill);
    L.layers[1].position.set(L.base.x, L.base.y + L.h / 2 + 0.008, L.base.z);
    SFX.plop(); renderActions();
  }
  function layerFrost() {
    const L = S.layer; if (L.frosted) return; L.frosted = true;
    const H = L.h + 0.008, fm = new THREE.MeshStandardMaterial({color: S.frostColor, roughness: .45, bumpMap: TX.lumps(.08), bumpScale: 0.002}); L.frostMat = fm;
    const side = new THREE.Mesh(new THREE.CylinderGeometry(L.r + 0.005, L.r + 0.005, H + 0.004, 64, 1, true).translate(0, (H + 0.004) / 2, 0), fm);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(L.r + 0.005, L.r + 0.005, 0.006, 64).translate(0, H + 0.004, 0), fm);
    [side, top].forEach(m => { m.position.copy(L.base); m.castShadow = true; resultGroup().add(m); });
    for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, sw = new THREE.Mesh(swirlGeo(), fm); sw.scale.setScalar(0.35); sw.position.set(L.base.x + Math.cos(a) * (L.r - 0.006), L.base.y + H + 0.006, L.base.z + Math.sin(a) * (L.r - 0.006)); sw.castShadow = true; resultGroup().add(sw); }
    if (S.grams.sprinkles) { const pts = []; for (let i = 0; i < 160; i++) { const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * L.r * 0.85; pts.push(new THREE.Vector3(L.base.x + Math.cos(a) * rr, L.base.y + H + 0.008, L.base.z + Math.sin(a) * rr)); } resultGroup().add(sprinkleMesh(pts)); }
    L.topY = L.base.y + H + 0.007; SFX.swish(1); renderActions();
  }
  function layerCandles() {
    const L = S.layer; if (L.candles) return; L.candles = true; R.flames = [];
    const cols = ['#f4a6c0', '#7fc4f0', '#f6d24a', '#b07ae0', '#5ad18a', '#ffffff', '#e8303a', '#7a1f2e'];
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, x = L.base.x + Math.cos(a) * L.r * 0.6, z = L.base.z + Math.sin(a) * L.r * 0.6;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.045, 10).translate(0, 0.0225, 0), new THREE.MeshStandardMaterial({color: cols[i], roughness: .5})); c.position.set(x, L.topY, z); c.castShadow = true; resultGroup().add(c);
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.004, 0.012, 10).translate(0, 0.006, 0), new THREE.MeshStandardMaterial({color: '#ffb030', emissive: '#ff9a20', emissiveIntensity: 2.5, transparent: true, opacity: .9}));
      f.position.set(x, L.topY + 0.047, z); f.visible = false; resultGroup().add(f); R.flames.push(f); }
    SFX.click(); renderActions();
  }
  function layerBlow() {
    const L = S.layer; if (!L.lit || L.blown) return; L.blown = true;
    SFX.hiss(1); R.smoke = [];
    R.flames.forEach(f => { f.visible = false; const s2 = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshBasicMaterial({color: '#dddddd', transparent: true, opacity: .6, depthWrite: false})); s2.position.copy(f.position); resultGroup().add(s2); R.smoke.push(s2); });
    toast('Make a wish!', 2200); renderActions();
  }
  // ----- tres leches soak -----
  function soakActions(add) {
    const L = S.soak, it = S.items[0];
    add(grp(null, btn(L.poked ? 'Poked' : 'Poke holes', () => { L.poked = true; SFX.stamp(); renderActions(); }, L.poked ? 'on' : ''),
      btn(L.milk ? 'Soaking' : 'Pour in the three milks', () => { if (L.milk) return; L.milk = true; it.mesh.material.color.lerp(new THREE.Color('#f6ead0'), 0.35); it.mesh.material.roughness = 0.25; SFX.dump(true); renderActions(); }, L.milk ? 'on' : '', {disabled: !L.poked}),
      btn(L.chilled ? 'Chilled' : 'Chill', () => { L.chilled = true; S.clock += 3600; renderActions(); }, L.chilled ? 'on' : '', {disabled: !L.milk}),
      btn(L.cream ? 'Topped' : 'Whipped cream on top', () => { if (L.cream) return; L.cream = true; const b = new THREE.Box3().setFromObject(it.mesh), c = b.getCenter(new THREE.Vector3());
        const top = new THREE.Mesh(new THREE.BoxGeometry(b.max.x - b.min.x, 0.012, b.max.z - b.min.z), new THREE.MeshStandardMaterial({color: '#fbf7ef', roughness: .6, bumpMap: TX.lumps(.1), bumpScale: .003}));
        top.position.set(c.x, b.max.y + 0.006, c.z); top.castShadow = true; resultGroup().add(top); SFX.swish(1); renderActions(); }, L.cream ? 'on' : '', {disabled: !L.milk})));
    add(grp(null, btn('Taste', finish, 'primary')));
  }
  // ----- more toppings -----
  function matOf(it) { return Array.isArray(it.mesh.material) ? it.mesh.material[1] : it.mesh.material; }
  function topOf(it) { const bb = new THREE.Box3().setFromObject(it.mesh), top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2); const parent = it.mesh.parent; parent.worldToLocal(top); return {top, parent, w: bb.max.x - bb.min.x}; }
  function bitsOn(parent, center, rad, y, spec) {
    spec.forEach(([col, n, sz]) => { const im = new THREE.InstancedMesh(new THREE.BoxGeometry(sz, sz * 0.6, sz), new THREE.MeshStandardMaterial({color: col, roughness: .5}), n); const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * rad; m4.makeRotationY(Math.random() * 6).setPosition(center.x + Math.cos(a) * r, y + Math.random() * 0.004, center.z + Math.sin(a) * r); im.setMatrixAt(i, m4); }
      im.castShadow = true; parent.add(im); });
  }
  const TOPS = {
    tomato: ['Top with tomatoes + basil', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); bitsOn(parent, top, w * 0.3, top.y, [['#c8202e', 14, 0.007], ['#3c8a3a', 5, 0.006]]); })],
    loaded: ['Load ’em up', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); bitsOn(parent, top, w * 0.28, top.y - 0.004, [['#f0a32a', 16, 0.006], ['#8a3a2a', 10, 0.005], ['#3c8a3a', 10, 0.004]]);
      const sc = new THREE.Mesh(swirlGeo(), new THREE.MeshStandardMaterial({color: '#fbf8f0', roughness: .6})); sc.scale.setScalar(0.4); sc.position.copy(top).y -= 0.004; parent.add(sc); })],
    bun: ['Put it on a bun', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); const r = Math.max(0.035, w * 0.52), bm = new THREE.MeshStandardMaterial({color: '#d9a060', roughness: .55, map: TX.mottle()});
      const bot = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.95, 0.016, 32), bm); bot.position.set(top.x, top.y - (it.mesh.position.y + 0.02) - 0.006, top.z); parent.add(bot); it.mesh.position.y += 0.014;
      const ch = new THREE.Mesh(new THREE.BoxGeometry(r * 1.4, 0.003, r * 1.4), new THREE.MeshStandardMaterial({color: '#f0a32a', roughness: .35})); ch.position.set(top.x, top.y + 0.015, top.z); ch.rotation.y = 0.5; parent.add(ch);
      const tb = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), bm); tb.scale.y = 0.6; tb.position.set(top.x, top.y + 0.018, top.z); tb.castShadow = true; parent.add(tb); })],
    glaze: ['Glaze them', () => S.items.forEach(it => { const m = matOf(it); m.color.lerp(new THREE.Color('#fbf3e8'), 0.5); m.roughness = 0.1; })],
    powdered: ['Powdered sugar', () => S.items.forEach(it => { const m = matOf(it); m.map = TX.spots(['#ffffff', '#f6f2ea'], 900, 2.5, 2.5, true); m.needsUpdate = true; })],
    cream: ['Pile on whipped cream', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); const cm = new THREE.MeshStandardMaterial({color: '#fbf7ef', roughness: .55});
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, s2 = new THREE.Mesh(swirlGeo(), cm); s2.scale.setScalar(0.45); s2.position.set(top.x + Math.cos(a) * w * 0.36, top.y - 0.003, top.z + Math.sin(a) * w * 0.36); parent.add(s2); }
      const mid = new THREE.Mesh(swirlGeo(), cm); mid.position.copy(top).y -= 0.003; parent.add(mid); })],
    meringue: ['Pile on meringue', () => S.items.forEach(it => { const {top, parent, w} = topOf(it);
      const g = new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.05) { const n = 1 + (TX.fbm(p.getX(i) * 6 + 2, p.getZ(i) * 6, 2) - .5) * 0.6; p.setY(i, y * n); } } g.computeVertexNormals();
      const mm = new THREE.MeshStandardMaterial({color: '#fbf8f2', roughness: .6}); S.meringueMat = mm;
      const m = new THREE.Mesh(g, mm); m.scale.set(w * 0.46, 0.04, w * 0.46); m.position.copy(top).y -= 0.004; m.castShadow = true; parent.add(m); })],
    fruit: ['Arrange the fruit', () => S.items.forEach(it => { const {top, parent, w} = topOf(it);
      const ring = (rad, n, mk) => { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, m = mk(); m.position.set(top.x + Math.cos(a) * rad, top.y, top.z + Math.sin(a) * rad); m.rotation.y = -a; m.castShadow = true; parent.add(m); } };
      ring(w * 0.4, 16, () => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.012, 12, 8, 0, Math.PI), new THREE.MeshStandardMaterial({color: '#d2232e', roughness: .25})); m.rotation.x = -Math.PI / 2; return m; });
      ring(w * 0.26, 10, () => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.004, 16), new THREE.MeshStandardMaterial({color: '#6ab83a', roughness: .3, map: TX.spots(['#1c1418'], 30, 2, 2, true)})); return m; });
      ring(w * 0.12, 8, () => new THREE.Mesh(new THREE.SphereGeometry(0.006, 10, 8), new THREE.MeshStandardMaterial({color: '#2e3170', roughness: .3}))); })],
    ketchup: ['Ketchup glaze', () => S.items.forEach(it => { const m = matOf(it); m.color.lerp(new THREE.Color('#a8201a'), 0.55); m.roughness = 0.2; })],
    jamsandwich: ['Jam + sandwich them', () => { S.frostColor = '#a3122a'; S.topped = false; sandwichMacarons(); S.items.forEach((it, i) => { if (i % 2) { it.mesh.material[0].map = TX.spots(['#ffffff'], 600, 2.5, 2.5, true); it.mesh.material[0].needsUpdate = true; } }); }],
    creamfill: ['Fill with cream', () => S.items.forEach(it => { const m = matOf(it); m.map = TX.spots(['#ffffff', '#f6f2ea'], 500, 2.5, 2.5, true); m.needsUpdate = true; })],
    eclair: ['Fill + dip in chocolate', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); const g = new THREE.Mesh(new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.0095, 0.07, 4, 12).rotateZ(Math.PI / 2) : new THREE.BoxGeometry(0.09, 0.004, 0.02), new THREE.MeshStandardMaterial({color: '#2a140a', roughness: .15}));
      g.scale.set(1.02, 0.35, 1.05); g.position.copy(top).y -= 0.004; g.rotation.y = it.mesh.rotation.y; parent.add(g); })],
    torch: ['Sugar + torch it', () => S.items.forEach(it => { const {top, parent, w} = topOf(it); const d = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.48, w * 0.48, 0.003, 32), new THREE.MeshStandardMaterial({color: '#b8701e', roughness: .08, map: TX.spots(['#7a3a10', '#d89a40'], 80, 8, 6, true)}));
      d.position.copy(top); parent.add(d); SFX.hiss(1); })],
  };
  function addTopping() {
    if (S.topped) return; S.topped = true; S.tech.topped = true;
    const kiss = S.recipe.topping === 'kiss';
    const prof = [[0, 0], [0.0105, 0], [0.01, 0.003], [0.0065, 0.009], [0.0025, 0.016], [0, 0.018]].map(([a, b]) => new THREE.Vector2(a, b));
    const kg = new THREE.LatheGeometry(prof, 24), km = new THREE.MeshStandardMaterial({color: 0x3a1f10, roughness: .35});
    const jm = new THREE.MeshStandardMaterial({color: 0xa3122a, roughness: .12});
    S.items.forEach(it => {
      const bb = new THREE.Box3().setFromObject(it.mesh), top = new THREE.Vector3((bb.min.x + bb.max.x) / 2, bb.max.y, (bb.min.z + bb.max.z) / 2);
      const m = kiss ? new THREE.Mesh(kg, km) : new THREE.Mesh(new THREE.SphereGeometry((bb.max.x - bb.min.x) * 0.17, 20, 12), jm);
      if (!kiss) m.scale.y = 0.4;
      m.castShadow = true; R.trayItems.worldToLocal(top); m.position.copy(top); m.position.y -= kiss ? 0.004 : 0.002;
      R.trayItems.add(m);
    });
    SFX.plop(); renderAll();
  }
  function rotateTray() {
    if (!S.oven.open || !S.oven.loaded) return;
    const h = bakeHolder(); h.rotation.y += Math.PI;
    S.items.forEach(it => it.hot = 2 - it.hot);
    toast('Rotated');
  }
  function checkFused() {
    const fr = it => it.r0 * (1 + it.spreadMax * 0.85 * it.spread);
    let fused = false;
    S.items.forEach((a, i) => S.items.forEach((b, j) => { if (j > i && Math.hypot(a.mesh.position.x - b.mesh.position.x, a.mesh.position.z - b.mesh.position.z) < (fr(a) + fr(b)) * 0.97) fused = true; }));
    S.tech.fused = fused;
  }
  function probe() {
    if (!S.oven.loaded || !S.oven.open) return;
    const it = S.items[Math.floor(S.items.length / 2)];
    if (S.recipe.pan === 'pie') { const d = it.maxTi - it.target; S.probe = {l: 'Knife', v: d < -30 ? 'Liquid center' : d < -6 ? 'Still jiggly' : 'Comes out clean'}; }
    else if ((S.method === 'pan' || S.method === 'muffin') && !['brownies', 'blondies'].includes(S.recipe.id)) {
      const d = it.maxTi - it.target;
      S.probe = {l: 'Toothpick', v: d < -40 ? 'Wet batter' : d < -12 ? 'Gooey' : d < -3 ? 'Moist crumbs' : 'Clean'};
    } else if (S.method === 'pan') {
      const d = it.maxTi - it.target;
      S.probe = {l: 'Toothpick', v: d < -40 ? 'Wet batter' : d < -6 ? 'Fudgy crumbs' : 'Clean'};
    } else S.probe = {l: 'Inside', v: fmtT(it.Ti)};
    renderReadouts();
  }
  function bakeActions(add) {
    if (S.method === 'griddle') return griddleActions(add);
    const o = S.oven;
    add(grp('Oven', btn('−', () => { o.set = Math.max(0, o.set - 25); if (o.set && o.set < 170) o.set = 0; renderReadouts(); }),
      btn(o.set ? fmtT(o.set) : 'Off', () => { o.set = o.set ? 0 : (S.recipe.oven || 350); renderActions(); renderReadouts(); }, o.set ? 'on' : ''),
      btn('+', () => { o.set = o.set ? Math.min(550, o.set + 25) : 200; renderActions(); renderReadouts(); })));
    add(grp('Timer', btn('+1 min', () => { o.timer += 60; o.timerRun = true; o.beeped = false; renderReadouts(); renderActions(); }),
      btn('+5', () => { o.timer += 300; o.timerRun = true; o.beeped = false; renderReadouts(); renderActions(); }),
      btn('Clear', () => { o.timer = 0; o.timerRun = false; renderReadouts(); })));
    const canSkip = (o.timerRun && o.timer > 0) || (o.set && !o.preheatedAt);
    add(grp(null, btn('Skip ahead', skipAhead, '', {disabled: !canSkip})));
    add(grp(null, btn(o.open ? 'Close door' : 'Open door', () => ovenDoor(!o.open)), btn('Light', () => { o.light = !o.light; renderActions(); }, o.light ? 'on' : '')));
    if (o.open) {
      if (!o.loaded) add(grp(null, btn('Put in', loadOven, 'primary')));
      else add(grp(null, btn(S.recipe.pan === 'pie' ? 'Knife test' : S.method === 'pan' || S.method === 'muffin' ? 'Toothpick' : 'Thermometer', probe),
        S.method === 'scoop' || S.method === 'cutout' ? btn('Rotate', rotateTray) : null, btn('Take out', unloadOven, 'primary')));
    }
  }
  function skipAhead() {
    const o = S.oven; let n = 0;
    if (o.timerRun && o.timer > 0) { const want = Math.ceil(o.timer); while (n < want && o.timerRun) { ovenTick(1 / 60); n++; } }
    else if (o.set && !o.preheatedAt) { while (n < 3600 && !o.preheatedAt) { ovenTick(1 / 60); n++; } }
    S.clock += n; renderAll();
  }
  function skipProof(min) {
    for (let i = 0; i < min * 60; i++) { proofTick(1 / 60); ovenTick(1 / 60); }
    S.clock += min * 60; renderAll();
  }
  function beep() {
    try { const ac = beep.ac || (beep.ac = new (window.AudioContext || window.webkitAudioContext)());
      for (let i = 0; i < 3; i++) { const os = ac.createOscillator(), g = ac.createGain(); os.frequency.value = 1760; os.type = 'square';
        g.gain.setValueAtTime(0, ac.currentTime + i * .3); g.gain.linearRampToValueAtTime(.04, ac.currentTime + i * .3 + .01); g.gain.setValueAtTime(.04, ac.currentTime + i * .3 + .15);
        g.gain.linearRampToValueAtTime(0, ac.currentTime + i * .3 + .17); os.connect(g).connect(ac.destination); os.start(ac.currentTime + i * .3); os.stop(ac.currentTime + i * .3 + .2); } } catch (e) {}
  }
  function ovenTick(dtMin) {
    const o = S.oven;
    // thermostat
    if (o.set) { if (o.temp < o.set - 8) o.heating = true; else if (o.temp > o.set + 6) o.heating = false; } else o.heating = false;
    if (o.heating) o.temp += 26 * dtMin;
    o.temp -= (o.temp - SIM.ROOM) * (o.open ? 0.12 : 0.018) * dtMin;
    if (o.set && o.temp >= o.set - 5 && !o.preheatedAt) { o.preheatedAt = S.clock; toast('Preheated', 1600); SFX.ding(); renderActions(); }
    if (!o.set) o.preheatedAt = null;
    if (o.timerRun) { o.timer -= dtMin * 60; if (o.timer <= 0) { o.timer = 0; o.timerRun = false; if (!o.beeped) { o.beeped = true; SFX.timer(); toast('Timer!', 2500); renderActions(); } } }
    if (o.loaded) {
      S.items.forEach(it => { SIM.update(it, dtMin, o.temp, S.cal); });
      S.items.forEach(it => SIM.visual(it, S.comp, dough.dark));
    }
  }
  function beepSoft() { try { const ac = beep.ac || (beep.ac = new (window.AudioContext || window.webkitAudioContext)()); const os = ac.createOscillator(), g = ac.createGain();
    os.frequency.value = 1320; g.gain.setValueAtTime(.03, ac.currentTime); g.gain.linearRampToValueAtTime(0, ac.currentTime + .25); os.connect(g).connect(ac.destination); os.start(); os.stop(ac.currentTime + .3); } catch (e) {} }

  // =====================================================================
  //                               GRIDDLE
  // =====================================================================
  const PAN_T = [SIM.ROOM, 285, 330, 370, 410, 460], FRY_T = [SIM.ROOM, 300, 330, 350, 370, 395];
  const panTargets = () => S.recipe.fry ? FRY_T : PAN_T;
  const LADLE = 60;
  function griddleActions(add) {
    const st = S.stove;
    add(grp('Burner', ['Off', 'Low', 'Med-low', 'Med', 'Med-high', 'High'].map((l, i) => btn(l, () => { st.level = i; renderActions(); renderReadouts(); }, st.level === i ? 'on' : ''))));
    if (!S.recipe.fry && !S.recipe.waffle) add(grp(null, btn('Flick water', waterTest), btn('Butter pan', () => { st.buttered = 1; SFX.hiss(clamp((st.temp - 200) / 200, 0.1, 1)); if (st.temp > 430) { S.tech.burntButter = true; toast('Butter browned + smoked instantly'); } else toast('Sizzle', 900); })));
    const pl = S.recipe.toast ? 'Dip a slice + cook' : S.recipe.fry ? 'Drop one in' : S.recipe.waffle ? 'Pour into the iron' : S.recipe.item && S.recipe.item !== 'crepe' ? 'Add one to the pan' : 'Pour batter';
    add(grp(null, btn(pl, () => pourPancake(), 'primary', {disabled: S.doughLeft < 10})));
    const sel = S.selCake;
    if (sel) add(grp(null, sel.noFlip ? null : btn(sel.omelette ? 'Fold it' : 'Flip', () => flipCake(sel)), btn(S.recipe.fry ? 'Fish it out' : 'To plate', () => plateCake(sel))));
    add(grp(null, btn('Serve', serveStack, '', {disabled: !S.plated.length})));
  }
  function waterTest() {
    const t = S.stove.temp; if (t > 220) SFX.hiss(clamp((t - 220) / 200, 0.15, 1));
    toast(t < 220 ? 'It just sits there' : t < 320 ? 'Sizzles slowly' : t < 420 ? 'Droplets dance + skitter' : 'Vanishes instantly — smoking hot', 2200);
  }
  function pourPancake(point) {
    if (S.doughLeft < 20) return;
    const g = Math.min((S.recipe.toast ? 42 : S.recipe.portion || LADLE) * (0.94 + Math.random() * .12), S.doughLeft);
    const p = S.recipe.toast ? SIM.makeToast(dough, g) : SIM.makeGriddleItem(S.recipe.item, dough, g);
    const host = S.recipe.fry ? R.fryGroup : R.pancakeGroup, lim = S.recipe.fry ? 0.085 : S.recipe.waffle ? 0.01 : 0.118;
    const on = S.items.filter(c => c.where === 'pan');
    if (S.recipe.waffle && on.length) { toast('The iron’s full'); return; }
    const free = (x, z) => Math.hypot(x, z) <= Math.max(0.001, lim - p.r * (S.recipe.fry ? 0.6 : 0.9)) + (S.recipe.waffle ? 0.01 : 0) && !on.some(c => Math.hypot(c.mesh.position.x - x, c.mesh.position.z - z) < (c.r + p.r) * 0.95);
    let x, z;
    if (point && !S.recipe.waffle) { const lp = (S.recipe.fry ? R.pot : R.skillet).worldToLocal(point.clone()); x = lp.x; z = lp.z;
      const d = Math.hypot(x, z), lm = Math.max(0.001, lim - p.r * 0.9); if (d > lm) { x *= lm / d; z *= lm / d; } }
    else { const spot = (S.recipe.waffle ? [[0, 0]] : S.recipe.fry ? [[-0.035, -0.03], [0.035, -0.02], [0, 0.04], [0, 0]] : [[-0.055, -0.05], [0.06, -0.035], [0, 0.06], [0, 0]]).find(([a, b]) => free(a, b)); if (!spot) { toast('Pan’s full'); return; } [x, z] = spot; }
    if (!free(x, z)) { toast('No room there'); return; }
    if (S.stove.temp < (S.recipe.fry ? 325 : 300) && !S.items.length) S.tech.coldPan = true;
    if (S.recipe.fry && S.stove.temp < 320) p.greasy = true;
    S.doughLeft -= g;
    p.where = 'pan';
    p.mesh.position.set(x, S.recipe.waffle ? 0.064 : 0.004, z);
    const c = S.comp;
    p.kf = Math.pow(LADLE / g, 0.3);
    p.puff = clamp(0.5 * Math.sqrt(Math.min(c.leaven, 2.5)) * (S.tech.gluten > S.recipe.gluten * 1.6 ? 0.5 : 1), 0.05, 1.2);
    p.bb = (p.bb || 1) * Math.pow(clamp(c.sugar, .2, 3), .4) * (S.stove.buttered ? 1 : 0.9);
    p.target = S.recipe.target; if (p.toast) { p.puff = 0; p.kf = 1; }
    if (p.type) { p.puff = 0; p.kf = (p.kf || 1) * Math.pow((S.recipe.portion || LADLE) / g, 0.3); }
    host.add(p.mesh); S.items.push(p); if (!p.type || p.type === 'crepe' || p.type === 'egg' || p.type === 'omelette') { p.spreadT = 0; p.mesh.scale.x = p.mesh.scale.z = 0.3; }
    S.stove.temp -= S.recipe.fry ? 8 : 12; S.stove.buttered = Math.max(0, S.stove.buttered - 0.34);
    SIM.visual(p); SFX.batter();
    renderAll();
  }
  function flipCake(p) {
    if (p.where !== 'pan') return;
    p.down = 1 - p.down; p.flips++; p.flipAnim = 0; SFX.flip();
    if (p.Ti < 120) { toast('Splat — too early'); p.messy = true; }
    renderActions();
  }
  function plateCake(p) {
    if (p.where !== 'pan') return;
    p.where = 'plate'; p.mesh.parent.remove(p.mesh);
    if (p.type && p.type !== 'crepe') { const n = S.plated.length, a = n * 2.4; p.mesh.position.set(Math.cos(a) * 0.05 * Math.min(1, n), 0.006 + (n > 4 ? 0.012 : 0), Math.sin(a) * 0.05 * Math.min(1, n)); }
    else p.mesh.position.set((Math.random() - .5) * .01, S.plated.length * 0.0095 * (1 + p.puff * .6) + 0.004, (Math.random() - .5) * .01);
    // show the "presentation" side up = the first-cooked side
    if (p.down === 0) p.down = 1;
    R.plateItems.add(p.mesh); S.plated.push(p); S.selCake = null;
    SIM.visual(p);
    renderAll();
  }
  function serveStack() {
    S.items.filter(p => p.where === 'pan').forEach(p => { p.discard = true; p.mesh.parent && p.mesh.parent.remove(p.mesh); });
    S.items = S.plated.slice();
    S.stove.level = 0; SFX.sizzle(0); SFX.boil(0);
    goView('rack');
    if (S.recipe.topping) { S.phase = 'topping'; S.frostColor = S.frostColor || FROST[0][1]; renderAll(); } else setTimeout(finish, 900);
  }
  function stoveTick(dtMin) {
    const st = S.stove, tgt = panTargets()[st.level];
    st.temp += (tgt - st.temp) * (tgt > st.temp ? 0.55 : 0.3) * dtMin;
    if (st.buttered && st.temp > 430) S.tech.burntButter = true;
    S.items.filter(p => p.where === 'pan').forEach(p => { SIM.updatePancake(p, dtMin, st.temp); SIM.visual(p); });
    R.burners[S.recipe.fry ? 1 : 0].material.emissive.setRGB(st.level * 0.18, st.level * 0.04, 0);
    if (S.recipe.fry) { const n = S.items.filter(p => p.where === 'pan').length, inten = n ? clamp((st.temp - 280) / 90, 0, 1) : 0, bi = R.potBubbles, cnt = Math.round(inten * 30 * Math.min(1, n / 2 + .3)); bi.count = cnt;
      if (cnt) { const m4 = new THREE.Matrix4(); for (let i = 0; i < cnt; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.09; m4.makeScale(0.6, 0.4, 0.6).setPosition(Math.cos(a) * r, 0.087, Math.sin(a) * r); bi.setMatrixAt(i, m4); } bi.instanceMatrix.needsUpdate = true; }
      SFX.sizzle(inten * 0.3 * Math.min(1, n)); }
    const onPan = S.items.filter(p => p.where === 'pan').length;
    SFX.sizzle(S.phase === 'bake' ? (onPan * 0.12 + (st.buttered ? 0.08 : 0)) * clamp((st.temp - 240) / 160, 0, 1.3) : 0);
  }

  // =====================================================================
  //                               MEALS (stovetop pasta)
  // =====================================================================
  const POT_T = [SIM.ROOM, 175, 208, 240], PAN_TM = [SIM.ROOM, 240, 330, 430], HEAT_L = ['Off', 'Low', 'Med', 'High'];
  const LIQ = ['heavy_cream', 'milk', 'crushed_tomatoes', 'pasta_water', 'water', 'broth', 'orange_juice', 'soy_sauce'], CHEESE = ['parmesan', 'cheddar'];
  function setupMeal() {
    S.meal = {pot: {water: false, salted: false, temp: SIM.ROOM, level: 0, type: null, added: false, cook: 0, drained: false, drainAt: 0, reserved: 0, gummy: false},
      pan: {level: 0, temp: SIM.ROOM, garlic: 0, evap: 0, liqIn: 0, simmer: 0, roux: 0, cheeseHot: 0, grainy: false, butterBurn: 0, rouxAtMilk: null, milkIn: false, melt: 0},
      tossed: false, tossAt: 0, plated: false};
    const st = S.recipe.stove; S.meal.pan.meat = {}; S.meal.pan.cook = 0; S.meal.pan.brown = 0; S.meal.pan.burn = 0; S.meal.pan.boiled = 0; S.meal.pan.maxT = SIM.ROOM;
    R.bowl.visible = false; R.scale.visible = false; R.skillet.visible = !st || st.vessel === 'pan'; R.pot.visible = !st || st.vessel === 'pot'; R.potWater.visible = false;
    if (st && st.bits) { const n = st.bits.reduce((a, b) => a + b[1], 0), im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.005, 0.008), new THREE.MeshStandardMaterial({roughness: .5}), n);
      const m4 = new THREE.Matrix4(), c = new THREE.Color(); let k = 0; const rad = st.vessel === 'pot' ? 0.085 : 0.1, y = st.vessel === 'pot' ? 0.098 : 0.011;
      st.bits.forEach(([col, cnt]) => { for (let i = 0; i < cnt; i++, k++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * rad; m4.makeRotationY(Math.random() * 6).setPosition(Math.cos(a) * r, y + Math.random() * 0.003, Math.sin(a) * r); im.setMatrixAt(k, m4); im.setColorAt(k, c.set(col)); } });
      im.visible = false; (st.vessel === 'pot' ? R.pot : R.skillet).add(im); R.stoveBits = im; (R.mealExtras = R.mealExtras || []).push(im); }
    S.phase = 'cook'; goView('stove');
  }
  const SERVE_L = {bowl: 'Ladle into a bowl', plate: 'Plate it', mug: 'Pour into a mug', set: 'Pour into the pan to set', balls: 'Chill + roll into balls', spin: 'Spin it', tacos: 'Fill the taco shells', wrap: 'Wrap it up', mash: 'Mash + serve'};
  function stoveActions(add) {
    const st = S.recipe.stove, Q = S.meal.pan;
    add(grp('Heat', HEAT_L.map((l, i) => btn(l, () => { Q.level = i; renderActions(); }, Q.level === i ? 'on' : ''))));
    add(grp(null, btn('Stir', () => { SFX.swish(1); if (Q.burn > 0) Q.burn = Math.max(0, Q.burn - 0.05); }),
      btn('Skip 5 min', () => { for (let i = 0; i < 300; i++) mealTick(1 / 60); S.clock += 300; renderAll(); }),
      st.min >= 30 ? btn('Skip 30 min', () => { for (let i = 0; i < 1800; i++) mealTick(1 / 60); S.clock += 1800; renderAll(); }) : null));
    add(grp(null, btn(SERVE_L[st.serve] || 'Serve', serveStove, 'primary', {disabled: !Object.keys(S.grams).length})));
  }
  function serveStove() {
    const st = S.recipe.stove, Mm = S.meal; Mm.plated = true; Mm.pan.level = 0;
    R.plate.position.set(2.62, TOP, -1.15); R.mealExtras = R.mealExtras || [];
    const col = st.color ? new THREE.Color(st.color) : mixedColor(S.grams).lerp(new THREE.Color('#6a3a1a'), clamp((Mm.pan.brown || 0) * 0.35, 0, 0.6));
    const G2 = resultGroup(), base = new THREE.Vector3(2.62, TOP, -1.15), add = m => { m.castShadow = true; G2.add(m); return m; };
    const lat = pts => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 40);
    const bits = (y, rad) => { if (!st.bits) return; const n = st.bits.reduce((a, b) => a + b[1], 0), im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.008, 0.005, 0.008), new THREE.MeshStandardMaterial({roughness: .5}), n);
      const m4 = new THREE.Matrix4(), c = new THREE.Color(); let k = 0; st.bits.forEach(([cc, cnt]) => { for (let i = 0; i < cnt; i++, k++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * rad; m4.makeRotationY(Math.random() * 6).setPosition(base.x + Math.cos(a) * r, y + Math.random() * 0.006, base.z + Math.sin(a) * r); im.setMatrixAt(k, m4); im.setColorAt(k, c.set(cc)); } }); add(im); };
    const foodMat = new THREE.MeshStandardMaterial({color: col, roughness: st.style === 'candy' || st.style === 'melt' ? .3 : .55, bumpMap: TX.lumps(.15), bumpScale: .002});
    if (st.serve === 'bowl' || st.serve === 'mug') {
      const mug = st.serve === 'mug', v = add(new THREE.Mesh(mug ? lat([[0, 0], [0.04, 0], [0.042, 0.09], [0.046, 0.092], [0.038, 0.088], [0.036, 0.006], [0, 0.006]]) : lat([[0, 0], [0.04, 0], [0.075, 0.05], [0.078, 0.055], [0.072, 0.052], [0.037, 0.006], [0, 0.006]]),
        new THREE.MeshStandardMaterial({color: mug ? '#7a1f2e' : '#f3ebe4', roughness: .2, side: THREE.DoubleSide}))); v.position.copy(base);
      if (mug) { const hd = add(new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 16, Math.PI), v.material)); hd.position.set(base.x + 0.042, base.y + 0.05, base.z); hd.rotation.z = -Math.PI / 2; }
      if (!mug) { const ft = add(new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.003, 6, 32).rotateX(Math.PI / 2), v.material)); ft.position.set(base.x, base.y + 0.002, base.z); }
      const soupC = TX.cv(256, 256), sg2 = soupC.getContext('2d'), cs = '#' + col.getHexString(); sg2.fillStyle = cs; sg2.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 260; i++) { const c2 = col.clone().offsetHSL(0, 0, (Math.random() - .5) * 0.08); sg2.fillStyle = '#' + c2.getHexString(); sg2.globalAlpha = 0.35; sg2.beginPath(); sg2.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 14, 0, 6.3); sg2.fill(); }
      sg2.globalAlpha = 0.25; sg2.fillStyle = '#ffe9a0'; for (let i = 0; i < 40; i++) { sg2.beginPath(); sg2.arc(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 3, 0, 6.3); sg2.fill(); }
      const soupMat = new THREE.MeshStandardMaterial({color: 0xffffff, map: new THREE.CanvasTexture(soupC), roughness: st.style === 'candy' || st.style === 'melt' ? .25 : .22, bumpMap: TX.lumps(.15), bumpScale: .0012});
      soupMat.map.encoding = THREE.sRGBEncoding;
      const s2 = add(new THREE.Mesh(new THREE.CircleGeometry(mug ? 0.036 : 0.068, 40), soupMat)); s2.rotation.x = -Math.PI / 2; s2.position.set(base.x, base.y + (mug ? 0.08 : 0.045), base.z);
      if (!mug && (S.grams.heavy_cream || S.grams.sour_cream || S.grams.milk) && !st.toast) { const pts = []; for (let k = 0; k <= 80; k++) { const t = k / 80, a = t * Math.PI * 5, rr = 0.004 + t * 0.042; pts.push(new THREE.Vector3(Math.cos(a) * rr, 0, Math.sin(a) * rr)); }
        const sw = add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0022, 4, false), new THREE.MeshStandardMaterial({color: col.clone().lerp(new THREE.Color('#fbf6ec'), 0.75), roughness: .3})));
        sw.scale.y = 0.25; sw.position.set(base.x, base.y + 0.0455, base.z); }
      bits(base.y + (mug ? 0.081 : 0.046), mug ? 0.028 : 0.055);
      if (mug && S.grams.marshmallows) for (let i = 0; i < 7; i++) { const m = add(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.01, 0.012), new THREE.MeshStandardMaterial({color: '#fdfbf6', roughness: .7}))); m.position.set(base.x + Math.cos(i) * 0.018, base.y + 0.084, base.z + Math.sin(i * 1.3) * 0.016); m.rotation.y = i; }
      if (st.toast) { const tst = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 24), new THREE.MeshStandardMaterial({color: '#d8a050', roughness: .5, map: TX.spots(['#f6e2a8', '#c8822a'], 200, 8, 6, true)}))); tst.position.set(base.x, base.y + 0.052, base.z); }
    } else if (st.serve === 'set') {
      const pan = R.pans.square; pan.visible = true; pan.position.copy(base);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.196, 0.025, 0.196).translate(0, 0.0125, 0), foodMat); m.castShadow = true; pan.userData.fill.add(m);
      for (let i = 1; i < 4; i++) { [0, 1].forEach(ax => { const ln = new THREE.Mesh(new THREE.BoxGeometry(ax ? 0.196 : 0.002, 0.026, ax ? 0.002 : 0.196), new THREE.MeshBasicMaterial({color: col.clone().multiplyScalar(0.6)})); ln.position.set(ax ? 0 : -0.098 + i * 0.049, 0.0125, ax ? -0.098 + i * 0.049 : 0); pan.userData.fill.add(ln); }); }
      if (st.bits) bits(base.y + 0.026, 0.09);
    } else if (st.serve === 'balls') {
      const mat = new THREE.MeshStandardMaterial({color: '#3a2014', roughness: .9, map: TX.spots(['#4a2a1a', '#2a170c'], 400, 3, 3, true)});
      for (let i = 0; i < 12; i++) { const b = add(new THREE.Mesh(R.doughGeo, mat)); b.scale.setScalar(0.014); b.position.set(base.x - 0.075 + (i % 4) * 0.05, base.y + 0.013, base.z - 0.04 + Math.floor(i / 4) * 0.04); }
    } else if (st.serve === 'spin') {
      const cone = add(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.12, 16), new THREE.MeshStandardMaterial({color: '#f6efe0', roughness: .8}))); cone.position.set(base.x, base.y + 0.06, base.z); cone.rotation.x = Math.PI;
      const fm = new THREE.MeshStandardMaterial({color: col, roughness: 1, transparent: true, opacity: .85, bumpMap: TX.lumps(.4), bumpScale: .01});
      for (let i = 0; i < 9; i++) { const c2 = add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 14, 10), fm)); c2.position.set(base.x + (Math.random() - .5) * 0.05, base.y + 0.15 + (Math.random() - .5) * 0.05, base.z + (Math.random() - .5) * 0.05); c2.scale.set(1.2, 1, 1.1); }
    } else {
      R.plate.visible = true;
      if (st.serve === 'tacos') { const sm = new THREE.MeshStandardMaterial({color: '#e8b860', roughness: .5, side: THREE.DoubleSide, map: TX.mottle()});
        for (let i = 0; i < 3; i++) { const sh = add(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.1, 24, 1, true, 0, Math.PI), sm)); sh.rotation.set(0, Math.PI / 2, Math.PI / 2); sh.rotation.order = 'ZXY'; sh.position.set(base.x, base.y + 0.045, base.z - 0.06 + i * 0.06);
          bitsOn(G2, new THREE.Vector3(base.x, 0, base.z - 0.06 + i * 0.06), 0.02, base.y + 0.025, [[col.getStyle(), 14, 0.008], ['#f0a32a', 8, 0.005], ['#5ab83a', 8, 0.006]]); } }
      else if (st.serve === 'wrap') { const w = add(new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.15, 24), new THREE.MeshStandardMaterial({color: '#efdcae', roughness: .6, map: TX.spots(['#c8a060'], 60, 6, 6, true)}))); w.rotation.z = Math.PI / 2; w.position.set(base.x, base.y + 0.04, base.z); }
      else { const mound = add(new THREE.Mesh(R.doughGeo, st.serve === 'mash' ? new THREE.MeshStandardMaterial({color: '#f6efdc', roughness: .8, bumpMap: TX.lumps(.1), bumpScale: .006}) : foodMat));
        mound.scale.set(0.07, 0.025, 0.07); mound.position.set(base.x, base.y + 0.025, base.z); bits(base.y + 0.032, 0.05);
        if (st.serve === 'mash') { const bp = add(new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.006, 0.018), new THREE.MeshStandardMaterial({color: '#f6dd86', roughness: .3}))); bp.position.set(base.x, base.y + 0.05, base.z); }
        if (st.biscuits) for (let i = 0; i < 2; i++) { const b = add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.032, 0.03, 24), new THREE.MeshStandardMaterial({color: '#d8a050', roughness: .6, map: TX.mottle()}))); b.position.set(base.x - 0.075 + i * 0.15, base.y + 0.02, base.z + 0.03); } }
    }
    if (R.stoveBits) R.stoveBits.visible = false; R.sauce.visible = false; R.potWater.visible = false;
    SFX.sizzle(0); SFX.boil(0); SFX.plop();
    goView('rack'); setTimeout(finish, 900);
  }
  function choosePasta(type) {
    const P = S.meal.pot; if (P.added) { toast('Pasta’s already in'); return; }
    P.type = type; toast(PASTAS[type].name + ' — ready to go in the pot', 1600); SFX.click(); renderActions();
  }
  function mealActions(add) {
    const Mm = S.meal, P = Mm.pot, Q = Mm.pan;
    if (S.recipe.stove) return stoveActions(add);
    add(grp('Pot', btn(P.water ? 'Water in' : 'Fill with water', () => { if (P.water) return; P.water = true; R.potWater.visible = true; SFX.dump(true); renderActions(); }, P.water ? 'on' : ''),
      btn(P.salted ? 'Salted' : 'Salt the water', () => { if (!P.water) { toast('Add water first'); return; } P.salted = true; SFX.sprinkle(); renderActions(); }, P.salted ? 'on' : '')));
    add(grp('Pot heat', HEAT_L.map((l, i) => btn(l, () => { P.level = i; renderActions(); }, P.level === i ? 'on' : ''))));
    add(grp('Pasta', btn(P.type ? (P.added ? 'Cooking' : 'Add ' + PASTAS[P.type].name.toLowerCase()) : 'Pick a pasta box', addPasta, 'primary', {disabled: !P.type || P.added || !P.water}),
      btn('Taste a noodle', tasteNoodle, '', {disabled: !P.added || P.drained}),
      btn(P.reserved ? 'Saved' : 'Save pasta water', () => { if (!P.reserved) { P.reserved = 240; toast('Saved a cup of pasta water'); renderActions(); } }, P.reserved ? 'on' : '', {disabled: !P.added || P.drained}),
      btn(P.drained ? 'Drained' : 'Drain', drainPasta, '', {disabled: !P.added || P.drained})));
    add(grp('Pan heat', HEAT_L.map((l, i) => btn(l, () => { Q.level = i; renderActions(); }, Q.level === i ? 'on' : ''))));
    add(grp(null, btn('Add pasta water', () => { if (P.reserved < 60) { toast('Out of pasta water'); return; } P.reserved -= 60; addIng('pasta_water', 60); SFX.dump(true); renderActions(); }, '', {disabled: !P.reserved}),
      btn(Mm.tossed ? 'Tossed' : 'Toss pasta in', tossPasta, '', {disabled: !P.drained || Mm.tossed}), btn('Plate it', plateMeal, 'primary', {disabled: !Mm.tossed})));
  }
  function heldActions(add) {
    const ing = ING[S.held];
    if (ing.measure === 'pour' && metric) add(grp(null, btn('Pour', null, 'primary hold', {hold: on => setPour(on)})));
    if (ing.measure === 'pour' && !metric) add(grp(null, (S.held === 'butter' ? US_BUTTER : US_CUPS).map(m => btn(m.label, () => cupAdd(m)))));
    if (ing.measure === 'spoon') add(grp(null, SPOONS.map(sp => btn(sp.label, () => spoonAdd(sp)))));
    if (ing.measure === 'count') add(grp(null, btn(ing.addLabel || (S.held === 'egg' ? 'Crack egg' : 'Add one'), () => S.held === 'egg' ? crackEgg() : addWhole(S.held), 'primary')));
    add(grp(null, btn('Put back', putBack)));
  }
  function mealAdd(id, g) {
    const Q = S.meal.pan;
    if (LIQ.includes(id)) Q.liqIn += g;
    if (id === 'milk' && (S.grams.flour || 0) > 0 && !Q.milkIn) { Q.milkIn = true; Q.rouxAtMilk = Q.roux; }
    const cold = ['heavy_cream', 'milk', 'parmesan', 'cheddar', 'crushed_tomatoes', 'broth', 'orange_juice', 'soy_sauce', 'water'].includes(id);
    Q.temp = (Q.temp * 500 + (cold ? 45 : 70) * g) / (500 + g);
    if (CHEESE.includes(id) && Q.level >= 3 && Q.temp > 195) Q.grainy = true;
    if (id === 'egg' && S.recipe.sauce === 'carbonara' && (Q.level >= 2 || Q.temp > 175)) Q.scrambled = true;
  }
  function addPasta() {
    const P = S.meal.pot; if (!P.type || P.added || !P.water) return;
    if (P.temp < 200) { P.gummy = true; toast('The water wasn’t boiling yet…', 2000); }
    P.added = true; P.temp -= 14;
    const n = P.type === 'spaghetti' ? 120 : P.type === 'elbow' ? 110 : P.type === 'penne' ? 80 : 90; R.pastaType = P.type;
    R.pastaIM = new THREE.InstancedMesh(pastaGeo(P.type), new THREE.MeshStandardMaterial({color: '#ead39a', roughness: .5}), n);
    R.pastaIM.castShadow = true; R.pot.add(R.pastaIM); arrangePasta('pot');
    SFX.plop(); renderAll();
  }
  function pastaGeo(type) {
    if (type === 'fettuccine') { const g = new THREE.TorusGeometry(0.03, 0.0035, 3, 18, 2.5); g.scale(1, 1, 0.22); return g; }
    if (type === 'spaghetti') return new THREE.TorusGeometry(0.036, 0.0012, 4, 22, 2.8);
    if (type === 'penne') { const g = new THREE.CylinderGeometry(0.0045, 0.0045, 0.026, 10, 1, true); return g; }
    return new THREE.TorusGeometry(0.009, 0.0034, 6, 10, Math.PI * 0.65);
  }
  function arrangePasta(mode) {
    const im = R.pastaIM; if (!im) return;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const rad = mode === 'pot' ? 0.078 : mode === 'pan' ? 0.088 : 0.062, y0 = mode === 'pot' ? 0.02 : 0.009, yh = mode === 'pot' ? 0.06 : mode === 'pan' ? 0.022 : 0.045;
    for (let i = 0; i < im.count; i++) {
      const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * rad;
      const y = mode === 'plate' ? y0 + (1 - r / rad) * yh * (0.5 + Math.random() * 0.5) : y0 + Math.random() * yh;
      const flat = mode !== 'pot' && (R.pastaType === 'fettuccine' || R.pastaType === 'spaghetti');
      if (flat) e.set(Math.PI / 2 + (Math.random() - .5) * 0.7, Math.random() * 6.3, (Math.random() - .5) * 0.7); else e.set(Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3);
      q.setFromEuler(e); m4.compose(v.set(Math.cos(a) * r, y, Math.sin(a) * r), q, one); im.setMatrixAt(i, m4);
    }
    im.instanceMatrix.needsUpdate = true;
  }
  function tasteNoodle() {
    const P = S.meal.pot, r = P.cook / PASTAS[P.type].min;
    toast(r < .5 ? 'Crunchy — raw in the middle' : r < .85 ? 'Still pretty firm' : r < .95 ? 'Almost there' : r <= 1.12 ? 'Al dente — perfect bite!' : r <= 1.3 ? 'Kinda soft' : 'Mushy…', 2200);
    SFX.click();
  }
  function drainPasta() {
    const P = S.meal.pot; P.drained = true; P.drainAt = S.clock; R.potWater.visible = false;
    SFX.dump(true); SFX.hiss(1); toast('Drained', 1200); renderAll();
  }
  function tossPasta() {
    const Mm = S.meal; if (!Object.keys(S.grams).length) { toast('Nothing in the pan yet'); return; }
    Mm.tossed = true; Mm.tossAt = S.clock;
    if (R.pastaIM) { R.pot.remove(R.pastaIM); R.skillet.add(R.pastaIM); arrangePasta('pan'); R.pastaIM.material.color.lerp(sauceColor(), 0.45); }
    SFX.swish(1); SFX.flip(); renderAll();
  }
  function plateMeal() {
    const Mm = S.meal; Mm.plated = true;
    R.plate.visible = true; R.plate.position.set(2.62, TOP, -1.15);
    R.mealExtras = [];
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.075, 32), new THREE.MeshStandardMaterial({color: sauceColor(), roughness: .3}));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.0095; R.plateItems.add(pool); R.mealExtras.push(pool);
    if (R.pastaIM) { R.skillet.remove(R.pastaIM); R.plateItems.add(R.pastaIM); arrangePasta('plate'); }
    { const sc = sauceColor(), long = R.pastaType === 'fettuccine' || R.pastaType === 'spaghetti';
      const pc = (R.pastaIM ? R.pastaIM.material.color.clone() : new THREE.Color('#ead39a')).lerp(new THREE.Color('#e6be6a'), 0.4).lerp(sc, 0.18);
      const pm = new THREE.MeshStandardMaterial({color: pc, roughness: .32});
      const mound = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.034], [0.02, 0.032], [0.04, 0.024], [0.055, 0.012], [0.062, 0.004], [0, 0.004]].map(([r, y]) => new THREE.Vector2(r, y)), 32), new THREE.MeshStandardMaterial({color: long ? pc.clone().lerp(sc, 0.5) : sc, roughness: .3}));
      mound.position.y = 0.008; R.plateItems.add(mound); R.mealExtras.push(mound);
      if (long && R.pastaIM) {
        R.pastaIM.visible = false;
        const thick = R.pastaType === 'fettuccine' ? 0.0028 : 0.0017, strands = R.pastaType === 'fettuccine' ? 26 : 40;
        for (let s = 0; s < strands; s++) {
          const pts = [], a0 = Math.random() * 6.28, turns = 1.6 + Math.random() * 1.4, tilt = (Math.random() - .5) * 0.5, lay = s / strands;
          for (let k = 0; k <= 60; k++) { const t = k / 60, a = a0 + t * turns * Math.PI * 2, rr = 0.058 * (1 - lay * 0.72) * (1 - t * 0.22) + Math.sin(t * 17 + s) * 0.003;
            const y = 0.014 + lay * 0.04 + Math.sin(a + tilt * 3) * 0.007 * (1 - lay) + (0.058 - rr) * 0.2; pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr)); }
          const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, thick, R.pastaType === 'fettuccine' ? 3 : 4, false), pm);
          if (R.pastaType === 'fettuccine') tube.scale.y = 0.55;
          tube.castShadow = true; R.plateItems.add(tube); R.mealExtras.push(tube);
        }
      }
      if (S.grams.pepper) { const n = 22, im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.0009, 0), new THREE.MeshStandardMaterial({color: 0x1a1410, roughness: .9}), n), m4 = new THREE.Matrix4();
        for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.06; m4.makeTranslation(Math.cos(a) * r * 0.8, 0.022 + (0.06 - r) * 0.75, Math.sin(a) * r * 0.8); im.setMatrixAt(i, m4); }
        R.plateItems.add(im); R.mealExtras.push(im); } }
    const G2 = S.grams;
    if (G2.parmesan || G2.basil) {
      const n = 40, im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.004, 0.0015, 0.003), new THREE.MeshStandardMaterial({roughness: .6}), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.random() * 0.045; e.set(Math.random(), Math.random() * 6, Math.random()); q.setFromEuler(e);
        m4.compose(new THREE.Vector3(Math.cos(a) * r, 0.05 - r * 0.6, Math.sin(a) * r), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4);
        im.setColorAt(i, c.set(G2.basil && i % 3 === 0 ? '#3c8a3a' : '#f3e7c0')); }
      R.plateItems.add(im); R.mealExtras.push(im);
    }
    SFX.sizzle(0); SFX.boil(0); S.meal.pot.level = 0; S.meal.pan.level = 0;
    goView('rack'); setTimeout(finish, 900);
  }
  function sauceColor() {
    const W = {heavy_cream: [1, '#f4ecd9'], milk: [1, '#f7f3ea'], butter: [.4, '#f3db84'], olive_oil: [.25, '#d9b84a'], crushed_tomatoes: [1.6, '#a8261a'],
      parmesan: [.8, '#efe0b0'], cheddar: [1.5, '#f0a32a'], flour: [.3, '#efe6d0'], pasta_water: [.3, '#e8e2d0'], water: [.2, '#e8eef0']};
    const c = new THREE.Color(0, 0, 0); let w = 0;
    for (const id in W) { const g = S.grams[id] || 0; if (!g) continue; const k = g * W[id][0], cc = new THREE.Color(W[id][1]); c.r += cc.r * k; c.g += cc.g * k; c.b += cc.b * k; w += k; }
    if (!w) return new THREE.Color('#e8d9a8');
    c.multiplyScalar(1 / w);
    if (S.meal && S.meal.pan.grainy) c.lerp(new THREE.Color('#d9c48a'), 0.3);
    return c;
  }
  function sauceThick() {
    const G2 = S.grams, Q = S.meal.pan, liq0 = Math.max(1, Q.liqIn), liqNow = Math.max(1, Q.liqIn - Q.evap);
    const ch = (G2.parmesan || 0) + (G2.cheddar || 0), fat = (G2.butter || 0) + (G2.olive_oil || 0);
    if (!Q.liqIn && !ch && !G2.pesto) return 0;
    const k = S.recipe.sauce;
    if (k === 'pesto') return ((G2.pesto || 0) * 0.6 + ch) / liqNow * 0.5;
    if (k === 'carbonara') return ((G2.egg || 0) * 0.5 + ch) / liqNow * 0.5;
    if (k === 'roux') return (G2.flour || 0) / liqNow * 20 * Math.min(1, Q.simmer / 4) + ch / liqNow * 0.3;
    if (k === 'tomato') return Q.evap / liq0 * 5 + ch / liqNow * 0.4;
    if (k === 'butter') return (ch + fat * 0.4) / liqNow * 1.5;
    return Q.evap / liq0 * 2.2 + ch / liqNow * 1.6;
  }
  function mealTick(dtMin) {
    const Mm = S.meal, P = Mm.pot, Q = Mm.pan, G2 = S.grams;
    if (P.water && !P.drained) {
      const tgt = POT_T[P.level]; P.temp += (tgt - P.temp) * (tgt > P.temp ? 0.18 : 0.08) * dtMin; if (P.temp > 212) P.temp = 212;
      if (P.added) P.cook += dtMin * (P.temp >= 205 ? 1 : P.temp >= 185 ? 0.55 : P.temp >= 160 ? 0.2 : 0.05);
    }
    const liq = LIQ.reduce((a, id) => a + (G2[id] || 0), 0) - Q.evap;
    const fat = (G2.butter || 0) + (G2.olive_oil || 0) + (G2.oil || 0), any = Object.keys(G2).length > 0;
    let tgt = PAN_TM[Q.level]; if (liq > 15) tgt = Math.min(tgt, Q.level >= 3 ? 216 : 212);
    if (!S.recipe.stove || (S.recipe.stove.style !== 'candy' && S.recipe.stove.style !== 'melt')) Q.temp += (tgt - Q.temp) * (tgt > Q.temp ? (any ? 0.5 : 0.9) : 0.35) * dtMin;
    if (liq > 15 && Q.temp > 218 && !(S.recipe.stove && S.recipe.stove.style === 'candy')) Q.temp = 218;
    if (liq > 15 && Q.temp > 195) { Q.evap = Math.min(Q.evap + dtMin * 6 * (Q.temp - 190) / 20 * (Q.level >= 3 ? 1.6 : 1), Q.liqIn * 0.85); Q.simmer += dtMin; }
    const crowd = Object.keys(G2).some(k => !['garlic', 'butter', 'olive_oil', 'oil', 'salt', 'pepper'].includes(k)) ? 0.3 : 1;
    if (G2.garlic) Q.garlic += dtMin * (Q.temp > 200 ? Math.exp((Q.temp - 300) / 38) : 0) * (fat > 0 || liq > 0 ? 1 : 1.5) * crowd;
    if (G2.flour && fat > 0 && !Q.milkIn) Q.roux += dtMin * (Q.temp > 200 ? 1 : 0.2);
    if (G2.butter) { if (Q.temp > 100) Q.melt += dtMin; if (Q.temp > 350 && liq < 15) Q.butterBurn += dtMin; }
    const ch = (G2.parmesan || 0) + (G2.cheddar || 0);
    if (ch > 0 && Q.temp > 205 && Q.level >= 3) { Q.cheeseHot += dtMin; if (Q.cheeseHot > 1) Q.grainy = true; }
    ['chicken', 'ground_beef', 'beef_chunks', 'bacon', 'shrimp', 'sausage', 'meatballs'].forEach(id => { if (G2[id]) Q.meat[id] = (Q.meat[id] || 0) + dtMin * (Q.temp > 250 ? 1 : Q.temp > 195 ? 0.55 : 0); });
    const st = S.recipe.stove;
    if (st) {
      if (st.style === 'candy') { const T2 = [SIM.ROOM, 230, 265, 345][Q.level]; Q.temp += (T2 - Q.temp) * 0.12 * dtMin; if (Q.temp > st.temp + 25) Q.burn += dtMin; }
      else if (st.style === 'melt') { const T2 = [SIM.ROOM, 135, 190, 290][Q.level]; Q.temp += (T2 - Q.temp) * 0.5 * dtMin; if (Q.temp > 150) Q.burn += dtMin * 0.8; }
      else if (st.style === 'fry') { if (Q.temp > 250 || (liq > 15 && Q.temp >= 195) || (st.eggy && Q.temp > 180)) Q.cook += dtMin * (Q.temp > 380 ? 1.3 : 1); if (liq < 15 && Q.temp > 230) Q.brown += dtMin * Math.exp((Q.temp - 400) / 45) * 0.35 * (crowd < 1 ? 0.35 : 1); if (liq < 15 && Q.temp > 430) Q.burn += dtMin * 0.6; }
      else { if (Q.temp >= 195) Q.cook += dtMin; else if (Q.temp >= 170) Q.cook += dtMin * 0.4; if (st.noBoil && Q.temp > 208 && Q.level >= 3) Q.boiled += dtMin; if (liq < 15 && Q.temp > 420) Q.burn += dtMin * 0.5; }
      Q.maxT = Math.max(Q.maxT, Q.temp);
    }
  }
  function mealVisual(dt) {
    const Mm = S.meal; if (!Mm) return; const P = Mm.pot, Q = Mm.pan;
    const boil = S.recipe.stove ? (S.recipe.stove.vessel === 'pot' && !Mm.plated && Object.keys(S.grams).length ? clamp((Q.temp - 190) / 22, 0, 1) * (S.recipe.stove.style === 'simmer' ? 1 : 0.6) : 0) : P.water && !P.drained ? clamp((P.temp - 185) / 27, 0, 1) : 0;
    const bi = R.potBubbles, n = Math.round(boil * 40); bi.count = n;
    if (n) { const m4 = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * 0.09, s = 0.4 + Math.random() * (0.6 + boil);
      m4.makeScale(s, s * .6, s).setPosition(Math.cos(a) * r, 0.096, Math.sin(a) * r); bi.setMatrixAt(i, m4); } bi.instanceMatrix.needsUpdate = true; }
    const steam = P.water && !P.drained ? clamp((P.temp - 150) / 60, 0, 1) : (P.drained && S.clock - P.drainAt < 40 ? 0.8 : 0);
    R.potSteam.material.opacity = steam * 0.28;
    const sp = R.potSteam.geometry.attributes.position; for (let i = 0; i < sp.count; i++) { let y = sp.getY(i) + dt * (0.05 + (i % 7) * 0.01); if (y > 0.45) y = 0.1; sp.setY(i, y); sp.setX(i, sp.getX(i) + Math.sin(t * 2 + i) * 0.0004); }
    sp.needsUpdate = true;
    if (R.pastaIM && !Mm.tossed) R.pastaIM.material.color.set('#e6c98a').lerp(new THREE.Color('#f3e2b4'), clamp(P.cook / 10, 0, 1));
    const G2 = S.grams, hasSauce = Object.keys(G2).some(k => k !== 'garlic' && k !== 'basil' && k !== 'salt' && k !== 'pepper');
    const stv = S.recipe.stove, inPot = stv && stv.vessel === 'pot';
    if (stv) { const c = stv.color && Object.keys(G2).length > 1 ? new THREE.Color(stv.color) : mixedColor(G2); c.lerp(new THREE.Color('#5a3418'), clamp((Q.brown || 0) * 0.3, 0, 0.55));
      const surf = inPot ? R.potWater : R.sauce; surf.visible = hasSauce && !Mm.plated; if (hasSauce) { surf.material.color.copy(c); surf.material.opacity = 1; } if (inPot) R.sauce.visible = false;
      if (R.stoveBits) R.stoveBits.visible = hasSauce && !Mm.plated && Object.keys(G2).length >= 2; }
    else { R.sauce.visible = hasSauce && !Mm.plated; if (hasSauce) R.sauce.material.color.copy(sauceColor()); }
    R.sauce.material.roughness = (G2.olive_oil || G2.butter) && !(LIQ.some(k => G2[k])) ? 0.15 : 0.35;
    R.garlicBits.visible = !!G2.garlic && !Mm.plated;
    if (G2.garlic) R.garlicMat.color.set('#f3ead2').lerp(new THREE.Color(Q.garlic > 2.6 ? '#2a1a10' : '#c8913a'), clamp(Q.garlic / (Q.garlic > 2.6 ? 3.5 : 1.6), 0, 1));
    R.butterBlob.visible = !!G2.butter && Q.melt < 0.8 && !Mm.plated; if (R.butterBlob.visible) R.butterBlob.scale.set(1.4 * (1 - Q.melt), 0.5 * (1 - Q.melt) + .05, 1 - Q.melt);
    if (stv) { R.burners[inPot ? 1 : 0].material.emissive.setRGB(Q.level * 0.3, Q.level * 0.07, 0); R.burners[inPot ? 0 : 1].material.emissive.setRGB(0, 0, 0); }
    else { R.burners[1].material.emissive.setRGB(P.level * 0.3, P.level * 0.07, 0); R.burners[0].material.emissive.setRGB(Q.level * 0.3, Q.level * 0.07, 0); }
    if (S.phase === 'cook') {
      SFX.boil(boil * 0.35);
      const liq = LIQ.some(k => G2[k]);
      SFX.sizzle(hasSauce || G2.garlic ? (liq ? clamp((Q.temp - 195) / 25, 0, 1) * 0.12 : clamp((Q.temp - 220) / 150, 0, 1) * 0.35) : 0);
    }
  }
  function stoveReadouts(ro) {
    const st = S.recipe.stove, Q = S.meal.pan, G2 = S.grams; let h = '';
    const liq = LIQ.some(k => G2[k]);
    if (st.style === 'candy' || st.style === 'melt') h += `<div class="ro"><span class="lbl">Thermometer</span><b class="lcd ${Q.temp > 150 ? 'hot' : ''}">${fmtT(Q.temp)}</b></div>` + ro('Goal', fmtT(st.temp));
    else { h += ro(st.vessel === 'pot' ? 'Pot' : 'Pan', Q.level === 0 && Q.temp < 120 ? 'Cold' : liq ? (Q.temp < 185 ? 'Warm' : Q.temp < 205 ? 'Simmering' : 'Bubbling') : (Q.temp < 150 ? 'Warming up' : Q.temp < 280 ? 'Sizzling' : Q.temp < 380 ? 'Hot' : 'Smoking!'));
      h += ro('Cooked', fmtClock((Q.cook || 0) * 60) + ' / ' + st.min + ':00');
      if (st.style === 'fry') { const b = Q.brown || 0; h += ro('Color', b < .3 ? 'Pale' : b < 1.4 ? 'Golden' : b < 2.4 ? 'Deep brown' : 'Burnt'); } }
    if (G2.garlic) h += ro('Garlic', Q.garlic < .3 ? 'Raw' : Q.garlic < 1.6 ? 'Golden' : Q.garlic < 2.6 ? 'Getting dark' : 'Burnt');
    return h;
  }
  function mealReadouts(ro) {
    const Mm = S.meal, P = Mm.pot, Q = Mm.pan, G2 = S.grams;
    let h = '';
    if (S.recipe.stove) return stoveReadouts(ro);
    h += ro('Pot', !P.water ? 'Empty' : P.drained ? 'Drained' : P.temp < 120 ? 'Cold water' : P.temp < 180 ? 'Warm' : P.temp < 205 ? 'Simmering' : 'Rolling boil');
    if (P.added) h += ro('Pasta', fmtClock(P.cook * 60) + ' / ' + PASTAS[P.type].min + ':00');
    if (P.reserved) h += ro('Pasta water', P.reserved + ' g saved');
    const liq = LIQ.some(k => G2[k]);
    h += ro('Pan', Q.level === 0 && Q.temp < 120 ? 'Cold' : liq ? (Q.temp < 185 ? 'Warm' : Q.temp < 205 ? 'Simmering' : 'Bubbling hard') : (Q.temp < 150 ? 'Warming up' : Q.temp < 280 ? 'Sizzling' : Q.temp < 380 ? 'Hot' : 'Smoking!'));
    if (G2.garlic) h += ro('Garlic', Q.garlic < .3 ? 'Raw' : Q.garlic < 1.6 ? 'Golden' : Q.garlic < 2.6 ? 'Getting dark' : 'Burnt');
    if (liq || G2.parmesan || G2.cheddar) { const th = sauceThick(); h += ro('Sauce', th < .45 ? 'Thin' : th < .75 ? 'A little thin' : th < 1.4 ? 'Coats a spoon' : th < 1.8 ? 'Thick' : 'Gloopy'); }
    return h;
  }

  // =====================================================================
  //                               FINISH
  // =====================================================================
  function finish() {
    if (S.phase === 'done') return;
    S.phase = 'done'; S.tech.topped = S.topped; S.tech.sprinkled = S.sprinkled; S.tech.folds = S.folds; S.tech.layered = S.layered; S.tech.stuffed = S.stuffed; S.tech.rolled = S.rolledUp; S.tech.layer = S.layer; S.tech.soak = S.soak; S.tech.tower = S.tower;
    if (S.pizza) Object.assign(S.tech, {sauce: S.pizza.sauce, cheese: S.pizza.cheese, tops: Object.keys(S.pizza.tops).length > 0, rollThick: S.tech.rollThick});
    if (S.method === 'macaron') S.tech.feetCount = S.items.filter(i => i.feet && i.maxTi > 150).length;
    if (S.pop) S.tech.pop = {frost: S.pop.frost, balls: S.pop.balls.length, sticks: S.pop.sticks, dipped: S.pop.dipped, fell: S.pop.fell, sprinkled: S.pop.sprinkled, chilled: S.pop.chilled};
    S.tech.thick = S.method === 'cutout' && S.items.length ? S.items.reduce((t, i) => t + i.thick, 0) / S.items.length : S.thick; S.tech.torn = S.torn; S.tech.rerolls = S.rerolls; S.tech.chilled = S.chilled; S.tech.greased = S.tech.greased ?? S.greased;
    const res = S.method === 'meal' ? SIM.judgeMeal({recipe: S.recipe, grams: S.grams, meal: S.meal, thick: sauceThick()})
      : S.method === 'chill' || S.method === 'drink' ? SIM.judgeSimple(simpleCtx())
      : SIM.judge({recipe: S.recipe, free: S.free, method: S.method, grams: S.grams, tech: S.tech, items: S.items, decorated: S.decorated});
    S.result = res;
    if (!S.free) saveBest(S.recipe.id, res.stars);
    SFX.jingle(res.stars);
    showResults();
    renderAll();
  }
  function simpleCtx() {
    const R0 = S.recipe, C = S.chillStep || {}, checks = [];
    checks.push({pass: S.recipe.noMix || S.mix > 0.85, good: 'Mixed smooth', bad: S.mix > 0.6 ? 'Not quite mixed' : 'Lumpy — mix more', pen: .08, third: .2});
    if (S.method === 'chill') {
      checks.push({pass: !!C.chilled, good: 'Chilled + set', bad: 'Didn’t chill it — kinda melty', pen: .15, third: .4});
      if (R0.form === 'dip') { checks.push({pass: !!C.dipped, good: 'Dipped in chocolate', bad: 'Never dipped them', pen: .25, third: .3}); if (C.drizzled) checks.push({pass: true, good: 'Fancy drizzle'}); }
    } else if (R0.drink === 'shake') {
      const tot = S.totalStrokes || 0; checks.push({pass: tot >= 6, good: 'Thick + smooth', bad: 'Chunky — blend it longer', pen: .12, third: .35});
      const r = (S.grams.ice_cream || 0) / Math.max(1, S.grams.milk || 1); if (!R0.ing.ice_cream) {} else if (r > 4) checks.push({pass: false, bad: 'Too thick to sip', pen: .05, third: .2}); else if (r < 1.2) checks.push({pass: false, bad: 'Thin + watery', pen: .05, third: .25});
    } else {
      checks.push({pass: !!C.churned, good: 'Churned until creamy', bad: 'Never churned — icy', pen: .3, third: .5});
      checks.push({pass: !!C.frozen, good: 'Firm, scoopable', bad: 'Soft-serve vibes (needed to freeze)', pen: .05, third: .1});
    }
    return {recipe: R0, grams: S.grams, checks, thirdLabel: S.method === 'drink' ? 'Texture' : 'Set'};
  }
  function dishName() {
    if (!S.free) return S.recipe.name;
    const g = S.grams, parts = [];
    if (g.gel_colors) parts.push('Unicorn');
    if (g.peanut_butter) parts.push('Peanut Butter');
    if (g.oats) parts.push('Oatmeal');
    if (g.pumpkin) parts.push('Pumpkin');
    if (g.banana) parts.push('Banana');
    if (g.molasses && (g.ginger || g.cinnamon)) parts.push('Gingerbread');
    else { if (g.chips) parts.push('Chocolate Chip'); else if (g.cocoa) parts.push('Chocolate');
      if (g.cinnamon && !g.ginger) parts.push('Cinnamon'); if (g.ginger && !g.molasses) parts.push('Ginger'); }
    const kind = {scoop: 'Cookies', cutout: 'Cutout Cookies', griddle: 'Pancakes', loaf: 'Bread', muffin: 'Cupcakes'}[S.method] ||
      (S.recipe.id === 'brownies' ? 'Bars' : S.recipe.id === 'banana' ? 'Loaf Cake' : 'Cake');
    return 'Mystery ' + (parts.join(' ') + ' ' + kind).trim();
  }
  function showResults() {
    const r = S.result;
    $('resName').textContent = dishName();
    let st = ''; for (let i = 1; i <= 5; i++) st += r.stars >= i ? '★' : r.stars >= i - .5 ? '<span style="opacity:.55">★</span>' : '<span class="dim">★</span>';
    $('resStars').innerHTML = st;
    $('resVerdict').textContent = VERDICTS.find(v => r.stars >= v[0])[1];
    $('resBars').innerHTML = Object.entries(r.scores).map(([k, v]) => `<div class="bar"><span>${k}</span><div class="meter"><i style="width:${Math.round(v * 100)}%;background:${v > .8 ? 'var(--good)' : v > .5 ? 'var(--warn)' : 'var(--bad)'}"></i></div><em>${Math.round(v * 100)}</em></div>`).join('');
    const notes = r.notes.slice().sort((a, b) => (a.good === b.good ? 0 : a.good ? 1 : -1));
    const TIPS = [
      ['Skipped creaming', 'Add only the butter + sugar first, beat with the hand mixer until Creaming says Light + fluffy, then add the rest'],
      ['Could’ve creamed', 'Keep beating the butter + sugar until Creaming says Light + fluffy before anything else goes in'],
      ['Cold butter', 'Pick Softened when you grab the butter'], ['Melted butter', 'Pick Softened when you grab the butter'],
      ['Butter should’ve', 'Pick Melted when you grab the butter'],
      ['Streaks of unmixed', 'Keep stirring until Batter says Just combined'], ['Not fully mixed', 'A few more stirs, until Batter says Just combined'], ['Not mixed enough', 'Keep stirring until it says Just combined'],
      ['Pockets of dry flour', 'Stir until the dry flour is gone, lumps are fine'],
      ['Overmixed', 'Once the flour is in, use the spatula and stop as soon as Batter says Just combined'], ['A little overmixed', 'Stop right when Batter says Just combined'],
      ['Crunchy… that’s eggshell', 'Hit Fish out shell after cracking'], ['Stuck to the pan', 'Grease the pan before the batter goes in'],
      ['Oven wasn’t preheated', 'Wait for the oven to beep before loading'], ['Cookies spread into each other', 'Space the dough balls farther apart'],
      ['Overbeaten', 'Mix gently once the eggs are in, the spatula is safest'], ['Roof slid off', 'Hit Let it set before the roof goes on'], ['Not enough pieces', 'Cut at least 6: 2 ends, 2 walls, 2 roof'], ['Cracked down the middle', 'Use the water bath + don’t overbake'],
    ];
    const tipFor = t => { const m = TIPS.find(([k]) => t.startsWith(k)); return m ? `<small class="tip">${m[1]}</small>` : ''; };
    $('resNotes').innerHTML = notes.map(n => `<li class="${n.good ? 'good' : 'bad'}">${n.t}${n.good ? '' : tipFor(n.t)}</li>`).join('');
    $('btnDecorate').classList.toggle('hidden', S.method === 'meal' && !S.recipe.stove);
    $('btnSlice').classList.toggle('hidden', !sliceKind() || !!S.sliced);
    $('results').classList.remove('hidden');
  }
  $('btnSlice').onclick = () => cutSlice();
  $('btnLook').onclick = () => { $('results').classList.add('hidden'); $('btnBackRes').classList.remove('hidden'); };
  $('btnBackRes').onclick = () => { $('results').classList.remove('hidden'); $('btnBackRes').classList.add('hidden'); };
  $('btnAgain').onclick = () => start(S.free ? RECIPES[0] : S.recipe, S.free);
  $('btnHome').onclick = () => toMenu();
  $('btnPic').onclick = () => {
    $('results').classList.add('hidden'); $('hud').classList.add('hidden');
    requestAnimationFrame(() => { renderer.render(scene, camera);
      const a = document.createElement('a'); a.download = dishName().replace(/\s+/g, '-').toLowerCase() + '.png'; a.href = renderer.domElement.toDataURL('image/png'); a.click();
      $('results').classList.remove('hidden'); $('hud').classList.remove('hidden'); });
  };
  function toMenu() { if (MP.on) mpLeave();
    SFX.boil(0);
    SFX.sizzle(0); SFX.mixer(false); SFX.pourStop(); SFX.rolling(false); if (R.ghost) R.ghost.visible = false;
    S = null; $('hud').classList.add('hidden'); $('results').classList.add('hidden'); $('btnBackRes').classList.add('hidden'); $('decorate').classList.add('hidden');
    resetWorld(); buildTitle(); $('title').classList.remove('hidden'); goView('title');
  }

  // =====================================================================
  //                               DECORATE
  // =====================================================================
  const deco = {idx: 0, color: ICING[0], size: 8, canvases: [], drawing: false, last: null};
  $('btnDecorate').onclick = () => enterDeco();
  function openDecorate() {
    $('results').classList.add('hidden'); $('decorate').classList.remove('hidden');
    const cs = $('decoColors'); cs.innerHTML = '';
    ICING.forEach(c => { const b = document.createElement('button'); b.style.background = c; if (c === deco.color) b.className = 'on';
      b.onclick = () => { deco.color = c; [...cs.children].forEach(x => x.classList.remove('on')); b.classList.add('on'); }; cs.appendChild(b); });
    S.items.forEach(it => { if (!it.decoCanvas) { it.decoCanvas = TX.cv(512, 512); } });
    deco.idx = 0; drawDeco();
  }
  document.querySelectorAll('#decorate [data-size]').forEach(b => b.onclick = () => {
    deco.size = +b.dataset.size; document.querySelectorAll('#decorate [data-size]').forEach(x => x.classList.toggle('on', x === b)); });
  function decoTransform(it) {
    const bb = it.info.bb, w = bb.max.x - bb.min.x, h = bb.max.y - bb.min.y, s = 560 / Math.max(w, h);
    return {s, ox: 320 - (bb.min.x + w / 2) * s, oy: 320 + (bb.min.y + h / 2) * s};
  }
  function drawDeco() {
    const it = S.items[deco.idx]; if (!it) return;
    $('decoIdx').textContent = (deco.idx + 1) + ' / ' + S.items.length;
    const c = $('decoCanvas'), g = c.getContext('2d');
    g.fillStyle = '#f3e6dc'; g.fillRect(0, 0, 640, 640);
    const {s, ox, oy} = decoTransform(it);
    const path = new Path2D(); it.info.pts.forEach((p, i) => { const x = ox + p.x * s, y = oy - p.y * s; i ? path.lineTo(x, y) : path.moveTo(x, y); }); path.closePath();
    g.save(); g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 18; g.shadowOffsetY = 6;
    g.fillStyle = '#' + it.mesh.material[0].color.getHexString(); g.fill(path); g.restore();
    g.save(); g.clip(path); g.globalAlpha = .18;
    for (let i = 0; i < 300; i++) { g.fillStyle = Math.random() < .5 ? '#000' : '#fff'; g.beginPath(); g.arc(Math.random() * 640, Math.random() * 640, Math.random() * 2.2, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    g.drawImage(it.decoCanvas, 0, 0, 640, 640);
    g.restore();
    deco.path = path;
  }
  const dc = $('decoCanvas');
  function decoPos(e) { const r = dc.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * 640, (e.clientY - r.top) / r.height * 640]; }
  function pipe(a, b) {
    const it = S.items[deco.idx], g = it.decoCanvas.getContext('2d'), k = 512 / 640;
    g.save(); g.scale(k, k); g.clip(deco.path);
    g.strokeStyle = deco.color; g.lineWidth = deco.size; g.lineCap = g.lineJoin = 'round';
    g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 2; g.shadowOffsetY = 1.5;
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.shadowColor = 'transparent'; g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = deco.size * .3;
    g.beginPath(); g.moveTo(a[0] - deco.size * .15, a[1] - deco.size * .15); g.lineTo(b[0] - deco.size * .15, b[1] - deco.size * .15); g.stroke();
    g.restore(); it.decorated = true; drawDeco();
  }
  dc.addEventListener('pointerdown', e => { deco.drawing = true; deco.last = decoPos(e); pipe(deco.last, [deco.last[0] + .1, deco.last[1]]); dc.setPointerCapture(e.pointerId); });
  dc.addEventListener('pointermove', e => { if (!deco.drawing) return; const p = decoPos(e); pipe(deco.last, p); deco.last = p; });
  dc.addEventListener('pointerup', () => deco.drawing = false);
  $('decoFlood').onclick = () => { const it = S.items[deco.idx], g = it.decoCanvas.getContext('2d'), k = 512 / 640;
    g.save(); g.scale(k, k); g.clip(deco.path); g.fillStyle = deco.color; g.globalAlpha = .95;
    const {s, ox, oy} = decoTransform(it); g.translate(320, 320); g.scale(.9, .9); g.translate(-320, -320); g.fill(deco.path); g.restore(); it.decorated = true; drawDeco(); };
  $('decoSprinkle').onclick = () => { const it = S.items[deco.idx], g = it.decoCanvas.getContext('2d'), k = 512 / 640;
    g.save(); g.scale(k, k); g.clip(deco.path);
    const cols = ['#ff4d6d', '#ffd24a', '#5ad18a', '#6ab8ff', '#ffffff', '#e8679a'];
    for (let i = 0; i < 160; i++) { g.save(); g.translate(Math.random() * 640, Math.random() * 640); g.rotate(Math.random() * 6.3);
      g.fillStyle = cols[i % cols.length]; g.beginPath(); g.roundRect ? g.roundRect(-6, -2, 12, 4, 2) : g.rect(-6, -2, 12, 4); g.fill(); g.restore(); }
    g.restore(); it.decorated = true; drawDeco(); };
  $('decoDots').onclick = () => { const it = S.items[deco.idx], g = it.decoCanvas.getContext('2d'), k = 512 / 640;
    g.save(); g.scale(k, k); g.clip(deco.path);
    const {s, ox, oy} = decoTransform(it);
    [[0, 0.5], [0, -0.6], [0, -1.7]].forEach(([x, y], i) => { g.fillStyle = ['#d6303a', '#2e8b57', '#ffd24a'][i];
      g.beginPath(); g.arc(ox + x * s, oy - y * s, s * .32, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.arc(ox + x * s - s * .1, oy - y * s - s * .1, s * .09, 0, 7); g.fill(); });
    g.restore(); it.decorated = true; drawDeco(); };
  $('decoClear').onclick = () => { const it = S.items[deco.idx]; it.decoCanvas.getContext('2d').clearRect(0, 0, 512, 512); it.decorated = false; drawDeco(); };
  $('decoPrev').onclick = () => { deco.idx = (deco.idx - 1 + S.items.length) % S.items.length; drawDeco(); };
  $('decoNext').onclick = () => { deco.idx = (deco.idx + 1) % S.items.length; drawDeco(); };
  $('decoDone').onclick = () => {
    // paint icing onto the 3D cookies
    S.items.forEach(it => {
      if (!it.decorated) return;
      const c = TX.cv(512, 512), g = c.getContext('2d');
      g.fillStyle = '#' + it.mesh.material[0].color.getHexString(); g.fillRect(0, 0, 512, 512);
      g.drawImage(it.decoCanvas, 0, 0);
      const t = TX.tex(c); const {s, ox, oy} = decoTransform(it); const k = 512 / 640;
      // cap uv = shape coords (cm). map to canvas px: px = ox + x*s ; u = px/640 ; v = 1 - py/640 with py = oy - y*s
      t.repeat.set(s / 640, s / 640); t.offset.set(ox / 640, 1 - oy / 640);
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      it.mesh.material[0].map = t; it.mesh.material[0].color.set(0xffffff); it.mesh.material[0].needsUpdate = true;
    });
    S.decorated = S.items.some(i => i.decorated);
    if (S.decorated) {
      const res = SIM.judge({recipe: S.recipe, free: S.free, method: S.method, grams: S.grams, tech: S.tech, items: S.items, decorated: true});
      S.result = res; if (!S.free) saveBest(S.recipe.id, res.stars);
    }
    $('decorate').classList.add('hidden'); goView('rack'); showResults();
  };

  // =====================================================================
  //                               INPUT
  // =====================================================================
  const cvs = renderer.domElement;
  let lastHover = 0;
  cvs.addEventListener('pointermove', e => {
    const dx = e.clientX - mouse.x, dy = e.clientY - mouse.y;
    mouse.x = e.clientX; mouse.y = e.clientY;
    if (!S) return;
    if (mouse.down) drag(e, Math.hypot(dx, dy));
    cutterGhost(e);
    const now = performance.now(); if (now - lastHover < 60) return; lastHover = now;
    // hover
    const h = K.pickAt(e.clientX, e.clientY);
    const tipEl = $('tip');
    const hv = h && hoverable(h.id) ? h : null;
    if ((hv && hv.obj) !== (hover && hover.obj)) { K.highlight(hover && hover.obj, false); hover = hv; K.highlight(hover && hover.obj, true); }
    if (hv && hv.obj.userData.tip) { tipEl.style.display = 'block'; tipEl.style.left = e.clientX + 'px'; tipEl.style.top = e.clientY + 'px'; tipEl.textContent = tipFor(hv); }
    else tipEl.style.display = 'none';
    cvs.style.cursor = hv ? 'pointer' : 'default';
  });
  function hoverable(id) {
    if (S.phase === 'cook') return id.startsWith('ing:');
    if (S.phase === 'prep') return id.startsWith('ing:') || id.startsWith('tool:') || id === 'scale' || (id === 'bowl' && S.tool);
    if (S.phase === 'shape') return id === 'tray' && (S.method === 'scoop' || S.method === 'macaron' || S.method === 'choux') || id === 'dough' || id === 'pan';
    if (S.phase === 'bake') return id === 'ovenDoor' || id === 'skillet';
    return false;
  }
  function tipFor(h) {
    const id = h.id;
    if (id.startsWith('ing:')) { const i = id.slice(4); return ING[i].name + (S.grams[i] ? ' · ' + amountStr(i, S.grams[i]) + ' in' : ''); }
    return h.obj.userData.tip;
  }
  cvs.addEventListener('pointerdown', e => {
    mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; lastMix = null; mixerOn = false; SFX.unlock();
    if (!S) return;
    const h = K.pickAt(e.clientX, e.clientY);
    click(h, e);
  });
  addEventListener('pointerup', () => { decoUp(); mouse.down = false; mixerOn = false; rolling = false; SFX.mixer(false); SFX.rolling(false); if (S && S.pour) setPour(false); });

  let rolling = false;
  function click(h, e) {
    if (S.phase === 'decorate') { decoDown(e); return; }
    const id = h && h.id;
    if (S.phase === 'cook') { if (id && id.startsWith('ing:')) holdIngredient(id.slice(4)); return; }
    if (S.phase === 'prep') {
      if (!id) return;
      if (id.startsWith('ing:')) holdIngredient(id.slice(4));
      else if (id.startsWith('tool:')) setTool(id.slice(5));
      else if (id === 'scale') tare();
      else if (id === 'bowl' && S.tool === 'mixer') { mixerOn = true; SFX.mixer(true); }
      else if (id === 'bowl' && S.held && ING[S.held].measure === 'pour' && metric) setPour(true);
    } else if (S.phase === 'shape') {
      if (S.method === 'scoop' && id === 'tray') scoopOne(h.point);
      else if (S.method === 'scoop' && id === 'bowl') scoopOne();
      if (S.method === 'cutout' && id === 'dough') {
        if (S.tool === 'cutter') cutAt(h.point); else { S.tool = 'pin'; rolling = true; renderActions(); }
      }
      if ((S.method === 'loaf' || S.method === 'rolls' || S.method === 'pizza') && id === 'dough') rolling = true;
      if ((S.method === 'macaron' || S.method === 'choux') && id === 'tray') pipeShell(h.point);
      if (S.method === 'muffin' && id === 'pan') { const lp = S.pan.worldToLocal(h.point.clone()); let best = -1, bd = 0.05;
        S.pan.userData.cups.forEach(([x, z], i) => { const d = Math.hypot(lp.x - x, lp.z - z); if (d < bd) { bd = d; best = i; } }); addCup(best); }
    } else if (S.phase === 'bake') {
      if (id === 'ovenDoor') ovenDoor(!S.oven.open);
      if (S.method === 'griddle') {
        if (!id || id === 'ovenDoor') { if (S.recipe.fry || S.recipe.waffle) { const pans = S.items.filter(p => p.where === 'pan'); if (pans.length) { S.selCake = pans[0]; renderActions(); } } }
        const p = S.items.find(p => p.where === 'pan' && h && isChild(h, p.mesh));
        if (p) { S.selCake = p; renderActions(); }
        else if (id === 'skillet') {
          // pick nearest pancake to the click point
          let best = null, bd = 1;
          S.items.filter(p => p.where === 'pan').forEach(p => { const wp = p.mesh.getWorldPosition(new THREE.Vector3()); const d = wp.distanceTo(h.point); if (d < bd && d < p.r * 1.3) { bd = d; best = p; } });
          if (best) { S.selCake = best; renderActions(); }
          else pourPancake(h.point);
        }
      }
    }
  }
  function isChild(h, mesh) { let o = h.obj; return false; }

  function drag(e, dist) {
    if (!S) return;
    if (S.phase === 'decorate') { decoMove(e); return; }
    if (S.phase === 'prep' && S.tool && S.tool !== 'mixer') {
      const p = K.rayPlane(e.clientX, e.clientY, R.bowl.position.y + 0.06);
      if (!p) return;
      const c = R.bowl.position; const dx = p.x - c.x, dz = p.z - c.z, r = Math.hypot(dx, dz);
      if (r > 0.2) return;
      const ang = Math.atan2(dz, dx);
      if (lastMix !== null) { let da = ang - lastMix; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
        stroke(Math.abs(da) / (2 * Math.PI) * clamp(r / 0.05, 0.3, 1.2)); }
      lastMix = ang; stirAngle = ang; SFX.swish(clamp(dist / 20, 0, 1));
      toolFollow(p);
    }
    if (S.phase === 'shape' && S.method === 'cutout' && rolling && S.tool === 'pin') {
      const p = K.rayPlane(e.clientX, e.clientY, TOP + 0.03); if (!p) return;
      R.pin.position.set(p.x, TOP + S.thick / 1000 + 0.028, p.z); R.pin.rotation.y = 0;
      const pr = Math.hypot(p.x - R.dough.position.x, p.z - R.dough.position.z);
      if (pr < S.discR + 0.03 && !S.cuts.length) { rollTick(dist / 900); R.pin.rotation.x += dist * 0.02; SFX.rolling(dist > 1); } else SFX.rolling(false);
      if (S.cuts.length && !S.warnRoll) { S.warnRoll = true; toast('Move the cutouts to the tray first'); }
    }
    if (S.phase === 'shape' && (S.method === 'rolls' || S.method === 'pizza') && rolling && S.rollStage === 'knead') { kneadTick(dist / 260); if (dist > 4) SFX.thud(); }
    if (S.phase === 'shape' && (S.method === 'rolls' || (S.method === 'pizza' && !S.pizza.sauce)) && rolling && S.rollStage === 'roll' && S.sheet) {
      const p = K.rayPlane(e.clientX, e.clientY, TOP + 0.03); if (p) { R.pin.position.set(p.x, TOP + S.thick / 1000 + 0.028, p.z); R.pin.rotation.x += dist * 0.02;
        const {L, W} = sheetDims(); if (Math.abs(p.x - R.dough.position.x) < L / 200 + 0.03 && Math.abs(p.z - R.dough.position.z) < W / 200 + 0.03 && S.thick > 2) {
          S.thick = Math.max(2, S.thick - (S.thick - 1.5) * 0.36 * dist / 900); updateSheet(); renderReadouts(); SFX.rolling(dist > 1); } } }
    if (S.phase === 'shape' && S.method === 'loaf' && rolling && S.loafStage === 'knead') { kneadTick(dist / 260); if (dist > 4) SFX.thud(); }
  }
  function toolFollow(p) {
    const g = R.tools[S.tool]; if (!g) return;
    const c = R.bowl.position;
    const v = new THREE.Vector3(p.x - c.x, 0, p.z - c.z); if (v.length() > 0.1) v.setLength(0.1);
    g.position.set(c.x + v.x, c.y + bowlLevel() + 0.07, c.z + v.z);
    g.rotation.set(0, 0, 0.15 * Math.sign(v.x || 1));
  }

  // keyboard
  addEventListener('keydown', e => {
    if (!S) return;
    if (e.code === 'Space' && S.held && ING[S.held].measure === 'pour' && !S.pour) { e.preventDefault(); setPour(true); }
    if (e.code === 'Escape') { if (S.held) putBack(); else if (S.tool) setTool(null); }
  });
  addEventListener('keyup', e => { if (S && e.code === 'Space' && S.pour) setPour(false); });

  // =====================================================================
  //                               LOOP
  // =====================================================================
  const clock = new THREE.Clock();
  let roTimer = 0, t = 0;
  let lastFrame = 0;
  function loop() {
    requestAnimationFrame(loop);
    const now = performance.now();
    if (now - lastFrame < (R.gfx === 'high' ? 15 : 32)) return; // cap fps (30 on low/med, 60 on high)
    lastFrame = now;
    const dt = Math.min(clock.getDelta(), 0.05); t += dt;
    // camera
    if (camAnim) { camAnim.t = Math.min(1, camAnim.t + dt / 0.9); const k = camAnim.t < .5 ? 2 * camAnim.t * camAnim.t : 1 - Math.pow(-2 * camAnim.t + 2, 2) / 2;
      camera.position.lerpVectors(camAnim.from, camAnim.to, k); camTarget.lerpVectors(camAnim.fromT, camAnim.toT, k); if (camAnim.t >= 1) camAnim = null; }
    if (!S && curView === 'title') { const a = Math.sin(t * 0.15) * 0.25; camera.position.set(K.views.title.pos.x + a, K.views.title.pos.y, K.views.title.pos.z); }
    camera.lookAt(camTarget);
    // ambience
    const sp = R.snow.geometry.attributes.position;
    if (Math.floor(t * 30) % 2) for (let i = 0; i < sp.count; i++) { let y = sp.getY(i) - dt * (0.08 + (i % 5) * 0.015); if (y < 1.0) y = 2.4; sp.setY(i, y); sp.setX(i, sp.getX(i) + Math.sin(t + i) * 0.0003); }
    sp.needsUpdate = true;
    R.bulbs.forEach((b, i) => b.material.emissiveIntensity = 1.6 + Math.sin(t * 2 + i * 1.7) * 0.6);
    { const open = curView === 'fridge' || (S && S.held && S.heldFrom === 'fridge'); R.fridgeDoor.rotation.y = lerp(R.fridgeDoor.rotation.y, open ? -1.9 : 0, 0.12); R.fridgeLight.intensity = open ? 0.9 : 0;
      const copen = curView === 'cabinet' || (S && S.held && S.heldFrom === 'cabinet'); R.cabDoors.forEach(d => d.rotation.y = lerp(d.rotation.y, copen ? -1.7 : 0, 0.12)); R.cabLight.intensity = copen ? 0.7 : 0;
      if (R.flames) R.flames.forEach((f, i) => { const k = 0.85 + Math.sin(t * 13 + i * 2.1) * 0.12 + Math.random() * 0.05; f.scale.set(k, k * (1 + Math.sin(t * 9 + i) * 0.1), k); });
      if (R.smoke) R.smoke.forEach(s => { s.position.y += dt * 0.04; s.material.opacity = Math.max(0, s.material.opacity - dt * 0.25); s.scale.multiplyScalar(1 + dt * 0.6); }); }

    if (S) {
      const gdt = dt * speed;           // game seconds
      const gmin = gdt / 60;
      if (S.phase !== 'done' && S.phase !== 'prep' && S.phase !== 'method') S.clock += gdt;
      // prep
      if (S.dumpT > 0) S.dumpT -= dt;
    if (S.held) { const g = R.ing[S.held]; heldPose(g, S.pour || S.dumpT > 0 ? (ING[S.held].liquid ? 1.6 : 1.2) : 0.35, dt); }
      if (S.pour) pourTick(dt);
      if (mixerOn && S.tool === 'mixer' && mouse.down) {
        stroke(dt * 3.5); stirAngle += dt * 25;
        const g = R.tools.mixer, c = R.bowl.position; g.position.set(c.x + Math.cos(stirAngle) * 0.03, c.y + bowlLevel() + 0.02, c.z + Math.sin(stirAngle) * 0.03);
      } else if (S.tool === 'mixer' && S.phase === 'prep') {
        const g = R.tools.mixer, c = R.bowl.position; g.position.lerp(new THREE.Vector3(c.x, c.y + 0.2, c.z + 0.02), 0.1);
      }
      if (S.tool === 'whisk' || S.tool === 'spatula') { const g = R.tools[S.tool]; if (!mouse.down) { const c = R.bowl.position; g.position.lerp(new THREE.Vector3(c.x + 0.05, c.y + 0.16, c.z + 0.03), 0.1); } }
      particles(dt);
      if (contentsDirty || S.pour) { updateContents(); contentsDirty = false; }
      // shape
      if (S.panPour) panTick(dt); else if (S.phase === 'shape' && S.method === 'pan') R.bowl.rotation.z = lerp(R.bowl.rotation.z, 0, 0.1);
      if (S.phase === 'shape' && S.method === 'loaf' && S.loafStage === 'proof') proofTick(gmin);
      if (S.phase === 'shape' && S.method === 'cutout' && S.tool !== 'pin') R.pin.position.lerp(R.pin.userData.home, 0.1);
      // bake
      if (S.phase === 'bake' || S.phase === 'shape') {
        if (S.method !== 'griddle') ovenTick(gmin);
      }
      if (S.method === 'griddle' && S.phase === 'bake') stoveTick(gmin);
      if (S.method === 'meal') { if (S.phase === 'cook') mealTick(gmin); mealVisual(dt); }
      // drop-in bounce, batter spreading, cooling + steam
      S.items.forEach(it => {
        if (it.dropT !== undefined && it.dropT < 1) { if (it.baseY === undefined) it.baseY = it.mesh.position.y; it.dropT = Math.min(1, it.dropT + dt * 3.2);
          const k = it.dropT, b = k < .6 ? 1 - Math.pow(k / .6, 2) : Math.abs(Math.sin((k - .6) / .4 * Math.PI)) * 0.12 * (1 - k); it.mesh.position.y = it.baseY + b * 0.07; }
        if (it.spreadT !== undefined && it.spreadT < 1) { it.spreadT = Math.min(1, it.spreadT + dt * 1.8); const e = 1 - Math.pow(1 - it.spreadT, 3); it.mesh.scale.x = it.mesh.scale.z = 0.3 + 0.7 * e; }
      });
      if (S.phase !== 'bake' && S.phase !== 'shape' && S.phase !== 'prep' && S.phase !== 'cook' && S.items.length && S.method !== 'meal') {
        S.items.forEach(it => { if (it.Ti === undefined) return; it.Ti += (SIM.ROOM - it.Ti) * 0.035 * gmin * 10 * (it.kf || 1); });
        steamT += dt; if (steamT > 0.12) { steamT = 0; const hot = S.items.filter(it => it.Ti > 125 && it.mesh.visible); if (hot.length) { const it = hot[(Math.random() * hot.length) | 0]; const p = it.mesh.getWorldPosition(new THREE.Vector3()); p.y += 0.03; K.steam(p, Math.min(1, (it.Ti - 110) / 60)); } }
      }
      if (S.method === 'meal' && S.phase === 'cook' && S.meal) { const Q = S.meal.pan; steamT += dt; if (steamT > 0.2 && Q.temp > 190 && Object.keys(S.grams).length) { steamT = 0; const st = S.recipe.stove; const p = (st && st.vessel === 'pot' ? R.pot : R.skillet).getWorldPosition(new THREE.Vector3()); p.y += st && st.vessel === 'pot' ? 0.12 : 0.03; K.steam(p, 0.7); } }
      if (S.method === 'griddle' && S.phase === 'bake') { steamT += dt; const on = S.items.filter(p => p.where === 'pan'); if (steamT > 0.25 && on.length && S.stove.temp > 280) { steamT = 0; const it = on[(Math.random() * on.length) | 0]; const p = it.mesh.getWorldPosition(new THREE.Vector3()); p.y += 0.02; K.steam(p, 0.6); } }
      // pancake flip animation
      S.items.forEach(p => { if (p.pancake && p.flipAnim !== undefined && p.flipAnim < 1) { p.flipAnim = Math.min(1, p.flipAnim + dt * 3);
        p.mesh.position.y = 0.004 + Math.sin(p.flipAnim * Math.PI) * 0.08; p.mesh.rotation.x = p.flipAnim < 1 ? (1 - p.flipAnim) * Math.PI : 0; } });
      // oven visuals
      const o = S.oven;
      R.oven.door.rotation.x = lerp(R.oven.door.rotation.x, o.open ? 1.35 : 0, 0.12);
      R.ovenLight.intensity = (o.light || o.open) ? 0.9 : o.heating ? 0.35 : 0;
      R.oven.element.material.emissive.setRGB(o.heating ? 0.9 : 0, o.heating ? 0.22 : 0, 0);
      if (S.method !== 'griddle') { roTimer += dt; if (roTimer > 0.4) { roTimer = 0;
        K.drawOvenLCD(o.set ? fmtT(o.temp).replace('°', '') : 'OFF', o.timer > 0 ? fmtClock(o.timer) : '', o.temp > 150); } }
      // readouts / clock
      $('clock').textContent = fmtClock(S.clock);
      if ((S.pour || S.panPour || mouse.down || S.phase === 'bake' || (S.phase === 'shape' && S.method === 'loaf')) && Math.floor(t * 8) !== Math.floor((t - dt) * 8)) { renderReadouts(); updateRecipeCard(); }
      if (S.phase === 'prep' && Math.floor(t * 8) !== Math.floor((t - dt) * 8)) K.drawScale(metric ? total() - S.tareOff : (total() - S.tareOff) / 28.35, metric ? 'g' : 'oz');
      // pancake selection highlight
    }
    shadowT += dt; if (shadowT > 0.25) { shadowT = 0; renderer.shadowMap.needsUpdate = true; }
    K.steamTick(dt);
    renderer.render(scene, camera);
  }
  let shadowT = 0, steamT = 0;

  // ---------- boot ----------
  buildTitle(); renderSpeeds();
  $('loading').classList.add('hidden');
  goView('title', true);
  loop();
  window.__bake = {get camBusy() { return !!camAnim; }, get S() { return S; }, get camera() { return camera; }, start, K, SIM, toShape, toBake, finish, scoopOne, loadOven, unloadOven, ovenDoor, addIng, stroke, setTool, pickMethod, pourPancake, flipCake, plateCake, serveStack, cutAt, rollTick, toLoafPan, kneadTick, goView, updatePanFill, renderAll,
    setSpeed: s => speed = s, tick: (sec) => { const st = speed; speed = 1; for (let i = 0; i < sec * 20; i++) { const gmin = 0.05 / 60; if (S.method === 'meal') mealTick(gmin); else if (S.method === 'griddle') stoveTick(gmin); else ovenTick(gmin); if (S.loafStage === 'proof' && S.phase === 'shape') proofTick(gmin); } speed = st; }};
})();
