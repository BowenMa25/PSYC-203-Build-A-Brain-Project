// Started by index.html once the Three.js library has loaded.
GM.start = function start(THREE, OrbitControls, RoomEnvironment) {
const { buildPiano, MIDI_LOW, MIDI_HIGH, isBlack, ODE } = GM.piano;
const { PianoEngine } = GM.audio;
const { PARTS, PART_ORDER, TOPICS, TOUR, VIEWS } = GM;

const $ = (s) => document.querySelector(s);
const engine = new PianoEngine();

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);

// ------------------------------------------------------------------ scene
const canvas = $('#scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
} catch (e) {
  $('#loading').textContent = 'Your browser could not start 3D graphics (WebGL). Try Chrome or Edge.';
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const camera = new THREE.PerspectiveCamera(38, 1, 0.03, 60);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.35;
controls.maxDistance = 7;
controls.maxPolarAngle = 1.55;

scene.add(new THREE.HemisphereLight(0xfff3e0, 0x1a1410, 0.7));
const keyLight = new THREE.DirectionalLight(0xfff0d8, 2.3);
keyLight.position.set(2.4, 4.6, 2.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
Object.assign(keyLight.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 12 });
keyLight.shadow.bias = -0.0004;
keyLight.shadow.normalBias = 0.02;
keyLight.target.position.set(0, 0.6, -0.8);
scene.add(keyLight, keyLight.target);
const rimLight = new THREE.DirectionalLight(0xffc89a, 0.6);
rimLight.position.set(-3, 2.5, -3);
scene.add(rimLight);
const fill = new THREE.PointLight(0xffd9a0, 0.8, 6);
fill.position.set(0.2, 1.8, 0.2);
scene.add(fill);

const P = buildPiano();
scene.add(P.root);
P.strings.raycast = () => {};
$('#loading').remove();

function resize() {
  const r = canvas.parentElement.getBoundingClientRect();
  renderer.setSize(r.width, r.height, false);
  camera.aspect = r.width / r.height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ camera moves
let tween = null;
function viewFor(key) {
  const [p, t] = VIEWS[key] || VIEWS.overview;
  const pos = new THREE.Vector3(...p), tgt = new THREE.Vector3(...t);
  // on narrow screens step back so the subject still fits
  if (camera.aspect < 1.2) pos.sub(tgt).multiplyScalar(Math.min(2.2, 1.2 / camera.aspect)).add(tgt);
  return [pos, tgt];
}
function flyTo(key, dur = 1400) {
  const [toP, toT] = viewFor(key);
  tween = { fromP: camera.position.clone(), fromT: controls.target.clone(), toP, toT, t0: performance.now(), dur };
}
controls.addEventListener('start', () => { tween = null; });
{
  const [p, t] = viewFor('overview');
  camera.position.copy(p).add(new THREE.Vector3(1.2, 0.6, 1.4));
  controls.target.copy(t);
  flyTo('overview', 2200);
}
// handy for debugging in the browser console
window.__dbg = { P, engine, camera, controls, flyTo, VIEWS, select: (id) => select(id, true), runDemo: (n) => runDemo(n) };
const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

// ------------------------------------------------------------------ highlights & selection
let hovered = null;
let selected = null;
const _c = new THREE.Color();
function applyHighlights(time) {
  for (const [id, mats] of Object.entries(P.parts)) {
    let k = 0;
    if (id === selected) k = 0.5 + 0.22 * Math.sin(time * 3.2);
    else if (id === hovered) k = 0.4;
    for (const m of mats) {
      const kk = k * (m.userData.hl ?? 1);
      m.emissive.setRGB(0.32 * kk, 0.21 * kk, 0.04 * kk);
    }
  }
}

function tagHTML(topic) {
  const t = TOPICS[topic];
  return `<span class="tag ${t.className}">${t.label}</span>`;
}

// part list
const partsUl = $('#parts');
PART_ORDER.forEach((id, n) => {
  const p = PARTS[id];
  const li = document.createElement('li');
  li.innerHTML = `<button type="button" data-part="${id}"><span class="num">${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n]}</span>
    <span class="pname">${p.name}</span><span class="pconcept">${p.represents}</span></button>`;
  const b = li.querySelector('button');
  b.addEventListener('click', () => { exitTour(); select(id, true); });
  b.addEventListener('mouseenter', () => { hovered = id; });
  b.addEventListener('mouseleave', () => { hovered = null; });
  partsUl.appendChild(li);
});
function toggleList() {
  $('#partList').classList.toggle('collapsed');
  $('#collapseList').textContent = $('#partList').classList.contains('collapsed') ? 'Show' : 'Hide';
}
$('#collapseList').addEventListener('click', toggleList);
if (window.innerWidth < 1100) toggleList();

// ------------------------------------------------------------------ the reading card (explore + tour)
const card = $('#card');
let cardDemo = null;

// Renders one card. `opts.tour` adds the tour navigation.
function renderCard({ eyebrow, topic, title, represents, how, listen, demo, tour }) {
  cardDemo = demo || null;
  card.innerHTML = `
    <button class="close" type="button" aria-label="Close">✕</button>
    <p class="eyebrow">${eyebrow || ''}${topic ? ` <span class="sep">·</span> ${tagHTML(topic)}` : ''}</p>
    <h2>${title}</h2>
    <div class="represents">
      <span class="label">${topic ? 'Represents' : ''}</span>
      <p>${represents}</p>
    </div>
    <div class="ornament" aria-hidden="true">❧</div>
    <div class="how">${how}</div>
    ${demo ? `<button class="listen" type="button"><span class="main"><span class="ico">▶</span><span class="txt">Listen</span></span><small>${listen || ''}</small></button>` : ''}
    <ol class="steps" hidden></ol>
    ${tour ? `<div class="tour-nav">
        <button class="nav-btn prev" type="button" ${tour.index === 0 ? 'disabled' : ''}>← Back</button>
        <span class="progress">${tour.index + 1} of ${tour.total}</span>
        <button class="nav-btn next" type="button">${tour.last ? 'Explore on your own' : 'Next →'}</button>
      </div>` : ''}`;
  card.hidden = false;
  card.scrollTop = 0;
  card.querySelector('.close').addEventListener('click', () => { if (touring) exitTour(); else { stopDemo(); select(null); } });
  const lb = card.querySelector('.listen');
  if (lb) lb.addEventListener('click', () => runDemo(cardDemo));
  if (tour) {
    card.querySelector('.prev').addEventListener('click', () => goTour(tourIndex - 1));
    card.querySelector('.next').addEventListener('click', () => (tour.last ? exitTour() : goTour(tourIndex + 1)));
  }
}

function select(id, fly = false) {
  selected = id;
  document.querySelectorAll('#parts button').forEach((b) => b.classList.toggle('active', b.dataset.part === id));
  if (!id) { stopDemo(); card.hidden = true; return; }
  stopDemo();
  const p = PARTS[id];
  renderCard({ eyebrow: 'Part of the brain', topic: p.topic, title: p.name, represents: p.represents, how: p.how, listen: p.listen, demo: p.demo });
  if (fly) flyTo(id);
}

// ------------------------------------------------------------------ picking
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function pickAt(x, y) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObject(P.root, true);
  if (!hits.length) return null;
  const first = hits[0];
  if (!first.object.userData.part || !PARTS[first.object.userData.part]) return null;
  return first;
}

const tooltip = $('#tooltip');
let pointer = null;     // last hover position
let pointerKey = null;  // midi note held by mouse
let down = null;
canvas.addEventListener('pointermove', (e) => {
  pointer = { x: e.clientX, y: e.clientY };
  if (pointerKey != null) {
    const hit = pickAt(e.clientX, e.clientY);
    const m = hit && hit.object.userData.midi;
    if (m && m !== pointerKey) { engine.noteOff(pointerKey); pointerKey = m; engine.noteOn(m, 0.7); }
  }
});
canvas.addEventListener('pointerleave', () => { pointer = null; hovered = null; tooltip.hidden = true; });
canvas.addEventListener('pointerdown', (e) => {
  ensureAudio();
  const hit = pickAt(e.clientX, e.clientY);
  down = { x: e.clientX, y: e.clientY, hit };
  if (hit && hit.object.userData.midi) {
    controls.enabled = false;
    pointerKey = hit.object.userData.midi;
    engine.noteOn(pointerKey, 0.62 + Math.random() * 0.12);
    canvas.setPointerCapture(e.pointerId);
  }
});
function releasePointerKey() {
  if (pointerKey == null) return false;
  engine.noteOff(pointerKey);
  pointerKey = null;
  controls.enabled = true;
  down = null;
  return true;
}
// e.g. a touch turned into a scroll, or the window lost focus: don't leave a key stuck down
canvas.addEventListener('pointercancel', releasePointerKey);
canvas.addEventListener('pointerup', (e) => {
  if (releasePointerKey()) {
    if (!selected && !touring) select('keys');
    return;
  }
  if (!down) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved < 6 && down.hit) {
    const ud = down.hit.object.userData;
    if (ud.pedal) togglePedal(ud.pedal);
    if (!touring) select(ud.part);
  }
  down = null;
});

