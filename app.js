const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const uid = p => p + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

const CORNERS = { tl: 'Top left', tr: 'Top right', bl: 'Bottom left', br: 'Bottom right' };
const MIN = 110, MAX = 300, MAX_PETS = 6;
const LINES = ['Still here!', 'Nice typing.', 'Water break?', 'I’ve got this corner.', 'Sit up straight!', 'Did you save?', 'High five!', 'You’re doing great.'];
const TABS = {
  Head: { head: 'Headgear', hair: 'Hair (hidden by some headgear)', top: 'On top' },
  Face: { eyes: 'Eyes', mouth: 'Mouth (hidden by mask and helmet)', extra: 'Extras (hidden by mask, helmet and critter)' },
  Suit: { suit: 'Suit', build: 'Build', emblem: 'Emblem' },
  Gear: { back: 'On the back', gear: 'In hand' },
  Moves: { stance: 'Stance', move: 'Signature move (click one to watch it)' },
  Colors: {}, Voice: {},
};
const SWATCHES = {
  skin: ['#f0c39b', '#c98a5b', '#a9673d', '#8a5233', '#5f3622', '#8ccf5a', '#4f7dff', '#9aa7c7'],
  other: ['#e6336e', '#ff5a36', '#ff8a1f', '#ffd92e', '#3fa34d', '#16b8c9', '#2350d8', '#7a2bff', '#ff8fb8', '#f4f4fb', '#8d9cc2', '#1d1730'],
};

/* ---------- specs and storage ---------- */
// Anything from a link or from storage goes through here before it is used.
function clean(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const s = { id: String(raw.id || uid('x')).replace(/\W/g, ''), name: String(raw.name || 'Nameless').slice(0, 24), say: String(raw.say || 'Hi!').slice(0, 60) };
  for (const k in PARTS) s[k] = PARTS[k].includes(raw[k]) ? raw[k] : PARTS[k][0];
  s.colors = COLOR_SLOTS.map((_, i) => (/^#[0-9a-f]{6}$/i.test(raw.colors?.[i]) ? raw.colors[i] : '#8d9cc2'));
  return s;
}
const KEY = 'ledge-legends';
const list = v => (Array.isArray(v) ? v : []);
const state = (() => {
  let d = {};
  try { d = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* storage blocked or damaged */ }
  return {
    saved: list(d.saved).map(clean).filter(Boolean),
    visitors: list(d.visitors).map(v => ({ spec: clean(v?.spec), from: String(v?.from || ''), note: String(v?.note || '') })).filter(v => v.spec),
    pets: list(d.pets).map(p => ({ id: uid('p'), spec: clean(p?.spec), corner: CORNERS[p?.corner] ? p.corner : 'br', size: clamp(+p?.size || 190, MIN, MAX) })).filter(p => p.spec).slice(0, MAX_PETS),
  };
})();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; }
}

const encode = data => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(data)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decode = text => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))));
function sendLink(s, from, note) {
  const data = [s.name, s.say, Object.keys(PARTS).map(k => PARTS[k].indexOf(s[k])), s.colors, from, note];
  return location.href.split('#')[0] + '#visit-' + encode(data);
}
function readLink(hash) {
  const [name, say, parts, colors, from, note] = decode(hash.slice(7));
  const raw = { id: uid('v'), name, say, colors };
  Object.keys(PARTS).forEach((k, i) => (raw[k] = PARTS[k][parts[i]]));
  return { spec: clean(raw), from: String(from || 'A friend').slice(0, 24), note: String(note || '').slice(0, 80) };
}

/* ---------- drawing figures ---------- */
const specs = new Map(); // canvas key → spec
const live = new Set();  // canvases that move
let queue = [], pointer = null;
let pip = null; // the always-on-top window, while it is open
const canPin = 'documentPictureInPicture' in window;

