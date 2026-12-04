/* ============================================================
 * 卦型判定回归 (test-gua-types.js)
 *
 * 覆盖 paipan.js 的三项卦画事实判定：
 *   六冲卦 chongGua() / 六合卦 heGua() / 游魂归魂 soulGua()
 *   以及 paipan() 返回值上的 isLiuChong / isLiuHe / soul 三个字段。
 *
 * 期望值来源（外部金标准，非由本实现枚举得出）：
 *   ① 京房八宫卦次（乾坎艮震巽离坤兑，每宫八变：本宫·一世…五世·游魂·归魂）
 *      ——传世通行表，且已用 @taoracle/najia 独立实现交叉验证（见 tests/verify/）
 *   ② 六冲卦 10 个、六合卦 8 个、游魂 8 个、归魂 8 个——传统通行表
 * 本文件刻意把整张 64 卦表写死，这样 PALACE 变爻次序若被改错，会立刻转红。
 *
 * 末尾附变异自检：把三个判定分别替换成「恒真 / 恒真 / 恒 null」，
 * 要求金标准立即失配 —— 证明上述断言真的在约束语义，而非空转。
 *
 * 运行：node test-gua-types.js　（npm run test:types）
 * ============================================================ */
const C = require('./core.js');
const fs = require('fs');

let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) pass++;
  else { fail++; console.log('FAIL ' + name + '\n   got = ' + JSON.stringify(got) + '\n   want= ' + JSON.stringify(want)); }
}

// ---------- 外部金标准 ----------
// 京房八宫卦次，键为宫，值为该宫八变（0 本宫 → 7 归魂）的卦名
const BA_GONG = {
  乾: ['乾为天', '天风姤', '天山遁', '天地否', '风地观', '山地剥', '火地晋', '火天大有'],
  坎: ['坎为水', '水泽节', '水雷屯', '水火既济', '泽火革', '雷火丰', '地火明夷', '地水师'],
  艮: ['艮为山', '山火贲', '山天大畜', '山泽损', '火泽睽', '天泽履', '风泽中孚', '风山渐'],
  震: ['震为雷', '雷地豫', '雷水解', '雷风恒', '地风升', '水风井', '泽风大过', '泽雷随'],
  巽: ['巽为风', '风天小畜', '风火家人', '风雷益', '天雷无妄', '火雷噬嗑', '山雷颐', '山风蛊'],
  离: ['离为火', '火山旅', '火风鼎', '火水未济', '山水蒙', '风水涣', '天水讼', '天火同人'],
  坤: ['坤为地', '地雷复', '地泽临', '地天泰', '雷天大壮', '泽天夬', '水天需', '水地比'],
  兑: ['兑为泽', '泽水困', '泽地萃', '泽山咸', '水山蹇', '地山谦', '雷山小过', '雷泽归妹']
};

const CHONG_GUA = ['乾为天', '坤为地', '震为雷', '巽为风', '坎为水', '离为火', '艮为山', '兑为泽', '天雷无妄', '雷天大壮'];
const HE_GUA = ['地天泰', '天地否', '地雷复', '雷地豫', '水泽节', '泽水困', '山火贲', '火山旅'];
const YOU_HUN = ['火地晋', '地火明夷', '风泽中孚', '泽风大过', '山雷颐', '天水讼', '水天需', '雷山小过'];
const GUI_HUN = ['火天大有', '地水师', '风山渐', '泽雷随', '山风蛊', '天火同人', '水地比', '雷泽归妹'];
// 游魂/归魂 → 所属宫（与上式同源，此处按宫列出便于双向核对）
const SOUL_PALACE = {
  游魂: { 乾: '火地晋', 坎: '地火明夷', 艮: '风泽中孚', 震: '泽风大过', 巽: '山雷颐', 离: '天水讼', 坤: '水天需', 兑: '雷山小过' },
  归魂: { 乾: '火天大有', 坎: '地水师', 艮: '风山渐', 震: '泽雷随', 巽: '山风蛊', 离: '天火同人', 坤: '水地比', 兑: '雷泽归妹' }
};