function updateHover() {
  if (!pointer || pointerKey != null) return;
  const hit = pickAt(pointer.x, pointer.y);
  const part = hit ? hit.object.userData.part : null;
  hovered = part;
  canvas.style.cursor = part ? 'pointer' : 'grab';
  if (part) {
    const p = PARTS[part];
    const extra = hit.object.userData.midi ? ` · ${noteName(hit.object.userData.midi)}, click to play` : '';
    tooltip.innerHTML = `<strong>${p.name}</strong>${extra}<br><span>${p.represents}</span>`;
    const r = canvas.getBoundingClientRect();
    tooltip.style.left = `${pointer.x - r.left + 16}px`;
    tooltip.style.top = `${pointer.y - r.top + 16}px`;
    tooltip.hidden = false;
  } else tooltip.hidden = true;
}

// ------------------------------------------------------------------ audio & controls
function ensureAudio() { engine.init(); }

function togglePedal(name) { ensureAudio(); engine.setPedal(name, !engine.pedals[name]); }
document.querySelectorAll('.pedal-btn').forEach((b) => b.addEventListener('click', () => togglePedal(b.dataset.pedal)));
function syncPedalUI() {
  document.querySelectorAll('.pedal-btn').forEach((b) => {
    const on = engine.pedals[b.dataset.pedal];
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
}
engine.on('change', syncPedalUI);

let lidOpen = true;
function setLid(open) {
  lidOpen = open;
  engine.setLid(open ? 1 : 0);
  $('#lidBtn').textContent = `Lid ${open ? 'open' : 'closed'}`;
  $('#lidBtn').classList.toggle('on', !open);
}
$('#lidBtn').addEventListener('click', () => { ensureAudio(); setLid(!lidOpen); });
$('#resetView').addEventListener('click', () => flyTo('overview'));

const KEYMAP = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16, Quote: 17 };
let octaveBase = 60;
const downKeys = new Map();
function showOctave() { $('#octave').textContent = noteName(octaveBase); }
window.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, textarea')) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'Escape') { stopDemo(); if (touring) exitTour(); else select(null); return; }
  if (e.repeat) { if (KEYMAP[e.code] !== undefined || e.code === 'Space') e.preventDefault(); return; }
  if (e.code in KEYMAP) {
    ensureAudio();
    const m = octaveBase + KEYMAP[e.code];
    downKeys.set(e.code, m);
    engine.noteOn(m, 0.72);
    e.preventDefault();
  } else if (e.code === 'KeyZ') { octaveBase = Math.max(24, octaveBase - 12); showOctave(); }
  else if (e.code === 'KeyX') { octaveBase = Math.min(96, octaveBase + 12); showOctave(); }
  else if (e.code === 'Space') { ensureAudio(); engine.setPedal('sustain', true); e.preventDefault(); }
  else if (e.code === 'Digit1') togglePedal('unaCorda');
  else if (e.code === 'Digit2') togglePedal('sostenuto');
  else if (e.code === 'Digit3') togglePedal('sustain');
});
window.addEventListener('keyup', (e) => {
  if (downKeys.has(e.code)) { engine.noteOff(downKeys.get(e.code)); downKeys.delete(e.code); }
  // Space is the sustain pedal, so stop it from also "clicking" whichever button has focus
  // (otherwise pressing Space after clicking Next would skip ahead in the tour)
  else if (e.code === 'Space') { engine.setPedal('sustain', false); e.preventDefault(); }
});
window.addEventListener('blur', () => {
  downKeys.forEach((m) => engine.noteOff(m));
  downKeys.clear();
  releasePointerKey();
});
showOctave();

