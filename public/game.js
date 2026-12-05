/* three.js 走 CDN（比穿透通道快得多），失败时回退到 unpkg 和本地副本 */
let THREE = null;
for (const src of [
  'https://cdn.jsdelivr.net/npm/three@0.186.1/build/three.module.js',
  'https://unpkg.com/three@0.186.1/build/three.module.js',
  './vendor/three.module.js',
]) {
  try { THREE = await import(src); break; } catch (e) { /* 试下一个源 */ }
}
if (!THREE) throw new Error('three.js 加载失败');

/* ============================ 方块定义（8 种） ============================ */
const AIR = 0, GRASS = 1, DIRT = 2, STONE = 3, SAND = 4, LOG = 5, LEAVES = 6, WATER = 7, GLASS = 8;
const T = { GRASS_TOP: 0, GRASS_SIDE: 1, DIRT: 2, STONE: 3, SAND: 4, LOG_SIDE: 5, LOG_TOP: 6, LEAVES: 7, WATER: 8, GLASS: 9 };
const BLOCKS = {
  1: { name: '草方块', top: T.GRASS_TOP, side: T.GRASS_SIDE, bottom: T.DIRT, css: '#5a9a3c' },
  2: { name: '泥土', top: T.DIRT, side: T.DIRT, bottom: T.DIRT, css: '#866043' },
  3: { name: '石头', top: T.STONE, side: T.STONE, bottom: T.STONE, css: '#808080' },
  4: { name: '沙子', top: T.SAND, side: T.SAND, bottom: T.SAND, css: '#dbcfa3' },
  5: { name: '木头', top: T.LOG_TOP, side: T.LOG_SIDE, bottom: T.LOG_TOP, css: '#664c2f' },
  6: { name: '树叶', top: T.LEAVES, side: T.LEAVES, bottom: T.LEAVES, css: '#3c6e2d' },
  7: { name: '水', top: T.WATER, side: T.WATER, bottom: T.WATER, css: '#326ec8' },
  8: { name: '玻璃', top: T.GLASS, side: T.GLASS, bottom: T.GLASS, css: '#bfe6ff' },
};
const HOTBAR = [GRASS, DIRT, STONE, SAND, LOG, LEAVES, WATER, GLASS];
const isTransparentBlock = (b) => b === WATER || b === GLASS;
const isSolid = (b) => b !== AIR && b !== WATER;

/* ============================ 纹理图集 ============================ */
function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