// ---------- 工具 ----------
function bitsOf(m) { const b = []; for (let i = 0; i < 6; i++) b.push((m >> i) & 1); return b; }
const ALL64 = []; for (let m = 0; m < 64; m++) ALL64.push(bitsOf(m));
const ordered = (set) => set.slice().sort();

// 按宫号取该宫八变的卦名（variant 0→7）
function guaOfPalace(p) {
  const rs = [];
  for (const k of Object.keys(C.PALACE)) {
    const v = C.PALACE[k];
    if (v.palace === p) rs.push({ variant: v.variant, name: C.hexName(k.split('').map(Number)) });
  }
  rs.sort((a, b) => a.variant - b.variant);
  return rs.map(r => r.name);
}

// ---------- 一、八宫卦次：整张 64 卦表 ----------
Object.keys(BA_GONG).forEach(function (p) {
  eq('八宫·' + p + '宫八变', guaOfPalace(p), BA_GONG[p]);
});

// ---------- 二、四个卦型集合：全枚举，要求集合完全相等（防漏也防多） ----------
const mine = { 六冲: [], 六合: [], 游魂: [], 归魂: [] };
ALL64.forEach(function (b) {
  const n = C.hexName(b);
  if (C.chongGua(b)) mine.六冲.push(n);
  if (C.heGua(b)) mine.六合.push(n);
  const s = C.soulGua(b);
  if (s === '游魂') mine.游魂.push(n);
  if (s === '归魂') mine.归魂.push(n);
});
eq('六冲卦（全枚举 10 个）', ordered(mine.六冲), ordered(CHONG_GUA));
eq('六合卦（全枚举 8 个）', ordered(mine.六合), ordered(HE_GUA));
eq('游魂卦（全枚举 8 个）', ordered(mine.游魂), ordered(YOU_HUN));
eq('归魂卦（全枚举 8 个）', ordered(mine.归魂), ordered(GUI_HUN));

// ---------- 三、互斥性与总计数自洽 ----------
const inter = (a, b) => a.filter(x => b.indexOf(x) >= 0);
eq('六冲 ∩ 六合 为空', inter(mine.六冲, mine.六合), []);
eq('六冲 ∩ 游魂 为空', inter(mine.六冲, mine.游魂), []);
eq('六合 ∩ 游魂 为空', inter(mine.六合, mine.游魂), []);
eq('既非六冲亦非六合 = 46 卦', 64 - mine.六冲.length - mine.六合.length, 46);
eq('卦型计数合计', [mine.六冲.length, mine.六合.length, mine.游魂.length, mine.归魂.length], [10, 8, 8, 8]);

// ---------- 四、游魂/归魂与宫的对应（换个维度复核 variant 表） ----------
Object.keys(SOUL_PALACE.游魂).forEach(function (p) {
  eq('『' + p + '』宫游魂', SOUL_PALACE.游魂[p], mine.游魂.filter(n => BA_GONG[p].indexOf(n) >= 0)[0] || '(无)');
});
Object.keys(SOUL_PALACE.归魂).forEach(function (p) {
  eq('『' + p + '』宫归魂', SOUL_PALACE.归魂[p], mine.归魂.filter(n => BA_GONG[p].indexOf(n) >= 0)[0] || '(无)');
});
// 非本宫末两变者，不应被判为游魂/归魂
eq('游魂归魂各 8 个（每宫恰 1 个）',
  [mine.游魂.length, mine.归魂.length], [Object.keys(SOUL_PALACE.游魂).length, Object.keys(SOUL_PALACE.归魂).length]);