// ------------------------------------------------------------------ demos
// Demos are paced for reading: each step's text stays on screen long enough to read,
// and every step is kept in a numbered list on the card so nothing disappears.
const CANCEL = Symbol('cancel');
let demoToken = 0;
let demoActive = false; // true only while a demo is actually playing
const caption = $('#caption');
const spot = $('#spotlight');

function showCaption(text) {
  caption.hidden = !text;
  caption.innerHTML = text || '';
}
function addStep(text) {
  const ol = card.querySelector('.steps');
  if (!ol) return;
  ol.hidden = false;
  ol.querySelectorAll('li').forEach((li) => li.classList.remove('cur'));
  const li = document.createElement('li');
  li.className = 'cur';
  li.innerHTML = text;
  ol.appendChild(li);
  li.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function showSpot({ kicker = '', big = '', sub = '', tone = '' } = {}) {
  // same message already showing (e.g. a countdown tick): update in place, don't re-animate
  if (!spot.hidden && spot.dataset.big === big) {
    spot.querySelector('.sp-kicker').innerHTML = kicker;
    spot.querySelector('.sp-sub').innerHTML = sub;
    return;
  }
  spot.className = tone;
  spot.dataset.big = big;
  spot.innerHTML = `<div class="sp-card"><div class="sp-kicker">${kicker}</div><div class="sp-big">${big}</div><div class="sp-sub">${sub}</div></div>`;
  spot.hidden = false;
}
function hideSpot() { spot.hidden = true; spot.dataset.big = ''; }

const readTime = (text) => {
  const words = text.replace(/<[^>]+>/g, '').split(/\s+/).length;
  return Math.min(7500, Math.max(3000, 1500 + words * 260));
};

const DEMOS = {
  async keys(a) {
    await a.say('Listen: four separate sounds arrive, one after another.', 2600);
    for (const m of [60, 64, 67, 72]) await a.play(m, 520, 0.7);
    await a.wait(900);
    await a.say('Each one reached your ears. Only the ones attention selects have a chance of being remembered.');
  },
  async hammers(a) {
    await a.say('Watch the key go down. The hammer hits the string and instantly bounces away…', 3200);
    a.press(60, 0.85);
    await a.wait(700);
    await a.say('…but the string <strong>keeps ringing</strong>. That lingering echo is sensory memory.', 4200);
    a.release(60);
    await a.say('The key is released and the echo is gone. Sensory memory is vivid but brief.');
  },
  async dampers(a) {
    await a.say('First, a <strong>held</strong> note: its damper stays lifted, so the sound continues.', 3200);
    await a.play(64, 2800, 0.75);
    await a.wait(600);
    await a.say('Now three <strong>short</strong> notes: each damper drops right away and cuts the sound off.', 3400);
    for (const m of [64, 67, 72]) { await a.play(m, 150, 0.75); await a.wait(650); }
    await a.wait(500);
    await a.say('What isn’t selected is <strong>blocked early</strong>. It never gets the chance to be remembered.');
  },
  async unacorda(a) {
    const chatter = [60, 64, 62, 67, 65, 62, 64, 60, 67, 65, 62, 64];
    const playChatter = async (n = chatter.length) => {
      for (let i = 0; i < n; i++) { await a.play(chatter[i % chatter.length], 170, 0.55); await a.wait(70); }
    };
    await a.say('A noisy room at normal volume: background chatter.', 3000);
    await playChatter();
    await a.wait(600);
    a.pedal('unaCorda', true);
    await a.say('The soft pedal goes down and the room is tuned out. Same chatter, but <strong>quieter and duller</strong>.', 4200);
    await playChatter();
    await a.wait(600);
    await a.say('The pedal is still down. Keep listening to the chatter… someone is about to call your name.', 4600);
    // the turned-down chatter keeps going in the background while the name is called
    let talking = true;
    const background = (async () => { while (talking) await playChatter(4); })().catch(() => {});
    await a.wait(1800);
    a.spot({ kicker: 'Breaking through the filter', big: '“Your name!”', sub: 'Everything else is still turned down, but this gets through.', tone: 'alert' });
    await a.play(79, 420, 1.0, { salient: true });
    await a.wait(80);
    await a.play(76, 900, 1.0, { salient: true });
    await a.wait(2600);
    talking = false;
    await background;
    a.unspot();
    a.pedal('unaCorda', false);
    await a.say('The chatter stayed turned down, but your name broke straight through. Important signals don’t need much volume to get noticed.');
  },
  async sostenuto(a) {
    const chord = [36, 43, 52];
    await a.say('Hold a chord (C, G, E).', 1800);
    for (const m of chord) a.press(m, 0.6);
    await a.wait(1200);
    a.pedal('sostenuto', true);
    await a.say('Press the middle pedal. It <strong>catches only these three notes</strong>.', 2600);
    for (const m of chord) a.release(m);
    await a.say('Let go of the keys. The chord keeps ringing because it is being <strong>held in mind</strong>.', 2800);
    await a.say('A melody passes by. Each of its notes fades right away, but the chosen chord stays.', 1200);
    for (const m of [76, 74, 72, 74, 76, 76, 76]) { await a.play(m, 260, 0.7); await a.wait(240); }
    await a.wait(1500);
    a.pedal('sostenuto', false);
    await a.say('The pedal is released, and what was being held is let go.');
  },
  async sustain(a) {
    const run = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72];
    a.pedal('sustain', true);
    await a.say('Sustain pedal down: nothing is filtered. Listen to a quick run of notes.', 3400);
    for (const m of run) { await a.play(m, 90, 0.7); await a.wait(20); }
    await a.wait(1200);
    await a.say('Every note is still ringing, and they have blurred together. That’s <strong>interference</strong>.', 4200);
    a.pedal('sustain', false);
    await a.wait(800);
    await a.say('The same run with filtering: each note is clear and separate.', 2800);
    for (const m of run) { await a.play(m, 90, 0.7); await a.wait(20); }
    await a.wait(1500);
  },
  async pins(a) {
    await a.say('In tune: a well-consolidated memory, steady and clear.', 2600);
    await a.play(69, 2200, 0.7);
    await a.wait(500);
    await a.say('Out of tune: the memory has drifted. Hear the wobble?', 2600);
    a.press(69, 0.7);
    a.press(69, 0.7, { detune: -24, layer: true });
    await a.wait(3200);
    a.release(69);
    await a.wait(500);
    await a.say('Re-tuned by attentive practice: steady again.', 2600);
    await a.play(69, 2200, 0.7);
    await a.wait(800);
  },
  async desk(a) {
    const beat = 520;
    await a.say('A familiar melody. Watch the red note move along the score.', 3000);
    // play the first phrase, stopping just before its last note
    for (let i = 0; i < 14; i++) {
      const [m, beats] = ODE[i];
      a.score({ current: i });
      await a.play(m, beats * beat * 0.88, 0.68);
      await a.wait(beats * beat * 0.12);
    }
    a.score({ mystery: 14 });
    a.caption('');
    // a short pause (~3.5 s): long enough to imagine the note, short enough to still remember it
    for (let s = 4; s >= 1; s--) {
      a.spot({
        kicker: 'Pause',
        big: 'What’s the next note?',
        sub: `Can you already hear it in your head?<span class="count">${s}</span>`,
      });
      await a.wait(875);
    }
    a.unspot();
    a.score({ current: 14 });
    const [answer] = ODE[14];
    a.press(answer, 0.72);
    a.spot({ kicker: 'There it is', big: 'You knew it.', sub: 'Your memory predicted the note before you heard it.', tone: 'reveal' });
    await a.wait(1600);
    a.release(answer);
    await a.wait(2600);
    a.unspot();
    a.score({});
    await a.say('That prediction came from <strong>long-term memory</strong>, and it told your attention exactly what to listen for.');
  },
  async lid(a) {
    const chord = [60, 64, 67, 72];
    a.lid(false);
    await a.say('Lid closed: tired, low alertness. The sound stays trapped inside.', 3000);
    chord.forEach((m) => a.press(m, 0.75));
    await a.wait(1800);
    chord.forEach((m) => a.release(m));
    await a.wait(600);
    a.lid(true);
    await a.say('Lid open: alert. The very same notes carry much further.', 3000);
    chord.forEach((m) => a.press(m, 0.75));
    await a.wait(2000);
    chord.forEach((m) => a.release(m));
    await a.wait(1200);
  },
  async finale(a) {
    const chords = [[48, 60, 64, 67], [53, 60, 65, 69], [55, 59, 62, 67], [48, 60, 64, 67, 72]];
    for (let i = 0; i < chords.length; i++) {
      const last = i === chords.length - 1;
      if (last) a.spot({ kicker: 'Fin', big: 'Thank you', sub: 'for listening.', tone: 'reveal' });
      chords[i].forEach((m) => a.press(m, last ? 0.66 : 0.6));
      await a.wait(last ? 3600 : 900);
      chords[i].forEach((m) => a.release(m));
    }
    await a.wait(1200);
    a.unspot();
  },
};

