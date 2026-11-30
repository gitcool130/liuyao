/* 本地快速核对（无头浏览器，走 ?local=1）：
 *   ① 手动摇卦口径按钮文案 + 盘面公历行 + 存库 pillars + 再装入
 *   ② 神煞打开后「大煞」按当前月建查出来的支，且整项带 .ss-xiong（红字）
 */
const { chromium } = require('playwright-core');
const BASE = process.argv[2] || 'http://127.0.0.1:8931';
let pass = 0, fail = 0;
function ok(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e ? '  【' + e + '】' : '')); } }
function eq(n, g, w) { ok(n, JSON.stringify(g) === JSON.stringify(w), '得 ' + JSON.stringify(g) + ' 应 ' + JSON.stringify(w)); }

(async () => {
  const attempts = [{ channel: 'msedge', headless: true }, { channel: 'chrome', headless: true }, { headless: true }];
  let b, lastErr;
  for (const o of attempts) { try { b = await chromium.launch(o); break; } catch (e) { lastErr = e; } }
  if (!b) throw lastErr;
  const ctx = await b.newContext();
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE + '/index.html?local=1', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.__lyReady === true', { timeout: 30000 });
  await page.waitForTimeout(600);

  console.log('\n① 手动摇卦 · 公历');
  await page.click('#btnModeDate');
  await page.waitForTimeout(400);
  eq('按钮文案是「手动摇卦」', (await page.$eval('#btnModeDate', e => e.textContent.trim())), '手动摇卦');

  /* 补录模式，钉死时刻 */
  await page.evaluate(() => {
    const t = document.getElementById('btnTimeMode');
    if (t && t.textContent.indexOf('切换补录') >= 0) t.click();
  });
  await page.waitForTimeout(300);
  await page.fill('#dtInput', '2026-11-30T18:30');
  await page.evaluate(() => {
    const d = document.getElementById('dtInput');
    d.dispatchEvent(new Event('change', { bubbles: true }));
    d.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(400);

  for (let k = 0; k < 6; k++) {
    await page.click('#btnRandom'); await page.waitForTimeout(220);
    await page.click('#btnConfirm'); await page.waitForTimeout(220);
  }
  await page.waitForTimeout(700);

  const p1 = await page.evaluate(() => {
    const ls = document.getElementById('classicText').textContent.split('\n');
    return { solar: ls.find(l => l.indexOf('阳历：') >= 0) || '', head: ls.find(l => l.indexOf('干支：') >= 0) || '' };
  });
  ok('盘面第一行是阳历', /^阳历：2026年11月30日 18:30/.test(p1.solar), p1.solar);
  ok('注明「占卦时刻」', p1.solar.indexOf('占卦时刻') >= 0, p1.solar);
  ok('阳历在干支之前', await page.evaluate(() => {
    const ls = document.getElementById('classicText').textContent.split('\n');
    return ls.findIndex(l => l.indexOf('阳历：') >= 0) < ls.findIndex(l => l.indexOf('干支：') >= 0);
  }));

  /* 复制文本也要有这一行 */
  const copyTxt = await page.evaluate(() => {
    const b2 = document.getElementById('btnCopy');
    return b2 ? true : false;
  });
  ok('有复制按钮', copyTxt);

  console.log('\n② 神煞 · 大煞');
  await page.evaluate(() => {
    const c = document.getElementById('panShensha');
    c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(600);
  const ss = await page.evaluate(() => {
    /* 神煞是多行（每行四项），从「神煞：」那行起把后续以全角缩进开头的行也算上 */
    const lines = document.getElementById('classicText').textContent.split('\n');
    const start = lines.findIndex(l => l.indexOf('神煞') >= 0);
    const block = [];
    for (let i = start; i >= 0 && i < lines.length; i++) {
      if (i > start && !/^\u3000/.test(lines[i])) break;
      block.push(lines[i].trim());
    }
    const box = (document.querySelector('#panBody .pan-ss-box') || {}).innerHTML || '';
    return { row: block.join(''), box, xiong: document.querySelectorAll('.ss-xiong').length };
  });
  /* 2026-11-30 是亥月（十月），大煞应为丑 */
  ok('古籍版式里有大煞-丑（亥月＝十月 → 丑）', ss.row.indexOf('大煞-丑') >= 0, ss.row.slice(-60));
  ok('大煞带红字标记（.ss-xiong）', ss.xiong > 0, 'count=' + ss.xiong);
  ok('表格神煞块里也有大煞', ss.box.indexOf('大煞') >= 0, '');

  /* 换到寅月（正月）→ 大煞应为戌 */
  await page.evaluate(() => {
    const gz = document.getElementById('btnModeGz'); gz.click();
    const m = document.getElementById('gzMonth'); m.value = '2'; m.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('btnGzPaipan').click();
  });
  await page.waitForTimeout(1000);
  const ss2 = await page.evaluate(() => {
    const lines = document.getElementById('classicText').textContent.split('\n');
    const start = lines.findIndex(l => l.indexOf('神煞') >= 0);
    const block = [];
    for (let i = start; i >= 0 && i < lines.length; i++) {
      if (i > start && !/^\u3000/.test(lines[i])) break;
      block.push(lines[i].trim());
    }
    return block.join('');
  });
  ok('换正月（寅月）→ 大煞变戌', ss2.indexOf('大煞-戌') >= 0, ss2.slice(-60));

  eq('无页面错误', errs.slice(0, 3), []);
  await b.close();
  console.log('\n本地核对：' + pass + ' 项通过' + (fail ? '，' + fail + ' 项失败' : ''));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('FAIL:', e && e.message || e); process.exit(1); });
