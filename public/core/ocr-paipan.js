/* ============================================================
 * 截图导入排盘 · 文本解析层（本文件不碰 DOM，Node 可直接测）
 *
 * 场景：王哥在「六爻排盘宝」这类手机 App 里排好的盘，只剩截图。
 *   截图 → 系统 OCR（Windows.Media.Ocr，在 C# 外壳里跑）→ 若干带坐标的文本行
 *   → 本模块读成「本卦 / 变卦 / 四柱 / 占问 / 动爻」
 *   → 交回 app.js 走既有的干支口重排一遍，六亲六神伏神全由引擎现算。
 *
 * 为什么只取这几样（照六爻工坊 Flutter 版 paipan_parser.dart 的思路）：
 *   六亲、纳甲、六神、伏神、旬空**全都能由卦名 + 日柱推出来**，而 OCR 读那几列
 *   最容易错（实测「巳」读成「已」、「午」读成「干」）。与其信一张读歪的表，
 *   不如只取不可推算的「卦名 + 四柱」，其余让引擎重算——读错一个字也只错一处。
 *
 * 输入两种形态都吃：
 *   ① 纯文本（自己粘贴、别处复制来的）
 *   ② OCR 行：「top \t left \t 文本」每行一条（带坐标才能把同一横排的
 *      「玄」「虎」和爻画、把「震:雷水解」「坤为地」对到一起）
 * ============================================================ */