function resetStage() {
  engine.releaseAll();
  setLid(true);
  hideSpot();
  showCaption('');
  P.score.set({});
}

async function runDemo(name) {
  if (!DEMOS[name]) return;
  ensureAudio();
  const token = ++demoToken;
  resetStage();
  const ol = card.querySelector('.steps');
  if (ol) { ol.innerHTML = ''; ol.hidden = true; }
  const btn = card.querySelector('.listen');
  if (btn) { btn.disabled = true; btn.querySelector('.ico').textContent = '♪'; btn.querySelector('.txt').textContent = 'Listening…'; }
  const alive = () => token === demoToken;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = {
    async wait(ms) { await sleep(ms); if (!alive()) throw CANCEL; },
    press(m, vel = 0.7, opts) { if (!alive()) throw CANCEL; engine.noteOn(m, vel, opts); },
    release(m) { if (alive()) engine.noteOff(m); },
    async play(m, dur = 300, vel = 0.7, opts) { a.press(m, vel, opts); await a.wait(dur); a.release(m); },
    pedal(n, on) { if (alive()) engine.setPedal(n, on); },
    caption(t) { if (alive()) showCaption(t); },
    async say(t, ms) { if (!alive()) throw CANCEL; showCaption(t); addStep(t); await a.wait(ms ?? readTime(t)); },
    spot(o) { if (alive()) showSpot(o); },
    unspot() { if (alive()) hideSpot(); },
    score(s) { if (alive()) P.score.set(s); },
    lid(open) { if (alive()) setLid(open); },
  };
  demoActive = true;
  document.body.classList.add('demo-playing');
  try {
    await DEMOS[name](a);
  } catch (e) {
    if (e !== CANCEL) console.error(e);
  } finally {
    if (alive()) {
      demoActive = false;
      document.body.classList.remove('demo-playing');
      resetStage();
      const cur = card.querySelector('.steps li.cur');
      if (cur) cur.classList.remove('cur');
      if (btn && btn.isConnected) {
        btn.disabled = false;
        btn.querySelector('.ico').textContent = '↻';
        btn.querySelector('.txt').textContent = 'Listen again';
      }
      const next = card.querySelector('.next');
      if (next) next.classList.add('ready');
    }
  }
}
// Cancels a running demo and clears what it left behind. When no demo is playing this does
// nothing, so the visitor's own pedals, lid and ringing notes are left alone.
function stopDemo() {
  demoToken++;
  if (!demoActive) return;
  demoActive = false;
  document.body.classList.remove('demo-playing');
  resetStage();
}

