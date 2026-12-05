// 浏览器端一次性验证：两个玩家互见（含名字）+ 渲染
const puppeteer = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8080';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function openPlayer(browser, name) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1000, height: 700 });
  const errs = [];
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  page.on('requestfailed', (r) => errs.push('reqfail: ' + r.url()));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#go:not([disabled])', { timeout: 60000 });
  await page.evaluate((n) => { document.getElementById('nm').value = n; }, name);
  await page.click('#go');
  await page.waitForFunction(() => window.__mc && window.__mc.myId > 0, { timeout: 40000 });
  await page.evaluate(() => {
    const a = document.getElementById('plist');
    window.__dbg = { initSeen: [...window.__mc.players3D.keys()], plist: a.textContent };
  });
  return { page, errs };
}

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME, headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const A = await openPlayer(browser, '小明');
  await wait(1200);
  const B = await openPlayer(browser, '小红');
  await wait(9000); // 让区块网格建好

  // A 看向 B，方便截图
  await A.page.evaluate(() => {
    const mc = window.__mc;
    const other = [...mc.players3D.values()][0];
    if (!other) return;
    mc.me.yaw = Math.atan2(-(other.position.x - mc.me.x), -(other.position.z - mc.me.z));
    mc.me.pitch = -0.08;
  });
  await wait(1500);

  const aView = await A.page.evaluate(() => ({
    seen: [...window.__mc.players3D.values()].map((p) => p.userData.name),
    tagSprites: [...window.__mc.players3D.values()].filter((p) => p.userData.tag && p.userData.tag.material.map).length,
    onlineText: document.getElementById('cnt').textContent + ' ' + document.getElementById('plist').textContent,
    canvas: !!document.querySelector('canvas'),
    slots: document.querySelectorAll('.slot').length,
  }));
  const bView = await B.page.evaluate(() => [...window.__mc.players3D.values()].map((p) => p.userData.name));
  console.log('B 连接瞬间 dbg    :', JSON.stringify(await B.page.evaluate(() => window.__dbg)));
  console.log('A 连接瞬间 dbg    :', JSON.stringify(await A.page.evaluate(() => window.__dbg)));
  const health = await A.page.evaluate(() => fetch('/health').then((r) => r.json()));
  require('fs').writeFileSync(__dirname + '/shot.png', Buffer.from(await A.page.screenshot({ encoding: 'base64' }), 'base64'));

  console.log('A 看到的其他玩家 :', JSON.stringify(aView.seen));
  console.log('B 看到的其他玩家 :', JSON.stringify(bView));
  console.log('A 名牌精灵数     :', aView.tagSprites);
  console.log('A 在线显示       :', aView.onlineText);
  console.log('服务端在线人数   :', health.players);
  console.log('方块栏格数       :', aView.slots);
  console.log('错误             :', [...A.errs, ...B.errs].length ? [...A.errs, ...B.errs] : '无');

  // 关闭 B 的页面 → A 应立即不再看到它
  await B.page.close();
  await wait(1500);
  const afterClose = await A.page.evaluate(() => [...window.__mc.players3D.values()].map((p) => p.userData.name));
  const health2 = await A.page.evaluate(() => fetch('/health').then((r) => r.json()));
  console.log('B 关页后 A 看到   :', JSON.stringify(afterClose), '服务端人数:', health2.players);

  await browser.close();
  const errs = [...A.errs, ...B.errs];
  const ok = aView.seen.includes('小红') && bView.includes('小明') && aView.canvas && aView.slots === 8 &&
    aView.tagSprites === 1 && afterClose.length === 0 && health2.players === 1 && errs.length === 0;
  console.log(ok ? '\n=== 浏览器端全部通过 ===' : '\n=== 浏览器端有问题 ===');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
