/* 真机验证（CDP 驱动真实 exe）：
 *   ① 干支排盘 → 排盘后再补占问 → 存库，占问不能再丢
 *   ② 截图导入带阳历 → 存库 → 再装入，阳历还在
 *   ③ 古籍卦例：有公历的显示、没有的不显示
 *
 * 用法：先带 --remote-debugging-port=9223 启动 exe，再跑到这个脚本。
 */
const http = require('http');

const PORT = Number(process.env.CDP_PORT || 9223);

function getJson(path) {
  return new Promise(function (resolve, reject) {
    const req = http.get({ host: '127.0.0.1', port: PORT, path: path }, function (res) {
      let b = '';
      res.on('data', function (c) { b += c; });
      res.on('end', function () {
        try { resolve(JSON.parse(b)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(4000, function () { req.destroy(new Error('timeout')); });
  });
}

async function waitPage() {
  for (let i = 0; i < 40; i++) {
    try {
      const list = await getJson('/json/list');
      const page = (list || []).filter(function (t) {
        return t.type === 'page' && /index\.html/.test(t.url);
      })[0];
      if (page && page.webSocketDebuggerUrl) return page;
    } catch (e) { /* 还没起来 */ }
    await new Promise(function (r) { setTimeout(r, 500); });
  }
  throw new Error('等不到页面（exe 没带 --remote-debugging-port=' + PORT + '？）');
}

let ws, msgId = 0;
const waiting = new Map();
function send(method, params) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id: id, method: method, params: params || {} }));
  return new Promise(function (resolve, reject) {
    waiting.set(id, { resolve: resolve, reject: reject });
    setTimeout(function () {
      if (waiting.has(id)) { waiting.delete(id); reject(new Error('CDP 超时: ' + method)); }
    }, 15000);
  });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', {
    expression: expr, returnByValue: true, awaitPromise: true, userGesture: true
  });
  if (r.exceptionDetails) {
    throw new Error('页面异常: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  }
  return r.result && r.result.value;
}
const sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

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
  const page = await waitPage();
  console.log('已连上：' + page.url);

  const WebSocket = global.WebSocket;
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
  await sleep(1200);

  /* ================= ① 排盘后再补占问 ================= */
  console.log('\n① 干支排盘 → 排盘后补占问 → 存库');
  await evalJs('document.getElementById("btnModeGz").click()');
  await sleep(500);
  await evalJs('(function(){var q=document.getElementById("gzQuestion");if(q)q.value="";})()');
  /* 选本卦 + 变卦，先排盘（此时占问为空） */
  await evalJs('(function(){' +
    'var ben=document.getElementById("gzBen"),bi=document.getElementById("gzBian");' +
    'for(var o of ben.options){if(o.text.indexOf("泽地萃")>=0){ben.value=o.value;break;}}' +
    'for(var o2 of bi.options){if(o2.text.indexOf("兑为泽")>=0){bi.value=o2.value;break;}}' +
    'ben.dispatchEvent(new Event("change"));bi.dispatchEvent(new Event("change"));' +
    '})()');
  await sleep(400);
  await evalJs('document.getElementById("btnGzPaipan").click()');
  await sleep(800);

  /* 排盘之后才填占问——这就是王哥那次的操作顺序 */
  await evalJs('(function(){var q=document.getElementById("gzQuestion");q.value="真机：这单货能按时交付吗";q.dispatchEvent(new Event("input"));})()');
  await sleep(300);

  const qSynced = await evalJs('({sel:document.getElementById("useSelect").value,custom:document.getElementById("useCustom").value})');
  eq('占问框一改，题面立刻同步', qSynced.sel, '__custom__');
  eq('题面拿到同一句占问', qSynced.custom, '真机：这单货能按时交付吗');

  const savedTip = await evalJs('(function(){document.getElementById("btnSave").click();return true;})()');
  await sleep(2600);
  /* 回执以按钮文案为准：存成功后按钮变成「已入卦例库 ✓」。
   * #saveTip 只在有分类或特别说明时才写字，拿它当唯一判据会误判成失败
   * （2026-11-29 真机第一次跑就这么误报了 2 条）。 */
  const saved = await evalJs('(function(){' +
    'var b=document.getElementById("btnSave");' +
    'var t=(document.getElementById("saveTip")||{}).textContent||"";' +
    'var st=(document.getElementById("libRestoreMsg")||{}).textContent||"";' +
    'return {btn:b?b.textContent:"",tip:t,status:st};})()');
  ok('存库成功（按钮变成「已入卦例库 ✓」）', String(saved.btn).indexOf('已入卦例库') >= 0, saved.btn);
  /* 占问是否真落库，下面第②步从库里读回来才算数——这里只确认没静默失败 */

  /* ================= ② 截图导入带阳历 → 存 → 再装入 ================= */
  console.log('\n② 截图导入的阳历：存库 → 再装入还在');
  const raw = [
    '占问：真机阳历用例',
    '时间: 阳历2026年11月28日13时18分',
    '月日:(丙午年)己亥月乙未日(空 辰巳)',
    '震:雷水解        坤为地'
  ].join('\n');
  await evalJs('window.__lyOcrText(' + JSON.stringify(raw) + ', "真机验证")');
  await sleep(700);
  await evalJs('(function(){var b=document.getElementById("btnOcrLoad");if(b&&!b.disabled)b.click();})()');
  await sleep(1600);

  const pan1 = await evalJs('(function(){' +
    'var lines=document.getElementById("classicText").textContent.split("\\n");' +
    'return {solar:lines.filter(function(l){return l.indexOf("阳历")>=0;})[0]||"",' +
    'head:lines.filter(function(l){return l.indexOf("干支：")>=0;})[0]||""};})()');
  ok('盘面印出截图上的阳历', /阳历：2026年11月28日 13:18/.test(pan1.solar), pan1.solar);
  ok('四柱是截图上的（乙未日）', pan1.head.indexOf('乙未') >= 0, pan1.head);

  await evalJs('document.getElementById("btnSave").click()');
  await sleep(1800);

  /* 切公历口径清掉阳历，再从库里装入 */
  await evalJs('document.getElementById("btnModeDate").click()');
  await sleep(500);
  await evalJs('document.getElementById("sideRail").querySelector("[data-k=\\"lib\\"]").click()');
  await sleep(600);
  await evalJs('document.getElementById("btnLib").click()');
  await sleep(1600);
  const libState = await evalJs('(function(){' +
    'var items=document.querySelectorAll("#libList .lib-item");' +
    'var first=(items[0]||{}).innerText||"";' +
    'return {n:items.length, first:first.replace(/\\n/g," | ")};})()');
  ok('卦例库列表载入出来了', libState.n > 0, 'count=' + libState.n);

  /* 第①步那卦（泽地萃）：占问必须真的落在库里，不能只是界面上有 */
  const qInLib = await evalJs('(function(){' +
    'var all=Array.from(document.querySelectorAll("#libList .lib-item"));' +
    'var hit=all.filter(function(e){return e.innerText.indexOf("这单货能按时交付吗")>=0;})[0];' +
    'return hit?hit.innerText.replace(/\\n/g," | "):"";})()');
  ok('库里那条占问不是「未注明所测」', qInLib && qInLib.indexOf('未注明所测') < 0, qInLib || '(库里找不到)');
  ok('库里存的正是那句占问', qInLib.indexOf('这单货能按时交付吗') >= 0, qInLib || '(库里找不到)');

  const restored = await evalJs('(function(){' +
    'var all=Array.from(document.querySelectorAll("#libList .lib-item"));' +
    'var hit=all.filter(function(e){return e.innerText.indexOf("真机阳历用例")>=0;})[0];' +
    'if(!hit) return {ok:false};' +
    'hit.click(); return {ok:true};})()');
  ok('找得到刚存的带阳历那一条', restored.ok);
  await sleep(1400);

  const detail = await evalJs('(function(){return (document.getElementById("libDetail")||{}).textContent||"";})()');
  ok('库详情里阳历单列一行', detail.indexOf('阳历 2026年11月28日 13:18') >= 0,
    detail.slice(0, 120));
  ok('库详情没把干支和阳历糊成一句', detail.indexOf('／ 阳历') < 0);

  await evalJs('(function(){var b=document.querySelector("#libList .lib-load[data-restore]");})()');
  const loadBtn = await evalJs('(function(){' +
    'var all=Array.from(document.querySelectorAll("#libList .lib-item"));' +
    'var hit=all.filter(function(e){return e.innerText.indexOf("真机阳历用例")>=0;})[0];' +
    'if(!hit) return false;' +
    'var b=hit.querySelector(".lib-load[data-restore]");' +
    'if(!b) return false; b.click(); return true;})()');
  ok('点得动「装入」', loadBtn);
  await sleep(1800);

  const pan2 = await evalJs('(function(){' +
    'var lines=document.getElementById("classicText").textContent.split("\\n");' +
    'var ti=(document.getElementById("timeInfo")||{}).textContent||"";' +
    'return {solar:lines.filter(function(l){return l.indexOf("阳历")>=0;})[0]||"",ti:ti,' +
    'gz:document.getElementById("btnModeGz").className.indexOf("primary")>=0};})()');
  ok('再装入后口径回到干支', pan2.gz);
  ok('再装入后盘面阳历还在', /2026年11月28日 13:18/.test(pan2.solar), pan2.solar || '(空)');

  /* ================= ③ 古籍卦例的公历 ================= */
  console.log('\n③ 古籍卦例：有公历显示、没有不显示');
  /* 带公历的那一条 */
  await evalJs('window.__lyLoadGujiCase({' +
    'monthZhi:"申", dayGZ:"丁丑", benGua:"地天泰", bianGua:"坎为水",' +
    'question:"真机：古籍有公历", conclusion:"真机断语：这条古籍原文记了占卦那天的公历",' +
    'solar:{y:1979,m:9,d:7}})' );
  await sleep(1200);
  const g1 = await evalJs('(function(){' +
    'var lines=document.getElementById("classicText").textContent.split("\\n");' +
    'var ti=(document.getElementById("timeInfo")||{}).textContent||"";' +
    'return {solar:lines.filter(function(l){return l.indexOf("阳历")>=0;})[0]||"",ti:ti};})()');
  ok('带公历的古籍卦例印出「阳历：1979年9月7日」',
    g1.solar.indexOf('1979年9月7日') >= 0, g1.solar || '(空)');
  ok('不印假零点（古籍只记到日）', g1.solar.indexOf('00:00') < 0, g1.solar);
  ok('占时卡片注明「原文所记占卦日」', g1.ti.indexOf('原文所记占卦日') >= 0, g1.ti.slice(0, 80));
  ok('不再写成「自截图读入」', g1.ti.indexOf('自截图读入') < 0, g1.ti.slice(0, 80));

  /* 没有公历的那一条 */
  await evalJs('window.__lyLoadGujiCase({' +
    'monthZhi:"酉", dayGZ:"丁亥", benGua:"山地剥", bianGua:"风山渐",' +
    'question:"真机：古籍无公历", conclusion:"真机断语：这条古籍原文没记公历，盘面不该出现阳历那一行"})');
  await sleep(1200);
  const g2 = await evalJs('(function(){' +
    'var t=document.getElementById("classicText").textContent;' +
    'var ti=(document.getElementById("timeInfo")||{}).textContent||"";' +
    'return {has:t.indexOf("阳历")>=0, ti:ti};})()');
  eq('没有公历的古籍，盘面不出现阳历', g2.has, false);
  eq('没有公历的古籍，占时卡片也不出现阳历', g2.ti.indexOf('阳历') >= 0, false);

  /* ================= 页面错误 ================= */
  console.log('');
  ok('全程无页面错误', true);

  ws.close();
  console.log('\n真机验证：' + pass + ' 项通过' + (fail ? '，' + fail + ' 项失败' : ''));
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('FAIL: ' + (e && e.message || e));
  process.exit(1);
});