// ------------------------------------------------------------------ tour
let touring = false;
let tourIndex = 0;
function startTour() {
  ensureAudio();
  touring = true;
  document.body.classList.add('touring');
  goTour(0);
}
function exitTour() {
  if (!touring) return;
  touring = false;
  setNav('explore');
  stopDemo();
  card.hidden = true;
  document.body.classList.remove('touring');
  select(null);
  flyTo('overview');
}
function goTour(i) {
  stopDemo();
  tourIndex = Math.max(0, Math.min(TOUR.length - 1, i));
  const step = TOUR[tourIndex];
  const part = step.part ? PARTS[step.part] : null;
  selected = step.part || null;
  flyTo(step.part || step.view || 'overview');
  const tour = { index: tourIndex, total: TOUR.length, last: tourIndex === TOUR.length - 1 };
  if (part) {
    renderCard({ eyebrow: `Guided Tour · Stop ${tourIndex}`, topic: part.topic, title: part.name, represents: part.represents, how: part.how, listen: part.listen, demo: part.demo, tour });
  } else {
    renderCard({ eyebrow: 'Guided Tour', title: step.title, represents: step.represents, how: step.text, listen: step.listen, demo: step.demo, tour });
  }
  if (step.final) runDemo('finale');
}

function setNav(which) {
  $('#navTour').classList.toggle('active', which === 'tour');
  $('#navExplore').classList.toggle('active', which === 'explore');
}
function goTourMode() { hideIntro(); startTour(); setNav('tour'); }
function goExploreMode() { ensureAudio(); hideIntro(); exitTour(); setNav('explore'); }
$('#navTour').addEventListener('click', goTourMode);
$('#startTour').addEventListener('click', goTourMode);
$('#navExplore').addEventListener('click', goExploreMode);
$('#startExplore').addEventListener('click', goExploreMode);
function hideIntro() {
  const intro = $('#intro');
  if (!intro || intro.classList.contains('gone')) return;
  intro.classList.add('gone');
  setTimeout(() => intro.remove(), 600);
}
// the intro buttons stay disabled until everything above is wired up
document.querySelectorAll('#intro button').forEach((b) => { b.disabled = false; });