function fig(spec, { alive = false, cls = '' } = {}) {
  const key = uid('f');
  specs.set(key, spec);
  return `<canvas class="fig ${cls}" width="10" height="10" data-fig="${key}" ${alive ? 'data-live' : ''} role="img" aria-label="${esc(spec.name)}"></canvas>`;
}
function mount(root) {
  for (const cv of $$('canvas[data-fig]', root)) {
    const spec = specs.get(cv.dataset.fig);
    if (!spec) continue;
    specs.delete(cv.dataset.fig);
    cv.spec = spec;
    if ('live' in cv.dataset) animate(cv, spec); else queue.push({ cv, spec });
  }
}
function animate(cv, spec) {
  const item = { cv, model: Figure.build(spec, true), look: [0, 0], drawn: false };
  live.add(item);
  cv.model = item.model;
  cv.hop = () => Figure.play(item.model, spec.move);
  return item;
}
function lookAt(item) {
  let goal = [0, 0];
  const spot = item.cv.ownerDocument === document ? pointer : pip?.pointer;
  if (spot) {
    const r = item.cv.getBoundingClientRect();
    goal = [clamp((spot.x - r.left - r.width / 2) / 420, -1, 1), clamp((r.top + r.height * .45 - spot.y) / 420, -1, 1)];
  }
  item.look = item.look.map((v, i) => v + (goal[i] - v) * .12);
}
let last = 0, loop = 0;
// Only one loop runs at a time, driven by whichever window is sure to be visible.
function startLoop() {
  const id = ++loop, host = pip || window;
  const tick = () => { if (id === loop) { host.requestAnimationFrame(tick); frame(performance.now()); } };
  host.requestAnimationFrame(tick);
}
function frame(ms) {
  if (ms - last < 30) return; // about 30 frames a second is plenty
  const step = clamp(ms - last, 0, 80); last = ms;
  const until = performance.now() + 12;
  while (queue.length && performance.now() < until) {
    const { cv, spec } = queue.shift();
    if (!cv.isConnected) continue;
    const m = Figure.build(spec);
    Figure.update(m, 0, { calm: true });
    Figure.draw(m, cv);
  }
  for (const item of live) {
    if (!item.cv.isConnected) { live.delete(item); Figure.dispose(item.model); continue; }
    if (item.cv.ownerDocument === document) {
      const r = item.cv.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || !r.width) continue;
    }
    if (calm.matches && item.drawn) continue;
    if (!calm.matches) lookAt(item);
    Figure.update(item.model, step / 1000, { look: item.look, calm: calm.matches, alert: item.cv.ownerDocument !== document });
    Figure.draw(item.model, item.cv);
    item.drawn = true;
  }
}
addEventListener('pointermove', e => (pointer = { x: e.clientX, y: e.clientY }), { passive: true });
addEventListener('resize', () => live.forEach(i => (i.drawn = false)));

// Point at a card (or tab to its buttons) and its hero wakes up and shows off.
let awake = null;
function wake(card) {
  if (card === awake) return;
  awake?.still?.(); awake = card;
  const cv = card && $('canvas[data-fig]', card);
  if (!cv || calm.matches || !cv.spec) return;
  const item = animate(cv, cv.spec);
  cv.hop();
  card.still = () => { live.delete(item); Figure.dispose(item.model); queue.push({ cv, spec: cv.spec }); };
}
const cardOf = e => e.target.closest?.('article, .card, .options button');
document.addEventListener('pointerover', e => wake(cardOf(e)));
document.addEventListener('focusin', e => { if (cardOf(e)) wake(cardOf(e)); });

/* ---------- small helpers ---------- */
let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text; el.classList.add('on');
  // A dialog covers everything else, so the message has to move inside it.
  ($('#dlg').open ? $('#dlg') : document.body).append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 3200);
}
const findSpec = id => [...HEROES, ...state.saved, ...state.visitors.map(v => v.spec), draft].find(s => s.id === id);

