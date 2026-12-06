(function () {
// Procedural 3D grand piano built from simple geometry (no model files needed).
// Coordinates: x = across the keyboard (bass is -x), y = up, z = toward the player (+z).
// The case front edge sits at z = 0; the tail extends toward -z.
// THREE is provided globally (window.THREE) by index.html before buildPiano() is called.

const MIDI_LOW = 21;   // A0
const MIDI_HIGH = 108; // C8
const DAMPER_TOP = 88; // notes above this have no dampers (true on real grands)

const RIM_BOTTOM = 0.66;
const RIM_TOP = 0.98;
const RIM_THICK = 0.045;
const SOUNDBOARD_Y = 0.70;
const PLATE_Y = 0.745;
const STRING_Y = 0.80;
const KEY_TOP = 0.722;
const KEYBOARD_W = 1.22;
const WHITE_COUNT = 52;
const WHITE_W = KEYBOARD_W / WHITE_COUNT;

function isBlack(midi) {
  return [1, 3, 6, 8, 10].includes(midi % 12);
}

// ---------- outline helpers ----------
// We describe the case in (x, v) where v = depth behind the front edge (v >= 0).
// Shape space uses (x, -v) so that after rotateX(+90deg) it lands at z = -v.
function outerOutline(path, startV = 0) {
  const P = (x, v) => [x, -v];
  path.moveTo(...P(-0.78, startV));
  path.lineTo(...P(0.78, startV));
  path.lineTo(...P(0.78, Math.max(startV, 0.45)));
  path.bezierCurveTo(...P(0.78, 0.95), ...P(0.15, 0.95), ...P(0.02, 1.45));
  path.bezierCurveTo(...P(-0.08, 1.8), ...P(-0.3, 2.05), ...P(-0.55, 2.05));
  path.bezierCurveTo(...P(-0.72, 2.05), ...P(-0.78, 1.95), ...P(-0.78, 1.8));
  path.lineTo(...P(-0.78, startV));
  return path;
}

function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

// Offset a closed polygon inward by distance d (good enough for this mostly-convex outline).
function insetPolygon(pts, d) {
  const ccw = signedArea(pts) > 0;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n], next = pts[(i + 1) % n];
    const tx = next.x - prev.x, ty = next.y - prev.y;
    const len = Math.hypot(tx, ty) || 1;
    // left normal of tangent
    let nx = -ty / len, ny = tx / len;
    if (!ccw) { nx = -nx; ny = -ny; }
    out.push(new THREE.Vector2(pts[i].x + nx * d, pts[i].y + ny * d));
  }
  return out;
}

function dedupe(pts) {
  const out = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (!last || last.distanceTo(p) > 1e-5) out.push(p);
  }
  if (out.length > 1 && out[0].distanceTo(out[out.length - 1]) < 1e-5) out.pop();
  return out;
}

// Deepest v (behind front) inside polygon at a given x.
function maxDepthAt(x, pts) {
  let best = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if ((a.x - x) * (b.x - x) <= 0 && a.x !== b.x) {
      const t = (x - a.x) / (b.x - a.x);
      const y = a.y + t * (b.y - a.y);
      best = Math.max(best, -y);
    }
  }
  return best;
}

// Max x of polygon at a given depth v
function maxXAtDepth(v, pts) {
  let best = -Infinity;
  const yy = -v;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    if ((a.y - yy) * (b.y - yy) <= 0 && a.y !== b.y) {
      const t = (yy - a.y) / (b.y - a.y);
      best = Math.max(best, a.x + t * (b.x - a.x));
    }
  }
  return best;
}

function flatShapeGeometry(shape, yTop, depth) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 48 });
  g.rotateX(Math.PI / 2);
  g.translate(0, yTop, 0);
  return g;
}