function makeAtlas() {
  const S = 16, N = 4, cv = document.createElement('canvas');
  cv.width = cv.height = S * N;
  const g = cv.getContext('2d');
  const at = (t) => ({ x: (t % N) * S, y: Math.floor(t / N) * S });
  const paint = (t, rgb, amt, seed) => {
    const p = at(t);
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const n = (hash2(i, j, seed) - 0.5) * 2 * amt;
      g.fillStyle = `rgb(${clamp255(rgb[0] + n)},${clamp255(rgb[1] + n)},${clamp255(rgb[2] + n)})`;
      g.fillRect(p.x + i, p.y + j, 1, 1);
    }
  };
  paint(T.DIRT, [134, 96, 67], 16, 11);
  paint(T.STONE, [128, 128, 128], 20, 22);
  paint(T.SAND, [219, 207, 163], 14, 33);
  paint(T.GRASS_TOP, [92, 150, 62], 22, 44);
  paint(T.LEAVES, [58, 108, 44], 34, 55);
  // 草方块侧面：泥土 + 顶部草皮锯齿
  paint(T.GRASS_SIDE, [134, 96, 67], 16, 66);
  {
    const p = at(T.GRASS_SIDE);
    for (let i = 0; i < S; i++) {
      const hgt = 3 + Math.round(hash2(i, 0, 9) * 3);
      for (let j = 0; j < hgt; j++) {
        const n = (hash2(i, j, 77) - 0.5) * 2 * 20;
        g.fillStyle = `rgb(${clamp255(92 + n)},${clamp255(150 + n)},${clamp255(62 + n)})`;
        g.fillRect(p.x + i, p.y + j, 1, 1);
      }
    }
  }
  // 木头侧面：竖向纹理
  paint(T.LOG_SIDE, [104, 78, 48], 10, 88);
  {
    const p = at(T.LOG_SIDE);
    for (let i = 0; i < S; i++) {
      if (hash2(i, 5, 99) > 0.6) {
        g.fillStyle = 'rgba(70,50,30,.55)';
        g.fillRect(p.x + i, p.y, 1, S);
      }
    }
  }
  // 木头横截面：年轮
  paint(T.LOG_TOP, [160, 125, 82], 8, 111);
  {
    const p = at(T.LOG_TOP);
    g.strokeStyle = 'rgba(96,70,42,.8)';
    for (let r = 2; r < 8; r += 2) { g.beginPath(); g.arc(p.x + 8, p.y + 8, r, 0, 7); g.stroke(); }
  }
  // 水
  {
    const p = at(T.WATER);
    for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) {
      const n = (hash2(i, j, 123) - 0.5) * 18;
      g.fillStyle = `rgba(${clamp255(48 + n)},${clamp255(108 + n)},${clamp255(198 + n)},0.78)`;
      g.fillRect(p.x + i, p.y + j, 1, 1);
    }
  }
  // 玻璃
  {
    const p = at(T.GLASS);
    g.clearRect(p.x, p.y, S, S);
    g.fillStyle = 'rgba(205,232,255,0.22)'; g.fillRect(p.x, p.y, S, S);
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillRect(p.x, p.y, S, 1); g.fillRect(p.x, p.y + S - 1, S, 1);
    g.fillRect(p.x, p.y, 1, S); g.fillRect(p.x + S - 1, p.y, 1, S);
    g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(p.x + 3, p.y + 3, 4, 1); g.fillRect(p.x + 3, p.y + 3, 1, 4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ============================ 世界：无限地形生成 ============================ */
const CX = 16, CZ = 16, WH = 64, WATER_LEVEL = 22;
let SEED = 12345;

function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, s), b = hash2(x0 + 1, y0, s), c = hash2(x0, y0 + 1, s), d = hash2(x0 + 1, y0 + 1, s);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, y, s, oct) {
  let amp = 1, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, s + i * 1013); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}
function heightAt(wx, wz) {
  const c = fbm(wx * 0.006, wz * 0.006, SEED, 4);
  const d = fbm(wx * 0.028, wz * 0.028, SEED + 7777, 3);
  return Math.floor(16 + c * 30 + d * 5);
}

const chunks = new Map();     // "cx,cz" -> chunk
const edits = new Map();      // "x,y,z" -> block  (全局，发给服务器)
const localEdits = new Map(); // "cx,cz" -> Map(index -> block)  (网格重建用)
const ckey = (cx, cz) => cx + ',' + cz;
const lindex = (lx, y, lz) => (y * CZ + lz) * CX + lx;
const cfloor = (v, n) => Math.floor(v / n);

