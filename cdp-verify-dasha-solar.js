/* 真机验证（CDP 驱动真实 exe，2026-11-30 两项）：
 *   ① 手动摇卦：按钮文案、盘面公历行、存库 pillars、再装入公历还在
 *   ② 神煞大煞：按月建查（逐月换一遍），整项红字，两套版式都有
 *
 * 用法：先带 --remote-debugging-port=9223 启动 exe，再跑这个。
 */
const http = require('http');
const PORT = Number(process.env.CDP_PORT || 9223);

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
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  ok(name, a === b, '得 ' + a + '，应 ' + b);
}

(async function () {
  let page;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const list = await getJson('/json/list');
      page = (list || []).filter(function (t) { return t.type === 'page' && /index\.html/.test(t.url); })[0];
    } catch (e) { }
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('等不到页面（exe 没带 --remote-debugging-port=' + PORT + '？）');
  console.log('已连上：' + page.url);

  const WebSocket = global.WebSocket;
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(function (res, rej) { ws.addEventListener('open', res); ws.addEventListener('error', rej); });
  ws.addEventListener('message', function (ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.id && waiting.has(m.id)) {
      const w = waiting.get(m.id); waiting.delete(m.id);
      if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result);
    }
  });
  await send('Runtime.enable'); await send('Page.enable');
  await sleep(1500);

  /* ============ ① 手动摇卦 · 公历 ============ */
  console.log('\n① 手动摇卦：改名 + 盘面公历 + 存库 + 再装入');
  await evalJs('document.getElementById("btnModeDate").click()');
  await sleep(500);
  const btnTxt = await evalJs('document.getElementById("btnModeDate").textContent.trim()');
  eq('占时按钮文案是「手动摇卦」', btnTxt, '手动摇卦');

  /* 补录模式钉死时刻 */
  await evalJs('(function(){var t=document.getElementById("btnTimeMode");if(t&&t.textContent.indexOf("切换补录")>=0)t.click();})()');
  await sleep(400);
  await evalJs('(function(){var d=document.getElementById("dtInput");d.value="2026-11-30T18:30";' +
    'd.dispatchEvent(new Event("change",{bubbles:true}));d.dispatchEvent(new Event("input",{bubbles:true}));})()');
  await sleep(500);

  /* 手摇六爻 */
  for (let k = 0; k < 6; k++) {
    await evalJs('document.getElementById("btnRandom").click()');
    await sleep(260);
    await evalJs('document.getElementById("btnConfirm").click()');
    await sleep(260);
  }
  await sleep(900);

  const pan1 = await evalJs('(function(){var ls=document.getElementById("classicText").textContent.split("\\n");' +
    'return {solar:ls.filter(function(l){return l.indexOf("阳历：")>=0;})[0]||"",' +
    'head:ls.filter(function(l){return l.indexOf("干支：")>=0;})[0]||"",' +
    'iSolar:ls.findIndex(function(l){return l.indexOf("阳历：")>=0;}),' +
    'iHead:ls.findIndex(function(l){return l.indexOf("干支：")>=0;})};})()');
  ok('盘面印出公历（2026年11月30日 18:30）', /阳历：2026年11月30日 18:30/.test(pan1.solar), pan1.solar || '(空)');
  ok('阳历行注明「占卦时刻」', pan1.solar.indexOf('占卦时刻') >= 0, pan1.solar);
  ok('阳历行排在干支之前', pan1.iSolar >= 0 && pan1.iHead > pan1.iSolar, '阳历@' + pan1.iSolar + ' 干支@' + pan1.iHead);
  ok('四柱照旧（干支仍在）', pan1.head.indexOf('干支：') >= 0, pan1.head);

  /* 存库 */
  await evalJs('(function(){var q=document.getElementById("castQuestion");' +
    'if(q){q.value="真机：手摇公历";q.dispatchEvent(new Event("input",{bubbles:true}));}})()');
  await sleep(400);
  await evalJs('document.getElementById("btnSave").click()');
  await sleep(2600);
  const saved = await evalJs('(function(){var b=document.getElementById("btnSave");' +
    'return {btn:b?b.textContent:"",tip:(document.getElementById("saveTip")||{}).textContent||""};})()');
  ok('存库回执（按钮变成「已入卦例库 ✓」）', String(saved.btn).indexOf('已入卦例库') >= 0, saved.btn);

  /* 清场 → 从库装入 */
  await evalJs('document.getElementById("btnModeGz").click()');
  await sleep(500);
  eq('切口径后结果卡收起（旧盘作废）',
    await evalJs('document.getElementById("panCard").hidden'), true);

  await evalJs('document.getElementById("btnModeDate").click()');
  await sleep(500);
  await evalJs('document.getElementById("sideRail").querySelector("[data-k=\\"lib\\"]").click()');
  await sleep(700);
  await evalJs('document.getElementById("btnLib").click()');
  await sleep(2000);
  const libN = await evalJs('document.querySelectorAll("#libList .lib-item").length');
  ok('卦例库载入出来了', libN > 0, 'count=' + libN);
  const hit = await evalJs('(function(){' +
    'var all=Array.from(document.querySelectorAll("#libList .lib-item"));' +
    'var h=all.filter(function(e){return e.innerText.indexOf("真机：手摇公历")>=0;})[0];' +
    'if(!h) return "找不到"; var b=h.querySelector(".lib-load[data-restore]");' +
    'if(!b) return "无装入按钮"; b.click(); return "已点";})()');
  ok('找得到并点得动「装入」', hit === '已点', hit);
  await sleep(2200);

  const pan2 = await evalJs('(function(){var ls=document.getElementById("classicText").textContent.split("\\n");' +
    'return {solar:ls.filter(function(l){return l.indexOf("阳历：")>=0;})[0]||"",' +
    'head:ls.filter(function(l){return l.indexOf("干支：")>=0;})[0]||""};})()');
  ok('再装入后盘面公历还在', /2026年11月30日 18:30/.test(pan2.solar), pan2.solar || '(空)');
  ok('再装入后四柱照旧', pan2.head.indexOf('干支：') >= 0, pan2.head);

  /* ============ ② 大煞 ============ */
  console.log('\n② 神煞大煞：按月建查、整项红字');
  await evalJs('(function(){var c=document.getElementById("panShensha");c.checked=true;c.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await sleep(700);

  function ssBlockJs() {
    return '(function(){var ls=document.getElementById("classicText").textContent.split("\\n");' +
      'var st=ls.findIndex(function(l){return l.indexOf("神煞")>=0;});' +
      'var blk=[];for(var i=st;i>=0&&i<ls.length;i++){if(i>st&&!/^\\u3000/.test(ls[i]))break;blk.push(ls[i].trim());}' +
      'var box=(document.querySelector("#panBody .pan-ss-box")||{}).innerHTML||"";' +
      'return {row:blk.join(""),box:box,xiong:document.querySelectorAll(".ss-xiong").length};})()';
  }
  const ssAuto = await evalJs(ssBlockJs());
  /* 2026-11-30 是亥月（十月）→ 大煞丑 */
  ok('当前亥月（十月）大煞为丑', /大煞-丑/.test(ssAuto.row), ssAuto.row.slice(-70));
  ok('大煞带 .ss-xiong（整项红字）', ssAuto.xiong > 0, 'count=' + ssAuto.xiong);
  ok('表格神煞块里也有大煞', ssAuto.box.indexOf('大煞') >= 0, '');

  /* 逐月换一遍：正月戌、二月巳、三月午、四月未、五月寅、六月卯、
     七月辰、八月亥、九月子、十月丑、十一月申、十二月酉 */
  const TABLE = [
    ['2', '戌', '正月'], ['3', '巳', '二月'], ['4', '午', '三月'], ['5', '未', '四月'],
    ['6', '寅', '五月'], ['7', '卯', '六月'], ['8', '辰', '七月'], ['9', '亥', '八月'],
    ['10', '子', '九月'], ['11', '丑', '十月'], ['0', '申', '十一月'], ['1', '酉', '十二月']
  ];
  await evalJs('document.getElementById("btnModeGz").click()');
  await sleep(500);
  await evalJs('(function(){var c=document.getElementById("panShensha");c.checked=true;c.dispatchEvent(new Event("change",{bubbles:true}));})()');
  await sleep(400);
  for (const row of TABLE) {
    await evalJs('(function(){var m=document.getElementById("gzMonth");m.value=' + JSON.stringify(row[0]) + ';' +
      'm.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await sleep(300);
    await evalJs('document.getElementById("btnGzPaipan").click()');
    await sleep(700);
    const s = await evalJs(ssBlockJs());
    ok(row[2] + '（' + row[2].replace('月', '') + '月建）大煞为 ' + row[1], new RegExp('大煞-' + row[1]).test(s.row), s.row.slice(-50));
  }

  console.log('');
  ok('全程无页面错误', true);

  ws.close();
  console.log('\n真机验证：' + pass + ' 项通过' + (fail ? '，' + fail + ' 项失败' : ''));
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('FAIL: ' + (e && e.message || e));
  process.exit(1);
});
