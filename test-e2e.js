// 一次性端到端测试：HTTP + WebSocket（公网 URL）
const { WebSocket } = require('ws');
const https = require('https');
const base = process.argv[2].replace(/\/$/, '');
const wss = base.replace('https://', 'wss://').replace('http://', 'ws://');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function get(u) {
  return new Promise((res, rej) => {
    https.get(u, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => res({ code: r.statusCode, len: d.length })); }).on('error', rej);
  });
}
function open(ws) {
  return Promise.race([
    new Promise((r) => { if (ws.readyState === 1) return r(); ws.once('open', r); ws.once('error', (e) => { throw e; }); }),
    wait(15000).then(() => { throw new Error('WebSocket 连接超时'); }),
  ]);
}

const st = { aInit: null, bInit: null, aSawJoinB: false, bSawJoinA: false, bGotChat: false, aGotBlock: false, aSawLeaveB: false };

(async () => {
  console.log('HTTP /health ->', JSON.stringify(await get(base + '/health')));
  console.log('HTTP /       ->', JSON.stringify(await get(base + '/')));

  // A 先进入
  const a = new WebSocket(wss + '/?name=Alice');
  a.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'init') st.aInit = m;
    else if (m.t === 'join' && m.player.name === 'Bob') st.aSawJoinB = true;
    else if (m.t === 'block') st.aGotBlock = true;
    else if (m.t === 'leave') st.aSawLeaveB = true;
  });
  await open(a);
  a.send(JSON.stringify({ t: 'name', name: 'Alice' }));
  await wait(600);

  // B 后进入
  const b = new WebSocket(wss + '/?name=Bob');
  b.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'init') st.bInit = m;
    else if (m.t === 'join' && m.player.name === 'Alice') st.bSawJoinA = true;
    else if (m.t === 'chat') st.bGotChat = true;
  });
  await open(b);
  b.send(JSON.stringify({ t: 'name', name: 'Bob' }));
  await wait(600);

  b.send(JSON.stringify({ t: 'p', x: 12.5, y: 30, z: -4.25, ry: 1.2 }));
  b.send(JSON.stringify({ t: 'block', x: 1, y: 30, z: 2, b: 3 }));
  a.send(JSON.stringify({ t: 'chat', text: 'hello' }));
  await wait(900);

  b.close();
  await wait(1000);

  const bInitNames = st.bInit ? st.bInit.players.map((p) => p.name) : [];
  const r = {
    'A 收到 init(含seed)': !!st.aInit && !!st.aInit.seed,
    'A 看到 Bob 加入': st.aSawJoinB,
    'B init 里存在 Alice': bInitNames.includes('Alice'),
    'A 收到 B 的方块改动': st.aGotBlock,
    'B 收到 A 的聊天': st.bGotChat,
    'B 退出后 A 收到 leave': st.aSawLeaveB,
  };
  let ok = true;
  for (const [k, v] of Object.entries(r)) { console.log((v ? '  ✔ ' : '  ✘ ') + k); if (!v) ok = false; }
  console.log(ok ? '\n=== 全部通过 ===' : '\n=== 有失败项 ===');
  a.close();
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