function genChunk(cx, cz) {
  const data = new Uint8Array(CX * CZ * WH);
  const ox = cx * CX, oz = cz * CZ;
  for (let z = 0; z < CZ; z++) for (let x = 0; x < CX; x++) {
    const wx = ox + x, wz = oz + z, h = heightAt(wx, wz);
    const beach = h <= WATER_LEVEL + 1;
    for (let y = 0; y <= Math.max(h, WATER_LEVEL); y++) {
      let b = AIR;
      if (y > h) b = y <= WATER_LEVEL ? WATER : AIR;
      else if (y === h) b = beach ? SAND : GRASS;
      else if (y > h - 4) b = beach ? SAND : DIRT;
      else b = STONE;
      if (b) data[lindex(x, y, z)] = b;
    }
    // 树：只生成完全落在本区块内的，避免跨区块写入
    if (!beach && h > WATER_LEVEL + 1 && x > 2 && x < 13 && z > 2 && z < 13 && hash2(wx, wz, SEED + 31337) < 0.012) {
      const th = 4 + Math.floor(hash2(wx, wz, SEED + 71) * 3);
      for (let i = 1; i <= th; i++) data[lindex(x, h + i, z)] = LOG;
      for (let dy = -2; dy <= 1; dy++) {
        const r = dy <= -1 ? 2 : 1;
        for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
          if (dx === 0 && dz === 0 && dy < 1) continue;
          if (Math.abs(dx) === r && Math.abs(dz) === r && hash2(wx + dx * 7, wz + dz * 13 + dy, SEED + 5) > 0.65) continue;
          const yy = h + th + dy, xx = x + dx, zz = z + dz;
          if (yy < WH && xx >= 0 && xx < CX && zz >= 0 && zz < CZ && !data[lindex(xx, yy, zz)]) data[lindex(xx, yy, zz)] = LEAVES;
        }
      }
    }
  }
  return data;
}
function ensureChunk(cx, cz) {
  const k = ckey(cx, cz);
  let c = chunks.get(k);
  if (!c) { c = { cx, cz, data: genChunk(cx, cz), dirty: true, meshO: null, meshT: null }; chunks.set(k, c); }
  return c;
}
function getBlock(x, y, z) {
  if (y < 0) return STONE;      // 世界底部：不画底面
  if (y >= WH) return AIR;
  const e = edits.get(x + ',' + y + ',' + z);
  if (e !== undefined) return e;
  const c = ensureChunk(cfloor(x, CX), cfloor(z, CZ));
  const lx = x - c.cx * CX, lz = z - c.cz * CZ;
  return c.data[lindex(lx, y, lz)];
}
function markDirty(cx, cz) { const c = chunks.get(ckey(cx, cz)); if (c && (c.meshO || c.meshT)) c.dirty = true; }

const players3D = new Map();  // 其他玩家
function setBlock(x, y, z, b, broadcast = true) {
  if (y < 0 || y >= WH) return;
  edits.set(x + ',' + y + ',' + z, b);
  const cx = cfloor(x, CX), cz = cfloor(z, CZ), k = ckey(cx, cz);
  let m = localEdits.get(k);
  if (!m) { m = new Map(); localEdits.set(k, m); }
  m.set(lindex(x - cx * CX, y, z - cz * CZ), b);
  markDirty(cx, cz);
  const lx = x - cx * CX, lz = z - cz * CZ;
  if (lx === 0) markDirty(cx - 1, cz);
  if (lx === CX - 1) markDirty(cx + 1, cz);
  if (lz === 0) markDirty(cx, cz - 1);
  if (lz === CZ - 1) markDirty(cx, cz + 1);
  if (broadcast && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'block', x, y, z, b }));
}