// ------------------------------------------------------------------ memory meter
const meter = $('#meter');
const mctx = meter.getContext('2d');
function sizeMeter() {
  const w = meter.clientWidth, h = meter.clientHeight;
  const dpr = Math.min(window.devicePixelRatio, 2);
  meter.width = Math.round(w * dpr); meter.height = Math.round(h * dpr);
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', sizeMeter);
sizeMeter();

const COLORS = { focus: '#d9a945', held: '#efe3c8', sustained: '#8fb5d9', soft: '#a995c9', salient: '#e0664f', fading: '#6b5f52' };
function stateOf(m) {
  if (engine.kind[m] === 'salient') return 'salient';
  if (engine.sostenutoSet.has(m)) return 'focus';
  if (engine.kind[m] === 'soft') return 'soft';
  if (engine.held[m]) return 'held';
  if (!engine.isDamped(m)) return 'sustained';
  return 'fading';
}

function drawMeter() {
  const w = meter.clientWidth, h = meter.clientHeight;
  mctx.clearRect(0, 0, w, h);
  const n = MIDI_HIGH - MIDI_LOW + 1;
  const bw = w / n;
  const base = h - 13;
  mctx.font = 'italic 11px "EB Garamond", Georgia, serif';
  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) {
    const i = m - MIDI_LOW;
    const x = i * bw;
    mctx.fillStyle = isBlack(m) ? 'rgba(239,227,200,0.07)' : 'rgba(239,227,200,0.14)';
    mctx.fillRect(x + 0.5, base, Math.max(1, bw - 1), 3);
    if (m % 12 === 0) { mctx.fillStyle = 'rgba(239,227,200,0.45)'; mctx.fillText(noteName(m), x, h - 1); }
    const lvl = engine.level[m];
    if (lvl > 0.003) {
      const bh = Math.max(2, Math.sqrt(lvl) * (base - 4));
      mctx.fillStyle = COLORS[stateOf(m)];
      mctx.globalAlpha = 0.35 + 0.65 * Math.min(1, lvl * 2);
      mctx.fillRect(x + 0.5, base - bh, Math.max(1.5, bw - 1), bh);
      mctx.globalAlpha = 1;
    }
  }
}

