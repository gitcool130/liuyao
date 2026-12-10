/* 六爻排盘 UI (app.js) 依赖 core.js（浏览器中挂于 window.LY） */
(function () {
  const C = window.LY;
  const LY = window.LY;   // 别名：截图导入用 LY.ocrPaipan（与 C 同一个对象）

  // 核心脚本加载守卫（core/*.js 依次挂载 window.LY）：
  // 任一核心文件 404/被缓存或插件拦截时，旧版会在 renderTime() 处抛
  // 「C.fourPillars is not a function」并让整页交互全部失效且无任何提示。
  if (!C || typeof C.fourPillars !== 'function' || typeof C.paipan !== 'function' || typeof C.analyze !== 'function') {
    const box = document.createElement('div');
    box.style.cssText = 'margin:16px;padding:16px;line-height:1.8;border:1px solid #b22c2c;border-radius:8px;background:#fff8f6;color:#3a2b22;font-size:14px';
    box.innerHTML = '<b>排盘内核未能加载</b><br>' +
      '核心脚本（core/*.js）没有就绪，页面无法排盘。请先强制刷新（Ctrl+F5 / Cmd+Shift+R）。<br>' +
      '若仍失败：可能是浏览器插件或 CDN 缓存拦截了 core/ 下的脚本。';
    document.body.insertBefore(box, document.body.firstChild);
    return;
  }

  const $ = function (s) { return document.querySelector(s); };

  // 上层契约层（sensitive / domain-methods / fact-audit）可用性探测。
  // 这三个文件排在 analyze.js 之后加载；旧缓存页面可能只加载到 analyze.js，
  // 此时不应整页失效——降级为「关闭新增能力」，排盘主流程照旧可用。
  const HAS_ABSORB = !!(C.classifySensitive && C.domainBlock && C.auditFactClaims);
  // coverage-audit 是后加的第四块，旧缓存页面可能没有它：
  // 缺了就只跑盘面对撞，不让整块校对能力失效。
  const HAS_COVER = !!(C.auditCoverage && C.coverageText);
  // question-shape 是后加的第五块（多选一问法检测与改写建议），
  // 同样按「缺了就降级关闭」处理，不影响断卦主流程。
  const HAS_SHAPE = typeof C.questionShape === 'function';
  // 应期域层（core/yingqi-window.js）：把扁平应期线索换算成区间＋置信度。
  const HAS_WINDOW = typeof C.yingqiWindow === 'function';
  // 链接层（core/share.js）：盘面种子的序列化/反序列化（只存种子，不存断语）。
  const HAS_SHARE = typeof C.encodeCast === 'function' && typeof C.decodeCast === 'function';
  if (!HAS_WINDOW) {
    console.warn('[liuyao] core/yingqi-window.js 未加载，应期区间与置信度已降级关闭（仅保留线索陈述）。');
  }
  if (!HAS_SHARE) {
    console.warn('[liuyao] core/share.js 未加载，分享链接与按链接还原盘面已降级关闭。');
  }
  if (!HAS_ABSORB) {
    console.warn('[liuyao] core/sensitive.js / domain-methods.js / fact-audit.js 未加载，' +
      '敏感分流、分析方法注入与断后事实审计已降级关闭。');
  }
  if (!HAS_SHAPE) {
    console.warn('[liuyao] core/question-shape.js 未加载，多选一问法检测已降级关闭。');
  }
  // 前提预检层（core/premise.js）：五类通用前提 + 缺项分级 + 应期同域。
  // 与 question-shape 同一降级策略——缺了只关闭本层能力，断卦主流程照旧。
  const HAS_PREMISE = !!(C.premise && typeof C.premiseBlock === 'function');
  if (!HAS_PREMISE) {
    console.warn('[liuyao] core/premise.js 未加载，前提预检与应期同域校验已降级关闭。');
  }

  const LINE_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];
  const TOSS_MEAN = {
    1: { name: '单', sym: '━━━━━', desc: '少阳 · 静' },
    0: { name: '拆', sym: '━━　━━', desc: '少阴 · 静' },
    9: { name: '重', sym: '━━━━━ ○', desc: '老阳 · 发动' },
    6: { name: '交', sym: '━━　━━ ✕', desc: '老阴 · 发动' }
  };

  // 手动录入标记：初始三背不可直接当作「已定结果」展示（未点任何东西即显示「重·老阳·发动」会误导）
  let manualTouched = false;

  // 占时口径固定为北京时间（UTC+8），与 core/data-jieqi.js 的节气时刻表同源。
  // 旧版直接用 new Date()：本机时区不是 UTC+8 时，同一瞬间会排出不同的年月柱
  // （实测同一 UTC 时刻，上海得「丙午年庚寅月」，纽约得「乙巳年己丑月」）。
  // 返回的 Date 在「本机 getters」上恰好呈现北京墙上时间——四柱计算、#dtInput、
  // fmtDT 读的是同一组 getters，因此三者天然同源，core 无需改动。
  // 补录模式输入的字符串按「北京墙上时间」解释（new Date('...') 在任意时区下
  // 本机 getters 都等于用户输入值），与现场模式口径一致。
  //
  // ⚠ 夏令时例外：实行 DST 的时区在春令切换日会把 02:00–02:59 归一化成 03:xx，
  //   此时「本机 getters 呈现北京墙上时间」不成立（实测 America/New_York
  //   2026-03-08 02:30 得 03:30），时柱会错一位。故把真实墙上分量钉在 __wall 上，
  //   由 fourPillars 与显示层优先读取；克隆 Date 时须一并复制（见 cloneDate）。
  const WALL = '__wall';
  function beijingNow() {
    const b = new Date(Date.now() + 8 * 3600 * 1000);
    const wall = {
      y: b.getUTCFullYear(), m: b.getUTCMonth() + 1, d: b.getUTCDate(),
      h: b.getUTCHours(), min: b.getUTCMinutes()
    };
    const dt = new Date(wall.y, wall.m - 1, wall.d, wall.h, wall.min, b.getUTCSeconds());
    dt[WALL] = wall;
    return dt;
  }
  // 墙上时间分量：有 __wall 用 __wall，否则退回本机 getters（补录输入、测试传入的普通 Date）
  function wallOf(dt) {
    const w = dt && dt[WALL];
    if (w) return { y: w.y, m: w.m, d: w.d, h: w.h, min: w.min };
    return { y: dt.getFullYear(), m: dt.getMonth() + 1, d: dt.getDate(), h: dt.getHours(), min: dt.getMinutes() };
  }
  // 克隆 Date 时保留 __wall：lockedDate 往返恢复用的就是 new Date(t)，
  // 不复制锚点会让锁定的时刻在 DST 跳变窗口内退回错值。
  function cloneDate(dt) {
    const c = new Date(dt.getTime());
    if (dt && dt[WALL]) c[WALL] = dt[WALL];
    return c;
  }

  let selectedDate = beijingNow();
  let records = [];            // 已定之爻 {coins, backs, val, mode}
  let curCoins = ['背', '背', '背'];
  let pan = null;
  let lastBullets = [];
  let lastAnalysis = null;
  // 自定义且关键词推不出用神时，用户在 #useYong 里手动指定的六亲（空串＝未指定）
  let lastManualYong = '';
  // 粗判走向的展示文案：renderAnalysis（粗判标题）与卦例库「判据对照」共用，不新造口径词
  const TREND_LABEL = { '吉': '趋吉', '凶': '趋凶', '平': '持平', '待审': '待审' };

  // ---------- 盲摆状态机（M5/M6/M8） ----------
  // pendingToss: null | { coins, val, mode: 'blind' }
  //   blind：点[摇卦]后爻值已由 crypto 熵源内定，UI 不显示字/背，点[落爻]才揭晓记入
  //   manual：用户自行翻铜钱后直接落爻（后果自负）
  let pendingToss = null;
  // revealed: null | { coins, val } —— 盲摆落爻后的揭晓态：
  //   铜钱展示本次摇出的真实字/背，只读不可翻，直到下一次[摇卦]/[撤销]/[重置]才清除。
  //   （此前落爻后直接重置回「背背背」，用户全程只见背面，误以为摇卦失效）
  let revealed = null;

  // 密码学随机源（M8）：优先 crypto.getRandomValues，无则降级并警告
  function secureCoin() {
    const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    if (c) return c.getRandomValues(new Uint8Array(1))[0] & 1; // 0/1 均匀
    console.warn('当前环境无 crypto.getRandomValues，降级 Math.random');
    return Math.random() < 0.5 ? 1 : 0;
  }
  function cryptoToss() {
    const coins = [secureCoin(), secureCoin(), secureCoin()].map(function (b) { return b ? '背' : '字'; });
    const backs = coins.filter(function (x) { return x === '背'; }).length;
    return { coins: coins, backs: backs, val: tossValFromBacks(backs) };
  }

  // ---------- 时间锁（M7） ----------
  // 现场摇卦（默认）：第一次摇卦瞬间锁定时刻，dtInput 不可编辑
  // 补录模式：时间可编辑（为既往时刻补卦）
  let timeMode = 'live';       // 'live' | 'backfill'
  let timeLocked = false;      // 现场模式一旦开摇即锁
  let lockedDate = null;       // 首摇锁定的时刻（切补录改时后切回现场，据此恢复，防绕过锁定）

  // ---------- 时间 ----------
  function fmtDT(dt) {
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    const w = wallOf(dt);
    return w.y + '-' + p(w.m) + '-' + p(w.d) + ' ' + p(w.h) + ':' + p(w.min);
  }
  function renderTime() {
    // 干支排盘口径下没有公历可显示，改由干支摘要顶替（#dtInput 保持原值不动，
    // 切回手动摇卦时 renderTime 会重新按 selectedDate 填回）
    if (castMode === 'ganzhi') { renderGzTime(); return; }
    const pil = C.fourPillars(selectedDate);
    $('#timeInfo').innerHTML =
      '<div class="muted">公历 ' + fmtDT(selectedDate) + '（北京时间）' +
      (timeMode === 'live' ? '（现场摇卦 · ' + (timeLocked ? '已锁定于首摇' : '开摇即锁定') + '）' : '（补录模式 · 时间可改）') + '</div>' +
      '<div class="gz">' + pil.yearGZ + '年 · ' + pil.monthGZ + '月 · <b>' + pil.dayGZ + '日</b> · ' + pil.hourGZ + '时</div>' +
      '<div class="muted">月建 <b class="gz-hi">' + C.ZHI[pil.monthZhi] + '</b> ｜ 日辰 <b class="gz-hi">' + C.ZHI[pil.dayZhi] + '</b> ｜ 旬空 <b class="kong">' + pil.kongStr + '</b></div>' +
      (pil.outOfTable
        ? '<div class="warn">⚠ 历法精度降级：' + wallOf(selectedDate).y + ' 年超出节气时刻表覆盖范围（1900–2100），月柱与年柱按典型交节日近似（±2 日以内）；日柱、时柱不受影响。古籍卦例回归请注意此项。</div>'
        : '');
    const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    // 始终与 selectedDate 同步：切模式/锁定时刻恢复/补录改时后，
    // #timeInfo 与输入框必须指向同一时刻（旧版仅在输入框为空时赋值，二者会不一致）
    const w = wallOf(selectedDate);
    $('#dtInput').value = w.y + '-' + p2(w.m) + '-' + p2(w.d) + 'T' + p2(w.h) + ':' + p2(w.min);
    $('#dtInput').disabled = (timeMode === 'live'); // 现场模式不可改时间
    // P1-7：时间模式文案必须与 timeMode 同源。旧版只在 #btnTimeMode.onclick 里同步，
    // 分享链接还原（restoreFromShare 设 timeMode='backfill' 后直接 renderTime）会留下
    // 「现场摇卦·首摇锁定」的静态标签，与可编辑输入框/补录提示互相矛盾。
    const modeBtn = $('#btnTimeMode');
    if (modeBtn) modeBtn.textContent = (timeMode === 'live') ? '切换补录模式' : '切回现场摇卦';
    const modeLbl = $('#dtLabel');
    if (modeLbl) modeLbl.textContent = (timeMode === 'live')
      ? '占问时刻（北京时间 · 现场摇卦 · 首摇锁定）：'
      : '占问时刻（北京时间 · 补录模式 · 可改）：';
  }

  /* ============================================================
   * 干支排盘（castMode = 'ganzhi'）
   *
   * 与「手动摇卦」并列的第二种起卦口径：四柱不再由节气表推算，改由用户
   * 直接指定「年／月建／日辰／时辰」；六爻则由「本卦」+「变卦」两张卦名确定。
   * 古籍只记「某卦之某卦」，动爻信息本就编码在两卦的位差里——本卦与变卦
   * 逐位比对，不同的位就是动爻，不必让用户逐爻点阴阳。
   * ============================================================ */
  const GZ_NONE = -1;                    // 「不填」哨兵：年柱 / 时辰可空
  let castMode = 'date';                 // 'date' | 'ganzhi'
  const gzState = {
    yearIdx: GZ_NONE,                    // 0..59
    monthZhi: 2,                         // 0..11（默认寅月）
    dayIdx: 0,                           // 0..59（默认甲子）
    hourZhi: GZ_NONE,                    // 0..11
    /* 截图导入时那张图上印的「阳历 2026年11月28日13时18分」。
     * 干支口径排盘用不到它（四柱是直接指定的），但人拿它跟原截图对勘、
     * 存进卦例库时都要有——只作展示，绝不反向去推四柱。
     * 手改年/月建/日辰/时辰时会清掉：改了干支，这个阳历就不再对应了。 */
    solar: null,                         // null | {y,m,d,hh,mm}
    /* 数字卦算字：「652卦」这类三位算字，或「68123456」这种全动写法。
     * 由「文本导入」从古籍原文读来（或按卦画反算），只作展示与对勘，
     * 不参与排盘——盘面早由 yang/moving 定死了。
     * 手改本卦/变卦/爻象时必须清掉：卦变了还挂旧算字就是误导。 */
    numCode: '',
    // 六爻是唯一真源：阴阳 + 动静。卦名（本卦/变卦）由它推出来，
    // 上方下拉只是它的另一种输入方式——两边改了都立刻同步。
    yang: [true, true, true, true, true, true],
    moving: [false, false, false, false, false, false]
  };
  const GZ_POS = ['初', '二', '三', '四', '五', '上'];

  // 卦名 → 6 位阴阳（初→上）。异体「干」按「乾」处理（古籍里两者混用）
  function gzBitsFromName(name) {
    if (!name) return null;
    const n = String(name).trim().replace(/\s/g, '').replace(/干/g, '乾');
    if (!n) return null;
    for (let i = 0; i < 64; i++) {
      const bits = [i & 1, (i >> 1) & 1, (i >> 2) & 1, (i >> 3) & 1, (i >> 4) & 1, (i >> 5) & 1];
      if (C.hexName(bits) === n) return bits;
    }
    return null;
  }
  // 64 卦按八宫分组（本卦/变卦下拉用）
  function gzHexOptions() {
    const byPalace = {};
    for (let i = 0; i < 64; i++) {
      const bits = [i & 1, (i >> 1) & 1, (i >> 2) & 1, (i >> 3) & 1, (i >> 4) & 1, (i >> 5) & 1];
      const name = C.hexName(bits);
      const info = C.PALACE[bits.join('')];
      const pal = info ? info.palace : '乾';
      (byPalace[pal] = byPalace[pal] || []).push(name);
    }
    return byPalace;
  }

  // 下拉选项：本卦（无空项）/ 变卦（含「无」）/ 年与时辰（60 甲子含「无」）/ 月建
  function fillGzSelects() {
    const byPalace = gzHexOptions();
    let ben = '', bian = '<option value="">（无）</option>';
    Object.keys(byPalace).forEach(function (pal) {
      const names = byPalace[pal];
      ben += '<optgroup label="' + pal + '宫">' +
        names.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('') +
        '</optgroup>';
      bian += '<optgroup label="' + pal + '宫">' +
        names.map(function (n) { return '<option value="' + n + '">' + n + '</option>'; }).join('') +
        '</optgroup>';
    });
    $('#gzBen').innerHTML = ben;
    $('#gzBian').innerHTML = bian;

    let jiazi = '<option value="' + GZ_NONE + '">（无）</option>';
    for (let i = 0; i < 60; i++) jiazi += '<option value="' + i + '">' + C.ganzhiOfIndex(i) + '</option>';
    $('#gzYear').innerHTML = jiazi;
    $('#gzDay').innerHTML = jiazi.replace('<option value="' + GZ_NONE + '">（无）</option>', '');

    let months = '';
    for (let i = 0; i < 12; i++) months += '<option value="' + i + '">' + C.ZHI[i] + '</option>';
    $('#gzMonth').innerHTML = months;

    let hours = '<option value="' + GZ_NONE + '">（无）</option>';
    for (let i = 0; i < 12; i++) hours += '<option value="' + i + '">' + C.ZHI[i] + '时</option>';
    $('#gzHour').innerHTML = hours;
  }

  // 默认为「今天的月建与日辰」，年与时留空（古籍多数只记月日）
  function gzAdoptToday() {
    const p = C.fourPillars(beijingNow());
    gzState.monthZhi = p.monthZhi;
    gzState.dayIdx = p.dayIdx;
    gzState.yearIdx = GZ_NONE;
    gzState.hourZhi = GZ_NONE;
  }

  function gzBenName() {
    return C.hexName(gzState.yang.map(function (y) { return y ? 1 : 0; }));
  }
  function gzBianName() {
    if (!gzState.moving.some(Boolean)) return '';
    return C.hexName(gzState.yang.map(function (y, i) {
      const b = y ? 1 : 0;
      return gzState.moving[i] ? 1 - b : b;
    }));
  }
  function gzSyncSelects() {
    $('#gzYear').value = String(gzState.yearIdx);
    $('#gzMonth').value = String(gzState.monthZhi);
    $('#gzDay').value = String(gzState.dayIdx);
    $('#gzHour').value = String(gzState.hourZhi);
    const bn = gzBenName(), xb = gzBianName();
    $('#gzBen').value = bn;
    // 变卦等于本卦时下拉没有对应项（重复 value），按静卦处理成「无」
    $('#gzBian').value = (xb && xb !== bn) ? xb : '';
  }

  // 由卦名反推爻象（下拉改动的入口）
  function gzApplyNames(benName, bianName) {
    const b = gzBitsFromName(benName);
    if (!b) return false;
    const x = gzBitsFromName(bianName);
    gzState.yang = b.map(function (v) { return v === 1; });
    gzState.moving = b.map(function (v, i) { return x ? x[i] !== v : false; });
    return true;
  }

  // 按爻网格（上爻在上）
  function renderGzYao() {
    const box = $('#gzYao');
    if (!box) return;
    let html = '';
    for (let i = 5; i >= 0; i--) {
      const yang = gzState.yang[i], dong = gzState.moving[i];
      const bar = yang
        ? '<i style="width:60px"></i>'
        : '<i style="width:26px"></i><i style="width:26px"></i>';
      html += '<div class="gz-yrow" data-i="' + i + '">' +
        '<span class="gz-ypos">' + GZ_POS[i] + '</span>' +
        '<div class="gz-ybar' + (dong ? ' dong' : '') + '" data-act="yang" title="点一下换阴阳">' + bar + '</div>' +
        '<label><input type="checkbox" class="gz-move" data-act="dong"' + (dong ? ' checked' : '') + '>动</label>' +
        '</div>';
    }
    box.innerHTML = html;
  }

  // 右侧实时预览：直接算一张盘，按古籍版式渲染（与结果页同一套文本）
  function renderGzPreview() {
    const box = $('#gzPreview');
    if (!box) return;
    let html = '';
    try {
      const p = withSolar(C.paipan(gzVals(), null, { pillars: gzPillars() }));
      html = panClassicHTML(p);   // 预览与结果页同口径：旬空/月破一样标出来
    } catch (e) {
      html = esc('（' + (e.message || e) + '）');
    }
    box.innerHTML = '<pre class="pan-text" style="margin:0">' + html + '</pre>';
  }

  // 任何一处改动后的统一刷新
  function gzRefresh() {
    gzSyncSelects();
    renderGzYao();
    renderGzPreview();
    renderGzTime();
  }

  // 当前选择 → 四柱（年/时为空则不传，由 pillarsFromGanzhi 决定月干五虎遁、时干五鼠遁）
  function gzPillars() {
    return C.pillarsFromGanzhi({
      yearIdx: gzState.yearIdx === GZ_NONE ? null : gzState.yearIdx,
      monthZhi: gzState.monthZhi,
      dayIdx: gzState.dayIdx,
      hourZhi: gzState.hourZhi === GZ_NONE ? null : gzState.hourZhi
    });
  }

  // 本卦/变卦 → 爻值（1 少阳 / 0 少阴 / 9 老阳动 / 6 老阴动）
  function gzVals() {
    return gzState.yang.map(function (y, i) {
      if (!gzState.moving[i]) return y ? 1 : 0;
      return y ? 9 : 6;
    });
  }

  // 干支文本：缺柱整段省略（不出现「戌月 丁亥日 年」这种空标签）
  function gzPillarText(pil) {
    let s = '';
    if (pil.yearGZ) s += pil.yearGZ + '年 ';
    s += pil.monthGZ + '月 ' + pil.dayGZ + '日';
    if (pil.hourGZ) s += ' ' + pil.hourGZ + '时';
    return s;
  }

  /* 截图带进来的阳历时刻（年月日时）文本；没有就返回空串。
   * 只在「从截图/文本导入」的那条路上有值，手选干支排盘时一律为空。 */
  function gzSolarText() {
    const s = gzState.solar;
    if (!s) return '';
    /* 只记到日的不印「00:00」：古籍卦例普遍只写某年某月某日，
     * 补个零点等于宣称「子夜占的」，是凭空多出来的精度。 */
    if (s.dateOnly) return s.y + '年' + s.m + '月' + s.d + '日';
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return s.y + '年' + s.m + '月' + s.d + '日 ' + p(s.hh) + ':' + p(s.mm);
  }

  /* 阳历行的出处文案。挂到盘上（p.solarSrc），不读全局 gzState——
   * 三种来源共存，「这行日期是占卦那一刻 / 图上抄的 / 古籍原文的」
   * 必须跟着盘走，不能靠当时页面上还剩下什么状态去猜。 */
  const SOLAR_SRC_TEXT = {
    manual: '占卦时刻',
    shot: '截图原文，仅作对照',
    guji: '原文所记占卦日，仅作对照'
  };

  /* 把阳历时刻挂到这张盘上（不是全局读 gzState）：盘一旦排出，就是自洽的快照，
   * 复制文本、画板画图、存库都从 p 上取，不会因为后来改了干支而错位。 */
  function withSolar(p) {
    if (p && gzState.solar) {
      p.solarText = gzSolarText();
      /* dateOnly＝古籍只记到日；否则来自截图/文本导入 */
      p.solarSrc = gzState.solar.dateOnly ? 'guji' : 'shot';
    }
    /* 数字卦算字（「652卦」「68123456」）。盘一旦排出就是自洽快照，
     * 所以跟着盘走，不靠页面上还剩下的状态——复制/画板/存库都从 p 上取。 */
    if (p && gzState.numCode) p.numCode = gzState.numCode;
    return p;
  }

  /* 公历口径（手动摇卦）的阳历文本：直接从 selectedDate 出，年月日时齐全。
   * 与 gzSolarText 分开写，是因为那一份读的是 gzState.solar（干支面板上
   * 从截图/古籍带进来的那个日期），两者来源不同，不能互相借用。 */
  function solarTextOfDate(dt) {
    if (!dt) return '';
    const w = wallOf(dt);
    const p = function (n) { return (n < 10 ? '0' : '') + n; };
    return w.y + '年' + w.m + '月' + w.d + '日 ' + p(w.h) + ':' + p(w.min);
  }

  /* 存库时把阳历并进 pillars 字段：「干支 丙午年 己亥月 乙未日 ／ 阳历 2026年11月28日 13:18」。
   * 为什么不新增一个数据库列：casts 表加列要写迁移，没迁移过的旧库会因
   * 「no such column」整条 INSERT 失败——连卦例都存不进去（category 那一列
   * 就吃过这个亏，服务端注释里写着）。pillars 是自由文本列（上限 80 字），
   * 干支＋阳历拼起来约 40 字，放得下。
   * 云端固定列清单里已有 pillars，本地层 Object.assign 保留任意字段，
   * 所以这一处改动两边都通，不需要动 functions/。 */
  function pillarsForStore(pil, solarText) {
    const gz = gzPillarText(pil);
    return solarText ? (gz + ' ／ 阳历 ' + solarText) : gz;
  }

  /* pillars 文本 → { gzText, solarText }。老记录只有干支，solarText 为空。
   * 认「／ 阳历 」这个分隔符；也容忍旧的纯干支文本（不加任何东西）。 */
  function splitPillarsText(txt) {
    const s = String(txt || '');
    const at = s.indexOf('／ 阳历 ');
    if (at < 0) return { gzText: s, solarText: '' };
    return {
      gzText: s.slice(0, at).replace(/\s+$/, ''),
      solarText: s.slice(at + '／ 阳历 '.length).replace(/\s+$/, '')
    };
  }

  /* 「2026年11月28日 13:18」→ {y,m,d,hh,mm}；「1979年9月7日」→ 带 dateOnly。
   * 与 ocr-paipan 的 readSolar 分开写：那边吃的是 OCR 全文，这里吃的是自己
   * 写进库的规范文本（格式由 gzSolarText 固定），所以只需这两种写法。 */
  function parseSolarText(txt) {
    const s = String(txt || '');
    const m = s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日(?:\s*(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    /* 没有时分的（古籍只记到日）不能当 00:00 —— 标 dateOnly，显示时不印时刻。 */
    const hasTime = m[4] != null && m[5] != null;
    const hh = hasTime ? +m[4] : 0, mm = hasTime ? +m[5] : 0;
    if (!(y >= 1900 && y <= 2100) || mo < 1 || mo > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
    const out = { y: y, m: mo, d: d, hh: hh, mm: mm };
    if (!hasTime) out.dateOnly = true;
    return out;
  }

  // 干支模式下的 #timeInfo：与公历模式同格式，但标注口径与旬空
  function renderGzTime() {
    let pil;
    try { pil = gzPillars(); } catch (e) { $('#timeInfo').textContent = e.message; return; }
    const ben = gzBenName();
    let bian = gzBianName();
    if (bian === ben) bian = '';
    /* 从截图/文本导入的盘，图上那行阳历时刻照原样显示出来（年月日时）——
     * 干支口径本身用不到它，但人要拿它跟截图对照，也常常要誊到别处去。 */
    const solarTxt = gzSolarText();
    $('#timeInfo').innerHTML =
      (solarTxt
        /* 来源不同，话就不能写死：截图/文本导入的来自图，古籍卦例的来自原文。
         * 只记到日的（古籍）也不说「时刻」。 */
        ? '<div class="muted">阳历 <b class="gz-hi">' + solarTxt + '</b>' +
          (gzState.solar && gzState.solar.dateOnly
            ? '（原文所记占卦日，仅作对照；四柱以干支为准）'
            : '（自截图读入，仅作对照；四柱以干支为准）') + '</div>'
        : '') +
      /* 「干支排盘」后面那个空格不能省：有阳历时后缀括号整段不出现，
       * 少了它就印成「干支排盘· 本卦」（真机第一版就是这么出去的）。 */
      '<div class="muted">干支排盘' + (solarTxt ? ' · ' : '（不经公历换算）· ') + '本卦' + (ben ? ' ' + ben : '未选') +
      (bian ? ' 之 ' + bian : '（静卦）') +
      /* 数字卦算字（「652卦」/「68123456卦」/「68卦」）。只在文本导入带来时才有，
       * 排盘本身不看它——留在这儿供跟古籍原文逐字对勘。 */
      (gzState.numCode ? ' · <b class="gz-hi">' + esc(gzState.numCode) + '卦</b>' : '') +
      '</div>' +
      '<div class="gz">' + (pil.yearGZ ? pil.yearGZ + '年 · ' : '') + pil.monthGZ + '月 · <b>' + pil.dayGZ + '日</b>' +
      (pil.hourGZ ? ' · ' + pil.hourGZ + '时' : '') + '</div>' +
      '<div class="muted">月建 <b class="gz-hi">' + C.ZHI[pil.monthZhi] + '</b> ｜ 日辰 <b class="gz-hi">' + C.ZHI[pil.dayZhi] + '</b> ｜ 旬空 <b class="kong">' + pil.kongStr + '</b></div>';
  }

  const CAST4_MODES = ['num', 'bao', 'time', 'rand'];
  const CAST4_LABEL = { num: '数字卦', bao: '报数卦', time: '时间卦', rand: '电脑卦' };

  // 断语（排盘下方那一栏）的内容与来源；setCastMode 与「重新起卦」会清空
  const duan = { text: '', src: '' };

  function setCastMode(mode) {
    const m = String(mode || 'date');
    const isC4 = CAST4_MODES.indexOf(m) >= 0;
    castMode = isC4 ? m : (m === 'ganzhi' ? 'ganzhi' : 'date');
    const isGz = castMode === 'ganzhi';
    $('#gzCard').hidden = !isGz;
    $('#cast4Card').hidden = !isC4;
    // 数字/报数/时间/电脑卦有自己的输入，摇卦卡与占时行都收起来
    $('#castCard').hidden = isGz || isC4;
    $('#dateRow').hidden = isGz || isC4;
    $('#btnModeDate').className = 'btn ' + (castMode === 'date' ? 'primary' : 'ghost');
    $('#btnModeGz').className = 'btn ' + (isGz ? 'primary' : 'ghost');
    $('#btnModeNum').className = 'btn ' + (castMode === 'num' ? 'primary' : 'ghost');
    $('#btnModeBao').className = 'btn ' + (castMode === 'bao' ? 'primary' : 'ghost');
    $('#btnModeTime').className = 'btn ' + (castMode === 'time' ? 'primary' : 'ghost');
    $('#btnModeRand').className = 'btn ' + (castMode === 'rand' ? 'primary' : 'ghost');
    // 切口径即作废当前盘：两种占时口径的盘不能混着看
    records = []; pan = null; lastBullets = []; lastAnalysis = null;
    /* 截图带进来的阳历时刻也一起作废：它属于「上一张盘」，
     * 换了口径还挂着就会张冠李戴。导入流程（ocrLoadToPan）在本函数之后才写入。 */
    gzState.solar = null;
    setDuan('', '');          // 断语跟着盘一起作废，别把上一卦的断语带过来
    resetSaveCat();           // 存入分类同理：新卦不该带上一卦的类
    resetTossState();
    timeLocked = false; lockedDate = null;
    if (!isGz && timeMode === 'live') selectedDate = beijingNow();
    $('#panCard').hidden = true; $('#analysisCard').hidden = true; $('#aiCard').hidden = true;
    // 存入按钮已搬到结果页：切口径后要把「已入卦例库 ✓」和回执条复位
    const bs = $('#btnSave'); if (bs) { bs.textContent = '存入卦例库'; bs.disabled = false; }
    const st = $('#saveTip'); if (st) { st.hidden = true; st.textContent = ''; }
    const shh = $('#shareHint'); if (shh) shh.innerHTML = '';
    if (isGz) { gzRefresh(); }
    if (isC4) {
      // 这四种卦法最终都落到「六爻爻值 + 此刻四柱」，所以先把时刻定在此刻
      if (timeMode !== 'live') { timeMode = 'live'; }
      selectedDate = beijingNow();
      renderCast4();
    }
    renderTime(); renderCoins(); renderTossHint(); renderStack();
  }

  // ---------- 起卦 ----------
  // blind 遮蔽：已摇未落期间，铜钱显示「？」，不泄露爻象（M5）
  function renderCoins() {
    const hidden = !!(pendingToss && pendingToss.mode === 'blind');
    const showing = revealed ? revealed.coins : curCoins;
    $('#coinRow').innerHTML = showing.map(function (c, i) {
      return '<button class="coin' + (hidden ? ' is-hidden' : (c === '字' ? ' is-zhi' : '')) + (revealed && !hidden ? ' is-revealed' : '') + '" data-i="' + i + '">' +
        (hidden ? '？' : c) + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.coin'), function (btn) {
      btn.onclick = function () {
        if (pendingToss && pendingToss.mode === 'blind') return; // 已摇出，不可翻看
        if (revealed) return; // 已揭晓的盲摇结果不可翻（下一爻请点[摇卦]）
        manualTouched = true;
        curCoins[+btn.dataset.i] = curCoins[+btn.dataset.i] === '背' ? '字' : '背';
        renderCoins(); renderTossHint();
      };
    });
  }
  function backCount() { return curCoins.filter(function (c) { return c === '背'; }).length; }
  function tossValFromBacks(n) { return n === 1 ? 1 : n === 2 ? 0 : n === 3 ? 9 : 6; }

  function renderTossHint() {
    const hint = $('#tossHint');
    if (pendingToss && pendingToss.mode === 'blind') {
      // 盲摆中：只报进度，不报结果
      hint.innerHTML = '<b>第 ' + (records.length + 1) + ' 爻已摇出</b> · 请落爻';
      return;
    }
    if (revealed) {
      // 揭晓态：报告刚落之爻的真实结果（records.length 已含本爻，即第 N 爻）
      const t = TOSS_MEAN[revealed.val];
      const nb = revealed.coins.filter(function (x) { return x === '背'; }).length;
      hint.innerHTML = '<b>第 ' + records.length + ' 爻已落</b> · ' + t.name + '（' + nb + ' 背 ' + (3 - nb) + ' 字）→ ' + t.sym + ' 　' + t.desc +
        '<div class="muted" style="font-size:12px;margin-top:2px">盲摇已定 · ' + (records.length < 6 ? '请摇下一爻' : '六爻已成') + '</div>';
      return;
    }
    if (!records.length && !manualTouched) {
      // 初始态：默认三背不是「已定结果」，不可直接显示「重·老阳·发动」
      hint.innerHTML = '<b>点[摇卦]</b>由密码学熵源定爻，再点[落爻]记入；亦可自行翻铜钱后直接[落爻]手动录入。' +
        '<div class="muted" style="font-size:12px;margin-top:2px">静心默念所测之事，六爻依次自初爻装起</div>';
      return;
    }
    const n = backCount();
    const v = tossValFromBacks(n);
    const t = TOSS_MEAN[v];
    hint.innerHTML = '<b>' + t.name + '</b>（' + n + ' 背 ' + (3 - n) + ' 字）→ ' + t.sym + ' 　' + t.desc +
      '<div class="muted" style="font-size:12px;margin-top:2px">手动录入 · 后果自负</div>';
  }
  function renderStack() {
    let html = '';
    for (let i = 5; i >= 0; i--) {
      const r = records[i];
      if (r) {
        const t = TOSS_MEAN[r.val];
        html += '<div class="yao-slot' + (r.val === 9 || r.val === 6 ? ' moving-y' : '') + '">' +
          '<span class="nm">' + LINE_NAMES[i] + '</span><span>' + t.sym + '</span></div>';
      } else if (i === records.length) {
        // 当前爻：盲摆中显示已摇出，否则显示待摇
        html += '<div class="yao-slot current"><span class="nm">' + LINE_NAMES[i] + '</span><span>' +
          (pendingToss && pendingToss.mode === 'blind' ? '已摇出' : '？') + '</span></div>';
      } else {
        html += '<div class="yao-slot"><span class="nm">' + LINE_NAMES[i] + '</span><span>—</span></div>';
      }
    }
    $('#yaoStack').innerHTML = html;
    $('#stepHint').textContent = records.length < 6 ?
      ('第 ' + (records.length + 1) + ' 次摇卦，装' + LINE_NAMES[records.length] + '。静心默念所测之事。') :
      '六爻已成。';
  }

  function resetTossState() {
    pendingToss = null;
    revealed = null;
    manualTouched = false;
    curCoins = ['背', '背', '背'];
  }

  // 摇卦（M5）：crypto 熵源内定，摇与落之间不可反悔
  $('#btnRandom').onclick = function () {
    if (records.length >= 6) return;
    if (pendingToss && pendingToss.mode === 'blind') return; // 已摇出，禁重摇
    revealed = null; // 清除上一爻的揭晓态，进入新一轮盲摆
    // 现场模式：首摇瞬间锁定占时（M7）
    if (timeMode === 'live' && !timeLocked) {
      selectedDate = beijingNow();
      timeLocked = true;
      lockedDate = selectedDate; // 记忆锁定时刻，供模式往返后恢复
      renderTime();
    }
    pendingToss = { mode: 'blind', coins: null, val: null };
    const t = cryptoToss();
    pendingToss.coins = t.coins; pendingToss.backs = t.backs; pendingToss.val = t.val;
    curCoins = t.coins.slice(); // 暂存（落爻时揭晓显示后随重置）
    renderCoins(); renderTossHint(); renderStack();
  };

  // 落爻：揭晓并记入（blind），或手动录入（manual）
  $('#btnConfirm').onclick = function () {
    if (records.length >= 6) return;
    let rec;
    if (pendingToss && pendingToss.mode === 'blind') {
      rec = { coins: pendingToss.coins.slice(), backs: pendingToss.backs, val: pendingToss.val, mode: 'blind' };
    } else {
      // 手动模式：用户自主定结果（后果自负）
      const n = backCount();
      rec = { coins: curCoins.slice(), backs: n, val: tossValFromBacks(n), mode: 'manual' };
    }
    records.push(rec);
    if (rec.mode === 'blind') {
      // 盲摆落爻：揭晓真实铜钱并展示，供用户核对（只读），下次摇卦才清除
      pendingToss = null;
      revealed = { coins: rec.coins.slice(), val: rec.val };
    } else {
      resetTossState();
    }
    renderCoins(); renderTossHint(); renderStack();
    // 六爻齐了就是一卦之始：断语跟着换（上一卦写过什么不能带到新卦上）
    if (records.length === 6) { setDuan('', ''); resetSaveCat(); computePan(); }
  };

  // 撤销（M6 修复）：撤销必须彻底重置当前爻状态（含 curCoins 与盲摆内定值），
  // 杜绝「复制上一爻」与「摇后撤销再摇」两类状态残留
  $('#btnUndo').onclick = function () {
    // 中-9：撤销等同放弃本卦——在途 AI 请求必须一并中断。旧版只隐藏卡片，
    // 旧 cast 的重试循环跑满 maxAttempts（每次真实付费生成），且完成时
    // autoSaveCast→recordPayload 读 pan.pillars 遇 pan=null 抛 TypeError，
    // 被 catch 成「网络异常或数据库未绑定」——空指针报成网络错误。
    resetAIState();
    if (!records.length) { resetTossState(); renderCoins(); renderTossHint(); renderStack(); return; }
    records.pop(); pan = null; lastBullets = []; lastAnalysis = null;
    setDuan('', '');      // 撤销后盘面没了，断语跟着清（再落一爻是新的一卦）
    resetSaveCat();
    resetTossState(); // ★ 关键修复：清掉 curCoins / pendingToss
    $('#panCard').hidden = true; $('#analysisCard').hidden = true; $('#aiCard').hidden = true;
    renderCoins(); renderTossHint(); renderStack();
  };

  // ---------- 古籍版式开关 ----------
  $('#btnClassic').onclick = function () {
    if (!pan) return;
    showClassic = !showClassic;
    renderClassic();
  };
  $('#btnClassicCopy').onclick = function () {
    if (!pan) return;
    const txt = panClassicText(pan);
    const btn = this;
    const done = function () {
      const oldTxt = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(function () { btn.textContent = oldTxt; }, 1400);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { fallbackCopy(txt); done(); });
    } else { fallbackCopy(txt); done(); }
  };

  $('#btnReset').onclick = function () {
    // 中-9：重新起卦 = 放弃本卦。resetAIState 中断在途请求并递增代数，
    // 与 :1119-1122 注释宣称的行为对齐（旧版两按钮只隐藏卡片，不断流）；
    // 顺带复位 #btnAI 文案（P2 前端-7：旧版残留「重新断卦」）。
    resetAIState();
    records = []; pan = null; lastBullets = []; lastAnalysis = null;
    setDuan('', '');
    resetSaveCat();               // 新卦不带上一卦的存入分类
    resetTossState();
    timeLocked = false;           // 重新起卦解锁时间，等待新的首摇
    lockedDate = null;
    if (timeMode === 'live') selectedDate = beijingNow();
    $('#panCard').hidden = true; $('#analysisCard').hidden = true; $('#aiCard').hidden = true;
    showClassic = true;
    const bc = $('#btnClassic'); if (bc) bc.className = 'btn';
    const cb = $('#classicBox'); if (cb) cb.hidden = true;
    $('#useSelect').value = '';
    const uc = $('#useCustom'); if (uc) { uc.value = ''; uc.hidden = true; }
    const uy = $('#useYong'); if (uy) { uy.value = ''; uy.hidden = true; lastManualYong = ''; }
    // 一并清掉新增四块的状态：敏感提示、问法提示、按卦名提示、被拦截而禁用的断卦按钮
    const sb = $('#senseBox'); if (sb) { sb.hidden = true; sb.innerHTML = ''; lastSensitive = null; }
    const shb = $('#shapeBox'); if (shb) { shb.hidden = true; shb.innerHTML = ''; }
    const bnh = $('#byNameHint'); if (bnh) bnh.innerHTML = '';
    const shh = $('#shareHint'); if (shh) shh.innerHTML = '';
    const yqb = $('#yingqiBox'); if (yqb) { yqb.hidden = true; yqb.innerHTML = ''; }
    // 清掉地址栏的分享参数：否则刷新页面又回到旧盘，与「重新起卦」的语义冲突
    try {
      if (location.search.indexOf('s=') >= 0) history.replaceState(null, '', location.pathname);
    } catch (e) { /* file:// 或受限环境忽略 */ }
    const bai = $('#btnAI'); if (bai) bai.disabled = false;
    renderTime(); renderCoins(); renderTossHint(); renderStack();
  };

  // 时间模式切换（M7）：现场摇卦 ↔ 补录
  $('#btnTimeMode').onclick = function () {
    timeMode = (timeMode === 'live') ? 'backfill' : 'live';
    if (timeMode === 'backfill') {
      timeLocked = false; // 补录允许改时间；首摇锁定时刻由 lockedDate 记忆，切回现场时恢复
    } else {
      const hasProgress = records.length > 0 || !!pendingToss;
      timeLocked = hasProgress;
      if (hasProgress) {
        // 已开摇的现场模式：恢复首摇锁定的时刻——补录期间改过时间也不得污染锁定值
        if (lockedDate) selectedDate = cloneDate(lockedDate);
      } else {
        lockedDate = null; // 尚未开摇：解除记忆，取当前时刻
        selectedDate = beijingNow();
      }
    }
    renderTime();
    // 六爻已成时：时刻变了必须重排盘，否则 #timeInfo 显示锁定时刻而 pan.pillars 仍是补录时刻
    if (records.length === 6) computePan();
  };

  $('#dtInput').onchange = function () {
    if (timeMode === 'live') return; // 现场模式时间已锁（保险：disabled 之外双保险）
    if (!this.value) return;
    selectedDate = new Date(this.value);
    renderTime();
    if (records.length === 6) computePan();
  };

  // ---------- 排盘 ----------
  // 排完之后的统一出口：两种口径（公历 / 干支）只在「怎么得到 pan」上不同，
  // 之后的渲染、分析、断卦状态复位必须完全同源，故拆出 applyPan。
  function applyPan(nextPan) {
    pan = nextPan;
    // 古籍版式默认展开（王哥要求）：它排在「卦象」表格之前，先看文本版式，
    // 需要看表格式的六神/伏神/变爻配色时再点按钮收起
    showClassic = true;
    renderPan();
    renderDuan();
    resetAIState();
    $('#panCard').hidden = false;
    $('#analysisCard').hidden = false;
    $('#aiCard').hidden = false;
    renderAnalysis();
    $('#panCard').scrollIntoView({ behavior: 'smooth' });
  }

  function computePan() {
    if (castMode === 'ganzhi') {
      // 干支口径：四柱由用户指定，selectedDate 不参与（传 null 明确表态）
      applyPan(withSolar(C.paipan(gzVals(), null, { pillars: gzPillars() })));
      return;
    }
    /* 手动摇卦（以及四种快捷起卦）自带公历时刻：挂到盘上，版式里印出来、
     * 存库时并进 pillars。此前只有干支口径才有这一行，手摇的盘存进库里
     * 就只剩四柱，再装入便看不出是哪一天占的（王哥 2026-11-30 提的）。 */
    const p = C.paipan(records.map(function (r) { return r.val; }), selectedDate);
    p.solarText = solarTextOfDate(selectedDate);
    p.solarSrc = 'manual';
    applyPan(p);
  }

  // ---------- 干支排盘交互 ----------
  $('#btnModeDate').onclick = function () { setCastMode('date'); };
  $('#btnModeGz').onclick = function () { setCastMode('ganzhi'); };
  $('#btnModeNum').onclick = function () { setCastMode('num'); };
  $('#btnModeBao').onclick = function () { setCastMode('bao'); };
  $('#btnModeTime').onclick = function () { setCastMode('time'); };
  $('#btnModeRand').onclick = function () { setCastMode('rand'); };

  // 四柱下拉：改了就刷新摘要（六爻由本卦/变卦决定，不受四柱影响）
  ['gzYear', 'gzMonth', 'gzDay', 'gzHour'].forEach(function (id) {
    $('#' + id).onchange = function () {
      const v = parseInt(this.value, 10);
      if (id === 'gzYear') gzState.yearIdx = v;
      else if (id === 'gzMonth') gzState.monthZhi = v;
      else if (id === 'gzDay') gzState.dayIdx = v;
      else gzState.hourZhi = v;
      /* 干支被手改了，从截图读来的那个阳历就不再对应这张盘——宁可丢掉，
       * 也不能让盘面上印着一个跟干支对不上的日期。 */
      gzState.solar = null;
      renderGzPreview();
      renderGzTime();
    };
  });
  // 本卦/变卦：改了 → 反推爻象 → 刷新按爻与预览
  $('#gzBen').onchange = function () {
    gzApplyNames(this.value, $('#gzBian').value);
    gzRefresh();
  };
  $('#gzBian').onchange = function () {
    gzApplyNames($('#gzBen').value, this.value);
    gzRefresh();
  };
  // 按爻：点爻画换阴阳、勾「动」加动爻（改完卦名自动跟变）
  $('#gzYao').addEventListener('click', function (e) {
    const row = e.target.closest ? e.target.closest('.gz-yrow') : null;
    if (!row) return;
    const i = parseInt(row.getAttribute('data-i'), 10);
    if (e.target.classList && e.target.classList.contains('gz-move')) return;  // 交给 change
    if (e.target.closest('.gz-ybar')) {
      gzState.yang[i] = !gzState.yang[i];
      gzRefresh();
    }
  });
  $('#gzYao').addEventListener('change', function (e) {
    const cb = e.target;
    if (!cb.classList || !cb.classList.contains('gz-move')) return;
    const row = cb.closest('.gz-yrow');
    if (!row) return;
    gzState.moving[parseInt(row.getAttribute('data-i'), 10)] = !!cb.checked;
    gzRefresh();
  });
  $('#btnGzPaipan').onclick = function () {
    // 占问写进统一的事由字段：分析层与断卦都从 currentQuestion() 取
    applyQuestionText($('#gzQuestion').value);
    computePan();
  };
  /* 占问框一改就同步到题面字段，不必等下一次「排盘」。
   * 盘面首行、断卦、AI 与落库读的都是 #useSelect/#useCustom，只在排盘时
   * 同步一次的话，「排盘 → 再改占问 → 直接存库」这条很自然的顺序就会丢占问
   * （王哥 2026-11-29 那卦正是如此：存进去成了「未注明所测」）。 */
  const _gzQ = $('#gzQuestion');
  if (_gzQ) _gzQ.addEventListener('input', function () { applyQuestionText(_gzQ.value); });
  const _castQ = $('#castQuestion');
  if (_castQ) _castQ.addEventListener('input', function () {
    // 只在干支口径不可见时才接管：#castQuestion 是「按卦名起卦」那一行的框
    const gz = $('#gzCard');
    if (!gz || gz.hidden) applyQuestionText(_castQ.value);
  });

  // 供「古籍卦例库」把一条卦例原样送进来：六爻由卦名反推，月建/日辰照搬，
  // 缺月建时保留当前所选（古籍多数只记月日，不强求）
  window.__lyLoadGujiCase = function (c) {
    if (!c) return;
    setCastMode('ganzhi');
    /* 月建可能是「戌」、日辰可能是「丁亥」这种文本（古籍数据就是这样），
     * 原来只认 number，结果月日全部落空——装出来的盘是今天的月日。 */
    const ZS = '子丑寅卯辰巳午未申酉戌亥';
    if (typeof c.monthZhi === 'number') gzState.monthZhi = c.monthZhi;
    else if (c.monthZhi) {
      const t = String(c.monthZhi);
      for (let i = 0; i < t.length; i++) {
        const k = ZS.indexOf(t.charAt(i));
        if (k >= 0) { gzState.monthZhi = k; break; }
      }
    }
    if (typeof c.dayIdx === 'number') gzState.dayIdx = c.dayIdx;
    else if (c.dayGZ) {
      const t = String(c.dayGZ).replace(/日$/, '');
      const di = (t.length >= 2) ? gzIndexOfGZ(t.slice(0, 2)) : null;
      if (di != null) gzState.dayIdx = di;
    }
    // 自建卦例还记了年与时辰（可为空），有就一起还原
    if (typeof c.yearIdx === 'number' && c.yearIdx >= 0) gzState.yearIdx = c.yearIdx;
    else if (c.yearIdx === null) gzState.yearIdx = GZ_NONE;
    if (typeof c.hourZhi === 'number' && c.hourZhi >= 0) gzState.hourZhi = c.hourZhi;
    else if (c.hourZhi === null) gzState.hourZhi = GZ_NONE;
    let ok = false;
    if (c.benGua && gzBitsFromName(c.benGua)) {
      ok = gzApplyNames(c.benGua, c.bianGua);
    } else if (Array.isArray(c.toss) && c.toss.length === 6) {
      // 只有爻值没有卦名（自建卦例）：直接按爻值设爻象
      gzState.yang = c.toss.map(function (v) { return (v === 1 || v === 9); });
      gzState.moving = c.toss.map(function (v) { return (v === 9 || v === 6); });
      ok = true;
    }
    if (!ok) return;
    /* 古籍原文里若记了占卦当天的公历（guji-lib 的 solarOfCase 抽出来的），
     * 挂上去让盘面照原样印一行；没有就置 null，不用今天的日子去补。
     * 古籍只记到日、不记时辰，标 dateOnly——不印那个假的 00:00。 */
    gzState.solar = (c.solar && c.solar.y)
      ? { y: c.solar.y, m: c.solar.m, d: c.solar.d, hh: 0, mm: 0, dateOnly: true }
      : null;
    if (typeof applyQuestionText === 'function') applyQuestionText(c.question || '');
    gzRefresh();
    computePan();
    /* 古籍卦例的价值一半在断语：装进来就填到盘面下方那一栏，省得来回翻。
     * 没有 conclusion 的用例退一步显示 quote（原文摘句），两者都空就留空。 */
    const duanTxt = String(c.conclusion || c.quote || '').trim();
    setDuan(duanTxt, duanTxt ? ('《' + (c.book || '古籍卦例') + '》' + (c.title || '')) : '');
    // 从古籍面板点的「装入排盘」：先切回首页排盘，否则盘在另一页、看着像没反应
    if (typeof window.__lyOpenPane === 'function') window.__lyOpenPane('home');
    const card = $('#gzCard');
    if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // 供画板取「当前卦象」当底图：返回古籍版式纯文本（没排盘时为空串）
  window.__lyPanClassic = function () {
    if (!pan) return '';
    try { return panClassicText(pan); } catch (e) { return ''; }
  };

  // 当前干支选择（新增卦例时作为默认值）
  window.__lyGzState = function () {
    return { yearIdx: gzState.yearIdx, monthZhi: gzState.monthZhi, dayIdx: gzState.dayIdx, hourZhi: gzState.hourZhi };
  };

  function yaoSymHTML(yang, moving, old) {
    const base = yang ? '━━━━━━━' : '━━━　━━━';
    const mark = old === 9 ? ' ○' : old === 6 ? ' ✕' : '';
    return '<span class="yao-sym' + (moving ? ' moving' : '') + '">' + base + mark + '</span>';
  }

  /* ---------- 古籍版式（纯文本四列） ----------
   * 版式与六爻助手桌面版一致，古籍卦例对勘时用这个最省事：
   *   干支： 戌月  丁亥日　(旬空：午未)  占问：黄金策
   *   乾宫：乾为天(六冲)
   *   六神　伏　　神　　【本　　卦】　　　　【变　　　卦】
   *   青龙　　　　　　　父母壬戌土━━━　世
   */
  let showClassic = false;

  /* 卦型标记只描述「某一个卦画」，必须按那个卦自己的六爻去算。
   *
   * 旧版签名是 hexTag(p)，p 是整张盘；而盘上 isLiuChong / isLiuHe / soul
   * 三个字段（paipan.js:183）全部由**本卦** benBits 算出来，压根没有变卦的份。
   * 两处调用又都把同一个 p 传给了变卦那一段，于是变卦一律继承本卦的标记：
   *   兑为泽(六冲) 之 水雷屯(六冲)   ← 水雷屯坎宫二世，三对不冲也不合，凭空多个「六冲」
   * 本卦若是六合（天地否、地天泰…），变卦也会跟着挂「六合」，同理皆错。
   *
   * 六冲十卦（八纯＋天雷无妄＋雷天大壮）、六合八卦（泰否复豫节困贲旅）
   * 与游魂归魂的判定口径仍在 paipan.js，这里只负责「拿哪个卦画去问」。
   *
   * bits6：自下而上 6 项，1=阳 0=阴。传 null/长度不符时返回空串（静卦无变卦）。
   */
  function hexTag(bits6) {
    if (!bits6 || bits6.length !== 6) return '';
    const t = [];
    if (LY.chongGua(bits6)) t.push('六冲');
    if (LY.heGua(bits6)) t.push('六合');
    const soul = LY.soulGua(bits6);
    if (soul) t.push(soul);
    return t.length ? '(' + t.join('·') + ')' : '';
  }

  /* 古籍版式：按「段」拼，段可带样式。
   * 为什么分段而不是直接拼字符串：旬空／月破要在**等宽版式里**标色，又不能影响
   * 复制、画板画图、分享用的纯文本。同一份结构出两种结果——
   *   panClassicText() 纯文本（复制／画板／分享）
   *   panClassicHTML() 带 <span> 的富文本（页面显示）
   * 这样标红只在显示层，对齐用的全角空格一个字都不动。 */
  const GZC_KONG = 'gzc-kong';   // 旬空：支在旬空里
  const GZC_PO = 'gzc-po';       // 月破：支冲月建

  /* 八纯卦（本宫首卦）：伏神一律从它的同位爻取——这是伏神的来源，不是另一套算法。 */
  const PURE_HEX = {
    乾: '乾为天', 坎: '坎为水', 艮: '艮为山', 震: '震为雷',
    巽: '巽为风', 离: '离为火', 坤: '坤为地', 兑: '兑为泽'
  };
  const pureLineCache = {};
  /* 本宫首卦的六爻（六亲/干支）。用途：本卦某爻没有真伏神时，把「首卦同位」用暗色
   * 列出来当参照——王哥要的「除八纯卦外卦卦都显示伏神」就是这个位置表。
   * 注意：真伏神由引擎按「本卦缺哪一亲」算出（L.fu），这里只补参照，不改引擎。 */
  function pureLinesOf(p) {
    const name = PURE_HEX[p.palace];
    if (!name) return null;
    if (pureLineCache[name]) return pureLineCache[name];
    const bits = (typeof guaBitsByName === 'function') ? guaBitsByName(name) : null;
    if (!bits) return null;
    try {
      const pp = C.paipan(bits.map(function (b) { return b ? 1 : 0; }), new Date());
      pureLineCache[name] = pp.lines.map(function (L) {
        return { lq: L.lq, gan: L.gan, zhi: L.zhi };
      });
      return pureLineCache[name];
    } catch (e) { return null; }
  }

  /* ---------- 神煞（可选显示） ----------
   * 开关默认关闭，值记在本机。为什么默认关：
   *   ① 断卦只用五行生克（analyze.js 开头就写明了「不用神煞」），神煞是参考；
   *   ② 古籍版式是等宽四列，多一行会把整套对齐往下推，老手看盘未必想被占屏。
   * 打开后：古籍版式多一行「神煞：…」、表格版多一块小字，复制文本也带上。
   */
  const SS_KEY = 'ly_pan_shensha';
  let showShensha = false;
  try { showShensha = localStorage.getItem(SS_KEY) === '1'; } catch (e) { }

  function shenshaOf(p) {
    if (!LY.shensha || typeof LY.shensha.compute !== 'function' || !p) return null;
    try { return LY.shensha.compute(p); } catch (e) { return null; }
  }

  /* 神煞逐项文本（不含样式）：卦身 香闺 床帐 在前，其余按传统序。
   * 分隔符用「-」而不是「、」：等宽版式里「、」占一格会让定宽排布算错。 */
  function shenshaItems(ss) {
    if (!ss) return [];
    const bits = [];
    if (ss.guaShen) bits.push('卦身-' + ss.guaShen.zhi);
    if (ss.xiangGui.length) bits.push('香闺-' + ss.xiangGui.join(''));
    if (ss.chuangZhang.length) bits.push('床帐-' + ss.chuangZhang.join(''));
    ss.list.forEach(function (it) { bits.push(it.name + '-' + it.zhi.join('')); });
    return bits;
  }

  function shenshaLine(ss) { return shenshaItems(ss).join('、'); }

  /* 富文本版：命中的地支（落在本卦某爻上）用朱红加粗标出来——
   * 「这个神煞到底在不在卦里」一眼就知道，比给一串干支有用得多。
   * 凶煞（it.xiong，目前是「大煞」）整项红字：这类是起卦避忌，
   * 不管落在哪一爻都要看见，不该因为没命中就退回黑字。 */
  function shenshaHTML(ss, escFn) {
    if (!ss) return '';
    const seg = [];
    const one = function (label, zhiList, onLines, basis, xiong) {
      const has = onLines && onLines.length;
      const z = zhiList.map(function (z2) {
        return (has && zhiList.length === 1) ? '<span class="ss-hit">' + z2 + '</span>' : z2;
      }).join('');
      const body = '<b>' + escFn(label) + '</b>' + z +
        (has ? '<span class="ss-hit">(' + onLines.map(function (n) { return LINE_POS[n - 1] || n; }).join('') + ')</span>' : '');
      seg.push(xiong ? '<span class="ss-xiong">' + body + '</span>' : body);
    };
    if (ss.guaShen) seg.push('<b>卦身</b>' + ss.guaShen.zhi);
    if (ss.xiangGui.length) seg.push('<b>香闺</b>' + ss.xiangGui.join(''));
    if (ss.chuangZhang.length) seg.push('<b>床帐</b>' + ss.chuangZhang.join(''));
    ss.list.forEach(function (it) { one(it.name, it.zhi, it.onLines, it.basis, it.xiong); });
    return seg.join('　');
  }

  const LINE_POS = ['初', '二', '三', '四', '五', '上'];

  function panClassicRows(p) {
    const pil = p.pillars;
    const pad = function (str, w) {
      str = str || '';
      const n = Array.from(str).length;
      return n >= w ? str : str + new Array(w - n + 1).join('　');
    };
    const rows = [];                       // 每行是「段数组」：{t: 文本, cls: 样式名}
    const flat = function (txt) { rows.push([{ t: txt }]); };

    /* 0) 阳历：三种来源共用这一行，但出处文案各不相同——
     *   ① 手动摇卦：selectedDate 本身就是占卦那一刻，写「占卦时刻」；
     *   ② 截图/文本导入：图上印的那一行，写「截图原文」；
     *   ③ 古籍卦例：原文只记到日（dateOnly），写「原文所记占卦日」。
     * 必须在干支**之前**：与截图上「时间: 阳历…」的位置一致，便于逐字对勘。
     * 所以古籍版式首行可能是「阳历：」，断言别写死行号。 */
    if (p.solarText) {
      flat('阳历：' + p.solarText + '（' + (SOLAR_SRC_TEXT[p.solarSrc] || SOLAR_SRC_TEXT.shot) + '）');
    }

    // 1) 干支 + 旬空 + 占问
    let head = '干支：';
    if (pil.yearGZ) head += ' ' + pil.yearGZ + '年';
    head += ' ' + pil.monthGZ + '月  ' + pil.dayGZ + '日';
    if (pil.hourGZ) head += '  ' + pil.hourGZ + '时';
    head += '　(旬空：' + pil.kongStr + ')';
    const q = (typeof currentQuestion === 'function') ? currentQuestion() : '';
    if (q) head += '　占问：' + q;
    flat(head);

    // 2) 宫名 + 卦名（含卦型），有变卦则并列
    let gong = p.palace + '宫：' + p.benName + hexTag(p.benBits);
    if (p.hasBian) gong += '　之　' + p.bianPalace + '宫：' + p.bianName + hexTag(p.bianBits);
    flat(gong);

    /* 2.5) 神煞（开关打开才出；关着时文本与旧版逐字相同，古籍回归不受影响）
     * 排法：每项「名称-干支」定宽（6 全角宽），一行三项就换行，续行缩进对齐到「神煞：」之后。
     * 为什么定宽：等宽版式靠全角空格对齐，神煞项长短不一会把 pre 的 scrollWidth 撑开
     * （实测撑到 85 字宽，六爻行被横向滚动带走）。 */
    if (showShensha) {
      const ss = shenshaOf(p);
      if (ss) {
        const items = shenshaItems(ss);
        const PER = 4;
        for (let k = 0; k < items.length; k += PER) {
          const seg = items.slice(k, k + PER).map(function (t) { return pad(t, 7); }).join('');
          rows.push(k === 0
            ? [{ t: '神煞：' }, { t: seg.replace(/[\u3000]+$/, ''), cls: 'gzc-ss' }]
            : [{ t: '　　　' }, { t: seg.replace(/[\u3000]+$/, ''), cls: 'gzc-ss' }]);
        }
      }
    }

    // 3) 表头
    flat('六神　伏　　神　　【本　　卦】' + (p.hasBian ? '　　　　【变　　　卦】' : ''));

    // 4) 六爻（上 → 初）
    const pure = pureLinesOf(p);
    const isPureGua = !!(pure && p.benName === PURE_HEX[p.palace]);
    for (let i = 5; i >= 0; i--) {
      const L = p.lines[i];
      const sym = L.yang ? '━━━' : '━　━';
      const mark = L.shi ? '世' : (L.ying ? '应' : '　');
      const dong = L.moving ? (L.yang ? '○' : '×') : '　';
      // 旬空/月破只标「本卦这一爻」的干支；变卦那一列不标（古籍版式里它是参照）
      const isKong = pil.kong.indexOf(L.zhiIdx) >= 0;
      const isPo = (typeof C.chong === 'function') ? C.chong(L.zhiIdx, pil.monthZhi) : false;
      /* 伏神三段式：
       *   ① 真伏神（本卦缺这一亲）→ 亮色，这是要「标注」的那个；
       *   ② 本卦六亲齐全，但非八纯卦 → 把首卦同位之爻用暗色列出，当位置参照；
       *   ③ 八纯卦 → 伏神列留白（自己伏自己没有意义）。
       * ②只出现在显示层：纯文本（复制/画板/分享）仍是干净的盘面，不留参照。 */
      let fuSeg;
      if (L.fu) {
        fuSeg = { t: pad(L.fu.lq + L.fu.zhi, 6), cls: 'gzc-fu' };
      } else if (pure && !isPureGua && pure[i]) {
        fuSeg = {
          t: pad('', 6),
          html: '<span class="gzc-fu-ref">' + esc(pad(pure[i].lq + pure[i].zhi, 6)) + '</span>'
        };
      } else {
        fuSeg = { t: pad('', 6) };
      }
      const segs = [
        { t: pad(L.beast === '勾陈' ? '勾陈' : L.beast, 3) + '　' },
        fuSeg,
        { t: '　' + L.lq },
        // 月破优先：既旬空又月破时按月破画（与卦象表格的 gzp-po 口径一致）
        { t: L.gan + L.zhi, cls: isPo ? GZC_PO : (isKong ? GZC_KONG : '') },
        { t: L.wx + sym + '　' + mark + dong }
      ];
      if (p.hasBian && L.bian) {
        /* 变卦的爻画：**动爻才变阴阳，静爻保持不变**。
         * 原来一律取本爻的反面（L.yang ? 阴 : 阳），于是所有静爻的变爻都画反了——
         * 乾为天四爻动变地泽临，初、二两爻本该还是阳，却印成了阴（王哥 11-12 指出）。
         * 直接取 bianBits（引擎算好的变卦六位阴阳）最稳。 */
        const bianYang = (p.bianBits && p.bianBits.length === 6)
          ? (p.bianBits[i] === 1)
          : (L.moving ? !L.yang : L.yang);
        const bSym = bianYang ? '━━━' : '━　━';
        segs.push({ t: '　　' + L.bian.lq + L.bian.gan + L.bian.zhi + L.bian.wx + bSym });
      }
      rows.push(segs);
    }
    return rows;
  }

  // 纯文本：复制、画板画图、分享链接都用它（绝不能带标签）
  function panClassicText(p) {
    return panClassicRows(p).map(function (segs) {
      return segs.map(function (s) { return s.t; }).join('').replace(/\s+$/, '');
    }).join('\n');
  }

  // 富文本：只给页面显示用；段内全角空格原样保留（对齐靠它），只把行尾多余空格剪掉，
  // 剪多少与 panClassicText 一致——两份文本除了 <span> 之外逐字相同，便于对勘
  function panClassicHTML(p) {
    return panClassicRows(p).map(function (segs) {
      return segs.map(function (s) {
        const t = (s.html != null) ? s.html : esc(s.t);
        return s.cls ? '<span class="' + s.cls + '">' + t + '</span>' : t;
      }).join('').replace(/\s+$/, '');
    }).join('\n');
  }

  /* 两种版式二选一：古籍版式（默认）↔ 卦象表格。
   * 按钮是「切到另一种」的语义，所以文案随当前状态变。 */
  function renderClassic() {
    const box = $('#classicBox');
    const pre = $('#classicText');
    const body = $('#panBody');
    const tgl = $('#btnClassic');
    if (!box || !pre) return;
    if (tgl) {
      tgl.className = showClassic ? 'btn' : 'btn ghost';
      tgl.textContent = showClassic ? '卦象表格' : '古籍版式';
    }
    if (body) body.hidden = showClassic;      // 古籍版式展开时，表格收起
    if (!pan || !showClassic) { box.hidden = true; return; }
    // 富文本只为标出旬空/月破；对齐靠全角空格，标色不影响列宽
    pre.innerHTML = panClassicHTML(pan);
    box.hidden = false;
  }

  /* ---------- 断语栏（凡排出卦象的界面都有） ----------
   * 结果页（古籍版式 / 卦象表格）、干支排盘右侧预览、画板，三处共用同一份断语：
   * 任一处改动，其它几处跟着变；装入古籍卦例、从卦例库还原时一并带出原文断语；
   * 手写的断语随「存入卦例库」落进记录（recordPayload.conclusion），下次还原再填回。 */
  const duanEditors = [];        // 所有可输入断语的文本框

  function syncDuanEditors(skip) {
    duanEditors.forEach(function (el) {
      if (!el || el === skip) return;
      if (document.activeElement === el) return;      // 正在打字的那一处不动
      if (el.value !== duan.text) el.value = duan.text;
    });
  }

  // 画板等外部模块也用它把自带的断语框接进来
  function bindDuanEditor(el) {
    if (!el || el.__duanBound) return;
    el.__duanBound = true;
    duanEditors.push(el);
    if (el.value !== duan.text) el.value = duan.text;
    el.addEventListener('input', function () {
      duan.text = this.value;
      syncDuanEditors(this);
    });
  }

  function renderDuan() {
    const box = $('#duanBox');
    if (box) box.hidden = !pan;
    const src = $('#duanSrc');
    if (src) src.textContent = duan.src ? ('来源：' + duan.src) : '';
    // 「保存断语」只在盘面已对应库里某条记录时可点（castId 是那条记录的 id）
    const sv = $('#btnDuanSave');
    if (sv) sv.disabled = !castId;
    syncDuanEditors(null);
  }

  // 装入卦例／还原记录统一从这里灌入；src 是「《书名》标题」这种来源说明
  function setDuan(text, src) {
    duan.text = String(text == null ? '' : text).replace(/\s+$/, '');
    duan.src = src ? String(src) : '';
    renderDuan();
  }

  bindDuanEditor($('#duanText'));
  bindDuanEditor($('#gzDuanText'));

  (function bindDuanBtns() {
    const clr = $('#btnDuanClear');
    if (clr) clr.onclick = function () { setDuan('', ''); };
    const cp = $('#btnDuanCopy');
    if (cp) cp.onclick = function () {
      const t = (duan.text || '').trim();
      if (!t) return;
      if (navigator.clipboard) navigator.clipboard.writeText(t).catch(function () { });
    };
    // 只存断语：不动盘面、不动断卦对话。给「从卦例库装入的老卦例补断语」用。
    const sv = $('#btnDuanSave');
    if (sv) sv.onclick = async function () {
      if (!castId) return;
      const msg = $('#duanMsg');
      sv.disabled = true;
      if (msg) msg.textContent = '保存中…';
      try {
        const res = await apiFetch('/api/records?conclusion=1', {
          method: 'POST', body: JSON.stringify({ id: castId, conclusion: (duan.text || '').trim() })
        });
        const d = await res.json().catch(function () { return {}; });
        if (!res.ok) throw new Error(d.message || ('HTTP ' + res.status));
        if (msg) msg.textContent = '断语已存回这条卦例';
      } catch (e) {
        if (msg) msg.textContent = '保存失败：' + ((e && e.message) || e);
      } finally { sv.disabled = false; }
    };
  })();

  // 给画板（core/board.js）用：取/存同一份断语，并把它自带的文本框接进来
  window.__lyDuan = {
    get: function () { return { text: duan.text, src: duan.src }; },
    set: setDuan,
    bind: bindDuanEditor
  };

  function renderPan() {
    const pil = pan.pillars;
    const title = '<b>' + pan.benName + '</b>（' + pan.palace + '宫 · ' + pan.palaceWx + '）' +
      (pan.hasBian ? ' 之 <b>' + pan.bianName + '</b>（' + pan.bianPalace + '宫）' : '（静卦）');
    /* 神煞（开关打开才出）。放在标题与表格之间，不挤爻行；
     * 命中本卦某爻的地支标朱红并在括号里注明在第几爻。 */
    let ssHtml = '';
    if (showShensha) {
      const ss = shenshaOf(pan);
      if (ss) {
        ssHtml = '<div class="pan-ss-box"><b>神煞</b>　' + shenshaHTML(ss, esc) +
          '<div class="muted" style="font-size:11.5px;margin-top:2px">按日支/日干/月建起例；' +
          '朱红＝此煞落在本卦该爻（括号为爻位）。神煞只作参考，断卦仍以五行生克为准。</div></div>';
      }
    }
    let rows = '';
    const pure = pureLinesOf(pan);
    const isPureGua = !!(pure && pan.benName === PURE_HEX[pan.palace]);
    for (let i = 5; i >= 0; i--) {
      const L = pan.lines[i];
      // 伏神：真伏（本卦缺亲）用亮色；非八纯卦的其他爻，首卦同位用暗色当参照
      const fuRef = (!L.fu && pure && !isPureGua && pure[i]) ? pure[i] : null;
      const fuHtml = L.fu
        ? '<span class="fu-real">' + L.fu.lq + '<br>' + L.fu.zhi + '</span>'
        : (fuRef ? '<span class="fu-ref">' + fuRef.lq + '<br>' + fuRef.zhi + '</span>' : '');
      // 旬空：值旬空的爻支；月破：爻支冲月建。两者都标红，月破再加虚线以便区分。
      const isKong = pil.kong.indexOf(L.zhiIdx) >= 0;
      const isPo = (typeof C.chong === 'function') ? C.chong(L.zhiIdx, pil.monthZhi) : false;
      const gzCls = isPo ? 'gzp-po' : (isKong ? 'gzp-kong' : '');
      const gzHtml = gzCls
        ? '<span class="' + gzCls + '">' + L.gan + L.zhi + '</span>'
        : L.gan + L.zhi;
      // 变爻列：只要起出变卦就六爻全给（引擎的 L.bian 本就是「变卦同位爻」，
      // 静爻也有值），静爻用灰色压下去——原来只显示动爻，等于把变卦藏了一半。
      let bianHtml = '';
      if (pan.hasBian && L.bian) {
        const cls = L.moving ? 'bian-move' : 'bian-static';
        bianHtml = '<span class="' + cls + '">' + L.bian.lq + ' ' + L.bian.gan + L.bian.zhi + '</span>';
      }
      rows += '<tr>' +
        '<td>' + L.beast + '</td>' +
        '<td class="fu-cell">' + fuHtml + '</td>' +
        '<td>' + L.lq + ' ' + gzHtml + '<br>' + yaoSymHTML(L.yang, L.moving, L.old) + '</td>' +
        '<td>' + (L.shi ? '<span class="badge-shi">世</span>' : L.ying ? '<span class="badge-ying">应</span>' : '') + '</td>' +
        '<td class="bian-cell">' + bianHtml + '</td>' +
        '</tr>';
    }
    // 干支口径：头部按「咱们那套」排——干支一行（旬空/占问），宫名卦名(卦型) 一行，
    // 再接六爻表。公历口径保持原样（占时＋四柱）。
    let headHtml;
    if (pil.ganzhiMode) {
      const q = (typeof currentQuestion === 'function') ? currentQuestion() : '';
      let head = '干支：';
      if (pil.yearGZ) head += ' ' + pil.yearGZ + '年';
      head += ' ' + pil.monthGZ + '月  ' + pil.dayGZ + '日';
      if (pil.hourGZ) head += '  ' + pil.hourGZ + '时';
      head += '　(旬空：' + pil.kongStr + ')';
      if (q) head += '　占问：' + q;
      let gongLine = pan.palace + '宫：' + pan.benName + hexTag(pan.benBits);
      if (pan.hasBian) gongLine += '　之　' + pan.bianPalace + '宫：' + pan.bianName + hexTag(pan.bianBits);
      headHtml = (pan.solarText ? '<div class="meta-line gz-solar">阳历 ' + esc(pan.solarText) + '</div>' : '') +
        '<div class="meta-line gz-meta">' + head + '</div>' +
        '<div class="hex-title gz-title">' + gongLine + '</div>';
    } else {
      headHtml = '<div class="hex-title">' + title + '</div>' +
        '<div class="meta-line">占时 ' + fmtDT(selectedDate) + ' ｜ ' + pil.yearGZ + '年 ' + pil.monthGZ + '月 ' + pil.dayGZ + '日 ' + pil.hourGZ + '时 ｜ 旬空 <span class="kong">' + pil.kongStr + '</span></div>';
    }
    $('#panBody').innerHTML = headHtml +
      '<table class="pan"><thead><tr><th>六神</th>' +
      '<th title="亮色＝本卦所缺之亲，伏于本宫首卦同位；暗色＝本宫首卦同位（参照，非真伏）">伏神</th>' +
      '<th>本卦</th><th>世应</th><th>变爻</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      ssHtml +
      '<div class="muted" style="font-size:12px;margin-top:6px">伏神：<b class="fu-real-tip">亮色</b>＝本卦所缺、伏于本宫首卦同位；' +
      '<span class="fu-ref-tip">暗色</span>＝本宫首卦同位（参照，非真伏）；八纯卦六亲自足，不列伏神。</div>';
    renderWxBlock();
    renderClassic();
  }

  // 旺相休囚死：五行之气在当月令下的流转（自旺至死）。
  // 只陈述时令旺衰这一层事实，不掺吉凶——与「无评分制」同一立场。
  function renderWxBlock() {
    const box = $('#wxBlock');
    if (!box || !pan || typeof C.wangXiangXiuQiuSi !== 'function') return;
    const mz = pan.pillars.monthZhi;
    const GRADES = ['旺', '相', '休', '囚', '死'];
    const rows = ['木', '火', '土', '金', '水'].map(function (w) {
      return { w: w, g: C.wangXiangXiuQiuSi(w, mz) };
    }).sort(function (a, b) { return GRADES.indexOf(a.g) - GRADES.indexOf(b.g); });
    box.innerHTML = '<div class="verdict" style="margin-top:12px;padding:10px 14px;font-size:14px">' +
      '<b>旺相休囚死</b>（月令 ' + C.ZHI[mz] + '）　' +
      rows.map(function (r) { return r.w + '<b>' + r.g + '</b>'; }).join(' · ') +
      '<div class="muted" style="margin-top:4px">五行之气在本月令下的流转，自旺至死；只陈述时令旺衰，不作吉凶断语。</div></div>';
  }

  // ---------- 按卦名起卦（复现古籍卦例 / 录入已有之卦） ----------
  // 卦名 → 六爻卦画（自下而上）→ 叠加动爻 → tossVals。
  // 全链路确定性换算，不经手大模型，也不掷币：古籍卦例只记卦画与动爻，本来就没有爻值。
  function guaBitsByName(name) {
    const keys = Object.keys(C.HEXNAMES).filter(function (k) { return C.HEXNAMES[k] === name; });
    if (!keys.length) return null;
    const key = keys[0];                       // key = 下卦名 + 上卦名（各一字）
    const lo = key.slice(0, 1), up = key.slice(1);
    if (!C.TRIG[lo] || !C.TRIG[up]) return null;
    return C.TRIG[lo].bits.concat(C.TRIG[up].bits);   // 自下而上 [初..上]
  }

  // val → 背面个数（与 tossValFromBacks 互逆）：9=3背 1=1背 0=2背 6=0背
  function coinsFromVal(val) {
    const backs = val === 9 ? 3 : val === 1 ? 1 : val === 0 ? 2 : 0;
    const coins = [];
    for (let i = 0; i < 3; i++) coins.push(i < backs ? '背' : '字');
    return coins;
  }

  /* ============================================================
   * 数字卦 / 报数卦 / 时间卦 / 电脑卦
   *
   * 四法殊途同归：先得「上卦 + 下卦 + 动爻」，再落成六爻爻值
   * （动爻取老阳 9 / 老阴 6），四柱取此刻——与摇卦走同一个出口，
   * 所以后面排盘、断卦、入库、画板全都自动通用。
   * 先天数：乾1 兑2 离3 震4 巽5 坎6 艮7 坤8（除8取余，余0作8）。
   * ============================================================ */
  const XIANTIAN = ['乾', '兑', '离', '震', '巽', '坎', '艮', '坤'];

  function trigramByNum(n) {
    if (!isFinite(n)) throw new Error('取卦数字无效（' + n + '）');
    let i = ((Math.round(n) % 8) + 8) % 8;
    if (i === 0) i = 8;                 // 余 0 作 8 = 坤
    return XIANTIAN[i - 1];
  }
  function bitsOfUpLo(upName, loName) {
    return C.TRIG[loName].bits.concat(C.TRIG[upName].bits);   // 自下而上 初..上
  }
  function valsFromGua(upName, loName, moving) {              // moving: 1..6
    return bitsOfUpLo(upName, loName).map(function (b, i) {
      const mv = (i + 1) === moving;
      return b ? (mv ? 9 : 1) : (mv ? 6 : 0);
    });
  }

  // 爻值 → 落库并排盘（与摇卦、按卦名起卦同一套出口）
  function applyCast4(vals, label) {
    records = vals.map(function (v) {
      return {
        coins: coinsFromVal(v),
        backs: v === 9 ? 3 : v === 1 ? 1 : (v === 0 ? 2 : 0),
        val: v, mode: 'cast4'
      };
    });
    resetTossState();
    if (!timeLocked) { selectedDate = beijingNow(); timeLocked = true; lockedDate = selectedDate; }
    applyQuestionText($('#c4Question') ? $('#c4Question').value : '');
    setDuan('', '');
    computePan();
    renderTime(); renderCoins(); renderTossHint(); renderStack();
    const bits = vals.map(function (v) { return (v === 1 || v === 9) ? 1 : 0; });
    const ben = C.hexName(bits);
    const moving = vals.some(function (v) { return v === 9 || v === 6; });
    let bian = '';
    if (moving) {
      bian = C.hexName(vals.map(function (v, i) { return (v === 9 || v === 6) ? 1 - bits[i] : bits[i]; }));
    }
    return { ben: ben, bian: bian, label: label || '' };
  }

  function renderCast4() {
    const box = $('#c4Body');
    if (!box) return;
    const title = $('#c4Title');
    if (title) title.textContent = CAST4_LABEL[castMode] || '起卦';
    const q = '<label class="gz-f"><span>占问</span>' +
      '<input type="text" id="c4Question" placeholder="如 占财" maxlength="40" style="width:200px"></label>';
    let html = '';

    if (castMode === 'num') {
      html = '<div class="c4-row">' +
        '<label class="gz-f"><span>数一</span><input type="number" id="c4a" min="1" step="1" value="7"></label>' +
        '<label class="gz-f"><span>数二</span><input type="number" id="c4b" min="1" step="1" value="11"></label>' +
        q + '<button class="btn primary" id="c4Go">起　卦</button></div>' +
        '<div class="c4-tip">数一取上卦、数二取下卦（各除 8 取余，余 0 作 8 = 坤）；' +
        '两数之和除 6 取余为动爻（余 0 作 6）。</div>';
    } else if (castMode === 'bao') {
      html = '<div class="c4-row">' +
        '<label class="gz-f"><span>报数</span><input type="text" id="c4nums" placeholder="如 3 8　或　3 8 5" style="width:180px"></label>' +
        q + '<button class="btn primary" id="c4Go">起　卦</button></div>' +
        '<div class="c4-tip">报两数：前一数上卦、后一数下卦，合数除 6 定动爻；' +
        '报三数：第三数直接除 6 定动爻（余 0 作 6）。空格、逗号、顿号都行。</div>';
    } else if (castMode === 'time') {
      const pil = C.fourPillars(selectedDate || beijingNow());
      // fourPillars 只给 yearIdx（0..59），年支 = 索引 % 12
      const y = (pil.yearIdx % 12) + 1, mo = pil.monthZhi + 1, d = pil.dayZhi + 1, h = pil.hourZhi + 1;
      const up = trigramByNum(y + mo + d);
      const lo = trigramByNum(y + mo + d + h);
      const mv = ((y + mo + d + h) % 6) || 6;
      html = '<div class="c4-row">' + q + '<button class="btn primary" id="c4Go">按此刻起卦</button></div>' +
        '<div class="c4-tip">按四柱地支序数起卦（子1 丑2 … 亥12）：年 ' + y + '、月 ' + mo +
        '、日 ' + d + '、时 ' + h + '<br>' +
        '上卦 =（年+月+日）' + (y + mo + d) + ' 除 8 取余 → <b>' + up + '</b>　' +
        '下卦 =（年+月+日+时）' + (y + mo + d + h) + ' 除 8 取余 → <b>' + lo + '</b>　' +
        '动爻 = 总 ' + (y + mo + d + h) + ' 除 6 取余 → 第 <b>' + mv + '</b> 爻<br>' +
        '<span class="muted">本机没有农历表，故按四柱地支起卦；同一时刻在任何机器上结果一致。</span></div>';
    } else {
      html = '<div class="c4-row">' + q +
        '<button class="btn primary" id="c4Go">摇　卦</button>' +
        '<span class="muted">随机六爻，与三枚铜钱同概率（老阳 1/8、少阴 3/8、少阳 3/8、老阴 1/8）</span></div>';
    }
    html += '<div class="c4-out" id="c4Out"></div>';
    box.innerHTML = html;
    const go = $('#c4Go');
    if (go) go.onclick = runCast4;
  }

  function runCast4() {
    const out = $('#c4Out');
    const fail = function (m) { if (out) out.innerHTML = '<span style="color:#a83f39">' + m + '</span>'; };
    let vals = null, msg = '';

    if (castMode === 'num') {
      const a = parseInt(($('#c4a') || {}).value, 10);
      const b = parseInt(($('#c4b') || {}).value, 10);
      if (!(a > 0) || !(b > 0)) return fail('两个数都要填正整数。');
      const up = trigramByNum(a), lo = trigramByNum(b);
      const mv = ((a + b) % 6) || 6;
      vals = valsFromGua(up, lo, mv);
      msg = '数一 ' + a + ' → 上卦 <b class="gz-hi">' + up + '</b>；数二 ' + b +
        ' → 下卦 <b class="gz-hi">' + lo + '</b>；合数 ' + (a + b) + ' → 第 <b class="gz-hi">' + mv + '</b> 爻动';
    } else if (castMode === 'bao') {
      const raw = (($('#c4nums') || {}).value || '').trim();
      const nums = raw.replace(/[，、,;;\s]+/g, ' ').split(' ').filter(Boolean);
      if (nums.some(function (x) { return !/^\d+$/.test(x); })) return fail('只能填数字，用空格或逗号分隔。');
      if (nums.length < 2) return fail('至少报两个数（前一数上卦、后一数下卦）。');
      const a = parseInt(nums[0], 10), b = parseInt(nums[1], 10);
      const up = trigramByNum(a), lo = trigramByNum(b);
      const mv = (nums.length >= 3 ? ((parseInt(nums[2], 10) % 6) || 6) : (((a + b) % 6) || 6));
      vals = valsFromGua(up, lo, mv);
      msg = '报数 ' + nums.join('、') + ' → 上卦 <b class="gz-hi">' + up + '</b>、下卦 <b class="gz-hi">' + lo +
        '</b>、第 <b class="gz-hi">' + mv + '</b> 爻动';
    } else if (castMode === 'time') {
      const pil = C.fourPillars(selectedDate || beijingNow());
      // fourPillars 只给 yearIdx（0..59），年支 = 索引 % 12
      const y = (pil.yearIdx % 12) + 1, mo = pil.monthZhi + 1, d = pil.dayZhi + 1, h = pil.hourZhi + 1;
      const up = trigramByNum(y + mo + d), lo = trigramByNum(y + mo + d + h);
      const mv = ((y + mo + d + h) % 6) || 6;
      vals = valsFromGua(up, lo, mv);
      msg = '此刻 ' + gzPillarText(pil) + ' → 上卦 <b class="gz-hi">' + up + '</b>、下卦 <b class="gz-hi">' + lo +
        '</b>、第 <b class="gz-hi">' + mv + '</b> 爻动';
    } else {
      // 三枚铜钱独立掷六次：背数 3→老阳9、2→少阴0、1→少阳1、0→老阴6
      vals = [];
      for (let i = 0; i < 6; i++) {
        let backs = 0;
        for (let k = 0; k < 3; k++) if (Math.random() < 0.5) backs++;
        vals.push(backs === 3 ? 9 : backs === 2 ? 0 : backs === 1 ? 1 : 6);
      }
      msg = '电脑摇卦（三枚铜钱同概率）';
    }

    const r = applyCast4(vals, msg);
    if (out) {
      out.innerHTML = msg + '<br>本卦：<b class="gz-hi">' + r.ben + '</b>' +
        (r.bian ? '　之　<b class="gz-hi">' + r.bian + '</b>' : '（静卦）');
    }
  }

  /* ---------- 从截图导入排盘（本地系统 OCR → 解析 → 确认 → 装入） ----------
   *
   * 来历：王哥在「六爻排盘宝」里排好的盘只剩截图，要能直接搬进来。
   * 照六爻工坊的同一套思路（那儿是 ML Kit，这里用 Windows 自带的
   * Windows.Media.Ocr）：**只取不可推算的卦名与四柱**，六亲/纳甲/六神/
   * 伏神/旬空全交给引擎现算——OCR 读歪一个爻，整盘就全歪，不如重排。
   *
   * 流程故意做成「先给确认条、再装入」：OCR 必然有错字，让人过一眼
   * 比默默排出一张错盘安全得多（王哥最在意数据准确）。
   */
  let ocrLast = null;      // 上次解析结果，供「装入排盘」用

  function ocrSetState(msg, isErr) {
    const el = $('#ocrState');
    if (!el) return;
    el.textContent = msg || '';
    el.style.color = isErr ? '#a5352c' : '';
  }

  /* 把 bits（初→上）变成爻值：1 少阳 / 0 少阴 / 9 老阳动 / 6 老阴动 */
  function bitsToVals(bits, dong) {
    return bits.map(function (b, i) {
      const moving = (dong || []).indexOf(i + 1) >= 0;
      return b === 1 ? (moving ? 9 : 1) : (moving ? 6 : 0);
    });
  }

  /* 渲染解析预览：把「认到了什么」逐条摆出来，让人核对 */
  function renderOcrPreview(res, srcLabel) {
    const box = $('#ocrPreview');
    if (!box) return;
    const pil = res.pillars || {};
    const dongTxt = res.dong && res.dong.length ? res.dong.join('、') + ' 爻' : '（静卦）';
    const dongSrc = res.dongFrom === 'numgua' ? '读自「' + res.numCode + '卦」算字'
      : res.dongFrom === 'diff' ? '由本卦→变卦的差异反推'
      : res.dongFrom === 'glyph' ? '读自爻画旁的动爻符号' : '—';
    const solarTxt = res.solar
      ? (res.solar.y + '年' + res.solar.m + '月' + res.solar.d + '日 ' +
         (typeof res.solarHourZhi === 'number' && res.solarHourZhi >= 0
            ? '（' + C.ZHI[res.solarHourZhi] + '时）'
            : res.solar.hh + ':' + (res.solar.mm < 10 ? '0' : '') + res.solar.mm))
      : '（未认出）';
    const numTxt = res.numCode ? res.numCode + ' 卦'
      : (res.numCodeCalc ? res.numCodeCalc + ' 卦（按卦画反算）' : '（无）');

    let rows = '';
    rows += '<tr><td class="k">本卦</td><td class="v"><b>' + esc(res.benName || '（未认出）') + '</b></td></tr>';
    rows += '<tr><td class="k">变卦</td><td class="v">' + (res.bianName ? '<b>' + esc(res.bianName) + '</b>' : '（静卦 / 无）') + '</td></tr>';
    rows += '<tr><td class="k">数字卦</td><td class="v">' + esc(numTxt) + '</td></tr>';
    rows += '<tr><td class="k">动爻</td><td class="v">' + esc(dongTxt) + '　<span class="muted" style="font-size:12px">' + esc(dongSrc) + '</span></td></tr>';
    rows += '<tr><td class="k">四柱</td><td class="v">' +
      esc([pil.yearGZ || '—', pil.monthGZ || '—', pil.dayGZ || '—', pil.hourGZ || '—'].join('　')) + '</td></tr>';
    rows += '<tr><td class="k">阳历</td><td class="v">' + esc(solarTxt) + '</td></tr>';
    if (res.question) rows += '<tr><td class="k">占问</td><td class="v">' + esc(res.question) + '</td></tr>';
    if (res.method) rows += '<tr><td class="k">起卦方式</td><td class="v">' + esc(res.method) + '</td></tr>';

    let html = '<div class="ocr-h">识别结果（核对无误再装入）</div>' +
      '<table>' + rows + '</table>';

    if (res.warnings && res.warnings.length) {
      html += '<div class="ocr-warn">' + res.warnings.map(function (w) { return '· ' + esc(w); }).join('<br>') + '</div>';
    }

    html += '<div class="ocr-acts">' +
      '<button class="btn primary" id="btnOcrLoad"' + (res.ok ? '' : ' disabled') + '>装入排盘</button>' +
      '<button class="btn ghost" id="btnOcrCancel">放弃</button>' +
      '<span class="muted" style="font-size:12px">' + esc(srcLabel || '') + '</span>' +
      '</div>';

    if (res.raw) {
      html += '<details style="margin-top:8px"><summary class="muted" style="font-size:12px;cursor:pointer">看 OCR 原文（' +
        res.raw.split('\n').filter(Boolean).length + ' 行）</summary>' +
        '<div class="ocr-raw">' + esc(res.raw) + '</div></details>';
    }

    box.innerHTML = html;
    box.hidden = false;

    const load = $('#btnOcrLoad');
    if (load) load.onclick = function () { ocrLoadToPan(); };
    const cancel = $('#btnOcrCancel');
    if (cancel) cancel.onclick = function () { ocrClear(); };
  }

  function ocrClear() {
    ocrLast = null;
    const box = $('#ocrPreview');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    ocrSetState('');
  }

  /* 解析 → 预览。raw 是「top\tleft\ttext」多行（或纯文本，函数自己认） */
  function ocrHandleText(raw, srcLabel) {
    if (!LY.ocrPaipan) { ocrSetState('缺 core/ocr-paipan.js，无法解析', true); return; }

    /* 第一次解析只为拿卦名，算出两卦的 bits 再解析一次——
     * 「动爻 = 两卦差异」这条路要求先知道 bits，所以必须两趟。 */
    let res = LY.ocrPaipan.parse(raw);
    const bb = res.benName ? guaBitsByName(res.benName) : null;
    const xb = res.bianName ? guaBitsByName(res.bianName) : null;
    if (bb) res = LY.ocrPaipan.parse(raw, { benBits: bb, bianBits: xb });

    ocrLast = res;
    renderOcrPreview(res, srcLabel);

    if (!res.ok) {
      ocrSetState('没认出关键的卦名/日柱，看下面的提示', true);
    } else {
      ocrSetState('认到 ' + res.benName + (res.bianName ? ' 之 ' + res.bianName : '') + '，核对后装入');
    }
  }

  /* 「装入排盘」：走干支口径装盘——截图里给的是四柱，不是摇卦现场，
   * 走公历那条会拿当前时刻重算四柱，与截图上不符。 */
  function ocrLoadToPan() {
    const res = ocrLast;
    if (!res || !res.benName) { ocrSetState('没有可装入的卦', true); return; }
    const bits = guaBitsByName(res.benName);
    if (!bits) { ocrSetState('卦名无法转成六爻：' + res.benName, true); return; }

    setCastMode('ganzhi');
    const pil = res.pillars || {};
    if (typeof pil.yearIdx === 'number' && pil.yearIdx >= 0) gzState.yearIdx = pil.yearIdx;
    if (typeof pil.monthZhi === 'number' && pil.monthZhi >= 0) gzState.monthZhi = pil.monthZhi;
    if (typeof pil.dayIdx === 'number' && pil.dayIdx >= 0) gzState.dayIdx = pil.dayIdx;
    if (typeof pil.hourZhi === 'number' && pil.hourZhi >= 0) gzState.hourZhi = pil.hourZhi;
    /* 古籍的「起卦时间:2008年4月16日辰时」只给到日、时辰只给地支。
     * pil.hourGZ 认不出来（没有几点几刻，五虎遁也无从遁起），但时辰地支
     * 在原文里写着的，readHourZhiFromTime 已经把它取出来，这里补上——
     * 否则时柱空着，跟古籍原文对勘时少一柱。 */
    if (typeof res.solarHourZhi === 'number' && res.solarHourZhi >= 0) gzState.hourZhi = res.solarHourZhi;

    /* 「652卦」这行留到盘面上：古籍原文有算字的，照原文显示；
     * 原文没写的，由卦画+动爻反算一个，方便逐字对勘（见 numGuaCode）。 */
    gzState.numCode = res.numCode || res.numCodeCalc || '';

    /* 截图顶上那行「时间: 阳历2026年11月28日13时18分」要留下（年月日时）。
     * 排盘本身不用它——四柱已由干支指定，绝不由阳历反推（两个 App 的历法
     * 常有一两天差，一反推就把原盘的日辰改掉了）。它只干两件事：
     *   ① 在盘面上照原样显示出来，方便跟截图逐字对勘；
     *   ② 顺手把 selectedDate 拨到这个时刻，切「手动摇卦」时不必再手改。
     * res.solar 为空（图上就没印阳历）时置 null，别把上一张图的时刻留在这儿。 */
    gzState.solar = res.solar
      ? { y: res.solar.y, m: res.solar.m, d: res.solar.d, hh: res.solar.hh, mm: res.solar.mm }
      : null;
    if (gzState.solar) {
      try {
        selectedDate = C.dateOfWall({
          y: gzState.solar.y, m: gzState.solar.m, d: gzState.solar.d,
          h: gzState.solar.hh, min: gzState.solar.mm
        });
      } catch (e) { /* 历法表越界之类：阳历只作对照，拨不过去不影响排盘 */ }
    }

    gzState.yang = bits.map(function (b) { return b === 1; });
    gzState.moving = bits.map(function (b, i) { return (res.dong || []).indexOf(i + 1) >= 0; });
    gzRefresh();

    /* 六爻数据也要落到 records：否则「存入卦例库」拿不到爻值、
     * 画板/分享/断卦都当没起卦（按卦名起卦那条也是这么填的）。 */
    const vals = bitsToVals(bits, res.dong);
    records = vals.map(function (v) {
      return { coins: coinsFromVal(v), backs: v === 9 ? 3 : v === 1 ? 1 : v === 0 ? 2 : 0, val: v, mode: 'ocr' };
    });
    resetTossState();
    applyQuestionText(res.question || '');
    /* 识别到的占问要回填到**用户眼前那个框**：导入后自动跳回首页，人看到的是
     * 干支面板的 #gzQuestion（不是画板/按卦名那行的 #castQuestion）。
     * 2026-11-29 王哥那卦就是这么丢的：这里只填了 #castQuestion，干支面板的
     * 占问框空着，他手动补进去、再点存库，落库却是空串（列表显示「未注明所测」）。 */
    if (res.question) {
      if ($('#castQuestion')) $('#castQuestion').value = res.question;
      if ($('#gzQuestion')) $('#gzQuestion').value = res.question;
    }
    // 占问回填后，干支模式下由 computePan 统一排；断语跟着换新卦
    setDuan('', '');
    computePan();
    renderCoins(); renderTossHint(); renderStack();

    /* 把识别到的东西也写回干支面板的输入框，方便对照/微调 */
    if ($('#guaNameInput')) $('#guaNameInput').value = res.benName;
    if ($('#guaDongInput')) $('#guaDongInput').value = (res.dong || []).join('');

    const h = $('#byNameHint');
    if (h) {
      h.innerHTML = '<span style="color:#3f5a33">已从截图装入：' + esc(res.benName) +
        (res.bianName ? ' 之 ' + esc(res.bianName) : '') + '　·　' +
        esc([pil.yearGZ || '—', pil.monthGZ || '—', pil.dayGZ || '—'].join(' ')) +
        '　·　动爻 ' + (res.dong && res.dong.length ? esc(res.dong.join('、')) : '无') +
        '。盘已按干支口径排出，可在下方核对。</span>';
    }
    ocrSetState('已装入');
    /* 导入入口现在在「画板涂鸦」页里，盘却排在首页——不跳回去，人会以为没成功。
     * 与「个人卦例 → 装入」同一个处理（那里也踩过「点了没反应」）。 */
    if (typeof window.__lyOpenPane === 'function') window.__lyOpenPane('home');
    setTimeout(function () {
      const pc = $('#panCard');
      if (pc && !pc.hidden) pc.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  }

  /* 选图 → OCR → 解析（桌面壳里走系统 OCR；浏览器里只能读剪贴板图片） */
  function ocrFromPath(path, label) {
    if (!LY_FS || !LY_FS.available) { ocrSetState('这个环境不能跑系统 OCR（浏览器里请用「读剪贴板」，或直接粘贴文本）', true); return; }
    ocrSetState('正在识别…');
    LY_FS.ocr(path).then(function (body) {
      // 首行是 "SIZE\tw\th"，其余是 "top\tleft\ttext"
      const lines = String(body || '').split('\n').filter(function (l) {
        return l && !/^SIZE\t/.test(l);
      });
      if (!lines.length) { ocrSetState('系统 OCR 没读出任何文字——图片是不是太小/太糊？', true); return; }
      ocrHandleText(lines.join('\n'), label || '');
    }).catch(function (e) {
      ocrSetState('识别失败：' + (e && e.message ? e.message : e), true);
    });
  }

  function ocrPickFile() {
    if (!LY_FS || !LY_FS.available) {
      // 浏览器兜底：用 <input type=file> 选图——但浏览器没有系统 OCR，
      // 这条路只能拿到路径，仍得靠剪贴板粘贴文本，所以直接引导。
      ocrSetState('浏览器里没有系统 OCR：请用「读剪贴板」，或把识别文本粘贴到下方', true);
      return;
    }
    ocrSetState('选择图片…');
    LY_FS.pickImage().then(function (r) {
      if (!r || !r.path) { ocrSetState(''); return; }
      ocrFromPath(r.path, r.path.split(/[\\/]/).pop());
    }).catch(function (e) {
      const msg = String((e && e.message) || e);
      ocrSetState(msg === 'CANCEL' ? '' : ('选图失败：' + msg), msg !== 'CANCEL');
    });
  }

  /* 读剪贴板里的图（Win+Shift+S 截图后直接点）。浏览器里这条路也能用，
   * 但浏览器没有系统 OCR —— 只能把图存下来提示走桌面版。这里只做桌面壳。 */
  function ocrFromClipboard() {
    if (!LY_FS || !LY_FS.available) { ocrSetState('读剪贴板需要桌面版', true); return; }
    if (!navigator.clipboard || !navigator.clipboard.read) {
      ocrSetState('此环境不能读剪贴板', true); return;
    }
    ocrSetState('读剪贴板…');
    navigator.clipboard.read().then(function (items) {
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.types.indexOf('image/png') < 0) continue;
        return it.getType('image/png').then(function (blob) {
          const fr = new FileReader();
          fr.onload = function () {
            const b64 = String(fr.result).split(',')[1] || '';
            /* 图片得先落盘才能给系统 OCR：借「导出」通道写进 导出\ 目录，
             * 再拿路径去识别（壳的 saveExportB64 会返回完整路径）。 */
            const nm = '截图导入-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png';
            LY_FS.saveExportB64(nm, b64).then(function (p) {
              ocrFromPath(p, nm);
            }).catch(function (e) {
              ocrSetState('临时存图失败：' + (e && e.message ? e.message : e), true);
            });
          };
          fr.readAsDataURL(blob);
        });
      }
      ocrSetState('剪贴板里没有图片（先 Win+Shift+S 截一下）', true);
    }).catch(function () { ocrSetState('读剪贴板失败：请改用「选择截图」', true); });
  }

  /* 导入区的按钮全部走 document 级委托（2026-11-17）。
   * 为什么不直接拿节点绑：这块 UI 现在由 core/board.js 动态生成，
   * 而 app.js 的初始化可能早于 board.js 的 build()，直接 $() 会拿到 null，
   * 表现就是「按钮点了没反应」——本项目已经栽过这种时序坑。 */
  function ocrEnsureZone() {
    const z = $('#bdOcrZone');
    if (z) z.hidden = false;
    return z;
  }

  async function ocrFromClipboardText() {
    ocrEnsureZone();
    const ta = $('#bdOcrRaw');
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      ocrSetState('此环境不能读剪贴板文字，请手动粘贴到下面的框里', true);
      if (ta) ta.focus();
      return;
    }
    try {
      const t = await navigator.clipboard.readText();
      if (!t || !t.trim()) { ocrSetState('剪贴板里没有文字', true); return; }
      if (ta) ta.value = t;
      ocrHandleText(t, '剪贴板文本');
    } catch (e) {
      ocrSetState('读剪贴板失败：请手动粘贴', true);
      if (ta) ta.focus();
    }
  }

  document.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;

    if (t.closest('#bdOcrShot')) { ocrEnsureZone(); ocrPickFile(); return; }
    if (t.closest('#bdOcrText')) { ocrFromClipboardText(); return; }
    if (t.closest('#bdOcrPaste')) { ocrFromClipboardText(); return; }
    if (t.closest('#bdOcrClose')) {
      const z = $('#bdOcrZone');
      if (z) z.hidden = true;
      ocrSetState('');
      return;
    }
    if (t.closest('#bdOcrParse')) {
      const ta = $('#bdOcrRaw');
      const txt = ta ? String(ta.value || '') : '';
      if (!txt.trim()) { ocrSetState('框里还没有内容：把排盘文本粘进来', true); return; }
      ocrHandleText(txt, '粘贴的文本');
      return;
    }
    // 预览条里的「装入排盘 / 放弃」由 renderOcrPreview 自己绑，这里不拦
  });

  /* 贴图（Win+Shift+S 之后直接 Ctrl+V）：画板里贴图是当底图，
   * 这里不抢——只在导入区开着、且焦点不在文本框时才当作「要 OCR 这张图」。 */
  document.addEventListener('paste', function (e) {
    const z = $('#bdOcrZone');
    if (!z || z.hidden) return;
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image') === 0) {
        ocrFromClipboard();
        e.preventDefault();
        return;
      }
    }
  });

  // 供探针/画板直接喂文本调用
  window.__lyOcrText = ocrHandleText;

  function castByName() {
    const hint = $('#byNameHint');
    const name = ($('#guaNameInput').value || '').trim();
    const raw = ($('#guaDongInput').value || '').trim();
    if (!name) { hint.innerHTML = '<span style="color:#a83f39">请输入卦名。</span>'; return; }
    const bits = guaBitsByName(name);
    if (!bits) { hint.innerHTML = '<span style="color:#a83f39">未收录该卦名，请从下拉清单中选六十四卦之一。</span>'; return; }
    let dong = [];
    if (raw) {
      const parts = raw.replace(/[，、\s]+/g, ',').split(',').filter(Boolean);
      // P2-10：parseInt('3abc') === 3 会静默错排；动爻必须是纯数字。
      if (parts.some(function (s) { return !/^\d+$/.test(s); })) {
        hint.innerHTML = '<span style="color:#a83f39">动爻须为 1–6 的数字，多个以逗号分隔（如 3,4）。</span>';
        return;
      }
      dong = parts.map(function (s) { return parseInt(s, 10); });
      if (!dong.length || dong.some(function (n) { return !(n >= 1 && n <= 6); })) {
        hint.innerHTML = '<span style="color:#a83f39">动爻须为 1–6 的数字，多个以逗号分隔（如 3,4）。</span>';
        return;
      }
    }
    records = [];
    for (let i = 0; i < 6; i++) {
      const moving = dong.indexOf(i + 1) >= 0;
      const val = bits[i] === 1 ? (moving ? 9 : 1) : (moving ? 6 : 0);
      records.push({ coins: coinsFromVal(val), backs: val === 9 ? 3 : val === 1 ? 1 : val === 0 ? 2 : 0, val: val, mode: 'byname' });
    }
    resetTossState();
    // 现场模式下首摇会锁时刻；按卦名起卦不经过首摇，故补一次锁定，保持口径一致
    if (timeMode === 'live' && !timeLocked) {
      selectedDate = beijingNow(); timeLocked = true; lockedDate = selectedDate; renderTime();
    }
    // 三件套必须重渲染：resetTossState 已把 curCoins 重置为背背背、revealed 置空，
    // 但 DOM 仍是上一轮状态——爻位堆叠显示旧卦爻值（与排盘表矛盾）、
    // 铜钱残留上一爻的揭晓样式、提示文字陈旧。旧版只调 computePan()，
    // 用户看到的是「排盘表新、爻栈旧」的自相矛盾盘面。
    applyQuestionText($('#castQuestion') ? $('#castQuestion').value : '');
    setDuan('', '');
    computePan();
    renderCoins();
    renderTossHint();
    renderStack();
    hint.innerHTML = '已按「' + esc(name) + (dong.length ? '，动爻 ' + dong.join('、') : '，静卦') + '」起卦。' +
      (timeMode === 'live'
        ? '<div class="muted" style="margin-top:4px">复现古籍卦例需指定古占之日：点[切换补录模式]再改占问时刻。</div>'
        : '');
  }

  // ---------- 断卦 ----------
  /* 事由分两层，勿再合成一个字符串（2026-10-31）：
       userText()      用户亲手写的那句话，没有就空串；
       questionText()  交给规则链的题面（premise 的时间刻度、analyze 的 topic）；
       currentQuestion() 盘面文本里「所测：」一行，标签 + 原文，供人看。
     为什么要分开：固定事类原先只往规则链送硬编码短标签（「求财·买卖」），
     标签里没有「这个月」「明天」，premise 永远判不出明示刻度，只能按本类典型
     刻度兜底；同时 analyze 的 topic 恒为 undefined，「用神克世」只能给四类书证
     全摆一遍。天气与自定义能吃原文，固定五类不能，是不一致而非有意设计。
     注意：有原文时**只送原文**，不与标签拼接——标签里的「买卖」「官司」「医药」
     会抢先命中 premise 的 KEYWORD_PACKS，把用户真正问的事类的刻度顶掉。 */
  function userText() {
    const el = $('#useCustom');
    return el ? String(el.value || '').trim() : '';
  }
  const FIXED_LABEL = {
    '妻财': '求财·买卖', '官鬼': '功名·官司·疾病', '父母': '考试·文书',
    '子孙': '子女·医药', '兄弟': '朋友·竞争', 'shi': '自身运势', '天气': '天时·雨晴'
  };
  // 中-14（2026-11-03）：前提层的领域包 key 与断法层 domainBlock 取同一个推导——
  // 旧版前提层恒传 useSelect.value（__custom__），断法层却用 lastManualYong，
  // 同一题面两层对「本类事项刻度」给矛盾陈述（如手动指定用神为 shi 时，
  // 断法层走 shi 包『旬』，前提层回落 DEFAULT『月』）。
  function premiseDomainKey() {
    return (lastManualYong && $('#useSelect').value === '__custom__') ? lastManualYong : $('#useSelect').value;
  }

  // 类别的兜底标签：未填原文时用它，保证 premiseBlock 不因空串而整块消失（同旧行为）
  function domainLabel() {
    const t = $('#useSelect').value;
    if (!t) return '';
    if (t === '__custom__') return userText();
    const M = (C.DOMAIN_METHODS && C.DOMAIN_METHODS[t]) || null;
    const lab = (M && M.label) ? String(M.label).replace(/\s*·\s*/g, '·').trim() : '';
    return lab || FIXED_LABEL[t] || t;
  }
  // 给规则链的题面：原文优先；无原文退回标签（保留旧的前提预检块）
  function questionText() {
    return userText() || domainLabel();
  }
  // 盘面文本「所测：」一行：标签说明所选用神，原文是他的实际问题
  /* 把自由文本占问写进统一事由字段：分析层与断卦都从 currentQuestion() 取。
     干支排盘与「按卦名起卦」共用这一个入口，避免两套写法。 */
  function applyQuestionText(q) {
    q = String(q || '').trim();
    /* 空值也要显式清掉：换装下一则古籍卦例时，若它原文没记占问，
     * 不清就会把上一则的占问留在盘面首行（张冠李戴）。 */
    if (!q) {
      const sel = $('#useSelect');
      if (sel && sel.value === '__custom__') sel.value = '';
      const uc0 = $('#useCustom');
      if (uc0) { uc0.value = ''; uc0.hidden = true; }
      return false;
    }
    $('#useSelect').value = '__custom__';
    const uc = $('#useCustom');
    if (uc) { uc.value = q; uc.hidden = false; }
    return true;
  }

  function currentQuestion() {
    const t = $('#useSelect').value;
    if (!t) return fallbackVisibleQuestion();
    if (t === '__custom__') {
      /* 自定义类但补充框是空的：同样可能是「排盘后又改了占问框」，
       * 以可见框为准；两边都空就返回空串。 */
      return userText() || fallbackVisibleQuestion();
    }
    const lab = domainLabel(), u = userText();
    return u ? lab + '｜' + u : lab;
  }

  /* ---------- 盘面上那两个「占问」输入框的兜底 ----------
   *
   * 界面里有两个各自独立的占问框：
   *   #gzQuestion    干支排盘面板的「占问」（本卦那一行）
   *   #castQuestion  按卦名起卦那一行的「占问」
   * 它们只是「填写入口」，真正的题面字段是 #useSelect/#useCustom，由
   * applyQuestionText() 写入。而 applyQuestionText 只在**点排盘**时才被调用。
   *
   * 于是有个很自然的用法会丢占问（王哥 2026-11-29 就是这么丢的）：
   *   先点「排盘」→ 再回头在占问框里敲字 → 直接点「存入卦例库」
   * 盘面上明明写着占问，落库却是空串，列表显示「（未注明所测）」。
   * 这不是他没填，是填了没同步。存库/断言时都以可见输入框为准兜一层。
   *
   * 只在对应面板可见时读：切了口径，另一个框里可能还留着上一卦的字。 */
  function visibleQuestionInput() {
    const gz = $('#gzCard');
    const gzOn = gz && !gz.hidden;
    if (gzOn) return String(($('#gzQuestion') || {}).value || '').trim();
    return String(($('#castQuestion') || {}).value || '').trim();
  }

  /* 兜底值：可见框里有人写、且题面字段是空的，才用它，并回写到题面——
   * 回写是为了让断卦/AI 也拿同一句话，不然「存进库的」和「断的时候用的」不一致。 */
  function fallbackVisibleQuestion() {
    const v = visibleQuestionInput();
    if (!v) return '';
    const sel = $('#useSelect');
    const uc = $('#useCustom');
    if (sel) sel.value = '__custom__';
    if (uc) { uc.value = v; uc.hidden = false; }
    return v;
  }

  /* 固定事类的补充提示：锚点取自该类规程自己声明的 premise.anchors
     （domain-methods.js），不另起一套文案——规程要求「先区分收入、回款、
     单笔交易」，提示就直接问这一句。示例各配一条，避免提示读起来像表单标签。 */
  const SUPPLEMENT_EXAMPLE = {
    '妻财': '这笔货款本月能到账吗',
    '官鬼': '这次面试能进复试吗',
    '父母': '论文答辩能不能过',
    '子孙': '孩子的病几时能好',
    '兄弟': '这单会不会被同行截走',
    'shi': '这趟出差顺不顺利'
  };
  function supplementHint(t) {
    const M = (C.DOMAIN_METHODS && C.DOMAIN_METHODS[t]) || null;
    const anchors = (M && M.premise && M.premise.anchors) || [];
    const ex = SUPPLEMENT_EXAMPLE[t] || '';
    let s = anchors.length ? '可补：' + anchors.join('、') + '。' : '';
    if (ex) s += '例：' + ex + '（选填；填了才能判出时间刻度与占类口径）';
    else s += '可补充具体问题与时间范围（选填）';
    return s;
  }

  // ---------- 敏感问题确定性分流（core/sensitive.js） ----------
  // 只对「用户自己写下的事由」分流：固定事类的下拉标签（如「功名·官司·疾病」）
  // 带「疾病」二字纯属分类说明，拿它去分流会让每个选官鬼的人都吃到就医提示。
  // 2026-10-31 补充事由放开到全部事类后，判据由「选的是不是自定义」改成
  // 「有没有写下原文」——「官鬼 + 孩子发烧不退」也是用户自述，同样要过边界。
  let lastSensitive = null;
  function sensitiveDecision() {
    if (!HAS_ABSORB) return { category: 'not_sensitive', action: 'pass', urgent: false, message: '' };
    return C.classifySensitive(userText());
  }
  function renderSensitive() {
    const box = $('#senseBox'), btn = $('#btnAI');
    if (!box) return;
    const d = sensitiveDecision();
    lastSensitive = d;
    if (d.action === 'pass') {
      box.hidden = true; box.innerHTML = '';
      if (btn) btn.disabled = false;
      return;
    }
    box.hidden = false;
    // block 用告警框（朱红），advisory 用普通提示框
    box.className = d.action === 'block' ? 'ai-block warn' : 'verdict';
    box.innerHTML = (d.urgent ? '<b>⚠ 紧急　</b>' : '') + esc(d.message) +
      (d.action === 'block'
        ? '<div class="muted" style="margin-top:6px">此问已按安全边界拦截，不进入大模型断卦；排盘与旺衰粗判仍可查看。</div>'
        : '<div class="muted" style="margin-top:6px">可继续断卦，但断语不得写成医学诊断或替代现实处置。</div>');
    if (btn) btn.disabled = (d.action === 'block');
  }

  // ---------- 多选一问法检测（core/question-shape.js） ----------
  // 实测「是换医生还是不换还是先不治疗了」这类问法，两个模型断出相反建议：
  // 卦面无专爻代表各选项，各执一象必致分歧。此层只提示改问（趋势题 /
  // 定向假设题 / 决策树），永不拦截；同层还有一段「问法处理」指令随
  // 排盘文本入模，约束模型按条件决策树输出。
  function questionShapeDecision() {
    if (!HAS_SHAPE) return null;
    // 只看用户自己写下的事由：固定事类的下拉标签不是多选一问法。
    // 判据同 sensitiveDecision：有没有原文，而不是选的是不是自定义。
    const q = userText();
    if (!q) return null;
    try { return C.questionShape(q); } catch (e) { return null; }
  }
  function renderQuestionShape() {
    const box = $('#shapeBox');
    if (!box) return;
    const d = questionShapeDecision();
    if (!d || !d.shape) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.className = 'verdict';
    box.innerHTML = '<b>问法提示</b>　' + esc(d.hint).replace(/\n/g, '<br>');
  }

  function renderAnalysis() {
    const target = $('#useSelect').value;
    const list = $('#conclList');
    const vBox = $('#verdictBox');
    const customInput = $('#useCustom');
    /* 补充事由对所有事类开放（2026-10-31）：原先只给「自定义」与「天气」开,
       其余五类拿不到题面原文，premise 只能按典型刻度兜底、topic 恒缺。
       类别定用神，原文定题面——两件事本就分开，合在一个字符串里是 bug 来源。 */
    const needInput = !!target;
    customInput.hidden = !needInput;
    if (needInput) {
      customInput.placeholder = (target === '天气')
        ? '写明地点与日期，例如：明天新郑会下雨吗？（占雨以父母为用，断雨／阴云不雨／晴三档）'
        : (target === '__custom__')
          ? '例如：能否跳槽去新公司？孩子考研顺利吗？（旺衰粗判需选上方固定事类，此处交由 AI 细断）'
          : supplementHint(target);
    }
    renderSensitive();     // 每次改选事类都重算分流（含把拦截态解除）
    renderQuestionShape(); // 多选一问法检测同轮重算（改选固定事类即解除提示）

    /* 自定义事由：先按关键词推出用神（复用 domain-methods 的 INTENT_YONGSHEN），
       再走与固定事类完全相同的规则链。推不出关键词才退回通用次第。
       此前自定义一律 lastAnalysis=null，用神只能由模型自取，盘面也没有「用神：」行。
       2026-10-30：天气类由本处映射到父母——占雨以父母为用，但断法是三档现象判定，
       规程由 DOMAIN_METHODS['天气'] 给（见 buildPanText 的 domainBlock 调用）。 */
    let effTarget = target, customKw = '', isWeather = (target === '天气'), sug = null;
    if (isWeather) {
      effTarget = '父母';
    } else if (target === '__custom__') {
      sug = (pan && typeof C.suggestYongshen === 'function') ? C.suggestYongshen(userText()) : null;
      if (sug) {
        customKw = sug.kw;
        // analyze() 只认六亲名：天气类落到父母，其余照旧
        if (sug.rel === '天气') { effTarget = '父母'; isWeather = true; }
        else effTarget = sug.rel;
      }
    }
    /* 用神兜底下拉：关键词表推不出时不再静默置 lastAnalysis=null（盘面裸奔、用户只看到一行灰字），
       改为让用户自己指定用神——古法本就「按事取用」，指定比猜测准。
       选什么就按什么跑同一条规则链，盘面七块随之全部恢复。 */
    const ySel = $('#useYong');
    lastManualYong = '';
    if (ySel) {
      const needYong = (target === '__custom__' && !sug);
      ySel.hidden = !needYong;
      // 事由改到能推出关键词（或换到固定事类）时清掉旧的手动选择，
      // 否则下次遇到推不出的题会莫名其妙沿用上一次的用神
      if (!needYong) ySel.value = '';
      if (needYong && ySel.value) { effTarget = ySel.value; lastManualYong = ySel.value; }
      else if (needYong) effTarget = null;
    }

    if (!target || (target === '__custom__' && !customKw && !lastManualYong)) {
      // 空选 / 自定义但既无关键词可推、也未手动指定用神
      list.innerHTML = '<li>选择所测之事，先观用神旺衰。通用次第：一观世爻旺衰，二观用神与世应，三审动爻生克，四定旬空月破与应期。</li>' +
        (target === '__custom__' ? '<li>自定义未能从描述中推定用神：请在上方「用神」下拉里直接指定一个六亲，' +
          '或用事由补写明确事类（如「求财」「考试」「官司」「下雨」），或改选上方对应类别。</li>' : '');
      vBox.hidden = true; lastBullets = [];
      // 清空旧分析：否则断后审查会拿「上一次所选事类」的 judgments
      // 去撞自定义事由的断语，必然误报（如旧选妻财、新问跳槽取官鬼）。
      lastAnalysis = null;
      renderYingqi(null);
      return;
    }
    if (!pan) {
      list.innerHTML = '<li>先完成起卦，再选所测之事。</li>';
      vBox.hidden = true; lastBullets = []; lastAnalysis = null;
      renderYingqi(null);
      return;
    }
    /* 事由原文一并交给规则链：「用神克世」的吉凶随占类翻转（求财必得／行人即归／
       医药即愈／功名非祸即灾），没有事由就只能给全量书证。
       2026-10-31：此前只有自定义与手动指定用神才带 topic，固定五类恒为 undefined,
       于是选了「妻财」也只能拿到四类书证全摆一遍。改为任何事类只要写下原文就带,
       用神仍由所选类别定（不受原文影响），topic 只影响措辞分流。 */
    const hasTopic = !!(customKw || lastManualYong || userText());
    const res = C.analyze(pan, effTarget, hasTopic ? { topic: questionText() } : undefined);
    if (lastManualYong) {
      const yname = res.yongshen ? res.yongshen.type : lastManualYong;
      res.bullets.unshift('自定义事由未能由关键词推定用神，已按手动指定的「' + yname +
        '」为用（占类取舍本在人为；若取错，改选上方用神即按新用神重算）');
    }
    if (customKw) {
      const yname = isWeather ? '父母（雨）' : (res.yongshen ? res.yongshen.type : effTarget);
      // 推断必须能自证：把取用的理由（为什么是这个六亲）写在页面上，
      // 用户才判断得出「它是不是把我的问题听错了」。旧版只说「按关键词推定」，
      // 推错时（如「我妈的身体」判成世爻）用户看不出错在哪。
      const why = (sug && sug.why) ? '（' + sug.why + '）' : '';
      let line = '自定义事由按「' + customKw + '」推定为「' + yname + '」用神' + why +
        '；规则链已按此取用，若卦理显见他亲更切，可在追问中说明理由改取';
      // 占类本身有两解时把次选一并摆出（如占婚：男占妻财、女占官鬼），
      // 不让页面假装唯一——武断地藏起另一解，比让用户自己选更容易断错。
      if (sug && sug.alts && sug.alts.length) {
        line += '。另有一解：' + sug.alts.map(function (a) {
          return '「' + (a.rel === 'shi' ? '世爻' : a.rel) + '」' + (a.why ? '（' + a.why + '）' : '');
        }).join('、') + '，可在上方「用神」下拉改选';
      }
      res.bullets.unshift(line);
    }
    if (isWeather) {
      // 占天时不论吉凶，只论现象成否：把口径写在页面首条，与 domainBlock 的【结论语义】呼应。
      // 「事体难成」「诸占大凶」是规则链按通用吉凶口径写的，占天时只取其中的生克事实
      // （谁克父母、用神旺静与否），不取吉凶措辞——不说这一句，模型会把「诸占大凶」读成
      // 「不宜出行」，正是两份报告里「凶→无雨」误推的来源之一。
      res.bullets.unshift('占天时：以父母为雨、子孙为晴、妻财为云雾、兄弟为风、官鬼为雷雨之源；' +
        '断「有雨／阴云不雨／晴明」三档，不判吉凶。下方「事体难成」「诸占大凶」等为通用吉凶判语，' +
        '本占类只取其生克事实，不取其吉凶之义');
    }
    lastBullets = res.bullets;
    lastAnalysis = res;
    // P2-FE-3（2026-11-03）：bullets 入 innerHTML 前过 esc——全仓纪律
    // 「外部文本进 DOM 前先转义」。已核实当前不可利用（topic 从不回显、
    // customKw 为固定表键），但分享还原路径会把 d.question 灌进同一条链，
    // 纪律上不留这个 sink。（test-shake.js 不在本次允许修改的文件列表，
    // 对应 UI 断言未补，见修复汇报。）
    list.innerHTML = res.bullets.map(function (b) {
      return '<li' + (b.indexOf('⚠') >= 0 ? ' class="warn"' : '') + '>' + esc(b) + '</li>';
    }).join('');
    vBox.hidden = false;
    // 应期三层展示（主应期 / 辅助节点 / 风险窗口）：结构化视图优先，
    // 老版本引擎（无 yingqiLayers）自动回落到扁平线索，不因字段缺失而空白。
    const LAYER_LABEL = { main: '主应期', auxiliary: '辅助节点', risk: '风险窗口' };
    const ly = res.yingqiLayers;
    let yq = '';
    if (ly && (ly.main.length || ly.auxiliary.length || ly.risk.length)) {
      yq = ['main', 'auxiliary', 'risk'].filter(function (k) { return ly[k] && ly[k].length; })
        .map(function (k) {
          return '<div class="muted" style="margin-top:4px">' + LAYER_LABEL[k] + '：' + esc(ly[k].join('；')) + '</div>';
        }).join('');
    } else if (res.yingqiClues && res.yingqiClues.length) {
      yq = '<div class="muted" style="margin-top:6px">应期线索：' + esc(res.yingqiClues.join('；')) + '</div>';
    }
    // P2-FE-3（2026-11-03）：verdict 同样过 esc 再入 innerHTML（见上方 bullets 处注释）
    vBox.innerHTML = '<b>粗判（' + TREND_LABEL[res.trend] + '）</b>　' + esc(res.verdict) + yq;
    renderYingqi(res.yingqiWindow);
  }

  // ---------- 应期窗口（core/yingqi-window.js） ----------
  // 展示「区间 + 置信度 + 依据 + 下调原因」。与旺衰粗判分开一栏，是因为二者性质不同：
  // 粗判答「成不成」，应期答「什么时候能验」——后者是本项目唯一可被事后核对的对象
  // （回执分桶统计的横轴就是它）。blocked 时不写「近期」兜底，直接说明为何不立应期。
  function renderYingqi(w) {
    const box = $('#yingqiBox');
    if (!box) return;
    if (!w) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    // 置信度徽标刻意不套「成/败」的红绿色：那两色在本页表示事之成败，
    // 借来标置信会被读成吉凶（高置信≠吉）。此处只用中性徽标 + 明确措辞。
    const badge = '<span class="oc-badge" title="盘面要素的自洽程度，不是命中概率">置信' +
      esc(w.confidence === '中' ? '中等' : w.confidence) + '</span>';
    box.innerHTML = '<b>应期窗口</b>　' + esc(w.text.replace(/^应期：/, '')) + '　' + badge +
      (w.basis && w.basis.length
        ? '<div class="muted" style="margin-top:6px">依据：' + esc(w.basis.join('；')) + '</div>' : '') +
      (w.downgrades && w.downgrades.length
        ? '<div class="muted" style="margin-top:4px">下调原因：' + esc(w.downgrades.join('；')) + '</div>' : '') +
      '<div class="muted" style="margin-top:4px;font-size:12px">区间由出空／冲空／值日／出月／逢冲等盘面要素换算；' +
      '置信度只表示要素之间的自洽程度，不是命中概率。</div>';
  }
  // 换事类即清空手动用神：否则「上次自定义选了父母」会带进下一个不相关的事由。
  // 补充事由同样要清：旧原文属于旧问题，留着会让「这笔货款何时到」去当官鬼的题面。
  $('#useSelect').onchange = function () {
    const ys = $('#useYong'); if (ys) ys.value = '';
    const uc = $('#useCustom'); if (uc) uc.value = '';
    renderAnalysis();
    // 只在「自定义」时抢焦点（那里必须输入才能定用神）；固定事类的补充是选填，
    // 每选一类就弹软键盘会打断选类动作，移动端尤甚。
    if ($('#useSelect').value === '__custom__' && uc && uc.hidden === false) uc.focus();
  };
  // 手动指定用神：选了立刻按新用神重跑规则链（不必再点别的）
  $('#useYong').onchange = function () { renderAnalysis(); };
  // 自定义事由逐字输入即重算分流：写到「能不能活多久」这类词时立刻拦截，
  // 不必等点击断卦才提示（粗判不重算——自定义本就不作旺衰粗判）。
  // 自定义事由逐字输入：立刻重算分流；用神推断加 250ms 防抖，避免每敲一个字重排规则链
  let customTimer = null;
  $('#useCustom').oninput = function () {
    renderSensitive();
    renderQuestionShape();
    clearTimeout(customTimer);
    customTimer = setTimeout(renderAnalysis, 250);
  };

  // ---------- 排盘文本（复制与 AI 共用） ----------
  // 同盘追问时给模型的提示（R5）：上一轮已给的应期 + 本轮补充把跨度改成了什么。
  // 由 sendChat 在发请求前写入、断卦入口清空——buildPanText 本身不知道该不该带历史。
  let followUpNote = '';

  function buildPanText(forAI) {
    const pil = pan.pillars;
    let txt = '【六爻排盘】\n';
    if (pil.ganzhiMode) {
      // 干支口径：不能写「时间：2026-…（北京时间）」——四柱并非由公历推得，
      // 写公历会让人以为两者对得上（实际常常对不上，这正是干支排盘的用途）。
      // 例外：截图/文本导入的盘本来就带着图上印的阳历，照抄，并注明是原文。
      /* 例外：截图/文本导入的盘本来就带着图上印的阳历，古籍卦例也可能从原文
       * 抽出占卦那天，照抄，并注明出处（截图的写截图，古籍的写原文）。 */
      if (pan.solarText) {
        txt += '阳历：' + pan.solarText + '（' + (SOLAR_SRC_TEXT[pan.solarSrc] || SOLAR_SRC_TEXT.shot) + '）\n';
      }
      txt += '时间：' + gzPillarText(pil) + '（干支排盘，不经公历换算；旬空' + pil.kongStr + '）\n';
    } else {
      /* 手动摇卦：公历就是占卦那一刻，所以它既是「时间」也是「阳历」。
       * 阳历那一行照样单列出来，跟古籍版式上的行保持一一对应
       * （复制/分享出去的文本与屏幕上看到的必须是同一份）。 */
      if (pan.solarText) {
        txt += '阳历：' + pan.solarText + '（' + (SOLAR_SRC_TEXT[pan.solarSrc] || '占卦时刻') + '）\n';
      }
      txt += '时间：' + fmtDT(selectedDate) + '（北京时间；' + pil.yearGZ + '年 ' + pil.monthGZ + '月 ' + pil.dayGZ + '日 ' + pil.hourGZ + '时，旬空' + pil.kongStr + '）\n';
    }
    if (pil.outOfTable) txt += '注：该年超出节气时刻表覆盖范围（1900–2100），月柱与年柱按典型交节日近似（±2 日以内），日柱与时柱为精确值。\n';
    const q = currentQuestion();
    if (q) txt += '所测：' + q + '\n';
    txt += '本卦：' + pan.benName + '（' + pan.palace + '宫·' + pan.palaceWx + '）' +
      (pan.hasBian ? ' 之 ' + pan.bianName + '（' + pan.bianPalace + '宫）' : '（静卦）') + '\n';
    // 用神由规则链先定，明确写进盘面文本：模型自取用神是断错整盘的首要来源。
    if (lastAnalysis && lastAnalysis.yongshen) {
      const y = lastAnalysis.yongshen, yl = y.line;
      txt += '用神：' + y.type + ' ' + (yl.gan || '') + yl.zhi + '（' + LINE_NAMES[yl.pos] + '，' + yl.wx +
        '，' + y.wang + '，' + (yl.moving ? '发动' : '安静') + (yl.isFu ? '，伏神' : '') + '）\n';
    }
    // 卦型行：六冲/六合/游魂/归魂/相变——确定性陈述（与 ruleGuaXing 同一判定，非推断）
    // typeof 守卫与 371/518 行同风格：ruleGuaXing 与核心守卫已覆盖的 analyze 同在
    // analyze.js（同生同灭），实际不会缺；此处对齐代码风格（2026-10-21 审计修正）。
    const gxRules = (typeof C.ruleGuaXing === 'function' ? C.ruleGuaXing(pan) : []).map(function (j) { return j.rule; });
    if (gxRules.length) txt += '卦型：' + gxRules.join('、') + '\n';
    txt += '六神　伏神　本卦　　　世应　变爻\n';
    for (let i = 5; i >= 0; i--) {
      const L = pan.lines[i];
      const sym = L.yang ? '━━━' : '─ ─';
      const mark = L.old === 9 ? '○' : L.old === 6 ? '✕' : ' ';
      txt += (L.beast + '　　').slice(0, 4) + ' ' +
        (L.fu ? L.fu.lq + L.fu.zhi : '　　') + '　' +
        L.lq + L.gan + L.zhi + sym + mark + '　' +
        (L.shi ? '世' : L.ying ? '应' : '　') + '　' +
        (L.moving && L.bian ? L.bian.lq + L.bian.gan + L.bian.zhi : '') + '\n';
    }
    if (lastBullets.length) {
      txt += '\n【旺衰粗判（规则链 · 非评分制）】\n';
      lastBullets.forEach(function (b) {
        txt += '- ' + b.replace(/<[^>]+>/g, '') + '\n';
      });
    }
    // 爻位状态：逐爻的月破／日冲／旬空是硬事实，模型只能采纳、不能重算。
    // 只给 AI 版（forAI），人工复制文本保持简洁。
    if (forAI && typeof C.lineStates === 'function') {
      const rs = C.lineStates(pan);
      if (rs && rs.length) {
        txt += '\n【爻位状态（规则链 · 非推断）】\n';
        rs.forEach(function (r) { txt += '- ' + r.text + '\n'; });
        txt += '- 本节为确定性标记，须原样采纳：月破真假、日冲属暗动/日破/冲散已由规则链定死，' +
          '不得以「旺衰另算」为由改判，也不得把旺相逢冲写作日破。\n';
      }
    }
    // 应期窗口：由规则链把出空／冲空／值日／出月／逢冲换算成具体天数。
    // 不注入这一段时，模型只能写「近期会有变化」——线索里没有时间刻度，
    // 它没法更具体。注入后模型的任务从「猜时间」变为「解释这个区间」。
    if (lastAnalysis && lastAnalysis.yingqiWindow) {
      const w = lastAnalysis.yingqiWindow;
      txt += '\n【应期窗口（规则链换算 · 非推断）】\n' + (typeof C.yingqiText === 'function' ? C.yingqiText(w) : w.text) + '\n';
      txt += '- 区间由盘面要素（出空／冲空／值日／出月／逢冲／引拔）换算而来；置信度表示这些要素的自洽程度，不是命中概率。\n';
      if (forAI) {
        txt += '- 正文与「应期」行须落在该区间内，并沿用其置信度；若认定区间有误，须指明依据与上述哪一条要素冲突，' +
          '不得只写「近期」「不久」这类无法核对的措辞。\n';
      }
    }
    if (forAI && lastAnalysis && lastAnalysis.trend) {
      // 引擎判定：aggregateTrend 的确定性结论。旧版算出了 trend 却从不注入，
      // 模型无从得知，于是同一张盘、同一 provider 两次调用可断出相反结论
      // （2026-10-21 实测：一次「平」、一次「凶」，第二条与引擎自身判定相反）。
      // 注入 + 【结论对齐】契约 = 让「结论」行有锚点；仍允许分歧，但必须显式标注。
      txt += '\n【引擎判定（确定性 · 非推断）】' + lastAnalysis.trend + '\n';
      txt += '- 由规则链 aggregateTrend 依本仓已定流派口径算出，与上「旺衰粗判」同源；正文「结论」行须与之同向。\n';
      txt += '- 若认定该判定有误，须先引古法原文说明理由，并在结论行后括注「（与引擎分歧：引擎判' +
        lastAnalysis.trend + '，此处判X）」，不得静默给出相反结论。\n';
    }
    if (forAI && followUpNote) txt += '\n' + followUpNote + '\n';
    if (forAI && HAS_PREMISE) {
      // 前提预检（core/premise.js）：五类通用前提的明示/缺项、口径歧义与应期刻度。
      // 只陈述「题面命中了什么词」，不做推断；模型据此决定要不要给条件分支。
      // 放在领域方法之前：先定「这件事的时间刻度与缺项」，再谈看盘次序。
      // 第三参：本次盘面是否带了引擎的日级节点窗口（有则预检块补一行「窗口是节点、不是应期」，
      // 否则模型要么违背窗口、要么把节点当日期，前端一致性校验会判它冲突）。
      const w = lastAnalysis && lastAnalysis.yingqiWindow;
      /* 第二参是 domainKey（定领域包），第一参是题面原文（定时间刻度与关键词包）。
         2026-10-31 前第一参传的是固定类的硬编码短标签，标签里没有「这个月」「明天」,
         spanOf 永远判不出明示刻度，预检恒写「未见明示 → 按本类典型刻度兜底」。
         现改为原文优先、无原文才退回标签——退回时行为与旧版完全一致。 */
      const pb = C.premiseBlock(questionText(), premiseDomainKey(),
        { dayNodeWindow: !!(w && (w.dayLo || w.dayHi)) });
      if (pb) txt += '\n' + pb;
    }
    if (forAI && HAS_ABSORB) {
      // 领域分析方法注入：只规定看盘次序与常见误判，不预设吉凶，也不得被当成古籍引文。
      // 手动指定用神时改用该六亲的专门规程，否则「项目能不能上线」只能拿到自定义通用次第。
      const domKey = (lastManualYong && $('#useSelect').value === '__custom__') ? lastManualYong : $('#useSelect').value;
      const blk = C.domainBlock(domKey, userText());
      if (blk) txt += '\n' + blk;
      // 多选一问法处理指令：模型须按条件决策树输出，不得强制站队——
      // 实测此类问法两模型各执一象，断出完全相反的建议。
      const shape = questionShapeDecision();
      if (shape && shape.aiNote) txt += '\n' + shape.aiNote + '\n';
      const d = sensitiveDecision();
      if (d.action === 'advisory') txt += '\n【现实边界提示】' + d.message + '\n';
      // 契约：盘面事实不可改写，传统推断可自由但不得与盘面矛盾。
      txt += '\n【契约】「卦象」「卦型」「旺衰粗判」三节为确定性结果：六亲、纳甲、世应、动爻、旬空、月破、卦型' +
        '不得改写或重新推算。吉凶、应期与取象可作传统推断，但每一条都须与上述盘面事实一致。\n';
    }
    if (!forAI) txt += '\n请依京房纳甲六爻法通盘断卦：世应关系、动爻生克、用神取舍、应期推断，并给出白话结论。';
    return txt;
  }

  // ---------- 复制文本 ----------
  $('#btnCopy').onclick = function () {
    if (!pan) return;
    const txt = buildPanText(false);
    const done = function () {
      const btn = $('#btnCopy'); if (!btn) return;
      // 原始文案缓存到 dataset：旧版在 done() 里读 btn.textContent，
      // 连点两次时第二次读到的是第一次刚改成的「已复制 ✓」，
      // 其还原定时器最终把按钮永久停在「已复制 ✓」，原文案丢失。
      if (!btn.dataset.label) btn.dataset.label = btn.textContent;
      btn.textContent = '已复制 ✓';
      setTimeout(function () { btn.textContent = btn.dataset.label; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done).catch(function () { fallbackCopy(txt); done(); });
    } else { fallbackCopy(txt); done(); }
  };
  // ---------- 分享链接（core/share.js） ----------
  // 只序列化「种子」：占时（北京墙上时间，分钟级）+ 六爻爻值 + 所测之事 + 用神类别。
  // 断语不进链接：同一盘在任何浏览器重算必得同一盘（确定性），而断语是条件生成，
  // 塞进 URL 会让链接变成「别人家模型当时怎么说的」的二手存档。
  function currentShareCode() {
    if (!HAS_SHARE || !pan || records.length !== 6) return '';
    const useVal = $('#useSelect').value;
    return C.encodeCast({
      time: selectedDate,
      vals: records.map(function (r) { return r.val; }),
      use: useVal,
      // 补充事由对所有事类都成立（2026-10-31）：固定类写了「这笔货款本月能到吗」
      // 也必须随链接走，否则收链方看到的只是「求财·买卖」四个字。
      question: userText()
    });
  }
  $('#btnShare').onclick = function () {
    const btn = $('#btnShare'), hint = $('#shareHint');
    if (castMode === 'ganzhi') {
      // 分享码的种子是「占时（北京墙上时间）＋六爻爻值」，干支盘没有可逆的公历占时，
      // 存进去再还原必然得到另一张盘——宁可不给，也不给一张错的。
      if (hint) hint.textContent = '干支排盘不记公历时刻，分享码只能存「占时＋爻值」，故干支模式暂不支持分享链接。可改用「复制排盘文本」转发。';
      return;
    }
    if (!pan || records.length !== 6) {
      if (hint) hint.textContent = '先完成起卦，再分享盘面。';
      return;
    }
    const code = currentShareCode();
    if (!code) {
      if (hint) hint.textContent = '当前盘面无法生成分享参数（占时超出 1900–2100 或爻值异常）。';
      return;
    }
    const url = C.shareUrl(code);
    const done = function () {
      btn.textContent = '已复制 ✓';
      if (hint) hint.textContent = '链接只含占时、爻值与所测之事，不含任何断语；打开方看到的盘与本地逐字一致。注意：所测之事的原文会随链接公开（base64 不是加密），涉及隐私请勿分享。';
      setTimeout(function () { btn.textContent = '复制分享链接'; }, 1500);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done).catch(function () { fallbackCopy(url); done(); });
    } else { fallbackCopy(url); done(); }
  };

  function fallbackCopy(txt) {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta);
    ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
  }

  /* ---------- AI 输出复制按钮 ----------
     断语正文含引号、换行、尖括号，用 data-* 属性传递还得再转义一层，易写错；
     故按钮只作触发器，原文由闭包持有。host 为按钮的挂载容器（列头 / 消息气泡）。 */
  function attachCopyBtn(host, text) {
    if (!host) return null;
    const prev = host.querySelector('[data-copy]');
    if (prev && prev.parentNode) prev.parentNode.removeChild(prev);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-btn';
    btn.setAttribute('data-copy', '1');
    btn.textContent = '复制';
    // 连点两次时不能读已被改写的按钮文案，故还原定时器固定用「复制」
    btn.onclick = function (ev) {
      if (ev && ev.stopPropagation) ev.stopPropagation();   // 卦例项/列头有父级点击
      const txt = String(text == null ? '' : text);
      if (!txt) return;
      btn.textContent = '已复制 ✓';
      btn.classList.add('done');
      clearTimeout(btn._copyTimer);
      btn._copyTimer = setTimeout(function () {
        btn.textContent = '复制'; btn.classList.remove('done');
      }, 1500);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).catch(function () { fallbackCopy(txt); });
      } else { fallbackCopy(txt); }
    };
    host.appendChild(btn);
    return btn;
  }
  // 模型列头：按钮挂在列头右侧（列体由 renderCols 生成，head 是 body 的兄弟节点）
  function colHeadOf(model) {
    const body = colBody(model);
    return body && body.parentNode ? body.parentNode.querySelector('.ai-col-head') : null;
  }

  // ---------- AI 断卦 / 进阶探讨 / 卦例库（多模型对比） ----------
  // 模型清单：初始为内置默认，页面加载后从 /api/models 动态拉取（GPT 清单由后台 GPT_MODELS 变量驱动）
  let MODELS = [
    { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash', pv: 'Google', tip: '快 · 偶发断稿' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash', pv: 'Google', tip: '高峰易过载' },
    { id: 'deepseek-flash', label: 'DeepSeek V4.1 Flash', pv: 'DeepSeek', tip: '1017 快照' }
  ];
  // 默认模型（2026-10-21 调整）：3.6 → 3.8。
  // 实测 13 次首轮断卦，gemini-3.6-flash 有 6 次断在句中（46%），gemini-3.8-flash
  // 六次全部成篇。默认配置不该选那个「一半概率给半篇」的。
  const DEFAULT_MODELS = ['gemini-3.8-flash', 'deepseek-flash'];

  // 已知模型的特性提示；后台自定义的模型名无提示
  const MODEL_TIPS = {
    // 「快」是真的快（8–20 s），但实测 46% 断在句中，标签不能只写优点
    'gemini-3.6-flash': '快 · 偶发断稿',
    'gemini-3.8-flash': '高峰易过载',
    'deepseek-flash': 'V4.1 · 1017',
    'gpt-6-luna': '便宜 · 快',
    'gpt-6-sol': '均衡',
    'gpt-6-astra': '最强 · 贵'
  };

  // 模型名美化：gemini-3.6-flash → Gemini 3.6 Flash；gpt-6-luna → GPT 6 Luna
  function modelLabel(id) {
    const parts = id.split('-');
    if (parts[0] === 'gpt' || parts[0] === 'o1' || parts[0] === 'o3') {
      return parts[0].toUpperCase() + ' ' + parts.slice(1).join(' ');
    }
    return parts[0].charAt(0).toUpperCase() + parts[0].slice(1) +
      (parts.length > 1 ? ' ' + parts.slice(1).join(' ') : '');
  }

  /* 残篇补发用哪个模型：优先同供应商的兄弟模型，gemini 家族优先 3.8。
     理由（2026-10-21 实测，n=13）：gemini-3.6-flash 有 46% 断在句中，用**同一个**
     模型重跑仍有一半概率撞同一处；gemini-3.8-flash 六次全部成篇。
     补发是为了拿到完篇，不是为了复现失败——所以能换就换。
     没有兄弟模型（如 deepseek 单模型）时原地重跑，行为同旧版。 */
  function retryModelFor(m) {
    const cur = MODELS.filter(function (x) { return x.id === m; })[0];
    if (!cur || !cur.pv) return m;
    // 只在「有实测更稳的兄弟」时才换。反过来的情况（3.8 残篇 → 换 3.6）是降级，
    // 宁可原地重跑：不能为了换而换，把稳定模型换成 46% 断稿的那个。
    const stable = MODELS.filter(function (x) {
      return x.pv === cur.pv && x.id !== m && x.id === 'gemini-3.8-flash';
    })[0];
    return stable ? stable.id : m;
  }

  /* 残篇补发该用哪个模型（2026-10-30）。
     retryModelFor 只解决「同供应商有更稳的兄弟」，对 deepseek 这种单模型供应商
     直接返回自己 —— 于是「deepseek 首稿断在 1000 字 → 补发又用 deepseek 从头重跑」。
     而补发的时间预算（AI_RETRY_DEADLINE 180s）连它一次完整生成都不够
     （首字节 60~90s + 长正文），第 2、3 次 attempt 只剩 AI_RETRY_MIN_TIMEOUT 的 15s，
     必然秒败。用户侧看到的就是「连续 3 次尝试都没有拿到完整断语」——
     三次都是在重跑同一件第一次就没做完的活，不是模型三次都拒绝。
     这里补上「兄弟模型不存在时换一家」：deepseek → gemini-3.6-flash（52s 完篇）。
     但 gemini 家族**不换**：3.8 残篇时 fallbackModelFor 会优先挑 3.6，
     而 3.6 的残篇率是 46%，属于降级，宁可原地重跑。 */
  function repairModelFor(m) {
    const sib = retryModelFor(m);
    if (sib !== m) return sib;
    const cur = MODELS.filter(function (x) { return x.id === m; })[0];
    if (!cur || cur.pv === 'Google') return m;
    const fb = fallbackModelFor(m);
    return fb || m;
  }

  /* 「这个模型压根不产出正文」时的替补（2026-10-28）。
     与 retryModelFor 分工不同：那个只在同供应商里挑「更稳的兄弟」（gemini 3.6→3.8），
     对 deepseek 这种单模型供应商等于原地重跑，重试十次也是十次一样的空转。
     这里要的是「换一家能出正文的」，优先级：
       ① 实测稳定档 gemini-3.6-flash（2026-10-28 AI Gateway 日志：同一盘面 52s 完篇）；
       ② 同供应商其它模型；③ 任一可用模型（后台未配 key 的 configured=false 排除）。 */
  function fallbackModelFor(m) {
    const usable = MODELS.filter(function (x) { return x.id !== m && x.configured !== false; });
    const preferred = usable.filter(function (x) { return x.id === 'gemini-3.6-flash'; })[0];
    if (preferred) return preferred.id;
    const cur = MODELS.filter(function (x) { return x.id === m; })[0];
    const same = cur ? usable.filter(function (x) { return x.pv === cur.pv; })[0] : null;
    if (same) return same.id;
    return usable.length ? usable[0].id : '';
  }

  function applyModels(list) {
    if (!Array.isArray(list) || !list.length) return;
    MODELS = list.map(function (m) {
      return {
        id: m.id,
        pv: m.pv || '',
        configured: m.configured !== false,
        label: modelLabel(m.id),
        tip: (m.configured === false) ? '后台未配 key' : (pick(MODEL_TIPS, m.id) || '')
      };
    });
    // 合并而非覆盖：清单异步返回期间用户已点选的模型不得被静默丢弃
    const current = (selModels || []).filter(function (id) {
      return MODELS.some(function (x) { return x.id === id; });
    });
    loadSelModels().forEach(function (id) {
      // 本地保存的是上一次清单，后台下架模型后不得再把它加回请求队列。
      if (MODELS.some(function (x) { return x.id === id; }) && current.indexOf(id) < 0) current.push(id);
    });
    const defaults = DEFAULT_MODELS.filter(function (id) {
      return MODELS.some(function (x) { return x.id === id; });
    });
    const firstUsable = MODELS.filter(function (x) { return x.configured !== false; })[0] || MODELS[0];
    selModels = current.length ? current : (defaults.length ? defaults : (firstUsable ? [firstUsable.id] : []));
    lsSet('ly_models', JSON.stringify(selModels));
  renderModelChips();
  }

  async function loadModels() {
    const warn = $('#modelWarn');
    try {
      const res = await fetch('/api/models');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.models) || !data.models.length) throw new Error('模型清单为空');
      applyModels(data.models);
      // 服务端配置告警（后台变量写错、模型缺 key 等）直接展示，不再静默
      const ws = Array.isArray(data.warnings) ? data.warnings.filter(Boolean) : [];
      if (warn) {
        if (ws.length) { warn.hidden = false; warn.textContent = '⚠ ' + ws.join('；'); }
        else { warn.textContent = ''; warn.hidden = true; }
      }
    } catch (e) {
      // 本地打开或接口异常：保留内置清单，但要让用户知道「芯片是内置兜底清单」
      if (warn) {
        warn.hidden = false;
        warn.textContent = '⚠ 未能读取后台模型清单（' + (e.message || '接口不可用') + '），当前显示内置清单，可能遗漏已在后台配置的模型或未配 key。';
      }
    }
  }

  /* 老用户默认模型迁移（2026-10-21）：默认从 3.6 换成 3.8，但 localStorage 里
     还存着旧默认值，只改常量对老用户不生效。只迁移「一直没动过选择」的那批
     ——存的正好是旧默认两项才替换；用户自己勾过的组合一律不动。
     用一次性标记，避免他们以后主动选回 3.6 又被下次加载改掉。 */
  (function migrateDefaultModels() {
    try {
      if (localStorage.getItem('ly_models_v2') === '1') return;
      const raw = localStorage.getItem('ly_models');
      if (raw) {
        const arr = JSON.parse(raw);
        const oldDefaults = ['gemini-3.6-flash', 'deepseek-flash'];
        if (Array.isArray(arr) && arr.length === oldDefaults.length &&
          oldDefaults.every(function (id) { return arr.indexOf(id) >= 0; })) {
          lsSet('ly_models', JSON.stringify(DEFAULT_MODELS));
        }
      }
    } catch (e) { /* 脏数据不迁移，保持原样 */ }
    lsSet('ly_models_v2', '1');
  })();

  let selModels = loadSelModels();
  let aiStates = {};   // { modelId: { history: [] } }
  // 各模型最近一轮的结构化结论（trend/yingqi/yongshen/verify/premise）。
  // 提为模块级：追问要据此判断「原应期是否还成立」（R5 应期撤回），
  // 旧版只在断卦处理函数内可见，追问拿不到。
  let concl = {};
  // 验证标志随各模型的 cc 存 concl[m].verify——勿退回模块级单变量：
  // 双模型经 Promise.all 并行、完成顺序不定，单变量会让 A 列显示 B 的标志（中-8）。
  let castId = null;
  // 保存代际（P1-6）：与 aiGen 分开，专门保护在途的 /api/records POST。
  // 重新起卦/撤销递增后，旧保存响应不得再把旧 castId 写回（否则下一卦会
  // 带着旧 id 走 ON CONFLICT，把旧记录整行覆盖）。
  let saveGen = 0;
  // AI 请求代际管理：每次「开始断卦」递增代数并新建 AbortController；
  // resetAIState（重新起卦/撤销）时 abort 在途请求并递增代数，
  // 旧请求的回调凭代数比对后丢弃，避免旧卦断语污染新卦栏目与对话上下文。
  let aiGen = 0;
  let aiAbort = null;

  // localStorage 写入容错：Safari 隐私模式 / 配额超限时 setItem 会抛
  // QuotaExceededError。旧版裸调，抛错后 selModels 已变而 renderModelChips()
  // 不执行——芯片 UI 与内部状态不一致，且持久化写入失败。
  function lsSet(key, val) {
    try { localStorage.setItem(key, val); return true; } catch (e) { return false; }
  }
  function lsRemove(key) {
    try { localStorage.removeItem(key); return true; } catch (e) { return false; }
  }

  // 对象字面量查表防原型链：key 可来自外部数据（卦例库 outcome、服务端 error code、
  // 模型 id），obj['__proto__'] / obj['toString'] / obj['constructor'] 会因原型属性
  // 为 truthy 而通过校验，随后把 Object.prototype 或函数源码 esc() 之后渲染进徽章；
  // noRetry['constructor'] 更会把本可重试的错误误判为不重试。
  function pick(map, key) {
    if (typeof key !== 'string') return undefined;
    return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
  }

  function loadSelModels() {
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem('ly_models') || '[]'); } catch (e) {}
    // 旧版未校验类型：localStorage 里若是合法 JSON 但非数组（"x"/null/{}），
    // 下一行 saved.filter 抛 TypeError，而本函数在 IIFE 中段被调用，
    // 异常会中断其后全部事件绑定与 init——铜钱区、时间区全空白。
    if (!Array.isArray(saved)) saved = [];
    const valid = saved.filter(function (m) { return MODELS.some(function (x) { return x.id === m; }); });
    return valid.length ? valid : DEFAULT_MODELS.slice();
  }

  function renderModelChips() {
    // 模型 id/label/pv/tip 来自后台环境变量（CUSTOM_PROVIDERS / GPT_MODELS），一律转义后入 DOM
    $('#modelChips').innerHTML = MODELS.map(function (m) {
      return '<button class="mchip' + (selModels.indexOf(m.id) >= 0 ? ' on' : '') + '" data-m="' + escAttr(m.id) + '" title="' + escAttr(m.tip || '') + '">' +
        '<span class="pv">' + esc(m.pv) + '</span>' + esc(m.label) + (m.tip ? '<span class="pv"> · ' + esc(m.tip) + '</span>' : '') + '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('.mchip'), function (btn) {
      btn.onclick = function () {
        const id = btn.dataset.m;
        const i = selModels.indexOf(id);
        const before = selModels.slice();
        if (i >= 0) { if (selModels.length > 1) selModels.splice(i, 1); }
        else selModels.push(id);
        // 持久化失败时回滚选中态，保证芯片 UI 与内部状态一致
        if (!lsSet('ly_models', JSON.stringify(selModels))) selModels = before;
        renderModelChips();
      };
    });
  }

  /* 结果区空态：说明这里会出什么、下一步该点哪。
   * 原来 #aiReply 是空的，面板打开只有两颗按钮，王哥以为「没有断卦界面」。 */
  function renderAIEmpty(msg) {
    const box = $('#aiReply');
    if (!box) return;
    const hint = $('#aiResultHint');
    if (hint) hint.textContent = '';
    box.innerHTML = '<div class="ai-empty">' +
      (msg || ('点上面的 <b>开始断卦</b> 后，这里逐字显示所选模型的断语；勾选多个模型会并排对比。<br>' +
        '首次使用请先在右侧 <b>接口设置</b> 填好 API Key（Key 只存本机）。')) +
      '</div>';
  }

  function resetAIState() {
    // 中断在途 AI 请求并递增代数：旧请求回调随后凭 aiGen 比对被丢弃。
    // 无此机制时，断卦在途点[重新起卦]会让旧卦断语写入新卦栏目，
    // 追问在途时更会把两个卦象的盘面文本混进同一趟上下文发给模型。
    aiGen++;
    saveGen++;
    if (aiAbort) { try { aiAbort.abort(); } catch (e) { /* 已 abort 则忽略 */ } }
    aiAbort = null;
    aiStates = {}; concl = {}; castId = null;
    renderAIEmpty();
    const cs = $('#aiConsensus'); if (cs) { cs.hidden = true; cs.innerHTML = ''; }
    const box = $('#chatBox'); if (box) box.hidden = true;
    const btn = $('#btnSave'); if (btn) btn.textContent = '存入卦例库';
    const tip = $('#saveTip'); if (tip) { tip.hidden = true; tip.textContent = ''; }
    const btnAI = $('#btnAI'); if (btnAI) { btnAI.disabled = false; btnAI.textContent = '开始断卦'; }
  }

  // ---------- 口令存储（M2）----------
  // 口令是可直接换取全库读写的凭据，不应长期落盘。改用 sessionStorage：
  // 同一标签页刷新仍免重输，关标签页即失效；同时把旧版留在 localStorage 的明文
  // 一次性迁移过来并删除，避免磁盘上继续残留。
  // 注意：sessionStorage 同样可被 XSS 读取，这一步缩的是「持久化窗口」，
  // 不是「XSS 可读」——后者只能靠转义与 CSP 兜。
  const CODE_KEY = 'ly_access_code';
  let memCode = '';                       // 存储被禁用（Safari 隐私模式等）时的页内兜底
  function readCode() {
    try {
      const s = sessionStorage.getItem(CODE_KEY);
      if (s) return s;
    } catch (e) { /* sessionStorage 不可用：转入下方 localStorage legacy 分支 */ }
    // P2-FE-4（2026-11-03）：sessionStorage 抛错但 localStorage 可用时，旧版直接
    // catch 后返回 memCode（空串）——老用户留在 localStorage 的 legacy 口令既没迁成
    // 也没清，表现为静默登出。改为：先读 legacy（读不到或读失败才退回 memCode），
    // 再尝试迁进 sessionStorage；写入失败（会话存储不可写）时把口令交给 memCode
    // 兜底本页会话，两种分支都按「迁移即清除」纪律清掉 localStorage 旧残留。
    // 两种存储全部不可用时行为不变：返回 memCode。
    let legacy = '';
    try { legacy = localStorage.getItem(CODE_KEY) || ''; } catch (e) { legacy = ''; }
    if (!legacy) return memCode;
    let moved = false;
    try {
      sessionStorage.setItem(CODE_KEY, legacy);
      moved = true;
    } catch (e) { /* 会话存储不可写：本页会话靠 memCode 兜底 */ }
    if (!moved) memCode = legacy;
    try { localStorage.removeItem(CODE_KEY); } catch (e) { /* 清残留失败无妨：口令已在本会话内生效 */ }
    return legacy;
  }
  function writeCode(code) {
    memCode = code || '';
    try {
      if (code) sessionStorage.setItem(CODE_KEY, code);
      else sessionStorage.removeItem(CODE_KEY);
    } catch (e) { /* 存储不可用：仅保留 memCode */ }
    try { localStorage.removeItem(CODE_KEY); } catch (e) { /* 清旧版残留，失败无妨 */ }
  }

  function apiHeaders() {
    const h = { 'Content-Type': 'application/json' };
    const code = readCode();
    if (code) h['X-Access-Code'] = code;
    return h;
  }

  // 请求头浅合并：调用方传入的 headers 不得整体覆盖 Content-Type / 口令头
  function withHeaders(opts) {
    const o = Object.assign({}, opts || {});
    o.headers = Object.assign({}, apiHeaders(), o.headers || {});
    return o;
  }

  // 请求封装：401 时清除旧口令并提示重输；silent=true 时不弹框（自动保存场景静默跳过）
  async function apiFetch(path, opts, silent) {
    let res = await fetch(path, withHeaders(opts));
    if (res.status === 401 && !silent) {
      writeCode('');
      renderLoginBtn();
      const code = prompt('需要口令才能继续，请输入：');
      if (code) {
        writeCode(code);
        renderLoginBtn();
        res = await fetch(path, withHeaders(opts));
        if (res.status === 401) writeCode('');
        renderLoginBtn();
      }
    }
    return res;
  }

  // 文本位转义：基于 textContent → innerHTML，转义 & < >，但**不转义引号**，
  // 因此只能用于文本节点位置；放进属性值会被引号逃逸（见 escAttr）。
  function esc(s) {
    const d = document.createElement('div');
    d.textContent = String(s);
    return d.innerHTML;
  }
  // 属性值专用转义：esc() 之上再补 双引号/单引号，
  // 否则 data-id="x" onmouseover="..." 这类引号逃逸可注入属性与事件处理器。
  function escAttr(s) {
    return esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function mdLite(s) {
    return esc(s)
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/^#{1,6}\s*(.+)$/gm, '<b>$1</b>')
      .replace(/\n/g, '<br>');
  }
  function scrollBody(el) {
    if (!el) return;
    // 只在用户没有主动向上滚动时自动跟到底部；
    // 若用户已向上翻看历史内容，不强行拉回。
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    if (nearBottom) el.scrollTop = el.scrollHeight;
  }

  // 与服务端 interpret.js 的 SYSTEM_PROMPT 保持一致（用于失败时手动断卦的提示词）
  const SYSTEM_PROMPT = [
    '你是一位精通京房纳甲六爻的卦师，治学严谨，断卦有据。',
    '收到排盘后按以下次序通盘论断：',
    '一、列卦象要点：卦名卦宫、卦型（六冲六合游魂归魂）、世应、用神（按所测之事取之，两现说明取舍）、动爻及其化出、月建日辰生克、旬空月破、冲合。',
    '二、断吉凶：以用神与元神、忌神、仇神的生克为主线，以旺衰生克为纲，引经据典（《增删卜易》《卜筮正宗》等），术语用规范六爻术语，不得用现代心理学术语。',
    '三、断应期：据旬空、冲合、生扶之理推断应验之时。',
    '四、白话总结：用一段简明中文给出结论与建议。',
    '若信息不足，明确指出需补充何事，不得臆造。',
    // ↓ 以下四段为「上层契约」（不可改盘 / 盘面优先 / 追问不重起卦 / 现实边界），
    //   与 functions/api/interpret.js 的 SYSTEM_PROMPT 保持一致，改一处须改两处。
    '【盘面事实不可改写】排盘里的六亲、纳甲、世应、动爻、旬空、月破、伏神、卦型均为程序确定性推算结果；' +
    '不得重新推算、不得改写，也不得写出与之矛盾的表述。吉凶、应期与取象可作传统推断，但须与盘面一致。',
    '【主次次序】以作用到世、应、用神的实际生克冲合为主证据；只出现在卦中却未作用到主线的结构，' +
    '列为辅助信息，不得升级为结论。不得用正负计分替代断卦。',
    '【追问沿用原盘】用户就同一事继续追问时，沿用本次排盘的起卦时刻、月日、爻值、世应与用神主线，' +
    '不重新起卦、不因当前日期变化而重算原盘、不事后改写首次结论；' +
    '只有当事项、对象、目标或时间范围发生实质变化时才说明需另起一卦。',
    '【现实边界】健康、生死、失踪、胎儿性别、重大财法决策不得由卦象替代现实判断；' +
    '涉及此类内容须明确提示就医、报警或咨询专业人士，不得写成医学诊断或法律意见。',
    '【用神既定】排盘文本已由规则引擎给出用神（六亲＋地支＋卦位）。断卦须沿用该用神；' +
    '确需另取时，须先说明理由，并保留原用神作对照，不得静默改取。',
    '【判语优先】盘面附带的判语（旺衰、旬空、月破、暗动、动不为空、旺不惧空、用神克世等）为规则链依古法所推，正文须逐条采纳；' +
    '与直觉相反者尤须照办——如「动不为空」「旺不惧空」，不得因「值旬空」就改判为凶。' +
    '若认为某条判语有误，须先引古法原文说明理由，再另行推断，不得静默绕过或只字不提。',
    '【结论须带依据】每条吉凶与应期结论后，用括号注明所依据的盘面要素（用神／世应／月建／日辰／动爻／旬空）；' +
    '找不到盘面依据的推断只能标为存疑，不得写成结论。',
    // ↓ 2026-10-24：应期须落在引擎换算出的窗口内（与 functions/api/interpret.js 逐字符一致）。
    //   此前排盘文本只给扁平线索，模型只能写「近期会有变化」——线索里没有时间刻度，
    //   它没法更具体；本段把「猜时间」变成「解释这个区间」。
    '【应期按域】排盘文本已给出「应期窗口」（区间＋置信度＋依据＋下调原因），系规则链由出空／冲空／值日／出月／逢冲换算而来。' +
    '「应期」行须落在该区间内、沿用其置信度，并写明下调原因；不得脱离区间另给时间，也不得只写「近期」「不久」「看后续」这类无法核对的措辞。' +
    '短线（日、旬内）以日辰冲动、值日、出空为据；长线（月、年）以月建旺衰、旬空填实、伏神出现为据——两者不得互相套用。' +
    '若认定区间有误，须指明与哪一条盘面要素冲突。' +
  '但与本条与【应期同域】冲突时，以【应期同域】为准：事项以月／季／年为刻度时，' +
  '该窗口只作「节点辅证」——应期主刻度须落到月／季／年或流程节点，' +
  '不得因「须落在区间内」而写成日级干支日。（窗口由出空／值日换算，天然是日级，' +
  '对跨年之事本就无法承载应期，这是窗口的限度，不是盘面矛盾。）',
    // ↓ 2026-10-21：断语结论须与引擎 aggregateTrend 同向（与 functions/api/interpret.js 逐字符一致）。
    //   此前只注入盘面、不注入 trend：同一张盘同一 provider 两次调用断出相反结论（平/凶），trend 算了却没人用。
    '【结论对齐】排盘文本另附「引擎判定」一行（吉／平／凶），系规则链依古法算出的确定性结果，与本提示其余判语同源。' +
    '正文的「结论」行须与之同向；若认定该判定有误，须先引古法原文说明理由，' +
    '并在结论行后括注「（与引擎分歧：引擎判X，此处判Y）」，不得静默给出相反结论。',
    // ↓ 法理层五段（2026-10-21 起）：与 functions/api/interpret.js 逐字符一致，
    //   改一处必须同步另一处（test-functions.mjs 有全文比对断言）。
    '【法理口径】变爻只对本位动爻作回头生克冲合，不得跨位作用于其他爻；三刑冲合须论动静，静爻不成刑冲；' +
    '通关须动爻旺相有力方成；旬空为旬内概念——填实在值日、出空在出旬，不得引申至他月他旬。',
    '【取象边界】卦中无专爻代表所指之人或事时，不得将用神或应爻兼作他用；' +
    '一爻不得同时充任两个相互对立的选项（如既为子女又为「将被换掉的现任医生」）。' +
    '传统正取不在此列——如占病以子孙为医药医道、占财以妻财为货财，取用既定，取象随之。' +
    '取象推断须与旺衰生克之断分开表述，不得把象写成盘面事实。',
    '【前提未定】病之近久、事之进程等直接决定断法的前提，题面未给出时不得单引一诀下断' +
    '（如近病久病未定，不得径引「逢冲则愈/则凶」），须先声明前提未定，再按两种前提分别推断。',
    // ↓ 2026-10-27（M21）：前提元数据 / 缺项分级 / 应期同域 / 应期撤回。
    //   起因：「今年能不能考上市重点」这类问，题面没给时间范围与目标标准，模型直接把
    //   「今年」当本招生年度、把应期写成「甲子日」——跨年之事给了日级应期。修法不是把
    //   升学槽位写进通用规则，而是「原则驱动 + 领域包实例化」：本段只写与领域无关的
    //   五类槽位与两级风险，具体叫法由 core/domain-methods.js 的 premise 字段实例化。
    '【前提元数据】断卦前先核对五类通用前提，缺哪一类直接决定结论与应期怎么写：' +
    '① 时间范围——此事以什么跨度判定（日／旬／月／季／年）；' +
    '② 对象阶段——当事人此刻处在哪个阶段（未开始／进行中／已出结果待揭晓）；' +
    '③ 目标标准——要达成的具体目标与门槛；④ 进程状态——事情推进到哪一步；' +
    '⑤ 规则环境——决定成败的外部规则、政策或条件。五类与领域无关，具体叫法由「领域适配包」实例化。' +
    '（示例只示范写法，不是通用槽位表：问「今年能不能考上市重点」，时间范围＝本招生年度、' +
    '对象阶段＝应届在读、目标标准＝该校录取线、进程状态＝未开考、规则环境＝当地招生政策。）' +
  '古法「须指其所疑之事而占之」，即此意：所疑不明，卦无落点；不知对象阶段，则远近无从定。',
    '【缺项分级】缺项按影响分两级，不得一律回避也不得一律追问：' +
    '高风险（缺了会改变结论方向或应期量级——进程状态、目标标准、对象阶段；' +
    '是否高风险由「领域适配包」的 decisive 与问法共同决定，以排盘文本的「前提预检」块为准）——' +
    '首轮不得给出单一吉凶与单一应期，须先用一句话说明缺什么、为何影响判断，再按可能情形给条件分支，并提示用户补充；' +
    '低风险（只影响细节与措辞）——标注「前提未定」照常输出结论，可给条件性判断，但须写明所设假设。' +
    '时间范围缺失按低风险处理：以本类事项的典型刻度兜底，但必须在正文写明「按典型刻度X推断」这一假设，不得默默假定。' +
    '不得替用户假定未说出的前提（如把某一年的考试默认为今年、把「今年」默认为会计年度或自然年）。',
    '【应期同域】古法总纲「远事定之以年月，近事应之于日时」（远近当分），本条即其落实——' +
  '应期粒度不得细于事项的时间跨度：跨月跨年之事只能给月／季／年或流程节点，' +
    '不得用日、旬或具体干支日；只有短期消息、旬内之事可用日旬。尺度取「此事的结论何时可能揭晓」，不取起卦日。' +
    '反向同样成立：旬月内之事给「明年」这类粗两档以上的应期，起不到可核对作用，亦须落到同域粒度。' +
    '用户补充的信息一旦改变时间跨度，原应期即失效，须按【应期撤回】处理，不得改写后继续沿用。',
    '【应期撤回】已给出的应期被新前提证伪时，按此模板撤回，不得静默改写，也不得只字不提：' +
    '「原应期 X 作废：与（哪条前提或盘面要素）冲突；在新前提下应期应落在（同域粒度），需另起一卦重断」。',
    '【多选一问法】所测若为「A还是B还是C」式多选一：卦面无专爻代表各选项，不得强制站队单选其一；' +
    '按「当前态势 → 可核对的节点（出空、填实、值日等） → 各选项适用的条件分支」输出条件决策树，每个分支注明盘面依据。',
    '【输出自检】正文写完后逐条核对：卦名、世应、动爻、旬空是否与排盘一致；所引口诀的前提是否成立；' +
    '应期是否与空破冲合一一对应；吉凶主线是否与世应生克自相矛盾（如世克用却断大吉、用旺无伤却断大凶）。' +
    '发现矛盾即改，不得带着矛盾交稿。',
    '【结构化结论】正文写完后另起五行，单独成行、不加粗、不编号、不加解释：',
    '结论：吉｜凶｜平（只填一个词）',
    '应期：<与事项跨度同域的粒度>（约 <公历区间，形如 10月20日—10月26日>）；跨月跨年之事不得写成具体干支日',
    '验证标志：一句话，须外部可观察、可判定真假（如「对方主动来电给出明确答复」）；不得写「有转机」「看后续」这类无法核对的话，也不得把结论换个说法再写一遍',
    '用神：六亲＋地支＋卦位',
    '前提完整性：完整｜缺失（先列缺失项，再给分支）｜前提未定（列分支）',

  ].join('\n');

  // 拼装发给大模型的完整请求文本（失败/无输出时可复制到任意对话窗口手动断卦）
  function buildManualPrompt(history) {
    let txt = SYSTEM_PROMPT + '\n\n' + buildPanText(true);
    (history || []).forEach(function (m) {
      if (m && m.content) {
        txt += '\n\n' + (m.role === 'user' ? '【追问】' : '【前答】') + '\n' + m.content;
      }
    });
    return txt;
  }

  // 断后事实审计：把断语里显式写出的盘面断言与卦盘对撞，只提示冲突，不改断语、不评吉凶。
  // 流式输出没有回检时，「三爻为妻财」写错也照样通顺，故此处补一道确定性对照。
  function auditHTML(reply) {
    if (!HAS_ABSORB || !pan) return '';
    let out = '';
    // 一、盘面事实对撞（六亲 / 世应 / 卦名 / 动爻写没写反）
    try {
      const r = C.auditFactClaims(reply, pan);
      if (r && !r.accepted) {
        out += '<div class="ai-block warn" style="margin-top:8px;font-size:13px;line-height:1.7">⚠ ' +
          esc(C.auditText(r)) + '</div>';
      }
    } catch (e) { /* 审计自身出错不得影响断语展示 */ }

    // 二、推理一致性审查（真空/动空混淆、暗动写成日破、取错用神、漏审结构）
    // 第三参传 pan：A2「无中生有」类须按全盘六爻重算——analyze 只判用神一线，
    // 断语谈其他爻的旬空/月破/日冲完全合法，只看 judgments 会误报。
    if (!HAS_COVER) return out;
    try {
      const cv = C.auditCoverage(reply, lastAnalysis, pan);
      const txt = C.coverageText(cv);
      if (!txt) return out;
      // 概念误置是硬告警，纯遗漏只作普通提示——两者视觉上必须分清，
      // 否则用户会把「提醒」当「错误」，真告警反而被无视。
      out += '<div class="' + (cv.accepted ? 'verdict' : 'ai-block warn') +
        '" style="margin-top:8px;font-size:13px;line-height:1.7">' +
        (cv.accepted ? '· ' : '⚠ ') + esc(txt) + '</div>';
    } catch (e) { /* 同上 */ }
    return out;
  }

  // 结构化结论行解析：模型按提示词末尾输出「结论/应期/用神」三行。
  // 取最后一次出现（正文里也可能提到这些词），失败返回空字段，不抛错。
  function parseConclusion(text) {
    const src = String(text || '');
    const last = function (re) {
      const g = new RegExp(re.source, 'g');
      let m, out = '';
      while ((m = g.exec(src)) !== null) out = m[1];
      return String(out || '').replace(/^\*+|\*+$/g, '').trim();
    };
    let trend = last(/结论\s*[:：]\s*[\[【]?\s*(吉|凶|平|中|待审)/);
    if (trend === '中') trend = '平';
    return {
      trend: trend,
      yingqi: last(/应期\s*[:：]\s*([^\n]{1,90})/),
      // 验证标志：模型须给可观察事实。缺失或含糊（「看后续」「有转机」）时置空，
      // 前端据此提示「此卦无法回填」——这是回填率的地基，不是装饰。
      verify: (function (v) {
        const t = String(v || '').trim();
        if (!t) return '';
        if (/看后续|有转机|待观察|视情况|自行判断|难以判断|无法判断|顺其自然/.test(t)) return '';
        return t;
      })(last(/验证标志\s*[:：]\s*([^\n]{1,100})/)),
      yongshen: last(/用神\s*[:：]\s*([^\n]{1,60})/),
      // 前提完整性（M21）：模型须自报五类前提是完整、缺失还是前提未定。
      // 它是「结论可信度」的元信息，不参与吉凶判断；缺失或与引擎预检矛盾时在卡片上标出来。
      premise: last(/前提完整性\s*[:：]\s*([^\n]{1,80})/)
    };
  }

  // 双模型互证：只比对各自「结论」行，不一致就明说存疑；不做新的判断。
  function renderConsensus(map) {
    const el = $('#aiConsensus');
    if (!el) return;
    const items = Object.keys(map).filter(function (k) { return map[k] && map[k].trend; })
      .map(function (k) { return { id: k, trend: map[k].trend }; });
    if (items.length < 2) { el.hidden = true; el.innerHTML = ''; return; }
    const uniq = [];
    items.forEach(function (x) { if (uniq.indexOf(x.trend) < 0) uniq.push(x.trend); });
    const label = function (id) {
      const cfg = MODELS.filter(function (x) { return x.id === id; })[0] || {};
      return cfg.label || id;
    };
    el.hidden = false;
    if (uniq.length > 1) {
      el.className = 'warn';
      el.innerHTML = '⚠ 模型结论不一致：' + items.map(function (x) { return esc(label(x.id)) + '＝' + esc(x.trend); }).join('，') +
        '。此卦存疑——宜补问关键细节，或另择时再起一卦；不要只看其中一列。';
    } else {
      el.className = 'verdict';
      el.innerHTML = '· 模型结论一致（' + esc(items[0].trend) + '）：一致只说明解读口径相近，不等于应验；仍以事后回填为准。';
    }
  }

  // 验证清单：把「怎么算应验」写成可核对的三条，逼出可回填的样本。
  // 只读规则链已给出的用神/应期，不新增判断，也不改断语。
  function checklistHTML(model) {
    if (!pan || !lastAnalysis) return '';
    const y = lastAnalysis.yongshen;
    const lay = lastAnalysis.yingqiLayers || {};
    const main = (lay.main || [])[0] || '';
    const aux = (lay.auxiliary || [])[0] || '';
    const items = [];
    // 验证标志取本列模型自己的 cc（中-8：模块级 lastVerify 会串显）
    const ccSelf = (model && concl[model]) || {};
    if (ccSelf.verify) items.push('验证标志：' + ccSelf.verify);
    if (main) items.push('应期：' + main + (aux ? '（辅助：' + aux + '）' : ''));
    else if (aux) items.push('应期：' + aux);
    if (y && y.line) {
      items.push('用神：' + y.type + ' ' + y.line.lq + y.line.zhi + ' 在' + LINE_NAMES[y.line.pos] +
        '，' + y.wang + (y.line.moving ? '，发动' : '，安静') + (y.line.isFu ? '，伏神' : ''));
    }
    items.push('结果：事之成败、应期是否按时——事后在「卦例库」回填，样本够了才能统计命中率');
    return '<div class="verdict" style="margin-top:8px;font-size:13px;line-height:1.8">' +
      '<b>验证清单</b><ol style="margin:6px 0 0 18px;padding:0">' +
      items.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') +
      '</ol></div>';
  }

  // AI 请求重试/超时策略：180 秒截止、指数退避、按返回类型决定是否重试。
  // Gemini 约 10–30 s；DeepSeek（含深推理模型）可达 90–180 s，需留足时间。
  // 只有过了截止时间仍无结果，才渲染「复制请求内容」降级；期间用户看到的是重试状态。
  const AI_RETRY_DEADLINE = 180000;
  const AI_RETRY_MIN_DELAY = 1200;
  const AI_RETRY_MAX_DELAY = 6000;
  const AI_RETRY_MIN_TIMEOUT = 15000;
  /* 流式守卫的分工（2026-10-28 二次修正，这是 499 的真正来源）。
     前两版都把「模型没出字」和「链路已断」压进同一个空闲阈值：
       - 旧：距 180s 截止的剩余量做绝对上限 → 还在流也被掐；
       - 中：65s / 思考型 45s「无 t·r 帧即判死」，且**故意不计心跳**。
     实测代价：DeepSeek 经网关首字节 60~90s，客户端 45s 一到就 abort，
     `request.signal` 触发 → 服务端 interpret.js 返回 CLIENT_ABORTED 499，
     而服务端那套 UPSTREAM_STALL / FIRST_BYTE 降级（60s、80s）永远轮不到执行。
     **45 < 60 < 80 的倒挂，就是「修了很多轮都没用」的结构性原因。**
     现在重新分工：
       · 客户端只判**链路死活**：30s 内一个字节都没有（心跳帧也算）→ 真断连，abort；
       · 上游死活归**服务端**：首字节 80s、吐过字后静默 30s，由它下发可读终止事件，
         前端据 error 码走「换模型」而不是盲目原地重试。
     心跳 10s ⇒ 30s 容错 3 次；真掉线照样 30 秒内收手。 */
  const AI_STREAM_IDLE_MS = 30000;
  const AI_STREAM_MAX_MS = 330000;
  // 单次断卦（一次 callInterpret）的尝试次数硬上限（2026-10-28）。
  // 旧版只有「流中断 3 次」「空稿 2 次」两个计数，而 AbortError（空闲 65s / 硬顶 330s）
  // 与 JSON 5xx / LLM_ERROR 两条路**完全不计数**，只靠 180s 截止兜——快速失败下实测能
  // 打满十几次上游调用（每轮都是一次真生成、一笔真费用），用户侧只看到「第 N 次尝试」。
  const AI_MAX_ATTEMPTS = 3;

  /* 按模型分策略（M24）。
     旧版对 gemini 与 deepseek 用同一套 6 次 / 65s / 330s，把两类**性质完全不同**的失败
     混成了一个参数：
       - gemini 的失败是偶发的（链路抖动、偶发截断），多试两次有意义；
       - deepseek-flash 的失败是**确定性**的（只想不答、吐一段字后整条流彻底静默），
         第 2 次和第 6 次结果逐字相同，差别只是多烧几笔付费调用、多等十几分钟。
     所以思考型给「快判死 + 少重试」，普通模型给「宽一点 + 多试两次」。 */
  const AI_STREAM_IDLE_MS_THINKER = 30000;   // 与普通模型一致：链路死活与服务端算力无关
  const AI_STREAM_MAX_MS_THINKER = 150000;   // 2.5min 拿不到就换模型，不必陪它到 330s
  const AI_MAX_ATTEMPTS_THINKER = 2;         // 一次原试 + 一次确认，第 3 次必换模型

  function isThinkerModel(m) {
    return /deepseek|reasoning|(^|[-/_])o[134]([-/_]|$)|^r1/i.test(String(m || ''));
  }
  function modelLimits(m) {
    return isThinkerModel(m)
      ? { attempts: AI_MAX_ATTEMPTS_THINKER, idleMs: AI_STREAM_IDLE_MS_THINKER, hardCapMs: AI_STREAM_MAX_MS_THINKER }
      : { attempts: AI_MAX_ATTEMPTS, idleMs: AI_STREAM_IDLE_MS, hardCapMs: AI_STREAM_MAX_MS };
  }

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function isRetriableError(res, data, kind) {
    if (kind === 'net' || kind === 'html' || kind === 'empty') return true;
    if (kind !== 'api') return false;
    // 配置/请求类错误不重试：改环境变量或重排盘才能解决。
    // UPSTREAM_RATE_LIMITED（2026-10-21 晚）：上游配额/速率用尽，重试只会同样 429，
    // 旧版按 502 处理会空转 20 轮、三分钟才降级，用户还以为「接口没就绪」。
    // 用 pick 而非 noRetry[data.error]：error 来自服务端响应，
    // noRetry['constructor'] 会因原型属性 truthy 而把本可重试的错误误判为不重试。
    const noRetry = { BAD_JSON: 1, NO_PAN: 1, BAD_PROVIDER: 1, BAD_MODEL: 1, NO_KEY: 1, ACCESS_REQUIRED: 1, UPSTREAM_RATE_LIMITED: 1, UPSTREAM_FIRST_BYTE_TIMEOUT: 1 };
    if (data && data.error && pick(noRetry, data.error)) return false;
    if (data && (data.error === 'LLM_ERROR' || data.error === 'LLM_TIMEOUT' || data.error === 'EMPTY' || data.error === 'RATE_LIMITED')) return true;
    if (res && (res.status === 429 || res.status >= 500)) return true;
    return false;
  }

  // 读取服务端透传的 SSE 流。服务端已把上游 delta.content 归一为简单
  // data: {"t":"..."} 行（reasoning_content 思考草稿在服务端剥离，不透传），
  // 客户端只需累加 t 字段。
  // 2026-10-27 起新增 data: {"r":"..."} —— 思考草稿的独立通道：只作进度显示，
  // 绝不进正文（草稿含未纠正的临时判断，混进正文会让 fact-audit 误报）。
  // 这条通道同时解决了「思考期 60~90s 界面全空、连接被中间层掐断」的观感与稳定性。
  // 流式渲染合并窗口：60ms ≈ 16 帧/秒，肉眼仍是连续的，但 innerHTML 重建次数降一个量级。
  const STREAM_RENDER_MS = 60;
  async function readStreamSSE(res, onStream, onThink, onTick) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '', full = '', emitted = '';
    let lastEmit = 0, flushTimer = null;
    let streamWarn = null;   // 上游 finishReason 异常时置位，供上层提示「未完篇」
    let draftOnly = false;   // DRAFT_ONLY：草稿仅供诊断，绝不作为正式断语交付
    let thinkLen = 0, lastThink = 0;
    try {
      while (true) {
        const r = await reader.read();
        if (r.done) break;
        buf += dec.decode(r.value, { stream: true });
        /* 链路存活信号（2026-10-28 二次修正）：**任何字节**都算还活着，包括服务端的
           `: ping` 心跳。上版只认 t/r 正文帧，本意是防「上游挂死被心跳续命到 330s」，
           副作用是 DeepSeek 60~90s 的正常首字节等待被判成掉线，客户端 abort → 服务端 499。
           现在「上游死活」归服务端判（首字节 80s / 吐字后静默 30s，会下发 UPSTREAM_STALL），
           客户端只需知道「这根管子还在不在流动」。 */
        if (onTick) { try { onTick(); } catch (e) { /* 计时回调失败不影响读流 */ } }
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, idx).trim();
          buf = buf.slice(idx + 1);
          if (!line || line.indexOf(':') === 0) continue;
          if (line.indexOf('data:') !== 0) continue;
          const data = line.slice(5).trim();
          if (!data || data === '[DONE]') continue;
          try {
            const j = JSON.parse(data);
            // 服务端终止事件（上游断连/超时/守卫撞限）：区分「正常完篇」与
            // 「中途断流」，抛出交由上层走重试，避免无声截断的半篇被当作完整答案
            if (j && j.error) {
              throw { kind: 'stream', message: j.message || j.error, code: j.error };
            }
            /* 计时已上移到「每收到任意字节」处（见 while 循环开头）。
               这里不再按 t/r 帧单独续命：那会把「上游挂死」和「链路断开」混成一个阈值，
               而两者的处置完全不同——前者该由服务端判死并下发 UPSTREAM_STALL（前端据此换模型），
               后者才是客户端该 abort 的场景。 */
            if (j && j.t && j.draft) draftOnly = true;
            // draft:true 是服务端兜底补发的思考稿，不进正文、不流式上屏、不入对话历史。
            if (j && j.t && !j.draft) full += j.t;
            // 思考进度：节流 250ms 更新一次状态条，不必逐片重画
            if (j && j.r) {
              thinkLen += j.r.length;
              const nowT = Date.now();
              if (onThink && nowT - lastThink >= 250) { lastThink = nowT; onThink(thinkLen); }
            }
            // 上游非正常收尾（MAX_TOKENS / SAFETY 等）：不是网络问题，重试只会
            // 再撞同一上限，所以不 throw（不触发重试），而是记下来交给上层提示。
            // 旧版服务端不读 finishReason，这类半篇断语被当成完整答案交付。
            if (j && j.warn) {
              if (j.warn === 'DRAFT_ONLY') draftOnly = true;
              // 可能同时有多条（如 MODEL_MAX_TOKENS + INCOMPLETE_STRUCTURE），全部保留
              const msg = j.message || j.warn;
              streamWarn = streamWarn ? streamWarn + '；' + msg : msg;
            }
          } catch (e) {
            if (e && e.kind === 'stream') throw e;
            /* 其余无法解析的分片忽略 */
          }
        }
        // 仅在内容有增长时回调；并按 STREAM_RENDER_MS 合并渲染：
        // 旧版只做了「文本没变就不回调」，流一快仍是每 chunk 重建一次 innerHTML
        // （1017 输出更短更快，长答复可达数十帧/秒），移动端会抖且选中易丢。
        if (onStream && full && full !== emitted) {
          const now = Date.now();
          if (now - lastEmit >= STREAM_RENDER_MS) {
            if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
            lastEmit = now; emitted = full; onStream(full);
          } else if (!flushTimer) {
            flushTimer = setTimeout(function () {
              flushTimer = null;
              if (full !== emitted) { lastEmit = Date.now(); emitted = full; onStream(full); }
            }, STREAM_RENDER_MS);
          }
        }
      }
    } catch (e) {
      // 已收到的正文随异常一并带出（2026-10-28）：旧版直接 throw，full 是局部变量、
      // 随异常丢弃，于是「正文已经流出来一大段」的中断被当成零产出，上层从头重跑
      // （再等一次 60~90s 长思考）。用户看到的就是正文出现一下又消失、然后「第 N 次尝试」。
      if (e && typeof e === 'object') {
        try { if (!e.partial) e.partial = full; } catch (e2) { /* 不可扩展的宿主错误则放弃 */ }
      }
      throw e;
    } finally {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      // cancel() 返回 promise：流已被上游 error 时以存储错误拒绝，需就地吞掉
      try { reader.cancel().catch(function () { /* 上游已断开则忽略 */ }); } catch (e) { /* 已释放 */ }
    }
    // 收尾补发：被合并窗口压在手里的最后一小段必须落地，否则正文末尾会缺字。
    if (onStream && full && full !== emitted) { emitted = full; onStream(full); }
    // 未完篇必须让用户看见：旧版这条信息在服务端就被丢弃了，用户拿到半篇
    // 断语却以为已断完（实测 gemini-3.6-flash 稳定停在 405 tokens、
    // 正文断在句中且没有「结论：」行）。
    if (streamWarn && full) {
      full += '\n\n> ⚠ 本卦断语未完篇（' + streamWarn + '）。建议重试或换模型。';
      if (onStream) onStream(full);
    }
    return { text: full, draftOnly: draftOnly };
  }

  /* 剥掉「未完篇 / 传输中断」提示段（2026-10-28）。
     这些提示是前端/服务端自己拼在正文末尾的，文案里就含「结论：」三个字
     （「断语缺少「结论：」行」）。而「这稿是不是残篇」的判定就是
     /结[论局]\s*[：:]/ —— 于是**拼了提示的残篇永远被判成完篇**，
     app.js 里那套「残篇自动补发」在最该触发的场景 100% 不触发。
     判残篇、解析结论卡一律先过这个函数。 */
  function stripStreamWarn(s) {
    return String(s == null ? '' : s).replace(/\n\n> ⚠ 本卦断语[\s\S]*$/, '');
  }

  // opts.gen：代数令牌，用于丢弃「用户已重新起卦/断卦」后在途旧请求的回调。
  // opts.signal：外部 AbortSignal（resetAIState 时触发），中断在途 fetch 与流式读取。
  async function callInterpret(model, history, onStatus, onStream, opts) {
    opts = opts || {};
    const gen = opts.gen;
    const outerSignal = opts.signal;
    let start = Date.now();
    const details = [];
    let lastErr = null;
    let attempt = 0;
    // 换模型后正文末尾要自报身份：用户明明点的是 deepseek，气泡标题也还是它，
    // 底下却是 gemini 写的稿——不说清楚，下次他会以为是 deepseek 忽然好了。
    const startModel = model;
    const withSwitchNote = function (s) {
      if (!modelSwitched || model === startModel) return s;
      return String(s) + '\n\n> ⚠ 本稿由 ' + model + ' 生成（' + startModel + ' 只思考未产出正文）。';
    };
    // 连续「上游整条流没有内容」的次数。2026-10-27：旧版对它一视同仁地重试，
    // 极端情况打满 18 次、耗 180s（AI Gateway 日志里那串 1s 请求），用户全程呆看。
    // 连续两次空稿基本可判定与该模型/该时段无关，直接收手让用户换模型。
    let emptyHits = 0;
    // 连续「断卦流中断」次数。2026-10-27：服务端在流内报错时前端会一路重试到 180s 截止，
    // 期间用户只看到「推卦中…」——正是「请求了十几次没有结果」的观感来源。
    // 流中断属于上游/链路问题，连撞三次基本可判定不是抖动，直接给结论让用户换模型。
    let streamFails = 0;
    /* 已上屏的正文快照（2026-10-28）。重试时**不再**把新一稿灌回同一个气泡：
       旧版每轮 attempt 的 full 从空开始，而 onStream 是 `el.innerHTML = mdLite(text)` 整块替换，
       于是「吐到 3k 字 → 超时 → 重试 → 新稿从 200 字起」的表现就是正文被吞回去再重新长出来，
       状态条上「已输出 6.9k 字」还会跳回 0。这里一旦上屏过 200 字，后续 attempt 只更新
       状态行、不碰正文；真正的替换交给外层「残篇补发」那条既有通道（rewriteView）。 */
    let priorText = '';
    /* 换模型只换一次（2026-10-28）。触发条件全是「这个模型压根不出正文」的确定性失败：
       只想不答（REASONING_ONLY）、上游思考挂死（UPSTREAM_STALL）、连续空返回（EMPTY）。
       旧版对这三类一视同仁地原地重试——deepseek-flash 实测一次点击连撞 6 次
       （1 次 6.9k 字思考 + 5 次空返回），用户干等三分钟、烧掉 6 笔付费调用，字一个没拿到。 */
    let modelSwitched = false;
    const switchModelOnce = function (why) {
      if (modelSwitched) return false;
      const alt = fallbackModelFor(model);
      if (!alt || alt === model) return false;
      modelSwitched = true;
      model = alt;
      start = Date.now();   // 时间预算按“每个实际生成模型一份”重算，备选不继承前模型耗尽的剩余量
      emptyHits = 0; streamFails = 0;
      // 换了模型就换一套额度：新模型有自己的失败模式，不该沿用上一个模型的计数
      // （否则「deepseek 试满 2 次 → 切 gemini」会在第 1 轮就撞 break，等于没换）。
      attempt = 0;
      maxAttempts = Math.max(1, (opts && opts.maxAttempts) || modelLimits(model).attempts);
      if (onStatus) onStatus(why + '，改用 ' + alt + ' 重新生成…');
      return true;
    };
    // 排盘文本在进入重试循环前快照一次：旧版每轮 attempt 重建 buildPanText(true)，
    // 重试期间用户改事类/时间，后续 attempt 会发出与首次不同的盘面（对话历史还是旧的）。
    const panTextSnapshot = buildPanText(true);
    // 补发/校正这类「第二次生成」给的尝试额度更小：它们本身是补救，不该再自带一整套空转。
    // 主流程按模型取额度（思考型 2 次、其余 3 次），切换模型后重新取一次。
    let maxAttempts = Math.max(1, (opts && opts.maxAttempts) || modelLimits(model).attempts);
    while (true) {
      attempt++;
      if (attempt > maxAttempts) {
        // detail 留空：循环末尾会统一把 details 拼上去。这里先填一份会让
        // 「第1次…第6次」在失败框里原样重复两遍（2026-10-28 实测截图即此形，
        // 看起来像跑了 12 次，实际只有 6 次）。
        lastErr = {
          kind: 'net',
          message: '连续 ' + maxAttempts + ' 次尝试都没有拿到完整断语，请换一个模型或稍后再试',
          detail: ''
        };
        break;
      }
      const elapsed = Date.now() - start;
      const remaining = AI_RETRY_DEADLINE - elapsed;
      if (remaining <= 0) {
        lastErr = { kind: 'html', message: '接口暂未就绪（已重试，仍无响应）', detail: '' };
        break;
      }
      // 外部已取消（重新起卦/重新断卦）：不再发起新 attempt
      if (outerSignal && outerSignal.aborted) throw { kind: 'aborted', message: '已取消' };
      if (onStatus) onStatus('推卦中…' + (attempt > 1 ? '（第 ' + attempt + ' 次尝试）' : ''));
      const attemptTimeout = Math.max(AI_RETRY_MIN_TIMEOUT, remaining);
      const ctrl = new AbortController();
      const timer = setTimeout(function () { ctrl.abort(); }, attemptTimeout);
      // 外部取消转发到本 attempt，使 fetch 与 SSE 流式读取一并中断
      let onOuterAbort = null;
      if (outerSignal) {
        if (outerSignal.aborted) ctrl.abort();
        else {
          onOuterAbort = function () { ctrl.abort(); };
          outerSignal.addEventListener('abort', onOuterAbort, { once: true });
        }
      }
      let res, raw, netErr;
      // 本次 attempt 收到的思考字数（跨 try/catch 用：SSE 分支里累加，netErr 分支据此
      // 判断「是超时还是只想不答」——见下方 isAbort 分支）。
      let thinkThisAttempt = 0;
      try {
        res = await apiFetch('/api/interpret', {
          method: 'POST',
          body: JSON.stringify({ panText: panTextSnapshot, messages: history, model: model }),
          signal: ctrl.signal
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.indexOf('text/event-stream') >= 0) {
          // SSE 流式响应：边读边渲染，避免长时间无数据被浏览器/代理断开。
          // 流式期间**不能**放弃超时守卫：旧版 clearTimeout 后 readStreamSSE 自身
          // 无任何超时，上游挂起时 reader.read() 可无限期 pending——用户对着
          // 「推卦中…」干等到服务端 300s 才断开，远超自己声明的 180s 截止策略。
          // 改为把守卫重设为「距 AI_RETRY_DEADLINE 的剩余量」——注意必须
          // 在**收到响应头后**重算：remaining 是 attempt 顶部（进入 apiFetch
          // 之前）算的，未扣除建连耗时，直接复用会让总截止被超出建连耗时
          // 那么久，与「与总截止口径一致」的意图相反（2026-10-21 审计修正）。
          clearTimeout(timer);
          // 空闲判死（2026-10-28 三次修正）：含义改为**链路是否还活着**，
          // 与「模型出不出字」彻底解耦——后者归服务端看门狗判，判完下发 UPSTREAM_STALL。
          let idleTimer = null;
          // 阈值按当前模型取：思考型只是「总时长硬顶」更短（150s），空闲阈值两边同为 30s。
          // 历史教训：曾把思考型压到 45s 去「快判死」，结果 DeepSeek 正常首字节 60~90s
          // 每次都被当掉线 abort，服务端一律记 499，而它自己的 80s 首字节守卫永远轮不到。
          const lim = modelLimits(model);
          const armIdle = function () {
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = setTimeout(function () { ctrl.abort(); }, lim.idleMs);
          };
          // P2-11：流式硬顶不得超过本次 callInterpret 的总截止（AI_RETRY_DEADLINE）。
          // 旧版固定 330s，用户可能等 5.5 分钟而与「180s 截止」的文案/重试策略矛盾。
          const hardCapMs = Math.max(0, Math.min(lim.hardCapMs, AI_RETRY_DEADLINE - (Date.now() - start)));
          const hardCap = setTimeout(function () { ctrl.abort(); }, hardCapMs);
          armIdle();
          let stream;
          let thinkLen = 0;   // 本轮收到的思考草稿字数（用于区分「空响应」与「只想不答」）
          // 重试时不再覆盖已上屏的正文（见 priorText 声明处）。首轮照常逐字流式；
          // 只要曾经上屏过 ≥200 字，后续 attempt 只更新状态行，气泡保持原稿不动。
          const sink = function (text) {
            const t = text || '';
            if (priorText.length >= 200) {
              if (onStatus) onStatus('重新生成中…已收到 ' + t.length + ' 字');
              return;
            }
            priorText = t;
            if (onStream) onStream(t);
          };
          try {
            // 思考进度回调：DeepSeek 的首字节能到 60~90s，期间正文一个字都没有，
            // 旧版界面只显示静止的「推卦中…」，用户现在把草稿字数实时显示出来。
            stream = await readStreamSSE(res, sink, function (n) {
              thinkLen = n;
              thinkThisAttempt = n;
              if (!onStatus) return;
              onStatus('模型思考中… 已输出 ' + (n > 999 ? (n / 1000).toFixed(1) + 'k' : n) + ' 字');
            }, armIdle);
          } finally {
            if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
            clearTimeout(hardCap);
          }
          const text = stream.text;
          // DRAFT_ONLY 不问草稿长短、是否带「结论：」字样：它不是正式回答，首轮与追问都必须降级。
          if (stream.draftOnly) {
            throw {
              kind: 'stream', code: 'REASONING_ONLY',
              message: '模型只返回了思考草稿，没有给出正式断语，请换一个模型'
            };
          }
          if (text) return withSwitchNote(text);
          // 「只想不答」不是网络抖动，重试只会再来一轮长思考：直接给结论让用户换模型。
          // 实测 DeepSeek Flash 在题面含混时会一直写 reasoning（>150s）而不产出正文，
          // 旧版把它归入「返回为空」一路退避重试，用户看到的正是「请求十几次没有结果」。
          if (thinkLen > 500) {
            throw {
              kind: 'api', code: 'REASONING_ONLY',
              message: '模型思考了 ' + (thinkLen > 999 ? (thinkLen / 1000).toFixed(1) + 'k' : thinkLen) +
                ' 字却没有给出正文（思考型模型偶发），请换一个模型或把所测之事写得更具体'
            };
          }
          // 流结束但内容为空，按空响应重试
          // P2-FE-2（2026-11-03）：客户端本地判定的空稿也计入 emptyHits。
          // 旧版只统计服务端 EMPTY_UPSTREAM/EMPTY 两个错误码，而「SSE 流正常
          // 结束但正文为空」与服务端 502 空返回是同一种失败——不计数则
          // 「连续两次空稿换模型」对这条真实路径失效，用户仍要退避重试满 6 次。
          // 阈值与处置和下方 EMPTY_UPSTREAM/EMPTY 分支保持一致（>=2 即换模型或收手）。
          emptyHits++;
          details.push('第' + attempt + '次：大模型返回为空');
          lastErr = { kind: 'empty', message: '大模型返回为空' };
          if (emptyHits >= 2) {
            if (switchModelOnce('连续空返回')) continue;
            throw { kind: 'api', message: '大模型连续两次没有返回内容，请换一个模型或稍后再试', detail: details.join(' | '), code: 'EMPTY' };
          }
          const delay = Math.min(AI_RETRY_MAX_DELAY, AI_RETRY_MIN_DELAY * Math.pow(2, attempt - 1));
          if (Date.now() - start + delay >= AI_RETRY_DEADLINE) break;
          if (onStatus) onStatus('模型返回为空，' + Math.round(delay / 1000) + ' 秒后重试…');
          await sleep(delay);
          continue;
        }
        raw = await res.text();
      } catch (e) {
        netErr = e;
      } finally {
        clearTimeout(timer);
        if (onOuterAbort && outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
      }
      if (netErr) {
        // 外部取消（重新起卦/重新断卦）直接抛出，不走重试也不渲染失败框
        if (outerSignal && outerSignal.aborted) throw { kind: 'aborted', message: '已取消' };
        const isAbort = netErr.name === 'AbortError';
        // 流内错误码（服务端 data:{"error":...}）要按类型分流：配额/配置类重试毫无意义。
        // 2026-10-27 前服务端只在「响应头之前的失败」返回 JSON，这类错误天然走 API 分支；
        // 现在慢上游会先发 SSE 头，错误只能以流内事件送达，故这里必须补一份同样的分类规则。
        const sCode = (netErr && netErr.code) || '';
        const noRetryStream = { UPSTREAM_RATE_LIMITED: 1, NO_KEY: 1, BAD_MODEL: 1, ACCESS_REQUIRED: 1 };
        const sMsg = (netErr && netErr.message) || '未知原因';
        if (pick(noRetryStream, sCode)) {
          throw { kind: 'api', message: sMsg, detail: '', code: sCode };
        }
        /* 「只想不答」与「思考挂死」都是确定性失败：同一盘面重问，它只会再烧一次
           思考预算，正文照样一个字都不出（2026-10-28 实测 deepseek-flash：连撞 6 次，
           1 次 6.9k 字思考 + 5 次空返回）。这类错**不原地重试**，直接换一个能出正文的
           模型再要一稿；换过还不行就报错收手，让用户自己决定。 */
        if (sCode === 'REASONING_ONLY' || sCode === 'UPSTREAM_STALL') {
          details.push('第' + attempt + '次：' + sMsg);
          if (switchModelOnce('该模型只思考不出正文')) continue;
          throw { kind: 'api', message: sMsg, detail: details.join(' | '), code: sCode };
        }
        /* 超时，但期间「只收到思考、正文为零」（2026-10-28 线上实测补的口子）。
           服务端的 15s 心跳与 60s 上游看门狗在 Pages Functions 生产环境里实测**均未生效**：
           四次请求各自只收到开头那一帧 `: ping`，200~330s 的流里再没有任何注释帧。
           于是「上游静默」只能由客户端认定——走到这里说明已经 65s 没有任何 t/r 帧。
           对一个只会写思考的模型，原地重试等于再等 65s 再撞一次，直接换模型。 */
        if (isAbort && thinkThisAttempt > 500 && !String((netErr && netErr.partial) || '').length) {
          const n = thinkThisAttempt;
          const nTxt = (n > 999 ? (n / 1000).toFixed(1) + 'k' : n);
          details.push('第' + attempt + '次：只思考不出正文（' + nTxt + ' 字后静默）');
          if (switchModelOnce('该模型只思考不出正文')) continue;
          throw {
            kind: 'api', code: 'REASONING_ONLY',
            message: '模型思考了 ' + nTxt + ' 字后不再输出，也没有给出正文，请换一个模型或把所测之事写得更具体',
            detail: details.join(' | ')
          };
        }
        /* 已经流出一大段正文再断的，不再从头重跑（2026-10-28）。
           重跑至少要再等一次思考期，用户手里却已经有一份可读的残稿；而「残篇补发」
           本来就会另起一稿把它替换掉。旧版把这段直接丢掉、从头重试，观感就是
           「正文出来了 → 消失 → 第 N 次尝试」。 */
        const partial = (netErr && netErr.partial) || '';
        if (String(partial).length >= 200) {
          return stripStreamWarn(partial) + '\n\n> ⚠ 本卦断语传输中断（' + sMsg +
            '），以上为已收到的部分。';
        }
        if (sCode === 'EMPTY_UPSTREAM') {
          emptyHits++;
          if (emptyHits >= 2) {
            details.push('第' + attempt + '次：' + sMsg);
            if (switchModelOnce('连续空返回')) continue;
            throw { kind: 'api', message: '大模型连续两次没有返回内容，请换一个模型或稍后再试', detail: details.join(' | '), code: sCode };
          }
        }
        if (netErr.kind === 'stream') {
          streamFails++;
          if (streamFails >= 3) {
            throw { kind: 'api', message: '断卦流连续三次中断（' + sMsg + '），请换一个模型或稍后再试', detail: '', code: sCode };
          }
        }
        const msg = isAbort ? '请求超时'
          : (netErr.kind === 'stream' ? ('断卦流中断：' + sMsg)
            : ('网络请求失败：' + sMsg));
        details.push('第' + attempt + '次：' + msg);
        lastErr = { kind: 'net', message: msg };
        const delay = Math.min(AI_RETRY_MAX_DELAY, AI_RETRY_MIN_DELAY * Math.pow(2, attempt - 1));
        if (Date.now() - start + delay >= AI_RETRY_DEADLINE) {
          lastErr = { kind: 'html', message: '接口暂未就绪（已重试，仍无响应）', detail: '' };
          break;
        }
        if (onStatus) onStatus(msg + '，' + Math.round(delay / 1000) + ' 秒后重试…');
        await sleep(delay);
        continue;
      }
      let data;
      try { data = JSON.parse(raw); }
      catch (e) {
        const snippet = raw.replace(/\s+/g, ' ').slice(0, 120);
        details.push('第' + attempt + '次：HTML 响应 ' + snippet);
        lastErr = { kind: 'html', message: '接口暂未就绪（新部署传播中，稍等片刻重试即可）', detail: snippet };
        const delay = Math.min(AI_RETRY_MAX_DELAY, AI_RETRY_MIN_DELAY * Math.pow(2, attempt - 1));
        if (Date.now() - start + delay >= AI_RETRY_DEADLINE) {
          lastErr = { kind: 'html', message: '接口暂未就绪（已重试，仍无响应）', detail: '' };
          break;
        }
        if (onStatus) onStatus('接口未就绪，' + Math.round(delay / 1000) + ' 秒后重试…');
        await sleep(delay);
        continue;
      }
      if (!res.ok) {
        const err = { kind: 'api', message: data.message || data.error || ('HTTP ' + res.status), detail: data.detail || '', code: data.error || '' };
        if (isRetriableError(res, data, 'api')) {
          /* 空返回（EMPTY）与空流同样按「连续两次即换模型」处理：服务端回 502 EMPTY
             表示上游给了一段没有 choices 的 JSON——AI Gateway 日志里那串「1 秒完成、
             0 token」的请求就是这个形状，旧版会老老实实退避重试满 6 次。 */
          if (err.code === 'EMPTY') {
            emptyHits++;
            if (emptyHits >= 2) {
              details.push('第' + attempt + '次：' + err.message);
              if (switchModelOnce('连续空返回')) continue;
              throw { kind: 'api', message: '大模型连续两次返回空内容，请换一个模型或稍后再试', detail: details.join(' | '), code: err.code };
            }
          }
          details.push('第' + attempt + '次：' + err.message + (err.detail ? ' / ' + String(err.detail).slice(0, 80) : ''));
          lastErr = err;
          const delay = Math.min(AI_RETRY_MAX_DELAY, AI_RETRY_MIN_DELAY * Math.pow(2, attempt - 1));
          if (Date.now() - start + delay >= AI_RETRY_DEADLINE) break;
          if (onStatus) onStatus(err.message + '，' + Math.round(delay / 1000) + ' 秒后重试…');
          await sleep(delay);
          continue;
        }
        throw err;
      }
      if (!data.reply) {
        // P2-FE-2（2026-11-03）：非流式 JSON 响应里 reply 为空，与服务端
        // EMPTY 错误码是同一种失败，同样计入 emptyHits——旧版这条本地判空
        // 路径不计数，「连续两次空稿换模型」对它失效。
        emptyHits++;
        details.push('第' + attempt + '次：大模型返回为空');
        lastErr = { kind: 'empty', message: '大模型返回为空' };
        if (emptyHits >= 2) {
          if (switchModelOnce('连续空返回')) continue;
          throw { kind: 'api', message: '大模型连续两次没有返回内容，请换一个模型或稍后再试', detail: details.join(' | '), code: 'EMPTY' };
        }
        const delay = Math.min(AI_RETRY_MAX_DELAY, AI_RETRY_MIN_DELAY * Math.pow(2, attempt - 1));
        if (Date.now() - start + delay >= AI_RETRY_DEADLINE) break;
        if (onStatus) onStatus('模型返回为空，' + Math.round(delay / 1000) + ' 秒后重试…');
        await sleep(delay);
        continue;
      }
      return withSwitchNote(data.reply);
    }
    if (lastErr) {
      if (!lastErr.detail) lastErr.detail = '';
      lastErr.detail = (lastErr.detail ? lastErr.detail + ' | ' : '') + details.join(' | ');
      throw lastErr;
    }
    throw { kind: 'html', message: '接口暂未就绪（已重试，仍无响应）', detail: details.join(' | ') };
  }

  // 失败/无输出时的降级展示：友好提示 + 完整请求内容（可一键复制去任意对话窗口）
  function renderFailBox(el, model, history, err) {
    const cfg = MODELS.filter(function (x) { return x.id === model; })[0] || {};
    const prompt = buildManualPrompt(history);
    // err.detail 的截断顺序：先 slice(0,300) 再 esc()，不可颠倒——
    // 先转义后截断会在 HTML 实体（&amp; / &lt; 等）中间切断，产出半个实体字符串。
    el.innerHTML =
      '<div class="ai-block warn">⚠ ' + esc(err.kind === 'html' ? err.message : '本次未获得断语：' + err.message) +
      (err.detail ? '<div class="muted" style="margin-top:4px;font-size:12px;word-break:break-all">' + esc(String(err.detail).slice(0, 300)) + '</div>' : '') +
      '<div style="margin-top:8px">可将下方请求内容复制到任意大模型对话窗口手动断卦：</div>' +
      '<div class="btn-row" style="margin-top:8px"><button class="btn" data-copy-prompt>复制请求内容</button></div>' +
      '<pre class="pan-text" style="max-height:260px;overflow:auto;margin-top:8px">' + esc(prompt) + '</pre>' +
      '</div>';
    const btn = el.querySelector('[data-copy-prompt]');
    if (btn) btn.onclick = function () {
      const done = function () { btn.textContent = '已复制 ✓'; setTimeout(function () { btn.textContent = '复制请求内容'; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(prompt).then(done).catch(function () { fallbackCopy(prompt); done(); });
      } else { fallbackCopy(prompt); done(); }
    };
  }

  // 模型 id → 安全 DOM id（带哈希，避免 gpt-5.2 与 gpt-52 之类去符号后撞名）
  function midSafe(m) {
    let h = 0;
    for (let i = 0; i < m.length; i++) h = (h * 31 + m.charCodeAt(i)) >>> 0;
    return m.replace(/[^a-zA-Z0-9]/g, '') + h.toString(36);
  }
  function colBody(id) { return document.getElementById('col-' + midSafe(id)); }

  function renderCols() {
    const cs = $('#aiConsensus');
    if (cs) { cs.hidden = true; cs.innerHTML = ''; }
    $('#aiReply').innerHTML = selModels.map(function (m, i) {
      const cfg = MODELS.filter(function (x) { return x.id === m; })[0] || {};
      return '<div class="ai-col">' +
        '<div class="ai-col-head"><span class="ai-col-title">' + esc(cfg.label || m) + '<span class="pv-tag">' + esc(cfg.pv || '') + '</span></span></div>' +
        '<div class="ai-col-body" id="col-' + midSafe(m) + '"></div>' +
        '</div>';
    }).join('');
  }

  $('#btnAI').onclick = async function () {
    if (!pan) return;
    /* P2-FE-8（2026-11-03）：自定义事由的 renderAnalysis 带 250ms 防抖
       （见 #useCustom.oninput）。防抖窗口内点「开始断卦」会用旧 lastAnalysis：
       buildPanText 的「所测：」行读实时 DOM（新题面），而「用神：」行读
       lastAnalysis（旧用神）——模型收到「所测：考试」配「用神：妻财」
       的自相矛盾盘面。此处先把待执行的防抖重算立即冲掉，再进守卫与断卦。
       （无需重算 computePan：pan 只取决于爻值与占时，与题面/用神无关，
       会随题面过期的只有 lastAnalysis。） */
    if (customTimer) { clearTimeout(customTimer); customTimer = null; renderAnalysis(); }
    /* 裸盘面守卫（2026-10-30）：未定用神时，排盘文本不带「用神：」行、旺衰粗判、
       应期窗口与引擎判定，模型只能自取用神——实测同一张盘 Gemini 断无雨、
       DeepSeek 断有雨，分歧全部集中在这一层，与模型能力无关。
       与其让用户拿到两份互相矛盾的断语，不如先要求选定所测之事。 */
    if (!lastAnalysis || !lastAnalysis.yongshen) {
      const box = $('#conclList');
      if (box) {
        // P2-FE-6（2026-11-03）：连点 N 次「开始断卦」会插 N 条相同 warn。
        // 插入前查重：首条已是同文案 warn 则跳过（选定事由后 renderAnalysis
        // 会整体重写 #conclList，旧 warn 自然消失，不会漏提示）。
        const warnTxt = '⚠ 请先选定所测之事（问天气请选「天时 · 雨晴」）。' +
          '未定用神时盘面不带旺衰粗判／应期窗口／引擎判定，模型会各自取用神，两份断语必然互相矛盾。';
        const first = box.firstElementChild;
        const dup = !!first && first.className === 'warn' && first.textContent === warnTxt;
        if (!dup) box.insertAdjacentHTML('afterbegin', '<li class="warn">' + warnTxt + '</li>');
      }
      // 同一句也要显示在「断卦结果」里——用户是在这个面板点的按钮，
      // 提示只写到「分析」卡片里，等于点了没反应（王哥 11-12 反馈）
      renderAIEmpty('⚠ 还没有断卦：请先选定<b>所测之事</b>（回「首页排盘」，在卦象下方选事类或自填事由），再点【开始断卦】。<br>' +
        '未定用神时，盘面不带旺衰粗判与应期窗口，各模型会各自取用神，两份断语必然互相矛盾。');
      const sel = $('#useSelect');
      if (sel) { try { sel.focus(); sel.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { sel.focus(); } }
      return;
    }
    const btn = $('#btnAI');
    btn.disabled = true; btn.textContent = '卦师推敲中…';
    // 整体 try/finally：renderCols()/colBody()/Promise.all() 任一在 try 之外抛错，
    // 按钮恢复那两行就不会执行，按钮将永久停在「卦师推敲中…」禁用态。
    try {
      // 新一轮断卦：递增代数 + 新建 AbortController，中断上一轮在途请求
      aiGen++;
      if (aiAbort) { try { aiAbort.abort(); } catch (e) { /* 已 abort 则忽略 */ } }
      aiAbort = new AbortController();
      const myGen = aiGen;
      const mySignal = aiAbort.signal;
      aiStates = {};
      followUpNote = '';   // 新卦不继承上一卦的应期与前提
      renderCols();
      selModels.forEach(function (m) {
        const el = colBody(m);
        if (el) el.innerHTML = '<div class="loading">推卦中…</div>';
      });
      concl = {};
      await Promise.all(selModels.map(async function (m) {
        try {
          const onStatus = function (msg) {
            if (myGen !== aiGen) return;   // 已进入新一轮，丢弃旧状态回调
            const el = colBody(m);
            if (el) el.innerHTML = '<div class="loading">' + esc(msg) + '</div>';
          };
          const onStream = function (text) {
            if (myGen !== aiGen) return;
            const el = colBody(m);
            if (el) {
              el.innerHTML = '<div class="ai-block">' + mdLite(text) + '</div>';
              scrollBody(el);
            }
          };
          let reply = await callInterpret(m, [], onStatus, onStream, { gen: myGen, signal: mySignal });
          if (myGen !== aiGen) return;     // 旧代响应：不写入状态、不渲染

          /* 断语未完篇 → 自动补一次（2026-10-21）。
             首轮不再走网关缓存后，每次都是真生成，模型偶发提前收尾（实测
             deepseek 8 s / 951 字符、gemini 137 tokens），用户拿到的半篇连「结论：」
             行都没有，只能自己再点一次。这里检测到就自动重来一遍，把完整稿
             覆盖上去，用户最多多等一次生成，不用自己判断「是不是没写完」。
             2026-10-21 晚：补发改用兄弟模型（见 retryModelFor）——同模型重跑
             对 3.6 的 46% 残篇率没有改善，换 3.8 才拿得到完篇。
             只补一次：再失败就保留较长的一稿并显示提示，避免反复烧调用。

             2026-10-25 重写期渲染：补全稿 / 校正稿**不再逐帧重画可见气泡**。
             旧版把首稿用的同一个 onStream 传给重写请求，气泡从空开始重新流一遍，
             用户看到「断语先出一段碎片，收尾后又整篇重来」——像交付了两次。
             现在：当前稿原样保留（压暗），顶部一条状态条只更新已收到字数，
             重写完成后由下面那次整块渲染一次性替换。 */
          let curDraft = mdLite(reply || '');   // 每次重写前刷新为「此刻展示在气泡里的稿」
          const rewriteView = function (label, chars) {
            if (myGen !== aiGen) return;
            const el = colBody(m);
            if (!el) return;
            let bar = el.querySelector('.rw-bar');
            if (!bar) {
              el.innerHTML = '<div class="rw-bar"></div>' +
                '<div class="ai-block rw-draft">' + curDraft + '</div>';
              bar = el.querySelector('.rw-bar');
            }
            if (bar) {
              bar.textContent = '⟳ ' + label + (chars ? '（已收到 ' + chars + ' 字）' : '');
            }
            scrollBody(el);
          };
          const rwStatus = function (label) {
            return function () { rewriteView(label, 0); };
          };
          const rwStream = function (label) {
            return function (text) { rewriteView(label, text ? text.length : 0); };
          };

          let retriedWith = '';
          /* 判残篇只看**剥掉提示后的正文**（2026-10-28）。旧版对拼了提示的全文测
             /结[论局]/，而提示文案里自带「结论：」三个字 → 残篇恒被判为完篇，
             这套补发在最该触发的地方从来没触发过。另外：只要尾部带过提示
             （未完篇 / 只有草稿 / 传输中断 / length 截断），即使结构齐全也再要一稿。 */
          const bareReply = stripStreamWarn(reply);
          const wasTruncated = String(bareReply).length !== String(reply || '').length;
          if (reply && reply.length > 30 && (!/结[论局]\s*[：:]/.test(bareReply) || wasTruncated)) {
            const alt = repairModelFor(m);
            const label = alt !== m ? '断语未写完，改用 ' + alt + ' 重新生成' : '断语未写完，正在重新生成';
            curDraft = mdLite(reply);   // 残篇也要留着现形，用户才知道「往哪儿补」
            let retry = '';
            try {
              /* 补发只给 2 次（2026-10-30，原 3 次）。
                 补发是一次**完整重生成**，不是续写：deepseek 单次要 60~90s 首字节 + 长正文，
                 180s 总预算连一次都紧。原参数下第 3 次必然只剩 15s 最小超时，白烧一次调用，
                 用户侧读到的却是「连续 3 次尝试都没有拿到完整断语」——把预算不足伪装成模型不行。
                 2 次 + 换快模型（repairModelFor）足够：gemini-3.6 一次约 52s 完篇。 */
              retry = await callInterpret(alt, [], rwStatus(label), rwStream(label),
                { gen: myGen, signal: mySignal, maxAttempts: 2 });
            } catch (e) {
              if (e && e.kind === 'aborted') throw e;
              // 补发失败不得清空首稿：用户手里那段残篇已经比空白失败框更有信息量。
              retry = '';
              /* 把首稿的中断原因一并留在提示里（2026-10-30）。
                 旧版只说「补发失败」，看不出首稿是模型自己停、被 length 截断、还是上游静默——
                 而这三者的处置完全不同。带着这句，用户一张截图就能定位，不必再翻日志。 */
              const cutWhy = (String(reply || '').match(/本卦断语(未完篇|传输中断)[（(]([^）)]*)[）)]/) || []);
              reply = String(reply || '') + '\n\n> ⚠ 本卦断语补发失败（' +
                (e && e.message ? e.message : '接口暂不可用') + '）' +
                (cutWhy[1] ? '；首稿' + cutWhy[1] + '（' + cutWhy[2] + '）' : '') +
                '，以上为首稿残篇。';
            }
            if (myGen !== aiGen) return;
            const retryBare = stripStreamWarn(retry);
            const good = !!retry && (/结[论局]\s*[：:]/.test(retryBare) || retryBare.length > bareReply.length);
            if (good) {
              reply = retry;
              // 只有真的换上、且模型不同才标注，避免「补全」二字在默认路径上刷屏
              if (alt !== m) retriedWith = alt;
            }
          }

          /* 盘面事实冲突 → 把冲突点回灌给模型，只重写一次。
             旧版只在断语下方提示，用户拿到的仍是写错的正文；重写一次能消掉
             大半「世应写反／卦名写错」且不会无限循环（仅一次机会）。
             2026-10-28：残稿不做校正——半篇里的「冲突」多半是没写完造成的，
             再花一次生成去纠正它，收益为零。 */
          let corrected = false;
          const curTruncated = stripStreamWarn(reply).length !== String(reply || '').length;
          if (HAS_ABSORB && !curTruncated) {
            try {
              const fa = C.auditFactClaims(reply, pan);
              if (fa && !fa.accepted && fa.errors.length) {
                const list = fa.errors.slice(0, 6).map(function (e) {
                  return (e.at ? e.at + '：' : e.type + '：') + '断语作「' + e.claimed + '」，卦盘实为「' + e.actual + '」';
                }).join('；');
                const label = '发现 ' + fa.errors.length + ' 处与卦盘不符，按盘面校正中';
                curDraft = mdLite(reply);   // 展示的就是这一稿（可能已是补全稿）
                reply = await callInterpret(m, [
                  { role: 'assistant', content: reply },
                  { role: 'user', content: '上一稿有 ' + fa.errors.length + ' 处与卦盘不符：' + list +
                    '。请严格对照盘面全文重写，保持原有结构，不得保留上述错误表述，也不要解释修改过程。' }
                ], rwStatus(label), rwStream(label), { gen: myGen, signal: mySignal, maxAttempts: 3 });
                corrected = true;
              }
            } catch (e) { /* 审计或重写失败：保留首稿，不打断 */ }
          }
          if (myGen !== aiGen) return;

          const cc = parseConclusion(stripStreamWarn(reply));
          // 验证标志随 cc 进 concl[m]（中-8：旧版写模块级 lastVerify 单变量会串显）
          // 输出前一致性校验（M21 · 应期同域）：模型给的「应期」粒度不得细于事项跨度。
          // 这一步是确定性的——引擎已判出跨度，模型写日级应期就是自相矛盾，
          // 与其让用户事后发现，不如此刻把冲突与撤回模板一并摆出来。
          let yqCheck = null, pj = null;
          if (HAS_PREMISE) {
            try {
              // 与 premiseBlock 取同一题面：否则预检按标签判月级、校验按原文判日级，
              // 同一份断语会被自己判成冲突。
              pj = C.premise.judge(questionText(), premiseDomainKey());
              yqCheck = C.premise.checkYingqi(cc.yingqi, pj);
              cc.spanUnit = pj.effUnit;
              cc.premiseJudge = pj;
            } catch (e) { yqCheck = null; }
          }
          concl[m] = cc;
          aiStates[m] = { history: [{ role: 'assistant', content: reply }] };
          const bodyEl = colBody(m);
          if (bodyEl) {
            // 前提完整性徽标：完整→灰；缺失/前提未定→黄（不是错误，是「这份断语在哪种前提下成立」）。
            let premiseLine = '';
            if (cc.premise) {
              const okP = /^\s*完整/.test(cc.premise);
              premiseLine = '<div class="' + (okP ? 'muted' : 'warn') + '" style="margin-top:4px;font-size:12px">前提 ' +
                esc(cc.premise) + '</div>';
            } else if (pj && pj.high.length) {
              // 模型漏报前提完整性，而引擎判定有高风险缺项：这是契约未遵守，须显式提示。
              premiseLine = '<div class="warn" style="margin-top:4px;font-size:12px">前提 未申报（引擎预检：' +
                esc(pj.high.map(function (x) { return x.label; }).join('、')) + '属高风险缺项）</div>';
            }
            let yqLine = '';
            if (yqCheck && !yqCheck.ok) {
              const hard = yqCheck.level === 'violation';
              const why = yqCheck.code === 'YINGQI_TOO_FINE'
                ? ('应期粒度细于事项跨度（' + pj.effLabel + '）')
                : ('应期粒度与事项跨度不符（' + pj.effLabel + '）');
              // 撤回模板只在硬冲突时给：「原应期作废」是很重的话，软提示滥用会让它失去分量。
              const tpl = hard && HAS_PREMISE && C.premise.withdraw
                ? C.premise.withdraw(cc.yingqi, why, pj.effLabel) : '';
              yqLine = '<div class="' + (hard ? 'warn' : 'muted') + '" style="margin-top:4px;font-size:12px">' +
                (hard ? '⚠ ' : '· ') + esc(yqCheck.msg) +
                (tpl ? '<div style="margin-top:2px">' + esc(tpl) + '</div>' : '') + '</div>';
            }
            const card = cc.trend
              ? '<div class="verdict" style="font-size:13px;margin-bottom:6px">结论 <b>' + esc(cc.trend) + '</b>' +
                (cc.yingqi ? ' ｜ 应期 ' + esc(cc.yingqi) : '') +
                (cc.yongshen ? ' ｜ 用神 ' + esc(cc.yongshen) : '') +
                premiseLine + yqLine +
                (cc.verify ? '<div style="margin-top:4px">验证 <b>' + esc(cc.verify) + '</b></div>'
                  : '<div class="muted" style="margin-top:4px;font-size:12px">此卦未给出可核对标志，事后无法回填</div>') +
                '</div>'
              : '';
            bodyEl.innerHTML = card + '<div class="ai-block">' + mdLite(reply) + '</div>' + auditHTML(reply) + checklistHTML(m) +
              (corrected ? '<div class="muted" style="margin-top:6px;font-size:12px">已按盘面校正 1 次</div>' : '') +
              (retriedWith ? '<div class="muted" style="margin-top:6px;font-size:12px">首稿未完篇，本稿由 ' + esc(retriedWith) + ' 补全</div>' : '');
            // 复制的是模型原文（正文末尾本含「结论/应期」四行），不拼前端解析出的卡片，避免重复
            attachCopyBtn(colHeadOf(m), reply);
            scrollBody(bodyEl);
          }
        } catch (e) {
          if (e && e.kind === 'aborted') return;   // 被新一轮取消，静默退出
          if (myGen !== aiGen) return;
          const el = colBody(m);
          if (el) renderFailBox(el, m, [], e);
        }
      }));
      // P2-FE-1（2026-11-03）：收尾三行同样要过代际守卫。旧轮次被新一轮
      // （重新起卦/重新断卦递增 aiGen）打断后，Promise.all 仍会等到途中的
      // 请求结束再往下走，无守卫时 renderConsensus/chatBox/autoSaveCast
      // 会把旧轮的半成品状态刷上新一轮的界面（瞬闪），并多打一次半成品存档。
      // 守卫写法与上方 catch 及函数内其余回调一致：return 会走 finally
      // 恢复按钮，不会跳过必要的清理。
      if (myGen !== aiGen) return;
      renderConsensus(concl);
      $('#chatBox').hidden = !Object.keys(aiStates).length;
      autoSaveCast();
    } finally {
      btn.disabled = false; btn.textContent = '重新断卦';
    }
  };

  let chatBusy = false;
  // 追问消息块 id 唯一序号：旧版每次追问都用同一个 chatload-<hash>，
  // 而完成时只改 innerHTML 不移除 id，第二次起 getElementById 只会命中第一个，
  // 后续追问全部渲染到第一轮的消息块里。加序号保证每轮独立。
  let chatSeq = 0;
  async function sendChat() {
    const input = $('#chatInput');
    const q = input.value.trim();
    if (!q || chatBusy || !Object.keys(aiStates).length) return;
    chatBusy = true;
    input.value = '';
    // 整体 try/finally：Promise.all 之外若抛错（如 colBody 返回 null 使 insertAdjacentHTML 失败），
    // 末行 chatBusy=false 不会执行，此后所有追问都会被 chatBusy 永久静默拦截。
    try {
      const active = Object.keys(aiStates);
      // 追问沿用当前代数：若在途时用户点[重新断卦]（代数递增），
      // 旧追问的响应会被下方代数比对丢弃。
      const myGen = aiGen;
      // 每轮追问为每个模型分配独立 id，避免旧版共用一个 id 时
      // getElementById 只命中第一个消息块（后续追问全部串到第一轮）。
      const chatIds = {};
      active.forEach(function (m) {
        aiStates[m].history.push({ role: 'user', content: q });
        const el = colBody(m);
        if (!el) return;
        const chatId = 'chatload-' + midSafe(m) + '-' + (++chatSeq);
        chatIds[m] = chatId;
        el.insertAdjacentHTML('beforeend',
          '<div class="msg user"><b>问：</b>' + mdLite(q) + '</div><div class="msg ai" id="' + chatId + '"><span class="loading">推敲中…</span></div>');
        scrollBody(el);
      });
      // 同盘追问的前提变动提示（R5）：用户补充的信息可能把时间跨度改掉
      //（如补一句「是明年考」）。旧版全程不提示，模型会静默把原应期改写成新的日级日期，
      // 用户以为断的是同一件事。这里把「原应期 + 跨度变化」摆到它面前，逼它走撤回模板。
      followUpNote = '';
      if (HAS_PREMISE && C.premise.followUpHint) {
        const prev = concl[active[0]];
        if (prev && prev.yingqi) {
          try {
            const hint = C.premise.followUpHint(prev, questionText() + ' ' + q);
            if (hint) followUpNote = '【同盘追问 · 前提变动】' + hint;
          } catch (e) { /* 预检失败不影响追问主流程 */ }
        }
      }
      await Promise.all(active.map(async function (m) {
        const loadEl = document.getElementById(chatIds[m]);
        // 本次追问已入栈，须整段送出：旧版 slice(0,-1) 把刚入栈的问题切掉，大模型收不到追问
        const historySnapshot = aiStates[m].history.slice();
        try {
          const reply = await callInterpret(m, historySnapshot, function (msg) {
            if (loadEl) loadEl.innerHTML = '<span class="loading">' + esc(msg) + '</span>';
          }, function (text) {
            if (loadEl) loadEl.innerHTML = mdLite(text);
            scrollBody(colBody(m));
          }, { gen: aiGen, signal: aiAbort ? aiAbort.signal : null });
          // 追问在途时用户点[重新断卦]：代数已变，丢弃旧响应，
          // 否则旧卦的 assistant 回复会被追加进新卦 history，下一轮追问
          // 会把两个卦象的盘面文本混在一趟上下文里发给模型。
          if (aiGen !== myGen) return;
          aiStates[m].history.push({ role: 'assistant', content: reply });
          if (loadEl) {
            loadEl.innerHTML = mdLite(reply) + auditHTML(reply);
            attachCopyBtn(loadEl, reply);
          }
          scrollBody(colBody(m));
        } catch (e) {
          if (e && e.kind === 'aborted') return;
          if (aiGen !== myGen) return;
          // 本次追问没有得到 assistant 回答时回滚 user 消息：否则历史里会留下连续 user，
          // 下一轮请求带着「没答完的孤儿问题」，上下文被污染。
          const hist = aiStates[m] && aiStates[m].history;
          if (hist && hist.length === historySnapshot.length) {
            const last = hist[hist.length - 1];
            if (last && last.role === 'user' && last.content === q) hist.pop();
          }
          if (loadEl) {
            const box = document.createElement('div');
            loadEl.innerHTML = '';
            loadEl.appendChild(box);
            // 失败降级：手动提示词须含本次追问（同样用整段历史）
            renderFailBox(box, m, historySnapshot, e);
          }
        }
      }));
      autoSaveCast();
    } finally {
      chatBusy = false;
    }
  }
  $('#btnChat').onclick = sendChat;
  // isComposing：IME 组字确认时 Enter 同样触发 keydown，旧版会把残缺的候选词
  // 当即发送——问题进入 aiStates[m].history 无法收回，input.value 被清空丢字。
  $('#chatInput').onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) sendChat(); };

  // 判据快照：把断卦时刻的用神/粗判/应期窗口/置信度/区间宽度固化成 JSON，
  // 随 recordPayload 与 panText 同批入库。字段来源与缺失规则见 docs/proposal-baseline-column.md §三。
  // 缺失一律 null（不用空串/0）；无任何判据可存时整体返回 null（列保持 NULL）。
  // 保存时刻若 lastAnalysis 为空（先摇卦后选事类、自定义事由推不出关键词、
  // 或页面久未刷新仍跑旧脚本），现场按当前事类重算一次判据。
  // 判据是一切回访任务的唯一入口：没有它 → 无应期窗口 → 无回访 → 命中率分母永远 0。
  // 只读重算：不写 lastAnalysis、不动任何界面。
  function analysisForSave() {
    if (lastAnalysis) return lastAnalysis;
    if (!pan) return null;
    const target = $('#useSelect').value;
    let effTarget = target, customKw = '';
    // P2-7（2026-11-09）：与 renderAnalysis 同源。天气类在断法层映射到父母；
    // 自定义既无关键词又手动指定了用神时，用 lastManualYong，不能直接回落
    // C.analyze(pan,'天气'/'__custom__') → yongshen:null、trend:'待审'。
    if (target === '天气') {
      effTarget = '父母';
    } else if (target === '__custom__') {
      const sug = (typeof C.suggestYongshen === 'function') ? C.suggestYongshen(userText()) : null;
      // 两处口径合一（2026-11-10 合并）：sug 命中时做「天气→父母」映射
      // （analyze 只认六亲，不映射则判据 yongshen 恒为 null、占雨卦例无回访基准）；
      // 未命中但用户手动指定过用神时回落 lastManualYong（dsh P2-7）。
      if (sug) { effTarget = sug.rel === '天气' ? '父母' : sug.rel; customKw = sug.kw; }
      else if (lastManualYong) effTarget = lastManualYong;
    }
    if (!target || (target === '__custom__' && !customKw && !lastManualYong)) return null;
    try {
      // 与 renderAnalysis 同口径：写了原文就带 topic，否则保存的判据与页面所见会不同源
      const hasTopic = !!(customKw || lastManualYong || userText());
      return C.analyze(pan, effTarget, hasTopic ? { topic: questionText() } : undefined);
    } catch (e) { return null; }
  }

  function baselineSnapshot() {
    const a = analysisForSave();
    if (!a) return null;
    const w = a.yingqiWindow || null;
    const y = a.yongshen;
    const snap = {
      yongshen: (y && y.line) ? (y.type + ' ' + y.line.lq + y.line.zhi) : null,
      trend: a.trend || null,
      window: null,
      confidence: w ? w.confidence : null,          // blocked 时照写（'低'），与 renderYingqi 显示一致
      spread: (w && w.spread != null) ? w.spread : null
    };
    if (w) {
      snap.window = (w.status === 'blocked')
        ? { status: 'blocked', blockedBy: w.blockedBy || '', text: w.text || '' }
        : { status: 'ok', lo: w.lo, hi: w.hi, dayLo: w.dayLo, dayHi: w.dayHi,
            dateLo: w.dateLo, dateHi: w.dateHi, text: w.text };
    }
    if (!snap.yongshen && !snap.trend && !snap.window) return null;
    return snap;
  }

  function recordPayload() {
    const pil = pan.pillars;
    // 干支排盘：库里没有公历可写，datetime 存干支原文并标注口径；
    // tosses 由六爻网格即时换算（干支模式下 records 恒为空）。
    const isGz = !!pil.ganzhiMode;
    const tossArr = isGz
      ? gzVals().map(function (v) { return { val: v, mode: 'ganzhi' }; })
      : records;
    return {
      id: castId,
      datetime: isGz ? ('干支 ' + gzPillarText(pil)) : fmtDT(selectedDate),
      /* 阳历一律并进 pillars（「干支 … ／ 阳历 …」）：不入新列、走既有字段，
       * 详见 pillarsForStore 的注释。
       * 两种口径都要拼——原来只在干支口径下拼，手摇的盘落库后只剩四柱，
       * 再装入就看不出是公历哪天占的（王哥 2026-11-30 提的）。
       * datetime 里虽然也有公历，但它是「创建/起卦那条路」的字段，
       * 干支盘根本不用它；统一进 pillars，还原时只有一条路可走。 */
      pillars: pillarsForStore(pil, pan.solarText || solarTextOfDate(selectedDate)),
      // 卦例库统一存「标签｜原文」：原先固定类存的是整条选项文案
      // （「求财 · 买卖 · 财物 · 妻（男测婚姻）」），既长又丢用户原话。
      question: currentQuestion(),
      hex: pan.benName + (pan.hasBian ? ' 之 ' + pan.bianName : '（静卦）'),
      tosses: tossArr,
      panText: buildPanText(true),
      // 断语栏：自己写的随记录走（古籍卦例装入时带出的原文断语也算这一卦的断语）
      conclusion: (duan.text || '').trim(),
      baseline: baselineSnapshot(),
      messages: aiStates   // { modelId: [{role, content}] }
    };
  }

  let autoSavePromise = null;
  // 入库回执：旧版只有一句静默 catch，于是「未登录被拒」「服务端 500」
  // 「存进去了但没有判据」三种状态在界面上一模一样——线上 20 卦 0 判据、
  // readings 表 0 行就这样空转了近一个月没人察觉。此处把三种状态分开显示。
  function showSaveTip(ok, hasBaseline, msg) {
    const tip = $('#saveTip');
    if (!tip) return;
    if (!ok) {
      tip.hidden = false;
      tip.textContent = '未入卦例库：' + (msg || '请检查登录状态后重试');
      return;
    }
    if (hasBaseline === false) {
      tip.hidden = false;
      tip.textContent = '已入卦例库，但本卦没有判据快照（未选「所测之事」）→ 无应期窗口 → 不会派生回访任务，事后也不进命中率统计。选好事类后重新存入即可补上。';
      return;
    }
    tip.hidden = true; tip.textContent = '';
  }

  async function autoSaveCast() {
    if (!pan) return;
    // P1-6：保存代际。请求在途时用户点「重新起卦」→ resetAIState 递增 saveGen，
    // 旧响应返回后不得再把旧 id 写回 castId；否则下一卦会带着旧 id 走
    // ON CONFLICT，把旧记录整行覆盖（records.js 更新全部盘面字段）。
    const myGen = saveGen;
    // 串行化：旧版 autoSaveCast 与 [存入卦例库] 都不 await，用户在其在途时点手动保存，
    // 两个 POST 都带 id:null → 服务端各生成一个 UUID → 卦例库出现两条重复记录，
    // 且后返回的把 castId 改成另一条的 id，后续自动保存更新的是另一条。
    const run = (autoSavePromise || Promise.resolve()).then(async function () {
      try {
        // silent：未登录时不弹口令框，静默跳过（但结果要回显，见 showSaveTip）
        const res = await apiFetch('/api/records', { method: 'POST', body: JSON.stringify(recordPayload()) }, true);
        const data = await res.json().catch(function () { return {}; });
        if (myGen !== saveGen) return;   // 已重新起卦/撤销：旧结果不得污染新盘
        if (res.ok && data.id) {
          castId = data.id;
          $('#btnSave').textContent = '已入卦例库 ✓';
          showSaveTip(true, data.hasBaseline !== false, '');
        } else if (!readCode()) {
          showSaveTip(false, null, '未口令登录（点「口令登录」后重新存入）');
        } else {
          showSaveTip(false, null, '服务端返回 ' + res.status + (data && data.message ? ' · ' + data.message : ''));
        }
      } catch (e) {
        if (myGen !== saveGen) return;
        showSaveTip(false, null, '网络异常或数据库未绑定');
      }
    });
    autoSavePromise = run.catch(function () {});
    return run;
  }

  $('#btnSave').onclick = async function () {
    if (!pan) return;
    const btn = $('#btnSave'); btn.disabled = true;
    const myGen = saveGen;
    try {
      // 先等挂起的自动保存落定，避免与手动保存并发写出两条记录（见 autoSaveCast 注释）
      if (autoSavePromise) { try { await autoSavePromise; } catch (e) { /* 自动保存失败不阻断手动保存 */ } }
      if (myGen !== saveGen) return;
      const res = await apiFetch('/api/records', { method: 'POST', body: JSON.stringify(recordPayload()) });
      const data = await res.json();
      if (myGen !== saveGen) return;   // 在途时已重新起卦：不要写回旧 id
      if (!res.ok) throw new Error(data.message || '保存失败');
      castId = data.id;

      /* 分类单独写一步（2026-11-17）。
       * 为什么不塞进主 POST：主 POST 的 INSERT 清单刻意不含 category——一旦加上，
       * 没跑过 ALTER 的旧库会「no such column」整条失败，连卦例都存不进去。
       * 分类写失败不算保存失败（盘面已经进库了），只把提示说清楚。 */
      const catEl = $('#saveCat');
      const catWanted = catEl ? String(catEl.value || '').trim() : '';
      let catErr = '';
      if (catWanted && castId) {
        try {
          const r2 = await apiFetch('/api/records?meta=1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: castId, category: catWanted })
          });
          if (!r2.ok) {
            const d2 = await r2.json().catch(function () { return {}; });
            catErr = d2.message || ('HTTP ' + r2.status);
          } else if (libCatsAll(libRecs).indexOf(catWanted) < 0) {
            const list = libCatsCustom(); list.push(catWanted); libCatsSaveCustom(list);
          }
        } catch (e) { catErr = (e && e.message) || String(e); }
      }
      btn.textContent = '已入卦例库 ✓';
      showSaveTip(true, data.hasBaseline !== false, catErr ? ('分类没存上：' + catErr) : '');
      if (catWanted) {
        const tip = $('#saveTip');
        if (tip && !catErr) {
          tip.hidden = false;
          tip.textContent = (tip.textContent || '') + '　·　已归到分类「' + catWanted + '」';
        }
      }
    } catch (e) {
      if (myGen === saveGen) {
        showSaveTip(false, null, e.message);
        alert('保存失败：' + e.message);
      }
    } finally { btn.disabled = false; }
  };

  // ---------- 三模型对账（Workers AI 免费额度，2026-10-29）----------
  // 只把「盘面事实 + 引擎口径」送出去，不送断语全文：三票回答的是同一道题，
  // 差异才有比较价值；送散文只会引入文风噪音。
  function voteStateText(a) {
    const p = pan.pillars;
    const lines = pan.lines.map(function (l) {
      return (l.pos + 1) + '爻 ' + l.gan + l.zhi + ' ' + l.lq +
        (l.moving ? ' 动→' + (l.bian ? l.bian.gan + l.bian.zhi : '') : ' 静');
    });
    return [
      p.yearGZ + '年 ' + p.monthGZ + '月 ' + p.dayGZ + '日 ' + p.hourGZ + '时　旬空 ' + (p.kongStr || '—'),
      '本卦 ' + pan.benName + (pan.hasBian ? ' 之 ' + pan.bianName : '（静卦）'),
      '宫 ' + pan.palace + '（' + pan.palaceWx + '）　世' + (pan.shi + 1) + '爻　应' + (pan.ying + 1) + '爻',
      lines.join('\n'),
      '引擎取用神 ' + (a && a.yongshen ? a.yongshen.type + ' ' + a.yongshen.line.zhi : '未取') +
        '　粗判 ' + ((a && a.trend) || '—')
    ].join('\n');
  }

  const _btnVote = $('#btnVote');
  if (_btnVote) _btnVote.onclick = function () {
    if (!pan) { alert('先完成起卦，再对账。'); return; }
    const a = analysisForSave();
    const w = a && a.yingqiWindow;
    const mv = [];
    (pan.moving || []).forEach(function (on, i) { if (on) mv.push((i + 1) + '爻'); });
    // 对账记录同理存「标签｜原文」，与卦例库保持一致
    const askText = currentQuestion();
    const spec = {
      ts: Date.now(),
      state: voteStateText(a),
      ask: askText || '',
      gua: pan.benName,
      bian: pan.hasBian ? pan.bianName : '（静卦）',
      yong: (a && a.yongshen) ? (a.yongshen.type + ' ' + a.yongshen.line.zhi) : '',
      trend: (a && a.trend) || '',
      yingqi: (w && w.status === 'ok') ? (w.dateLo + '—' + w.dateHi) : ((w && w.text) || '—'),
      meta: [
        ['月建', pan.pillars.monthGZ],
        ['日辰', pan.pillars.dayGZ],
        ['旬空', pan.pillars.kongStr || '—'],
        ['动爻', mv.length ? mv.join('、') : '无']
      ]
    };
    try { localStorage.setItem('ly.vote.cast', JSON.stringify(spec)); } catch (e) { /* 隐私模式可能禁用，页面会退化为样例 */ }
    window.open('/vote.html?v=20261109a', '_blank');
  };

  // ---------- 卦例库口令登录 ----------
  function renderLoginBtn() {
    const btn = $('#btnLogin'), tip = $('#loginTip');
    if (!btn) return;
    const logged = !!readCode();
    btn.textContent = logged ? '已登录 · 退出' : '口令登录';
    if (tip) tip.textContent = logged ? '已登录（本次会话有效），断卦后自动入卦例库' : '卦例库需口令，浏览与装入均需登录';
  }
  const _btnLogin = $('#btnLogin');
  if (_btnLogin) _btnLogin.onclick = async function () {
    if (readCode()) {
      writeCode('');
      renderLoginBtn();
      return;
    }
    const code = prompt('请输入卦例库口令：');
    if (!code) return;
    writeCode(code);
    // 验证探针：只校验口令不落库
    try {
      const res = await fetch('/api/records?verify=1', { method: 'POST', headers: apiHeaders(), body: '{}' });
      if (res.status === 401) {
        writeCode('');
        alert('口令错误');
      } else if (res.status === 429) {
        alert('口令错误次数过多，请稍后再试');
      }
    } catch (e) { /* 网络异常时保留输入，实际写入时再校验 */ }
    renderLoginBtn();
  };

  // ---------- 结果回执与命中率统计（M16） ----------
  // 排盘与断卦都不增加卦象与所占之事间的互信息（数据处理不等式），
  // 唯一能估它下界的工程路径是攒「卦象—结果」成对样本。此处只做忠实记录与汇总，
  // 样本不足时不宣称任何预测效力（见 README M16）。
  const OC_RESULT = { success: '事已成', fail: '事败', partial: '部分应验', unclear: '成败未明' };
  const OC_YINGQI = { on_time: '应期准', missed: '应期不准', pending: '应期未至', unclear: '应期未明' };
  // 应验窗口分桶（M17）：3 / 7 / 30 / 90 日以上。
  // 分桶不是分类癖：短线应期靠日辰冲动、值日、出空；长线靠月建旺衰、旬空填实、伏神出现。
  // 两者机制不同，混池求出的「准确率」既不能反映短线也不能反映长线，故统计口径一律分行报。
  const OC_WINDOW = { d3: '3 日内', d7: '7 日内', d30: '30 日内', d90: '90 日以上' };
  const OC_WINDOW_ORDER = ['d3', 'd7', 'd30', 'd90'];
  function parseOutcome(raw) {
    if (!raw) return null;
    let o = raw;
    if (typeof raw === 'string') { try { o = JSON.parse(raw); } catch (e) { return null; } }
    if (!o || typeof o !== 'object') return null;
    // pick 防原型链：outcome 来自 D1 历史数据，result 为 'toString' / 'constructor'
    // 时 OC_RESULT[o.result] 会取到原型属性（truthy）而通过校验，
    // 随后把函数源码 esc() 之后渲染进徽章。
    if (!pick(OC_RESULT, o.result) && !pick(OC_YINGQI, o.yingqi)) return null;
    return o;
  }
  function outcomeBadge(raw) {
    const o = parseOutcome(raw);
    if (!o) return '';
    const cls = o.result === 'success' ? ' oc-success' : o.result === 'fail' ? ' oc-fail' : o.result === 'partial' ? ' oc-partial' : '';
    const parts = [];
    if (pick(OC_RESULT, o.result)) parts.push(OC_RESULT[o.result]);
    if (pick(OC_YINGQI, o.yingqi)) parts.push(OC_YINGQI[o.yingqi]);
    return '<span class="oc-badge' + cls + '" title="结果回执">' + esc(parts.join(' · ')) + '</span>';
  }
  // 判据快照防御解析（M17-A）：与 parseOutcome 同款——字符串先 JSON.parse，
  // 失败或非对象一律 null；三主字段全空同样按「无快照」处理（详情页不渲染对照区）。
  function parseBaseline(raw) {
    if (!raw) return null;
    let b = raw;
    if (typeof raw === 'string') { try { b = JSON.parse(raw); } catch (e) { return null; } }
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    if (!b.yongshen && !b.trend && !b.window) return null;
    return b;
  }
  // 「判据对照」块：左=断卦时存的判据快照，右=事后据实回填的事实。只读并排，无输入无按钮。
  // 文案红线（docs/proposal-baseline-column.md §5.3）：不出现准确率/命中率类词；不渲染
  // ✓/✗ 与「与事实一致/不一致」的机器结论；事实侧不用 oc-success/oc-fail 彩色徽标——
  // 那两色在本页语义是「事之成败」，出现在对照区会被读成「判对了/判错了」。
  function baselineCmpHTML(raw, oc) {
    const bl = parseBaseline(raw);
    if (!bl) return '<div class="muted" style="margin-top:12px;font-size:12px">此例无当时判据快照（保存于判据快照上线前）。</div>';
    const w = (bl.window && typeof bl.window === 'object' && !Array.isArray(bl.window)) ? bl.window : null;
    // 应期行判据侧：window.text 原文展示（去「应期：」前缀与 renderYingqi 一致），不从
    // lo/hi 重拼；blocked 的拒答文案本身即判据，照常展示并配置信徽标（低）。
    let yqLeft = '—';
    if (w && w.text) {
      yqLeft = esc(String(w.text).replace(/^应期：/, '')) +
        (bl.confidence
          ? '　<span class="oc-badge" title="盘面要素的自洽程度，不是命中概率">置信' +
            esc(bl.confidence === '中' ? '中等' : bl.confidence) + '</span>'
          : '');
    }
    const trendLeft = pick(TREND_LABEL, bl.trend) || '—';
    const trendRight = (oc && pick(OC_RESULT, oc.result)) || '—';
    const yqRight = oc
      ? ([pick(OC_YINGQI, oc.yingqi), pick(OC_WINDOW, oc.window)].filter(Boolean).join(' · ') || '—')
      : '—';
    return '<div class="cmp-box"><b>判据对照</b>　<span class="muted" style="font-size:12px">左：断卦时存的判据快照　右：事后据实回填的事实</span>' +
      '<div class="cmp-grid">' +
      '<div class="muted">事之走向（当时粗判）</div><div class="muted">事之成败（事后）</div>' +
      '<div>' + esc(trendLeft) + '</div><div>' + esc(trendRight) + '</div>' +
      '<div class="muted">应期（当时判据）</div><div class="muted">应期（事后）</div>' +
      '<div>' + yqLeft + '</div><div>' + esc(yqRight) + '</div>' +
      '<div class="muted">用神（当时所取）</div><div class="muted"></div>' +
      '<div>' + (bl.yongshen ? esc(bl.yongshen) : '—') + '</div><div>—</div>' +
      '</div>' +
      '<div class="muted" style="margin-top:4px;font-size:12px">置信度只表示盘面要素的自洽程度，不是命中概率。对照仅为决策留痕，不做对错判定。</div></div>';
  }
  // 命中率汇总：按「应验窗口」分桶报，**绝不混池**。
  // 每桶内部：事之成败（成/部分/败，判定明确者为分母）＋ 应期验证（按时/未按时）。
  // unclear / pending 属「尚无定论」，不进任何分母；未标窗口的样本单列，不计入桶。
  function renderLibStats(recs) {
    const box = $('#libStats');
    if (!box) return;
    const filled = recs.map(function (r) { return parseOutcome(r.outcome); }).filter(Boolean);
    if (!filled.length) {
      box.innerHTML = recs.length
        ? '<div class="muted">尚无结果回执。点开卦例详情可回填「事之成败 / 应期是否按时应验 / 应验窗口」，攒够样本后可估命中率。</div>'
        : '';
      return;
    }
    const pct = function (a, b) { return b ? '（' + Math.round(a * 100 / b) + '%）' : ''; };

    const rowHTML = function (label, list) {
      if (!list.length) return '';
      const cnt = function (k) { return list.filter(function (o) { return o.result === k; }).length; };
      const ycnt = function (k) { return list.filter(function (o) { return o.yingqi === k; }).length; };
      const decided = cnt('success') + cnt('fail') + cnt('partial');
      const ydecided = ycnt('on_time') + ycnt('missed');
      return '<div class="muted" style="margin-top:4px"><b>' + esc(label) + '</b>（n=' + list.length + '）　' +
        '成 ' + cnt('success') + pct(cnt('success'), decided) +
        ' · 部分 ' + cnt('partial') + ' · 败 ' + cnt('fail') + pct(cnt('fail'), decided) +
        '　｜　应期按时 ' + ycnt('on_time') + '/' + ydecided +
        (ycnt('pending') ? '（另 ' + ycnt('pending') + ' 例应期未至）' : '') +
        '</div>';
    };

    let rows = '';
    OC_WINDOW_ORDER.forEach(function (k) {
      rows += rowHTML(OC_WINDOW[k], filled.filter(function (o) { return o.window === k; }));
    });
    const noWin = filled.filter(function (o) { return !pick(OC_WINDOW, o.window); });

    box.innerHTML = '<div class="verdict" style="padding:10px 14px"><b>命中率统计（按应验窗口分桶）</b>　已回填 ' +
      filled.length + ' / ' + recs.length + ' 例' +
      (rows || '<div class="muted" style="margin-top:4px">尚未标注任何应验窗口。</div>') +
      (noWin.length
        ? '<div class="muted" style="margin-top:4px">未标应验窗口 ' + noWin.length + ' 例（不计入任何桶）：回执表单里选「应验窗口」后才会进分桶统计。</div>'
        : '') +
      '<div class="muted" style="margin-top:6px">分桶之间不可相加——3 日样本走日辰冲动／值日／出空，90 日样本走月建旺衰／填实／伏神，' +
      '混成一个「准确率」既不反映短线也不反映长线。样本尚少时以上只是忠实计数，不构成预测效力的证据。</div></div>';
  }

  // ---------- 回访提醒（M18·任务⑦）：惰性回访，打开卦例库时拉取到期任务 ----------
  // 文案红线：只说「已到回访期，请回填结果与应验情况」；预判桶位带「当时判据预计」前缀；
  // 不出现「准确率/命中率/说对说错」类词；预判绝不预填回填表单。
  function renderDueTasks(data) {
    const box = $('#libDue');
    if (!box) return;
    const tasks = (data && data.tasks) || [];
    if (!tasks.length) { box.innerHTML = ''; return; }
    const rows = tasks.map(function (t) {
      const label = t.question ? esc(t.question) + ' · ' + esc(t.hex || '') : '原卦例已删除（id ' + esc(t.cast_id) + '）';
      return '<div class="lib-item" data-cast="' + escAttr(t.cast_id) + '"><span>' + label +
        '<span class="muted">　·　' + esc(t.due_at) + ' 已到回访期，请回填结果与应验情况</span>' +
        (t.note ? '<br><span class="muted" style="font-size:12px">' + esc(t.note) + '</span>' : '') + '</span>' +
        '<span class="lib-side">' +
        (t.question ? '<button class="btn" data-due-go="' + escAttr(t.cast_id) + '">去回填</button>' : '') +
        '<button class="btn ghost" data-due-dismiss="' + escAttr(t.cast_id) + '">不再提醒</button>' +
        '</span></div>';
    }).join('');
    box.innerHTML = '<div class="verdict" style="padding:10px 14px"><b>回访提醒</b>　' + tasks.length + ' 条已到回访期' +
      '<div style="margin-top:6px">' + rows + '</div>' +
      '<div class="muted" style="margin-top:6px;font-size:12px">回访只提醒「该回头看这条卦了」；回填与否、回填内容一律据实，以结果回执为唯一事实源。</div></div>';
  }

  async function loadDueTasks() {
    try {
      // P2-8：服务端单页 50、补 offset 后，这里逐页取回再一次性渲染。
      // 上限 10 页（500 条）防异常数据把辅助功能拖死；正常个人库远达不到。
      const tasks = [];
      let offset = 0, total = 0;
      for (let page = 0; page < 10; page++) {
        const res = await apiFetch('/api/readings?limit=50&offset=' + offset, {});
        if (!res.ok) { renderDueTasks({ tasks: [] }); return; }
        const data = await res.json();
        const rows = Array.isArray(data.tasks) ? data.tasks : [];
        total = Number(data.total) || rows.length;
        tasks.push.apply(tasks, rows);
        offset += rows.length;
        if (!rows.length || offset >= total) break;
      }
      renderDueTasks({ tasks: tasks, total: total });
    } catch (e) { /* 回访提醒是辅助功能，失败静默不打断卦例库主流程 */ }
  }

  async function dismissDueTask(castId) {
    try {
      const res = await apiFetch('/api/readings', {
        method: 'POST', body: JSON.stringify({ cast_id: castId, action: 'dismissed' })
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || '操作失败');
      await loadDueTasks();
    } catch (e) { alert('操作失败：' + e.message); }
  }

  // 列表分页（L2）：服务端 limit 默认 100/上限 200，前端按页追加。
  // 旧版硬编码 LIMIT 100，第 101 条之后只能靠 id 直访，列表里永久不可见。
  const LIB_PAGE = 100;
  let libRecs = [];     // 已载入的记录（统计口径 = 已载入样本，随"加载更多"一起增长）
  let libLoaded = 0;    // 已渲染条数 = 下一页 offset
  let libHasMore = false;   // 服务端还有没有下一页（「加载更多」是否出现）

  /* ---------- 分类标签（2026-11-17） ----------
   * 王哥要的是：列表上方一行「财运/婚姻/…」标签，点一下只看该类；
   * 详情里能选分类、也能自建；老卦例（未注明所测）还能补填占问。
   *
   * 存储：分类写在每条记录上（category 列），自建的**分类名清单**存在本机
   * （localStorage）——清单只是个输入建议，不影响记录本身；换机器丢了只少几个
   * 快捷标签，已存的分类值仍在记录里。
   */
  const LIB_CAT_PRESET = ['财运', '婚姻', '感情', '事业', '学业', '健康', '出行', '失物', '官讼', '家宅'];
  const LIB_CAT_KEY = 'ly_lib_cats';

  function libCatsCustom() {
    try {
      const a = JSON.parse(localStorage.getItem(LIB_CAT_KEY) || '[]');
      return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x; }) : [];
    } catch (e) { return []; }
  }
  function libCatsSaveCustom(list) {
    try { localStorage.setItem(LIB_CAT_KEY, JSON.stringify(list)); } catch (e) { }
  }
  /* 可选分类 = 预设 + 自建 + 记录里出现过的（老数据/别处加的也不能丢） */
  function libCatsAll(recs) {
    const out = LIB_CAT_PRESET.slice();
    const add = function (c) { if (c && out.indexOf(c) < 0) out.push(c); };
    libCatsCustom().forEach(add);
    (recs || []).forEach(function (r) { add(r.category); });
    return out;
  }

  let libCatCur = '';        // 当前筛选的类名，'' = 全部

  /* ---------- 批量整理状态（2026-11-17） ----------
   * 王哥要「能自由整理进各个分类」。逐条进详情改太慢，这里给两条快路：
   *   ① 点行首的分类徽标 → 就地改这一条
   *   ② 勾选若干条 → 一次归到某个类（勾选比拖拽可靠，触屏和 WebView2 都不会失灵）
   */
  let libPicked = new Set();   // 已勾选的记录 id
  let libPickMode = false;     // 是否处在「整理模式」（决定勾选框显不显示）


  function libCountByCat(recs, name) {
    return recs.filter(function (r) { return (r.category || '') === name; }).length;
  }

  /* 分类标签条：全部 | 各类（带条数）| ＋自建 */
  function renderLibCats(recs) {
    const box = $('#libCats');
    if (!box) return;
    const all = libCatsAll(recs);
    const custom = libCatsCustom();
    let html = '<span class="lib-cat' + (libCatCur ? '' : ' on') + '" data-cat="">全部<span class="n">' + recs.length + '</span></span>';
    all.forEach(function (c) {
      const n = libCountByCat(recs, c);
      // 条数为 0 也留着：方便先建好分类再往里放
      html += '<span class="lib-cat' + (libCatCur === c ? ' on' : '') + '" data-cat="' + escAttr(c) + '">' +
        esc(c) + '<span class="n">' + n + '</span>' +
        (custom.indexOf(c) >= 0 ? '<span class="lib-cat-del" data-cat-del="' + escAttr(c) + '" title="删掉这个自建分类（不会改动已分类的卦例）">×</span>' : '') +
        '</span>';
    });
    html += '<span class="lib-cat add" data-cat-add="1" title="新建一个分类">＋ 新建</span>';
    /* 「整理」开关：开了才在每行显示勾选框，平时不占版面 */
    html += '<span class="lib-cat" data-pick-mode="1" style="margin-left:auto;' +
      (libPickMode ? 'background:var(--cinnabar);border-color:var(--cinnabar);color:#fff' : '') +
      '" title="打开后每行出现勾选框，可一次把多条归到同一分类">' +
      (libPickMode ? '整理中…' : '整理') + '</span>';
    if (libCatCur && libCountByCat(recs, libCatCur) === 0) {
      html += '<span class="muted" style="font-size:12px">「' + esc(libCatCur) + '」下暂无卦例</span>';
    }
    box.innerHTML = html;
  }

  /* 按当前筛选渲染列表（分页追加后也要重渲染，所以单独拎出来） */
  function renderLibListBody(recs) {
    const list = $('#libList');
    if (!list) return;
    /* 筛选的类在新数据里一条都没有 → 自动退回「全部」。
     * 否则重载后停在一个空类上，用户会以为库空了。只有「全部」才是真空库。 */
    if (libCatCur && recs.length && !recs.some(function (r) { return (r.category || '') === libCatCur; })) {
      libCatCur = '';
    }
    const shown = libCatCur ? recs.filter(function (r) { return (r.category || '') === libCatCur; }) : recs;
    if (!shown.length) {
      list.innerHTML = '<div class="muted">' + (libCatCur ? '这一类还没有卦例。' : '尚无卦例。') + '</div>';
      return;
    }
    list.innerHTML = shown.map(libItemHTML).join('');
    // 翻页按钮：只在「全部」视图下有意义（筛选后是已载入集合的子集）
    if (!libCatCur && libLoaded && libHasMore) {
      list.insertAdjacentHTML('beforeend',
        '<div class="btn-row" style="margin-top:8px"><button class="btn" data-lib-more>加载更多</button>' +
        '<span class="muted" style="margin-left:8px">已载入 ' + libLoaded + ' 例</span></div>');
    } else if (libCatCur) {
      list.insertAdjacentHTML('beforeend',
        '<div class="muted" style="margin-top:8px;font-size:12px">当前从已载入的 ' + recs.length +
        ' 例中筛选；要筛更早的卦例，先回「全部」点「加载更多」。</div>');
    }
  }

  /* 批量工具条：勾选数、可选分类、提示 */
  function renderLibBulk() {
    const box = $('#libBulk');
    if (!box) return;
    const n = libPicked.size;
    box.hidden = !libPickMode && n === 0;
    const nEl = $('#libBulkN');
    if (nEl) nEl.textContent = '已选 ' + n + ' 条';

    const sel = $('#libBulkCat');
    if (sel) {
      const keep = sel.value;
      const cats = libCatsAll(libRecs);
      let html = '<option value="">（不归到任何类 / 清空分类）</option>';
      cats.forEach(function (c) { html += '<option value="' + escAttr(c) + '">' + esc(c) + '</option>'; });
      sel.innerHTML = html;
      if (keep && cats.indexOf(keep) >= 0) sel.value = keep;
    }
    const apply = $('#libBulkApply');
    if (apply) apply.disabled = n === 0;
  }

  /* 单条改分类（就地改，供徽标浮层用） */
  async function libSetCategory(id, cat) {
    const res = await apiFetch('/api/records?meta=1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id, category: cat || '' })
    });
    const d = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(d.message || ('HTTP ' + res.status));
    const i = libRecs.findIndex(function (x) { return x.id === id; });
    if (i >= 0) libRecs[i].category = cat || '';
    if (cat && libCatsAll(libRecs).indexOf(cat) < 0) {
      const list = libCatsCustom(); list.push(cat); libCatsSaveCustom(list);
    }
  }

  /* 批量归类：逐条 POST（条数少，几十条以内；串行避免把本地写文件搞乱） */
  async function libBulkApply(cat) {
    const ids = Array.from(libPicked);
    if (!ids.length) return;
    const msg = $('#libBulkMsg');
    const apply = $('#libBulkApply');
    if (apply) apply.disabled = true;
    let done = 0, bad = 0;
    for (let k = 0; k < ids.length; k++) {
      if (msg) { msg.style.color = ''; msg.textContent = '归入中… ' + (k + 1) + '/' + ids.length; }
      try { await libSetCategory(ids[k], cat); done++; }
      catch (e) { bad++; }
    }
    libPicked.clear();
    libPickMode = false;
    libRefreshAll();
    renderLibBulk();
    if (msg) {
      msg.style.color = bad ? '#a5352c' : '#3f5a33';
      msg.textContent = cat
        ? ('已把 ' + done + ' 条归到「' + cat + '」' + (bad ? '，' + bad + ' 条失败' : ''))
        : ('已清空 ' + done + ' 条的分类' + (bad ? '，' + bad + ' 条失败' : ''));
    }
  }

  /* 把现有分类灌进「存入时的分类」候选（datalist）：存新卦时可直接挑 */
  /* 换卦就把「存入分类」清空：不然上一卦选的分类会悄悄带到新卦上，
   * 存完才发现归错了类（分类错比没分类更麻烦，得回头找）。 */
  function resetSaveCat() {
    const el = $('#saveCat');
    if (el) el.value = '';
  }

  function refreshSaveCatList() {
    const dl = $('#saveCatList');
    if (!dl) return;
    const cats = libCatsAll(libRecs);
    dl.innerHTML = cats.map(function (c) { return '<option value="' + escAttr(c) + '"></option>'; }).join('');
  }

  function libRefreshAll() {
    renderLibCats(libRecs);
    renderLibListBody(libRecs);
    renderLibStats(libRecs);
    renderLibBulk();
    refreshSaveCatList();
  }

  function libItemHTML(r) {
    /* 分类徽标做成可点：点它就地改这一条的分类（弹小浮层）。
     * 没分类的显示「＋分类」淡色占位，也点得动——不然老卦例没地方下手。 */
    const tag = r.category
      ? '<span class="lib-tag" data-tag="' + escAttr(r.id) + '" title="点一下改这一条的分类">' + esc(r.category) + '</span>'
      : '<span class="lib-tag lib-tag-add" data-tag="' + escAttr(r.id) + '" title="点一下给这一条归个类">＋分类</span>';
    /* 勾选框：只在「整理模式」（libPickMode）出现，平时不占版面 */
    const pick = libPickMode
      ? '<input type="checkbox" class="lib-pick" data-pick="' + escAttr(r.id) + '"' +
        (libPicked.has(r.id) ? ' checked' : '') + ' title="勾选后可批量归类">'
      : '';
    return '<div class="lib-item" data-id="' + escAttr(r.id) + '"><span>' + pick + tag + esc(r.question || '（未注明所测）') + ' · ' + esc(r.hex) + '</span>' +
      '<span class="lib-side">' + outcomeBadge(r.outcome) + '<span class="muted">' + esc((r.created_at || '').slice(0, 10)) + '</span>' +
      '<button class="lib-load" data-restore="' + escAttr(r.id) + '" title="把这条卦例还原成卦象（等同双击）">装入</button>' +
      '<button class="lib-del" data-del="' + escAttr(r.id) + '" title="删除此卦例">×</button></span></div>';
  }

  async function loadLibPage(offset, append) {
    const list = $('#libList');
    if (!append) { list.innerHTML = '<div class="muted">载入中…</div>'; libRecs = []; libLoaded = 0; libHasMore = false; }
    const res = await apiFetch('/api/records?limit=' + LIB_PAGE + '&offset=' + offset, {});
    const data = await res.json();
    if (!res.ok) throw new Error(data.message || '读取失败');
    /* 列表统一走 libRefreshAll()：分类筛选/徽标/翻页按钮都要跟着变。
     * 旧版是把新页 insertAdjacentHTML 进去——一旦按分类筛选就乱套。 */
    libRecs = append ? libRecs.concat(data.records) : data.records.slice();
    libLoaded = libRecs.length;
    libHasMore = !!data.hasMore;
    libRefreshAll();
  }

  async function delCast(id) {
    if (!confirm('确定删除此卦例？不可恢复。')) return;
    try {
      const res = await apiFetch('/api/records?id=' + encodeURIComponent(id), { method: 'DELETE' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.message || '删除失败');
      /* 记一条墓碑。没有墓碑，别的机器还留着这条，它一同步就把删掉的卦例
       * 「复活」了——多人多机同步里这是最常见的诡异现象。 */
      if (LY.syncEngine && LY.syncEngine.noteDeleted) {
        LY.syncEngine.noteDeleted(id).catch(function () { });
      }
      const item = document.querySelector('.lib-item[data-id="' + id + '"]'); // id 已过 ^[A-Za-z0-9_-]{1,64}$ 白名单
      if (item) item.remove();
      $('#libDetail').innerHTML = '';
      libRecs = libRecs.filter(function (x) { return x.id !== id; });
      libLoaded = libRecs.length;
      renderLibStats(libRecs);
      // 删空当前页则退一页重拉（顺带把"加载更多"换成"尚无卦例"或下一页数据）
      if (!libRecs.length) return loadLibPage(0, false);
      if (!$('.lib-item')) $('#libList').innerHTML = '<div class="muted">尚无卦例。</div>';
    } catch (err) { alert('删除失败：' + err.message); }
  }

  /* 分类条的点击：筛选 / 新建 / 删除。
   * 用委托而不是逐节点绑定——分类条每次重渲染都换节点。 */
  const _libCats = $('#libCats');
  if (_libCats) _libCats.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;

    // 删自建分类：只从清单里去掉，不动已分类的卦例（那些记录的 category 值还在）
    const del = t.closest('[data-cat-del]');
    if (del) {
      e.stopPropagation();
      const name = del.getAttribute('data-cat-del');
      if (!confirm('删掉分类「' + name + '」？\n（只删这个快捷标签，已归到该类的卦例不会被改动。）')) return;
      libCatsSaveCustom(libCatsCustom().filter(function (x) { return x !== name; }));
      if (libCatCur === name) libCatCur = '';
      renderLibCats(libRecs);
      renderLibListBody(libRecs);
      return;
    }

    // 「整理」开关
    if (t.closest('[data-pick-mode]')) {
      libPickMode = !libPickMode;
      if (!libPickMode) libPicked.clear();
      libRefreshAll();
      return;
    }

    // 新建分类
    if (t.closest('[data-cat-add]')) {
      const name = (prompt('新分类名（如：求子、房产、跳槽）：') || '').trim();
      if (!name) return;
      if (name.length > 12) { alert('分类名请控制在 12 字以内。'); return; }
      const list = libCatsCustom();
      const exists = libCatsAll(libRecs).indexOf(name) >= 0;
      if (!exists) { list.push(name); libCatsSaveCustom(list); }
      libCatCur = name;    // 建好就直接看这一类
      libRefreshAll();
      return;
    }

    // 切筛选
    const chip = t.closest('[data-cat]');
    if (chip) {
      const name = chip.getAttribute('data-cat') || '';
      libCatCur = (libCatCur === name) ? '' : name;   // 再点一次回全部
      if (libPicked.size) libPicked.clear();          // 换筛选清勾选，免得误改看不见的记录
      renderLibCats(libRecs);
      renderLibListBody(libRecs);
      renderLibBulk();
    }
  });

  /* 批量条的三个按钮：归到此类 / 新建分类 / 取消选择 */
  (function bindLibBulk() {
    const apply = $('#libBulkApply');
    if (apply) apply.onclick = function () {
      const sel = $('#libBulkCat');
      const cat = sel ? String(sel.value || '') : '';
      if (!libPicked.size) { const m = $('#libBulkMsg'); if (m) { m.style.color = '#a5352c'; m.textContent = '先勾选要整理的卦例'; } return; }
      const n = libPicked.size;
      if (!confirm(cat
        ? ('把选中的 ' + n + ' 条归到「' + cat + '」？')
        : ('清空选中 ' + n + ' 条的分类？（卦例本身不动）'))) return;
      libBulkApply(cat);
    };
    const addNew = $('#libBulkNew');
    if (addNew) addNew.onclick = async function () {
      if (!libPicked.size) { const m = $('#libBulkMsg'); if (m) { m.style.color = '#a5352c'; m.textContent = '先勾选要整理的卦例'; } return; }
      const name = (prompt('新分类名（建好后直接把选中的归进去）：') || '').trim();
      if (!name) return;
      if (name.length > 12) { alert('分类名请控制在 12 字以内。'); return; }
      if (libCatsAll(libRecs).indexOf(name) < 0) {
        const list = libCatsCustom(); list.push(name); libCatsSaveCustom(list);
      }
      const sel = $('#libBulkCat');
      if (sel) { renderLibBulk(); sel.value = name; }
      libBulkApply(name);
    };
    const clr = $('#libBulkClear');
    if (clr) clr.onclick = function () {
      libPicked.clear();
      libPickMode = false;
      libRefreshAll();
      const m = $('#libBulkMsg');
      if (m) m.textContent = '';
    };
  })();

  /* 就地改分类的小浮层：点徽标弹出分类列表，选完立即保存。
   * 为什么用浮层而不是 prompt：prompt 在 WebView2 里不一定弹得出来
   * （本项目踩过「alert 静默消失」的坑），而且手打分类名太慢。 */
  let _tagPop = null;
  function closeTagPicker() {
    if (_tagPop && _tagPop.parentNode) _tagPop.parentNode.removeChild(_tagPop);
    _tagPop = null;
  }
  function openTagPicker(recId, anchorEl) {
    closeTagPicker();
    const cats = libCatsAll(libRecs);
    const hit = libRecs.filter(function (x) { return x.id === recId; })[0] || {};
    const cur = hit.category || '';
    const pop = document.createElement('div');
    pop.className = 'lib-tag-pop';
    let html = '';
    cats.forEach(function (c) {
      html += '<span class="lib-cat' + (cur === c ? ' on' : '') + '" data-set-cat="' + escAttr(c) + '">' + esc(c) + '</span>';
    });
    html += '<span class="lib-cat add" data-set-cat="__new__">＋新建</span>';
    if (cur) html += '<span class="lib-cat" data-set-cat="">（清空分类）</span>';
    pop.innerHTML = html;

    const r = anchorEl.getBoundingClientRect();
    pop.style.left = Math.max(8, r.left + window.scrollX) + 'px';
    pop.style.top = (r.bottom + window.scrollY + 4) + 'px';
    document.body.appendChild(pop);
    _tagPop = pop;

    pop.addEventListener('click', async function (e2) {
      const c = e2.target.closest('[data-set-cat]');
      if (!c) return;
      let val = c.getAttribute('data-set-cat');
      if (val === '__new__') {
        val = (prompt('新分类名：') || '').trim();
        if (!val) return;
        if (val.length > 12) { alert('分类名请控制在 12 字以内。'); return; }
      }
      closeTagPicker();
      try {
        await libSetCategory(recId, val);
        libRefreshAll();
        const msg = $('#libBulkMsg');
        if (msg) { msg.style.color = '#3f5a33'; msg.textContent = val ? ('已归到「' + val + '」') : '已清空分类'; }
      } catch (err) {
        alert('改分类失败：' + ((err && err.message) || err));
      }
    });
  }
  // 点别处关掉浮层
  document.addEventListener('click', function (e) {
    if (!_tagPop) return;
    if (e.target.closest && (e.target.closest('.lib-tag-pop') || e.target.closest('[data-tag]'))) return;
    closeTagPicker();
  });

  // 事件委托：分页后节点是追加进来的，用一次性委托避免每页重复绑定
  const _libList = $('#libList');
  if (_libList) _libList.addEventListener('click', function (e) {
    const t = e.target;
    if (!t || !t.closest) return;
    const go = t.closest('[data-due-go]');
    if (go) { loadCast(go.dataset.dueGo); return; }
    const dis = t.closest('[data-due-dismiss]');
    if (dis) { dismissDueTask(dis.dataset.dueDismiss); return; }
    const del = t.closest('.lib-del');
    if (del) { e.stopPropagation(); delCast(del.dataset.del); return; }
    /* 勾选框：只记状态，不触发「看详情」 */
    const pk = t.closest('[data-pick]');
    if (pk) {
      e.stopPropagation();
      const pid = pk.getAttribute('data-pick');
      if (pk.checked) libPicked.add(pid); else libPicked.delete(pid);
      renderLibBulk();
      return;
    }

    /* 点分类徽标 → 就地改这一条的分类（弹小浮层，选完即存） */
    const tg = t.closest('[data-tag]');
    if (tg) {
      e.stopPropagation();
      openTagPicker(tg.getAttribute('data-tag'), tg);
      return;
    }

    // 「装入」按钮：单击就还原，不靠双击——WebView2 里双击事件不一定能拿到，
    // 且单击详情插入 DOM 后双击的两次落在不同节点上会丢事件。
    const ld = t.closest('[data-restore]');
    if (ld) { e.stopPropagation(); restoreCastById(ld.dataset.restore); return; }
    const more = t.closest('[data-lib-more]');
    if (more) { more.disabled = true; loadLibPage(libLoaded, true).catch(function (err) { alert('读取失败：' + err.message); more.disabled = false; }); return; }
    const item = t.closest('.lib-item');
    if (item) loadCast(item.dataset.id);
  });
  // 双击列表项 = 还原成卦象（单击仍是看详情）
  const libCardEl = document.getElementById('libCard');
  if (libCardEl) {
    libCardEl.addEventListener('dblclick', function (e) {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('.lib-del')) return;
      const item = t.closest('.lib-item[data-id]');
      if (item) { e.preventDefault(); restoreCastById(item.dataset.id); }
    });
  }

  /* ---------- 卦例还原成卦象 ----------
   * 双击列表项（或详情里的「装入卦象」）把那条记录重新排成盘：
   *   · 有公历占时 → 走公历口径，时刻按记录还原（等于「补录」）
   *   · 干支盘记录（datetime 以「干支」开头）→ 走干支口径，从四柱文本取月建/日辰/年/时
   * 六爻值一律来自记录的 tosses，不从卦名猜——记录本身就是权威。
   */
  function gzIndexOfGZ(str) {
    if (!str || str.length < 2) return null;
    const g = '甲乙丙丁戊己庚辛壬癸'.indexOf(str.charAt(0));
    const z = '子丑寅卯辰巳午未申酉戌亥'.indexOf(str.charAt(1));
    if (g < 0 || z < 0) return null;
    for (let i = 0; i < 60; i++) if (i % 10 === g && i % 12 === z) return i;
    return null;
  }

  function restoreRecord(r) {
    if (!r) throw new Error('没有记录');
    let toss = (r.tosses || []).map(function (t) { return t && t.val; })
      .filter(function (v) { return v === 1 || v === 0 || v === 9 || v === 6; });
    if (toss.length !== 6) throw new Error('这条卦例没有完整的六爻数据（旧记录可能只存了卦名）');

    /* 还原的是库里已有的那一条：castId 必须跟着指向它。
     * 旧版没接上，于是「装入 → 补断语 → 存入卦例库」会 POST 一个 id=null 的新记录，
     * 老卦例的断语永远存不回去（表现为「加了断语保存不了」）。
     * 注意赋值要放在 computePan 之后——applyPan 里的 resetAIState 会把 castId 清空。 */
    const keepId = (typeof r.id === 'string' && r.id) ? r.id : null;

    const dtText = String(r.datetime || '');
    const m = dtText.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
    const pilText = String(r.pillars || '');

    if (m && dtText.indexOf('干支') !== 0) {
      // 公历口径
      setCastMode('date');
      timeMode = 'backfill';
      timeLocked = false;
      lockedDate = null;
      /* 手动摇卦存的记录，公历有两处：datetime（起卦那一刻）与 pillars 里的
       * 「／ 阳历 …」。**以 pillars 为准**——它是盘面自己的快照，
       * 而 datetime 只是起卦入口的字段；两者万一不一致，信盘面。
       * 旧记录 pillars 里没有阳历，就退回 datetime（行为与旧版一致）。 */
      const split2 = splitPillarsText(pilText);
      const so = parseSolarText(split2.solarText);
      selectedDate = so
        ? C.dateOfWall({ y: so.y, m: so.m, d: so.d, h: so.hh, min: so.mm })
        : new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      records = toss.map(function (v) {
        return { coins: coinsFromVal(v), backs: 0, val: v, mode: 'restore' };
      });
      renderTime(); renderCoins(); renderTossHint(); renderStack();
    } else {
      // 干支口径：从四柱文本还原（缺哪柱就用当前值/留空）
      setCastMode('ganzhi');
      /* pillars 里可能带「／ 阳历 …」（截图导入存下的那一条）。先拆开：
       * 干支部分照旧认四柱，阳历部分挂回 gzState.solar——这样再从库里装入，
       * 盘面上那行阳历还在，跟当初存的截图对得上。 */
      const split = splitPillarsText(pilText);
      const gzText = split.gzText || pilText;
      const solarObj = parseSolarText(split.solarText);
      gzState.solar = solarObj;
      if (solarObj) {
        try {
          selectedDate = C.dateOfWall({ y: solarObj.y, m: solarObj.m, d: solarObj.d, h: solarObj.hh, min: solarObj.mm });
        } catch (e) { /* 历法表越界：阳历只作对照，拨不过去不影响排盘 */ }
      }
      const ym = gzText.match(/(\S{2})年/);
      const mm = gzText.match(/(\S)月/);
      const dm = gzText.match(/(\S{2})日/);
      const hm = gzText.match(/(\S{2})时/);
      const yi = ym ? gzIndexOfGZ(ym[1]) : null;
      const di = dm ? gzIndexOfGZ(dm[1]) : null;
      const ZHI = '子丑寅卯辰巳午未申酉戌亥';
      if (yi != null) gzState.yearIdx = yi;
      if (mm && ZHI.indexOf(mm[1]) >= 0) gzState.monthZhi = ZHI.indexOf(mm[1]);
      if (di != null) gzState.dayIdx = di;
      if (hm && ZHI.indexOf(hm[1]) >= 0) gzState.hourZhi = ZHI.indexOf(hm[1]);
      gzState.yang = toss.map(function (v) { return v === 1 || v === 9; });
      gzState.moving = toss.map(function (v) { return v === 9 || v === 6; });
      gzRefresh();
    }

    if (r.question) applyQuestionText(r.question);
    computePan();
    // 排完盘再接管 castId：本条记录的后续保存都改成「更新这一条」，不再新建
    castId = keepId;
    const bs = $('#btnSave');
    if (bs) { bs.textContent = castId ? '更新卦例库' : '存入卦例库'; bs.disabled = false; }
    // 还原记录的断语（旧记录没有这个字段就清空，别把上一卦的留在盘下）
    setDuan(r.conclusion || '', r.conclusion ? ('卦例库 · ' + (r.question || r.hex || '')) : '');
    // 首页给一行可见回执（面板切回排盘后 #libRestoreMsg 已经看不见了）
    const st = $('#saveTip');
    if (st) {
      st.hidden = false;
      st.textContent = '已装入卦例：' + (r.question || '（未注明所测）') + ' · ' + (r.hex || '') +
        '　—— 断语可在下方那一栏补写，写完点「更新卦例库」存回这一条。';
    }
    const pc = $('#panCard');
    if (pc) pc.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* 还原结果一律落到页面上的可见条：alert 在 WebView2 里没挂 ScriptDialogOpening
   * 时可能既不弹也不报错，等于「点了没反应」——这正是王哥遇到的现象。 */
  function restoreStatus(msg, ok) {
    let box = document.getElementById('libRestoreMsg');
    if (!box) {
      box = document.createElement('div');
      box.id = 'libRestoreMsg';
      box.style.cssText = 'margin-top:10px;font-size:13px;line-height:1.7;padding:8px 10px;border-radius:6px';
      const anchor = document.getElementById('libList');
      if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(box, anchor);
      else document.body.appendChild(box);
    }
    box.textContent = msg;
    box.style.background = ok ? '#f2f7ee' : '#fdf1ef';
    box.style.color = ok ? '#3f5a33' : '#a5352c';
    box.style.border = '1px solid ' + (ok ? '#cddfc2' : '#f0cdc7');
    box.hidden = false;
    // 顺手留一份到本机，重启后还能看到上次为什么失败
    try { localStorage.setItem('ly_restore_last', JSON.stringify({ t: Date.now(), ok: !!ok, msg: msg })); } catch (e) { }
  }

  async function restoreCastById(id) {
    restoreStatus('正在还原…', true);
    try {
      const res = await apiFetch('/api/records?id=' + encodeURIComponent(id), {});
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || ('HTTP ' + res.status));
      if (!data.record) throw new Error('接口没返回 record（可能未登录口令）');
      restoreRecord(data.record);
      /* 「装入」是从个人卦例面板里点的：把视图切回首页排盘。
       * 旧版只 scrollIntoView(#panCard)，而 #panCard 在 mainView 里、此时被面板盖着，
       * 看起来就是「点了没反应」。 */
      if (typeof window.__lyOpenPane === 'function') window.__lyOpenPane('home');
      restoreStatus('已还原：' + (data.record.question || '（未注明所测）') + ' · ' + (data.record.hex || ''), true);
    } catch (e) {
      restoreStatus('还原失败：' + (e && e.message ? e.message : e), false);
      // 同时写到日志，方便我这边直接看
      try { console.error('[restore] 失败', e); } catch (err) { }
    }
  }
  window.__lyRestoreCast = restoreCastById;   // 供详情按钮/测试调用

  /* 把一条古籍卦例（只有 toss + 月建/日辰）算成「古籍版式」文本，
   * 供画板当底图用——不改当前排盘状态。 */
  window.__lyClassicFromCase = function (c) {
    try {
      if (!c || !Array.isArray(c.toss) || c.toss.length !== 6) return '';
      const ZHI = '子丑寅卯辰巳午未申酉戌亥';
      const mz = (typeof c.monthZhi === 'number') ? c.monthZhi : ZHI.indexOf(String(c.monthZhi || '').charAt(0));
      const di = c.dayGZ ? gzIndexOfGZ(String(c.dayGZ).replace(/日$/, '')) : null;
      const pil = C.pillarsFromGanzhi({
        yearIdx: null,
        monthZhi: mz >= 0 ? mz : 2,
        dayIdx: di != null ? di : 0,
        hourZhi: null
      });
      const p = C.paipan(c.toss, null, { pillars: pil });
      return panClassicText(p);
    } catch (e) { return ''; }
  };

  /* ---------- 云同步界面（2026-11-18） ----------
   *
   * 王哥要「把个人卦例同步到 OneDrive 或 WebDAV」，参考 LightRead 的同步。
   * 两件事必须在界面上说清楚，否则用户必然踩：
   *   ① OneDrive 没有 WebDAV 端点（2016 年就关了），所以它同步的是
   *      「你本机的 OneDrive 文件夹」，由客户端负责上传——不需要登录、不要令牌。
   *   ② WebDAV 的目录要自己先建好，程序不会替你创建父目录（多数网盘不允许）。
   *
   * 同步是双向合并，不是覆盖：两边各改各的也不会丢，删除靠墓碑传播。
   */
  function syncMsg(text, isErr) {
    const el = $('#syncMsg');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = isErr ? '#a5352c' : (text ? '#3f5a33' : '');
  }

  function syncDetail(text) {
    const el = $('#syncDetail');
    if (el) el.innerHTML = text || '';
  }

  /* 把配置回填到界面：单选、勾选、WebDAV 三个输入框 */
  function syncFillForm(cfg) {
    const c = cfg || LY.syncEngine.loadCfg();
    const radios = document.querySelectorAll('input[name="syncBackend"]');
    for (let i = 0; i < radios.length; i++) radios[i].checked = (radios[i].value === c.backend);
    if ($('#syncAuto')) $('#syncAuto').checked = !!c.auto;
    if ($('#syncDavUrl')) $('#syncDavUrl').value = c.davUrl || '';
    if ($('#syncDavUser')) $('#syncDavUser').value = c.davUser || '';
    if ($('#syncDavPass')) $('#syncDavPass').value = c.davPass || '';
    syncShowBackend(c.backend);
  }

  /* 只显示当前后端需要的那块设置 */
  function syncShowBackend(backend) {
    const od = $('#syncOdBox'), dav = $('#syncDavBox');
    if (od) od.hidden = backend !== 'onedrive';
    if (dav) dav.hidden = backend !== 'webdav';
    if (backend === 'onedrive') syncOdDir();
  }

  async function syncOdDir() {
    const el = $('#syncOdDir');
    if (!el) return;
    const FS = LY_FS;
    if (!FS || !FS.available || !FS.odSync) {
      el.textContent = '浏览器里没有本机文件能力：请用桌面版程序。';
      el.style.color = '#a5352c';
      return;
    }
    try {
      const dir = await FS.odSync('dir', '', '');
      if (!dir) {
        el.innerHTML = '没找到 OneDrive 文件夹。' +
          '<br>可能没装 OneDrive，或者同步目录被移到了别处。装好 OneDrive 并登录后重新打开本程序即可。';
        el.style.color = '#a5352c';
      } else {
        el.innerHTML = '同步到：<b>' + esc(dir) + '</b>' +
          '<br>由 OneDrive 客户端负责上传；文件很小（几百条卦例也就几百 KB）。';
        el.style.color = '';
      }
    } catch (e) {
      el.textContent = '取 OneDrive 目录失败：' + ((e && e.message) || e);
      el.style.color = '#a5352c';
    }
  }

  /* 当前界面上的配置（不落盘，供「立即同步 / 测试连接」用） */
  function syncFormCfg() {
    const checked = document.querySelector('input[name="syncBackend"]:checked');
    return {
      backend: checked ? checked.value : '',
      davUrl: ($('#syncDavUrl') || {}).value || '',
      davUser: ($('#syncDavUser') || {}).value || '',
      davPass: ($('#syncDavPass') || {}).value || '',
      auto: !!($('#syncAuto') && $('#syncAuto').checked)
    };
  }

  function syncPersist() {
    const c = LY.syncEngine.loadCfg();
    const f = syncFormCfg();
    c.backend = f.backend;
    c.davUrl = f.davUrl.trim();
    c.davUser = f.davUser.trim();
    c.davPass = f.davPass;
    c.auto = f.auto;
    LY.syncEngine.saveCfg(c);
    return c;
  }

  /* 同步一次。silent=true 时（自动同步）不弹错误框，只写状态行 */
  async function syncRun(silent) {
    const btn = $('#btnSyncNow');
    const c = syncPersist();
    if (!c.backend) { if (!silent) syncMsg('先选同步方式（OneDrive 或 WebDAV）', true); return; }
    if (c.backend === 'webdav' && !c.davUrl.trim()) {
      if (!silent) syncMsg('先填 WebDAV 地址', true);
      return;
    }
    if (btn) btn.disabled = true;
    syncMsg('同步中…');
    if (!silent) syncDetail('');
    try {
      const r = await LY.syncEngine.run({ backend: c.backend });
      const d = r.diff || {};
      syncMsg('同步完成 · 本机 ' + r.localCount + ' 条');
      let detail =
        '这次从别的设备取来 <b>' + d.added + '</b> 条，移除 <b>' + d.removed + '</b> 条；' +
        '共 ' + r.devices + ' 份记录参与合并。<br>' +
        '<span class="muted">合并按「谁最后改过就以谁为准」，删除会传播到所有设备。</span>';
      if (r.collision) {
        /* 两台机器共用设备号：多半是把程序目录整个拷过去，data\同步状态.json 跟着走了。
         * 已自动换号止损，但用户必须知道，否则他会以为同步一直是好的。 */
        detail = '<span style="color:#a5352c"><b>发现设备号重复</b>：网盘上有个同名文件其实来自另一台机器' +
          '（通常是把程序目录整个拷到另一台电脑，data\同步状态.json 跟着过去了）。' +
          '这台已自动换用新设备号，不会再互相覆盖。</span><br>' + detail;
      }
      syncDetail(detail);
      // 落地后列表要重载，否则界面还停在旧数据上
      try { await loadLibPage(0, false); } catch (e) { }
    } catch (e) {
      const m = (e && e.message) || String(e);
      syncMsg('同步失败：' + m, true);
      if (!silent) { /* 已在状态行里说清楚，不再弹框打断 */ }
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /* 测试连接：只列目录，不落地 */
  async function syncProbe() {
    const c = syncPersist();
    const FS = LY_FS;
    if (!FS || !FS.available) { syncMsg('需要桌面版程序', true); return; }
    if (!c.backend) { syncMsg('先选同步方式', true); return; }
    syncMsg('检查中…');
    try {
      if (c.backend === 'onedrive') {
        if (!FS.odSync) throw new Error('这个版本的程序不支持 OneDrive 同步，请更新 exe');
        const dir = await FS.odSync('dir', '', '');
        if (!dir) throw new Error('没找到 OneDrive 文件夹（见下方说明）');
        const txt = await FS.odSync('list', '', '');
        const files = String(txt || '').split('\u0001').filter(Boolean);
        syncMsg('OneDrive 正常');
        syncDetail('目录：<b>' + esc(dir) + '</b><br>已有 ' + files.length + ' 台设备的同步文件。');
      } else {
        if (!FS.dav) throw new Error('这个版本的程序不支持 WebDAV，请更新 exe');
        const txt = await FS.dav('LIST', '', [c.davUrl, c.davUser, c.davPass, ''].join('\n'));
        const n = (String(txt || '').match(/\.json/gi) || []).length;
        syncMsg('WebDAV 连接正常');
        syncDetail('目录里已有 ' + n + ' 个同步文件。');
      }
    } catch (e) {
      syncMsg('连接失败：' + ((e && e.message) || e), true);
    }
  }

  (function bindSync() {
    const open = $('#btnSync');
    if (open) open.onclick = function () {
      const p = $('#syncPanel');
      if (!p) return;
      if (!p.hidden) { p.hidden = true; return; }
      p.hidden = false;
      syncFillForm();
      const c = LY.syncEngine.loadCfg();
      if (c.lastResult) syncDetail('<span class="muted">上次同步：' + esc(c.lastAt || '') + '　' + esc(c.lastResult) + '</span>');
    };

    const close = $('#btnSyncClose');
    if (close) close.onclick = function () { const p = $('#syncPanel'); if (p) p.hidden = true; };

    const now = $('#btnSyncNow');
    if (now) now.onclick = function () { syncRun(false); };

    const probe = $('#btnSyncProbe');
    if (probe) probe.onclick = syncProbe;

    // 换后端：立刻存配置，并按需显示对应设置区
    const radios = document.querySelectorAll('input[name="syncBackend"]');
    for (let i = 0; i < radios.length; i++) {
      radios[i].onchange = function () {
        if (!this.checked) return;
        syncShowBackend(this.value);
        syncPersist();
        syncMsg('');
        syncDetail('');
      };
    }
    ['syncDavUrl', 'syncDavUser', 'syncDavPass', 'syncAuto'].forEach(function (id) {
      const el = $('#' + id);
      if (el) el.onchange = function () { syncPersist(); };
    });
  })();

  /* 自动同步：打开程序后跑一次。延迟几秒，别和首屏渲染抢时间。 */
  (function autoSync() {
    let cfg;
    try { cfg = LY.syncEngine.loadCfg(); } catch (e) { return; }
    if (!cfg.auto || !cfg.backend) return;
    setTimeout(function () { syncRun(true); }, 4000);
  })();

  $('#btnLib').onclick = async function () {
    /* 重新载入 = 想看全部。旧版保留上一次的筛选，于是点完看到「这一类还没有卦例」，
     * 像库里空了（实测：库里 3 条，列表显示空）。 */
    libCatCur = '';
    libPicked.clear();
    libPickMode = false;
    try {
      await loadLibPage(0, false);
      loadDueTasks();   // 回访提醒与列表并行拉取，失败静默（辅助功能不打断主流程）
    } catch (e) {
      $('#libList').innerHTML = '<div class="muted">读取失败：' + esc(e.message) + '</div>';
    }
  };

  // 卦例详情区的失败呈现：写入可见文本并提示。
  // loadCast 的调用点（el.onclick）是同步调用 async 函数且未接 .catch，
  // 故异常必须在本函数内部收口，否则 Promise rejection 无处落地。
  function libDetailError(msg) {
    const det = $('#libDetail');
    if (det) det.innerHTML = '<div class="muted">' + esc(msg) + '</div>';
    alert(msg);
  }

  // 卦例库详情加载代际：每条列表项点击即发一次请求，旧版无序号/取消，
  // 先点的慢请求后返回会把旧详情整体覆盖到新详情上（#libDetail 被整块重写）。
  let castToken = 0;
  async function loadCast(id) {
    const myToken = ++castToken;
    try {
      const res = await apiFetch('/api/records?id=' + encodeURIComponent(id), {});
      const data = await res.json();
      if (!res.ok) { if (myToken === castToken) libDetailError('读取失败：' + (data.message || '')); return; }
      const r = data.record;
      if (!r) { if (myToken === castToken) libDetailError('读取失败：卦例不存在'); return; }
      let msgs = {}; try { msgs = JSON.parse(r.messages || '{}'); } catch (e) {}
      // 兼容旧格式（单模型数组）
      if (Array.isArray(msgs)) msgs = msgs.length ? { '（旧版记录）': msgs } : {};
      // 断语正文按渲染顺序入队，供下方 innerHTML 落地后逐条绑定复制按钮
      // （历史记录里每条「断」各一份，不分模型合并，免得复制串行）
      const copyQueue = [];
      let colHTML = Object.keys(msgs).map(function (m) {
        const cfg = MODELS.filter(function (x) { return x.id === m; })[0] || { label: m, pv: '' };
        // 兼容两种结构：{模型: [消息...]}（旧）与 {模型: {history: [消息...]}}（现行 aiStates 格式）
        const arr = Array.isArray(msgs[m]) ? msgs[m] : ((msgs[m] && msgs[m].history) || []);
        return '<div class="ai-col">' +
          '<div class="ai-col-head"><span class="ai-col-title">' + esc(cfg.label || m) + '<span class="pv-tag">' + esc(cfg.pv || '') + '</span></span></div>' +
          arr.map(function (msg) {
            const isUser = msg.role === 'user';
            if (!isUser) copyQueue.push(msg.content);
            return '<div class="msg ' + (isUser ? 'user' : 'ai') + '"><b>' +
              (isUser ? '问' : '断') + '：</b>' + mdLite(msg.content) + '</div>';
          }).join('') + '</div>';
      }).join('');
      if (!colHTML) colHTML = '<div class="muted">该卦例无对话记录。</div>';
      // 结果回执（M16）：展示当前值 + 回填表单。应期是最佳验证切口——
      // 天然带时间戳，不需主观标注「准不准」，只记「那天发生了没有」。
      const oc = parseOutcome(r.outcome);
      const ocNow = oc
        ? [pick(OC_RESULT, oc.result), pick(OC_YINGQI, oc.yingqi), pick(OC_WINDOW, oc.window)].filter(Boolean).join(' · ') +
          (oc.note ? '　备注：' + oc.note : '') +
          (oc.updated_at ? '　（记于 ' + String(oc.updated_at).slice(0, 10) + '）' : '')
        : '尚未回填';
      // 判据对照（M17-A）：断卦时存的快照 vs 事后回填的事实，插在回执区上方；
      // 无快照（旧行/解析失败/全空）时函数自身降级为一行 muted 说明
      const cmpHTML = baselineCmpHTML(r.baseline, oc);
      // 代际校验：在途期间用户已点开另一条，丢弃本次响应，不覆盖新详情
      if (myToken !== castToken) return;
      /* pillars 可能带「／ 阳历 …」（截图导入存下的）。详情里只显示干支那段，
       * 阳历单独一行、标成「阳历」——混在一起读起来像一句糊话。 */
      const pSplit = splitPillarsText(r.pillars);
      $('#libDetail').innerHTML = '<div class="ai-block"><b>' + esc(r.hex) + '</b>　<span class="muted">' +
        esc(r.datetime || '') + '　' + esc(pSplit.gzText || '') + '</span>' +
        (pSplit.solarText
          ? '<div class="muted" style="font-size:13px">阳历 ' + esc(pSplit.solarText) + '</div>'
          : '') +
        '<div id="libQShown" style="font-size:13px;margin:2px 0 4px"><span class="muted">所测：</span>' +
        (r.question ? esc(r.question) : '<span class="muted">（未注明所测，可在下方补填）</span>') + '</div>' +
        '<pre class="pan-text">' + esc(r.pan_text || '') + '</pre>' +
        '<div class="btn-row" style="justify-content:flex-start;margin:6px 0 2px">' +
        '<button class="btn ghost" id="btnLibBoard" title="把这张盘画到画板上圈点">导入画板</button>' +
        '<button class="btn ghost" id="btnLibRestore" title="按这条记录还原成卦象">装入卦象</button>' +
        '</div>' +
        /* 占问 + 分类（2026-11-17）：老卦例的系统提示「（未注明所测）」，这里能补填。
         * 分类支持选已有的、也能直接手输新的（datalist）；两者都只改这一条记录的两列，
         * 走 POST /api/records?meta=1，不动盘面与断卦对话。 */
        '<div class="lib-meta-row">' +
        '<label for="libQ">所测之事</label>' +
        '<input id="libQ" list="libQList" maxlength="100" placeholder="如：占这笔货款何时到" ' +
        'value="' + escAttr(r.question || '') + '" style="min-width:260px">' +
        '<datalist id="libQList"></datalist>' +
        '<label for="libCat">分类</label>' +
        '<input id="libCat" list="libCatList" maxlength="12" placeholder="选或输入新分类" ' +
        'value="' + escAttr(r.category || '') + '" style="width:132px">' +
        '<datalist id="libCatList">' +
        libCatsAll(libRecs).map(function (c) { return '<option value="' + escAttr(c) + '"></option>'; }).join('') +
        '</datalist>' +
        '<button class="btn ghost" id="btnLibMetaSave" style="padding:3px 12px">保存</button>' +
        '<span class="muted" id="libMetaMsg" style="font-size:12px"></span>' +
        '</div>' +
        // 断语：老卦例多半没写过，这里就地补写并单独保存（只改这一条记录的断语，
        // 不动盘面与对话历史）；也能当复盘笔记用
        '<div class="ai-block" style="margin-top:8px"><b>断语</b>' +
        '<textarea id="libDuan" class="lib-duan" rows="4" autocomplete="off" ' +
        'placeholder="这一卦的断语（可留空）：写完点「保存断语」，只存进这一条记录">' + esc(r.conclusion || '') + '</textarea>' +
        '<div class="btn-row" style="justify-content:flex-start;margin-top:6px">' +
        '<button class="btn ghost" id="btnLibDuanSave">保存断语</button>' +
        '<span class="muted" id="libDuanMsg" style="font-size:12px"></span>' +
        '</div></div>' +
        '<div class="ai-cols">' + colHTML + '</div>' +
        cmpHTML +
        '<div class="oc-box"><b>结果回执</b>　<span class="muted" id="ocNow">' + esc(ocNow) + '</span>' +
        '<div class="muted" style="margin-top:4px;font-size:12px">事后据实回填，供命中率统计；如实记录，败例同样宝贵。</div>' +
        '<div class="oc-row">' +
        '<select id="ocResult"><option value="">事之成败…</option><option value="success">事已成</option>' +
        '<option value="fail">事败</option><option value="partial">部分应验</option><option value="unclear">成败未明</option></select>' +
        '<select id="ocYingqi"><option value="">应期…</option><option value="on_time">应期准（按时应验）</option>' +
        '<option value="missed">应期不准</option><option value="pending">应期未至</option><option value="unclear">应期未明</option></select>' +
        '<select id="ocWindow" title="结果在多久内出现？决定该样本进哪个统计桶（分桶之间不可相加）">' +
        '<option value="">应验窗口…</option><option value="d3">3 日内</option><option value="d7">7 日内</option>' +
        '<option value="d30">30 日内</option><option value="d90">90 日以上</option></select>' +
        '<input id="ocNote" maxlength="200" placeholder="备注（≤200 字，可留空）">' +
        '<button class="btn primary" id="btnOcSave">保存回执</button>' +
        (oc ? '<button class="btn ghost" id="btnOcClear">清除回执</button>' : '') +
        '</div><div class="muted" id="ocMsg" style="margin-top:6px;font-size:12px"></div></div>' +
        '</div>';
      // 导入画板 / 装入卦象：都按这条记录本身走，不依赖当前排盘状态
      const bb = $('#btnLibBoard');
      if (bb) bb.onclick = function () {
        const txt = r.pan_text || '';
        if (!txt) { restoreStatus('这条卦例没有存盘面文本，无法导入画板', false); return; }
        // 载入卦象的同时把断语也带过去（画板与排盘页共用同一份断语）
        if (window.__lyDuan && typeof window.__lyDuan.set === 'function') {
          window.__lyDuan.set(r.conclusion || '', r.conclusion ? ('卦例库 · ' + (r.question || r.hex || '')) : '');
        }
        if (typeof window.__lyOpenPane === 'function') window.__lyOpenPane('board');
        if (typeof window.__lyBoardLoadText === 'function') window.__lyBoardLoadText(txt);
      };
      const br = $('#btnLibRestore');
      if (br) br.onclick = function () { restoreCastById(r.id); };

      // 断语就地保存：老卦例（早年没这个字段）补写断语的主路径
      /* 「所测之事 / 分类」保存：只改这两列。
       * 需要原地更新三处：这条记录在 libRecs 里的缓存、列表项的文字与徽标、分类条计数——
       * 否则存完还得手动「载入卦例库」才看得到（王哥最烦这种「点了没反应」）。 */
      const mSave = $('#btnLibMetaSave');
      if (mSave) mSave.onclick = async function () {
        const msg = $('#libMetaMsg');
        const qEl = $('#libQ'), cEl = $('#libCat');
        const qTxt = (qEl && qEl.value || '').trim();
        const cTxt = (cEl && cEl.value || '').trim();
        mSave.disabled = true;
        if (msg) { msg.style.color = ''; msg.textContent = '保存中…'; }
        try {
          const res = await apiFetch('/api/records?meta=1', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: r.id, question: qTxt, category: cTxt })
          });
          const d = await res.json().catch(function () { return {}; });
          if (!res.ok) throw new Error(d.message || ('HTTP ' + res.status));
          // 缓存与界面同步
          const i = libRecs.findIndex(function (x) { return x.id === r.id; });
          if (i >= 0) {
            libRecs[i].question = qTxt;
            libRecs[i].category = cTxt;
          }
          r.question = qTxt;
          r.category = cTxt;
          if (cTxt && libCatsAll(libRecs).indexOf(cTxt) < 0) {
            const list = libCatsCustom(); list.push(cTxt); libCatsSaveCustom(list);
          }
          libRefreshAll();
          /* 详情顶部那行「卦名 日期 四柱」不动（它是盘面信息）；
           * 占问改了就把它下面那行说明更新掉，避免和列表里的新占问不一致。 */
          const det = $('#libDetail');
          if (det) {
            let qline = det.querySelector('#libQShown');
            if (!qline) {
              qline = document.createElement('div');
              qline.id = 'libQShown';
              qline.style.cssText = 'font-size:13px;margin:2px 0 4px';
              const block = det.querySelector('.ai-block');
              if (block && block.parentNode) block.parentNode.insertBefore(qline, block.nextSibling);
            }
            qline.innerHTML = '<span class="muted">所测：</span>' + esc(qTxt || '（未注明所测）');
          }
          if (msg) { msg.style.color = '#3f5a33'; msg.textContent = '已保存'; }
        } catch (e) {
          if (msg) { msg.style.color = '#a5352c'; msg.textContent = '保存失败：' + (e && e.message ? e.message : e); }
        } finally {
          mSave.disabled = false;
        }
      };

      const dSave = $('#btnLibDuanSave');
      if (dSave) dSave.onclick = async function () {
        const msg = $('#libDuanMsg'), ta = $('#libDuan');
        const txt = (ta && ta.value || '').trim();
        dSave.disabled = true;
        if (msg) msg.textContent = '保存中…';
        try {
          const res = await apiFetch('/api/records?conclusion=1', {
            method: 'POST', body: JSON.stringify({ id: r.id, conclusion: txt })
          });
          const d = await res.json().catch(function () { return {}; });
          if (!res.ok) throw new Error(d.message || ('HTTP ' + res.status));
          r.conclusion = txt;
          if (msg) msg.textContent = txt ? '断语已保存（只改了这条记录）' : '断语已清空';
        } catch (e) {
          if (msg) msg.textContent = '保存失败：' + ((e && e.message) || e);
        } finally { dSave.disabled = false; }
      };

      // 每条「断」挂一个复制按钮：DOM 顺序与 copyQueue 顺序一致
      const aiNodes = $('#libDetail').querySelectorAll('.msg.ai');
      for (let i = 0; i < aiNodes.length; i++) attachCopyBtn(aiNodes[i], copyQueue[i]);
      if (oc) {
        if (oc.result) $('#ocResult').value = oc.result;
        if (oc.yingqi) $('#ocYingqi').value = oc.yingqi;
        if (oc.window) $('#ocWindow').value = oc.window;
        if (oc.note) $('#ocNote').value = oc.note;
      }
      const saveOutcome = async function (outcome) {
        const msg = $('#ocMsg');
        const btn = $('#btnOcSave'); if (btn) btn.disabled = true;
        try {
          const res = await apiFetch('/api/records?outcome=1', {
            method: 'POST', body: JSON.stringify({ id: r.id, outcome: outcome })
          });
          const d = await res.json();
          if (!res.ok) throw new Error(d.message || '保存失败');
          msg.textContent = outcome === null ? '回执已清除。' : '回执已保存。';
          // 刷新列表徽标与命中率统计（详情区保持不动）
          $('#btnLib').onclick();
          // 重载详情以刷新「当前值」行。需校验代际：用户在这 300ms 内点开另一条时
          // castToken 已变，旧卦例详情随后覆盖新打开的会造成错乱。
          setTimeout(function () { if (castToken === myToken) loadCast(r.id); }, 300);
        } catch (e) {
          msg.textContent = '保存失败：' + e.message;
        } finally { if (btn) btn.disabled = false; }
      };
      $('#btnOcSave').onclick = function () {
        const outcome = {
          result: $('#ocResult').value, yingqi: $('#ocYingqi').value,
          window: $('#ocWindow').value, note: $('#ocNote').value
        };
        if (!outcome.result && !outcome.yingqi) { $('#ocMsg').textContent = '请至少选择「事之成败」或「应期」之一。'; return; }
        saveOutcome(outcome);
      };
      const btnClear = $('#btnOcClear');
      if (btnClear) btnClear.onclick = function () {
        if (confirm('确定清除此卦例的结果回执？')) saveOutcome(null);
      };
      $('#libDetail').scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      // 部署传播期 / 网络抖动 / 后端 500 返回 HTML → res.json() 在此抛出
      if (myToken !== castToken) return;   // 已切到另一条，不覆盖新详情
      libDetailError('读取失败：' + ((e && e.message) || '接口不可用，请稍后重试'));
    }
  }

  // ---------- init ----------
  // 卦名下拉：64 卦全量（由 HEXNAMES 反查，避免手抄清单与排盘引擎脱节）
  const _dl = $('#guaList');
  if (_dl) {
    _dl.innerHTML = Object.keys(C.HEXNAMES).map(function (k) {
      return '<option value="' + escAttr(C.HEXNAMES[k]) + '"></option>';
    }).join('');
  }
  const _btnByName = $('#btnByName');
  if (_btnByName) _btnByName.onclick = castByName;
  ['#guaNameInput', '#guaDongInput'].forEach(function (sel) {
    const el = $(sel);
    if (el) el.onkeydown = function (e) { if (e.key === 'Enter' && !e.isComposing) castByName(); };
  });

  // ---------- 按分享链接还原盘面 ----------
  // 一律进补录模式：现场模式会在首次摇卦时把占时锁到「此刻」，从而覆盖链接里的占时。
  // 还原走 dateOfWall（挂 __wall 锚点），与 fourPillars 的取时口径同源——
  // 若按 epoch 毫秒反解，UTC+8 以外的人会读出不同年月柱。
  function restoreFromShare() {
    if (!HAS_SHARE) return false;
    let code = '';
    try { code = new URLSearchParams(location.search).get('s') || ''; } catch (e) { return false; }
    if (!code) return false;
    const hint = $('#shareHint');
    const d = C.decodeCast(code);
    if (!d.ok) {
      if (hint) hint.innerHTML = '<span class="warn">分享参数无法解析（' + esc(d.reason) + '），已按空白起卦。</span>';
      return false;
    }
    timeMode = 'backfill';
    timeLocked = false;
    // 分享码只存「占时＋爻值」，属公历口径；干支模式下打开链接须先切回公历，
    // 否则 computePan 会走干支分支、忽略链接带来的爻值。
    if (castMode === 'ganzhi') setCastMode('date');
    lockedDate = null;
    selectedDate = C.dateOfWall(d.wall);
    records = d.vals.map(function (v) {
      const coins = coinsFromVal(v);
      return {
        coins: coins,
        backs: coins.filter(function (c) { return c === '背'; }).length,
        val: v, mode: 'share'
      };
    });
    resetTossState();
    // 末爻置为「已落」以待呈现：否则 renderTossHint 会落到「手动录入 · 后果自负」
    // 那条分支，与「盘面由链接还原」的事实不符。
    const lastRec = records[records.length - 1];
    if (lastRec) revealed = { coins: lastRec.coins.slice(), val: lastRec.val };
    if (d.use) {
      const sel = $('#useSelect');
      sel.value = (d.use === '__custom__' && !d.question) ? '' : d.use;
    }
    // 补充事由不限自定义（2026-10-31）：固定事类带回来的原文也要回填，
    // 否则「求财·买卖｜这笔货款本月能到吗」在收链一方只剩前半截。
    // P2-5（2026-11-09）：这段原先嵌在 if (d.use) 里，用神代码为 '-' 的合法
    // 分享码（1.<time>.<6爻>.-.<question>）会把题面整段丢掉。
    const uc = $('#useCustom');
    if (d.question && uc) { uc.value = d.question; uc.hidden = false; }
    renderTime(); renderCoins(); renderTossHint(); renderStack();
    setDuan('', '');      // 分享链接不带断语（提示里也写了「需重新断卦」）
    resetSaveCat();
    computePan();
    if (hint) {
      hint.innerHTML = '已按分享链接还原盘面（' + esc(pan ? pan.benName : '') +
        '）· 断语不在链接里，需重新断卦。';
    }
    return true;
  }

    /* ---------- 中国农历（万年历） ----------
   * 数据在 core/data-lunar.js（由 lunar-javascript 离线导出），换算在 core/lunar.js。
   * 这里只管呈现：一行常驻「今天」+ 可展开的整月网格。
   * 口径：农历以正月初一换年，四柱走 C.fourPillars（节气换月），与排盘同源，
   *       所以卡片上的「丙午年 己亥月 甲午日」与占时那一行永远一致。 */
  const lnState = { y: 0, m: 0, sel: '' };
  const LN_WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  function lnDayGZ(y, m, d) {
    try { return C.ganzhiOfIndex(C.dayGanZhiIndex(y, m, d)); } catch (e) { return ''; }
  }

  function lnPillars(y, m, d) {
    try {
      const p = C.fourPillars(new Date(y, m - 1, d, 12, 0, 0));
      return p.yearGZ + '年 ' + p.monthGZ + '月 ' + p.dayGZ + '日';
    } catch (e) { return ''; }
  }

  // 顶部常驻行：公历 + 星期 + 农历 + 四柱
  function lnRenderHead(y, m, d) {
    const el = $('#lnToday');
    if (!el) return;
    const l = C.lunar.of(y, m, d);
    const bits = [y + '年' + m + '月' + d + '日 星期' + LN_WEEK[new Date(y, m - 1, d).getDay()]];
    if (l) bits.push('农历<b>' + l.monthName + l.dayName + '</b>');
    const pil = lnPillars(y, m, d);
    if (pil) bits.push(pil);
    el.innerHTML = bits.join('　·　');
  }

  function lnClampYear() {
    if (lnState.y < C.LUNAR_YEAR_FIRST) { lnState.y = C.LUNAR_YEAR_FIRST; lnState.m = 1; }
    if (lnState.y > C.LUNAR_YEAR_LAST) { lnState.y = C.LUNAR_YEAR_LAST; lnState.m = 12; }
  }

  function lnFillPickers() {
    const ys = $('#lnYear'), ms = $('#lnMonth');
    if (ys && !ys.options.length) {
      let h = '';
      for (let y = C.LUNAR_YEAR_FIRST; y <= C.LUNAR_YEAR_LAST; y++) h += '<option value="' + y + '">' + y + ' 年</option>';
      ys.innerHTML = h;
    }
    if (ms && !ms.options.length) {
      let h = '';
      for (let m = 1; m <= 12; m++) h += '<option value="' + m + '">' + m + ' 月</option>';
      ms.innerHTML = h;
    }
  }

  function lnRenderAll() {
    if (!C.lunar || typeof C.lunar.of !== 'function') {
      const card = $('#lunarCard');
      if (card) card.hidden = true;      // 旧缓存缺模块时别留个空壳
      return;
    }
    const now = new Date();
    const ty = now.getFullYear(), tm = now.getMonth() + 1, td = now.getDate();
    if (!lnState.y) { lnState.y = ty; lnState.m = tm; }
    lnClampYear();
    const y = lnState.y, m = lnState.m;

    const selP = lnState.sel ? lnState.sel.split('-').map(Number) : null;
    lnRenderHead(selP ? selP[0] : ty, selP ? selP[1] : tm, selP ? selP[2] : td);

    if ($('#lnYear')) $('#lnYear').value = String(y);
    if ($('#lnMonth')) $('#lnMonth').value = String(m);
    const mid = C.lunar.of(y, m, 15);
    if ($('#lnTitle')) {
      $('#lnTitle').innerHTML = y + ' 年 ' + m + ' 月' + (mid ? '　<b>' + mid.monthName + '</b>' : '');
    }

    // 本月两个节气（节 + 中气）
    const terms = C.lunar.termsOfMonth(y, m);
    const termByDay = {};
    if ($('#lnTerms')) {
      $('#lnTerms').innerHTML = terms.map(function (t) {
        const d = C.lunar.jdnToYmd(t.jdn);
        termByDay[d.d] = t.name;
        return '<b>' + t.name + '</b> ' + d.m + ' 月 ' + d.d + ' 日 ' +
          C.lunar.pad2(t.hh) + ':' + C.lunar.pad2(t.mm);
      }).join('<span class="ln-term-sep">｜</span>') || '（本月无节气，属表外年份）';
    } else {
      terms.forEach(function (t) { const d = C.lunar.jdnToYmd(t.jdn); termByDay[d.d] = t.name; });
    }

    // 月网格：周一为第一列
    const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
    const dim = new Date(y, m, 0).getDate();
    let html = '<thead><tr>' +
      ['一', '二', '三', '四', '五', '六'].map(function (w) { return '<th>' + w + '</th>'; }).join('') +
      '<th class="ln-sun">日</th></tr></thead><tbody><tr>';
    let col = 0;
    for (let i = 0; i < lead; i++) { html += '<td class="blank"></td>'; col++; }
    for (let d = 1; d <= dim; d++) {
      const l = C.lunar.of(y, m, d);
      const cls = [];
      if (col === 6) cls.push('sun');
      if (y === ty && m === tm && d === td) cls.push('today');
      if (selP && selP[0] === y && selP[1] === m && selP[2] === d) cls.push('on');
      // 农历初一显示月名（含「闰」），节气日显示节气名——与常见万年历一致
      let label = '', lcls = 'ln-l';
      if (termByDay[d]) { label = termByDay[d]; lcls += ' ln-term'; }
      else if (l) {
        label = l.day === 1 ? l.monthName : l.dayName;
        if (l.day === 1) lcls += ' ln-start';
      }
      html += '<td class="' + cls.join(' ') + '" data-d="' + d + '">' +
        '<span class="ln-d">' + d + '</span>' +
        '<span class="' + lcls + '">' + label + '</span>' +
        '<span class="ln-g">' + lnDayGZ(y, m, d) + '</span></td>';
      col++;
      if (col === 7) { html += '</tr>'; col = 0; if (d < dim) html += '<tr>'; }
    }
    if (col !== 0) {
      while (col < 7) { html += '<td class="blank"></td>'; col++; }
      html += '</tr>';
    }
    const grid = $('#lnGrid');
    if (grid) {
      grid.innerHTML = html + '</tbody>';
      Array.prototype.forEach.call(grid.querySelectorAll('td[data-d]'), function (td) {
        td.onclick = function () {
          lnState.sel = y + '-' + m + '-' + (+td.getAttribute('data-d'));
          lnRenderAll();
        };
      });
    }

    if ($('#lnNote')) {
      $('#lnNote').textContent = '农历以正月初一换年、干支以节气换月（与上方占时同源）；' +
        '灰字为日干支，金色为节气，红色初一为换月。表覆盖 ' + C.LUNAR_YEAR_FIRST + '–' + C.LUNAR_YEAR_LAST + ' 年。';
    }
  }

  /* 排盘区字号（古籍版式 / 卦象表格 / 断语共用）
   * 只改 :root 上的 --pan-fs，各处字号都是 calc(var(--pan-fs) + n) 派生，
   * 所以一处拖、三处一起变。古籍版式是 white-space:pre + 等宽字体，
   * 放大只会横向滚动，不会折行把四列挤乱。 */
  /* 神煞开关：勾上就重渲染当前盘（不重排，只重画）——不勾时整段代码路径不变，
   * 意味着古籍回归的文本基线一字不动。 */
  function initShenshaToggle() {
    const box = $('#panShensha');
    if (box) {
      box.checked = showShensha;
      box.onchange = function () {
        showShensha = !!this.checked;
        try { localStorage.setItem(SS_KEY, showShensha ? '1' : '0'); } catch (e) { }
        if (pan) { renderPan(); }
      };
    }
  }

  function initPanFont() {
    const el = $('#panFs'), val = $('#panFsVal');
    const KEY = 'ly_pan_font';
    const apply = function (px) {
      const v = Math.max(11, Math.min(22, parseInt(px, 10) || 13));
      document.documentElement.style.setProperty('--pan-fs', v + 'px');
      if (el) el.value = String(v);
      if (val) val.textContent = String(v);
      try { localStorage.setItem(KEY, String(v)); } catch (e) { /* 隐私模式忽略 */ }
    };
    let saved = 13;
    try { saved = parseInt(localStorage.getItem(KEY) || '13', 10) || 13; } catch (e) { }
    apply(saved);
    if (el) el.oninput = function () { apply(this.value); };
  }

  function initLunar() {
    if (!C.lunar || typeof C.lunar.of !== 'function') {
      const card = $('#lunarCard');
      if (card) card.hidden = true;
      return;
    }
    lnFillPickers();
    /* 卡片已搬到右侧导航的独立一页：点进来就该看到整月，不必再点一次「展开」。
     * 收起按钮保留（想只看顶部那行时用）。 */
    const body0 = $('#lunarBody');
    if (body0) body0.hidden = false;
    const tgl0 = $('#btnLunarToggle');
    if (tgl0) { tgl0.textContent = '收起月历'; tgl0.setAttribute('aria-expanded', 'true'); }
    const tgl = $('#btnLunarToggle');
    if (tgl) tgl.onclick = function () {
      const body = $('#lunarBody');
      if (!body) return;
      body.hidden = !body.hidden;
      this.textContent = body.hidden ? '展开月历' : '收起月历';
      this.setAttribute('aria-expanded', String(!body.hidden));
      if (!body.hidden) lnRenderAll();
    };
    const prev = $('#btnLunarPrev');
    if (prev) prev.onclick = function () {
      lnState.m--; if (lnState.m < 1) { lnState.m = 12; lnState.y--; }
      lnClampYear(); lnRenderAll();
    };
    const next = $('#btnLunarNext');
    if (next) next.onclick = function () {
      lnState.m++; if (lnState.m > 12) { lnState.m = 1; lnState.y++; }
      lnClampYear(); lnRenderAll();
    };
    const td = $('#btnLunarToday');
    if (td) td.onclick = function () {
      const n = new Date();
      lnState.y = n.getFullYear(); lnState.m = n.getMonth() + 1; lnState.sel = '';
      lnRenderAll();
    };
    const ys = $('#lnYear');
    if (ys) ys.onchange = function () { lnState.y = parseInt(this.value, 10); lnRenderAll(); };
    const ms = $('#lnMonth');
    if (ms) ms.onchange = function () { lnState.m = parseInt(this.value, 10); lnRenderAll(); };

    /* 字号：只改 #lunarCard 的基准 font-size，卡片内所有尺寸都是 em 派生，
     * 所以月历格、表头、节气行、说明一起缩放；值记在本机，下次打开还是这个字号。 */
    const LN_FS_KEY = 'ly_lunar_font';
    const fs = $('#lnFs'), fsVal = $('#lnFsVal');
    const applyFs = function (px) {
      const v = Math.max(12, Math.min(24, parseInt(px, 10) || 14));
      const card = $('#lunarCard');
      if (card) card.style.fontSize = v + 'px';
      if (fs) fs.value = String(v);
      if (fsVal) fsVal.textContent = String(v);
      try { localStorage.setItem(LN_FS_KEY, String(v)); } catch (e) { /* 隐私模式忽略 */ }
    };
    let lnSaved = 14;
    try { lnSaved = parseInt(localStorage.getItem(LN_FS_KEY) || '14', 10) || 14; } catch (e) { }
    applyFs(lnSaved);
    if (fs) fs.oninput = function () { applyFs(this.value); };

    lnRenderAll();
  }

  /* 初始化包一层：任何一处抛错都要**看得见**。
   * 现在的样子是「初始化中途挂了 → 页面半死：按钮点不动、结果区空白」，
   * 用户只会认为程序坏了（本地与 CI 表现还不一致，2026-11-17 排查花了很久）。
   * 这里把错误连同失败的那一步一起写到页面顶部，并留在 window.__lyInitError 里
   * 供冒烟测试读取——比让人对着空界面猜强得多。 */
  const INIT_STEPS = [];
  function step(name, fn) {
    INIT_STEPS.push(name);
    try { fn(); return true; }
    catch (e) {
      const msg = (e && e.message) ? e.message : String(e);
      window.__lyInitError = { step: name, message: msg, stack: (e && e.stack) || '' };
      try { console.error('[ly-init] ' + name + ' 失败：' + msg, e); } catch (e2) { }
      var box = document.createElement('div');
      box.id = 'lyInitFail';
      box.style.cssText = 'margin:12px;padding:10px 14px;border:1px solid #b22c2c;border-radius:8px;' +
        'background:#fff8f6;color:#3a2b22;font-size:13px;line-height:1.8';
      box.innerHTML = '<b>界面初始化在「' + name + '」这一步出错</b><br>' + msg +
        '<br><span style="color:#8d8578">排盘内核可能仍可用；若按钮无反应，请按 Ctrl+F5 强制刷新。</span>';
      try { document.body.insertBefore(box, document.body.firstChild); } catch (e3) { }
      return false;
    }
  }

  step('排盘字号', initPanFont);
  step('神煞开关', initShenshaToggle);
  step('分类候选', refreshSaveCatList);
  step('中国农历', initLunar);
  step('模型芯片', renderModelChips);
  loadModels();
  // 供「AI 接口设置」保存后即时刷新模型芯片（本地接口层不重启页面就能生效）
  window.__lyReloadModels = loadModels;
  renderLoginBtn();
  // 干支排盘：先铺选项，再把默认值设成「今天的月建与日辰」（打开即可用）
  step('干支下拉', fillGzSelects);
  step('干支默认值', gzAdoptToday);
  step('干支预览', gzRefresh);
  step('占时', renderTime);
  step('铜钱', renderCoins);
  step('摇卦提示', renderTossHint);
  step('爻栈', renderStack);
  step('断卦空态', renderAIEmpty);   // 一进来「断卦结果」就要有说明，不能是空白 div
  step('分享链接', restoreFromShare);

  /* 初始化完成标记。为什么要它：
   * 冒烟测试原来靠「waitForSelector('#btnRandom') + 等 600ms」判断页面就绪，
   * 本地快机器够用，GitHub Actions 的慢机器上初始化还没跑完就开始断言，
   * 于是「结果区空态」「点数字卦没反应」这类**假失败**接连出现（2026-11-17 实测）。
   * 页面自己宣告「我准备好了」，测试等这个标志，比猜时间可靠。 */
  window.__lyReady = true;
})();