// Drag `el`; call `drop(x, y)` with the end point, or `tap()` if it never moved.
function draggable(el, { tap, drop }) {
  let from = null, moved = false, lastX = 0;
  const model = () => $('canvas', el).model;
  el.addEventListener('pointerdown', e => {
    if (e.button) return;
    from = { x: e.clientX, y: e.clientY }; moved = false; lastX = e.clientX;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (!from) return;
    const x = e.clientX - from.x, y = e.clientY - from.y;
    if (Math.hypot(x, y) > 6) moved = true;
    if (moved) {
      el.classList.add('drag'); el.style.translate = `${x}px ${y}px`;
      model().drag = clamp(e.clientX - lastX, -12, 12); lastX = e.clientX;
      Figure.setState(model(), 'held');
    }
  });
  const end = e => {
    if (!from) return;
    from = null;
    const box = el.getBoundingClientRect();
    el.classList.remove('drag'); el.style.translate = '';
    Figure.setState(model(), null);
    if (!moved) return;
    if (e.type === 'pointerup') drop(e.clientX, e.clientY);
    travel(el, box);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('click', () => { if (!moved) tap(); moved = false; });
  const keys = { ArrowLeft: [0, 'l'], ArrowRight: [0, 'r'], ArrowUp: ['t', 0], ArrowDown: ['b', 0] };
  el.addEventListener('keydown', e => {
    if (!keys[e.key]) return;
    e.preventDefault(); el.nudge?.(...keys[e.key]);
  });
}
// Move an element from where it was to where it is now, running or flying there.
function travel(el, from) {
  const cv = $('canvas', el), to = el.getBoundingClientRect();
  const dx = from.left - to.left, dy = from.top - to.top, far = Math.hypot(dx, dy);
  if (far < 8 || calm.matches) return;
  const runs = Math.abs(dy) < 30 && Math.abs(dx) > 60, scale = to.width / 190;
  Figure.setState(cv.model, runs ? 'run' : 'fly', -Math.sign(dx) || 0);
  el.getAnimations().forEach(a => a.id === 'travel' && a.cancel());
  const trip = el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], {
    id: 'travel', duration: clamp(far / (runs ? .62 : 1.3) / Math.max(.6, scale), 260, 2200), easing: runs ? 'linear' : 'cubic-bezier(.5,0,.8,.6)',
  });
  trip.onfinish = () => { Figure.setState(cv.model, null); Figure.play(cv.model, 'land'); };
}
const nearest = (x, y, r) => (y < r.top + r.height / 2 ? 't' : 'b') + (x < r.left + r.width / 2 ? 'l' : 'r');

/* ---------- the little practice screen ---------- */
function stageHTML(spec, corner) {
  return `<div class="stage" data-corner="${corner}">
    ${Object.entries(CORNERS).map(([k, label]) => `<button type="button" class="spot ${k}" data-spot="${k}" aria-label="${label}" aria-pressed="${k === corner}"></button>`).join('')}
    <button type="button" class="mini" aria-label="${esc(spec.name)}. Press to say hi, or drag to another corner.">${fig(spec, { alive: true })}</button></div>`;
}
function wireStage(root, onMove) {
  const stage = $('.stage', root), mini = $('.mini', stage);
  const move = (c, walk = true) => {
    const box = mini.getBoundingClientRect();
    stage.dataset.corner = c;
    if (walk) travel(mini, box);
    $$('.spot', stage).forEach(b => b.setAttribute('aria-pressed', b.dataset.spot === c));
    onMove(c);
  };
  $$('.spot', stage).forEach(b => (b.onclick = () => move(b.dataset.spot)));
  mini.nudge = (v, h) => move((v || stage.dataset.corner[0]) + (h || stage.dataset.corner[1]));
  draggable(mini, { tap: () => $('canvas', mini).hop(), drop: (x, y) => move(nearest(x, y, stage.getBoundingClientRect()), false) });
}