/* ============================ 区块网格 ============================ */
const FACES = [
  { i: 0, d: [1, 0, 0], v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { i: 1, d: [-1, 0, 0], v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { i: 2, d: [0, 1, 0], v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { i: 3, d: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { i: 4, d: [0, 0, 1], v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { i: 5, d: [0, 0, -1], v: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
];
const UVQ = [[0, 0], [1, 0], [1, 1], [0, 1]];
const tileOf = (b, fi) => (fi === 2 ? BLOCKS[b].top : fi === 3 ? BLOCKS[b].bottom : BLOCKS[b].side);

function faceVisible(b, nb) {
  if (nb === AIR) return true;
  if (nb === b) return false;
  return isTransparentBlock(nb);
}
function buildChunkMesh(ch) {
  const { cx, cz, data } = ch, le = localEdits.get(ckey(cx, cz)), ox = cx * CX, oz = cz * CZ;
  const O = { p: [], n: [], u: [], idx: [] }, Q = { p: [], n: [], u: [], idx: [] };
  for (let y = 0; y < WH; y++) for (let z = 0; z < CZ; z++) for (let x = 0; x < CX; x++) {
    const idx = lindex(x, y, z);
    let b = data[idx];
    if (le) { const e = le.get(idx); if (e !== undefined) b = e; }
    if (!b) continue;
    const wx = ox + x, wz = oz + z, tgt = isTransparentBlock(b) ? Q : O;
    for (const f of FACES) {
      if (!faceVisible(b, getBlock(wx + f.d[0], y + f.d[1], wz + f.d[2]))) continue;
      const t = tileOf(b, f.i), tu = (t % 4) / 4, tv = 1 - (Math.floor(t / 4) + 1) / 4, step = 0.25;
      const base = tgt.p.length / 3;
      for (let k = 0; k < 4; k++) {
        const vv = f.v[k];
        tgt.p.push(wx + vv[0], y + vv[1], wz + vv[2]);
        tgt.n.push(f.d[0], f.d[1], f.d[2]);
        tgt.u.push(tu + UVQ[k][0] * step, tv + UVQ[k][1] * step);
      }
      tgt.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const geo = (o, mat) => {
    if (!o.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(o.u, 2));
    g.setIndex(o.idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.position.set(0, 0, 0);
    return m;
  };
  const add = (old, neu) => { if (old) { scene.remove(old); old.geometry.dispose(); } if (neu) scene.add(neu); return neu; };
  ch.meshO = add(ch.meshO, geo(O, matOpaque));
  ch.meshT = add(ch.meshT, geo(Q, matTrans));
  ch.dirty = false;
}
function unloadChunk(k) {
  const c = chunks.get(k);
  if (!c) return;
  for (const m of [c.meshO, c.meshT]) if (m) { scene.remove(m); m.geometry.dispose(); }
  chunks.delete(k);
}

/* ============================ three.js 场景 ============================ */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8ec9f0);
scene.fog = new THREE.Fog(0x8ec9f0, 55, 108);
const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.1, 400);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

const atlas = makeAtlas();
const matOpaque = new THREE.MeshLambertMaterial({ map: atlas, side: THREE.FrontSide });
const matTrans = new THREE.MeshLambertMaterial({ map: atlas, transparent: true, depthWrite: true, side: THREE.FrontSide });

scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a5a, 0.95));
const sun = new THREE.DirectionalLight(0xffffff, 0.75);
sun.position.set(60, 120, 40);
scene.add(sun);

// 云
{
  const cg = new THREE.Group();
  for (let i = 0; i < 26; i++) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(14 + Math.random() * 22, 2, 10 + Math.random() * 18),
      new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 }));
    m.position.set((Math.random() - 0.5) * 420, 76 + Math.random() * 10, (Math.random() - 0.5) * 420);
    cg.add(m);
  }
  scene.add(cg);
}

/* ============================ 玩家（自己） ============================ */
const PW = 0.32, PH = 1.8, EYE = 1.62;
// 世界必须等服务器下发种子后再生成，否则地形会和服务器不一致
let worldReady = false;
const me = { x: 0.5, y: 60, z: 0.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, onGround: false, fly: false, inWater: false };

function blockSolidAt(x, y, z) { return isSolid(getBlock(Math.floor(x), Math.floor(y), Math.floor(z))); }
function collide(p, axis, amount) {
  if (amount === 0) return false;
  p[axis] += amount;
  const x0 = Math.floor(p.x - PW), x1 = Math.floor(p.x + PW);
  const y0 = Math.floor(p.y), y1 = Math.floor(p.y + PH);
  const z0 = Math.floor(p.z - PW), z1 = Math.floor(p.z + PW);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
    if (!isSolid(getBlock(x, y, z))) continue;
    if (axis === 'x') p.x = amount > 0 ? x - PW - 0.001 : x + 1 + PW + 0.001;
    else if (axis === 'z') p.z = amount > 0 ? z - PW - 0.001 : z + 1 + PW + 0.001;
    else if (amount > 0) { p.y = y - PH - 0.001; p.vy = 0; }
    else { p.y = y + 1 + 0.001; p.vy = 0; p.onGround = true; }
    return true;
  }
  return false;
}