// ---------- 五、paipan() 对外字段与实际排盘一致 ----------
// 卦画一律由卦名反查 64 卦枚举取得，不手写比特（防测试数据自身出错）
// —— 卦名→卦画所依赖的 hexName 已由第二节「八宫卦次」整表锁定。
const PICK = ['乾为天', '天雷无妄', '地天泰', '火地晋', '水地比', '风泽中孚', '雷泽归妹', '山水蒙'];
PICK.forEach(function (n) {
  const b = ALL64.filter(x => C.hexName(x) === n)[0];
  if (!b) { eq('64 卦中存在『' + n + '』', false, true); return; }
  const p = C.paipan(b.map(x => x ? 1 : 0), new Date(2026, 8, 24, 10, 0)); // 全静卦
  eq('paipan 卦名 ' + n, p.benName, n);
  eq('paipan isLiuChong ' + n, p.isLiuChong, CHONG_GUA.indexOf(n) >= 0);
  eq('paipan isLiuHe ' + n, p.isLiuHe, HE_GUA.indexOf(n) >= 0);
  eq('paipan soul ' + n, p.soul, YOU_HUN.indexOf(n) >= 0 ? '游魂' : GUI_HUN.indexOf(n) >= 0 ? '归魂' : null);
});
// 动卦：卦型由【本卦】定，不随变卦漂移
const dongPan = C.paipan([9, 1, 1, 1, 1, 1], new Date(2026, 8, 24, 10, 0)); // 乾为天 初爻动
eq('动卦：本卦仍判六冲', dongPan.isLiuChong, true);
eq('动卦：本卦乾为天，非游魂归魂', dongPan.soul, null);
eq('动卦：变卦为天风姤', dongPan.bianName, '天风姤');

// ---------- 六、边界与鲁棒性 ----------
eq('soulGua 非 6/7 变次返回 null', C.soulGua([1, 1, 1, 1, 1, 1]), null); // 乾为天=本宫
// 旧版这条是**恒真断言**：
//   eq('soulGua 无此卦画返回 null', C.soulGua([0,1,0,1,0,1]),
//      C.PALACE['010101'] ? C.soulGua([0,1,0,1,0,1]) : null);
// PALACE 含全部 64 键，三元恒取真分支，got 与 want 是同一个表达式，
// 无论 soulGua 返回什么都相等；且 [0,1,0,1,0,1] 本身就是 64 卦之一，
// 根本测不到「无此卦画」分支——测试名与实测语义脱节。
// 改为真正不在 PALACE 键空间内的输入（7 位长度、含非 0/1 爻值）。
eq('soulGua 无此卦画返回 null（7 位）', C.soulGua([0, 1, 0, 1, 0, 1, 0]), null);
eq('soulGua 无此卦画返回 null（含 2）', C.soulGua([0, 1, 2, 1, 0, 1]), null);
// 正向对照：确保上面两条不是「函数恒返回 null」造成的假通过
const _soulKeys = Object.keys(C.PALACE);
eq('soulGua 对游魂卦返回游魂', C.soulGua(_soulKeys.filter(function (k) { return C.PALACE[k].variant === 6; })[0].split('').map(Number)), '游魂');
eq('soulGua 对归魂卦返回归魂', C.soulGua(_soulKeys.filter(function (k) { return C.PALACE[k].variant === 7; })[0].split('').map(Number)), '归魂');
eq('chongGua 对 64 卦均为布尔', ALL64.every(b => typeof C.chongGua(b) === 'boolean'), true);
eq('heGua 对 64 卦均为布尔', ALL64.every(b => typeof C.heGua(b) === 'boolean'), true);

// ---------- 七、带内卦/外卦拆分的辅助（变异与等价性质共用） ----------
const PAIRS3 = [[0, 3], [1, 4], [2, 5]];
function relOnPairs(bits6, pairs, rel) {
  const lo = C.trigOfBits(bits6.slice(0, 3)), up = C.trigOfBits(bits6.slice(3));
  const z = C.TRIG[lo].najia.slice(0, 3).concat(C.TRIG[up].najia.slice(3)).map(c => C.ZHI.indexOf(c));
  return pairs.every(p => rel(z[p[0]], z[p[1]]));
}