/* ---------- pets on the screen ---------- */
function petEl(p) {
  const el = document.createElement('div');
  el.className = 'pet'; el.id = p.id;
  el.innerHTML = `<p class="bubble" role="status" hidden></p>
    <button type="button" aria-label="${esc(p.spec.name)}. Press to say hi, or drag to another corner.">${fig(p.spec, { alive: true })}</button>`;
  const btn = $('button', el);
  btn.nudge = (v, h) => { p.corner = (v || p.corner[0]) + (h || p.corner[1]); placePets(); };
  draggable(btn, {
    tap: () => greet(p),
    drop: (x, y) => { p.corner = nearest(x, y, { top: 0, left: 0, width: innerWidth, height: innerHeight }); placePets(p); },
  });
  mount(el);
  return el;
}
const view = p => (pip && p.pin) || p.el; // where this hero can be seen right now
function greet(p) {
  $('canvas', view(p)).hop();
  speak(p, Math.random() < .5 ? p.spec.say : pick(LINES));
}
function speak(p, text, ms = 3500) {
  const el = view(p), b = $('.bubble', el);
  b.textContent = text; b.hidden = false;
  Figure.talk($('canvas', el).model, clamp(text.length * .055, .5, 3));
  clearTimeout(p.timer);
  p.timer = setTimeout(() => (b.hidden = true), ms);
}
function placePets(dropped = null) {
  const before = state.pets.map(p => p.el && p !== dropped ? p.el.getBoundingClientRect() : null);
  const used = { tl: 0, tr: 0, bl: 0, br: 0 };
  for (const p of state.pets) {
    if (!p.el) { // page-only details stay out of what gets saved
      Object.defineProperties(p, { el: { value: petEl(p) }, pin: { writable: true }, timer: { writable: true } });
      $('#pets').append(p.el);
    }
    const size = Math.min(p.size, innerWidth * .45);
    p.el.dataset.corner = p.corner;
    p.el.style.setProperty('--size', size + 'px');
    p.el.style.setProperty('--shift', used[p.corner] + 'px');
    used[p.corner] += size * .72;
  }
  state.pets.forEach((p, i) => before[i] && before[i].width === p.el.offsetWidth && travel(p.el, before[i]));
  $('#count').textContent = state.pets.length;
  fillPin();
  save();
}
function addPet(spec, corner, size, line) {
  if (state.pets.length >= MAX_PETS) { toast(`${MAX_PETS} heroes is a full house. Send one home first.`); return false; }
  const p = { id: uid('p'), spec: structuredClone(spec), corner, size };
  state.pets.push(p);
  placePets();
  if (!calm.matches) Figure.play($('canvas', view(p)).model, 'arrive');
  speak(p, line || spec.say, line ? 12000 : 4000);
  return true;
}
function removePet(id) {
  const i = state.pets.findIndex(p => p.id === id);
  if (i < 0) return;
  state.pets[i].el.remove();
  state.pets[i].pin?.remove();
  state.pets.splice(i, 1);
  placePets();
}

/* ---------- keep on top ----------
   A page can't draw outside its own tab, but Chrome and Edge can give it one small
   window that stays above every tab and app. The heroes move in there together. */