/* ============================ 其他玩家渲染 ============================ */
function nameSprite(name) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.beginPath(); g.roundRect(6, 12, 244, 40, 12); g.fill();
  g.font = 'bold 26px "Microsoft YaHei",sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 4;
  g.strokeText(name, 128, 33); g.fillText(name, 128, 33);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(2.0, 0.5, 1);
  sp.position.y = 2.35;
  return sp;
}
function makeAvatar(p) {
  const hue = (p.id * 0.618) % 1;
  const col = new THREE.Color().setHSL(hue, 0.55, 0.55);
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: col });
  const dark = new THREE.MeshLambertMaterial({ color: col.clone().multiplyScalar(0.7) });
  const skin = new THREE.MeshLambertMaterial({ color: 0xf0c9a0 });
  const add = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); };
  add(0.56, 0.72, 0.3, 0, 1.1, 0, mat);
  add(0.5, 0.5, 0.5, 0, 1.74, 0, skin);
  add(0.2, 0.72, 0.22, -0.39, 1.1, 0, dark);
  add(0.2, 0.72, 0.22, 0.39, 1.1, 0, dark);
  add(0.24, 0.72, 0.26, -0.15, 0.36, 0, dark);
  add(0.24, 0.72, 0.26, 0.15, 0.36, 0, dark);
  const tag = nameSprite(p.name || 'Player');
  g.add(tag);
  g.userData = { target: new THREE.Vector3(p.x, p.y, p.z), ry: p.ry || 0, name: p.name, tag };
  return g;
}
function removePlayer(id) {
  const a = players3D.get(id);
  if (!a) return;
  scene.remove(a);
  a.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
  players3D.delete(id);
  renderPlayerList();
}
function renderPlayerList() {
  const names = [...players3D.values()].map((a) => a.userData.name);
  document.getElementById('cnt').textContent = String(names.length + 1);
  document.getElementById('plist').textContent = names.length ? '（' + names.join('、') + '）' : '';
}

/* ============================ 联机 ============================ */
let ws = null, myId = 0, myName = '';
function connect() {
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  ws = new WebSocket(proto + location.host + '/?name=' + encodeURIComponent(myName || '玩家'));
  ws.onopen = () => { if (myName) ws.send(JSON.stringify({ t: 'name', name: myName })); };
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === 'init') {
      myId = m.id; SEED = m.seed;
      // 用服务器种子重建世界缓存，保证地形与所有玩家一致
      for (const k of [...chunks.keys()]) unloadChunk(k);
      chunks.clear(); edits.clear(); localEdits.clear(); queue.length = 0; queueTime = 9;
      // 出生点在同一片草地，但按 id 错开，避免重叠
      me.x = 0.5 + ((myId % 5) - 2) * 2.2;
      me.z = 0.5 + (((myId * 3) % 5) - 2) * 2.2;
      me.y = Math.max(heightAt(Math.floor(me.x), Math.floor(me.z)), WATER_LEVEL) + 2;
      me.vx = me.vy = me.vz = 0;
      worldReady = true;
      for (const p of m.players) addRemote(p);
      for (const [k, b] of m.edits) { const [x, y, z] = k.split(',').map(Number); setBlock(x, y, z, b, false); }
      renderPlayerList();
    } else if (m.t === 'join') { addRemote(m.player); renderPlayerList(); }
    else if (m.t === 'leave') removePlayer(m.id);
    else if (m.t === 'name') { const a = players3D.get(m.id); if (a) { a.userData.name = m.name; a.remove(a.userData.tag); const s = nameSprite(m.name); a.userData.tag = s; a.add(s); renderPlayerList(); } }
    else if (m.t === 'p') { const a = players3D.get(m.id); if (a) { a.userData.target.set(m.x, m.y, m.z); a.userData.ry = m.ry; } }
    else if (m.t === 'block') setBlock(m.x, m.y, m.z, m.b, false);
    else if (m.t === 'chat') addLog(`<b>${esc(m.name)}</b>: ${esc(m.text)}`);
  };
  ws.onclose = () => addLog('<i>与服务器断开连接</i>');
}
function addRemote(p) { if (p.id === myId || players3D.has(p.id)) return; const a = makeAvatar(p); a.position.set(p.x, p.y, p.z); scene.add(a); players3D.set(p.id, a); }
const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));

