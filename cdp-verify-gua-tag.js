/* 真机验证（CDP）——卦型标记：本卦的归本卦，变卦的归变卦
 *
 * 王哥 2026-12-04 报的：
 *   「个人卦例库中的 占问：HAHA有缘吗 变卦水雷屯(六冲) 这六冲的标注严重错误，
 *     另外还有其他六合也错误，请仔细筛排法」
 *
 * 根因不在引擎（paipan.js 的 chongGua/heGua/soulGua 一直是对的，只吃 bits6），
 * 在 app.js 的 hexTag：旧版收整张盘 p，而 p 上的 isLiuChong/isLiuHe/soul
 * 都由本卦 benBits 算，两处调用又都把同一个 p 传给变卦那段 → 变卦继承本卦标记。
 *
 * 本脚本从库里逐条装入，核对盘面上「本卦」与「变卦」各自挂了什么标记。
 * 用法：先带 --remote-debugging-port=9223 启动 exe（LY_WEBVIEW_ARGS 环境变量），再跑。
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
async function waitPage() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson('/json/list');
      const p = list.filter(function (t) { return t.type === 'page'; })[0];
      if (p && p.webSocketDebuggerUrl) return p;
    } catch (e) { /* 端口未起 */ }
    await sleep(500);
  }
  throw new Error('等不到页面：9223 没连上');
}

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

/* 取自真实卦例库的 8 条（按占问找 id）。期望值由引擎独立算出，不抄盘面。 */
const CASES = [
  { q: 'HAHA有缘吗', ben: '兑为泽', benTag: '六冲', bian: '水雷屯', bianTag: '' },
  { q: 'haha联系', ben: '水山蹇', benTag: '', bian: '坤为地', bianTag: '六冲' },
  { q: '朋友今天会来吗', ben: '泽地萃', benTag: '', bian: '兑为泽', bianTag: '六冲' },
  { q: '竞选', ben: '火水未济', benTag: '', bian: '泽水困', bianTag: '六合' },
  { q: '🌻向日葵联络', ben: '火山旅', benTag: '六合', bian: '火天大有', bianTag: '归魂' },
  { q: '今天能收到快递吗？', ben: '雷水解', benTag: '', bian: '坤为地', bianTag: '六冲' },
  { q: '耳机掉了，还能找到吗', ben: '水雷屯', benTag: '', bian: '坤为地', bianTag: '六冲' },
  { q: '拓斯达未来十二天内的涨跌趋势如何(包含今天)', ben: '雷火丰', benTag: '', bian: '山雷颐', bianTag: '游魂' }
];

/* 解析古籍版式第 2 行（宫名卦名 + 之 + 宫名卦名）。
 * 形如「兑宫：兑为泽(六冲)　之　坎宫：水雷屯」；无标记则括号不出现。 */
function parseGuaLine(line) {
  const m = line.match(/(\S+?宫)：(\S+?)(?:\((六冲|六合|游魂|归魂)\))?(?:　之　(\S+?宫)：(\S+?)(?:\((六冲|六合|游魂|归魂)\))?)?$/);
  if (!m) return null;
  return {
    benPalace: m[1], ben: m[2], benTag: m[3] || '',
    bianPalace: m[4] || null, bian: m[5] || null, bianTag: m[6] || ''
  };
}

