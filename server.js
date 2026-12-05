const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT ? Number(process.env.PORT) : 8080;
const SEED = process.env.SEED ? Number(process.env.SEED) : Math.floor(Math.random() * 1e9);

const app = express();
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));
app.get('/health', (req, res) => res.json({ ok: true, players: players.size, seed: SEED }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, maxPayload: 1 << 20 });

/** id -> {id, name, x,y,z, ry, ws, last} */
const players = new Map();
/** "x,y,z" -> blockId  (player-made changes applied on top of generated terrain) */
const edits = new Map();
let nextId = 1;

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}
function broadcast(obj, exceptId) {
  const msg = JSON.stringify(obj);
  for (const p of players.values()) {
    if (p.id === exceptId) continue;
    if (p.ws.readyState === 1) p.ws.send(msg);
  }
}
function publicPlayer(p) {
  return { id: p.id, name: p.name, x: p.x, y: p.y, z: p.z, ry: p.ry };
}

function cleanName(v) {
  return String(v || '').slice(0, 16).replace(/[<>&"]/g, '');
}

wss.on('connection', (ws, req) => {
  const id = nextId++;
  const qs = new URL(req.url, 'http://x');
  const p = {
    id,
    name: cleanName(qs.searchParams.get('name')) || 'Player' + id,
    x: 0.5,
    y: 60,
    z: 0.5,
    ry: 0,
    ws,
    last: Date.now(),
  };
  players.set(id, p);

  send(ws, {
    t: 'init',
    id,
    seed: SEED,
    name: p.name,
    spawn: { x: p.x, y: p.y, z: p.z },
    players: [...players.values()].filter((q) => q.id !== id).map(publicPlayer),
    edits: [...edits.entries()],
  });
  broadcast({ t: 'join', player: publicPlayer(p) }, id);
  console.log(`[+] #${id} ${p.name}  (${players.size} online)  ${req.socket.remoteAddress}`);

  ws.on('message', (raw) => {
    let m;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    p.last = Date.now();
    switch (m.t) {
      case 'p': {
        if (typeof m.x === 'number') p.x = m.x;
        if (typeof m.y === 'number') p.y = m.y;
        if (typeof m.z === 'number') p.z = m.z;
        if (typeof m.ry === 'number') p.ry = m.ry;
        broadcast({ t: 'p', id, x: p.x, y: p.y, z: p.z, ry: p.ry }, id);
        break;
      }
      case 'name': {
        const nm = cleanName(m.name);
        if (nm) {
          p.name = nm;
          broadcast({ t: 'name', id, name: nm });
          console.log(`[~] #${id} renamed to ${nm}`);
        }
        break;
      }
      case 'block': {
        const x = m.x | 0,
          y = m.y | 0,
          z = m.z | 0,
          b = m.b | 0;
        if (y < 0 || y > 63 || b < 0 || b > 8) return;
        const k = x + ',' + y + ',' + z;
        if (b === 0) edits.set(k, 0);
        else edits.set(k, b);
        broadcast({ t: 'block', x, y, z, b }, id);
        break;
      }
      case 'chat': {
        const text = String(m.text || '').slice(0, 120);
        if (text) broadcast({ t: 'chat', id, name: p.name, text });
        break;
      }
    }
  });

  const drop = () => {
    if (!players.has(id)) return;
    players.delete(id);
    broadcast({ t: 'leave', id });
    console.log(`[-] #${id} ${p.name}  (${players.size} online)`);
  };
  ws.on('pong', () => { p.dead = 0; });
  ws.on('close', drop);
  ws.on('error', drop);
});

// 心跳：使用 WS 协议级 ping/pong。浏览器即使切到后台也会自动回 pong，
// 所以不会误杀真实玩家；只有连接真的断了（关闭网页/断网）才会被清理。
setInterval(() => {
  for (const p of [...players.values()]) {
    if (p.ws.readyState !== 1) {
      players.delete(p.id);
      broadcast({ t: 'leave', id: p.id });
      console.log(`[-] #${p.id} ${p.name} (dead socket, ${players.size} online)`);
      continue;
    }
    p.dead = (p.dead || 0) + 1;
    try {
      p.ws.ping();
    } catch {}
    if (p.dead > 3) {
      try { p.ws.terminate(); } catch {}
    }
  }
}, 10000);

// 不指定 host → 双栈监听(::)，IPv4/IPv6 都能连（隧道用 localhost 时可能是 ::1）
server.listen(PORT, () => {
  console.log(`Minecraft-Web server listening on http://0.0.0.0:${PORT}  seed=${SEED}`);
});