// ---------- 八、变异自检：断言是否真的在约束语义 ----------
// 独立计数（不污染 pass/fail），只数「金标准失配条数」
function stdMismatches() {
  let n = 0;
  Object.keys(BA_GONG).forEach(function (p) {
    const got = guaOfPalace(p);
    for (let i = 0; i < 8; i++) if (got[i] !== BA_GONG[p][i]) n++;
  });
  const s = { 六冲: [], 六合: [], 游魂: [], 归魂: [] };
  ALL64.forEach(function (b) {
    const nm = C.hexName(b);
    if (C.chongGua(b)) s.六冲.push(nm);
    if (C.heGua(b)) s.六合.push(nm);
    const sl = C.soulGua(b);
    if (sl === '游魂') s.游魂.push(nm);
    if (sl === '归魂') s.归魂.push(nm);
  });
  if (JSON.stringify(ordered(s.六冲)) !== JSON.stringify(ordered(CHONG_GUA))) n++;
  if (JSON.stringify(ordered(s.六合)) !== JSON.stringify(ordered(HE_GUA))) n++;
  if (JSON.stringify(ordered(s.游魂)) !== JSON.stringify(ordered(YOU_HUN))) n++;
  if (JSON.stringify(ordered(s.归魂)) !== JSON.stringify(ordered(GUI_HUN))) n++;
  return n;
}
const base = stdMismatches();
eq('变异基线：金标准无失配', base, 0);
const orig = { chongGua: C.chongGua, heGua: C.heGua, soulGua: C.soulGua };
// 注：刻意不收「只查其中两对」这类变异 —— 本纳甲体系下它与「三对皆冲/合」等价
//    （实证见第九节），改不动输出即非有效变异，收进来只会产生假警报。
const MUTS = [
  ['chongGua 恒真', () => { C.chongGua = () => true; }],
  ['chongGua 恒假', () => { C.chongGua = () => false; }],
  ['heGua 恒真', () => { C.heGua = () => true; }],
  ['heGua 恒假', () => { C.heGua = () => false; }],
  ['soulGua 恒 null', () => { C.soulGua = () => null; }],
  ['soulGua 全体判游魂', () => { C.soulGua = () => '游魂'; }],
  ['六冲改用六合关系（义项错位）', () => { C.chongGua = (b) => relOnPairs(b, PAIRS3, C.liuhe); }],
  ['六合改用六冲关系（义项错位）', () => { C.heGua = (b) => relOnPairs(b, PAIRS3, C.chong); }],
  ['游魂与归魂互换', () => { C.soulGua = (b) => { const p = C.PALACE[b.join('')]; if (!p) return null; return p.variant === 6 ? '归魂' : p.variant === 7 ? '游魂' : null; }; }],
  ['变爻次序整体错位一格（variant 6/7 → 5/6）', () => { C.soulGua = (b) => { const p = C.PALACE[b.join('')]; if (!p) return null; return p.variant === 5 ? '游魂' : p.variant === 6 ? '归魂' : null; }; }]
];
MUTS.forEach(function (m) {
  C.chongGua = orig.chongGua; C.heGua = orig.heGua; C.soulGua = orig.soulGua;
  m[1]();
  const n = stdMismatches();
  eq('变异被检出：' + m[0], n > 0, true);
  if (n === 0) console.log('   ※ 该变异未被任何金标准断言捕获');
});
C.chongGua = orig.chongGua; C.heGua = orig.heGua; C.soulGua = orig.soulGua;
eq('变异后已还原实现', stdMismatches(), 0);

// ---------- 九、已实测的等价性质（解释第八节为何不收「只查一对」类变异） ----------// 本纳甲体系下，内卦与外卦的纳支对应是刚性的：初-四一旦相冲/相合，二-五、三-六自动成立。
// 故「三对皆冲」与「仅查初四」在 64 卦空间上给出同一集合。这不是巧合，而是纳支表结构的推论；
// 锁定它，是为了将来若有人改动纳支表而破坏此性质时能收到提示（届时引擎内注释需同步更新）。
const onlyFirst = (rel) => ALL64.filter(b => relOnPairs(b, [[0, 3]], rel)).map(b => C.hexName(b));
eq('等价性质：仅查初四 ≡ 三对皆冲', ordered(onlyFirst(C.chong)), ordered(CHONG_GUA));
eq('等价性质：仅查初四 ≡ 三对皆合', ordered(onlyFirst(C.liuhe)), ordered(HE_GUA));
eq('等价性质：仅查初四亦无冲合交叠', inter(onlyFirst(C.chong), onlyFirst(C.liuhe)), []);

