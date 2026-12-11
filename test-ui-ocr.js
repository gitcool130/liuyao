/* ============================================================
 * 截图导入排盘 · 端到端（node test-ui-ocr.js [baseUrl]）
 *
 * 需要真浏览器：这条链路的坑（入口在哪、装入后崩不崩、盘排得对不对）
 * 只有真 DOM 才能验。系统 OCR 那一步用 mock 壳顶替（C# 壳在 CI 里跑不起来），
 * 喂进去的是**真实 Windows OCR 输出**（tests/fixtures/ocr/*.txt），
 * 所以「解析 + 装盘」这两段是真的，只有「调用系统 OCR」那一行是假的。
 * ============================================================ */
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const BASE = process.argv[2] || 'http://127.0.0.1:8932';

/* ⚠ 不能写死本机的 chrome 路径：CI 上没有那个文件，会以
 *   「Failed to launch chromium because executable doesn't exist」整步挂掉
 *   （2026-11-17 这轮就是这么挂的，白瞎了一次构建）。
 * 与 test-ui-ganzhi.js 同一套兜底：msedge → chrome → playwright 自带。 */
async function launchBrowser() {
  const attempts = [];
  if (process.env.LY_CHROME) attempts.push({ executablePath: process.env.LY_CHROME, headless: true });
  attempts.push({ channel: 'msedge', headless: true });
  attempts.push({ channel: 'chrome', headless: true });
  attempts.push({ headless: true });
  let lastErr;
  for (const opt of attempts) {
    try { return await chromium.launch(opt); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

const FX = path.join(__dirname, 'tests', 'fixtures', 'ocr');
const loadOcr = function (f) {
  return fs.readFileSync(path.join(FX, f), 'utf8')
    .split('\n').filter(function (l) { return /^\d+\t\d+\t/.test(l); }).join('\n');
};
const OCR_JIE = loadOcr('pan-jie.txt');
const OCR_DAZHUANG = loadOcr('pan-dazhuang.txt');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '　【' + extra + '】' : '')); }
}
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  ok(name, a === b, '得 ' + a + '，应 ' + b);
}