/* ============================ 输入 ============================ */
const keys = Object.create(null);
let selected = GRASS, paused = true;
addEventListener('keydown', (e) => {
  if (chatOpen) return;
  keys[e.code] = true;
  if (e.code === 'Enter') { openChat(); e.preventDefault(); return; }
  const n = 'Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8'.split(' ').indexOf(e.code);
  if (n >= 0) selectSlot(n);
  if (e.code === 'KeyF') { me.fly = !me.fly; me.vy = 0; addLog(me.fly ? '飞行：开' : '飞行：关'); }
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });

document.addEventListener('pointerlockchange', () => { paused = document.pointerLockElement !== renderer.domElement; });
renderer.domElement.addEventListener('click', () => { if (!chatOpen) renderer.domElement.requestPointerLock(); });
document.addEventListener('mousemove', (e) => {
  if (paused || chatOpen) return;
  me.yaw -= e.movementX * 0.0022;
  me.pitch = Math.max(-1.55, Math.min(1.55, me.pitch - e.movementY * 0.0022));
});
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
renderer.domElement.addEventListener('mousedown', (e) => {
  if (paused || chatOpen) return;
  if (e.button === 0) breakBlock();
  else if (e.button === 2) placeBlock();
  else if (e.button === 1) { const h = raycast(); if (h) { const b = getBlock(h.x, h.y, h.z); if (b && BLOCKS[b]) selectSlot(HOTBAR.indexOf(b)); } e.preventDefault(); }
});
addEventListener('wheel', (e) => { if (paused || chatOpen) return; selectSlot((HOTBAR.indexOf(selected) + (e.deltaY > 0 ? 1 : -1) + 8) % 8); }, { passive: true });

function selectSlot(n) {
  if (n < 0 || n > 7) return;
  selected = HOTBAR[n];
  document.querySelectorAll('.slot').forEach((el, i) => el.classList.toggle('on', i === n));
}

/* 聊天 */
const chatIn = document.getElementById('chatIn');
let chatOpen = false;
function openChat() { chatOpen = true; chatIn.style.display = 'block'; chatIn.value = ''; chatIn.focus(); document.exitPointerLock(); }
chatIn.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') {
    const v = chatIn.value.trim();
    if (v && ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'chat', text: v }));
    if (v) addLog(`<b>我</b>: ${esc(v)}`);
    closeChat();
  } else if (e.key === 'Escape') closeChat();
});
function closeChat() { chatOpen = false; chatIn.style.display = 'none'; chatIn.blur(); }
const logEl = document.getElementById('log');
function addLog(html) {
  const d = document.createElement('div'); d.innerHTML = html; logEl.appendChild(d);
  setTimeout(() => d.remove(), 9000);
  while (logEl.children.length > 7) logEl.firstChild.remove();
}

/* 热键栏 */
const barEl = document.getElementById('bar');
HOTBAR.forEach((b, i) => {
  const el = document.createElement('div');
  el.className = 'slot' + (i === 0 ? ' on' : '');
  el.innerHTML = `<span class="sw" style="background:${BLOCKS[b].css}"></span>${BLOCKS[b].name}<span style="opacity:.7;font-size:10px">${i + 1}</span>`;
  el.onclick = () => selectSlot(i);
  el.style.pointerEvents = 'auto';
  barEl.appendChild(el);
});

