/* ============================================================
 * 古籍卦例库 / 古籍原文 (core/guji-lib.js)
 *
 * 三类书，同一套交互：
 *   corpus  仓库自带的断语回归集（六爻爻值齐全，用于对勘规则链）
 *   cases   「六爻数据工坊」转入的原文卦例（只有卦名与变卦名，六爻由卦名还原）
 *   text    古籍全文（章节 → 正文），可检索
 *
 * 数据清单在 public/guji/manifest.json，按需懒加载单本（最大一本约 540KB，
 * 不必开局全下）。自建书籍与卦例存 localStorage，可增可删。
 *
 * 卦名→六爻的还原：卦名唯一确定 6 位阴阳；把本卦与变卦的位逐一比对，
 * 不同的位就是动爻——古籍只写「某卦之某卦」，动爻信息本就编码在里面。
 * ============================================================ */
(function (root) {
  'use strict';
  const W = root;
  // 与 core/local-api.js 同一开关：只有桌面壳/本地模式才挂载古籍库，
  // 线上部署（数据不在仓库里）不出现这张卡片，避免「载入失败」空壳
  if (!W.LY_LOCAL_MODE) return;
  const C = W.LY;
  const USER_KEY = 'ly_guji_user_v1';
  const PAGE = 40;

  const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const LINE_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];

  const state = { books: [], cur: null, keyword: '', shown: 0, loading: {}, user: { books: [] } };
  const FONT_KEY = 'ly_reader_font';
  const FONT_MIN = 13, FONT_MAX = 30;
  function fontOf() {
    try {
      const v = parseInt(localStorage.getItem(FONT_KEY) || '', 10);
      if (v >= FONT_MIN && v <= FONT_MAX) return v;
    } catch (e) { }
    return 16;
  }
  function setFont(v) {
    v = Math.max(FONT_MIN, Math.min(FONT_MAX, v));
    try { localStorage.setItem(FONT_KEY, String(v)); } catch (e) { }
    document.querySelectorAll('.guji-text, .rd-text').forEach(function (el) {
      el.style.fontSize = v + 'px';
    });
    const lbl = document.querySelectorAll('.rd-fs-val, .guji-fs-val');
    Array.prototype.forEach.call(lbl, function (x) { x.textContent = v + 'px'; });
    return v;
  }
  function fontBarHTML() {
    return '<span class="guji-fontbar">字号 ' +
      '<button class="guji-fs" data-fs="-1">A−</button>' +
      '<b class="guji-fs-val">' + fontOf() + 'px</b>' +
      '<button class="guji-fs" data-fs="1">A＋</button>' +
      '<button class="guji-fs" data-fs="0">默认</button>' +
      '</span>';
  }
  // 绑定字号按钮（容器内 .guji-fs）
  function bindFontBar(scope) {
    scope.querySelectorAll('.guji-fs').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        const d = parseInt(b.getAttribute('data-fs'), 10);
        setFont(d === 0 ? 16 : fontOf() + d);
        if (window.__rdApply) window.__rdApply();
      };
    });
  }

  /* 全页面阅读：铺满整屏的浮层，Esc 或「关闭」退出。
     与行内阅读共用同一个字号设置。 */
  /* 全页面阅读：左侧目录（默认展开）＋ 正文 ＋ 顶部字号与「干支排盘」。
   * opts.chapters：整本书的章节（[{no,title,text}]），用于生成目录；
   * opts.onPick(i)：点目录某一章时由调用方换正文（列表可能还在懒加载）。 */
  function openReader(bookName, title, text, opts) {
    opts = opts || {};
    const old = document.getElementById('readerOverlay');
    if (old) old.remove();
    const chapters = Array.isArray(opts.chapters) ? opts.chapters : [];
    const curIdx = (typeof opts.index === 'number') ? opts.index : -1;
    let tocOpen = true;

    const ov = document.createElement('div');
    ov.id = 'readerOverlay';
    ov.innerHTML =
      '<div class="rd-top">' +
      '<button class="rd-toc-btn" id="rdTocBtn" title="显示/隐藏目录">目录</button>' +
      '<span class="rd-title">' + esc(title) + '</span>' +
      '<span class="rd-acts">' +
      '<span class="rd-fs">字号 <button class="rd-fs-btn" data-fs="-1">A−</button>' +
      '<b class="rd-fs-val">' + fontOf() + 'px</b>' +
      '<button class="rd-fs-btn" data-fs="1">A＋</button>' +
      '<button class="rd-fs-btn" data-fs="0">默认</button></span>' +
      '<button class="rd-gz" id="rdGz" title="收起阅读，回到干支排盘">干支排盘</button>' +
      '<button class="rd-close">关闭（Esc）</button>' +
      '</span></div>' +
      '<div class="rd-main">' +
      '<aside class="rd-toc" id="rdToc">' +
      '<div class="rd-toc-head">目录<span class="muted">' + (chapters.length ? chapters.length + ' 章' : '') + '</span></div>' +
      '<div class="rd-toc-list" id="rdTocList"></div>' +
      '</aside>' +
      '<div class="rd-body"><div class="rd-inner">' +
      '<div class="muted rd-src">《' + esc(String(bookName).replace(' · 原文', '')) + '》</div>' +
      '<div class="rd-text"></div></div></div>' +
      '</div>';
    document.body.appendChild(ov);

    const body = ov.querySelector('.rd-text');
    const tocList = ov.querySelector('#rdTocList');
    const toc = ov.querySelector('#rdToc');
    const main = ov.querySelector('.rd-main');

    function fillText(t) {
      body.style.fontSize = fontOf() + 'px';
      const ps = String(t).split(/\n+/).filter(function (x) { return x.trim(); });
      body.innerHTML = ps.map(function (x) { return '<p>' + esc(x) + '</p>'; }).join('');
      const rb = ov.querySelector('.rd-body');
      if (rb) rb.scrollTop = 0;
    }
    function fillToc() {
      if (!chapters.length) {
        tocList.innerHTML = '<div class="muted" style="padding:8px 10px">本书没有分章目录</div>';
        return;
      }
      tocList.innerHTML = chapters.map(function (c, i) {
        const label = (c.no ? c.no + '．' : '') + (c.title || '');
        return '<button class="rd-toc-item' + (i === curIdx ? ' on' : '') + '" data-i="' + i + '">' +
          esc(label) + '</button>';
      }).join('');
      tocList.querySelectorAll('.rd-toc-item').forEach(function (b) {
        b.onclick = function () {
          const i = parseInt(b.getAttribute('data-i'), 10);
          const c = chapters[i];
          if (!c) return;
          tocList.querySelectorAll('.rd-toc-item').forEach(function (x) { x.classList.remove('on'); });
          b.classList.add('on');
          ov.querySelector('.rd-title').textContent = (c.no ? c.no + '．' : '') + (c.title || '');
          fillText(c.text || '');
          if (typeof opts.onPick === 'function') opts.onPick(i);
        };
      });
      const onEl = tocList.querySelector('.rd-toc-item.on');
      if (onEl && onEl.scrollIntoView) onEl.scrollIntoView({ block: 'center' });
    }
    fillText(text);
    fillToc();

    function setToc(open) {
      tocOpen = open;
      toc.hidden = !open;
      main.classList.toggle('no-toc', !open);
    }
    setToc(true);                                  // 默认开启
    ov.querySelector('#rdTocBtn').onclick = function () { setToc(!tocOpen); };

    ov.querySelectorAll('.rd-fs-btn').forEach(function (b) {
      b.onclick = function () {
        const d = parseInt(b.getAttribute('data-fs'), 10);
        body.style.fontSize = setFont(d === 0 ? 16 : fontOf() + d) + 'px';
      };
    });
    // 阅读时直接去干支排盘：收起阅读、回首页、切到干支口径
    ov.querySelector('#rdGz').onclick = function () {
      close();
      if (typeof W.__lyGoHome === 'function') W.__lyGoHome();
      const btn = document.getElementById('btnModeGz');
      if (btn) setTimeout(function () { btn.click(); }, 60);
    };

    ov.querySelector('.rd-close').onclick = close;
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    function close() {
      document.removeEventListener('keydown', onKey);
      ov.remove();
    }
    window.__rdApply = function () { body.style.fontSize = fontOf() + 'px'; };
    return ov;
  }

  /* ---------- 工具 ---------- */

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  function gzIndexOf(gz) {
    if (!gz || gz.length < 2) return null;
    const g = GAN.indexOf(gz.charAt(0)), z = ZHI.indexOf(gz.charAt(1));
    if (g < 0 || z < 0) return null;
    for (let i = 0; i < 60; i++) if (i % 10 === g && i % 12 === z) return i;
    return null;
  }
  // 卦名 → 6 位阴阳（初→上）。异体字「干」按「乾」处理（旧数据里两者混用）
  function bitsFromName(name) {
    if (!name || !C || typeof C.hexName !== 'function') return null;
    let n = String(name).trim().replace(/\s/g, '');
    if (!n) return null;
    n = n.replace(/干/g, '乾');
    for (let i = 0; i < 64; i++) {
      const bits = [i & 1, (i >> 1) & 1, (i >> 2) & 1, (i >> 3) & 1, (i >> 4) & 1, (i >> 5) & 1];
      if (C.hexName(bits) === n) return bits;
    }
    return null;
  }
  function tossFromNames(ben, bian) {
    const b = bitsFromName(ben);
    if (!b) return null;
    const x = bitsFromName(bian);
    return b.map(function (y, i) {
      const moving = x ? x[i] !== y : false;
      return y ? (moving ? 9 : 1) : (moving ? 6 : 0);
    });
  }

  /* ---------- 用户自建 ---------- */

  /* 自建书籍与卦例：桌面壳里落成软件目录下的 JSON（data\我的古籍.json），
   * 浏览器里退回 localStorage。首次升级把 localStorage 的存量搬进文件。 */
  const USER_FILE = '我的古籍.json';
  const US = (W.LY_FS && W.LY_FS.available) ? W.LY_FS : null;
  let userCache = null;

  function loadUserLocal() {
    try {
      const raw = localStorage.getItem(USER_KEY);
      const o = raw ? JSON.parse(raw) : null;
      if (o && Array.isArray(o.books)) return o;
    } catch (e) { }
    return { books: [] };
  }

  // 启动时读一次（文件优先），之后 loadUser() 走内存副本
  function ensureUser() {
    if (userCache) return Promise.resolve(userCache);
    if (!US) { userCache = loadUserLocal(); return Promise.resolve(userCache); }
    return US.read(USER_FILE).then(function (txt) {
      if (txt && txt.trim()) {
        const o = JSON.parse(txt);
        userCache = (o && Array.isArray(o.books)) ? o : { books: [] };
      } else {
        userCache = loadUserLocal();
        return US.write(USER_FILE, JSON.stringify(userCache, null, 1));
      }
      return null;
    }).catch(function (e) {
      console.warn('[guji] 读自建库文件失败，退回 localStorage', e);
      userCache = loadUserLocal();
    }).then(function () { return userCache; });
  }

  function loadUser() {
    return userCache || loadUserLocal();
  }
  function saveUser(o) {
    userCache = o;
    try { localStorage.setItem(USER_KEY, JSON.stringify(o)); } catch (e) { }
    // 存完立刻刷新「自建 N 本」那行，不然新建书籍后数字还是 0
    setTimeout(function () { try { refreshUserBackupUI(); } catch (e) { } }, 0);
    if (US) {
      US.write(USER_FILE, JSON.stringify(o, null, 1)).catch(function (e) {
        alert('写自建库文件失败：' + (e && e.message || e) + '\n已先存在浏览器存储里，请尽快导出备份。');
      });
    }
    return true;
  }

  /* 供备份区显示存储位置 */
  W.__lyGujiUserInfo = function () {
    if (!US) return Promise.resolve({ mode: 'localStorage', path: '浏览器 localStorage（' + USER_KEY + '）', count: loadUser().books.length });
    return US.info().then(function (dir) {
      const base = String(dir || '').replace(/[\\/]+$/, '');
      return { mode: 'file', dir: base, path: (base ? base + '\\' : '') + USER_FILE, count: loadUser().books.length };
    }).catch(function () {
      return { mode: 'file', path: USER_FILE, count: loadUser().books.length };
    });
  };

  /* ---------- 装载 ---------- */

  async function loadManifest() {
    await ensureUser();
    state.user = loadUser();
    let list = [];
    try {
      const res = await W.fetch('guji/manifest.json');
      const m = await res.json();
      list = (m.books || []).map(function (b) {
        return { key: b.key, name: b.name, kind: b.kind, count: b.count, file: b.file, loaded: false };
      });
    } catch (e) {
      // 仓库不携带古籍数据（王哥要求不在 GitHub 保留），本地构建时才注入
      state.noData = true;
    }
    state.user.books.forEach(function (b) {
      list.push({
        key: 'user:' + b.name, name: b.name, kind: 'user', count: (b.cases || []).length,
        loaded: true, cases: (b.cases || []).map(function (c) { return normCase(c, b.name, 'user'); })
      });
    });
    state.books = list;
    if (!state.cur || !list.some(function (x) { return x.key === state.cur; })) {
      state.cur = list.length ? list[0].key : '';
    }
  }

  async function ensureBook(key) {
    const b = state.books.filter(function (x) { return x.key === key; })[0];
    if (!b || b.loaded || b.kind === 'user') return b;
    b.loaded = true;
    try {
      const res = await W.fetch(b.file);
      const data = await res.json();
      if (b.kind === 'text') {
        b.chapters = (data.chapters || []).map(function (c) {
          return { no: c.no, title: c.title || '', text: c.text || '' };
        });
      } else {
        b.cases = (data.cases || []).map(function (c) { return normCase(c, b.name, b.kind); });
      }
    } catch (e) {
      console.warn('[guji] 载入失败', key, e);
      b.error = String(e && e.message || e);
    }
    return b;
  }

  /* ---------- 公历（古籍原文里偶尔记了，多数没记） ----------
   * 王哥 2026-11-28：「古籍卦例中，如果有公历也默认显示，没有则不显示」。
   *
   * 古籍原文里出现的公历写法很杂，而且**多数不是占卦那天**：
   *   「此是一九八七年阳历七月十四日，香港湾仔邱伟亮先生之实事也」  ← 是，且是占卦日
   *   「此是一九九一年阳历九月十九日香港北角陈先生所占」              ← 是，明说「所占」
   *   「以上两例，是一九七九年阳历九月七日同一天所占」                ← 是，两例共用
   *   「果于阳历 10 月 1 日成婚」「此乃 1990 年 5 月 25 日，余旅居…」  ← 不是，是应验/纪事
   *
   * 所以不能见着日期就贴到盘上——那会把「成婚那天」印成「占卦那天」，
   * 比不显示糟得多。判据用「所占/占之/卜之」这类明说占卦的字眼，或者
   * 该日期就是本条唯一的日期引用且伴随「此是/此乃」的叙述（如 0044 那例：
   * 全条只提一个公历，且这本书的写法就是「此是<日期>…之实事也」＝占卦日）。
   * 拿不准就返回 null，宁可不显示。 */
  const NUM_CN = '〇一二三四五六七八九';

  function cnNum(s) {
    const t = String(s || '').trim();
    if (/^[0-9]+$/.test(t)) return parseInt(t, 10);
    /* 「十四」「二十八」这种两位写法：拆在「十」上左右各取一位 */
    if (t.indexOf('十') >= 0) {
      const p = t.split('十');
      const hi = p[0] ? NUM_CN.indexOf(p[0]) : 1;
      const lo = p[1] ? NUM_CN.indexOf(p[1]) : 0;
      if (hi < 0 || lo < 0) return null;
      return (p[0] ? hi : 1) * 10 + lo;
    }
    /* 整串单字（年份「一九八七」）：逐字拼成数字串 */
    let digits = '';
    for (let i = 0; i < t.length; i++) {
      const k = NUM_CN.indexOf(t.charAt(i));
      if (k < 0) return null;
      digits += k;
    }
    return digits ? parseInt(digits, 10) : null;
  }

  /* 「一九八七年阳历七月十四日」「1990 年 5 月 25 日」「阳历 10 月 1 日」→ {y,m,d,raw}
   * 无年份的（「果于阳历 10 月 1 日成婚」）不认：公历没有年就不成一个时刻。 */
  function parseSolarDate(text) {
    const s = String(text || '');
    const Y = '(?:[〇一二三四五六七八九]{4}|[0-9]{4})';
    const N = '(?:[〇一二三四五六七八九十]{1,3}|[0-9]{1,2})';
    const re = new RegExp('(' + Y + ')\\s*年\\s*(?:阳历|公历)?\\s*(' + N + ')\\s*月\\s*(?:阳历|公历)?\\s*(' + N + ')\\s*日');
    const m = s.match(re);
    if (!m) return null;
    const y = cnNum(m[1]), mo = cnNum(m[2]), d = cnNum(m[3]);
    if (y == null || mo == null || d == null) return null;
    if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return { y: y, m: mo, d: d, raw: m[0] };
  }

  /* 从一条卦例的原文里找「占卦当天的公历」。找不到返回 null（＝不显示）。 */
  function solarOfCase(c) {
    const body = [c.text, c.conclusion, c.quote, c.head]
      .filter(function (x) { return typeof x === 'string' && x; }).join('\n');
    if (!body) return null;
    /* 按句切开找：一句里同时有公历与「所占」才算数 */
    const sentences = body.split(/[。！？\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
    const hits = [];
    sentences.forEach(function (sen) {
      const sol = parseSolarDate(sen);
      if (sol) hits.push({ sen: sen, sol: sol });
    });
    if (!hits.length) return null;
    /* ① 明说「所占」的：最可靠，直接取 */
    const zhan = hits.filter(function (h) { return /所占|占之|卜之|起占/.test(h.sen); });
    if (zhan.length === 1) return zhan[0].sol;
    /* ② 拿不准就不要。命中多条又不是每条都写「所占」时，
     *    说明这些日期分属占卦/应验/纪事，混在一起贴哪一个都是在编。 */
    return null;
  }

  function normCase(c, bookName, kind) {
    if (c.__norm) return c;
    let monthZhi = null;
    if (typeof c.monthZhi === 'number') monthZhi = c.monthZhi;
    else if (typeof c.monthZhi === 'string' && c.monthZhi) {
      const m = ZHI.indexOf(c.monthZhi.charAt(0));
      if (m >= 0) monthZhi = m;
    }
    const dayGZ = c.dayGZ || c.dayGz || '';
    const dayIdx = (typeof c.dayIdx === 'number') ? c.dayIdx : gzIndexOf(dayGZ);

    let toss = Array.isArray(c.toss) ? c.toss.slice(0, 6) : null;
    if (!toss && Array.isArray(c.ben)) {
      // 仓库回归集：ben 里带 yang/moving
      toss = c.ben.map(function (l) {
        const yang = l.yang === true || l.yang === 1;
        return yang ? (l.moving ? 9 : 1) : (l.moving ? 6 : 0);
      });
    }
    if (!toss && c.benGua) {
      // 工坊原文卦例：只有卦名与变卦名
      toss = tossFromNames(c.benGua, c.bianGua);
    }
    /* 占问取值优先级：job（人工整理／从原文 head 抽出的准确占问）> question（旧字段）
     * 两本书的 job 口径不同：《卜筮正宗》多为「占弟病业已临危？」「妻占夫近病？」，
     * 本身带「占」字；《增删卜易》已去掉「占」。这里统一剥掉句首那一个「占」，
     * 免得上屏变成「占问：占弟病…」。
     * 剥不到东西（原文就只写「占得某卦」没记占问）时留空，盘面上就不显示占问。 */
    let jobText = String(c.job || c.question || '').replace(/\s+/g, ' ').trim();
    jobText = jobText.replace(/^占(?![问得卦])/, '').trim();

    const title = c.title
      || jobText
      || (c.head ? String(c.head).replace(/^例[:：]\s*/, '').slice(0, 60) : '')
      /* 《卜筮正宗》卦名在 gua 字段（benGua 为空），两者都要认，否则退成「（无题）」 */
      || ((c.benGua || c.gua)
        ? (c.benGua || c.gua) + ((c.bianGua) ? ' 之 ' + c.bianGua : '')
        : '（无题）');

    return {
      __norm: true,
      id: c.id || ('g' + Math.random().toString(36).slice(2, 10)),
      book: bookName || '',
      title: title,
      chapter: c.chapter || '',
      yearIdx: (typeof c.yearIdx === 'number') ? c.yearIdx : null,
      monthZhi: monthZhi,
      dayIdx: (dayIdx != null && dayIdx >= 0) ? dayIdx : null,
      dayGZ: dayGZ,
      hourZhi: (typeof c.hourZhi === 'number') ? c.hourZhi : null,
      toss: (toss && toss.length === 6) ? toss : null,
      benGua: c.benGua || c.gua || '',
      bianGua: c.bianGua || '',
      question: jobText,
      conclusion: c.conclusion || c.text || '',
      quote: c.quote || '',
      raw6: Array.isArray(c.raw6) ? c.raw6 : [],
      note: c.note || '',
      expect: Array.isArray(c.expect) ? c.expect : [],
      /* 公历：只有原文里明说是「所占」的那天才算（多数古籍根本没记，返回 null）。
       * 见 solarOfCase 上面那段注释——宁可没有，也不能把应验日贴成占卦日。 */
      solar: solarOfCase(c),
      kind: kind || 'corpus'
    };
  }

  function curBook() {
    return state.books.filter(function (b) { return b.key === state.cur; })[0] || null;
  }

  /* ---------- 渲染 ---------- */

  function yaoSym(t) {
    return t === 1 ? '━━━' : t === 9 ? '━━━ ○' : t === 6 ? '━ ━ ✕' : '━ ━';
  }

  /* 一例的干支行：年 月建 日辰 时辰，缺哪柱就省哪柱 */
  function gzText(c) {
    let s = '';
    if (typeof c.yearIdx === 'number' && c.yearIdx >= 0) s += GAN[c.yearIdx % 10] + ZHI[c.yearIdx % 12] + '年 ';
    if (typeof c.monthZhi === 'number') s += ZHI[c.monthZhi] + '月 ';
    if (c.dayGZ) s += c.dayGZ + '日';
    else if (typeof c.dayIdx === 'number') s += GAN[c.dayIdx % 10] + ZHI[c.dayIdx % 12] + '日';
    if (typeof c.hourZhi === 'number' && c.hourZhi >= 0) s += ' ' + ZHI[c.hourZhi] + '时';
    return s.replace(/\s+$/, '');
  }

  /* 「1979年9月7日」。没有公历（绝大多数古籍就是这样）返回空串，界面不印这一行。 */
  function solarText(c) {
    const s = c && c.solar;
    if (!s) return '';
    return s.y + '年' + s.m + '月' + s.d + '日';
  }

  function renderBookSelect() {
    const sel = document.getElementById('gujiBook');
    if (!sel) return;
    const groups = { corpus: [], duanyu: [], cases: [], text: [], user: [] };
    state.books.forEach(function (b) { (groups[b.kind] || groups.corpus).push(b); });
    const mk = function (arr) {
      return arr.map(function (b) {
        return '<option value="' + esc(b.key) + '"' + (b.key === state.cur ? ' selected' : '') + '>' +
          esc(b.name) + '（' + b.count + (b.kind === 'text' ? ' 章' : ' 例') + '）</option>';
      }).join('');
    };
    let html = '';
    if (groups.corpus.length) html += '<optgroup label="六爻卦例（含爻值）">' + mk(groups.corpus) + '</optgroup>';
    if (groups.duanyu.length) html += '<optgroup label="断语用例（原文＋规则断言）">' + mk(groups.duanyu) + '</optgroup>';
    if (groups.cases.length) html += '<optgroup label="古籍原文卦例">' + mk(groups.cases) + '</optgroup>';
    if (groups.text.length) html += '<optgroup label="古籍全文">' + mk(groups.text) + '</optgroup>';
    if (groups.user.length) html += '<optgroup label="我的书籍">' + mk(groups.user) + '</optgroup>';
    sel.innerHTML = html;
  }

  function renderList() {
    const list = document.getElementById('gujiList');
    const cnt = document.getElementById('gujiCount');
    const moreRow = document.getElementById('gujiMoreRow');
    if (!list) return;
    const b = curBook();
    if (!state.books.length) {
      list.innerHTML = '<div class="muted">本机没有古籍数据包（guji/manifest.json 缺失）。' +
        '可用「新建书籍」自建，或把数据包放进运行目录的 guji/ 下。</div>';
      if (cnt) cnt.textContent = '';
      return;
    }
    if (!b) { list.innerHTML = '<div class="muted">暂无书籍</div>'; return; }
    if (!b.loaded) { list.innerHTML = '<div class="muted">载入中…</div>'; return; }
    if (b.error) { list.innerHTML = '<div class="warn">载入失败：' + esc(b.error) + '</div>'; return; }

    if (b.kind === 'text') { renderChapters(b, list, cnt, moreRow); return; }

    const k = state.keyword.trim().toLowerCase();
    const cases = k ? (b.cases || []).filter(function (c) {
      return [c.title, c.chapter, c.dayGZ, c.conclusion, c.question, c.benGua].join(' ').toLowerCase().indexOf(k) >= 0;
    }) : (b.cases || []);
    if (cnt) cnt.textContent = (k ? '匹配 ' : '共 ') + cases.length + ' 例　·　点条目看原文，可一键装入排盘';
    if (!cases.length) {
      list.innerHTML = '<div class="muted">' + (k ? '没有匹配的卦例。' : '这本书还是空的，可点「添加卦例」。') + '</div>';
      if (moreRow) moreRow.hidden = true;
      return;
    }
    if (!state.shown) state.shown = PAGE;
    const slice = cases.slice(0, state.shown);
    const mine = b.kind === 'user';
    list.innerHTML = slice.map(function (c, i) {
      const gz = gzText(c);
      const sol = solarText(c);
      const hex = c.benGua ? '　' + c.benGua + (c.bianGua ? ' 之 ' + c.bianGua : '') : '';
      return '<div class="guji-item" data-k="' + i + '">' +
        '<div class="guji-it-title">' + esc(c.title).slice(0, 96) +
        (mine ? '<button class="gu-edit" data-edit="' + i + '" title="改这一例的书名/干支/卦名/原文">编辑</button>' : '') +
        '</div>' +
        '<div class="guji-it-meta">' + (gz ? esc(gz) : '') + esc(hex) +
        /* 公历只在这一例的原文真记了「占卦那天」时才出现，没记就不印 */
        (sol ? '　<span class="guji-solar">阳历 ' + esc(sol) + '</span>' : '') +
        /* title 本身就是占问（多数古籍用例没另起标题）时，meta 行不再重复一次 */
        ((c.question && c.question !== c.title) ? '　占问：' + esc(c.question) : '') +
        (c.chapter ? '　' + esc(c.chapter) : '') +
        (c.toss ? '　<span class="muted">' + c.toss.map(yaoSym).join(' ') + '</span>' : '') + '</div>' +
        '</div>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.guji-item'), function (el) {
      el.onclick = function () { showCase(slice[parseInt(el.getAttribute('data-k'), 10)]); };
    });
    Array.prototype.forEach.call(list.querySelectorAll('.gu-edit'), function (el) {
      el.onclick = function (e) {
        if (e && e.stopPropagation) e.stopPropagation();
        openAddForm(slice[parseInt(el.getAttribute('data-edit'), 10)]);
      };
    });
    if (moreRow) moreRow.hidden = (state.shown >= cases.length);
  }

  function renderChapters(b, list, cnt, moreRow) {
    const k = state.keyword.trim();
    const chs = (b.chapters || []).filter(function (c) {
      if (!k) return true;
      return (c.title || '').indexOf(k) >= 0 || (c.text || '').indexOf(k) >= 0;
    });
    if (cnt) cnt.textContent = (k ? '含「' + k + '」的 ' : '共 ') + chs.length + ' 章　·　点章节读原文';
    if (moreRow) moreRow.hidden = true;
    if (!chs.length) { list.innerHTML = '<div class="muted">没有匹配的章节。</div>'; return; }
    list.innerHTML = chs.map(function (c, i) {
      const brief = k ? (function () {
        const at = (c.text || '').indexOf(k);
        const s = Math.max(0, at - 24);
        return '…' + (c.text || '').slice(s, at + 60).replace(/\s+/g, ' ') + '…';
      })() : (c.text || '').replace(/\s+/g, ' ').slice(0, 60);
      return '<div class="guji-item" data-c="' + i + '">' +
        '<div class="guji-it-title">' + esc(c.no ? c.no + '．' : '') + esc(c.title || '（无题）') + '</div>' +
        '<div class="guji-it-meta">' + esc(brief) + '</div></div>';
    }).join('');
    Array.prototype.forEach.call(list.querySelectorAll('.guji-item'), function (el) {
      el.onclick = function () { showChapter(b, chs[parseInt(el.getAttribute('data-c'), 10)]); };
    });
  }

  function showChapter(b, ch) {
    const box = document.getElementById('gujiDetail');
    const bookName = b.name.replace(' · 原文', '');
    box.hidden = false;
    box.innerHTML =
      '<div class="guji-d-title">' + esc(ch.no ? ch.no + '．' : '') + esc(ch.title || '') + '</div>' +
      '<div class="guji-dbar">' +
      '<span class="muted">《' + esc(bookName) + '》</span>' +
      fontBarHTML() +
      '<button class="btn ghost guji-full" id="btnGujiFull" style="padding:2px 10px;font-size:12px">全页面阅读</button>' +
      '</div>' +
      '<div class="guji-text">' + esc(ch.text).replace(/\n/g, '<br>') + '</div>' +
      '<div class="btn-row" style="margin-top:10px">' +
      '<button class="btn ghost" id="btnGujiCopy">复制本章</button>' +
      '<button class="btn ghost" id="btnGujiClose">收起</button></div>';
    const txtEl = box.querySelector('.guji-text');
    txtEl.style.fontSize = fontOf() + 'px';
    bindFontBar(box);
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    document.getElementById('btnGujiFull').onclick = function () {
      const chs = (b.chapters || []);
      const idx = chs.indexOf(ch);
      openReader(b.name, (ch.no ? ch.no + '．' : '') + (ch.title || ''), ch.text, {
        chapters: chs, index: idx
      });
    };
    document.getElementById('btnGujiClose').onclick = function () { box.hidden = true; };
    document.getElementById('btnGujiCopy').onclick = function () {
      if (navigator.clipboard) navigator.clipboard.writeText(ch.title + '\n\n' + ch.text).catch(function () { });
    };
  }

  function showCase(c) {
    const box = document.getElementById('gujiDetail');
    if (!box || !c) return;
    const gz = gzText(c);
    const raw = (c.raw6 && c.raw6.length)
      ? '<pre class="guji-raw">' + c.raw6.map(function (l) { return esc(String(l).replace(/\t/g, '  ')); }).join('\n') + '</pre>'
      : '';
    const hexLine = c.benGua
      ? '<div class="muted">' + esc(c.benGua) + (c.bianGua ? ' 之 ' + esc(c.bianGua) : '（静卦）') +
        (c.toss ? '　' + c.toss.map(yaoSym).join(' ') : '') + '</div>'
      : '';
    box.hidden = false;
    box.innerHTML =
      '<div class="guji-d-title">' + esc(c.title) + '</div>' +
      '<div class="muted">' + esc(c.book) + (c.chapter ? '　·　' + esc(c.chapter) : '') + (gz ? '　·　' + esc(gz) : '') + '</div>' +
      /* 公历单独一行：原文里真记了「所占」那天才印，没记就不出现 */
      (solarText(c) ? '<div class="muted guji-solar">阳历 ' + esc(solarText(c)) + '（原文所记占卦日）</div>' : '') +
      (c.question && c.question !== c.title ? '<div class="muted">占问：' + esc(c.question) + '</div>' : '') +
      hexLine + raw +
      (c.quote ? '<div class="guji-quote">原文：' + esc(c.quote) + '</div>' : '') +
      (c.conclusion && c.kind !== 'duanyu' ? '<div class="guji-concl">' + esc(c.conclusion) + '</div>' : '') +
      (c.expect && c.expect.length ? '<div class="guji-expect">规则断言：' + c.expect.map(function (e) {
        if (e.tag && e.rule) return esc(e.tag + ' → ' + e.rule);
        if (e.trend) return esc('引擎判定：' + e.trend);
        return esc(JSON.stringify(e));
      }).join('　｜　') + '</div>' : '') +
      (c.note ? '<div class="guji-quote">校勘：' + esc(c.note) + '</div>' : '') +
      '<div class="btn-row" style="margin-top:10px">' +
      '<button class="btn primary" id="btnGujiLoad"' + (c.toss ? '' : ' disabled') + '>装入排盘</button>' +
      '<button class="btn ghost" id="btnGujiBoard"' + (c.toss ? '' : ' disabled') + ' title="把这一卦画到画板上圈点">导入画板</button>' +
      '<button class="btn ghost" id="btnGujiCopy">复制原文</button>' +
      (c.kind === 'user' ? '<button class="btn ghost" id="btnGujiEdit" title="改这一例的书名/年月日时/占问/卦名/原文">编辑</button>' : '') +
      '<button class="btn ghost" id="btnGujiClose">收起</button>' +
      (c.monthZhi == null ? '<span class="muted" style="margin-left:8px">本例未记月建，装入后请自行补选</span>' : '') +
      (c.toss ? '' : '<span class="muted" style="margin-left:8px">本例无可还原的六爻</span>') +
      '</div>';
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    document.getElementById('btnGujiClose').onclick = function () { box.hidden = true; };
    /* 月建在数据里是「戌」这种单字地支、日辰是「丁亥」干支——原来直接把
     * 字符串塞给 __lyLoadGujiCase（它只认 number），于是月建日辰根本没进去，
     * 装出来的盘是「今天的月日」，看着就像「点了没反应」。这里统一换算成序号。 */
    const ZHI_STR = '子丑寅卯辰巳午未申酉戌亥';
    function caseMonthIdx(x) {
      if (typeof x === 'number') return x;
      const s = String(x || '');
      for (let i = 0; i < s.length; i++) if (ZHI_STR.indexOf(s.charAt(i)) >= 0) return ZHI_STR.indexOf(s.charAt(i));
      return null;
    }
    function caseDayIdx(x) {
      if (typeof x === 'number') return x;
      const s = String(x || '').replace(/日$/, '');
      if (s.length < 2) return null;
      const g = '甲乙丙丁戊己庚辛壬癸'.indexOf(s.charAt(0));
      const z = ZHI_STR.indexOf(s.charAt(1));
      if (g < 0 || z < 0) return null;
      for (let i = 0; i < 60; i++) if (i % 10 === g && i % 12 === z) return i;
      return null;
    }

    const loadBtn = document.getElementById('btnGujiLoad');
    if (loadBtn) loadBtn.onclick = function () {
      if (typeof W.__lyLoadGujiCase !== 'function') { alert('排盘模块未就绪'); return; }
      W.__lyLoadGujiCase({
        yearIdx: (typeof c.yearIdx === 'number' && c.yearIdx >= 0) ? c.yearIdx : null,
        monthZhi: caseMonthIdx(c.monthZhi),
        dayIdx: caseDayIdx(c.dayGZ),
        hourZhi: (typeof c.hourZhi === 'number' && c.hourZhi >= 0) ? c.hourZhi : null,
        question: c.question || '',
        benGua: c.benGua || '',
        bianGua: c.bianGua || '',
        // 断语一并送进排盘页下方那一栏（古籍卦例的价值一半在断语）
        book: c.book || '',
        title: c.title || '',
        conclusion: c.conclusion || '',
        quote: c.quote || '',
        toss: c.toss,
        /* 原文若记了占卦当天的公历，就一起送进去，装出来的盘面上也印一行。
         * 没有就送 null——绝不因为「不知道」去拿今天补一个。 */
        solar: c.solar || null
      });
      box.hidden = true;
    };

    const editBtn = document.getElementById('btnGujiEdit');
    if (editBtn) editBtn.onclick = function () { openAddForm(c); box.hidden = true; };

    const boardBtn = document.getElementById('btnGujiBoard');
    if (boardBtn) boardBtn.onclick = function () {
      const txt = (typeof W.__lyClassicFromCase === 'function') ? W.__lyClassicFromCase(c) : '';
      if (!txt) { alert('这一例没有可还原的六爻'); return; }
      // 导入画板同样把这一例的断语带过去（与排盘页共用同一份）
      const duanTxt = String(c.conclusion || c.quote || '').trim();
      if (W.__lyDuan && typeof W.__lyDuan.set === 'function') {
        W.__lyDuan.set(duanTxt, duanTxt ? ('《' + (c.book || '古籍卦例') + '》' + (c.title || '')) : '');
      }
      if (typeof W.__lyOpenPane === 'function') W.__lyOpenPane('board');
      if (typeof W.__lyBoardLoadText === 'function') W.__lyBoardLoadText(txt);
    };
    document.getElementById('btnGujiCopy').onclick = function () {
      const txt = [c.title, c.book + ' ' + (c.chapter || ''), gz, c.benGua, raw ? c.raw6.join('\n') : '', c.quote, c.conclusion]
        .filter(Boolean).join('\n');
      if (navigator.clipboard) navigator.clipboard.writeText(txt).catch(function () { });
    };
  }

  /* ---------- 添加／编辑卦例 ----------
   * 版式借「干支排盘」那一套：年／月建／日辰／时辰／占问 一行，本卦／变卦 一行
   * （卦名就是六爻的来源），再往下左边「按爻」、右边「原文／断语」。
   * 卦名与爻象双向联动：改卦名 → 反推六爻；点爻画／勾「动」 → 卦名跟着变。
   * openAddForm(rec) 传了记录就是「编辑」：按 id 原地替换，不再新增一条。 */
  const GU_POS = ['初', '二', '三', '四', '五', '上'];

  // 64 卦按八宫分组（本卦／变卦下拉用，与干支排盘同序）
  function hexOptionsHTML(withNone) {
    const byPalace = {};
    if (C && typeof C.hexName === 'function') {
      for (let i = 0; i < 64; i++) {
        const bits = [i & 1, (i >> 1) & 1, (i >> 2) & 1, (i >> 3) & 1, (i >> 4) & 1, (i >> 5) & 1];
        const info = (C.PALACE && C.PALACE[bits.join('')]) || null;
        const pal = info ? info.palace : '乾';
        (byPalace[pal] = byPalace[pal] || []).push(C.hexName(bits));
      }
    }
    let html = withNone ? '<option value="">（无·静卦）</option>' : '';
    Object.keys(byPalace).forEach(function (pal) {
      html += '<optgroup label="' + pal + '宫">' + byPalace[pal].map(function (n) {
        return '<option value="' + n + '">' + n + '</option>';
      }).join('') + '</optgroup>';
    });
    return html;
  }
  function hexNameOf(yang) {
    try { return C.hexName(yang.map(function (y) { return y ? 1 : 0; })); } catch (e) { return ''; }
  }
  function bianNameOf(yang, moving) {
    if (!moving.some(Boolean)) return '';
    return hexNameOf(yang.map(function (y, i) { return moving[i] ? !y : y; }));
  }

  function openAddForm(existing) {
    const box = document.getElementById('gujiAdd');
    if (!box) return;
    const edit = existing || null;
    const b = curBook();
    const cur = (typeof W.__lyGzState === 'function') ? W.__lyGzState() : null;
    const num = function (v, dflt) { return (typeof v === 'number' && v >= 0) ? v : dflt; };

    // 初值：编辑用记录本身；新建沿用干支排盘当前的年月建日辰（年／时辰多半留空）
    const st = {
      yearIdx: edit ? num(edit.yearIdx, null) : (cur ? num(cur.yearIdx, null) : null),
      monthZhi: edit ? num(edit.monthZhi, cur ? cur.monthZhi : 2) : (cur ? cur.monthZhi : 2),
      dayIdx: edit ? num(edit.dayIdx, cur ? cur.dayIdx : 0) : (cur ? cur.dayIdx : 0),
      hourZhi: edit ? num(edit.hourZhi, null) : (cur ? num(cur.hourZhi, null) : null),
      yang: [true, true, true, true, true, true],
      moving: [false, false, false, false, false, false]
    };
    // 六爻初值：老记录只有爻值（旧表单没存卦名），新记录卦名与爻值同源——
    // 有卦名就按卦名推（用户看到的就是卦名，不能两处不一致）
    const nb = (edit && edit.benGua) ? bitsFromName(edit.benGua) : null;
    if (nb) {
      const nx = (edit && edit.bianGua) ? bitsFromName(edit.bianGua) : null;
      st.yang = nb.map(function (v) { return v === 1; });
      st.moving = nb.map(function (v, i) { return nx ? nx[i] !== v : false; });
    } else {
      const toss = (edit && Array.isArray(edit.toss) && edit.toss.length === 6) ? edit.toss : null;
      if (toss) {
        st.yang = toss.map(function (v) { return v === 1 || v === 9; });
        st.moving = toss.map(function (v) { return v === 9 || v === 6; });
      }
    }

    let yearOpts = '<option value="">（不填）</option>';
    let dayOpts = '';
    for (let i = 0; i < 60; i++) {
      const gz = GAN[i % 10] + ZHI[i % 12];
      yearOpts += '<option value="' + i + '"' + (st.yearIdx === i ? ' selected' : '') + '>' + gz + '</option>';
      dayOpts += '<option value="' + i + '"' + (st.dayIdx === i ? ' selected' : '') + '>' + gz + '日</option>';
    }
    const monthOpts = ZHI.map(function (z, i) {
      return '<option value="' + i + '"' + (st.monthZhi === i ? ' selected' : '') + '>' + z + '月</option>';
    }).join('');
    let hourOpts = '<option value="">（不填）</option>';
    ZHI.forEach(function (z, i) {
      hourOpts += '<option value="' + i + '"' + (st.hourZhi === i ? ' selected' : '') + '>' + z + '时</option>';
    });

    box.innerHTML =
      '<div class="guji-add-grid">' +
      '<label>书名<input id="guBook" autocomplete="off" value="' + esc(edit ? edit.book : (b && b.kind === 'user' ? b.name : '我的卦例')) + '"></label>' +
      '<label>标题<input id="guTitle" autocomplete="off" placeholder="如：占乡试（申月癸卯日）" value="' + esc(edit ? edit.title : '') + '"></label>' +
      '<label>章节<input id="guChapter" autocomplete="off" placeholder="可留空" value="' + esc(edit ? edit.chapter : '') + '"></label>' +
      '</div>' +
      '<div class="guji-add-grid guji-add-g5">' +
      '<label>年<select id="guYear">' + yearOpts + '</select></label>' +
      '<label>月建<select id="guMonth">' + monthOpts + '</select></label>' +
      '<label>日辰<select id="guDay">' + dayOpts + '</select></label>' +
      '<label>时辰<select id="guHour">' + hourOpts + '</select></label>' +
      '<label>占问<input id="guQuestion" autocomplete="off" placeholder="如 占财" maxlength="40" value="' + esc(edit ? (edit.question || '') : '') + '"></label>' +
      '</div>' +
      '<div class="guji-add-grid guji-add-g5">' +
      '<label>本卦<select id="guBen">' + hexOptionsHTML(false) + '</select></label>' +
      '<label>变卦<select id="guBian">' + hexOptionsHTML(true) + '</select></label>' +
      '<span class="muted" id="guHexTip" style="grid-column:span 3;align-self:end;padding-bottom:6px;font-size:12.5px"></span>' +
      '</div>' +
      '<div class="gu-split">' +
      '<div class="gu-yao-col"><div class="gu-yao-head">按爻</div><div id="guYao"></div>' +
      '<div class="muted" style="font-size:11.5px;line-height:1.8;margin-top:6px">点上爻画换阴阳，勾「动」加动爻——卦名自动跟变。</div></div>' +
      '<div class="gu-text-col"><label class="guji-yao" style="height:100%">原文／断语' +
      '<textarea id="guText" rows="9" autocomplete="off" placeholder="粘贴原文断语，可留空">' + esc(edit ? edit.conclusion : '') + '</textarea></label></div>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:10px">' +
      '<button class="btn primary" id="btnGuSave">' + (edit ? '保存修改' : '保存卦例') + '</button>' +
      '<button class="btn ghost" id="btnGuCancel">取消</button>' +
      '<span class="muted" id="guTip" style="margin-left:8px">' + (edit ? '正在修改这一例' : '') + '</span></div>';
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

    const $ = function (id) { return document.getElementById(id); };

    function tipText() {
      const bn = hexNameOf(st.yang), xb = bianNameOf(st.yang, st.moving);
      if ($('guHexTip')) $('guHexTip').textContent =
        bn ? ('本卦 ' + bn + (xb && xb !== bn ? '　之　' + xb : '（静卦）')) : '';
    }
    function renderYao() {
      const wrap = $('guYao');
      if (!wrap) return;
      let html = '';
      for (let i = 5; i >= 0; i--) {
        const yang = st.yang[i], dong = st.moving[i];
        const bar = yang
          ? '<i style="width:60px"></i>'
          : '<i style="width:26px"></i><i style="width:26px"></i>';
        const lab = dong ? (yang ? '老阳（动）' : '老阴（动）') : (yang ? '少阳（静）' : '少阴（静）');
        html += '<div class="gz-yrow" data-i="' + i + '">' +
          '<span class="gz-ypos">' + GU_POS[i] + '</span>' +
          '<div class="gz-ybar' + (dong ? ' dong' : '') + '" data-act="yang" title="点一下换阴阳">' + bar + '</div>' +
          '<label><input type="checkbox" class="gu-move" data-act="dong"' + (dong ? ' checked' : '') + '>动</label>' +
          '<span class="gu-yao-val">' + lab + '</span>' +
          '</div>';
      }
      wrap.innerHTML = html;
    }
    function syncNames() {
      const bn = hexNameOf(st.yang);
      const xb = bianNameOf(st.yang, st.moving);
      if ($('guBen')) $('guBen').value = bn;
      if ($('guBian')) $('guBian').value = (xb && xb !== bn) ? xb : '';
      tipText();
    }
    function refresh() { syncNames(); renderYao(); }

    // 年／月建／日辰／时辰：只影响干支，不动六爻
    ['guYear', 'guMonth', 'guDay', 'guHour'].forEach(function (id) {
      const el = $(id);
      if (!el) return;
      el.onchange = function () {
        const v = this.value === '' ? null : parseInt(this.value, 10);
        if (id === 'guYear') st.yearIdx = v;
        else if (id === 'guMonth') st.monthZhi = v;
        else if (id === 'guDay') st.dayIdx = v;
        else st.hourZhi = v;
      };
    });
    // 卦名 → 反推爻象（下拉改动的入口）
    function applyNames(benName, bianName) {
      const bb = bitsFromName(benName);
      if (!bb) return false;
      const xx = bitsFromName(bianName);
      st.yang = bb.map(function (v) { return v === 1; });
      st.moving = bb.map(function (v, i) { return xx ? xx[i] !== v : false; });
      return true;
    }
    $('guBen').onchange = function () { if (applyNames(this.value, $('guBian').value)) refresh(); };
    $('guBian').onchange = function () { if (applyNames($('guBen').value, this.value)) refresh(); };
    // 按爻：点爻画换阴阳、勾「动」加动爻（改完卦名自动跟变）
    $('guYao').addEventListener('click', function (e) {
      const row = e.target.closest ? e.target.closest('.gz-yrow') : null;
      if (!row) return;
      if (e.target.classList && e.target.classList.contains('gu-move')) return;   // 交给 change
      if (e.target.closest('.gz-ybar')) {
        const i = parseInt(row.getAttribute('data-i'), 10);
        st.yang[i] = !st.yang[i];
        refresh();
      }
    });
    $('guYao').addEventListener('change', function (e) {
      const cb = e.target;
      if (!cb.classList || !cb.classList.contains('gu-move')) return;
      const row = cb.closest('.gz-yrow');
      if (!row) return;
      st.moving[parseInt(row.getAttribute('data-i'), 10)] = !!cb.checked;
      refresh();
    });
    refresh();

    $('btnGuCancel').onclick = function () { box.hidden = true; };
    $('btnGuSave').onclick = function () {
      const name = $('guBook').value.trim() || '我的卦例';
      const title = $('guTitle').value.trim();
      if (!title) { $('guTip').textContent = '标题必填'; return; }
      const dayIdx = parseInt($('guDay').value, 10);
      const vals = st.yang.map(function (y, i) {
        if (!st.moving[i]) return y ? 1 : 0;
        return y ? 9 : 6;
      });
      const rec = {
        id: (edit && edit.id) ? edit.id : ('gu' + Date.now().toString(36)),
        title: title,
        chapter: $('guChapter').value.trim(),
        yearIdx: st.yearIdx,
        monthZhi: st.monthZhi,
        dayIdx: dayIdx,
        dayGZ: GAN[dayIdx % 10] + ZHI[dayIdx % 12],
        hourZhi: st.hourZhi,
        question: $('guQuestion').value.trim(),
        toss: vals,
        benGua: hexNameOf(st.yang),
        bianGua: bianNameOf(st.yang, st.moving),
        conclusion: $('guText').value.trim(),
        raw6: (edit && Array.isArray(edit.raw6)) ? edit.raw6 : []
      };

      const store = loadUser();
      let src = null, srcIdx = -1;
      if (edit) {
        src = store.books.filter(function (x) { return x.name === (edit.book || ''); })[0] || null;
        if (src) srcIdx = (src.cases || []).findIndex(function (c) { return c && c.id === edit.id; });
      }
      // 编辑：先从原书里摘掉（书名改了也不会留两份），再按原位插回
      const old = (src && srcIdx >= 0) ? src.cases.splice(srcIdx, 1)[0] : null;
      let bk = store.books.filter(function (x) { return x.name === name; })[0];
      if (!bk) { bk = { name: name, cases: [] }; store.books.push(bk); }
      const at = (old && src === bk) ? srcIdx : 0;
      bk.cases.splice(Math.min(at, bk.cases.length), 0, rec);
      if (!saveUser(store)) return;

      const detail = document.getElementById('gujiDetail');
      if (detail) {
        detail.hidden = false;
        detail.innerHTML = '<div class="muted">' + (edit ? '已保存修改' : '已新增卦例') + '：' +
          esc(title) + '　·　《' + esc(name) + '》' +
          (rec.benGua ? '　·　' + esc(rec.benGua) + (rec.bianGua ? ' 之 ' + esc(rec.bianGua) : '（静卦）') : '') +
          '　·　' + esc(gzText(rec)) + '</div>' +
          '<div class="muted" style="font-size:12px;margin-top:4px">列表里点条目可再看原文，点「编辑」可再改。</div>';
        detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      const s = document.getElementById('gujiSearch');
      if (s) s.value = '';
      state.keyword = ''; state.shown = PAGE;
      loadManifest().then(function () {
        state.cur = 'user:' + name;
        renderBookSelect(); renderList(); renderBookTools();
      });
      box.hidden = true;
    };
  }

  /* ---------- 我的卦例库：导出 / 导入 / 清空 ----------
   * 自建书籍与卦例只存在 localStorage（ly_guji_user_v1），换电脑、清缓存都会丢。
   * 这里给一组 JSON 导入导出，格式与「卦例库」的备份一致，便于一起搬。 */
  function userCountText() {
    const u = loadUser();
    const books = u.books || [];
    const cases = books.reduce(function (n, b) { return n + (b.cases || []).length; }, 0);
    const mine = books.length ? ('自建 ' + books.length + ' 本／' + cases + ' 条') : '自建 0 本';
    // 内置那部分在 guji 文件夹里，随程序走，不需要导出——写出来省得误会
    const builtin = (state.books || []).filter(function (b) { return b.kind !== 'user'; });
    const bn = builtin.reduce(function (n, b) { return n + (b.count || 0); }, 0);
    return mine + '　·　内置 ' + builtin.length + ' 本／' + bn + ' 条（在 guji 文件夹，随程序走）';
  }

  function refreshUserBackupUI() {
    const cnt = document.getElementById('gujiUserCount');
    if (cnt) cnt.textContent = userCountText();
    const pathEl = document.getElementById('gujiStorePath');
    if (pathEl && typeof W.__lyGujiUserInfo === 'function') {
      Promise.all([
        W.__lyGujiUserInfo().catch(function () { return null; }),
        (typeof W.__lyExportDir === 'function' ? W.__lyExportDir() : Promise.resolve('')).catch(function () { return ''; })
      ]).then(function (r) {
        const info = r[0], d = r[1];
        let html = '';
        if (info) {
          html = info.mode === 'file'
            ? '存储位置：<b>' + String(info.path).replace(/&/g, '&amp;') + '</b>'
            : '存储位置：' + info.path + '（浏览器模式）';
        }
        if (d) html += '　·　导出到：<b>' + String(d).replace(/&/g, '&amp;') + '</b>';
        pathEl.innerHTML = html;
      });
    }
  }

  function bindUserBackup() {
    const paint = refreshUserBackupUI;
    paint();

    const stamp = function () {
      const d = new Date();
      const p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      return d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + '-' + p2(d.getHours()) + p2(d.getMinutes());
    };
    /* 保存 JSON：有壳就直写 <exe>\导出\（返回完整路径），否则退回浏览器下载（返回 null） */
    const saveJSON = function (obj, name) {
      const txt = JSON.stringify(obj, null, 1);
      if (W.LY_FS && W.LY_FS.available && W.LY_FS.saveExport) {
        return W.LY_FS.saveExport(name, txt).then(function (p) { return p; }).catch(function (e) {
          console.warn('[guji] 直写导出失败，改用下载', e);
          anchorSave(txt, name); return null;
        });
      }
      anchorSave(txt, name);
      return Promise.resolve(null);
    };
    function anchorSave(txt, name) {
      const blob = new Blob([txt], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    }

    const exp = document.getElementById('btnGujiExport');
    if (exp) exp.onclick = function () {
      const u = loadUser();
      const builtin = (state.books || []).filter(function (b) { return b.kind !== 'user'; })
        .map(function (b) { return { key: b.key, name: b.name, kind: b.kind, count: b.count }; });
      /* 空库也照导：给一个带内置书目清单的空壳，换机后能对得上账；
       * 原来直接弹「没有内容」等于什么都没给。 */
      saveJSON({
        type: 'ly-guji-user',
        version: 1,
        exported_at: new Date().toISOString(),
        books: u.books || [],
        builtin: builtin
      }, '古籍自建-' + stamp() + '.json').then(function (full) {
        const where = full ? ('\n文件：' + full) : '（已放进浏览器下载目录）';
        alert((u.books && u.books.length)
          ? ('已导出：自建 ' + u.books.length + ' 本。' + where +
             '\n提示：内置书库不在导出范围内——它在程序目录的 guji 文件夹，随程序走。')
          : ('你的自建书籍与卦例是 0 条，已导出一个空备份（含内置书目清单）。' + where +
             '\n提示：内置那 19 本在程序目录的 guji 文件夹里，换电脑时整个文件夹拷走就行。'));
        paint();
      });
    };

    /* 导出整库：内置 + 自建打包成一个 JSON，留档/换机用。
     * 内置数据是文件（guji/*.json），这里按 manifest 逐个取回来拼成一份。 */
    const expAll = document.getElementById('btnGujiExportAll');
    if (expAll) expAll.onclick = function () {
      const btn = expAll;
      const ori = btn.textContent;
      btn.disabled = true; btn.textContent = '打包中…';
      (async function () {
        try {
          let manifest = { books: [] };
          try {
            const r = await W.fetch('guji/manifest.json');
            if (r.ok) manifest = await r.json();
          } catch (e) { }
          const files = {};
          let i = 0;
          for (const b of (manifest.books || [])) {
            i++;
            btn.textContent = '打包中 ' + i + '/' + (manifest.books || []).length;
            try {
              const r = await W.fetch(b.file);
              if (r.ok) files[b.file] = await r.json();
            } catch (e) { }
          }
          const full = await saveJSON({
            type: 'ly-guji-full',
            version: 1,
            exported_at: new Date().toISOString(),
            manifest: manifest,
            files: files,
            user: loadUser()
          }, '古籍整库-' + stamp() + '.json');
          btn.textContent = full ? '已导出' : '已下载';
          alert(full
            ? ('整库已导出到：\n' + full + '\n（内置 ' + (manifest.books || []).length + ' 本 + 你的自建内容）')
            : '整库备份已放进浏览器下载目录。');
        } catch (e) {
          alert('打包失败：' + (e && e.message || e));
        } finally {
          btn.disabled = false; btn.textContent = ori;
        }
      })();
    };

    const imp = document.getElementById('btnGujiImport');
    const file = document.getElementById('gujiUserFile');
    if (imp && file) {
      imp.onclick = function () { file.value = ''; file.click(); };
      file.onchange = function () {
        const f = file.files && file.files[0];
        if (!f) return;
        const fr = new FileReader();
        fr.onload = function () {
          let data;
          try { data = JSON.parse(String(fr.result)); } catch (e) { alert('这个文件不是有效的 JSON'); return; }
          // 兼容三种：{books}（自建备份）/ 整库备份 {type:'ly-guji-full', user:{books}} / 直接是数组
          if (Array.isArray(data)) data = { books: data };
          if (data && data.type === 'ly-guji-full' && data.user) data = data.user;
          if (!data || !Array.isArray(data.books)) { alert('文件里没有 books 列表，可能不是本程序导出的。'); return; }
          const cur = loadUser();
          let addedBooks = 0, addedCases = 0, skipped = 0;
          data.books.forEach(function (nb) {
            const name = nb && nb.name;
            if (!name) return;
            let target = cur.books.filter(function (b) { return b.name === name; })[0];
            if (!target) { target = { name: name, cases: [] }; cur.books.push(target); addedBooks++; }
            target.cases = target.cases || [];
            const ids = {};
            target.cases.forEach(function (c) { if (c && c.id) ids[c.id] = 1; });
            (nb.cases || []).forEach(function (c) {
              if (!c) return;
              // 同 id 或同标题+六爻，视为重复，跳过
              const dup = (c.id && ids[c.id]) || target.cases.some(function (x) {
                return x && x.title === c.title && String(x.toss) === String(c.toss);
              });
              if (dup) { skipped++; return; }
              target.cases.push(c);
              if (c.id) ids[c.id] = 1;
              addedCases++;
            });
          });
          if (!saveUser(cur)) return;
          paint();
          loadManifest().then(function () {
            renderBookSelect(); renderBookTools(); renderList();
            alert('导入完成：新增 ' + addedBooks + ' 本、' + addedCases + ' 条' + (skipped ? '（跳过重复 ' + skipped + ' 条）' : ''));
          });
        };
        fr.readAsText(f, 'utf-8');
      };
    }

    const wipe = document.getElementById('btnGujiWipe');
    if (wipe) wipe.onclick = function () {
      const u = loadUser();
      if (!u.books || !u.books.length) { alert('自建内容已经是空的（内置书库不在「我的」里，清不掉也不该清）。'); return; }
      if (!confirm('清空所有自建书籍与卦例？不可恢复（建议先「导出自建」备份）。')) return;
      if (!saveUser({ books: [] })) return;
      paint();
      loadManifest().then(function () { renderBookSelect(); renderBookTools(); renderList(); });
    };
  }

  function newBook() {
    const name = prompt('新建书籍，输入书名（如：火珠林、易隐）：');
    if (!name) return;
    const store = loadUser();
    if (store.books.some(function (b) { return b.name === name; })) { alert('同名书籍已存在'); return; }
    store.books.push({ name: name, cases: [] });
    if (!saveUser(store)) return;
    loadManifest().then(function () {
      state.cur = 'user:' + name; state.shown = 0; state.keyword = '';
      renderBookSelect(); renderList(); renderBookTools();
    });
  }

  function renderBookTools() {
    const box = document.getElementById('gujiTools');
    if (!box) return;
    const b = curBook();
    box.innerHTML = (b && b.kind === 'user')
      ? '<button class="btn ghost" id="btnGujiDelBook">删除本书</button>'
      : '<span class="muted">内置书籍只读；要增补请「新建书籍」后添加卦例。</span>';
    const del = document.getElementById('btnGujiDelBook');
    if (del) del.onclick = function () {
      if (!confirm('删除书籍「' + b.name + '」（含 ' + b.count + ' 例）？不可恢复。')) return;
      const store = loadUser();
      store.books = store.books.filter(function (x) { return x.name !== b.name; });
      saveUser(store);
      loadManifest().then(function () { renderBookSelect(); renderList(); renderBookTools(); });
    };
  }

  /* ---------- 挂载 ---------- */

  function build() {
    if (!document.body || document.getElementById('gujiCard')) return;
    const anchor = document.getElementById('panCard');
    const sec = document.createElement('section');
    sec.className = 'card';
    sec.id = 'gujiCard';
    sec.innerHTML =
      '<h2>古籍卦例库</h2>' +
      '<div class="muted" style="margin-bottom:10px">《增删卜易》《卜筮正宗》《易冒》《易隐》《火珠林》等 14 本、共 1687 条（六爻卦例 / 断语用例 / 古籍全文）。' +
      '古籍只写「某卦之某卦」，动爻由本卦与变卦异位反推；点「装入排盘」把六爻与月日原样送进干支排盘对勘。可自建书籍与卦例，存本机。</div>' +
      '<div class="guji-bar">' +
      '<select id="gujiBook" aria-label="选择书籍"></select>' +
      '<input id="gujiSearch" placeholder="搜标题／章节／干支／卦名／原文" aria-label="搜索">' +
      '<button class="btn ghost" id="btnGujiNewBook">新建书籍</button>' +
      '<button class="btn ghost" id="btnGujiNewCase">添加卦例</button>' +
      '</div>' +
      '<div class="guji-tools" id="gujiTools"></div>' +
      '<div class="muted" id="gujiCount" style="margin:6px 0"></div>' +
      '<div id="gujiList" class="guji-list"><div class="muted">载入中…</div></div>' +
      '<div class="btn-row" id="gujiMoreRow" hidden><button class="btn" id="btnGujiMore">加载更多</button></div>' +
      '<div id="gujiDetail" class="guji-detail" hidden></div>' +
      '<div id="gujiAdd" class="guji-add" hidden></div>' +
      '<div class="guji-backup">' +
      '<span class="muted">我的卦例库（你自建的书籍与卦例，存本机）：</span>' +
      '<button class="btn ghost" id="btnGujiExport">导出自建</button>' +
      '<button class="btn ghost" id="btnGujiImport">导入自建</button>' +
      '<button class="btn ghost" id="btnGujiWipe">清空自建</button>' +
      '<button class="btn ghost" id="btnGujiExportAll" title="把内置书库与自建内容打包成一个 JSON（约 6MB），留档或换机时用">导出整库</button>' +
      '<span class="muted" id="gujiUserCount"></span>' +
      '<div class="muted" id="gujiStorePath" style="flex-basis:100%;font-size:12px"></div>' +
      '<input type="file" id="gujiUserFile" accept=".json,application/json" hidden>' +
      '</div>';
    if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(sec, anchor);
    else document.querySelector('.wrap').appendChild(sec);

    document.getElementById('gujiBook').onchange = function () {
      state.cur = this.value; state.shown = 0;
      document.getElementById('gujiDetail').hidden = true;
      const b = curBook();
      if (!b) return;
      renderList();
      ensureBook(state.cur).then(function () { renderList(); renderBookTools(); });
    };
    document.getElementById('gujiSearch').oninput = function () {
      state.keyword = this.value; state.shown = 0; renderList();
    };
    document.getElementById('btnGujiNewBook').onclick = newBook;
    document.getElementById('btnGujiNewCase').onclick = function () { openAddForm(); };
    document.getElementById('btnGujiMore').onclick = function () { state.shown += PAGE; renderList(); };
    bindUserBackup();

    loadManifest().then(function () {
      renderBookSelect(); renderBookTools(); renderList();
      bindUserBackup();     // 书目载入后重画一次计数（内置本数要看 state.books）
      ensureBook(state.cur).then(function () { renderList(); });
    });
  }

  const css = document.createElement('style');
  css.textContent =
    '.guji-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}' +
    '.guji-bar select,.guji-bar input{font-family:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}' +
    '.guji-bar input{flex:1;min-width:150px}' +
    '.guji-tools{margin-top:8px;font-size:12px}' +
    '.guji-backup{margin-top:12px;padding-top:10px;border-top:1px dashed var(--line);display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:12px}' +
    '.guji-list{max-height:340px;overflow:auto;border:1px solid var(--line);border-radius:8px;background:#fff}' +
    '.guji-item{padding:7px 10px;border-bottom:1px solid #f0eade;cursor:pointer}' +
    '.guji-item:hover{background:#fbf6ea}' +
    '.guji-it-title{font-size:14px}' +
    '.guji-it-meta{font-size:12px;color:var(--ink-light);margin-top:2px}' +
    '.guji-detail,.guji-add{margin-top:12px;padding:12px 14px;border:1px dashed var(--line);border-radius:8px;background:#fbf8f1}' +
    '.guji-d-title{font-size:15px;font-weight:600;margin-bottom:2px}' +
    '.guji-raw{white-space:pre-wrap;font-family:"Courier New",monospace;font-size:12px;line-height:1.7;background:#fff;border:1px solid var(--line);border-radius:6px;padding:8px;margin:8px 0;overflow:auto}' +
    '.guji-concl,.guji-quote,.guji-text{font-size:13px;line-height:1.9;margin-top:8px;max-height:320px;overflow:auto;white-space:normal}' +
    '.guji-quote,.guji-text{color:var(--ink)}' +
    '.guji-expect{margin-top:8px;padding:8px 10px;border-left:3px solid var(--gold);background:#fdf9ee;font-size:13px;line-height:1.8}' +
    '.guji-text{background:#fff;border:1px solid var(--line);border-radius:6px;padding:10px;line-height:1.95}' +
    '.guji-dbar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0 8px}' +
    '.guji-fontbar{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-light)}' +
    '.guji-fs,.rd-fs-btn{font-family:inherit;font-size:12px;padding:2px 8px;border:1px solid var(--line);border-radius:4px;background:#fff;color:var(--ink);cursor:pointer}' +
    '.guji-fs:hover,.rd-fs-btn:hover{background:#fbf6ea}' +
    '.guji-fs-val,.rd-fs-val{color:var(--ink);min-width:34px;text-align:center;display:inline-block}' +
    '#readerOverlay{position:fixed;inset:0;z-index:9000;background:#f7f3ea;display:flex;flex-direction:column}' +
    '.rd-top{display:flex;align-items:center;gap:12px;padding:10px 22px;border-bottom:1px solid var(--line);background:#fffdf8}' +
    '.rd-title{flex:1;font-size:15px;font-weight:600;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
    '.rd-acts{display:flex;align-items:center;gap:12px}' +
    '.rd-fs{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ink-light)}' +
    '.rd-close{font-family:inherit;font-size:13px;padding:5px 12px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink);cursor:pointer}' +
    '.rd-main{flex:1;display:flex;min-height:0}' +
    '.rd-toc{width:250px;flex:0 0 auto;border-right:1px solid var(--line);background:#fffdf8;display:flex;flex-direction:column;min-height:0}' +
    '.rd-toc-head{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid var(--line);font-size:13px;color:var(--ink)}' +
    '.rd-toc-list{flex:1;overflow:auto;padding:6px}' +
    '.rd-toc-item{display:block;width:100%;text-align:left;font-family:inherit;font-size:13px;line-height:1.5;' +
    'padding:7px 9px;border:0;border-radius:6px;background:transparent;color:var(--ink);cursor:pointer}' +
    '.rd-toc-item:hover{background:#f8f1e2}' +
    '.rd-toc-item.on{background:var(--cinnabar);color:#fff}' +
    '.rd-toc-btn,.rd-gz{font-family:inherit;font-size:12.5px;padding:5px 11px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink);cursor:pointer}' +
    '.rd-gz{border-color:var(--cinnabar);color:var(--cinnabar)}' +
    '.rd-gz:hover{background:#fdf1ef}' +
    '.rd-body{flex:1;overflow:auto;padding:20px 0 60px;min-width:0}' +
    '.rd-inner{max-width:820px;margin:0 auto;padding:0 24px}' +
    '.rd-src{font-size:12px;margin-bottom:8px}' +
    '.rd-text{font-size:16px;line-height:2.05;color:var(--ink)}' +
    '.rd-text p{margin:0 0 .9em;text-indent:2em}' +
    '.guji-add-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
    '.guji-add-grid label,.guji-yao{display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--ink-light)}' +
    '.guji-add-grid input,.guji-add-grid select,.guji-yao select,.guji-yao textarea{font-family:inherit;font-size:13px;padding:5px 7px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}' +
    '.guji-yaos{display:grid;grid-template-columns:repeat(6,1fr);gap:6px;margin-top:8px}' +
    '.guji-add-g5{grid-template-columns:repeat(5,1fr)}' +
    '.guji-add-g2{grid-template-columns:repeat(2,1fr)}' +
    '.gu-split{display:grid;grid-template-columns:300px minmax(0,1fr);gap:14px;margin-top:12px}' +
    '.gu-yao-col{border-right:1px dashed var(--line);padding-right:14px}' +
    '.gu-yao-head{font-size:12px;color:var(--ink-light);letter-spacing:4px;margin-bottom:6px}' +
    '.gu-yao-val{font-size:12px;color:var(--ink-light)}' +
    '.gu-text-col{min-width:0}' +
    '.gu-text-col .guji-yao{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--ink-light)}' +
    '.gu-text-col textarea{flex:1;min-height:200px;resize:vertical;font-family:inherit;font-size:13px;line-height:1.8;padding:8px 10px;border:1px solid var(--line);border-radius:6px;background:#fff;color:var(--ink)}' +
    '.gu-edit{float:right;font-family:inherit;font-size:11.5px;padding:1px 8px;margin-left:8px;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink-light);cursor:pointer}' +
    '.gu-edit:hover{border-color:var(--cinnabar);color:var(--cinnabar)}' +
    '@media(max-width:640px){.guji-add-grid{grid-template-columns:1fr}.guji-yaos{grid-template-columns:repeat(3,1fr)}' +
    '.guji-add-g5,.guji-add-g2{grid-template-columns:repeat(2,1fr)}.gu-split{grid-template-columns:1fr}' +
    '.gu-yao-col{border-right:0;padding-right:0}}';
  document.head.appendChild(css);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();

  W.LY_GUJI = {
    state: state, loadManifest: loadManifest, ensureBook: ensureBook,
    bitsFromName: bitsFromName, tossFromNames: tossFromNames,
    loadUser: loadUser, USER_KEY: USER_KEY
  };
})(typeof window !== 'undefined' ? window : globalThis);