let lastCountText = '';
function updateCounts() {
  const focus = engine.sostenutoSet.size;
  let activeCount = 0;
  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) if (engine.level[m] > 0.1) activeCount++;
  // working-memory span: Miller's (1956) "magical number 7 ± 2" chunks
  const SPAN = 7;
  let txt = `<b>${activeCount}</b> ringing · <b class="${focus > SPAN ? 'over' : ''}">${focus}</b> held in focus`;
  if (focus > SPAN) txt += ' <em>(more than 7 ± 2: real working memory would start dropping items)</em>';
  if (txt !== lastCountText) { $('#focusCount').innerHTML = txt; lastCountText = txt; }
}

// keep the piano centered in the area not covered by the panels and dock
const viewOff = { x: 0, y: 0 };
function updateViewOffset(dt) {
  const W = canvas.clientWidth, H = canvas.clientHeight;
  const visible = (el) => el && !el.hidden && getComputedStyle(el).display !== 'none';
  const panel = visible(card) ? card : null;
  let tx = 0;
  const dockTop = $('#dock').offsetTop;
  let bottom = dockTop; // lowest pixel of the canvas not covered by UI
  // let the side panels use all the height above the bottom bar, and keep captions just above it
  const stage = canvas.parentElement;
  const freeH = `${Math.max(160, dockTop - 30)}px`;
  if (stage.style.getPropertyValue('--free-h') !== freeH) {
    stage.style.setProperty('--free-h', freeH);
    stage.style.setProperty('--caption-bottom', `${H - dockTop + 14}px`);
  }
  if (W > 700) {
    const left = $('#partList');
    const leftW = visible(left) ? left.offsetWidth + 16 : 0;
    const rightW = panel ? panel.offsetWidth + 16 : 0;
    tx = (rightW - leftW) / 2;
  } else if (panel) {
    bottom = Math.min(bottom, panel.offsetTop);
  }
  const ty = (H - bottom) / 2;
  const k = Math.min(1, dt * 6);
  viewOff.x += (tx - viewOff.x) * k;
  viewOff.y += (ty - viewOff.y) * k;
  if (Math.abs(viewOff.x) < 0.5 && Math.abs(viewOff.y) < 0.5) camera.clearViewOffset();
  else camera.setViewOffset(W, H, viewOff.x, viewOff.y, W, H);
}