async function pin() {
  if (pip) { pip.close(); return; }
  if (!state.pets.length) { toast('Put a hero on screen first, then keep it on top'); location.hash = 'heroes'; return; }
  let win;
  try { win = await documentPictureInPicture.requestWindow({ width: Math.min(200 * state.pets.length, 700), height: 210, disallowReturnToOpener: true }); }
  catch { toast('Your browser didn’t allow the on-top window. Click Keep on top again.'); return; }
  const doc = win.document;
  doc.title = 'Ledge Legends';
  $$('link[rel=stylesheet]').forEach(l => { const c = doc.createElement('link'); c.rel = 'stylesheet'; c.href = l.href; doc.head.append(c); });
  const hour = new Date().getHours();
  doc.body.className = 'pinned ' + (hour < 6 || hour >= 19 ? 'night' : hour >= 17 ? 'dusk' : '');
  doc.addEventListener('pointermove', e => (win.pointer = { x: e.clientX, y: e.clientY }));
  doc.documentElement.addEventListener('pointerleave', () => (win.pointer = null));
  pip = win;
  win.addEventListener('pagehide', () => {
    if (pip !== win) return;
    pip = null;
    state.pets.forEach(p => { p.pin?.remove(); p.pin = null; });
    showPin(); startLoop();
  });
  if (dlg.open) dlg.close();
  fillPin(); showPin();
  startLoop(); // a hidden tab stops drawing, so the on-top window drives the frames
  state.pets.forEach(p => !calm.matches && Figure.play($('canvas', p.pin).model, 'arrive'));
}
function fillPin() {
  if (!pip) return;
  for (const p of state.pets) if (!p.pin) {
    const el = pip.document.createElement('div');
    el.className = 'pin';
    el.innerHTML = `<p class="bubble" hidden></p><button type="button" aria-label="${esc(p.spec.name)}. Press to say hi.">${fig(p.spec, { alive: true })}</button>`;
    pip.document.body.append(el);
    p.pin = el;
    mount(el);
    $('button', el).onclick = () => greet(p);
  }
  pip.document.body.style.setProperty('--n', state.pets.length || 1);
  if (!state.pets.length) pip.close();
}
function showPin() {
  $('#pets').hidden = !!pip;
  $('#pin').textContent = pip ? 'Bring back here' : 'Keep on top';
}
$('#pin').hidden = !canPin;