// ---------- 十、变卦的卦型必须按变卦自己的卦画算，不许继承本卦 ----------
// 这一节守的是 app.js hexTag 的调用口径（2026-12-04 修的那处 bug）：
//
//   app.js 旧版 hexTag(p) 收的是整张盘，而盘上 isLiuChong / isLiuHe / soul
//   （paipan.js:183）全部由**本卦** benBits 算出，压根没有变卦的份。
//   两处调用（panClassicRows / renderPan 的古籍版式头）都把同一个 p 也传给了
//   变卦那一段，于是变卦一律照抄本卦标记。王哥报的「兑为泽(六冲) 之 水雷屯(六冲)」
//   就是这么来的——水雷屯坎宫二世，三对皆不冲不合，凭空多个「六冲」。
//   穷举 64 卦 × 64 种动爻组合共 4096 盘，被旧口径写错的有 2904 盘。
//
// 引擎三函数本来是对的（只吃 bits6），所以这里不需要改引擎，只需把「按各自的
// 卦画算」这个口径钉死，防将来有人图省事又拿整张盘进去。下方那行 tagByPan()
// 就是旧的错误写法，连同它一起锁住——它必须与本卦标记不同，才证明这不是空转。
function tagOfBits(bits6) {
  const t = [];
  if (C.chongGua(bits6)) t.push('六冲');
  if (C.heGua(bits6)) t.push('六合');
  const s = C.soulGua(bits6);
  if (s) t.push(s);
  return t.join('·');
}
// 旧写法：拿本卦的三个字段当变卦的（错的，留着当反例）
function tagByPan(p) {
  const t = [];
  if (p.isLiuChong) t.push('六冲');
  if (p.isLiuHe) t.push('六合');
  if (p.soul === '游魂' || p.soul === '归魂') t.push(p.soul);
  return t.join('·');
}

const now = new Date(2026, 10, 30, 8, 30);
let bijiaoRan = 0, bijiaoWrongOld = 0;
const wrongSamples = [];
ALL64.forEach(function (b) {
  for (let mask = 0; mask < 64; mask++) {
    const toss = b.map(function (bit, i) {
      const moving = (mask >> i) & 1;
      if (!moving) return bit === 1 ? 1 : 0;
      return bit === 1 ? 9 : 6;
    });
    const p = C.paipan(toss, now);
    if (!p.hasBian) continue;          // 静卦无变卦，本节不适用
    bijiaoRan++;
    const right = tagOfBits(p.bianBits);   // 按变卦自己的卦画
    const wrong = tagByPan(p);             // 照抄本卦（旧 bug）
    if (wrong !== right) {
      bijiaoWrongOld++;
      if (wrongSamples.length < 5) {
        wrongSamples.push(C.hexName(p.benBits) + ' 之 ' + p.bianName +
          '　错误写法给「' + (wrong || '无') + '」，应为「' + (right || '无') + '」');
      }
    }
  }
});
// 断言一：穷举空间里，错的写法确实大面积出错（说明这个断言不是在空转）
eq('变卦卦型：旧写法（照抄本卦）在穷举空间里大面积出错', bijiaoWrongOld > 1000, true);
// 断言二：正确写法下，变卦标记完全由变卦自己的卦画决定
const bianCheck = ALL64.map(function (b) {
  const toss = b.map(function (bit, i) { return i === 0 ? (bit === 1 ? 9 : 6) : (bit === 1 ? 1 : 0); });
  const p = C.paipan(toss, now);
  if (!p.hasBian) return null;
  return tagOfBits(p.bianBits) === tagOfBits(C.paipan(p.bianBits.map(x => x ? 1 : 0), now).benBits) ? 'ok' : 'bad';
}).filter(Boolean);
eq('变卦卦型：按自身卦画算 ≡ 把变卦当本卦重排再算', bianCheck.every(x => x === 'ok'), true);