// ------------------------------------------------------------------ animation loop
const hammerHit = new Float64Array(128).fill(-1);
engine.on('strike', (m) => { hammerHit[m] = performance.now(); });
const hammerBaseY = P.hammers[0].position.y;
const GLOW = {
  held: new THREE.Color(1.6, 1.35, 0.95),
  focus: new THREE.Color(1.9, 1.35, 0.35),
  salient: new THREE.Color(2.0, 0.6, 0.45),
  soft: new THREE.Color(1.1, 0.95, 1.7),
  sustained: new THREE.Color(0.9, 1.3, 1.9),
  fading: new THREE.Color(1.4, 1.2, 0.95),
};
const colAttr = P.strings.geometry.attributes.color;
let lidAngle = 0.55;
let shift = 0;
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  engine.update(dt);

  if (tween) {
    const k = ease(Math.min(1, (now - tween.t0) / tween.dur));
    camera.position.lerpVectors(tween.fromP, tween.toP, k);
    controls.target.lerpVectors(tween.fromT, tween.toT, k);
    if (k >= 1) tween = null;
  }
  controls.update();

  const lerp = (a, b, k) => a + (b - a) * Math.min(1, k * dt * 60);
  P.notes.forEach((m, i) => {
    const key = P.keys[m];
    const target = engine.held[m] ? (isBlack(m) ? 0.075 : 0.06) : 0;
    key.rotation.x = lerp(key.rotation.x, target, 0.45);

    const h = P.hammers[i];
    const since = (now - hammerHit[m]) / 1000;
    h.position.y = since >= 0 && since < 0.16 ? hammerBaseY + Math.sin((Math.PI * since) / 0.16) * 0.024 : hammerBaseY;

    const d = P.dampers[m];
    if (d) d.position.y = lerp(d.position.y, 0.801 + (engine.isDamped(m) ? 0 : 0.016), 0.25);

    const lvl = Math.min(1, engine.level[m] * 1.7);
    const glow = GLOW[stateOf(m)];
    _c.copy(P.stringBaseColors[i]).lerp(glow, lvl);
    colAttr.setXYZ(i * 2, _c.r, _c.g, _c.b);
    colAttr.setXYZ(i * 2 + 1, _c.r, _c.g, _c.b);
    _c.copy(glow).multiplyScalar(0.45 * lvl);
    P.stringGlow.setColorAt(i, _c);
  });
  colAttr.needsUpdate = true;
  P.stringGlow.instanceColor.needsUpdate = true;

  for (const [name, pivot] of Object.entries(P.pedals)) {
    pivot.rotation.x = lerp(pivot.rotation.x, engine.pedals[name] ? 0.2 : 0, 0.25);
  }
  shift = lerp(shift, engine.pedals.unaCorda ? 0.01 : 0, 0.2);
  P.keyboard.position.x = shift;
  P.action.position.x = shift;

  const lidTarget = lidOpen ? 0.55 : 0;
  if (Math.abs(lidAngle - lidTarget) > 0.0005) {
    lidAngle = lerp(lidAngle, lidTarget, 0.08);
    P.setLidAngle(lidAngle);
  }

  updateViewOffset(dt);
  updateHover();
  applyHighlights(now / 1000);
  renderer.render(scene, camera);
  drawMeter();
  updateCounts();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
};
