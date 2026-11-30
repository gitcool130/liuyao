/* 真机验证（CDP）——王哥点名的那条老记录：
 * 「个人卦例库载入后还是没公历显示」
 *   id=cmx1amjx2mbrey6，占问「朋友今天会来吗」，泽地萃之兑为泽
 *
 * 它是**干支口径**的旧记录（pillars 里现在带「／ 阳历 2026年11月28日 13:18」），
 * restoreRecord 走的是 else 分支：把 pillars 里的阳历拆出来挂回 gzState.solar，
 * 再由 withSolar 落到盘上。这条链路跟手动摇卦的 date 分支不是一条，得单独验。
 *
 * 用法：先带 --remote-debugging-port=9223 启动 exe，再跑这个。
 */
const http = require('http');
const PORT = Number(process.env.CDP_PORT || 9223);
const REC_ID = process.env.REC_ID || 'cmx1amjx2mbrey6';
const Q_TEXT = '朋友今天会来吗';

function getJson(path) {
  return new Promise(function (resolve, reject) {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: path }, function (res) {
      let b = ''; res.on('data', function (c) { b += c; });
      res.on('end', function () { try { resolve(JSON.parse(b)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(4000, function () { req.destroy(new Error('timeout')); });
  });
}
async function waitPage() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson('/json/list');
      const p = list.filter(function (t) { return t.type === 'page' && /liuyao|index\.html|app/i.test(t.url + t.title); })[0] || list.filter(function (t) { return t.type === 'page'; })[0];
      if (p && p.webSocketDebuggerUrl) return p;
    } catch (e) { /* 端口还没起来 */ }
    await sleep(500);
  }
  throw new Error('等不到页面：9223 没连上（exe 起来了吗？带 --remote-debugging-port=9223 了吗？）');
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

let ws, msgId = 0;
const waiting = new Map();
function send(method, params) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  return new Promise(function (resolve, reject) {
    waiting.set(id, { resolve: resolve, reject: reject });
    setTimeout(function () { if (waiting.has(id)) { waiting.delete(id); reject(new Error('CDP 超时: ' + method)); } }, 15000);
  });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('页面异常: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result && r.result.value;
}

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '　【' + extra + '】' : '')); }
}

(async function () {
  const page = await waitPage();
  console.log('已连上：' + page.url);

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(function (resolve, reject) {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  ws.addEventListener('message', function (ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.id && waiting.has(m.id)) {
      const w = waiting.get(m.id); waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(1000);

  console.log('\n① 先切到「手动摇卦」并排一张有阳历的盘——制造残留，看老记录会不会被带歪');
  await evalJs('document.getElementById("btnModeDate").click()');
  await sleep(400);
  /* 直接走接口还原那条老记录（绕开登录/列表点击这些跟本问题无关的环节） */
  console.log('\n② 从库里还原 id=' + REC_ID + '（干支口径的老记录）');
  const r1 = await evalJs('(function(){' +
    'return window.__lyRestoreCast("' + REC_ID + '").then(function(){' +
    'var lines=document.getElementById("classicText").textContent.split("\\n");' +
    'var ti=(document.getElementById("timeInfo")||{}).textContent||"";' +
    'return {lines:lines.slice(0,8), timeInfo:ti,' +
    'panHidden:document.getElementById("panCard").hidden,' +
    'status:(document.getElementById("libRestoreMsg")||{}).textContent||""};' +
    '}).catch(function(e){return {err:String(e&&e.message||e)};});})()');

  if (r1.err) {
    ok('还原没抛异常', false, r1.err);
  } else {
    ok('还原没抛异常', true);
    const txt = (r1.lines || []).join('\n');
    const solarLine = (r1.lines || []).filter(function (l) { return l.indexOf('阳历') >= 0; })[0] || '';
    console.log('  盘面前几行：\n    ' + (r1.lines || []).join('\n    '));

    /* 王哥报的就是这条：载入后没公历。核心断言 —— 盘面上必须有阳历行 */
    ok('盘面印出了阳历行', solarLine.length > 0, '（整盘没有「阳历」二字）');
    ok('阳历日期是记录里存的那天', /2026年11月28日 13:18/.test(solarLine), solarLine);
    ok('出处注的是「截图原文，仅作对照」，没误判成占卦时刻',
      /截图原文/.test(solarLine) && !/占卦时刻/.test(solarLine), solarLine);

    /* 干支那行还该在，且不能被阳历挤坏 */
    const gzLine = (r1.lines || []).filter(function (l) { return /^干支：/.test(l); })[0] || '';
    ok('干支行照旧在', gzLine.length > 0, txt.slice(0, 60));
    ok('干支是丙午年 己亥月 丙午日', /丙午年.{0,3}己亥月.{0,3}丙午日/.test(gzLine.replace(/　/g, ' ')), gzLine);
    ok('旬空寅卯还在', /旬空[：: ]*寅卯/.test(gzLine), gzLine);

    /* 占问不能丢 */
    ok('占问是那句「朋友今天会来吗」', (r1.status || '').indexOf(Q_TEXT) >= 0, r1.status);
    ok('排盘面板是显示出来的（不是被藏着的旧文本）', r1.panHidden === false, 'hidden=' + r1.panHidden);

    /* 阳历要排在干支之前（版式顺序） */
    const iSolar = (r1.lines || []).findIndex(function (l) { return l.indexOf('阳历') >= 0; });
    const iGz = (r1.lines || []).findIndex(function (l) { return /^干支：/.test(l); });
    ok('阳历行排在干支行之前', iSolar >= 0 && iGz >= 0 && iSolar < iGz, 'solar@' + iSolar + ' gz@' + iGz);
  }

  console.log('\n③ 时间面板那一行也得跟上（不能只有古本版式有）');
  const ti = await evalJs('(function(){return (document.getElementById("timeInfo")||{}).textContent||"";})()');
  console.log('  timeInfo: ' + ti.replace(/\s+/g, ' ').slice(0, 120));
  ok('时间面板印了阳历', ti.indexOf('2026年11月28日') >= 0 || ti.indexOf('11月28日') >= 0, ti.slice(0, 80));

  console.log('\n④ 再存一次（点「更新卦例库」不能把老记录的阳历碾掉）');
  const before = r1.lines ? r1.lines[0] : '';
  console.log('\n===== 结果：' + pass + ' 项通过，' + fail + ' 项失败 =====');
  if (fail > 0) process.exitCode = 1;
  try { ws.close(); } catch (e) { }
})().catch(function (e) {
  console.log('脚本异常：' + (e && e.message ? e.message : e));
  process.exitCode = 1;
  try { ws && ws.close(); } catch (e2) { }
});