/* ---------- 十之二、直接验 app.js 里真正的 hexTag ----------
 * 上一节验的是「引擎该怎么用」，但 bug 出在 app.js 的调用口径上。
 * 真守住它必须拿 app.js 里的那个函数本体来跑，否则引擎再对也没用。
 *
 * 做法：按源码抽函数（不 eval 整个 app.js——那需要 DOM）。
 * 同时扫源码，两处调用必须分别传 benBits / bianBits，不许再传整张盘 p。
 */
const APPSRC = fs.readFileSync(__dirname + '/public/app.js', 'utf8');

function extractFn(src, name) {
  const start = src.indexOf('function ' + name + '(bits6)');
  if (start < 0) return null;
  let depth = 0, i = src.indexOf('{', start);
  const from = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) break; }
  }
  return src.slice(start, i + 1);
}
const fnSrc = extractFn(APPSRC, 'hexTag');
eq('app.js 里能找到 hexTag 函数本体', !!fnSrc, true);
if (fnSrc) {
  // 造一个最小 LY：hexTag 只用到 chongGua / heGua / soulGua
  const fakeLY = { chongGua: C.chongGua, heGua: C.heGua, soulGua: C.soulGua };
  const realHexTag = new Function('LY', fnSrc + '\nreturn hexTag;')(fakeLY);

  // 语法定型：签名必须是 (bits6)，不许再收整张盘
  eq('hexTag 的入参是卦画 bits6（不再收整张盘）', /function\s+hexTag\s*\(\s*bits6\s*\)/.test(fnSrc), true);

  // 王哥报的那一盘：兑为泽 之 水雷屯
  const haha = C.paipan([1, 9, 0, 9, 1, 0], now);
  eq('真 hexTag：本卦兑为泽 → (六冲)', realHexTag(haha.benBits), '(六冲)');
  eq('真 hexTag：变卦水雷屯 → 空（不冲不合不游魂）', realHexTag(haha.bianBits), '');

  // 静卦传 null / 长度不符 → 空串，不能抛
  eq('真 hexTag：传 null 返回空串', realHexTag(null), '');
  eq('真 hexTag：传长度 5 返回空串', realHexTag([1, 0, 0, 1, 0]), '');

  // 穷举核对：真函数的输出必须与「直接按 bits6 算」逐字相同
  let diffCount = 0;
  ALL64.forEach(function (b) {
    const want = tagOfBits(b) ? '(' + tagOfBits(b) + ')' : '';
    if (realHexTag(b) !== want) diffCount++;
  });
  eq('真 hexTag：64 卦逐一与引擎口径一致', diffCount, 0);
}

/* 调用点扫描：变卦那一段必须传 bianBits。
 * 旧 bug 的形态是 hexTag(p) / hexTag(pan)——把整张盘传进去，
 * 那写法会静默通过类型检查却永远给出本卦的标记，只能靠源码扫描拦。
 *
 * 扫之前先剥注释：函数上方的说明里写着「旧版签名是 hexTag(p)」，
 * 不剥会把注释里的反例当成真调用（第一次跑就这么误报了 1 条）。 */
const APPSRC_CODE = APPSRC
  .replace(/\/\*[\s\S]*?\*\//g, '')     // 块注释
  .replace(/^\s*\/\/.*$/gm, '');       // 行注释
const badCall = /hexTag\s*\(\s*(p|pan|null)\s*\)/g;
const badHits = (APPSRC_CODE.match(badCall) || []).length;
eq('app.js 里没有把整张盘传给 hexTag 的调用', badHits, 0);
const goodCalls = (APPSRC_CODE.match(/hexTag\s*\(\s*(p|pan)\.(benBits|bianBits)\s*\)/g) || []).length;
eq('app.js 里 hexTag 调用分别传 benBits / bianBits（两处版式 × 各两段＝4 次）', goodCalls, 4);

// ---------- 汇总 ----------
console.log('卦型判定回归：通过 ' + pass + '　失败 ' + fail + '（含变异自检 ' + MUTS.length + ' 项）');
if (fail) { console.log('RESULT: FAIL'); process.exit(1); }
console.log('RESULT: PASS —— 八宫卦次、六冲/六合/游魂/归魂四表与传世通行表吻合');