(async function () {
  const page = await waitPage();
  console.log('已连上：' + page.url);
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(function (resolve, reject) { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  ws.addEventListener('message', function (ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (m.id && waiting.has(m.id)) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.reject(new Error(m.error.message)); else w.resolve(m.result); }
  });
  await send('Runtime.enable');
  await send('Page.enable');
  await sleep(1000);

  /* 从库里取全部记录的 id / 占问 */
  const lib = await evalJs('(function(){' +
    'return fetch("/api/records?limit=200",{credentials:"same-origin"})' +
    '.then(function(r){return r.json();})' +
    '.then(function(d){return (d.records||[]).map(function(x){return {id:x.id,q:x.question||"",hex:x.hex||""};});})' +
    '.catch(function(e){return {err:String(e&&e.message||e)};});})()');
  if (!lib || lib.err || !lib.length) {
    ok('取到卦例库列表', false, lib && lib.err ? lib.err : '（空）');
    console.log('  提示：库里没登录或接口不可用');
  } else {
    ok('取到卦例库列表', true, lib.length + ' 条');
  }

  console.log('\n① 逐条装入，核对盘面上本卦/变卦各自的卦型标记');
  let checked = 0;
  for (const c of CASES) {
    const hit = (lib || []).filter(function (x) { return x.q === c.q; })[0];
    if (!hit) { console.log('  — 库里找不到「' + c.q + '」，跳过'); continue; }

    await evalJs('window.__lyRestoreCast(' + JSON.stringify(hit.id) + ')');
    await sleep(1200);

    const rows = await evalJs('(function(){' +
      'var t=document.getElementById("classicText").textContent.split("\\n");' +
      'var i=t.findIndex(function(l){return l.indexOf("宫：")>=0;});' +
      'return {line: i>=0?t[i]:"", all:t.slice(0,4)};})()');
    const g = parseGuaLine(rows.line || '');
    if (!g) { ok('「' + c.q + '」盘面能解析宫名行', false, (rows.line || '').slice(0, 60)); continue; }

    checked++;
    const tagDesc = function (t) { return t ? '(' + t + ')' : '（无）'; };
    ok('「' + c.q + '」本卦 ' + c.ben + ' 标 ' + (c.benTag || '无'),
      g.ben === c.ben && g.benTag === c.benTag,
      '实得 ' + g.ben + tagDesc(g.benTag));
    if (c.bian) {
      ok('「' + c.q + '」变卦 ' + c.bian + ' 标 ' + (c.bianTag || '无'),
        g.bian === c.bian && g.bianTag === c.bianTag,
        '实得 ' + (g.bian || '（无变卦）') + tagDesc(g.bianTag));
    }
  }
  ok('八条卦例都逐条核过', checked === CASES.length, '核了 ' + checked + ' 条');

  console.log('\n② 王哥点名的那一盘，单列核对');
  /* 直接用 __lyRestoreCast 按 id 装入——② 若靠点列表项，列表是分页/异步的，
   * 上一轮就点到了别的条目（点到的其实是「拓斯达」那条），白红一项。 */
  const hahaId = ((lib || []).filter(function (x) { return x.q === 'HAHA有缘吗'; })[0] || {}).id;
  if (!hahaId) {
    ok('库里找得到「HAHA有缘吗」那一条', false);
  } else {
    await evalJs('window.__lyRestoreCast(' + JSON.stringify(hahaId) + ')');
    await sleep(1400);
    const haha = await evalJs('(function(){' +
      'var t=document.getElementById("classicText").textContent.split("\\n");' +
      'var i=t.findIndex(function(l){return l.indexOf("宫：")>=0;});' +
      'var title=(document.querySelector(".hex-title")||{}).textContent||"";' +
      'return {line:i>=0?t[i]:"", title:title};})()');
    console.log('  古籍版式：' + haha.line);
    console.log('  表格标题：' + haha.title);
    ok('古籍版式里变卦水雷屯不挂六冲', !/水雷屯\((六冲|六合|游魂|归魂)\)/.test(haha.line), haha.line);
    ok('表格标题里变卦水雷屯不挂六冲', !/水雷屯\((六冲|六合|游魂|归魂)\)/.test(haha.title), haha.title);
    ok('古籍版式里本卦兑为泽仍标六冲', /兑为泽\(六冲\)/.test(haha.line), haha.line);
    ok('古籍版式里变卦是水雷屯', /水雷屯/.test(haha.line), haha.line);
    /* 这一条必须真的出现过「过分的标记」——旧版正是「水雷屯(六冲)」，
     * 断言既已钉住「不能有」，也顺带确认解析拿到的确实是那一行。 */
    ok('宫名行确认是兑宫/泽与水雷屯（不是别条）', /兑宫：兑为泽/.test(haha.line) && /水雷屯/.test(haha.line), haha.line);
  }

  console.log('\n③ 复制文本（buildPanText 通道）也不能带错');
  const copyTxt = await evalJs('(function(){try{return window.__lyPanClassic();}catch(e){return "";}})()');
  const copyLine = String(copyTxt || '').split('\n').filter(function (l) { return l.indexOf('宫：') >= 0; })[0] || '';
  ok('复制文本里变卦也无六冲', !/水雷屯\((六冲|六合|游魂|归魂)\)/.test(copyLine), copyLine || '(取不到)');

  console.log('\n===== 结果：' + pass + ' 项通过，' + fail + ' 项失败 =====');
  if (fail > 0) process.exitCode = 1;
  try { ws.close(); } catch (e) { }
})().catch(function (e) {
  console.log('脚本异常：' + (e && e.message ? e.message : e));
  process.exitCode = 1;
  try { ws && ws.close(); } catch (e2) { }
});