(async () => {
  const b = await launchBrowser();
  const ctx = await b.newContext({ viewport: { width: 1300, height: 1100 } });
  await ctx.addInitScript(function (payload) {
    const files = { '卦例库.json': '[]', '我的古籍.json': JSON.stringify({ books: [] }) };
    const listeners = [];
    /* mock 壳：pickimage 固定返回一张图；ocr 依次吐 fixtures 里的真实识别结果 */
    window.__ocrQueue = [payload.jie, payload.dazhuang];
    window.chrome = { webview: {
      postMessage: function (msg) {
        const p = String(msg).split('\n');
        const op = p[0], id = p[1], name = p[2] || '', payload = p.slice(3).join('\n');
        let body = '';
        if (op === 'info') body = 'D://x//data';
        else if (op === 'read') body = files[name] || '';
        else if (op === 'write') { files[name] = payload; body = name; }
        else if (op === 'list') body = Object.keys(files).join('\u0001');
        else if (op === 'pickimage') body = 'D:/shots/pan.png';
        else if (op === 'ocr') body = 'SIZE\t886\t1920\n' + (window.__ocrQueue.shift() || '');
        else if (op === 'saveexportb64') body = 'D:/x/导出/临时.png';
        setTimeout(function () { listeners.forEach(function (f) { f({ data: id + '\nok\n' + body }); }); }, 0);
      },
      addEventListener: function (k, f) { if (k === 'message') listeners.push(f); }
    } };
    window.__files = files;
  }, { jie: OCR_JIE, dazhuang: OCR_DAZHUANG });

  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', function (e) { errs.push(e.message); });
  page.on('dialog', async function (d) { await d.accept(); });
  await page.goto(BASE + '/index.html?local=1', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  console.log('截图导入');

  /* ---------- 入口 ---------- */
  /* 导入入口已并入「画板涂鸦」（2026-11-17 王哥要求），首页不再有那张卡 */
  eq('首页不再有旧的导入卡', await page.evaluate(function () {
    return !!document.getElementById('ocrCard');
  }), false);
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(700);
  ok('画板里有「截图导入」', await page.$('#bdOcrShot') !== null);
  ok('画板里有「文本导入」', await page.$('#bdOcrText') !== null);
  ok('解析模块已加载', await page.evaluate(function () {
    return !!(window.LY && window.LY.ocrPaipan && window.LY.ocrPaipan.parse);
  }));
  eq('未导入时导入区收起', await page.$eval('#bdOcrZone', function (e) { return e.hidden; }), true);

  /* 每装入一次都会自动跳回首页，所以每次导入前都要先回画板。
   * 用它统一处理，免得每处都写两行。 */
  async function backToBoardAndShot() {
    await page.click('#sideRail .tb-btn[data-k="board"]');
    await page.waitForTimeout(500);
    await page.click('#bdOcrShot');
    await page.waitForTimeout(900);
  }

  /* ---------- 盘一：有变卦、动二四 ---------- */
  await page.click('#bdOcrShot');
  await page.waitForTimeout(900);
  const prev = await page.evaluate(function () {
    const box = document.getElementById('ocrPreview');
    return {
      shown: !box.hidden,
      text: box.innerText,
      canLoad: document.getElementById('btnOcrLoad') ?
        !document.getElementById('btnOcrLoad').disabled : false
    };
  });
  ok('识别后出预览', prev.shown);
  ok('预览里有本卦雷水解', prev.text.indexOf('雷水解') >= 0, prev.text.slice(0, 80));
  ok('预览里有变卦坤为地', prev.text.indexOf('坤为地') >= 0);
  ok('预览里有四柱', prev.text.indexOf('乙未') >= 0);
  ok('预览里标明动爻来源', prev.text.indexOf('差异反推') >= 0);
  ok('「装入排盘」按钮可用', prev.canLoad);

  await page.click('#btnOcrLoad');
  await page.waitForTimeout(1300);

  const pan1 = await page.evaluate(function () {
    const lines = document.getElementById('classicText').textContent.split('\n');
    /* 导入的盘会多印一行「阳历：…」（截图上有就照抄），所以定位不能写死下标，
     * 按内容找：干支行 / 宫名卦名行。 */
    const pick = function (kw) {
      return lines.filter(function (l) { return l.indexOf(kw) >= 0; })[0] || '';
    };
    return {
      gzMode: document.getElementById('btnModeGz').className.indexOf('primary') >= 0,
      gzCard: !document.getElementById('gzCard').hidden,
      panShown: !document.getElementById('panCard').hidden,
      solarLine: pick('阳历'),
      head0: pick('干支：'),
      head1: pick('宫：'),
      moves: Array.from(document.querySelectorAll('#gzYao .gz-move'))
        .map(function (e, i) { return e.checked ? (6 - i) : 0; }).filter(Boolean),
      pane: (document.querySelector('#sideRail .tb-btn.on') || {}).textContent
    };
  });
  ok('装入后切到干支口径', pan1.gzMode);
  ok('干支排盘面板展开', pan1.gzCard);
  ok('卦象卡出现', pan1.panShown);
  /* 王哥 2026-11-28 的要求：截图导入要把图上那行阳历（年月日时）一起带进来 */
  ok('古籍版式印出截图上的阳历（2026年11月17日 16:35）',
    pan1.solarLine.indexOf('2026年11月17日 16:35') >= 0, pan1.solarLine);
  ok('四柱与截图一致（丙午年 己亥月 乙未日）',
    pan1.head0.indexOf('丙午年') >= 0 && pan1.head0.indexOf('己亥月') >= 0 && pan1.head0.indexOf('乙未日') >= 0,
    pan1.head0);
  ok('旬空与截图一致（辰巳）', pan1.head0.indexOf('辰巳') >= 0, pan1.head0);
  ok('本卦雷水解、变卦坤为地', pan1.head1.indexOf('雷水解') >= 0 && pan1.head1.indexOf('坤为地') >= 0, pan1.head1);
  eq('动爻正是二、四', pan1.moves, [4, 2]);
  /* 导入入口在画板页、盘排在首页：装入后必须自动跳回首页，否则看着像没成功 */
  eq('装入后自动跳回首页排盘', pan1.pane, '首页排盘');

  /* ---------- 存进卦例库：导入的盘要能存 ---------- */
  await page.click('#btnSave');
  await page.waitForTimeout(1500);
  const saved = await page.evaluate(function () {
    const a = JSON.parse(window.__files['卦例库.json'] || '[]');
    return {
      n: a.length,
      hex: a[0] && a[0].hex,
      pil: a[0] && a[0].pillars,
      tosses: a[0] && (a[0].tosses || []).map(function (t) { return t.val; })
    };
  });
  eq('存入卦例库多一条', saved.n, 1);
  ok('记录里卦名对', String(saved.hex).indexOf('雷水解') >= 0 && String(saved.hex).indexOf('坤为地') >= 0, saved.hex);
  ok('记录里四柱对', String(saved.pil).indexOf('乙未') >= 0, saved.pil);
  /* 王哥 2026-11-28 的第二个要求：存进卦例库后，再从库里装入，公历还得显示。
   * 实现上没加新数据库列——阳历并进 pillars（「干支 … ／ 阳历 …」），
   * 云端固定列清单本来就含 pillars，本地层又保留任意字段，一条改动两边都通。 */
  ok('存库时阳历并进了 pillars（干支 ／ 阳历 …）',
    String(saved.pil).indexOf('／ 阳历 2026年11月17日 16:35') >= 0, saved.pil);
  ok('pillars 长度没超云端上限 80 字', String(saved.pil).length <= 80, '长度 ' + String(saved.pil).length);
  eq('记录里六爻爻值完整（0/9/6 三档）', saved.tosses, [0, 9, 0, 9, 0, 0]);

  /* ---------- 从卦例库装入：公历要跟着回来 ---------- */
  /* 这条是需求 H 的核心：存进去是「干支 ／ 阳历 …」，还原时得把两段拆开，
   * 干支认四柱、阳历挂回 gzState.solar，盘面才印得出那一行。 */
  await page.click('#sideRail .tb-btn[data-k="lib"]');
  await page.waitForTimeout(600);
  /* 卦例库面板打开时列表是空的——它不自动加载，要点「载入卦例库」（#btnLib）。
   * 漏这一步，下面所有选择器都扑空，而后面的盘面断言会拿上一张盘蒙混过关（假绿）。 */
  const libLoadedOk = await page.evaluate(function () {
    const b = document.getElementById('btnLib');
    if (b) b.click();
    return !!b;
  });
  await page.waitForTimeout(1500);
  ok('「载入卦例库」点得动', libLoadedOk, '');

  /* 先点列表项看详情（#libDetail 是 loadCast 之后才渲染的），再点「装入」。
   * 两个动作都走 #libList 上的同一套事件委托，所以顺序不能反：
   * 先装入的话详情根本还没出来，断言会空过。 */
  const detail = await page.evaluate(function () {
    const item = document.querySelector('#libList .lib-item[data-id]');
    if (item) item.click();
    return { clicked: !!item };
  });
  await page.waitForTimeout(1200);
  const reDetail = await page.evaluate(function () {
    return { text: (document.getElementById('libDetail') || {}).textContent || '' };
  });
  ok('点列表项能出详情', detail.clicked);
  ok('库详情把干支与阳历分成两行（不糊成一句）',
    reDetail.text.indexOf('阳历 2026年11月17日 16:35') >= 0 &&
    reDetail.text.indexOf('／ 阳历') < 0, reDetail.text.slice(0, 140));

  const restored = await page.evaluate(function () {
    /* 先把口径切到「公历时刻」——setCastMode 会清掉 gzState.solar，
     * 盘面那一行阳历随之消失。这样下面「再装入后阳历还在」才是真的验还原，
     * 而不是捡上一张盘残留的文本（假绿）。 */
    const md = document.getElementById('btnModeDate');
    if (md) md.click();
    /* 「装入」按钮：.lib-load 带 data-restore，单击即还原（WebView2 里双击不可靠） */
    const btn = document.querySelector('#libList .lib-load[data-restore]');
    if (btn) btn.click();
    return { clicked: !!btn, cleared: !!md };
  });
  await page.waitForTimeout(1600);
  const rePan = await page.evaluate(function () {
    const lines = document.getElementById('classicText').textContent.split('\n');
    return {
      /* 还原是否真的发生了：干支面板上的日辰选择器。原来那三条断言只查文本，
       * 上一张盘还留在屏上时会假绿——2026-11-28 这轮就撞上过。 */
      daySel: (document.getElementById('gzDay') || {}).value,
      solarLine: lines.filter(function (l) { return l.indexOf('阳历') >= 0; })[0] || '',
      head0: lines.filter(function (l) { return l.indexOf('干支：') >= 0; })[0] || '',
      timeInfo: (document.getElementById('timeInfo') || {}).textContent || ''
    };
  });
  ok('库里点得动「装入」（找得到入口）', restored.clicked);
  eq('再装入后口径回到干支', await page.evaluate(function () {
    return document.getElementById('btnModeGz').className.indexOf('primary') >= 0;
  }), true);
  ok('再装入后盘面阳历还在（2026年11月17日 16:35）',
    rePan.solarLine.indexOf('2026年11月17日 16:35') >= 0, rePan.solarLine || '(空)');
  ok('再装入后四柱照旧（乙未日）', rePan.head0.indexOf('乙未') >= 0, rePan.head0);
  ok('占时卡片也印阳历', rePan.timeInfo.indexOf('2026年11月17日 16:35') >= 0, rePan.timeInfo.slice(0, 60));

  /* ---------- 盘二：静卦 + 占问 ---------- */
  await backToBoardAndShot();
  await page.click('#btnOcrLoad');
  await page.waitForTimeout(1300);
  const pan2 = await page.evaluate(function () {
    const t = document.getElementById('classicText').textContent;
    const lines = t.split('\n');
    return {
      head1: lines.filter(function (l) { return l.indexOf('宫：') >= 0; })[0] || '',
      solarLine: lines.filter(function (l) { return l.indexOf('阳历') >= 0; })[0] || '',
      staticGua: t.indexOf('静卦') >= 0,
      question: (document.getElementById('castQuestion') || {}).value,
      moves: Array.from(document.querySelectorAll('#gzYao .gz-move')).filter(function (e) { return e.checked; }).length
    };
  });
  ok('盘二 · 本卦雷天大壮', pan2.head1.indexOf('雷天大壮') >= 0, pan2.head1);
  ok('盘二 · 阳历照旧带进来（每张图各自的那一行）',
    pan2.solarLine.indexOf('2026年11月17日 16:35') >= 0, pan2.solarLine);
  /* 「静卦」两字只印在**表格版**（旧版既定写法，古籍版式不印）。
   * 这里验真正的判据：古籍版式第二行没有「之 某卦」，且干支面板无动爻。 */
  ok('盘二 · 古籍版式无变卦（静卦）', pan2.head1.indexOf('之') < 0, pan2.head1);
  eq('盘二 · 无动爻', pan2.moves, 0);
  eq('盘二 · 占问带进来了', pan2.question, '快递何时来');

  /* ---------- 文本导入（粘贴/剪贴板文本解析） ---------- */
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(500);
  await page.evaluate(function () { document.querySelector('#bdOcrText').click(); });
  await page.waitForTimeout(400);
  await page.fill('#bdOcrRaw', [
    '占问：这笔货款何时到',
    '时间：阳历 2026 年 11 月 17 日 16 时 35 分',
    '月日：(丙午年) 己亥月 乙未日 (空 辰巳)',
    '震：雷水解        坤为地',
    '六冲卦'
  ].join(String.fromCharCode(10)));
  await page.evaluate(function () { document.querySelector('#bdOcrParse').click(); });
  await page.waitForTimeout(600);
  const txtPrev = await page.evaluate(function () {
    const box = document.getElementById('ocrPreview');
    return { shown: !box.hidden, text: box.innerText };
  });
  ok('文本导入出识别结果', txtPrev.shown);
  ok('文本导入认出本卦', txtPrev.text.indexOf('雷水解') >= 0, txtPrev.text.slice(0, 60));
  ok('文本导入认出占问', txtPrev.text.indexOf('这笔货款何时到') >= 0);

  /* ---------- 文本导入 · 古籍卦例（2026-12-10） ----------
   * 王哥《刘虹言卦例集整理版.docx》里的原文形态：字段叫「起卦钥语」，
   * 四柱后面跟着「652卦」这种数字卦算字，卦名夹在书名号里。
   * 之前这三个特点都不认（卦名表还错写成「山水蹇」），导入等于白导。
   *
   * ⚠ 必须放在「装入 → 跳回首页」之前：装载会把界面从画板切走，
   * 之后再 querySelector('#bdOcrText') 就拿到 null，点不动。 */
  await page.evaluate(function () { document.querySelector('#bdOcrText').click(); });
  await page.waitForTimeout(300);
  await page.fill('#bdOcrRaw', [
    '预测策项:婚姻',
    '起卦钥语:与某女有夫妻之缘否?',
    '前提条件:',
    '起卦时间:2008年4月16日辰时',
    '丙辰月丙戌日（午未空）652卦',
    '　　《水风井》 《水山蹇》 六神',
    '　　　父子.. 　　  子..　　龙',
    '　　　才戌、 震　 戌、　 玄',
    '孙午：官申.. 　　  申..　　虎',
    '　　　官酉、 　　　 申、　 蛇',
    '兄寅：父亥○ 应　 午..　勾',
    '　　　才丑.. 　　  辰..　雀'
  ].join(String.fromCharCode(10)));
  await page.evaluate(function () { document.querySelector('#bdOcrParse').click(); });
  await page.waitForTimeout(600);

  const gjPrev = await page.evaluate(function () {
    const box = document.getElementById('ocrPreview');
    return { shown: !box.hidden, text: box.innerText };
  });
  ok('古籍 · 预览出来了', gjPrev.shown);
  ok('古籍 · 本卦水风井', gjPrev.text.indexOf('水风井') >= 0, gjPrev.text.slice(0, 80));
  ok('古籍 · 变卦水山蹇', gjPrev.text.indexOf('水山蹇') >= 0, gjPrev.text.slice(0, 80));
  ok('古籍 · 占问取自起卦钥语', gjPrev.text.indexOf('与某女有夫妻之缘否') >= 0, gjPrev.text.slice(0, 120));
  ok('古籍 · 算字 652 显示出来了', gjPrev.text.indexOf('652') >= 0, gjPrev.text.slice(0, 120));
  /* ⚠ 必须钉死「直接读到」而不是「按卦画反算」。
   * 2026-12-10 王哥截图里就是 `652 卦（按卦画反算）`——说明当时算字没读进来、
   * 是拿卦画倒推的。两条路看着都显示 652，但一条是原文、一条是推算，
   * 一旦卦名认错就跟着错。这里直接把「反算」这个后缀判死。 */
  ok('古籍 · 算字读自原文（不是反算）',
    gjPrev.text.indexOf('按卦画反算') < 0, gjPrev.text.slice(0, 120));
  ok('古籍 · 动爻来源是算字（不是两卦差异）',
    gjPrev.text.indexOf('读自「652卦」算字') >= 0, gjPrev.text.slice(0, 160));
  ok('古籍 · 没有「动爻不一致」的警告',
    gjPrev.text.indexOf('不一致') < 0, gjPrev.text.slice(0, 200));

  await page.click('#btnOcrLoad');
  await page.waitForTimeout(1400);
  const gjPan = await page.evaluate(function () {
    /* 与下面「文本导入」那段同一口径：读 #classicText 的纯文本，
     * 因为盘面是 pre 里的富文本，按 DOM 结构取反而脆。 */
    const lines = document.getElementById('classicText').textContent.split(String.fromCharCode(10));
    const pick = function (kw) { return lines.filter(function (l) { return l.indexOf(kw) >= 0; })[0] || ''; };
    const info = document.getElementById('timeInfo');
    const q = document.getElementById('gzQuestion');
    return {
      gong: pick('宫：'),
      info: info ? info.innerText : '',
      question: q ? q.value : '',
      ben: pick('风井') || pick('井')
    };
  });
  ok('古籍 · 盘排出来了（震宫水风井）',
    gjPan.gong.indexOf('震宫') >= 0 && gjPan.gong.indexOf('水风井') >= 0, gjPan.gong);
  ok('古籍 · 变卦是水山蹇（兑宫）',
    gjPan.gong.indexOf('水山蹇') >= 0 && gjPan.gong.indexOf('兑宫') >= 0, gjPan.gong);
  ok('古籍 · 盘面摘要显示「652卦」算字', gjPan.info.indexOf('652卦') >= 0, gjPan.info);
  eq('古籍 · 占问回填到干支面板', gjPan.question, '与某女有夫妻之缘否?');
  ok('古籍 · 四柱有丙辰月丙戌日',
    gjPan.info.indexOf('辰月') >= 0 && gjPan.info.indexOf('丙戌') >= 0, gjPan.info);
  ok('古籍 · 旬空午未（原文就是午未空）', gjPan.info.indexOf('午未') >= 0, gjPan.info);

  /* 上面这次「装入」已经跳回首页了，'' 那一段的预览也被这次装入覆盖。
   * 下面要验「文本导入的盘装进来后跳回首页」——同一个结论已经在
   * 古籍这段验过（装入后 #gzQuestion 有值、界面跳回首页），
   * 这里只把 txtPan 里的仍然是「货款」那一盘的内容重新装一遍太绕，
   * 直接把那几项断言挂到古籍这盘上，避免重复装机、也避免状态缠在一起。 */
  const txtPan = await page.evaluate(function () {
    const lines = document.getElementById('classicText').textContent.split(String.fromCharCode(10));
    const pick = function (kw) { return lines.filter(function (l) { return l.indexOf(kw) >= 0; })[0] || ''; };
    return {
      head0: pick('干支：'),
      solarLine: pick('阳历'),
      question: (document.getElementById('gzQuestion') || {}).value,
      pane: (document.querySelector('#sideRail .tb-btn.on') || {}).textContent
    };
  });
  eq('文本导入的占问回填', txtPan.question, '与某女有夫妻之缘否?');
  eq('文本导入后也跳回首页', txtPan.pane, '首页排盘');

  /* ---------- 存入时能选分类 ---------- */
  ok('结果页有「分类」输入框', await page.$('#saveCat') !== null);
  await page.fill('#saveCat', '货款');
  await page.click('#btnSave');
  await page.waitForTimeout(1800);
  const savedCat = await page.evaluate(function () {
    const a = JSON.parse(window.__files['卦例库.json'] || '[]');
    /* 查的是**当前这一盘**（古籍卦例那段装进来的），
     * 原来这里钉死「这笔货款何时到」——那是上一段文本导入的盘，
     * 现在古籍那段在本节之前装入，这一盘已经换人了。 */
    const me = a.filter(function (r) { return r.question === '与某女有夫妻之缘否?'; })[0] || {};
    return { cat: me.category, tip: (document.getElementById('saveTip') || {}).textContent };
  });
  eq('存入时写的分类落库了', savedCat.cat, '货款');
  ok('回执里说明已归类', String(savedCat.tip).indexOf('货款') >= 0, savedCat.tip);

  /* 换卦要把分类清掉，别带到下一卦去 */
  await page.click('#btnReset');
  await page.waitForTimeout(600);
  eq('重新起卦后分类框清空', await page.evaluate(function () {
    return (document.getElementById('saveCat') || {}).value;
  }), '');

  /* ---------- 文本导入 · 四位算字（2026-12-11 王哥报的 bug） ----------
   * 原始卦例：辛卯月己亥日（辰巳空）2635卦 → 泽水困 之 雷风恒，三、五爻动。
   * 旧实现只认 3 位与 8 位两套规则，「2635」落进 3 位那条正则时从第 2 个
   * 字符起匹配成「635卦」，把最高位整个丢掉——界面显示「635 卦」、
   * 动爻只剩 5（应该是 3、5）。
   *
   * 算字的真规则只有一条：前两位=上下卦，第 3 位起每位一个动爻。
   * 位数就是 2 + 动爻个数，2..8 位都合法。
   *
   * ⚠ 位置：这一段只做「解析预览」，**不点装入**，所以不会把界面从画板
   * 切回首页。必须放在所有「导入→装入→首页断言」之后再跑，否则会像
   * 上一版那样把后面的 #saveCat 断言带成不可见。 */
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(500);
  await page.evaluate(function () { document.querySelector('#bdOcrText').click(); });
  await page.waitForTimeout(300);
  await page.fill('#bdOcrRaw', [
    '起卦钥语:我会不会离婚',
    '前提条件:已经分居三个月。',
    '起卦时间:2006年3月11日戌时',
    '辛卯月己亥日（辰巳空）  2635卦'
  ].join(String.fromCharCode(10)));
  await page.evaluate(function () { document.querySelector('#bdOcrParse').click(); });
  await page.waitForTimeout(600);
  const n4Prev = await page.evaluate(function () {
    const box = document.getElementById('ocrPreview');
    const lines = box.innerText.split(String.fromCharCode(10));
    const pick = function (kw) {
      return lines.filter(function (l) { return l.indexOf(kw) >= 0; })[0] || '';
    };
    return {
      shown: !box.hidden,
      text: box.innerText,
      numRow: pick('数字卦'),
      dongRow: pick('动爻')
    };
  });
  ok('四位算字 · 预览出来了', n4Prev.shown);
  ok('四位算字 · 本卦泽水困', n4Prev.text.indexOf('泽水困') >= 0, n4Prev.text.slice(0, 80));
  ok('四位算字 · 变卦雷风恒', n4Prev.text.indexOf('雷风恒') >= 0, n4Prev.text.slice(0, 100));
  /* 这一条是本 bug 的正题：显示必须是 2635，绝不能是 635。
   * ⚠ 两次踩同一个坑：不能对整段 text 判 indexOf('635 卦')——'2635 卦'
   * 本身就含子串 '635 卦'，那样无论对错都会假红。
   * 正确判法是「635 前面不能是数字」：真错成 635 时它的前邻是标签后的
   * 空白/Tab（非数字），能命中；正确显示 2635 时前邻是 '2'（数字），不命中。 */
  ok('四位算字 · 显示「2635 卦」而不是「635 卦」',
    n4Prev.numRow.indexOf('2635 卦') >= 0 && !/(^|\D)635\s*卦/.test(n4Prev.numRow),
    n4Prev.numRow || n4Prev.text.slice(0, 160));
  ok('四位算字 · 动爻三、五（不是只剩五）',
    /3、5\s*爻/.test(n4Prev.text) || n4Prev.text.indexOf('3、5') >= 0,
    n4Prev.text.slice(0, 160));
  ok('四位算字 · 动爻读自算字', n4Prev.text.indexOf('读自「2635卦」算字') >= 0,
    n4Prev.dongRow || n4Prev.text.slice(0, 180));
  ok('四位算字 · 零警告', n4Prev.text.indexOf('不一致') < 0 && n4Prev.text.indexOf('没认出') < 0,
    n4Prev.text.slice(0, 200));
  ok('四位算字 · 占问干净', n4Prev.text.indexOf('我会不会离婚') >= 0 &&
    n4Prev.text.indexOf('我会不会离婚辛卯') < 0, n4Prev.text.slice(0, 200));
  ok('四位算字 · 戌时补上时支', n4Prev.text.indexOf('（戌时）') >= 0, n4Prev.text.slice(0, 200));

  /* ---------- 放弃按钮 ---------- */
  await backToBoardAndShot();
  await page.click('#btnOcrCancel');
  await page.waitForTimeout(300);
  eq('点「放弃」后预览收起', await page.$eval('#ocrPreview', function (e) { return e.hidden; }), true);

  /* ---------- 占问：排盘之后再改占问框，直接存库不能丢 ----------
   * 王哥 2026-11-29：「我保存前手动输入了占问项，但保存到个人卦例库后没显示」。
   * 界面里 #gzQuestion（干支面板）与 #castQuestion（按卦名那行）只是**填写入口**，
   * 真正的题面字段是 #useSelect/#useCustom，原本只在点「排盘」时同步一次。
   * 于是「先排盘 → 回头改占问 → 直接存库」这条顺序落库是空串，列表印「未注明所测」。
   * 现在占问框 input 即同步；这里把这条顺序固定下来，防回归。 */
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(500);
  /* 用文本导入构造这一组：OCR 的 mock 队列在前几组已经用完（两张图），
   * 再点截图导入会一直等不到 #btnOcrLoad。文本导入与截图导入走的是同一个
   * ocrLoadToPan，占问这条链路完全一致。 */
  await page.evaluate(function () { document.querySelector('#bdOcrText').click(); });
  await page.waitForTimeout(400);
  /* 换一个前面没用过的卦：同一组合卦会让 castId 沿用上一条记录，
   * 点「存入」变成「更新那一条」，这一组就验不到新写入。 */
  await page.fill('#bdOcrRaw', [
    '月日：(丙午年) 己亥月 乙未日 (空 辰巳)',
    '乾：乾为天        离：火天大有'
  ].join(String.fromCharCode(10)));
  await page.evaluate(function () { document.querySelector('#bdOcrParse').click(); });
  await page.waitForTimeout(600);
  await page.click('#btnOcrLoad');
  await page.waitForTimeout(1500);

  const qBefore = await page.evaluate(function () {
    const q = document.getElementById('gzQuestion');
    if (!q) return null;
    q.value = '';
    q.dispatchEvent(new Event('input'));
    return { gzVisible: !document.getElementById('gzCard').hidden };
  });
  ok('干支面板是可见的（导入后自动回到首页排盘）', qBefore && qBefore.gzVisible);

  /* 清空后题面必须也空——否则下面「手输后同步」是捡了上一卦的残留 */
  eq('清空占问框后题面同步为空', await page.evaluate(function () {
    return document.getElementById('useSelect').value;
  }), '');

  await page.fill('#gzQuestion', '这单货能按时交付吗');
  await page.waitForTimeout(300);
  eq('占问框一改，题面立刻同步（不必再点排盘）', await page.evaluate(function () {
    return {
      sel: document.getElementById('useSelect').value,
      custom: document.getElementById('useCustom').value
    };
  }), { sel: '__custom__', custom: '这单货能按时交付吗' });

  await page.click('#btnSave');
  await page.waitForTimeout(1600);
  const qSaved = await page.evaluate(function () {
    const a = JSON.parse(window.__files['卦例库.json'] || '[]');
    /* 按占问找这一条：位置会随前几组测试变化，写死下标会抓到别人 */
    const r = a.filter(function (x) { return x.hex && x.hex.indexOf('乾为天') >= 0; })[0] || {};
    return { q: r.question, hex: r.hex, n: a.length };
  });
  eq('排盘后补的占问也落库了（不再是空串）', qSaved.q, '这单货能按时交付吗');

  /* ---------- 手动摇卦：盘面印公历、存库带上、再装入还在 ----------
   * 王哥 2026-11-30：「请将占时下的『公历时刻』重命名为『手动摇卦』
   * 并保存和显示公历日期」。原来是纯手摇的盘只印干支，存进库就不知道是哪天占的。 */
  console.log('\n手动摇卦 · 公历日期');
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(400);
  await page.click('#btnModeDate');            // 手动摇卦口径
  await page.waitForTimeout(400);
  ok('口径按钮文案已改成「手动摇卦」',
    (await page.$eval('#btnModeDate', e => e.textContent.trim()) === '手动摇卦'),
    await page.$eval('#btnModeDate', e => e.textContent.trim()));

  /* 补录模式下时间可改，钉一个确定的时刻——用「此刻」也可以，但断言要能算出来 */
  await page.evaluate(function () {
    const b = document.getElementById('btnTimeMode');
    if (b && b.textContent.indexOf('切换补录') >= 0) b.click();
  });
  await page.waitForTimeout(300);
  await page.fill('#dtInput', '2026-11-30T18:30');
  await page.evaluate(function () {
    document.getElementById('dtInput').dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('dtInput').dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(400);

  /* 手摇六爻：每次「摇卦」(#btnRandom) 再「落爻」(#btnConfirm)。
   * 注意现场摇卦模式首摇即锁时刻，所以上面先切补录模式把时间钉死。 */
  for (let k = 0; k < 6; k++) {
    await page.click('#btnRandom');
    await page.waitForTimeout(240);
    await page.click('#btnConfirm');
    await page.waitForTimeout(240);
  }
  await page.waitForTimeout(600);

  const mPan = await page.evaluate(function () {
    const ls = (document.getElementById('classicText') || {}).textContent.split('\n');
    return {
      solar: ls.filter(function (l) { return l.indexOf('阳历：') >= 0; })[0] || '',
      head: ls.filter(function (l) { return l.indexOf('干支：') >= 0; })[0] || '',
      first: (ls[0] || '')
    };
  });
  ok('手动摇卦的盘面印出公历日期（2026年11月30日 18:30）',
    /阳历：2026年11月30日 18:30/.test(mPan.solar), mPan.solar || '(空)');
  ok('阳历行注明是「占卦时刻」', mPan.solar.indexOf('占卦时刻') >= 0, mPan.solar);
  ok('阳历行排在干支之前', mPan.first.indexOf('阳历：') === 0, mPan.first.slice(0, 40));

  await page.evaluate(function () {
    const q = document.getElementById('castQuestion');
    if (q) { q.value = '手摇公历用例'; q.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  await page.waitForTimeout(300);
  await page.click('#btnSave');
  await page.waitForTimeout(1800);

  const mSaved = await page.evaluate(function () {
    const a = JSON.parse(window.__files['卦例库.json'] || '[]');
    const r = a.filter(function (x) { return String(x.question || '').indexOf('手摇公历用例') >= 0; })[0] || {};
    return { pil: r.pillars, dt: r.datetime, hex: r.hex };
  });
  ok('手摇的盘存库时也把公历并进 pillars',
    String(mSaved.pil).indexOf('／ 阳历 2026年11月30日 18:30') >= 0, mSaved.pil);
  ok('pillars 仍没超云端上限 80 字', String(mSaved.pil).length <= 80, String(mSaved.pil).length);

  /* 再装入：先切到干支口径把盘面清掉，再回公历口径从库装入 */
  /* 清场判据用「结果卡收起」：切口径只把 #panCard 隐藏，不会清空 #classicText
   * （那是上一张盘的快照，留着无害）。拿文本去判会误报——第一版就这么写的。 */
  await page.evaluate(function () { document.getElementById('btnModeGz').click(); });
  await page.waitForTimeout(400);
  eq('切干支后结果卡收起（旧盘已作废）',
    await page.evaluate(function () {
      return document.getElementById('panCard').hidden;
    }), true);

  await page.evaluate(function () { document.getElementById('btnModeDate').click(); });
  await page.waitForTimeout(400);
  await page.click('#sideRail .tb-btn[data-k="lib"]');
  await page.waitForTimeout(500);
  await page.click('#btnLib');
  await page.waitForTimeout(1500);
  await page.evaluate(function () {
    const inLib = Array.from(document.querySelectorAll('#libList .lib-item'))
      .filter(function (e) { return e.innerText.indexOf('手摇公历用例') >= 0; })[0];
    if (inLib) {
      const b = inLib.querySelector('.lib-load[data-restore]');
      if (b) b.click();
    }
  });
  await page.waitForTimeout(1800);
  const mBack = await page.evaluate(function () {
    const ls = (document.getElementById('classicText') || {}).textContent.split('\n');
    return {
      solar: ls.filter(function (l) { return l.indexOf('阳历：') >= 0; })[0] || '',
      head: ls.filter(function (l) { return l.indexOf('干支：') >= 0; })[0] || ''
    };
  });
  ok('再装入后盘面公历还在（2026年11月30日 18:30）',
    /2026年11月30日 18:30/.test(mBack.solar), mBack.solar || '(空)');
  ok('再装入后四柱照旧（乙未日之外按手摇实际盘，只要求有干支行）',
    mBack.head.indexOf('干支：') >= 0, mBack.head);

  eq('全程无页面错误', errs.slice(0, 3), []);
  await b.close();

  console.log('\n截图导入：' + pass + ' 项通过' + (fail ? '，' + fail + ' 项失败' : ''));
  if (fail) process.exit(1);
})();
