/* 干支排盘 + 古籍卦例库的 UI 冒烟（无头浏览器，跑在 CI）
 *
 * 为什么要这一层：干支引擎有 58 项 node 单测，但「四个下拉有没有铺开」
 * 「点爻画真的换了阴阳」「装入排盘真的把盘送进结果页」只有真浏览器能验。
 * 本地模式靠 ?local=1 打开（core/local-api.js 的开关），与桌面壳同一条路径。
 */
const { chromium } = require('playwright-core');

const BASE = process.argv[2] || 'http://127.0.0.1:8931';
let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++; else { fail++; console.log('  ✗ ' + name + '  got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)); }
}
function ok(name, cond, extra) {
  if (cond) pass++; else { fail++; console.log('  ✗ ' + name + (extra === undefined ? '' : '  ' + extra)); }
}
function say(s) { console.log(s); }

async function launchBrowser() {
  const attempts = [
    { channel: 'msedge', headless: true },
    { channel: 'chrome', headless: true },
    { headless: true }
  ];
  let lastErr;
  for (const opt of attempts) {
    try { return await chromium.launch(opt); } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

(async () => {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

  await page.goto(BASE + '/index.html?local=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#btnRandom', { timeout: 20000 });
  /* app.js 初始化跑完才置位 window.__lyReady。慢机器上「等固定毫秒」会假失败
   * （2026-11-17 CI 上「结果区空态」「点数字卦没反应」两条就是这么挂的）。 */
  await page.waitForFunction('window.__lyReady === true', { timeout: 30000 });
  /* 初始化若在中间某步挂了，页面会留 __lyInitError（app.js 的 step() 写的）。
   * 这里直接把它打出来——否则只能看到「结果区空白」「按钮没反应」这类下游假象。 */
  const initErr = await page.evaluate(() => window.__lyInitError || null);
  if (initErr) {
    console.log('  ✗ 初始化失败于「' + initErr.step + '」：' + initErr.message);
    console.log('    ' + String(initErr.stack || '').split('\n').slice(0, 4).join('\n    '));
    fail++;
  } else {
    pass++;
  }

  /* ---------- A. 本地模式生效 ---------- */
  say('A. 本地接口层');
  ok('本地模式标记已置位', await page.evaluate(() => window.LY_LOCAL_MODE === true));
  await page.waitForTimeout(600);
  const models = await page.evaluate(async () => {
    const r = await fetch('/api/models');
    return r.json();
  });
  ok('/api/models 有返回且是本地实现', models && models.local === true, JSON.stringify(models).slice(0, 120));
  ok('未填 Key 时给告警文案', Array.isArray(models.warnings) && models.warnings.length === 1);
  ok('AI 接口设置卡片已挂载', await page.$('#localApiCard') !== null);
  ok('设置卡片有 3 个接口槽', (await page.$$('#localApiCard .local-api-row')).length === 3);

  /* ---------- A2. 右侧竖排导航 + 单页切换 ---------- */
  say('A2. 右侧导航');
  const tbLabels = await page.$$eval('#sideRail .tb-btn', e => e.map(x => x.textContent.trim()));
  eq('七个按钮（首页排盘在最上、中国农历在最下）', tbLabels,
    ['首页排盘', '古籍卦例', '个人卦例', '画板涂鸦', '模型试断', '接口设置', '中国农历']);
  eq('默认看首页', await page.$eval('#toolCard', e => e.hidden), true);
  eq('主页可见', await page.$eval('#mainView', e => e.hidden), false);

  await page.click('#sideRail .tb-btn[data-k="api"]');
  await page.waitForTimeout(350);
  eq('面板容器出现', await page.$eval('#toolCard', e => e.hidden), false);
  eq('主页收起（只显示相关页）', await page.$eval('#mainView', e => e.hidden), true);
  eq('只显示被点的那块',
    await page.$$eval('#toolBody .tb-pane', e => e.filter(x => !x.hidden).map(x => x.getAttribute('data-k'))), ['api']);
  ok('接口设置卡片已搬进面板', await page.$('#toolBody .tb-pane[data-k="api"] #localApiCard') !== null);

  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(350);
  eq('点首页排盘回主页', await page.$eval('#mainView', e => e.hidden), false);
  await page.waitForTimeout(300);
  const fit = await page.evaluate(function () {
    const tops = [].map.call(document.querySelectorAll('#timeCard .btn-row .btn'),
      function (b) { return Math.round(b.getBoundingClientRect().top); });
    return {
      scroll: document.documentElement.scrollHeight, view: window.innerHeight,
      rows: Array.from(new Set(tops)).length
    };
  });
  ok('首页一屏放得下（无竖向滚动条）', fit.scroll <= fit.view + 2, JSON.stringify(fit));
  eq('六颗起卦按钮排成一行', fit.rows, 1);
  eq('面板收起', await page.$eval('#toolCard', e => e.hidden), true);

  await page.click('#sideRail .tb-btn[data-k="ai"]');
  await page.waitForTimeout(300);
  eq('排盘前断卦面板给提示', await page.$eval('.tb-pane[data-k="ai"]', e => e.getAttribute('data-empty')), '1');

  // 断卦面板必须有「结果区」：空的 div 会让用户以为没有界面（王哥 11-12 反馈）
  ok('断卦面板有「断卦结果」标题', await page.$('.ai-result-head') !== null);
  // 用 textContent：此刻卡片是 display:none（未排盘），innerText 会返回空
  const aiEmpty = await page.$eval('#aiReply', e => e.textContent);
  ok('结果区有空态说明（不是空白）', /开始断卦/.test(aiEmpty) && aiEmpty.length > 20, aiEmpty.slice(0, 60));

  // 自建书籍/卦例的备份入口（存在 ly_guji_user_v1，换机必丢）
  await page.click('#sideRail .tb-btn[data-k="guji"]');
  await page.waitForTimeout(500);
  eq('备份按钮四个', await page.$$eval('.guji-backup button', e => e.map(x => x.textContent.trim())),
    ['导出自建', '导入自建', '清空自建', '导出整库']);
  ok('有隐藏的文件选择框', await page.$('#gujiUserFile') !== null);
  const cText = await page.$eval('#gujiUserCount', e => e.textContent);
  ok('计数把自建与内建分开写清楚', /自建/.test(cText) && /内置/.test(cText), cText);
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);

  /* ---------- A3. 数字卦 / 报数卦 / 时间卦 / 电脑卦 ---------- */
  say('A3. 四种起卦');
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);
  const modeBtns = await page.$$eval('#timeCard .btn-row .btn', e => e.map(x => x.textContent.trim()));
  eq('占时区六种口径', modeBtns, ['手动摇卦', '干支排盘', '数字卦', '报数卦', '时间卦', '电脑卦']);

  // 数字卦：7 与 11 → 上艮下离 = 山火贲，18 除 6 尽 → 6 爻动 → 之 地火明夷
  await page.click('#btnModeNum');
  await page.waitForTimeout(300);
  eq('数字卦卡出现', await page.$eval('#cast4Card', e => e.hidden), false);
  eq('摇卦卡收起', await page.$eval('#castCard', e => e.hidden), true);
  await page.fill('#c4a', '7');
  await page.fill('#c4b', '11');
  await page.click('#c4Go');
  await page.waitForTimeout(900);
  let c4 = await page.$eval('#c4Out', e => e.innerText);
  ok('数字卦算对上艮下离·6爻动', /上卦 艮/.test(c4) && /下卦 离/.test(c4) && /第 6 爻动/.test(c4), c4.replace(/\n/g, ' | '));
  ok('数字卦排出山火贲之地火明夷', /山火贲/.test(c4) && /地火明夷/.test(c4), c4.replace(/\n/g, ' | '));
  eq('数字卦出了盘面', await page.$eval('#panCard', e => e.hidden), false);

  // 报数卦：3 8 5 → 上离下坤 = 火地晋，5 爻动
  await page.click('#btnModeBao');
  await page.waitForTimeout(300);
  await page.fill('#c4nums', '3 8 5');
  await page.click('#c4Go');
  await page.waitForTimeout(900);
  c4 = await page.$eval('#c4Out', e => e.innerText);
  ok('报数卦算对上离下坤·5爻动', /上卦 离/.test(c4) && /下卦 坤/.test(c4) && /第 5 爻动/.test(c4), c4.replace(/\n/g, ' | '));

  // 时间卦：按此刻四柱地支
  await page.click('#btnModeTime');
  await page.waitForTimeout(300);
  const timeTip = await page.$eval('#c4Body .c4-tip', e => e.innerText);
  ok('时间卦给出四数算式', /年 \d+、月 \d+、日 \d+、时 \d+/.test(timeTip), timeTip.split('\n')[0]);
  await page.click('#c4Go');
  await page.waitForTimeout(900);
  ok('时间卦出了盘面', await page.$eval('#panCard', e => e.hidden) === false);
  const tOne = await page.$eval('#classicText', e => {
    const ls = (e.textContent || '').split('\n');
    return ls.find(l => /宫：/.test(l)) || ls[1] || '';
  });
  ok('时间卦的盘有宫名', /宫：/.test(tOne), tOne);

  // 电脑卦：随机，两次不同
  await page.click('#btnModeRand');
  await page.waitForTimeout(300);
  await page.click('#c4Go');
  await page.waitForTimeout(700);
  const r1 = await page.$eval('#classicText', e => (e.textContent || '').split('\n').find(l => /宫：/.test(l)) || '');
  await page.click('#c4Go');
  await page.waitForTimeout(700);
  const r2 = await page.$eval('#classicText', e => (e.textContent || '').split('\n').find(l => /宫：/.test(l)) || '');
  ok('电脑卦两次结果不同（真随机）', r1 !== r2, r1 + ' vs ' + r2);
  ok('电脑卦出了盘面', await page.$eval('#panCard', e => e.hidden) === false);

  // 回公历口径，后面的干支用例不受影响
  await page.click('#btnModeDate');
  await page.waitForTimeout(300);

  // 画板：canvas 就绪、能画一笔、撤销可用
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(500);
  eq('画板面板展开', await page.$eval('.tb-pane[data-k="board"]', e => e.hidden), false);
  const cvBox = await page.$eval('#bdCanvas', e => ({ w: e.width, h: e.height }));
  ok('canvas 已按容器定尺寸', cvBox.w > 300 && cvBox.h > 200, JSON.stringify(cvBox));
  eq('工具齐全（9 个）', await page.$$eval('#boardCard .bd-tool', e => e.map(x => x.textContent.trim())),
    ['鼠标', '画笔', '文字', '矩形', '圆形', '画线', '圆弧形', '箭头', '橡皮擦']);
  ok('有后退/前进', await page.$('#bdUndo') !== null && await page.$('#bdRedo') !== null);
  ok('有截屏批注按钮', await page.$('#bdShot') !== null);
  await page.click('#boardCard .bd-tool[data-tool="rect"]');
  await page.waitForTimeout(150);
  eq('切到矩形后按钮高亮', await page.$eval('#boardCard .bd-tool[data-tool="rect"]', e => e.classList.contains('on')), true);
  await page.click('#boardCard .bd-tool[data-tool="pen"]');
  await page.waitForTimeout(150);
  await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const r = cv.getBoundingClientRect();
    const opts = { bubbles: true, clientX: r.left + 40, clientY: r.top + 40, pointerId: 1 };
    cv.dispatchEvent(new PointerEvent('pointerdown', opts));
    cv.dispatchEvent(new PointerEvent('pointermove', Object.assign({}, opts, { clientX: r.left + 120, clientY: r.top + 90 })));
    cv.dispatchEvent(new PointerEvent('pointerup', opts));
  });
  await page.waitForTimeout(200);
  const inked = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('画笔在画布上留下笔迹', inked > 50, 'ink=' + inked);
  await page.click('#bdUndo');
  await page.waitForTimeout(200);
  const afterUndo = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('撤销清掉笔迹', afterUndo < inked, afterUndo + ' < ' + inked);
  await page.click('#bdRedo');
  await page.waitForTimeout(200);
  const afterRedo = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('前进把笔迹还原', afterRedo >= inked, afterRedo + ' >= ' + inked);

  /* 文本卦象：粘一段进来直接画（古籍版式/别处复制都行） */
  await page.fill('#bdPanText', '干支： 戌月  丁亥日\n艮宫：山天大畜 之 山火贲\n六神 伏 神 【本 卦】');
  await page.click('#bdDrawText');
  await page.waitForTimeout(400);
  const txtInk = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('文本卦象画到画布上', txtInk > 1000, 'ink=' + txtInk);

  /* 清空只清笔迹、卦象留着；重置才全清 */
  await page.click('#bdClear');
  await page.waitForTimeout(350);
  const clearedInk = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('清空后卦象仍在（只清笔迹）', clearedInk > 500, 'ink=' + clearedInk);
  await page.click('#bdReset');
  await page.waitForTimeout(350);
  const resetInk = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  eq('重置把画与卦象都清掉', resetInk, 0);
  eq('重置同时清空文本框', await page.$eval('#bdPanText', e => e.value), '');

  await page.click('#sideRail .tb-btn[data-k="home"]');   // 回首页再动主页面

  /* ---------- B. 干支排盘界面（本卦/变卦/占问 + 年月建日辰时辰） ---------- */
  say('B. 干支排盘界面');
  await page.click('#btnModeGz');
  await page.waitForTimeout(300);
  eq('干支卡片可见', await page.$eval('#gzCard', e => e.hidden), false);
  eq('摇卦卡片隐藏', await page.$eval('#castCard', e => e.hidden), true);
  eq('公历时间行隐藏', await page.$eval('#dateRow', e => e.hidden), true);

  const optCounts = await page.evaluate(() => ({
    ben: document.querySelectorAll('#gzBen option').length,        // 64 卦
    bian: document.querySelectorAll('#gzBian option').length,      // 65（含「无」）
    year: document.querySelectorAll('#gzYear option').length,      // 61（含「无」）
    month: document.querySelectorAll('#gzMonth option').length,    // 12
    day: document.querySelectorAll('#gzDay option').length,        // 60
    hour: document.querySelectorAll('#gzHour option').length       // 13（含「无」）
  }));
  eq('下拉选项数', optCounts, { ben: 64, bian: 65, year: 61, month: 12, day: 60, hour: 13 });
  eq('本卦默认乾为天', await page.$eval('#gzBen', e => e.value), '乾为天');
  eq('变卦默认为空（静卦）', await page.$eval('#gzBian', e => e.value), '');
  ok('有占问输入框', await page.$('#gzQuestion') !== null);
  ok('有按爻区', await page.$('#gzYao') !== null);
  ok('有右侧古籍版式预览', await page.$('#gzPreview') !== null);

  let tip = await page.$eval('#timeInfo', e => e.innerText);
  ok('摘要标出本卦与静卦', tip.indexOf('乾为天') >= 0 && tip.indexOf('静卦') >= 0, tip.replace(/\n/g, ' | '));
  ok('摘要给出旬空', tip.indexOf('旬空') >= 0);

  /* ---------- C. 按爻 / 卦名双向联动 ---------- */
  say('C. 按爻与卦名联动');
  eq('按爻六行', (await page.$$('#gzYao .gz-yrow')).length, 6);
  eq('每行一个「动」复选框', (await page.$$('#gzYao .gz-move')).length, 6);
  eq('默认全阳（每行一段爻画）',
    await page.$$eval('#gzYao .gz-ybar', e => e.map(x => x.querySelectorAll('i').length)),
    [1, 1, 1, 1, 1, 1]);

  /* 注意：每次改动都会重绘按爻网格，元素句柄随即失效——
     所以一律按索引重新取，不能缓存 ElementHandle（踩过一次）。 */
  async function clickBar(i) {
    await page.$$eval('#gzYao .gz-yrow', (rows, k) => rows[k].querySelector('.gz-ybar').click(), i);
    await page.waitForTimeout(300);
  }
  async function clickMove(i) {
    await page.$$eval('#gzYao .gz-yrow', (rows, k) => rows[k].querySelector('.gz-move').click(), i);
    await page.waitForTimeout(300);
  }

  // 点初爻爻画（DOM 顺序是上→初，索引 5 才是初爻）→ 变阴 → 本卦应为天风姤
  await clickBar(5);
  eq('点爻画后本卦跟变', await page.$eval('#gzBen', e => e.value), '天风姤');
  eq('未勾动时无变卦', await page.$eval('#gzBian', e => e.value), '');

  // 勾初爻「动」→ 变卦应为乾为天（初爻阴动化阳）
  await clickMove(5);
  eq('勾动后变卦跟变', await page.$eval('#gzBian', e => e.value), '乾为天');

  // 反向：从下拉改回静卦，按爻应回到全阳
  await page.selectOption('#gzBen', '乾为天');
  await page.selectOption('#gzBian', '');
  await page.waitForTimeout(300);
  eq('下拉改回后按爻回到全阳',
    await page.$$eval('#gzYao .gz-ybar', e => e.map(x => x.querySelectorAll('i').length)),
    [1, 1, 1, 1, 1, 1]);

  let tip2 = await page.$eval('#gzPreview', e => e.innerText);
  ok('右侧预览是古籍版式', tip2.indexOf('干支：') >= 0 && tip2.indexOf('六神') >= 0, tip2.split('\n')[0]);

  /* ---------- D. 开始排盘 → 结果页 ---------- */
  say('D. 开始排盘');
  // 固定成「丙午年 亥月 戊子日」（旬空午未）以便断言红色标记，不随跑的日期变
  await page.selectOption('#gzYear', '42');
  await page.selectOption('#gzMonth', '11');
  await page.selectOption('#gzDay', '24');
  // 选一张变卦，让盘里真有动爻（变爻列与红标才有东西可断言）
  await page.selectOption('#gzBian', '天风姤');
  await page.waitForTimeout(400);
  await page.click('#btnGzPaipan');
  await page.waitForSelector('#panCard:not([hidden])', { timeout: 8000 });
  eq('结果页可见', await page.$eval('#panCard', e => e.hidden), false);
  ok('复制按钮在（说明盘已渲染）', await page.$('#btnCopy') !== null);

  /* 默认版式：古籍版式展开、卦象表格收起、古籍版式排在表之前 */
  eq('古籍版式默认展开', await page.$eval('#classicBox', e => e.hidden), false);
  eq('卦象表格默认收起', await page.$eval('#panBody', e => e.hidden), true);
  eq('开关文案为「卦象表格」', (await page.$eval('#btnClassic', e => e.textContent)).trim(), '卦象表格');

  /* ---------- E3. 卦例库双击 → 还原成卦象 ---------- */
  say('E3. 卦例还原');
  // 自己造一条记录再还原，不依赖前面某步是否入过库（步骤间耦合过，踩过一次）
  const madeId = await page.evaluate(async function () {
    const payload = {
      id: null,
      datetime: '干支 亥月 戊子日',
      pillars: '亥月 戊子日',
      question: '冒烟卦例',
      hex: '乾为天 之 天风姤',
      tosses: [{ val: 9 }, { val: 1 }, { val: 1 }, { val: 1 }, { val: 1 }, { val: 1 }],
      panText: '',
      messages: {}
    };
    const r = await fetch('/api/records', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload)
    });
    const d = await r.json();
    return d && d.id;
  });
  ok('造了一条卦例', !!madeId, String(madeId));

  await page.$eval('#sideRail .tb-btn[data-k="lib"]', el => el.click());
  await page.waitForTimeout(400);
  await page.$eval('#btnLib', el => el.click());
  await page.waitForSelector('#libList .lib-item[data-id]', { timeout: 6000 }).catch(function () { });
  const libCount = await page.$$eval('#libList .lib-item[data-id]', e => e.length);
  ok('卦例库列出了记录', libCount > 0, 'count=' + libCount);

  if (libCount > 0) {
    // 先关掉结果卡，确认是「还原」把它重新打开
    await page.evaluate(function () {
      document.getElementById('panCard').hidden = true;
      document.getElementById('classicText').textContent = '';
    });
    await page.dblclick('#libList .lib-item[data-id]');
    await page.waitForTimeout(900);
    await page.click('#sideRail .tb-btn[data-k="home"]');   // 回首页才看得到结果卡
    await page.waitForTimeout(500);
    eq('双击后结果卡重新出现', await page.$eval('#panCard', e => e.hidden), false);
    const rsText = await page.$eval('#classicText', e => e.textContent);
    ok('还原出的盘面有干支', /干支：/.test(rsText), (rsText.split('\n')[0] || '').slice(0, 40));
    ok('还原出的是那条卦（乾为天 之 天风姤）', /乾为天/.test(rsText) && /天风姤/.test(rsText), rsText.split('\n')[1] || '');

    /* 「装入」按钮：单击即可，不依赖双击（WebView2 里双击事件不可靠；
       王哥实测双击没反应——入口必须有单击路径） */
    ok('每行有「装入」按钮', await page.$('#libList .lib-item[data-id] .lib-load') !== null);
    await page.click('#sideRail .tb-btn[data-k="lib"]');   // 回个人卦例面板再点
    await page.waitForTimeout(400);
    await page.evaluate(function () {
      document.getElementById('panCard').hidden = true;
      document.getElementById('classicText').textContent = '';
      const m = document.getElementById('libRestoreMsg'); if (m) m.textContent = '';
    });
    await page.click('#libList .lib-item[data-id] .lib-load');
    await page.waitForTimeout(900);
    // 页内回执条在面板里，先记下来再回首页
    const msg = await page.$eval('#libRestoreMsg', e => e.textContent).catch(() => '');
    await page.click('#sideRail .tb-btn[data-k="home"]');
    await page.waitForTimeout(500);
    eq('点「装入」结果卡出现', await page.$eval('#panCard', e => e.hidden), false);
    const btnText = await page.$eval('#classicText', e => e.textContent);
    ok('点「装入」也是那一卦', /乾为天/.test(btnText) && /天风姤/.test(btnText), (btnText.split('\n')[1] || ''));
    ok('页内给出还原回执（不再靠 alert）', /已还原/.test(msg), msg);
  }

  // 起卦区右侧的爻位堆叠：不能被字距/折行拆坏（原 letter-spacing:4px 会把 ━━━━━ 变虚线）
  // 用 computedStyle 而不是 getBoundingClientRect：后者在元素刚好被滚出视口/未布局时
  // 会给 0，量的是布局状态而不是样式本身，容易假失败。
  const slot = await page.$eval('#yaoStack .yao-slot', e => {
    const cs = getComputedStyle(e);
    return {
      ls: cs.letterSpacing, h: parseFloat(cs.height), ws: cs.whiteSpace,
      n: e.children.length, txt: (e.lastElementChild || {}).textContent || ''
    };
  });
  ok('爻位行高固定且不折行', slot.h >= 28 && slot.h <= 44, JSON.stringify(slot).slice(0, 120));
  ok('爻画无字距（不被拆成虚线）', slot.ls === 'normal' || parseFloat(slot.ls) === 0, slot.ls);
  eq('爻位行不换行', slot.ws, 'nowrap');
  eq('爻位行两个片段（名称＋爻画）', slot.n, 2);

  ok('古籍版式排在卦象表之前', await page.evaluate(function () {
    const a = document.getElementById('classicBox');
    const b = document.getElementById('panBody');
    return !!(a && b && (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING));
  }));

  /* 首行可能是「阳历：…」（手动摇卦自带占卦时刻），所以按内容找「干支：」
   * 那一行，不写死行号——手动摇卦加公历后这里正是最先被写死下标坑到的地方。 */
  const classic = await page.$eval('#classicText', e => e.textContent);
  const cLines = classic.split('\n');
  const findLine = (re, from) => cLines.slice(from || 0).findIndex(l => re.test(l));
  const iGz = findLine(/^干支：/);
  ok('古籍版式有干支行', iGz >= 0, (cLines[0] || '').slice(0, 40));
  ok('干支行在其后一行为宫名卦名', /宫：/.test(cLines[iGz + 1] || ''), cLines[iGz + 1]);
  ok('再下一行为四列表头', /六神　伏　　神/.test(cLines[iGz + 2] || ''), cLines[iGz + 2]);
  ok('古籍版式六爻齐全', cLines.length >= 9, 'lines=' + cLines.length);
  ok('古籍版式标出世应', /世|应/.test(classic));
  ok('古籍版式含旬空', /旬空/.test(classic));

  /* 变卦爻画：**动爻才变阴阳，静爻不变**。
   * 原来一律画成本爻的反面，乾为天四爻动变地泽临，初二两爻被印成阴（王哥 11-12 指出）。 */
  async function bianPolarity() {
    return page.evaluate(function () {
      const rows = document.getElementById('classicText').textContent.split('\n')
        .filter(function (l) { return /^(青龙|朱雀|勾陈|腾蛇|白虎|玄武)/.test(l.trim()); });
      return rows.map(function (ln) {
        const syms = ln.match(/━　━|━━━/g) || [];
        return {
          ben: syms[0], bian: syms[1],
          moving: /[○×]/.test(ln)
        };
      });
    });
  }
  let pol = await bianPolarity();
  eq('六爻行齐全', pol.length, 6);
  ok('静爻的变爻与本爻同阴阳（乾为天 之 天风姤：只初爻动）',
    pol.every(function (r) { return r.moving ? r.ben !== r.bian : r.ben === r.bian; })
      && pol.filter(function (r) { return r.moving; }).length === 1,
    JSON.stringify(pol));

  // 多爻动：乾为天 之 地泽临（三四五上动，初二应仍为阳）
  await page.selectOption('#gzBian', '地泽临');
  await page.waitForTimeout(250);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(700);
  pol = await bianPolarity();
  ok('多爻动时静爻仍不变（乾为天 之 地泽临）',
    pol.every(function (r) { return r.moving ? r.ben !== r.bian : r.ben === r.bian; })
      && pol.filter(function (r) { return r.moving; }).length === 4
      && pol[4].ben === '━━━' && pol[4].bian === '━━━'
      && pol[5].ben === '━━━' && pol[5].bian === '━━━',
    JSON.stringify(pol));

  // 复原成天风姤，后面 D2 的用例照旧
  await page.selectOption('#gzBian', '天风姤');
  await page.waitForTimeout(250);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(700);

  /* 切到卦象表格 */
  await page.click('#btnClassic');
  await page.waitForTimeout(350);
  eq('表格显示出来', await page.$eval('#panBody', e => e.hidden), false);
  eq('古籍版式收起', await page.$eval('#classicBox', e => e.hidden), true);
  eq('开关文案变「古籍版式」', (await page.$eval('#btnClassic', e => e.textContent)).trim(), '古籍版式');

  const gzMeta = await page.$eval('#panBody .gz-meta', e => e.innerText).catch(() => '');
  const gzTitle = await page.$eval('#panBody .gz-title', e => e.innerText).catch(() => '');
  ok('干支行以「干支：」开头', /^干支：/.test(gzMeta.trim()), gzMeta);
  ok('干支行含旬空', gzMeta.indexOf('旬空') >= 0);
  ok('宫名行形如「乾宫：乾为天」', /宫：/.test(gzTitle), gzTitle);

  // 变爻列：起出变卦后六爻全给，静爻用灰色（bian-static）与动爻（bian-move）区分
  const bianCells = await page.$$eval('#panBody table.pan tbody tr', rows => rows.map(function (r) {
    const c = r.querySelectorAll('td')[4];
    const sp = c.querySelector('span');
    return { text: c.textContent.trim(), cls: sp ? sp.className : '' };
  }));
  eq('变爻列六行都有内容', bianCells.filter(function (x) { return !!x.text; }).length, 6);
  ok('存在灰色静爻变爻', bianCells.some(function (x) { return x.cls === 'bian-static'; }),
    JSON.stringify(bianCells.map(function (x) { return x.cls; })));
  ok('存在动爻变爻', bianCells.some(function (x) { return x.cls === 'bian-move'; }));

  // 旬空（午未）/ 月破（冲月建）的干支标红
  const redMarks = await page.$$eval('#panBody .gzp-kong, #panBody .gzp-po', function (e) {
    return e.map(function (x) { return x.className + ':' + x.textContent; });
  });
  ok('旬空/月破干支标红', redMarks.length > 0, JSON.stringify(redMarks));

  await page.waitForTimeout(300);
  eq('排盘后断卦面板有内容', await page.$eval('.tb-pane[data-k="ai"]', e => e.getAttribute('data-empty')), '0');

  /* 再切回古籍版式 */
  await page.click('#btnClassic');
  await page.waitForTimeout(300);
  eq('可切回古籍版式', await page.$eval('#classicBox', e => e.hidden), false);
  eq('切回后表格再收起到', await page.$eval('#panBody', e => e.hidden), true);

  /* ---------- D2. 存入卦例库（按钮已挪到结果页） ---------- */
  say('D2. 存入卦例库');
  ok('存入按钮在结果页', await page.$('#panCard #btnSave') !== null);
  ok('断卦面板里不再有存入按钮', await page.$('#aiCard #btnSave') === null);
  // 断语随「存入卦例库」一起落库（排盘页下方那一栏）
  await page.fill('#duanText', '冒烟断语：存入卦例库时一起存');
  await page.waitForTimeout(200);
  await page.click('#btnSave');
  await page.waitForTimeout(1000);
  const saved = await page.evaluate(function () {
    const a = JSON.parse(localStorage.getItem('ly_records_v1') || '[]');
    return { n: a.length, hex: a[0] && a[0].hex, hasPan: !!(a[0] && a[0].panText), dt: a[0] && a[0].datetime,
      cons: a[0] && a[0].conclusion };
  });
  // 不锁死条数：E3 会先造一条记录做还原测试，顺序不保证
  ok('本机库有记录', saved.n >= 1, 'n=' + saved.n);
  ok('记录带卦名', !!saved.hex, JSON.stringify(saved).slice(0, 120));
  ok('记录带排盘文本', saved.hasPan);
  ok('干支盘的占时写干支', /干支/.test(saved.dt || ''), saved.dt);
  ok('按钮回执变「已入卦例库」', /已入卦例库/.test(await page.$eval('#btnSave', e => e.textContent)));
  eq('记录带断语', saved.cons, '冒烟断语：存入卦例库时一起存');

  /* ---------- D3. 画板载入卦象 ---------- */
  say('D3. 画板载入卦象');
  await page.click('#sideRail .tb-btn[data-k="board"]');
  await page.waitForTimeout(400);
  await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  });
  await page.click('#bdPan');
  await page.waitForTimeout(500);
  eq('画板也有断语栏且与排盘页同一份',
    await page.$eval('#bdDuan', e => e.value), '冒烟断语：存入卦例库时一起存');
  const panInk = await page.evaluate(function () {
    const cv = document.getElementById('bdCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i] !== 255 || d[i + 1] !== 253 || d[i + 2] !== 248) n++; }
    return n;
  });
  ok('「载入卦象」把盘面画到画布上', panInk > 2000, 'ink=' + panInk);

  /* ---------- E2. 公历口径也默认「古籍版式」+ 收起卦象表格 ---------- */
  say('E2. 公历口径的默认版式');
  await page.click('#sideRail .tb-btn[data-k="home"]');   // 回首页
  // 用程序化 click：模式按钮在卡片里，可能被滚动位置/浮层挡住导致真实点击落空
  await page.$eval('#btnModeDate', el => el.click());
  await page.waitForTimeout(400);
  eq('已切回公历模式（起卦卡可见）', await page.$eval('#castCard', e => e.hidden), false);
  ok('起卦区有占问框', await page.$('#castQuestion') !== null);
  await page.fill('#guaNameInput', '水火既济');
  await page.click('#btnByName');
  await page.waitForTimeout(1000);
  eq('公历口径也默认展开古籍版式', await page.$eval('#classicBox', e => e.hidden), false);
  eq('公历口径默认收起卦象表格', await page.$eval('#panBody', e => e.hidden), true);
  const dText = await page.$eval('#classicText', e => e.textContent);
  /* 手动摇卦口径现在自带「阳历：…」行，所以不能要求它必须在首行 */
  const dLines = dText.split('\n');
  const iGz2 = dLines.findIndex(l => /^干支：/.test(l));
  ok('公历口径古籍版式有干支行', iGz2 >= 0, (dLines[0] || '').slice(0, 40));
  const dSolar = dLines[0] || '';
  ok('公历口径盘面印出占卦公历（阳历：…）', /^阳历：(19|20)\d{2}年/.test(dSolar.trim()), dSolar);
  ok('公历口径的阳历行标明是「占卦时刻」', dSolar.indexOf('占卦时刻') >= 0, dSolar);
  ok('公历口径的行首顺序：阳历在干支之前', iGz2 > 0, '干支在第 ' + (iGz2 + 1) + ' 行');
  eq('开关文案为「卦象表格」', (await page.$eval('#btnClassic', e => e.textContent)).trim(), '卦象表格');

  /* ---------- E. 古籍卦例库 → 装入排盘 ---------- */
  say('E. 古籍卦例库');
  ok('古籍卡片已挂载', await page.$('#gujiCard') !== null);
  await page.click('#sideRail .tb-btn[data-k="guji"]');
  await page.waitForTimeout(600);
  eq('古籍面板已展开', await page.$eval('.tb-pane[data-k="guji"]', e => e.hidden), false);
  const bookCount = (await page.$$eval('#gujiBook option', e => e.length));
  if (bookCount < 12) {
    // 仓库不携带古籍数据（不入 GitHub），此时只断言「空库有可读提示」
    say('  · 本仓未携带古籍数据包，跳过书目与装入断言');
    const emptyTip = await page.$eval('#gujiList', e => e.innerText);
    ok('空库给可读提示', /没有古籍数据包|暂无书籍/.test(emptyTip), emptyTip.slice(0, 60));
    await browser.close();
    console.log('\n干支排盘 UI 冒烟：通过 ' + pass + '　失败 ' + fail);
    process.exit(fail ? 1 : 0);
  }
  ok('书籍数 ≥ 12', bookCount >= 12, 'got=' + bookCount);

  // 选「增删卜易 · 原文卦例」（只有卦名，需要反推动爻）
  await page.selectOption('#gujiBook', { label: '增删卜易 · 原文卦例（404 例）' }).catch(async () => {
    const opts = await page.$$eval('#gujiBook option', e => e.map(x => x.textContent));
    const hit = opts.find(t => t.indexOf('原文卦例') >= 0);
    if (hit) await page.selectOption('#gujiBook', { label: hit });
  });
  await page.waitForTimeout(1200);
  const items = await page.$$('#gujiList .guji-item');
  ok('卦例列表已渲染', items.length > 0, 'count=' + items.length);
  const firstMeta = await items[0].innerText();
  ok('条目显示干支与卦名', /月|日/.test(firstMeta), firstMeta.split('\n').slice(1).join(' ').slice(0, 80));
  /* 「装入后用本例的月建日辰」这句断言，期望值必须**从这条卦例本身取**。
   * 原来写死「午月 甲子日」——那是旧数据集（自录的增删卜易 404 例）首条的月日；
   * 换成本仓现在用的那套语料后首条变成了别的月日，断言就永远是红的
   * （2026-11-28 查：用 HEAD 版 app.js 复跑同样红，属历史遗留，非当日改动）。
   * 列表条目首段正是「酉月丁亥日」这种写法，正则取出来即可。 */
  const mMeta = firstMeta.match(/^\s*([子丑寅卯辰巳午未申酉戌亥])月\s*([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])日/);
  const wantMonth = mMeta ? mMeta[1] : '';
  const wantDay = mMeta ? mMeta[2] : '';

  await items[0].click();
  await page.waitForSelector('#gujiDetail:not([hidden])', { timeout: 5000 });
  const detail = await page.$eval('#gujiDetail', e => e.innerText);
  ok('详情有原文', detail.length > 20);
  const canLoad = await page.$eval('#btnGujiLoad', e => !e.disabled).catch(() => false);
  ok('装入排盘按钮可用（六爻已由卦名还原）', canLoad);

  await page.click('#btnGujiLoad');
  await page.waitForTimeout(800);
  await page.click('#sideRail .tb-btn[data-k="home"]');   // 装入后会自动回首页，显式点一次更稳
  await page.waitForTimeout(400);
  const afterLoad = await page.$eval('#gzPreview', e => e.innerText);
  ok('装入后干支页刷新出卦名', /宫：/.test(afterLoad), afterLoad.replace(/\n/g, ' | ').slice(0, 100));
  ok('装入后月建日辰用的是本例的（' + (wantMonth ? wantMonth + '月 ' + wantDay + '日' : '列表首条的月日') + '）',
    !!mMeta && afterLoad.indexOf(wantMonth + '月') >= 0 && afterLoad.indexOf(wantDay + '日') >= 0,
    afterLoad.split('\n')[0]);
  eq('装入后切到干支模式', await page.$eval('#gzCard', e => e.hidden), false);

  /* ---------- G2. 古籍卦例的公历（王哥 2026-11-28：有则显示，没有则不显示） ----------
   * 古籍原文多数只记「某月某日」干支，个别才写了占卦当天的公历。
   * 两个方向都要验：带了 solar 要印出来、没带绝不能凭空补一个。 */
  say('G2. 古籍卦例的公历');
  const solCase = await page.evaluate(function () {
    /* 直接调公开入口，避开翻页找一个恰好的条目（那本 215 例里只有 3 条写了公历） */
    window.__lyLoadGujiCase({
      monthZhi: '申', dayGZ: '丁丑', benGua: '地天泰', bianGua: '坎为水',
      question: '冒烟：古籍公历', conclusion: '冒烟断语：此为公历用例，断语需够长以免影响后续断言',
      solar: { y: 1979, m: 9, d: 7 }
    });
    return true;
  });
  await page.waitForTimeout(900);
  const solPan = await page.evaluate(function () {
    const lines = (document.getElementById('classicText') || {}).textContent.split('\n');
    return {
      solarLine: lines.filter(function (l) { return l.indexOf('阳历') >= 0; })[0] || '',
      timeInfo: (document.getElementById('timeInfo') || {}).textContent || ''
    };
  });
  ok('带公历的古籍卦例印出「阳历：1979年9月7日」',
    solPan.solarLine.indexOf('1979年9月7日') >= 0, solPan.solarLine || '(空)');
  /* 古籍只到日、不记时辰：绝不能印成「1979年9月7日 00:00」——
   * 那等于宣称子夜占的，是凭空多出来的精度。 */
  ok('只到日的不印假零点', solPan.solarLine.indexOf('00:00') < 0, solPan.solarLine);
  ok('占时卡片注明来源是原文（不是「自截图读入」）',
    solPan.timeInfo.indexOf('原文所记占卦日') >= 0 && solPan.timeInfo.indexOf('自截图读入') < 0,
    solPan.timeInfo.slice(0, 90));

  /* 反方向：不带 solar 的古籍卦例，盘面不许出现阳历那一行 */
  await page.evaluate(function () {
    window.__lyLoadGujiCase({
      monthZhi: '酉', dayGZ: '丁亥', benGua: '山地剥', bianGua: '风山渐',
      question: '冒烟：古籍无公历', conclusion: '冒烟断语：此为无公历的用例，盘面不该出现阳历那一行'
    });
  });
  await page.waitForTimeout(900);
  const noSolPan = await page.evaluate(function () {
    const t = (document.getElementById('classicText') || {}).textContent;
    return {
      hasSolar: t.indexOf('阳历') >= 0,
      timeInfo: (document.getElementById('timeInfo') || {}).textContent || ''
    };
  });
  eq('没有公历的古籍卦例，盘面不出现阳历那一行', noSolPan.hasSolar, false);
  eq('占时卡片也不出现阳历', noSolPan.timeInfo.indexOf('阳历') >= 0, false);

  /* ---------- H. 断语栏（凡排出卦象的界面都有；载入卦象也带出断语） ---------- */
  say('H. 断语栏');
  eq('结果页有断语栏', await page.$eval('#duanBox', e => e.hidden), false);
  const duanLoaded = await page.$eval('#duanText', e => e.value);
  ok('装入古籍后断语自动带出', duanLoaded.length > 10, 'len=' + duanLoaded.length);
  const duanSrc = await page.$eval('#duanSrc', e => e.textContent);
  ok('断语标明来源', /^来源：/.test(duanSrc), duanSrc.slice(0, 40));
  eq('干支排盘预览里是同一份断语', await page.$eval('#gzDuanText', e => e.value), duanLoaded);
  await page.$eval('#btnClassic', el => el.click());       // 切卦象表格
  await page.waitForTimeout(300);
  eq('切到卦象表格后断语栏还在', await page.$eval('#duanBox', e => e.hidden), false);
  await page.fill('#gzDuanText', '冒烟：在干支预览里改的断语');
  await page.waitForTimeout(200);
  eq('预览改动同步到结果页', await page.$eval('#duanText', e => e.value), '冒烟：在干支预览里改的断语');
  await page.$eval('#btnReset', el => el.click());
  await page.waitForTimeout(400);
  eq('重新起卦后断语栏收起', await page.$eval('#duanBox', e => e.hidden), true);
  eq('重新起卦后断语清空', await page.$eval('#duanText', e => e.value), '');

  // 旬空/月破在古籍版式里标色：造一张确定盘（戌月 丁亥日 乾为天 → 午旬空、辰月破）
  await page.click('#btnModeGz');
  await page.waitForTimeout(300);
  await page.selectOption('#gzMonth', '10');
  await page.selectOption('#gzDay', '23');
  await page.selectOption('#gzBen', '乾为天');
  await page.waitForTimeout(200);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(900);
  const marks = await page.evaluate(() => {
    const pre = document.getElementById('classicText');
    return {
      kong: Array.from(pre.querySelectorAll('.gzc-kong')).map(e => e.textContent),
      po: Array.from(pre.querySelectorAll('.gzc-po')).map(e => e.textContent),
      same: pre.textContent === window.__lyPanClassic()
    };
  });
  eq('古籍版式把旬空的干支标出', marks.kong, ['壬午']);
  eq('古籍版式把月破的干支标出', marks.po, ['甲辰']);
  ok('标色不改文本内容（对齐与复制不变）', marks.same);

  // 伏神：真伏（本卦缺亲）亮色、本宫首卦同位暗色、八纯卦不列；纯文本只留真伏
  await page.selectOption('#gzBen', '山地剥');   // 乾宫五世，缺兄弟 → 真伏兄弟申
  await page.waitForTimeout(200);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(800);
  const fu = await page.evaluate(() => {
    const pre = document.getElementById('classicText');
    return {
      real: pre.querySelectorAll('.gzc-fu').length,
      ref: pre.querySelectorAll('.gzc-fu-ref').length,
      plain: window.__lyPanClassic(),
      tableReal: document.querySelectorAll('#panBody .fu-real').length,
      tableRef: document.querySelectorAll('#panBody .fu-ref').length
    };
  });
  eq('剥卦真伏神只 1 个（兄弟申）', fu.real, 1);
  eq('剥卦首卦同位参照 5 个', fu.ref, 5);
  eq('表格同样标出（真伏 1＋参照 5）', [fu.tableReal, fu.tableRef], [1, 5]);
  ok('纯文本只有真伏、不含参照', fu.plain.indexOf('兄弟申') >= 0 && fu.plain.indexOf('父母戌') < 0,
    (fu.plain.split(String.fromCharCode(10))[3] || '').slice(0, 60));
  await page.selectOption('#gzBen', '乾为天');   // 八纯卦：六亲自足
  await page.waitForTimeout(200);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(700);
  eq('八纯卦不列伏神（真伏与参照都为 0）', await page.evaluate(() => [
    document.querySelectorAll('#classicText .gzc-fu, #classicText .gzc-fu-ref').length,
    document.querySelectorAll('#panBody .fu-real, #panBody .fu-ref').length
  ]), [0, 0]);

  /* ---------- I. 中国农历（右侧导航独立一页） ---------- */
  say('I. 中国农历');
  const railLabels = await page.$$eval('#sideRail .tb-btn', els => els.map(e => e.textContent.trim()));
  ok('导航里有「中国农历」', railLabels.indexOf('中国农历') >= 0, railLabels.join('/'));
  await page.click('#sideRail .tb-btn[data-k="lunar"]');
  await page.waitForTimeout(500);
  eq('农历页已展开', await page.$eval('.tb-pane[data-k="lunar"]', e => e.hidden), false);
  eq('农历卡片可见', await page.$eval('#lunarCard', e => e.hidden), false);
  eq('进页面就展开整月（无需再点开）', await page.$eval('#lunarBody', e => e.hidden), false);

  const lnToday = await page.$eval('#lnToday', e => e.innerText);
  ok('常驻行含公历与农历', /年\d+月\d+日 星期/.test(lnToday) && lnToday.indexOf('农历') >= 0, lnToday.slice(0, 60));
  ok('常驻行含四柱', /年 .+月 .+日/.test(lnToday), lnToday.slice(0, 80));

  const lnCells = await page.$$eval('#lnGrid td[data-d]', e => e.length);
  ok('本月天数在 28–31 之间', lnCells >= 28 && lnCells <= 31, 'cells=' + lnCells);
  eq('七列表头', await page.$$eval('#lnGrid th', e => e.length), 7);
  const lnStarts = await page.$$eval('#lnGrid .ln-start', e => e.map(x => x.textContent));
  ok('农历初一标出月名（红字）', lnStarts.length >= 1, JSON.stringify(lnStarts));
  eq('本月两个节气都落在格子里', (await page.$$eval('#lnGrid .ln-term', e => e.length)), 2);
  ok('节气行有名称与时刻', /月 \d+ 日 \d{2}:\d{2}/.test(await page.$eval('#lnTerms', e => e.innerText)),
    await page.$eval('#lnTerms', e => e.innerText));
  eq('今天高亮一格', await page.$$eval('#lnGrid td.today', e => e.length), 1);

  const has16 = await page.evaluate(() => !!document.querySelector('#lnGrid td[data-d="16"]'));
  if (has16) {
    await page.evaluate(() => document.querySelector('#lnGrid td[data-d="16"]').click());
    await page.waitForTimeout(300);
    /* 期望日期从**当前显示的年月**推出来，不许写死「11月16日」——
     * 这断言原来钉在 11 月，一到 12 月必然红（2026-12-04 实跑就红了一条）。
     * 网格里 td[data-d] 是当月日号，月份以 #lnTitle / 常驻行为准。 */
    const wantDay = await page.evaluate(() => {
      /* 从今天那一格反推年月：today 格子带 data-d，再读 #lnToday 里的公历年月 */
      const t = (document.getElementById('lnToday') || {}).innerText || '';
      const m = t.match(/(\d{4})年(\d+)月(\d+)日/);
      if (!m) return null;
      /* 点 16 号后，常驻行应显示同一个年月、日号为 16 */
      return { y: +m[1], mo: +m[2] };
    });
    const lnAfter = await page.$eval('#lnToday', e => e.innerText);
    const okDay = wantDay
      ? new RegExp(wantDay.mo + '月16日').test(lnAfter)
      : /月16日/.test(lnAfter);
    ok('点某天后常驻行换成该日', okDay, lnAfter);
    eq('该日格子被选中', await page.$$eval('#lnGrid td.on', e => e.length), 1);
  }

  const titleBefore = await page.$eval('#lnTitle', e => e.innerText);
  await page.click('#btnLunarNext');
  await page.waitForTimeout(300);
  ok('下月切换生效', (await page.$eval('#lnTitle', e => e.innerText)) !== titleBefore);
  await page.click('#btnLunarToday');
  await page.waitForTimeout(300);
  ok('回今天复位', (await page.$eval('#lnToday', e => e.innerText)).indexOf('农历') >= 0);

  // 字号滑条：只改卡片基准字号，格内三行一起放大
  ok('有字号滑条', await page.$('#lnFs') !== null);
  const fsBefore = await page.$eval('#lnGrid .ln-d', e => getComputedStyle(e).fontSize);
  await page.evaluate(() => {
    const r = document.getElementById('lnFs');
    r.value = '19';
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(250);
  const fsAfter = await page.$eval('#lnGrid .ln-d', e => getComputedStyle(e).fontSize);
  ok('滑条能放大字号', parseFloat(fsAfter) > parseFloat(fsBefore), fsBefore + ' → ' + fsAfter);
  eq('字号值回写到标签', await page.$eval('#lnFsVal', e => e.textContent), '19');
  eq('字号记在本机', await page.evaluate(() => localStorage.getItem('ly_lunar_font')), '19');

  // 回首页：农历卡不在主页里（它已搬成一页）
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);
  eq('首页不再内嵌农历卡', await page.evaluate(() => !!document.querySelector('#mainView #lunarCard')), false);

  /* ---------- J. 排盘字号（古籍版式 / 表格 / 断语 共用） ---------- */
  say('J. 排盘字号');
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);
  // H 段把口径切到了干支（起卦卡被藏起来），先切回公历，按卦名起卦才可用
  await page.$eval('#btnModeDate', el => el.click());
  await page.waitForTimeout(300);
  await page.fill('#guaNameInput', '水雷屯');
  await page.fill('#guaDongInput', '3');
  await page.click('#btnByName');
  await page.waitForTimeout(1000);
  ok('排盘卡片有字号滑条', await page.$('#panFs') !== null);
  const panTxtBefore = await page.$eval('#classicText', e => e.textContent);
  const pfBefore = await page.$eval('#classicText', e => parseFloat(getComputedStyle(e).fontSize));
  await page.evaluate(() => {
    const r = document.getElementById('panFs');
    r.value = '19';
    r.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(250);
  const pfAfter = await page.$eval('#classicText', e => parseFloat(getComputedStyle(e).fontSize));
  ok('滑条放大古籍版式字号', pfAfter > pfBefore, pfBefore + ' → ' + pfAfter);
  const tblFs = await page.$eval('table.pan', e => parseFloat(getComputedStyle(e).fontSize));
  ok('卦象表格跟着放大', tblFs >= pfAfter, 'table=' + tblFs + ' classic=' + pfAfter);
  eq('改字号不改版式文本（复制/对齐仍一致）', await page.$eval('#classicText', e => e.textContent), panTxtBefore);
  eq('字号记在本机', await page.evaluate(() => localStorage.getItem('ly_pan_font')), '19');

  /* ---------- K. 神煞开关 ---------- */
  say('K. 神煞开关');
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);
  await page.$eval('#btnModeDate', el => el.click());
  await page.waitForTimeout(300);
  await page.fill('#guaNameInput', '雷水解');
  await page.fill('#guaDongInput', '2,4');
  await page.click('#btnByName');
  await page.waitForTimeout(1000);

  // 造一张与实拍盘同口径的盘：丙午年 己亥月 乙未日
  await page.click('#btnModeGz');
  await page.waitForTimeout(400);
  const gzPick = async (id, label) => {
    const v = await page.evaluate(({ id, label }) => {
      const o = Array.from(document.getElementById(id).options).find(x => x.text.indexOf(label) >= 0);
      return o ? o.value : null;
    }, { id, label });
    if (v != null) await page.evaluate(({ id, v }) => {
      const el = document.getElementById(id);
      el.value = v;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, { id, v });
  };
  await gzPick('gzYear', '丙午');
  await gzPick('gzMonth', '亥');
  await gzPick('gzDay', '乙未');
  await gzPick('gzHour', '申');
  await page.selectOption('#gzBen', '雷水解');
  await page.waitForTimeout(300);
  // #gzYao 是上→初渲染：二爻=索引4、四爻=索引2
  await page.evaluate(() => {
    document.querySelectorAll('#gzYao .gz-move').forEach((el, i) => {
      if (i === 4 || i === 2) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
    });
  });
  await page.waitForTimeout(300);
  await page.click('#btnGzPaipan');
  await page.waitForTimeout(1000);

  ok('卦象卡有神煞开关', await page.$('#panShensha') !== null);
  // 先确保是关的（上一条用例可能留了开着的状态）
  await page.evaluate(() => {
    const c = document.getElementById('panShensha');
    c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  eq('默认关：古籍版式里没有神煞行', await page.evaluate(() =>
    document.getElementById('classicText').textContent.indexOf('神煞') >= 0), false);
  eq('默认关：表格里没有神煞块', await page.evaluate(() =>
    !!document.querySelector('#panBody .pan-ss-box')), false);

  /* 关着时候的文本必须先记下来：打开再关掉要一字不差地复原——
   * 这是「神煞不影响盘面」的硬证据，也是古籍回归基线不被污染的前提。 */
  const baseText = await page.$eval('#classicText', e => e.textContent);

  await page.evaluate(() => {
    const c = document.getElementById('panShensha');
    c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(500);
  const ssOn = await page.evaluate(() => {
    /* 神煞是多行（每行四项），从「神煞：」那行起把后续以全角缩进开头的行也算上，
     * 否则只拿到第一行的四项（贵人/天医/谋星都在后面的行里——第一版就这么漏的）。 */
    const lines = document.getElementById('classicText').textContent.split('\n');
    const start = lines.findIndex(l => l.indexOf('神煞') >= 0);
    const block = [];
    for (let i = start; i >= 0 && i < lines.length; i++) {
      if (i > start && !/^\u3000/.test(lines[i])) break;
      block.push(lines[i].trim());
    }
    return {
      row: block.join(''),
      box: (document.querySelector('#panBody .pan-ss-box') || {}).innerText || '',
      hits: document.querySelectorAll('#panBody .pan-ss-box .ss-hit').length
    };
  });
  ok('打开后有神煞行', ssOn.row.length > 10, ssOn.row.slice(0, 40));
  ok('神煞含卦身（雷水解→丑）', ssOn.row.indexOf('卦身-丑') >= 0, ssOn.row.slice(0, 30));
  ok('神煞含贵人子申', ssOn.row.indexOf('贵人-子申') >= 0);
  ok('神煞含天医戌', ssOn.row.indexOf('天医-戌') >= 0);
  ok('神煞含谋星丑', ssOn.row.indexOf('谋星-丑') >= 0);
  ok('表格里也出神煞块', ssOn.box.indexOf('神煞') >= 0, ssOn.box.slice(0, 40));
  ok('命中的地支被标红（ss-hit）', ssOn.hits > 0, 'hits=' + ssOn.hits);

  await page.evaluate(() => {
    const c = document.getElementById('panShensha');
    c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(400);
  eq('关掉后文本一字不差地复原', await page.$eval('#classicText', e => e.textContent), baseText);
  eq('关掉后开关值记在本机', await page.evaluate(() => localStorage.getItem('ly_pan_shensha')), '0');

  /* ---------- L. 卦例库分类标签 ---------- */
  say('L. 卦例库分类');
  await page.click('#sideRail .tb-btn[data-k="lib"]');
  await page.waitForTimeout(400);
  await page.click('#btnLib');
  await page.waitForTimeout(1200);

  ok('列表上方有分类标签行', await page.$('#libCats') !== null);
  const chipLabels = await page.$$eval('#libCats .lib-cat', e => e.map(x => x.getAttribute('data-cat') === '' ? 'ALL' : (x.getAttribute('data-cat-add') ? 'ADD' : x.getAttribute('data-cat'))));
  ok('有「全部」与预设分类', chipLabels[0] === 'ALL' && chipLabels.indexOf('财运') >= 0 && chipLabels.indexOf('婚姻') >= 0,
    chipLabels.slice(0, 6).join('/'));
  ok('末尾有「新建」入口', chipLabels.indexOf('ADD') >= 0);

  // 库里至少有一条（D2 段存过一条）；点开它
  const libRows = await page.$$eval('#libList .lib-item', e => e.length);
  ok('列表有条目', libRows >= 1, 'count=' + libRows);
  /* 记住要点开的那条的 id：断言按 id 查，不靠「列表第一条」的位置
   * （库里已有别的用例造过的记录，谁在最前不保证）。 */
  const libId = await page.$eval('#libList .lib-item', e => e.getAttribute('data-id'));
  await page.evaluate(() => document.querySelector('#libList .lib-item').click());
  await page.waitForTimeout(1200);

  ok('详情有「所测之事」输入框', await page.$('#libQ') !== null);
  ok('详情有「分类」输入框', await page.$('#libCat') !== null);
  ok('分类是可选可输的（datalist）', await page.$('#libCatList') !== null);
  ok('详情有保存按钮', await page.$('#btnLibMetaSave') !== null);

  // 补填占问 + 分类，保存
  await page.fill('#libQ', '冒烟补填所测之事');
  await page.fill('#libCat', '财运');
  await page.evaluate(() => document.getElementById('btnLibMetaSave').click());
  await page.waitForTimeout(1200);
  eq('保存回执', await page.$eval('#libMetaMsg', e => e.textContent), '已保存');

  const afterSave = await page.evaluate((id) => {
    /* 浏览器模式没有桌面壳，本地接口层把记录写进 localStorage（键 ly_records_v1），
     * 不是文件——第一版照抄别的探针用了 __mockFiles，直接炸。 */
    const a = JSON.parse(localStorage.getItem('ly_records_v1') || '[]');
    const me = a.filter(function (r) { return r.id === id; })[0] || {};
    return {
      q: me.question,
      c: me.category,
      tag: (document.querySelector('#libList .lib-tag') || {}).textContent || '',
      chip: Array.from(document.querySelectorAll('#libCats .lib-cat'))
        .map(e => [e.getAttribute('data-cat'), e.textContent.trim()])
        .filter(x => x[0] === '财运')[0],
      listText: (document.querySelector('#libList .lib-item') || {}).innerText || ''
    };
  }, libId);
  eq('记录里的占问已写入', afterSave.q, '冒烟补填所测之事');
  eq('记录里的分类已写入', afterSave.c, '财运');
  ok('列表项出现分类徽标', afterSave.tag === '财运', afterSave.tag);
  ok('列表项文字跟着换了占问', afterSave.listText.indexOf('冒烟补填所测之事') >= 0, afterSave.listText.replace(/\n/g, ' | ').slice(0, 60));
  ok('分类标签计数变成 1', afterSave.chip && afterSave.chip[1].indexOf('1') >= 0, JSON.stringify(afterSave.chip));

  // 点「财运」筛选 → 只剩这一类；再点回全部
  await page.evaluate(() => {
    const c = Array.from(document.querySelectorAll('#libCats .lib-cat')).find(x => x.getAttribute('data-cat') === '财运');
    c.click();
  });
  await page.waitForTimeout(400);
  eq('筛选后该类高亮', await page.evaluate(() => {
    const on = document.querySelector('#libCats .lib-cat.on');
    return on ? on.getAttribute('data-cat') : null;
  }), '财运');
  ok('筛选后列表只剩该类', await page.evaluate(() => {
    const items = Array.from(document.querySelectorAll('#libList .lib-item'));
    return items.length >= 1 && items.every(x => x.innerText.indexOf('财运') >= 0);
  }));
  await page.evaluate(() => {
    const c = Array.from(document.querySelectorAll('#libCats .lib-cat')).find(x => x.getAttribute('data-cat') === '财运');
    c.click();
  });
  await page.waitForTimeout(400);
  eq('再点一次回到全部', await page.evaluate(() => {
    const on = document.querySelector('#libCats .lib-cat.on');
    return on ? on.getAttribute('data-cat') : null;
  }), '');

  /* 自建分类：prompt 里填个名字 */
  page.once('dialog', async d => { await d.accept('求子'); });
  await page.evaluate(() => document.querySelector('#libCats [data-cat-add]').click());
  await page.waitForTimeout(600);
  ok('自建分类出现在标签行', await page.evaluate(() => {
    return Array.from(document.querySelectorAll('#libCats .lib-cat')).some(x => x.getAttribute('data-cat') === '求子');
  }));
  eq('自建分类记在本机', await page.evaluate(() => localStorage.getItem('ly_lib_cats')), '["求子"]');

  /* ---------- L2. 批量整理与就地改分类 ---------- */
  say('L2. 批量整理');
  // 先造第二条，才能验批量
  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);
  /* K 段把口径切到了干支，起卦卡是收起的；先切回公历才能用「按卦名排」 */
  await page.$eval('#btnModeDate', el => el.click());
  await page.waitForTimeout(300);
  await page.fill('#guaNameInput', '乾为天');
  await page.fill('#guaDongInput', '');
  await page.click('#btnByName');
  await page.waitForTimeout(900);
  await page.fill('#castQuestion', '批量测试一');
  await page.click('#btnSave');
  await page.waitForTimeout(1200);

  await page.click('#sideRail .tb-btn[data-k="lib"]');
  await page.waitForTimeout(300);
  await page.click('#btnLib');
  await page.waitForTimeout(1200);

  /* 批量归类的断言需要库里至少两条。前面几段各存过一条，但顺序不保证，
   * 所以这里直接看实际条数，不够就不做后面的断言（不硬凑数据、也不假通过）。 */
  const libN = await page.$$eval('#libList .lib-item', e => e.length);
  ok('库里至少两条（够验批量）', libN >= 2, 'n=' + libN);

  ok('分类条有「整理」开关', await page.$('#libCats [data-pick-mode]') !== null);
  eq('平时不显示勾选框', await page.$$eval('#libList .lib-pick', e => e.length), 0);

  await page.evaluate(() => document.querySelector('#libCats [data-pick-mode]').click());
  await page.waitForTimeout(400);
  ok('整理模式下出现勾选框', (await page.$$eval('#libList .lib-pick', e => e.length)) >= 2);

  const beforeBulk = await page.evaluate(() => JSON.parse(localStorage.getItem('ly_records_v1') || '[]').length);
  // 勾两条
  await page.evaluate(() => {
    const boxes = document.querySelectorAll('#libList .lib-pick');
    [0, 1].forEach(i => { if (boxes[i]) { boxes[i].checked = true; boxes[i].dispatchEvent(new Event('click', { bubbles: true })); } });
  });
  await page.waitForTimeout(300);
  ok('勾选后显示已选条数', /已选 2 条/.test(await page.$eval('#libBulkN', e => e.textContent)),
    await page.$eval('#libBulkN', e => e.textContent));

  await page.selectOption('#libBulkCat', '财运');
  page.once('dialog', async d => { await d.accept(); });
  await page.evaluate(() => document.getElementById('libBulkApply').click());
  await page.waitForTimeout(2200);
  const bulkRes = await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('ly_records_v1') || '[]');
    return {
      n: a.length,
      cats: a.map(r => r.category).filter(Boolean),
      msg: (document.getElementById('libBulkMsg') || {}).textContent,
      bulkHidden: document.getElementById('libBulk').hidden
    };
  });
  eq('批量归类不新增记录', bulkRes.n, beforeBulk);
  eq('两条都归到了「财运」', bulkRes.cats.filter(c => c === '财运').length, 2);
  ok('回执说明归了几条', /已把 2 条/.test(bulkRes.msg), bulkRes.msg);
  ok('归完退出整理模式', bulkRes.bulkHidden);

  // 就地改分类：点徽标弹浮层
  await page.evaluate(() => document.querySelector('#libList .lib-tag').click());
  await page.waitForTimeout(400);
  ok('点徽标弹出分类浮层', await page.$('.lib-tag-pop') !== null);
  const popItems = await page.$$eval('.lib-tag-pop [data-set-cat]', e => e.map(x => x.textContent.trim()));
  ok('浮层里有可选分类', popItems.indexOf('财运') >= 0 && popItems.indexOf('＋新建') >= 0, popItems.slice(0, 6).join('/'));

  // 选一个改掉
  page.once('dialog', async d => { await d.accept(); });
  await page.evaluate(() => {
    const c = Array.from(document.querySelectorAll('.lib-tag-pop [data-set-cat]')).find(x => x.getAttribute('data-set-cat') === '失物');
    if (c) c.click();
  });
  await page.waitForTimeout(1000);
  const afterTag = await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('ly_records_v1') || '[]');
    return { cats: a.map(r => r.category), popGone: !document.querySelector('.lib-tag-pop') };
  });
  ok('就地改分类生效', afterTag.cats.indexOf('失物') >= 0, JSON.stringify(afterTag.cats));
  ok('选完浮层自动关掉', afterTag.popGone);

  await page.click('#sideRail .tb-btn[data-k="home"]');
  await page.waitForTimeout(300);

  /* ---------- F. 古籍全文阅读 ---------- */
  say('F. 古籍全文');
  const textOpts = await page.$$eval('#gujiBook option', e => e.map(x => x.textContent));
  const textBook = textOpts.find(t => t.indexOf('原文') >= 0 && t.indexOf('章') >= 0);
  ok('存在全文类书籍', !!textBook, textOpts.join(' / ').slice(0, 160));
  if (textBook) {
    await page.click('#sideRail .tb-btn[data-k="guji"]');   // 回古籍面板
    await page.waitForTimeout(400);
    await page.selectOption('#gujiBook', { label: textBook });
    await page.waitForTimeout(1500);
    const chs = await page.$$('#gujiList .guji-item');
    ok('章节列表已渲染', chs.length > 0, 'count=' + chs.length);
    // 有的书首章是「序」或空章，逐章找到第一篇有正文的再断言
    let got = '';
    for (let i = 0; i < Math.min(6, chs.length); i++) {
      await chs[i].click();
      await page.waitForSelector('#gujiDetail .guji-text', { timeout: 5000 });
      const t = await page.$eval('#gujiDetail .guji-text', e => e.innerText);
      if (t.length > 50) { got = t; break; }
    }
    ok('章节正文非空', got.length > 50, 'len=' + got.length);

    // 字号：可调、持久化到 localStorage
    const fs0 = await page.$eval('#gujiDetail .guji-text', e => parseFloat(getComputedStyle(e).fontSize));
    await page.click('#gujiDetail .guji-fs[data-fs="1"]');
    await page.waitForTimeout(200);
    await page.click('#gujiDetail .guji-fs[data-fs="1"]');
    await page.waitForTimeout(200);
    const fs1 = await page.$eval('#gujiDetail .guji-text', e => parseFloat(getComputedStyle(e).fontSize));
    ok('A＋ 放大正文', fs1 > fs0, fs0 + ' → ' + fs1);
    eq('字号写入本机', await page.evaluate(() => localStorage.getItem('ly_reader_font')),
      String(Math.round(fs1)));

    // 全页面阅读
    await page.click('#btnGujiFull');
    await page.waitForSelector('#readerOverlay', { timeout: 5000 });
    ok('全页面阅读已打开', await page.$('#readerOverlay') !== null);
    const rdLen = await page.$eval('#readerOverlay .rd-text', e => e.innerText.length);
    ok('浮层里有正文', rdLen > 50, 'len=' + rdLen);
    await page.click('#readerOverlay .rd-fs-btn[data-fs="-1"]');
    await page.waitForTimeout(200);
    const rdFs = await page.$eval('#readerOverlay .rd-text', e => parseFloat(getComputedStyle(e).fontSize));
    ok('浮层内也能改字号', rdFs < fs1, fs1 + ' → ' + rdFs);
    // 目录：默认展开、有章节、点章节能换正文
    eq('目录默认展开', await page.$eval('#readerOverlay #rdToc', e => e.hidden), false);
    const tocN = await page.$$eval('#readerOverlay .rd-toc-item', e => e.length);
    ok('目录里有章节', tocN > 1, 'toc=' + tocN);
    const firstTitle = await page.$eval('#readerOverlay .rd-title', e => e.textContent);
    await page.$eval('#readerOverlay .rd-toc-item:nth-child(5)', el => el.click());
    await page.waitForTimeout(400);
    const secondTitle = await page.$eval('#readerOverlay .rd-title', e => e.textContent);
    ok('点目录换章', secondTitle !== firstTitle, firstTitle + ' → ' + secondTitle);
    ok('阅读器有「干支排盘」按钮', await page.$('#readerOverlay #rdGz') !== null);
    await page.click('#readerOverlay #rdTocBtn');
    await page.waitForTimeout(250);
    eq('目录可收起', await page.$eval('#readerOverlay #rdToc', e => e.hidden), true);
    await page.click('#readerOverlay .rd-close');
    await page.waitForTimeout(300);
    ok('关闭后浮层消失', await page.$('#readerOverlay') === null);
  }

  /* ---------- G. 无脚本错误 ---------- */
  say('G. 控制台');
  // 本地模式下 fetch('/api/...') 全被接管，不应有报错
  const real = errs.filter(e => e.indexOf('favicon') < 0);
  ok('无 JS 报错', real.length === 0, real.slice(0, 3).join(' | '));

  await browser.close();
  console.log('\n干支排盘 UI 冒烟：通过 ' + pass + '　失败 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(function (e) {
  console.error('SCRIPT FAIL:', e && e.message);
  process.exit(1);
});