/* ============================ 体素射线 ============================ */
function raycast(maxD = 7) {
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(me.pitch, me.yaw, 0, 'YXZ')).normalize();
  const ox = me.x, oy = me.y + EYE, oz = me.z;
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = dir.x > 0 ? 1 : dir.x < 0 ? -1 : 0, sy = dir.y > 0 ? 1 : dir.y < 0 ? -1 : 0, sz = dir.z > 0 ? 1 : dir.z < 0 ? -1 : 0;
  const dX = sx ? Math.abs(1 / dir.x) : Infinity, dY = sy ? Math.abs(1 / dir.y) : Infinity, dZ = sz ? Math.abs(1 / dir.z) : Infinity;
  let tX = sx ? (sx > 0 ? x + 1 - ox : ox - x) / Math.abs(dir.x) : Infinity;
  let tY = sy ? (sy > 0 ? y + 1 - oy : oy - y) / Math.abs(dir.y) : Infinity;
  let tZ = sz ? (sz > 0 ? z + 1 - oz : oz - z) / Math.abs(dir.z) : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  if (isSolid(getBlock(x, y, z))) return { x, y, z, nx: 0, ny: 1, nz: 0 };
  while (t <= maxD) {
    if (tX < tY && tX < tZ) { x += sx; t = tX; tX += dX; nx = -sx; ny = 0; nz = 0; }
    else if (tY < tZ) { y += sy; t = tY; tY += dY; nx = 0; ny = -sy; nz = 0; }
    else { z += sz; t = tZ; tZ += dZ; nx = 0; ny = 0; nz = -sz; }
    const b = getBlock(x, y, z);
    if (b !== AIR && b !== WATER) return { x, y, z, nx, ny, nz };
  }
  return null;
}
function breakBlock() {
  const h = raycast(); if (!h) return;
  const b = getBlock(h.x, h.y, h.z);
  if (b === AIR || b === WATER) return;
  setBlock(h.x, h.y, h.z, AIR);
}
function placeBlock() {
  const h = raycast(); if (!h) return;
  const x = h.x + h.nx, y = h.y + h.ny, z = h.z + h.nz;
  if (y < 0 || y >= WH) return;
  if (getBlock(x, y, z) !== AIR) return;
  // 不允许把方块放进自己身体
  if (isSolid(selected) &&
    x + 1 > me.x - PW && x < me.x + PW &&
    z + 1 > me.z - PW && z < me.z + PW &&
    y + 1 > me.y && y < me.y + PH) return;
  setBlock(x, y, z, selected);
}

/* ============================ 区块流式加载 ============================ */
const VIEW = 6;
let queue = [];
function updateChunks(dt) {
  if (!worldReady) return;
  const pcx = cfloor(me.x, CX), pcz = cfloor(me.z, CZ);
  if (!queue.length || queueTime > 0.35) {
    queueTime = 0;
    queue = [];
    for (let dz = -VIEW; dz <= VIEW; dz++) for (let dx = -VIEW; dx <= VIEW; dx++) {
      const cx = pcx + dx, cz = pcz + dz, d = dx * dx + dz * dz;
      if (d > (VIEW + 0.5) * (VIEW + 0.5)) continue;
      const c = ensureChunk(cx, cz);
      if (c.dirty) queue.push([d, cx, cz]);
    }
    queue.sort((a, b) => a[0] - b[0]);
  }
  queueTime += dt;
  let budget = 4;
  while (budget-- > 0 && queue.length) {
    const [, cx, cz] = queue.shift();
    const c = chunks.get(ckey(cx, cz));
    if (c && c.dirty) buildChunkMesh(c);
  }
  // 卸载远处
  if ((unloadTime += dt) > 1) {
    unloadTime = 0;
    for (const k of [...chunks.keys()]) {
      const [cx, cz] = k.split(',').map(Number);
      if (Math.abs(cx - pcx) > VIEW + 2 || Math.abs(cz - pcz) > VIEW + 2) unloadChunk(k);
    }
  }
}
let queueTime = 9, unloadTime = 0;

/* ============================ 主循环 ============================ */
const clock = { last: performance.now() };
function dtSeconds() {
  const now = performance.now();
  const d = (now - clock.last) / 1000;
  clock.last = now;
  return Math.min(d, 0.1);
}
let netTime = 0, acc = 0;
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