(function (root) {
  const LY = root.LY = root.LY || {};

  const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];

  /* 地支同形误识别 → 正字（只在「干支」这种强约束位置替换，不全文乱改） */
  const ZHI_FIX = { '已': '巳', '己': '巳', '末': '未', '干': '午', '戍': '戌', '西': '酉', '中': '申', '卵': '卯' };

  const HEX_FULL = [
    '乾为天', '天风姤', '天山遁', '天地否', '风地观', '山地剥', '火地晋', '火天大有',
    '坎为水', '水泽节', '水雷屯', '水火既济', '泽火革', '雷火丰', '地火明夷', '地水师',
    '艮为山', '山火贲', '山天大畜', '山泽损', '火泽睽', '天泽履', '风泽中孚', '风山渐',
    '震为雷', '雷地豫', '雷水解', '雷风恒', '地风升', '水风井', '泽风大过', '泽雷随',
    '巽为风', '风天小畜', '风火家人', '风雷益', '天雷无妄', '火雷噬嗑', '山雷颐', '山风蛊',
    '离为火', '火山旅', '火风鼎', '火水未济', '山水蒙', '风水涣', '天水讼', '天火同人',
    '坤为地', '地雷复', '地泽临', '地天泰', '雷天大壮', '泽天夬', '水天需', '水地比',
    /* 「水山蹇」不能写成「山水蹇」：上下卦的次序就是名字本身（上坎下艮），
     * 写成山水不仅卦名不对，模糊匹配时与正字的编辑距离是 2 > 容错 1，
     * 于是古籍原文里的「《水风井》 《水山蹇》」永远认不出来（2026-12-10 实测）。 */
    '兑为泽', '泽山咸', '泽地萃', '泽水困', '水山蹇', '地山谦', '雷山小过', '雷泽归妹'
  ];

  /* 六神：OCR 常只读到单字（玄/虎/蛇/勾/雀/龙），两种都认 */
  const BEAST_ORDER = ['青龙', '朱雀', '勾陈', '螣蛇', '白虎', '玄武'];   // 初爻 → 上爻
  const BEAST_ALIAS = {
    '青龙': '青龙', '青': '青龙', '龙': '青龙',
    '朱雀': '朱雀', '朱': '朱雀', '雀': '朱雀',
    '勾陈': '勾陈', '勾': '勾陈',
    '螣蛇': '螣蛇', '腾蛇': '螣蛇', '蛇': '螣蛇',
    '白虎': '白虎', '白': '白虎', '虎': '白虎',
    '玄武': '玄武', '玄': '玄武'
  };

  /* ---------- 单字卦名简称 ----------
   *
   * 古籍与手抄稿常把卦名写成一个字：写「《蒙》」不写「山水蒙」，写「之蹇」
   * 不写「之水山蹇」。
   *
   * 只收「在六十四卦里唯一对应」的字。像「过」要不得（大过、小过都叫过），
   * 「有」「同」「人」同理——宁可认不出让人手选，也不能认错卦。
   * 八纯卦的「乾坎艮震巽离坤兑」同样是唯一对应，一并收。
   *
   * ⚠ 单字极易与正文里的普通字撞车（「渐」「节」「复」「临」都是常用字），
   * 所以下面 readShortHex 只在两种**明确是卦名**的位置才认：书名号内、或「之」后。
   */
  const HEX_SHORT = {
    '乾': '乾为天', '坤': '坤为地', '坎': '坎为水', '离': '离为火',
    '震': '震为雷', '巽': '巽为风', '艮': '艮为山', '兑': '兑为泽',
    '蒙': '山水蒙', '蹇': '水山蹇', '井': '水风井', '困': '泽水困',
    '屯': '水雷屯', '需': '水天需', '讼': '天水讼', '师': '地水师',
    '比': '水地比', '谦': '地山谦', '豫': '雷地豫', '随': '泽雷随',
    '蛊': '山风蛊', '临': '地泽临', '观': '风地观', '贲': '山火贲',
    '剥': '山地剥', '复': '地雷复', '颐': '山雷颐', '咸': '泽山咸',
    '恒': '雷风恒', '遁': '天山遁', '晋': '火地晋', '睽': '火泽睽',
    '革': '泽火革', '鼎': '火风鼎', '渐': '风山渐', '丰': '雷火丰',
    '旅': '火山旅', '涣': '风水涣', '节': '水泽节', '泰': '地天泰',
    '否': '天地否', '夬': '泽天夬', '姤': '天风姤', '萃': '泽地萃',
    '升': '地风升', '既济': '水火既济', '未济': '火水未济',
    '中孚': '风泽中孚', '小过': '雷山小过', '大过': '泽风大过',
    '大壮': '雷天大壮', '归妹': '雷泽归妹', '同人': '天火同人',
    '大有': '火天大有', '明夷': '地火明夷', '家人': '风火家人',
    '无妄': '天雷无妄', '噬嗑': '火雷噬嗑', '大畜': '山天大畜'
  };

  /* 先天数：乾1 兑2 离3 震4 巽5 坎6 艮7 坤8（除 8 取余，余 0 作 8） */
  const XIANTIAN8 = ['乾', '兑', '离', '震', '巽', '坎', '艮', '坤'];

  /* ---------- 小工具 ---------- */

  function norm(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/[\u3000\u00a0]/g, ' ')
      .replace(/：/g, ':')
      .replace(/（/g, '(').replace(/）/g, ')');
  }

  const compactOf = function (s) { return String(s).replace(/\s+/g, ''); };

  function isGan(ch) { return GAN.indexOf(ch) >= 0; }
  function isZhi(ch) { return ZHI.indexOf(ch) >= 0; }

  /* 「X支」校正成合法干支；非六十甲子内的一律丢（甲丑之类） */
  function fixGanZhi(pair) {
    if (!pair || pair.length < 2) return null;
    let g = pair[0], z = pair[1];
    if (ZHI_FIX[z]) z = ZHI_FIX[z];
    if (!isGan(g) || !isZhi(z)) return null;
    if ((GAN.indexOf(g) % 2) !== (ZHI.indexOf(z) % 2)) return null;
    return g + z;
  }

  function ganZhiIndex(gz) {
    if (!gz || gz.length !== 2) return -1;
    const gi = GAN.indexOf(gz[0]), zi = ZHI.indexOf(gz[1]);
    if (gi < 0 || zi < 0) return -1;
    for (let i = 0; i < 60; i++) if (i % 10 === gi && i % 12 === zi) return i;
    return -1;
  }

  function editDist(a, b) {
    const n = a.length, m = b.length;
    if (Math.abs(n - m) > 2) return 9;
    const dp = [];
    for (let i = 0; i <= n; i++) dp[i] = [i];
    for (let j = 0; j <= m; j++) dp[0][j] = j;
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return dp[n][m];
  }

  /* ---------- 输入 → 逻辑行 ---------- */

  /* OCR 行格式「top<TAB>left<TAB>text」。没有坐标的纯文本也能吃（坐标按行号×40 模拟，
   * 保证相邻原文行不会被误并为同一横排）。 */
  function toRows(raw) {
    const text = norm(raw);
    const lines = text.split('\n');
    const rows = [];
    let hasCoord = 0;
    lines.forEach(function (line, idx) {
      const m = line.match(/^\s*(-?\d+)\s*\t\s*(-?\d+)\s*\t(.*)$/);
      if (m) {
        hasCoord++;
        rows.push({ top: +m[1], left: +m[2], text: m[3], compact: compactOf(m[3]), idx: idx });
      } else if (line.trim()) {
        rows.push({ top: idx * 40, left: 0, text: line, compact: compactOf(line), idx: idx, noCoord: true });
      }
    });
    return { rows: rows, hasCoord: hasCoord > 0 };
  }

  /* 同一横排聚类：OCR 会把「坤为地」和「震:雷水解」判成两行（y 差 1px），
   * 也会把「玄」「财戌土」「■■」判成三段。按 top 归堆后再按 left 排序拼成一行。 */
  function groupRows(rows, tol) {
    tol = tol || 34;
    const sorted = rows.slice().sort(function (a, b) { return a.top - b.top || a.left - b.left; });
    const groups = [];
    sorted.forEach(function (r) {
      const g = groups[groups.length - 1];
      if (g && Math.abs(r.top - g.top) <= tol) {
        g.items.push(r);
        g.top = Math.min(g.top, r.top);
      } else {
        groups.push({ top: r.top, items: [r] });
      }
    });
    groups.forEach(function (g) {
      g.items.sort(function (a, b) { return a.left - b.left; });
      g.compact = g.items.map(function (x) { return x.compact; }).join('');
      g.minLeft = g.items[0].left;
      g.maxLeft = g.items[g.items.length - 1].left;
    });
    return groups;
  }

  /* ---------- 1. 四柱 ---------- */

  function readPillars(fullCompact) {
    const out = { yearGZ: null, monthGZ: null, monthZhi: null, dayGZ: null, dayIdx: -1, hourGZ: null, hourZhi: null };

    /* 在压缩文本上扫「X支 + 年/月/日/时」。同一柱只认第一次，重复出现的多是
     * 卦里的纳甲干支，不该覆盖表头。 */
    /* ⚠ 千万别用 [甲-龥]：甲是 U+7532，而「乙丙丁」的码位都在它之前，
     * 实测「月日:(丙午年)己亥月乙未日」会被整段漏掉（pan2 就栽在这）。
     * 用完整的 CJK 基本区范围，靠 fixGanZhi 去校验真伪。 */
    const re = /([\u4e00-\u9fa5])([\u4e00-\u9fa5])([年月日时])/g;
    let m;
    while ((m = re.exec(fullCompact))) {
      const gz = fixGanZhi(m[1] + m[2]);
      if (!gz) continue;
      const suffix = m[3];
      if (suffix === '年' && !out.yearGZ) out.yearGZ = gz;
      else if (suffix === '月') {
        if (!out.monthZhi) out.monthZhi = ZHI.indexOf(gz[1]);
        if (!out.monthGZ) out.monthGZ = gz;
      } else if (suffix === '日' && !out.dayGZ) out.dayGZ = gz;
      else if (suffix === '时') {
        if (!out.hourZhi) out.hourZhi = ZHI.indexOf(gz[1]);
        if (!out.hourGZ) out.hourGZ = gz;
      }
    }

    /* 兜底：「日辰/日建/日柱」后面直接跟干支 */
    if (!out.dayGZ) {
      const dm = fullCompact.match(/(?:日辰|日建|日柱|日干)([\u4e00-\u9fa5])([\u4e00-\u9fa5])/);
      if (dm) { const gz = fixGanZhi(dm[1] + dm[2]); if (gz) out.dayGZ = gz; }
    }
    if (out.dayGZ) out.dayIdx = ganZhiIndex(out.dayGZ);
    // 年柱索引也留着：干支口装盘要 yearIdx（决定月干五虎遁）
    out.yearIdx = out.yearGZ ? ganZhiIndex(out.yearGZ) : -1;
    out.hourGZIdx = out.hourGZ ? ganZhiIndex(out.hourGZ) : -1;
    return out;
  }

  /* ---------- 2. 卦名 ---------- */

  /* 八卦卦画（自下而上）。跟 core/data.js 的 LY.TRIG 必须一字不差：
   * 这里只用它把「652卦」这类算字换算成六爻，不掺纳甲六亲。 */
  const TRIG_BITS = {
    '乾': [1, 1, 1], '坎': [0, 1, 0], '艮': [0, 0, 1], '震': [1, 0, 0],
    '巽': [0, 1, 1], '离': [1, 0, 1], '坤': [0, 0, 0], '兑': [1, 1, 0]
  };

  /* 64 卦名 → 上下卦。HEXNAMES 的键就是「下卦名+上卦名」，
   * 但本模块不依赖 data.js（Node 里要能单独测），所以由卦名词表推一遍。
   * 「乾为天」「坤为地」这类八纯卦的名字里只有上卦字，另按 TRIG_BITS 补。 */
  const HEX_PARTS = (function () {
    const out = {};
    HEX_FULL.forEach(function (n) {
      if (n.length === 3 && n[1] === '为') { out[n] = [n[0], n[0]]; return; }   // 八纯
      const up = n[0], lo = n[1];      // 卦名的第 1 字是上卦（天泽火雷风水山地）
      // 天地水火雷风山泽 → 八卦名
      const NAT = { '天': '乾', '地': '坤', '水': '坎', '火': '离', '雷': '震', '风': '巽', '山': '艮', '泽': '兑' };
      if (!NAT[up] || !NAT[lo]) return;
      out[n] = [NAT[lo], NAT[up]];     // [下卦, 上卦]
    });
    return out;
  })();

  const isCJK = function (ch) { return /[\u4e00-\u9fa5]/.test(ch); };

  /* 在（已压缩的）一行里挑最像卦名的那个：先精确，再容忍错 1 个字。
   *
   * 模糊匹配必须把「窗口里带标点」的候选排除掉：排盘宝的写法是「震:雷水解」，
   * 滑窗会取到「震:雷」——它与「震为雷」的编辑距离恰好是 1（:→为），
   * 会被当成命中，于是「震:雷水觧」被认成震为雷而不是雷水解（实测栽过）。 */
  function bestHexInLine(compact) {
    let best = null;
    for (let i = 0; i < HEX_FULL.length; i++) {
      const name = HEX_FULL[i];
      if (compact.indexOf(name) >= 0) return { name: name, dist: 0, at: compact.indexOf(name) };
    }
    for (let i = 0; i < HEX_FULL.length; i++) {
      const name = HEX_FULL[i];
      for (let s = 0; s + 3 <= compact.length; s++) {
        const seg = compact.slice(s, s + 3);
        // 三个字必须都是汉字：带「:」「、」「．」的窗口不是卦名
        if (!isCJK(seg[0]) || !isCJK(seg[1]) || !isCJK(seg[2])) continue;
        const d = editDist(seg, name);
        if (d <= 1 && (!best || d < best.dist)) best = { name: name, dist: d, at: s };
      }
    }
    return best;
  }

  /* 列出所有「卦名出现位置」：{name, dist, top, left, groupIdx, atInGroup} */
  function readHexNames(groups) {
    const found = [];
    groups.forEach(function (g, gi) {
      /* 一行里可能有两个卦名（本卦|变卦并排），所以要循环取而不是取一个就完。
       *
       * ⚠ 2026-12-10：旧写法把「已命中」的位置换成 \u0001 占位，下一轮
       * bestHexInLine 仍会在这些已抹掉的位置上做「滑窗模糊匹配」——
       * 三格全是 \u0001 不是汉字、被跳过还则罢了，但《水地比》《火天大有》
       * 压缩成一串时，左卦的位子紧挨着书名号，滑窗会从 \u0001 边界跨过去，
       * 结果右边那个卦名被读到、左边那个永远是空的（实测「本卦=火天大有」）。
       *
       * 改法：每命中一个，就把那个名字**从扫描串里整段删掉**再找下一个。
       * 位置信息单独记下来（按已删长度回补 offset），不再依赖在串里留洞。 */
      let scan = g.compact;
      let eaten = 0;                 // 已删掉的总长度，用来把 at 回补成原位置
      const guard = 8;               // 一行最多认 8 个卦名（64 卦里没有这么多并排）

      for (let pass = 0; pass < guard; pass++) {
        const hit = bestHexInLine(scan);
        if (!hit) break;
        const atOrig = eaten + hit.at;
        /* 左侧坐标：用「该卦名所在的那一段」的 left；认不出来就退回整排最左 */
        let left = 0;
        let acc = 0;
        for (let k = 0; k < g.items.length; k++) {
          acc += g.items[k].compact.length;
          if (acc > atOrig) { left = g.items[k].left; break; }
        }
        found.push({
          name: hit.name, dist: hit.dist, group: gi, top: g.top,
          left: left || g.minLeft, atInGroup: atOrig
        });
        /* 把命中的这三格（模糊命中时就是被误读的三格）整段剪掉。
         * 先剪再找，就不会出现「上一轮删掉的洞被下一轮当成卦名」这种事。 */
        scan = scan.slice(0, hit.at) + scan.slice(hit.at + 3);
        eaten += 3;
        if (scan.length < 3) break;
      }
    });

    /* 同名只留第一次（表头、卦名、底部提示里可能各出现一次） */
    const uniq = [];
    const seen = {};
    /* 先按「组号 + 组内位置」排一遍。readHexNames 的返回值被 readPair 当作
     * 「先出现的是本卦」，所以顺序必须是原文顺序，不能按命中先后——
     * bestHexInLine 先精确后模糊，模糊命中会插到前面（实测「火天大有」
     * 跑到「水地比」前面）。 */
    found.sort(function (a, b) { return a.group - b.group || a.atInGroup - b.atInGroup; });
    found.forEach(function (h) {
      if (seen[h.name]) return;
      seen[h.name] = 1;
      uniq.push(h);
    });
    return uniq;
  }

  /* 本卦 / 变卦
   *   A（排盘宝）：同一横排「震:雷水解    坤为地」——左本右变
   *   B：「本卦:雷水解 变卦:雷天大壮」或有「之」字
   *   C：只有一卦（静卦） */
  function readPair(text, hexes) {
    if (!hexes.length) return { ben: null, bian: null, how: '' };

    const pick = function (snippet) {
      if (!snippet) return null;
      const hit = bestHexInLine(compactOf(snippet));
      return hit ? hit.name : null;
    };
    const benM = text.match(/(?:本卦|主卦)\s*:?\s*(.{0,8})/);
    const bianM = text.match(/(?:变卦|之卦)\s*:?\s*(.{0,8})/);
    let ben = pick(benM && benM[1]);
    let bian = pick(bianM && bianM[1]);
    let how = (ben || bian) ? 'label' : '';

    /* A：找「同一 group 里有两个不同卦名」的那一排，左本右变 */
    if (!ben) {
      const byGroup = {};
      hexes.forEach(function (h) { (byGroup[h.group] = byGroup[h.group] || []).push(h); });
      let chosen = null;
      Object.keys(byGroup).forEach(function (k) {
        const arr = byGroup[k];
        if (arr.length >= 2 && !chosen) {
          arr.sort(function (a, b) { return a.atInGroup - b.atInGroup; });
          if (arr[0].name !== arr[1].name) chosen = [arr[0].name, arr[1].name];
        }
      });
      if (chosen) { ben = chosen[0]; bian = chosen[1]; how = 'same-row'; }
    }

    if (!ben) { ben = hexes[0].name; how = 'first'; }
    if (!bian) {
      for (let i = 1; i < hexes.length; i++) {
        if (hexes[i].name !== ben) { bian = hexes[i].name; how = how || 'second'; break; }
      }
    }
    if (bian === ben) bian = null;
    return { ben: ben, bian: bian, how: how };
  }

  /* ---------- 2b. 单字/短名简称 ----------
   *
   * 「《蒙》」「之蹇」这种写法。只在**明确是卦名**的位置认，避免与正文撞车：
   *   ① 书名号《》或引号「」里全是卦名用字，整串去查表
   *   ② 「之」后面紧跟的字（「井之蹇」「困之大过」）
   * 其余地方一概不认——「渐」「节」「复」「临」都是常用字，宁漏不误。
   */
  function readShortHex(text) {
    const hits = [];

    /* ① 书名号 / 引号里的内容 */
    const bracketRe = /[《「【]\s*([\u4e00-\u9fa5]{1,3})\s*[》」】]/g;
    let m;
    while ((m = bracketRe.exec(text))) {
      const word = m[1];
      const name = HEX_FULL.indexOf(word) >= 0 ? word : (HEX_SHORT[word] || null);
      if (name) hits.push({ name: name, at: m.index, from: 'bracket', raw: word });
    }

    /* ② 「之」后紧跟的一到三字（「井之蹇」的蹇、「困之大过」的大过） */
    const zhiRe = /之\s*([\u4e00-\u9fa5]{1,3})/g;
    while ((m = zhiRe.exec(text))) {
      const seg = m[1];
      let name = null;
      /* 先试三字、再试两字、最后单字：长匹配优先，免得「大过」被读成「大」 */
      for (let len = 3; len >= 1; len--) {
        const w = seg.slice(0, len);
        const hit = HEX_FULL.indexOf(w) >= 0 ? w : HEX_SHORT[w];
        if (hit) { name = hit; break; }
      }
      if (name) hits.push({ name: name, at: m.index, from: 'zhi', raw: seg });
    }

    /* ③ 「之」**前面**那个单字/短名：「井之蹇」的井。
     *    只认紧挨「之」字的那一到三字，且必须是简称表里的字——
     *    正文里「求测人之妻」这种句子，「人」不在表里（歧义字已剔除），不会被抓。
     *    这是「X之Y」这种古籍标准句式的左半边，漏了它本卦就认不出来。 */
    const zhiLeft = /([\u4e00-\u9fa5]{1,3})\s*之\s*[\u4e00-\u9fa5]{1,3}/g;
    while ((m = zhiLeft.exec(text))) {
      const seg = m[1];
      let name = null;
      for (let len = 3; len >= 1; len--) {
        const w = seg.slice(seg.length - len);      // 从右往左取，紧挨「之」的那几字
        const hit = HEX_FULL.indexOf(w) >= 0 ? w : HEX_SHORT[w];
        if (hit) { name = hit; break; }
      }
      if (name) hits.push({ name: name, at: m.index, from: 'zhi-left', raw: seg });
    }

    /* 按出现位置排一遍：后面的 readPair 用「先出现的是本卦」这一口径，
     * 「井之蹇」的井在之字前、蹇在之字后，顺序不能乱。 */
    hits.sort(function (a, b) { return a.at - b.at; });
    return hits;
  }

  /* ---------- 2c. 数字卦算字 ----------
   *
   * 古籍写「652卦」「263卦」，这是**数字卦的三位算字**，不是随意编号：
   *   第 1 位 = 上卦先天数，第 2 位 = 下卦先天数，第 3 位 = 动爻
   *   先天数：乾1 兑2 离3 震4 巽5 坎6 艮7 坤8（除 8 取余，余 0 作 8）
   * 实证：652 → 上坎下巽、二爻动 = 水风井 之 水山蹇；
   *       263 → 上兑下坎、三爻动 = 泽水困 之 泽风大过。与原文两卦完全吻合。
   *
   * 这一路最可靠：卦名可能被 OCR 读歪、可能写成简称，而三个数字一旦认到，
   * 上下卦与动爻就是确定的，还能反过来校验卦名认得对不对。
   */
  function readNumGua(text) {
    /* 全角数字先归一成半角：古籍整理稿（Word 里敲的）常混进「６５２卦」，
     * 而下面几条正则只认 [1-8]。这个转换只动数字，不影响别的字符。 */
    const s = String(text).replace(/[０-９]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });

    /* ① 全动写法：8 位，「上卦数 下卦数」+「1..6 六个动爻位」
     *   「68123456」→ 6坎上、8坤下，六爻全动 = 水地比 之 火天大有。
     *   判据不是「长度 8」而是「前两位 1..8、后六位恰好 123456 原位」，
     *   免把「2008年4月16日」这种日期里的八位数字当成算字。 */
    const eight = s.match(/([1-8])\s*([1-8])\s*1\s*2\s*3\s*4\s*5\s*6/);
    if (eight) {
      const upN = +eight[1], loN = +eight[2];
      const upName = XIANTIAN8[upN - 1], loName = XIANTIAN8[loN - 1];
      if (upName && loName) {
        const benBits = TRIG_BITS[loName].concat(TRIG_BITS[upName]);
        const bianBits = benBits.map(function (b) { return 1 - b; });   // 六爻全动 = 全变
        return {
          code: '' + upN + loN + '123456', upName: upName, loName: loName,
          moving: [1, 2, 3, 4, 5, 6], movingAll: true,
          benBits: benBits, bianBits: bianBits
        };
      }
    }

    /* ② 三位算字「652卦」：上卦 + 下卦 + 一个动爻
     *   「652」→ 上坎下巽、二爻动 = 水风井 之 水山蹇。
     *   必须排在两位静卦之前认：三位里的第三位是动爻 1..6，
     *   而两位写法只到 8，靠紧挨「卦」字区分，两者不会互相吞。
     *   另外也认「数字卦:652」「算字 652」这种带标签的写法（古籍整理稿里有）。 */
    const m = s.match(/([1-8])([1-8])([1-6])\s*[卦挂]|[卦挂数][:：]?\s*([1-8])([1-8])([1-6])/);
    if (m) {
      const a = +(m[1] || m[4]), b = +(m[2] || m[5]), c = +(m[3] || m[6]);
      const upName = XIANTIAN8[a - 1], loName = XIANTIAN8[b - 1];
      /* 前面紧挨着「年/月/日」的一律不当算字：那是日期碎片。
       * 例：原文「2008年4月16日…」+ 三位数时，正则会从「16日丙」之后
       * 滑过去凑出「442」这种假算字。 */
      const pre = s.slice(Math.max(0, m.index - 1), m.index);
      if (!/年月日/.test(pre) && upName && loName && c >= 1 && c <= 6) {
        const benBits = TRIG_BITS[loName].concat(TRIG_BITS[upName]);
        const bianBits = benBits.map(function (bit, i) { return (i + 1) === c ? 1 - bit : bit; });
        return {
          code: '' + a + b + c, upName: upName, loName: loName,
          moving: [c], movingAll: false, still: false,
          benBits: benBits, bianBits: bianBits
        };
      }
    }

    /* ③ 静卦写法：两位「68卦」——上卦数 + 下卦数，没有动爻
     *   「68」→ 上坎下坤 = 水地比，无动爻。
     *   只认紧挨着「卦」字的（否则「2008」「68」这种数字满篇都是），
     *   且必须排除日期：前有「年/月/日」、后有「日/年/月」的不算。 */
    const stat = s.match(/([1-8])([1-8])\s*[卦挂]/);
    if (stat) {
      const at = stat.index;
      const before = s.slice(Math.max(0, at - 2), at);
      const after = s.slice(at + stat[0].length, at + stat[0].length + 2);
      /* 两位算字最容易跟「日期碎片」撞车：2008年4月16日 里的「16」、
       * 或者「68卦」出现在「2008年」后面。所以两头都要挡。 */
      const lookBack = s.slice(Math.max(0, at - 6), at + stat[0].length);
      if (!/年月日/.test(before) && !/年月日/.test(after)
          && !/(\d{3,})\s*[年月日]/.test(lookBack)) {
        const upN = +stat[1], loN = +stat[2];
        const upName = XIANTIAN8[upN - 1], loName = XIANTIAN8[loN - 1];
        if (upName && loName) {
          const benBits = TRIG_BITS[loName].concat(TRIG_BITS[upName]);
          return {
            code: '' + upN + loN, upName: upName, loName: loName,
            moving: [], movingAll: false, still: true,
            benBits: benBits, bianBits: null
          };
        }
      }
    }
    return null;
  }

  /* 六爻卦画 → 卦名（由 HEX_PARTS 反查，64 卦表在本地） */
  function hexNameOfBits(bits6) {
    if (!bits6 || bits6.length !== 6) return null;
    const lo = bits6.slice(0, 3), up = bits6.slice(3, 6);
    for (const name in HEX_PARTS) {
      const p = HEX_PARTS[name];
      if (TRIG_BITS[p[0]].join('') === lo.join('') && TRIG_BITS[p[1]].join('') === up.join('')) return name;
    }
    return null;
  }

  /* 反过来：卦画 + 动爻 → 算字。装了盘以后要显示出来给王哥核对原文。
   * 单动给三位「652」；六爻全动给八位「68123456」（原文就是这么写的）。 */
  function numGuaCode(bits6, moving) {
    if (!bits6 || bits6.length !== 6) return '';
    const lo = bits6.slice(0, 3), up = bits6.slice(3, 6);
    let upN = 0, loN = 0;
    for (let i = 0; i < 8; i++) {
      const t = XIANTIAN8[i];
      if (TRIG_BITS[t].join('') === up.join('')) upN = i + 1;
      if (TRIG_BITS[t].join('') === lo.join('')) loN = i + 1;
    }
    if (!upN || !loN) return '';
    const mv = (moving || []).slice().sort(function (a, b) { return a - b; });
    if (mv.join('') === '123456') return '' + upN + loN + '123456';   // 全动
    if (!mv.length) return '' + upN + loN;                            // 静卦只给两位
    return '' + upN + loN + mv[0];                                    // 单动给三位
  }


  /* 三路取动爻，按可靠性排序：
   *   ① 爻画行的 ○/×/✕（老阳/老阴标记）—— 符号就在爻位上，最准
   *   ② 本卦 + 变卦 的卦象差异反推（引擎侧也算，这里只给 pair 的差异便于预览）
   *   ③ 都没有 → 静卦
   * OCR 实测读不到 ○×（太小），所以②是主力。 */
  const DONG_RE = /[○×✕✖〇◎]/;

  /* 六神在**行尾**时也要认：古籍排版是「爻画 … 六神」，六神列在最右边
   * （`父子.. 　　子..　　龙`）。旧实现只认 `comp.indexOf(k) === 0`，
   * 于是整段六神一行都匹配不上、byGlyph 恒为 null，动爻只能退回
   * 「两卦差异」反推——而那个反推依赖本卦/变卦两边都识别对了。
   * 2026-12-10 王哥粘古籍原文时就这么丢的动爻。 */
  function beastOfLine(comp) {
    /* 行首、行尾都算。但必须避开「天喜-未」这类把神煞名当六神的行：
     * 判据是行里得真的有爻画（.. 、 ○ × 之类），且六神字独立成列。 */
    for (const k in BEAST_ALIAS) {
      const full = BEAST_ALIAS[k];
      if (comp.indexOf(k) === 0 || comp.indexOf(k + ':') === 0) return full;
    }
    for (const k in BEAST_ALIAS) {
      const full = BEAST_ALIAS[k];
      if (comp.length > k.length && comp.lastIndexOf(k) === comp.length - k.length) return full;
    }
    return null;
  }

  function readMovingFromBeasts(groups) {
    /* ⚠ 不要靠「六神名 → 固定爻位」推。六神是随日干起的
     * （甲乙起青龙、丙丁起朱雀、戊起勾陈、己起螣蛇、庚辛起白虎、壬癸起玄武），
     * 青龙不一定在初爻。旧实现写死 BEAST_ORDER 里的「青龙=初爻」，
     * 遇到丙戌日（朱雀起初爻、青龙反在上爻）就把勾陈当成三爻——
     * 而丙戌日勾陈其实在二爻，于是「动爻 3」和真正的 2 对不上，
     * 还多出一条自相矛盾的警告。
     *
     * 正确判据是**行的先后**：本卦爻画永远从上爻排到初爻（手机 App 与
     * 古籍都是这个排法），所以第一个带六神的行是上爻，最后一个带六神的
     * 行是初爻。六神叫什么名字完全不用管。 */
    const rows = [];
    groups.forEach(function (g, gi) {
      const comp = g.compact;
      const beast = beastOfLine(comp);
      if (beast) rows.push({ beast: beast, comp: comp, gi: gi });
    });
    if (rows.length < 6) return null;

    /* 只取最后 6 行——上面可能还有「六神」表头或别的干扰行 */
    const six = rows.slice(-6);

    const dong = [];
    six.forEach(function (r, i) {
      /* 第 i 条（0 起）是第 (6-i) 爻：i=0 → 上爻 6，i=5 → 初爻 1 */
      if (DONG_RE.test(r.comp)) dong.push(6 - i);
    });
    return dong.sort(function (a, b) { return a - b; });
  }

  /* 由两卦差异反推动爻（本卦 010100 → 变卦 000000 → 动二、四） */
  function diffMoving(benBits, bianBits) {
    if (!benBits || !bianBits || benBits.length !== 6 || bianBits.length !== 6) return null;
    const d = [];
    for (let i = 0; i < 6; i++) if (benBits[i] !== bianBits[i]) d.push(i + 1);
    return d;
  }

  /* ---------- 4. 占问 / 方式 / 公历 ---------- */

  /* 占问的「到此为止」判据：碰到干支行、数字卦、四柱就停。
   * 因为 fullCompact 已经**去掉了所有空白与换行**（compactOf 的 `\s+ -> ''`），
   * 原来靠 `[^\n]` 收尾是无效的——换行早没了。2026-12-10 王哥只粘两行
   * （钥语 + 干支行）时，占问就把整行干支和算字一起吃了进去。
   *
   * 判据要挑「绝不可能是占问的一部分」的形态：
   *   · 「干支+月/日/时」：丙辰月 丙戌日 乙未日 …
   *   · "652卦" 这种算字收尾
   *   · "公历/阳历/起卦时间/时间/月日/方式/卦身/神煞" 这些字段名 */
  const Q_STOP = '(?=前提条件|起卦时间|公历|阳历|月日|方式|卦身|神煞|时间'
    + '|[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥][年月日时]'
    + '|\\d{2,8}\\s*[卦挂]|$)';

  function readQuestion(fullCompact) {
    /* 古籍卦例的标准字段是「起卦钥语:」，与排盘 App 的「占问:」等价。
     * 「前提条件:」是场景补充，正常不当占问；但钥语缺失时拿它兜底，
     * 因为不少卦例的句意就写在前提里。 */
    const m0 = fullCompact.match(new RegExp('起?卦?钥语:([^\\n]{1,60}?)' + Q_STOP));
    if (m0 && m0[1]) return m0[1].trim();
    const m = fullCompact.match(new RegExp('占(?:问|事|间|念)?:([^\\n]{1,40}?)' + Q_STOP));
    if (m && m[1]) return m[1];
    const m2 = fullCompact.match(new RegExp('(?:问念|求测|测事|问题):([^\\n]{1,40}?)' + Q_STOP));
    if (m2 && m2[1]) return m2[1];
    const m3 = fullCompact.match(new RegExp('前提条件:([^\\n]{1,60}?)' + Q_STOP));
    return m3 && m3[1] ? m3[1] : '';
  }

  /* 古籍的「起卦时间:2008年4月16日辰时」把**公历**和**时辰地支**混在一句里：
   * 公历只给到日、时辰只给地支（辰时），不写几点几分。
   * readSolar 负责读出年月日；这里再把「X时」那个地支认出来，
   * 否则时柱拿不到，四柱里就少一柱（五虎遁的时干也就无从谈起）。 */
  function readHourZhiFromTime(fullCompact) {
    const m = fullCompact.match(/(?:起卦时间|时间|公历|阳历)[:：]?[^\n]{0,24}?([\u4e00-\u9fa5])时/);
    if (m && ZHI.indexOf(m[1]) >= 0) return ZHI.indexOf(m[1]);
    const m2 = fullCompact.match(/([\u4e00-\u9fa5])时/);
    if (m2 && ZHI.indexOf(m2[1]) >= 0) return ZHI.indexOf(m2[1]);
    return -1;
  }

  function readMethod(fullCompact) {
    if (/电脑卦|电脑排卦/.test(fullCompact)) return '电脑卦';
    if (/手工卦|手工排卦/.test(fullCompact)) return '手工卦';
    if (/时间卦/.test(fullCompact)) return '时间卦';
    if (/数字卦/.test(fullCompact)) return '数字卦';
    return '';
  }

  /* 把一次匹配整理成 {y,m,d,hh,mm}；不像个真实日期的直接丢（返回 null） */
  function solarFromMatch(m) {
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    if (!(y >= 1900 && y <= 2100) || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    /* 「16时75分」这种读歪的时分不当作有效时刻，退回整点 */
    let hh = (m[4] == null || m[4] === '') ? 0 : +m[4];
    let mm = (m[5] == null || m[5] === '') ? 0 : +m[5];
    if (hh > 23) hh = 0;
    if (mm > 59) mm = 0;
    return { y: y, m: mo, d: d, hh: hh, mm: mm };
  }

  /* 公历时刻。截图里那一行通常长这样：
   *   「时间: 阳历2026年11月28日13时18分」（排盘宝这类 App 的口语写法）
   * 三种写法都要吃，OCR 出来什么样都得认：
   *   ① 阳历 2026年11月28日13时18分 —— 汉字写法，时分可缺（缺则记 0）
   *   ② 2026-11-28 13:18 / 2026/11/28 / 2026.11.28
   *   ③ 只有日期没有时刻
   * 「阳历/公历」前缀的优先：一张盘里常常同时还有农历日期、节气交接日，
   * 先把带前缀那个抓走，别让别的数字抢先占位。 */
  const SOLAR_CN = '(\\d{4})\\s*年\\s*(\\d{1,2})\\s*月\\s*(\\d{1,2})\\s*日\\s*(?:(\\d{1,2})\\s*[时点]\\s*(?:(\\d{1,2})\\s*分?)?)?';
  const SOLAR_DASH = '(\\d{4})\\s*[-/.]\\s*(\\d{1,2})\\s*[-/.]\\s*(\\d{1,2})(?:\\s*[T\\s]\\s*(\\d{1,2})\\s*[:时点]\\s*(\\d{1,2})?)?';

  function readSolar(fullCompact) {
    const s = String(fullCompact || '');
    return solarFromMatch(s.match(new RegExp('(?:阳历|公历)\\s*' + SOLAR_CN)))
      || solarFromMatch(s.match(new RegExp(SOLAR_CN)))
      || solarFromMatch(s.match(new RegExp(SOLAR_DASH)));
  }

  /* ---------- 5. 总入口 ---------- */

  /* parse(raw) → {
   *   ok, benName, bianName, dong:[], dongFrom:'numgua'|'glyph'|'diff'|'none',
   *   numCode, numCodeThai, pillars:{...}, question, method, solar, warnings:[], hexes:[], rows, raw }
   * benBits/bianBits 由调用方（app.js）按卦名算，本模块不依赖引擎。 */
  function parse(raw, opt) {
    opt = opt || {};
    const text = norm(raw);
    const built = toRows(raw);
    const groups = groupRows(built.rows);

    const fullCompact = compactOf(text.replace(/^\s*-?\d+\s*\t\s*-?\d+\s*\t/gm, ''));
    const pil = readPillars(fullCompact);
    const hexes = readHexNames(groups);
    let pair = readPair(text, hexes);
    const question = readQuestion(fullCompact);
    const method = readMethod(fullCompact);
    const solar = readSolar(fullCompact);

    /* ---------- 数字卦算字（「652卦」）优先 ----------
     *
     * 认到了算字，「上卦/下卦/动爻」就是确定的，比卦名可靠：
     * 卦名会被 OCR 读歪、会被写成单字简称，算字是三个十进制数字。
     * 所以算字先定盘，再拿卦名去校验；对不上就报警，不闷着。
     * 校验时也要留回环：若卦名与算字冲突，以算字为准（它是原文的算式）。 */
    const num = readNumGua(fullCompact);
    const shortHex = readShortHex(text);
    let numWarn = null;

    if (num) {
      const benByNum = hexNameOfBits(num.benBits);
      const bianByNum = hexNameOfBits(num.bianBits);
      if (pair.ben && benByNum && pair.ben !== benByNum) {
        numWarn = '「' + num.code + '卦」算出来是 ' + benByNum + '，与卦名 ' + pair.ben + ' 不符，已按算字为准';
      }
      pair = {
        ben: benByNum || pair.ben,
        /* 静卦写法（「68卦」）没有动爻，就没有变卦——按静卦处理，
         * 别把卦名里那个「变化」当成变卦带进来。 */
        bian: num.still ? null : (bianByNum || pair.bian),
        how: 'numgua'
      };
    } else if (!pair.ben && shortHex.length) {
      /* 没有算字、也没有全名，但认到了「《蒙》」「之蹇」这种简称：
       * 依次当本卦、变卦（书名号里先出现的算本卦，与全名那条同一口径）。 */
      pair = { ben: shortHex[0].name, bian: shortHex[1] ? shortHex[1].name : null, how: 'short' };
      if (pair.bian === pair.ben) pair.bian = null;
    }

    /* 动爻取法（按可靠性排）：
     *   ① 本卦→变卦 的卦象差异——卦名是整段里最稳的东西，差异必然就是动爻，
     *      且天然自洽（重排后得到的变卦一定等于截图上的变卦）；
     *   ② 爻画行的 ○/× 符号——实测 886×1920 的手机截图里这些符号太小，
     *      Windows OCR 一个都读不出来，只能当补充；
     *   ③ 都没有 → 静卦。
     * 原来把①放在②后面，结果「读到六神行但没读到符号」会返回空数组，
     * 把真动爻盖掉（pan1 的二、四爻就是这么丢的）。 */
    let dong = [], dongFrom = 'none';
    const byDiff = (opt.benBits && opt.bianBits) ? diffMoving(opt.benBits, opt.bianBits) : null;
    const byGlyph = readMovingFromBeasts(groups);

    /* 算字里直接给了动爻，这是最硬的一路（原文自己写的），放最前。
     * 算字的 moving 是数组（全动写法「68123456」给六个位）。 */
    if (num && num.moving && num.moving.length) {
      dong = num.moving.slice();
      dongFrom = 'numgua';
    }
    else if (byDiff && byDiff.length) { dong = byDiff; dongFrom = 'diff'; }
    else if (byGlyph && byGlyph.length) { dong = byGlyph; dongFrom = 'glyph'; }

    const warnings = [];
    if (numWarn) warnings.push(numWarn);
    /* 只有「两路都真的读到了东西」且不一致才算冲突。
     * 实测 byGlyph 常是空数组（手机截图里的 ○× 太小读不出），
     * 旧条件会让它和 byDiff 一比就报「不一致」，纯属噪音。 */
    if (byGlyph && byGlyph.length && byDiff && byDiff.length && byGlyph.join(',') !== byDiff.join(',')) {
      warnings.push('爻画符号读到的动爻（' + (byGlyph.join('、') || '无') +
        '）与两卦差异（' + (byDiff.join('、') || '无') + '）不一致，已按两卦差异为准，请核对');
    }
    if (!pair.ben) warnings.push('没认出本卦卦名——请从下拉里手动选一个');
    if (pil.dayIdx < 0) warnings.push('没认出日柱干支——日干决定六神，必须手填');
    /* 公历不是必需项：古籍卦例常常只给干支不给公历（王哥 2026-12-10
     * 粘的简写就只有「钥语 + 丙辰月丙戌日 652卦」）。盘面完全正确时
     * 为这一条弹红字，等于把「格式没写全」说成「认错了」。
     * 所以只在「干支也没认全」时才提，其余情况安静放过。 */
    if (!solar && pil.dayIdx < 0) warnings.push('没认出公历时刻（只影响补录占时，不影响盘面）');
    if (!pair.bian && dongFrom === 'none' && !(num && num.still)) {
      warnings.push('只有一卦、也没读到动爻符号——按静卦处理');
    }
    const fuzzy = hexes.filter(function (h) { return h.dist > 0; });
    if (fuzzy.length) warnings.push('卦名是近似匹配：' + fuzzy.map(function (h) { return h.name; }).join('、') + '——请核对');

    return {
      ok: !!(pair.ben && pil.dayIdx >= 0),
      benName: pair.ben,
      bianName: pair.bian,
      pairHow: pair.how,
      /* 算字：原文有就照原文；原文没写，就由卦画+动爻反算一个，
       * 让盘面上始终能看到「652卦」这行，方便跟古籍逐字对勘。 */
      numCode: num ? num.code : '',
      numCodeCalc: (pair.ben && pair.how !== 'numgua')
        ? numGuaCode(benBitsOfName(pair.ben), dong) : '',
      numStill: !!(num && num.still),
      dong: dong,
      dongFrom: dongFrom,
      pillars: pil,
      question: question,
      method: method,
      solar: solar,
      solarHourZhi: readHourZhiFromTime(fullCompact),
      warnings: warnings,
      hexes: hexes.map(function (h) { return { name: h.name, dist: h.dist, top: h.top }; }),
      shortHexes: shortHex,
      rowCount: groups.length,
      hasCoord: built.hasCoord,
      raw: text
    };
  }

  /* 卦名 → 六爻卦画（本模块内部用，等价于 app.js 的 guaBitsByName） */
  function benBitsOfName(name) {
    const p = HEX_PARTS[name];
    if (!p) return null;
    return TRIG_BITS[p[0]].concat(TRIG_BITS[p[1]]);
  }

  LY.ocrPaipan = {
    parse: parse,
    HEX_FULL: HEX_FULL,
    _internals: {
      norm: norm, compactOf: compactOf, fixGanZhi: fixGanZhi, ganZhiIndex: ganZhiIndex,
      toRows: toRows, groupRows: groupRows, readPillars: readPillars,
      readHexNames: readHexNames, readPair: readPair, diffMoving: diffMoving,
      readMovingFromBeasts: readMovingFromBeasts, readQuestion: readQuestion,
      readSolar: readSolar, bestHexInLine: bestHexInLine, editDist: editDist,
      readShortHex: readShortHex, readNumGua: readNumGua,
      numGuaCode: numGuaCode, hexNameOfBits: hexNameOfBits,
      benBitsOfName: benBitsOfName, readHourZhiFromTime: readHourZhiFromTime,
      HEX_PARTS: HEX_PARTS, HEX_SHORT: HEX_SHORT, TRIG_BITS: TRIG_BITS
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