// ---------- textures ----------
function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#d7b07a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 512;
    g.strokeStyle = `rgba(${120 + Math.random() * 40},${80 + Math.random() * 30},40,${0.08 + Math.random() * 0.14})`;
    g.lineWidth = 0.5 + Math.random() * 2.5;
    g.beginPath();
    g.moveTo(x, 0);
    g.bezierCurveTo(x + Math.random() * 8 - 4, 170, x + Math.random() * 8 - 4, 340, x + Math.random() * 6 - 3, 512);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

// "Ode to Joy" (Beethoven, public domain), first eight bars in 4/4: [midi note, beats]
const ODE = [
  [64, 1], [64, 1], [65, 1], [67, 1],
  [67, 1], [65, 1], [64, 1], [62, 1],
  [60, 1], [60, 1], [62, 1], [64, 1],
  [64, 1.5], [62, 0.5], [62, 2],
  [64, 1], [64, 1], [65, 1], [67, 1],
  [67, 1], [65, 1], [64, 1], [62, 1],
  [60, 1], [60, 1], [62, 1], [64, 1],
  [62, 1.5], [60, 0.5], [60, 2],
];
// diatonic staff step above the bottom line (E4) of a treble staff
const STEP = { 60: -2, 62: -1, 64: 0, 65: 1, 67: 2, 69: 3, 71: 4, 72: 5 };