function physics(dt) {
  if (!worldReady) return;
  const inW = getBlock(Math.floor(me.x), Math.floor(me.y + 0.5), Math.floor(me.z)) === WATER;
  me.inWater = inW;
  const sprint = keys['ShiftLeft'] || keys['ShiftRight'];
  const speed = (me.fly ? 11 : inW ? 3.4 : sprint ? 7.6 : 5.0);
  let fx = 0, fz = 0;
  if (keys['KeyW']) fz -= 1;
  if (keys['KeyS']) fz += 1;
  if (keys['KeyA']) fx -= 1;
  if (keys['KeyD']) fx += 1;
  const len = Math.hypot(fx, fz) || 1;
  fx /= len; fz /= len;
  const sin = Math.sin(me.yaw), cos = Math.cos(me.yaw);
  const wx = fx * cos + fz * sin, wz = fz * cos - fx * sin;
  const tx = wx * speed, tz = wz * speed;
  const k = me.onGround || me.fly || inW ? 14 : 5;
  me.vx += (tx - me.vx) * Math.min(1, k * dt);
  me.vz += (tz - me.vz) * Math.min(1, k * dt);

  if (me.fly) {
    let vy = 0;
    if (keys['Space']) vy += speed;
    if (keys['ShiftLeft']) vy -= speed;
    me.vy += (vy - me.vy) * Math.min(1, 12 * dt);
  } else if (inW) {
    me.vy += (keys['Space'] ? 3.6 : -2.2 - me.vy * 0.6) * dt * 3;
    me.vy = Math.max(-4, Math.min(4, me.vy));
  } else {
    me.vy -= 26 * dt;
    if (me.vy < -50) me.vy = -50;
    if (keys['Space'] && me.onGround) { me.vy = 8.4; me.onGround = false; }
  }

  me.onGround = false;
  collide(me, 'x', me.vx * dt);
  collide(me, 'z', me.vz * dt);
  collide(me, 'y', me.vy * dt);
  if (me.y < -20) { me.y = 70; me.vy = 0; }
  if (me.fly) me.onGround = false;
}

function tick() {
  requestAnimationFrame(tick);
  const dt = dtSeconds();
  acc += dt;
  let steps = 0;
  while (acc >= 1 / 120 && steps++ < 8) { physics(1 / 120); acc -= 1 / 120; }
  if (acc > 0.25) acc = 0;

  euler.set(me.pitch, me.yaw, 0, 'YXZ');
  camera.position.set(me.x, me.y + EYE, me.z);
  camera.quaternion.setFromEuler(euler);

  if (me.y + PH > WH) { me.y = WH - PH - 0.01; me.vy = Math.min(0, me.vy); }

  netTime += dt;
  if (netTime > 1 / 15 && ws && ws.readyState === 1) {
    netTime = 0;
    ws.send(JSON.stringify({ t: 'p', x: +me.x.toFixed(3), y: +me.y.toFixed(3), z: +me.z.toFixed(3), ry: +me.yaw.toFixed(3) }));
  }
  const lerpK = 1 - Math.exp(-14 * dt);
  for (const a of players3D.values()) {
    a.position.lerp(a.userData.target, lerpK);
    a.rotation.y = a.userData.ry;
  }
  updateChunks(dt);
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// 调试/自动化用
window.__mc = { me, players3D, keys, get myId() { return myId; }, get myName() { return myName; } };
{
  const b = document.getElementById('go');
  b.disabled = false; b.textContent = '进入世界';
}

/* ============================ 启动 / 退出 ============================ */
const overEl = document.getElementById('over'), nmEl = document.getElementById('nm'), stEl = document.getElementById('st');
nmEl.value = '玩家' + Math.floor(Math.random() * 900 + 100);
document.getElementById('go').onclick = () => {
  myName = (nmEl.value.trim() || '玩家').slice(0, 16);
  stEl.textContent = '连接中…';
  connect();
  let waited = 0;
  const iv = setInterval(() => {
    waited += 100;
    if (ws && ws.readyState === 1) {
      clearInterval(iv);
      overEl.style.display = 'none';
      renderer.domElement.requestPointerLock();
      addLog('欢迎来到 Web Minecraft！WASD 移动，空格跳跃，左键挖，右键放');
    } else if (waited > 8000) { clearInterval(iv); stEl.textContent = '连接失败，请刷新重试'; }
  }, 100);
};
nmEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('go').click(); });

// 退出网页 → 人物立刻下线
function bye() { if (ws && ws.readyState === 1) { try { ws.close(1000, 'bye'); } catch {} } }
addEventListener('beforeunload', bye);
addEventListener('pagehide', bye);
addEventListener('unload', bye);

tick();