/* ---------- dialogs ---------- */
const dlg = $('#dlg');
function openDialog(html) {
  dlg.innerHTML = html;
  if (!dlg.open) dlg.showModal();
  mount(dlg);
}
dlg.addEventListener('close', () => { document.body.append($('#toast')); dlg.innerHTML = ''; });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function placeDialog(spec, corner = 'br') {
  let size = 190;
  openDialog(`<form><h2>Pick a corner</h2>${stageHTML(spec, corner)}
    <label>Size<input type="range" min="${MIN}" max="${MAX}" value="${size}" id="size"></label>
    <div class="row"><button class="btn hot">Put ${esc(spec.name)} on screen</button>${canPin && !pip ? '<button class="btn sun" value="pin">Keep on top of everything</button>' : ''}<button type="button" class="btn" data-act="close">Cancel</button></div>
    ${canPin ? '<p class="hint">On screen stays inside this tab. Keep on top follows you to other tabs and apps.</p>' : ''}</form>`);
  const stage = $('.stage', dlg), zoom = () => stage.style.setProperty('--mini', size / 600);
  zoom();
  $('#size').oninput = e => { size = +e.target.value; zoom(); };
  wireStage(dlg, c => (corner = c));
  $('form', dlg).onsubmit = e => { e.preventDefault(); dlg.close(); if (addPet(spec, corner, size) && e.submitter?.value === 'pin') pin(); };
}
function sendDialog(spec) {
  openDialog(`<form><h2>Send ${esc(spec.name)}</h2><div class="center">${fig(spec, { alive: true })}</div>
    <label>Your name<input id="from" maxlength="24" autocomplete="given-name"></label>
    <label>Note<input id="note" maxlength="80" placeholder="Good luck on the test!"></label>
    <label>Link to send<input id="link" readonly></label>
    <p class="hint">Your name and note are stored in the link itself, so anyone who has it can read them.</p>
    <div class="row"><button class="btn hot">Copy link</button><button type="button" class="btn" data-act="close">Cancel</button></div></form>`);
  const link = $('#link'), update = () => (link.value = sendLink(spec, $('#from').value.trim(), $('#note').value.trim()));
  update();
  $('#from').oninput = $('#note').oninput = update;
  $('form', dlg).onsubmit = async e => {
    e.preventDefault();
    try { await navigator.clipboard.writeText(link.value); toast('Link copied'); }
    catch { link.focus(); link.select(); toast('Press Ctrl+C or ⌘C to copy the link'); }
  };
}
function manageDialog() {
  openDialog(`<h2>On screen</h2>${state.pets.map(p => `<div class="onscreen">${fig(p.spec)}
      <div><b>${esc(p.spec.name)}</b>
        <select data-pet="${p.id}" aria-label="Corner for ${esc(p.spec.name)}">${Object.entries(CORNERS).map(([k, l]) => `<option value="${k}" ${k === p.corner ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input type="range" data-pet="${p.id}" min="${MIN}" max="${MAX}" value="${p.size}" aria-label="Size of ${esc(p.spec.name)}"></div>
      <div class="stack"><button class="btn small" data-act="home" data-id="${p.id}">Send home</button></div></div>`).join('')
    || '<p>Nobody’s here yet. Pick a hero and give it a corner.</p>'}
    ${canPin && state.pets.length ? '<p class="hint">Keep on top moves your heroes into a small window that stays above every tab and app. Leave this tab open, or they go home.</p>' : ''}
    <div class="row">${canPin && state.pets.length ? `<button class="btn sun" data-act="pin">${pip ? 'Bring back here' : 'Keep on top'}</button>` : ''}<button class="btn" data-act="close">Done</button></div>`);
}
dlg.addEventListener('input', e => {
  const p = state.pets.find(p => p.id === e.target.dataset.pet);
  if (!p) return;
  if (e.target.type === 'range') p.size = +e.target.value; else p.corner = e.target.value;
  placePets();
});

/* ---------- pages ---------- */
const heroButtons = (s, extra = '') => `<div class="row">
  <button class="btn small sun" data-act="place" data-id="${s.id}">Put on screen</button>
  <button class="btn small" data-act="remix" data-id="${s.id}">Remix</button>
  <button class="btn small" data-act="send" data-id="${s.id}">Send</button>${extra}</div>`;
const star = HEROES.find(h => h.name === 'Orbit Omi');
let filter = 'All', tab = 'Head', draft = { ...structuredClone(HEROES[1]), id: 'draft' };

const pages = {
  home(main) {
    let corner = 'br';
    main.innerHTML = `<div class="home">
      <section class="panel hero"><h1>Your screen could use a hero</h1>${fig(star, { alive: true })}
        <p class="caption">Build a tiny legend, park it in a corner, and get on with your day.</p>
        <div class="row"><a class="btn sun" href="#lab">Build a hero</a><a class="btn" href="#heroes">Meet all 24</a></div></section>
      <section class="panel demo"><h2>Four corners. Your call.</h2>${stageHTML(star, corner)}
        <p>Click a corner or drag ${star.name} there. It works the same on the real screen.</p>
        <button class="btn hot" id="demo">Put ${star.name} on my screen</button></section>
      <a class="panel card a" href="#lab"><h2>Build</h2><p>Hoods, horns, jetpacks, kites and a catchphrase.</p>${fig(HEROES[12])}</a>
      <a class="panel card b" href="#heroes"><h2>Borrow</h2><p>24 heroes who can start right away.</p>${fig(HEROES[8])}</a>
      <a class="panel card c" href="#crew"><h2>Send</h2><p>Share a link and your hero turns up at a friend’s.</p>${fig(HEROES[0])}</a></div>`;
    mount(main);
    wireStage(main, c => (corner = c));
    $('#demo').onclick = () => addPet(star, corner, 190);
  },
  heroes(main) {
    const shown = HEROES.filter(h => filter === 'All' || h.power === filter);
    main.innerHTML = `<div class="top"><div><h1>The heroes</h1><p>Take one as it is, or remix it into your own.</p></div>
      <div class="row">${['All', ...POWERS].map(p => `<button class="btn small" data-act="filter" data-id="${p}" aria-pressed="${p === filter}">${p}</button>`).join('')}</div></div>
      <div class="grid">${shown.map(h => `<article class="panel"><div class="art ${h.power}">${fig(h)}<span>${h.power}</span></div>
        <div class="info"><h2>${h.name}</h2><p>${h.bio}</p>${heroButtons(h)}</div></article>`).join('')}</div>`;
    mount(main);
  },
  lab(main) {
    main.innerHTML = `<h1>Hero Lab</h1><p>Swap parts until someone steps out.</p>
      <div class="lab"><section class="panel preview" aria-label="Preview"><p class="bubble" id="line"></p><div id="model"></div><h2 id="who"></h2>
        <div class="row"><button class="btn small" data-act="shuffle">Shuffle</button><button class="btn small sun" data-act="place" data-id="draft">Put on screen</button><button class="btn small hot" data-act="keep">Save hero</button></div></section>
      <section><div class="row" id="tabs">${Object.keys(TABS).map(t => `<button class="btn small" data-act="tab" data-id="${t}" aria-pressed="${t === tab}">${t}</button>`).join('')}</div><div id="options"></div></section></div>`;
    labPreview(); labOptions();
  },
  crew(main) {
    const { saved, visitors } = state;
    main.innerHTML = `<h1>My legends</h1><p>Saved heroes live in this browser only. Send one as a link to share it.</p>
      <h2>Saved</h2>${saved.length ? `<div class="grid">${saved.map(s => `<article class="panel"><div class="art Brains">${fig(s)}</div>
        <div class="info"><h3>${esc(s.name)}</h3><p>“${esc(s.say)}”</p>${heroButtons(s, `<button class="btn small" data-act="drop" data-id="${s.id}">Delete</button>`)}</div></article>`).join('')}</div>`
        : '<div class="empty"><p>No heroes saved yet.</p><a class="btn sun" href="#lab">Build a hero</a></div>'}
      <h2>Visitors</h2>${visitors.length ? `<div class="grid">${visitors.map(v => `<article class="panel"><div class="art Magic">${fig(v.spec)}</div>
        <div class="info"><h3>${esc(v.spec.name)}</h3><p>From ${esc(v.from)}${v.note ? `: “${esc(v.note)}”` : ''}</p>${heroButtons(v.spec, `<button class="btn small" data-act="dropVisitor" data-id="${v.spec.id}">Delete</button>`)}</div></article>`).join('')}</div>`
        : '<p>Heroes your friends send you will turn up here.</p>'}`;
    mount(main);
  },
};

function labPreview(show = false) {
  $('#model').innerHTML = fig(draft, { alive: true });
  $('#line').textContent = draft.say || '…';
  $('#who').textContent = draft.name || 'Nameless';
  mount($('#model'));
  if (show && !calm.matches) $('#model canvas').hop();
}
function labOptions() {
  const box = $('#options');
  let html = '';
  if (tab === 'Voice') html += `<label>Name<input id="name" maxlength="24" value="${esc(draft.name)}"></label><label>Catchphrase<input id="say" maxlength="60" value="${esc(draft.say)}"></label>`;
  if (tab === 'Colors') html += COLOR_SLOTS.map((slot, i) => `<h3>${slot[0].toUpperCase() + slot.slice(1)}</h3><div class="swatches">
    ${(SWATCHES[slot] || SWATCHES.other).map(c => `<button data-act="color" data-slot="${i}" data-id="${c}" style="background:${c}" aria-label="${slot} ${c}" aria-pressed="${c === draft.colors[i]}"></button>`).join('')}
    <input type="color" data-slot="${i}" value="${draft.colors[i]}" aria-label="Custom ${slot} color"></div>`).join('');
  for (const [key, title] of Object.entries(TABS[tab])) html += `<h3>${title}</h3><div class="options">${PARTS[key].map(v =>
    `<button data-act="part" data-slot="${key}" data-id="${v}" aria-pressed="${draft[key] === v}">${fig({ ...draft, [key]: v })}<span>${v}</span></button>`).join('')}</div>`;
  box.innerHTML = html;
  queue = queue.filter(q => q.cv.isConnected);
  mount(box);
  if (tab === 'Voice') {
    $('#name').oninput = e => { draft.name = e.target.value; $('#who').textContent = draft.name || 'Nameless'; };
    $('#say').oninput = e => { draft.say = e.target.value; $('#line').textContent = draft.say || '…'; };
  }
  $$('input[type=color]', box).forEach(el => {
    el.oninput = () => { draft.colors[el.dataset.slot] = el.value; labPreview(); };
    el.onchange = labOptions;
  });
}
function shuffle() {
  for (const k in PARTS) draft[k] = pick(PARTS[k]);
  draft.colors = COLOR_SLOTS.map(s => pick(SWATCHES[s] || SWATCHES.other));
  draft.name = pick(['Captain', 'Doctor', 'Agent', 'Mighty', 'Auntie', 'Baron', 'Little']) + ' ' + pick(['Thunderpaw', 'Biscuit', 'Moonboot', 'Zigzag', 'Pickle', 'Skylark', 'Wobble', 'Firefly']);
  draft.say = pick(['Here I come!', 'Who called?', 'Snacks first.', 'Corner secured.', 'Watch this!']);
}

/* ---------- clicks ---------- */
const redraw = () => route(false);
const actions = {
  close: () => dlg.close(),
  manage: manageDialog,
  place: id => placeDialog(id === 'draft' ? clean({ ...draft, id: uid('s') }) : findSpec(id)),
  send: id => sendDialog(findSpec(id)),
  remix: id => {
    const s = findSpec(id);
    draft = { ...structuredClone(s), id: 'draft' };
    if (HEROES.includes(s)) draft.name = (s.name + ' II').slice(0, 24);
    location.hash = 'lab';
  },
  filter: id => { filter = id; redraw(); $(`[data-act=filter][data-id="${id}"]`).focus(); },
  home: id => { removePet(id); manageDialog(); },
  pin,
  tab: id => { tab = id; $$('#tabs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === id)); labOptions(); },
  part: (id, slot) => { draft[slot] = id; labPreview(slot === 'move'); labOptions(); $(`#options [data-slot="${slot}"][data-id="${id}"]`).focus(); },
  color: (id, slot) => { draft.colors[slot] = id; labPreview(); labOptions(); $(`#options [data-slot="${slot}"][data-id="${id}"]`).focus(); },
  shuffle: () => { shuffle(); labPreview(); labOptions(); },
  keep: () => {
    const s = clean({ ...draft, id: uid('s') });
    state.saved.unshift(s);
    toast(save() ? `${s.name} saved to My legends` : `${s.name} is here until you close the tab. This browser blocks saving.`);
  },
  drop: id => { state.saved = state.saved.filter(s => s.id !== id); save(); redraw(); toast('Hero deleted'); },
  dropVisitor: id => { state.visitors = state.visitors.filter(v => v.spec.id !== id); save(); redraw(); toast('Visitor deleted'); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b.dataset.id, b.dataset.slot);
});

/* ---------- start ---------- */
function route(moved = true) {
  if (location.hash.startsWith('#visit-')) {
    let v = null;
    try { v = readLink(location.hash); } catch { /* handled below */ }
    history.replaceState(null, '', '#home');
    if (v) {
      state.visitors.unshift(v);
      save();
      setTimeout(() => addPet(v.spec, 'bl', 220, `${v.from} sent me! ${v.note || v.spec.say}`), 500);
    } else toast('That hero link is incomplete. Ask your friend to copy it again.');
  }
  const name = pages[location.hash.slice(1)] ? location.hash.slice(1) : 'home';
  if (location.hash === '#main') return;
  queue = []; specs.clear();
  if (dlg.open) dlg.close();
  pages[name]($('#main'));
  $('#main').dataset.page = name;
  $$('nav a').forEach(a => (a.hash === '#' + name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  if (moved) scrollTo(0, 0);
}
addEventListener('hashchange', () => route());
addEventListener('resize', () => placePets());
placePets();
route();
if (!Figure.ok) toast('This browser can’t draw 3D. Turn on hardware acceleration to see the heroes.');
startLoop();