// Draws the score on a canvas; can highlight the note being played or hide one as a "?"
function createScore() {
  const c = document.createElement('canvas');
  c.width = 1200; c.height = 452;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const INK = '#2a2119', RED = '#8b1e2d';
  const gap = 15;                     // distance between staff lines
  const systems = [{ top: 168, x0: 158 }, { top: 338, x0: 112 }];
  const L = 40, R = 1160;
  let state = { current: -1, mystery: -1 };

  // place each note: system, x, y
  const layout = [];
  {
    // group notes into bars of 4 beats
    const bars = [];
    let cur = [], beat = 0;
    for (const [m, beats] of ODE) {
      cur.push({ m, beats });
      beat += beats;
      if (beat >= 4) { bars.push(cur); cur = []; beat = 0; }
    }
    // engraver-style spacing: longer notes get more room, but not proportionally more
    bars.forEach((notesInBar, bar) => {
      const sys = systems[bar < 4 ? 0 : 1];
      const barW = (R - sys.x0) / 4;
      const pad = 26;
      const weights = notesInBar.map((n) => 0.5 + 0.5 * Math.pow(n.beats, 0.7));
      const total = weights.reduce((s, w) => s + w, 0);
      let acc = 0;
      notesInBar.forEach((n, k) => {
        const x = sys.x0 + (bar % 4) * barW + pad + (acc / total) * (barW - pad * 1.2);
        acc += weights[k];
        const bottom = sys.top + gap * 4;
        layout.push({ m: n.m, beats: n.beats, x, y: bottom - STEP[n.m] * (gap / 2), step: STEP[n.m], sys });
      });
    });
  }

  function note(n, color, faded) {
    const rx = gap * 0.66, ry = gap * 0.47;
    g.save();
    g.globalAlpha = faded ? 0.22 : 1;
    g.fillStyle = g.strokeStyle = color;
    // ledger line for middle C
    if (n.step <= -2) {
      g.lineWidth = 1.6;
      g.beginPath(); g.moveTo(n.x - rx - 6, n.sys.top + gap * 5); g.lineTo(n.x + rx + 6, n.sys.top + gap * 5); g.stroke();
    }
    g.beginPath();
    g.ellipse(n.x, n.y, rx, ry, -0.35, 0, Math.PI * 2);
    if (n.beats >= 2) { g.lineWidth = 2.6; g.stroke(); } else g.fill();
    // stem (up, on the right)
    const sx = n.x + rx - 1.2, top = n.y - gap * 3.5;
    g.lineWidth = 1.9;
    g.beginPath(); g.moveTo(sx, n.y - 2); g.lineTo(sx, top); g.stroke();
    // eighth-note flag
    if (n.beats === 0.5) {
      g.lineWidth = 2.4;
      g.beginPath(); g.moveTo(sx, top);
      g.bezierCurveTo(sx + 4, top + 10, sx + 16, top + 16, sx + 11, top + 34);
      g.stroke();
    }
    // augmentation dot (moved into a space if the note sits on a line)
    if (n.beats === 1.5) {
      const dy = n.step % 2 === 0 ? -gap / 2 : 0;
      g.beginPath(); g.arc(n.x + rx + 9, n.y + dy, 3.2, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  function draw() {
    g.fillStyle = '#f5eedd';
    g.fillRect(0, 0, c.width, c.height);
    // title block
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.font = 'italic 700 46px "Old Standard TT", Georgia, serif';
    g.fillText('Ode to Joy', c.width / 2, 66);
    g.font = '20px "EB Garamond", Georgia, serif';
    g.textAlign = 'right';
    g.fillText('L. van Beethoven', R, 104);
    g.textAlign = 'left';
    g.font = 'italic 20px "EB Garamond", Georgia, serif';
    g.fillText('from Symphony No. 9', L, 104);

    for (const [i, sys] of systems.entries()) {
      g.strokeStyle = INK;
      g.lineWidth = 1.5;
      for (let l = 0; l < 5; l++) {
        g.beginPath(); g.moveTo(L, sys.top + l * gap); g.lineTo(R, sys.top + l * gap); g.stroke();
      }
      // treble clef (music font), its curl circling the G line
      g.fillStyle = INK;
      g.textAlign = 'left';
      g.font = `${gap * 4.6}px "Noto Music", "Segoe UI Symbol", "Apple Symbols", serif`;
      g.fillText('\u{1D11E}', L + 4, sys.top + gap * 3.95);
      if (i === 0) {
        g.font = `700 ${gap * 2.3}px "Old Standard TT", Georgia, serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('4', 122, sys.top + gap * 1);
        g.fillText('4', 122, sys.top + gap * 3);
        g.textBaseline = 'alphabetic';
      }
      // bar lines
      const barW = (R - sys.x0) / 4;
      for (let b = 1; b <= 4; b++) {
        const x = sys.x0 + b * barW;
        if (i === 1 && b === 4) {
          g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 9, sys.top); g.lineTo(x - 9, sys.top + gap * 4); g.stroke();
          g.fillRect(x - 5, sys.top, 5, gap * 4);
        } else {
          g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, sys.top); g.lineTo(x, sys.top + gap * 4); g.stroke();
        }
      }
      g.font = 'italic 16px "EB Garamond", Georgia, serif';
      g.textAlign = 'left';
      g.fillText(String(i * 4 + 1), L, sys.top - 14);
    }

    layout.forEach((n, i) => {
      if (i === state.current) {
        note(n, RED);
      } else if (i === state.mystery) {
        note(n, INK, true);
        g.fillStyle = RED;
        g.textAlign = 'center';
        g.font = `italic 700 ${gap * 4}px "Old Standard TT", Georgia, serif`;
        g.fillText('?', n.x, n.sys.top - 16);
      } else note(n, INK);
    });
    tex.needsUpdate = true;
  }

  draw();
  if (document.fonts) {
    Promise.all([
      document.fonts.load('40px "Noto Music"', '\u{1D11E}'),
      document.fonts.load('italic 700 40px "Old Standard TT"'),
      document.fonts.load('20px "EB Garamond"'),
    ]).then(draw, draw);
  }
  return { texture: tex, set(s) { state = { current: -1, mystery: -1, ...s }; draw(); } };
}

// ---------- build ----------
function buildPiano() {
  const root = new THREE.Group();
  const parts = {};        // partId -> array of materials to highlight
  const pickables = [];    // meshes that can be clicked/hovered
  const addPart = (id, mat) => { (parts[id] ||= []).push(mat); };
  const pick = (mesh, part, extra = {}) => { mesh.userData.part = part; Object.assign(mesh.userData, extra); pickables.push(mesh); };

  const lacquer = () => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 });
    m.userData.hl = 0.1; // subtle highlight so black parts stay black
    return m;
  };
  const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });

  // --- outlines ---
  const outerShape = outerOutline(new THREE.Shape());
  const outerPts = dedupe(outerShape.getPoints(64));
  const innerPts = insetPolygon(outerPts, RIM_THICK);
  const platePts = insetPolygon(outerPts, RIM_THICK + 0.025);

  // --- rim (case walls) ---
  const rimShape = new THREE.Shape(outerPts);
  rimShape.holes.push(new THREE.Path(innerPts));
  const caseMat = lacquer();
  const rim = new THREE.Mesh(flatShapeGeometry(rimShape, RIM_TOP, RIM_TOP - RIM_BOTTOM), caseMat);
  rim.castShadow = true; rim.receiveShadow = true;
  root.add(rim);

  // bottom of case
  const bottom = new THREE.Mesh(flatShapeGeometry(new THREE.Shape(outerPts), RIM_BOTTOM + 0.02, 0.03), caseMat);
  bottom.castShadow = true;
  root.add(bottom);

  // --- soundboard ---
  const sbMat = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.55 });
  const soundboard = new THREE.Mesh(flatShapeGeometry(new THREE.Shape(innerPts), SOUNDBOARD_Y, 0.01), sbMat);
  soundboard.receiveShadow = true;
  root.add(soundboard);

  // ribs/bridge hint: a curved bridge line across soundboard
  const bridgeMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.6 });

  // --- cast iron plate with cut-outs ---
  const plateShape = new THREE.Shape(platePts.filter(p => -p.y > 0.035));
  const holes = [[-0.32, 1.12, 0.13], [0.1, 0.82, 0.1], [-0.52, 1.55, 0.09], [0.38, 0.6, 0.075]];
  for (const [hx, hv, r] of holes) {
    const h = new THREE.Path();
    h.absellipse(hx, -hv, r, r * 1.35, 0, Math.PI * 2, true);
    plateShape.holes.push(h);
  }
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.75, roughness: 0.35 });
  const plate = new THREE.Mesh(flatShapeGeometry(plateShape, PLATE_Y + 0.015, 0.015), plateMat);
  plate.castShadow = true; plate.receiveShadow = true;
  root.add(plate);

  // --- strings ---
  const notes = [];
  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) notes.push(m);
  const dummy0 = new THREE.Object3D();
  const stringX = (i) => -0.66 + 1.32 * (i / 87);
  const stringStartV = 0.085;
  const stringEndV = [];
  const sPos = [], sCol = [];
  const baseColors = [];
  notes.forEach((m, i) => {
    const x = stringX(i);
    const maxV = maxDepthAt(x, platePts) - 0.06;
    const natural = 1.85 * Math.pow(0.5, (i / 12) * 0.62);
    const endV = stringStartV + Math.max(0.22, Math.min(natural, maxV - stringStartV));
    stringEndV.push(endV);
    sPos.push(x, STRING_Y, -stringStartV, x, STRING_Y, -endV);
    const c = i < 20 ? new THREE.Color(0xb87a4b) : new THREE.Color(0xbfc3c8);
    baseColors.push(c);
    sCol.push(c.r, c.g, c.b, c.r, c.g, c.b);
  });
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  sGeo.setAttribute('color', new THREE.Float32BufferAttribute(sCol, 3));
  const stringMat = new THREE.LineBasicMaterial({ vertexColors: true, color: 0xd0d0d0 });
  const strings = new THREE.LineSegments(sGeo, stringMat);
  root.add(strings);

  // additive glow strip along each string, lit up by main.js when the string vibrates
  const glowGeo = new THREE.PlaneGeometry(1, 1);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const stringGlow = new THREE.InstancedMesh(glowGeo, glowMat, notes.length);
  notes.forEach((m, i) => {
    const len = stringEndV[i] - stringStartV;
    dummy0.position.set(stringX(i), STRING_Y + 0.002, -(stringStartV + len / 2));
    dummy0.scale.set(0.011, 1, len);
    dummy0.updateMatrix();
    stringGlow.setMatrixAt(i, dummy0.matrix);
    stringGlow.setColorAt(i, new THREE.Color(0, 0, 0));
  });
  stringGlow.raycast = () => {};
  stringGlow.renderOrder = 2;
  root.add(stringGlow);

  // bridge (curve under string ends) + hitch pins row
  {
    const pts = notes.map((m, i) => new THREE.Vector3(stringX(i), STRING_Y - 0.012, -(stringEndV[i] - 0.03)));
    const curve = new THREE.CatmullRomCurve3(pts);
    const bridge = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, 0.008, 6, false), bridgeMat);
    root.add(bridge);
  }

  // --- tuning pins (instanced) ---
  const pinMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1, roughness: 0.25 });
  const pins = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.04, 8), pinMat, notes.length * 2);
  const dummy = new THREE.Object3D();
  let pi = 0;
  notes.forEach((m, i) => {
    for (let k = 0; k < 2; k++) {
      dummy.position.set(stringX(i) + (k ? 0.004 : -0.004), PLATE_Y + 0.035, -(0.05 + (i % 2) * 0.018 + k * 0.009));
      dummy.updateMatrix();
      pins.setMatrixAt(pi++, dummy.matrix);
    }
  });
  pins.castShadow = true;
  root.add(pins);
  addPart('pins', pinMat);
  {
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.06), proxyMat);
    proxy.position.set(0, PLATE_Y + 0.04, -0.065);
    pick(proxy, 'pins');
    root.add(proxy);
  }

  // --- action: hammers (shift with una corda) ---
  const action = new THREE.Group();
  root.add(action);
  const feltMat = new THREE.MeshStandardMaterial({ color: 0xede5d2, roughness: 0.95 });
  const shankMat = new THREE.MeshStandardMaterial({ color: 0xa47a4a, roughness: 0.7 });
  addPart('hammers', feltMat); addPart('hammers', shankMat);
  const hammerGeo = new THREE.BoxGeometry(0.011, 0.022, 0.03);
  const shankGeo = new THREE.BoxGeometry(0.004, 0.004, 0.09);
  const hammers = [];
  const HAMMER_V = 0.16;
  notes.forEach((m, i) => {
    const h = new THREE.Group();
    h.position.set(stringX(i), STRING_Y - 0.03, -HAMMER_V);
    const head = new THREE.Mesh(hammerGeo, feltMat);
    head.castShadow = true;
    const shank = new THREE.Mesh(shankGeo, shankMat);
    shank.position.set(0, -0.006, 0.055);
    h.add(head, shank);
    action.add(h);
    hammers.push(h);
  });
  {
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.05, 0.12), proxyMat);
    proxy.position.set(0, STRING_Y - 0.02, -HAMMER_V + 0.04);
    pick(proxy, 'hammers');
    action.add(proxy);
  }

  // --- dampers ---
  const damperFelt = new THREE.MeshStandardMaterial({ color: 0x2d2622, roughness: 0.95 });
  const damperWood = new THREE.MeshStandardMaterial({ color: 0x9b7448, roughness: 0.6 });
  addPart('dampers', damperFelt); addPart('dampers', damperWood);
  const dampers = {};
  const DAMPER_V = 0.27;
  notes.forEach((m, i) => {
    if (m > DAMPER_TOP) return;
    const d = new THREE.Group();
    const felt = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.045), damperFelt);
    felt.position.y = 0.006;
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.016, 0.03), damperWood);
    top.position.y = 0.02;
    felt.castShadow = top.castShadow = true;
    d.add(felt, top);
    d.position.set(stringX(i), STRING_Y + 0.001, -DAMPER_V);
    root.add(d);
    dampers[m] = d;
  });
  {
    const lastIdx = DAMPER_TOP - MIDI_LOW;
    const w = stringX(lastIdx) - stringX(0) + 0.03;
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.07), proxyMat);
    proxy.position.set((stringX(lastIdx) + stringX(0)) / 2, STRING_Y + 0.02, -DAMPER_V);
    pick(proxy, 'dampers');
    root.add(proxy);
  }

  // --- keyboard (shifts with una corda) ---
  const keyboard = new THREE.Group();
  root.add(keyboard);
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f2e8, roughness: 0.35 });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.3 });
  blackMat.userData.hl = 0.08; // keep black keys looking black when highlighted
  addPart('keys', whiteMat); addPart('keys', blackMat);
  const keys = {};
  const WHITE_LEN = 0.15, BLACK_LEN = 0.095;
  const whiteGeo = new THREE.BoxGeometry(WHITE_W - 0.0012, 0.022, WHITE_LEN);
  whiteGeo.translate(0, -0.011, WHITE_LEN / 2);
  const blackGeo = new THREE.BoxGeometry(WHITE_W * 0.58, 0.014, BLACK_LEN);
  blackGeo.translate(0, 0.007, BLACK_LEN / 2);
  let wi = 0;
  const keyX = {};
  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) {
    if (!isBlack(m)) {
      keyX[m] = -KEYBOARD_W / 2 + (wi + 0.5) * WHITE_W;
      wi++;
    }
  }
  for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) {
    let mesh;
    if (isBlack(m)) {
      const x = (keyX[m - 1] + keyX[m + 1]) / 2;
      mesh = new THREE.Mesh(blackGeo, blackMat);
      mesh.position.set(x, KEY_TOP, 0.005);
    } else {
      mesh = new THREE.Mesh(whiteGeo, whiteMat);
      mesh.position.set(keyX[m], KEY_TOP, 0.005);
    }
    mesh.castShadow = true; mesh.receiveShadow = true;
    keyboard.add(mesh);
    keys[m] = mesh;
    pick(mesh, 'keys', { midi: m });
  }
  // key bed, key slip, cheeks
  const bedMat = lacquer();
  addPart('keys', bedMat);
  const keyBed = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.07, 0.19), bedMat);
  keyBed.position.set(0, KEY_TOP - 0.022 - 0.035, 0.09);
  keyBed.castShadow = true;
  root.add(keyBed);
  const slip = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.035, 0.012), bedMat);
  slip.position.set(0, KEY_TOP - 0.03, 0.19);
  root.add(slip);
  for (const s of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.19), bedMat);
    cheek.position.set(s * (KEYBOARD_W / 2 + 0.042), KEY_TOP - 0.005, 0.095);
    cheek.castShadow = true;
    root.add(cheek);
  }

  // --- music desk with score ---
  const deskGroup = new THREE.Group();
  deskGroup.position.set(0, RIM_TOP + 0.005, -0.25);
  deskGroup.rotation.x = -0.26;
  const deskMat = lacquer();
  const score = createScore();
  // the sheet glows a little on its own so the notation stays readable in shadow
  const sheetMat = new THREE.MeshStandardMaterial({
    map: score.texture, emissiveMap: score.texture, emissive: 0x8a8378, roughness: 0.9,
  });
  addPart('desk', deskMat);
  const deskBoard = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.3, 0.018), deskMat);
  deskBoard.position.y = 0.15;
  deskBoard.castShadow = true;
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.02, 0.05), deskMat);
  ledge.position.set(0, 0.01, 0.025);
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.234), sheetMat);
  sheet.position.set(0, 0.145, 0.0105);
  deskGroup.add(deskBoard, ledge, sheet);
  root.add(deskGroup);
  // desk rails spanning the rim
  for (const z of [-0.225, -0.285]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.014, 0.025), caseMat);
    rail.position.set(0, RIM_TOP - 0.007, z);
    rail.castShadow = true;
    root.add(rail);
  }
  for (const mm of [deskBoard, ledge, sheet]) pick(mm, 'desk');

  // --- lid (hinged on the bass side) ---
  const lidPivot = new THREE.Group();
  lidPivot.position.set(-0.78, RIM_TOP, 0);
  const lidShape = outerOutline(new THREE.Shape(), 0.3);
  const lidGeo = flatShapeGeometry(lidShape, 0.018, 0.018);
  lidGeo.translate(0.78, 0, 0);
  const lidMat = lacquer();
  addPart('lid', lidMat);
  const lid = new THREE.Mesh(lidGeo, lidMat);
  lid.castShadow = true;
  lidPivot.add(lid);
  root.add(lidPivot);
  pick(lid, 'lid');

  // prop stick (rebuilt whenever lid angle changes)
  const stickMat = lidMat;
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 10), stickMat);
  stick.castShadow = true;
  root.add(stick);
  pick(stick, 'lid');
  const stickV = 0.95;
  const stickBaseX = maxXAtDepth(stickV, outerPts) - 0.04;
  function setLidAngle(theta) {
    lidPivot.rotation.z = theta;
    const dx = stickBaseX + 0.78;
    const top = new THREE.Vector3(-0.78 + dx * Math.cos(theta) + 0.01, RIM_TOP + dx * Math.sin(theta) - 0.005, -stickV);
    const base = new THREE.Vector3(stickBaseX, RIM_TOP, -stickV);
    const len = top.distanceTo(base);
    stick.visible = len > 0.06;
    stick.scale.set(1, Math.max(len, 0.001), 1);
    stick.position.copy(base).add(top).multiplyScalar(0.5);
    stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(base).normalize());
  }

  // --- legs ---
  const legMat = caseMat;
  const legGeo = new THREE.CylinderGeometry(0.055, 0.038, RIM_BOTTOM, 16);
  const tailX = -0.42;
  for (const [x, v] of [[-0.68, 0.13], [0.68, 0.13], [tailX, 1.83]]) {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(x, RIM_BOTTOM / 2, -v);
    leg.castShadow = true;
    root.add(leg);
    const caster = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.9, roughness: 0.3 }));
    caster.position.set(x, 0.03, -v);
    root.add(caster);
  }

  // --- lyre + pedals ---
  const lyreMat = caseMat;
  const lyreZ = -0.34;
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.025, RIM_BOTTOM - 0.1, 0.03), lyreMat);
    post.position.set(s * 0.07, 0.1 + (RIM_BOTTOM - 0.1) / 2, lyreZ);
    post.castShadow = true;
    root.add(post);
  }
  const pedalBox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.11), lyreMat);
  pedalBox.position.set(0, 0.07, lyreZ);
  pedalBox.castShadow = true;
  root.add(pedalBox);

  const pedals = {};
  const pedalDefs = [['unaCorda', 'unacorda', -0.075], ['sostenuto', 'sostenuto', 0], ['sustain', 'sustain', 0.075]];
  for (const [name, part, x] of pedalDefs) {
    const brass = new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.22 });
    addPart(part, brass);
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.065, lyreZ + 0.05);
    const geo = new THREE.BoxGeometry(0.035, 0.012, 0.13);
    geo.translate(0, 0, 0.065);
    const pedal = new THREE.Mesh(geo, brass);
    pedal.castShadow = true;
    pivot.add(pedal);
    const proxy = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.16), proxyMat);
    proxy.position.set(0, 0, 0.07);
    pivot.add(proxy);
    root.add(pivot);
    pick(pedal, part, { pedal: name });
    pick(proxy, part, { pedal: name });
    pedals[name] = pivot;
  }

  // floor shadow catcher
  const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 64), new THREE.ShadowMaterial({ opacity: 0.4 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  setLidAngle(0.55);

  return {
    root, parts, pickables, keys, hammers, dampers, pedals, action, keyboard,
    strings, stringGlow, stringBaseColors: baseColors, setLidAngle, notes, score,
  };
}

window.GM = window.GM || {};
GM.piano = { buildPiano, MIDI_LOW, MIDI_HIGH, DAMPER_TOP, isBlack, ODE };
})();
