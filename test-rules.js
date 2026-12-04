/* ============================================================
 * 断卦规则链单测 (test-rules.js)
 * M3 验收：每条规则 ≥2 用例（命中/不命中）；
 *          暗动判定有旺衰前序依赖（闭环证明）；
 *          analyze 无 score 残留；trend 由规则汇聚表驱动。
 * 运行：npm test（node test-core.js && node test-rules.js）
 * ============================================================ */
const C = require('./core.js');
const fs = require('fs');
let pass = 0, fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; } else { fail++; console.log('FAIL', name, 'got=', JSON.stringify(got), 'want=', JSON.stringify(want)); }
}

// ---------- 工具：合成爻/四柱 ----------
function mkLine(o) {
  return Object.assign({ pos: 0, zhi: '巳', zhiIdx: 5, wx: '火', lq: '官鬼', moving: false, bian: null, isFu: false }, o);
}
function mkPil(o) {
  return Object.assign({ yearGZ: '', monthGZ: '', monthZhi: 5, monthGan: 0, dayGZ: '', dayGan: 0, dayZhi: 11, hourGZ: '', kong: [], kongStr: '' }, o);
}

// ---------- 1. 旺相休囚死 ----------
eq('旺（临令）', C.wangXiangXiuQiuSi('水', 0), '旺');   // 子月水
eq('相（令生）', C.wangXiangXiuQiuSi('木', 0), '相');   // 子月木，水生木
eq('休（生令）', C.wangXiangXiuQiuSi('金', 0), '休');   // 子月金，金生水
eq('囚（克令）', C.wangXiangXiuQiuSi('土', 0), '囚');   // 子月土，土克水
eq('死（令克）', C.wangXiangXiuQiuSi('火', 0), '死');   // 子月火，水克火
eq('午月火旺', C.wangXiangXiuQiuSi('火', 6), '旺');

// ---------- 2. 暗动闭环（M3 核心）：同为静爻被日冲，旺衰定暗动/日破 ----------
// 巳火静爻，日亥冲巳
const L1 = mkLine({ zhi: '巳', zhiIdx: 5, wx: '火' });
// 巳月（火当令旺）→ 暗动
const ad = C.ruleDayChong(L1, mkPil({ monthZhi: 5, dayZhi: 11 }), '旺', '官鬼');
eq('旺相静爻被日冲=暗动', ad.kind, 'andong');
eq('暗动判定文本含「暗动」', ad.judgments[0].text.indexOf('暗动') >= 0, true);
// 亥月（火死）→ 日破
const rp = C.ruleDayChong(L1, mkPil({ monthZhi: 11, dayZhi: 11 }), '死', '官鬼');
eq('休囚静爻被日冲=日破', rp.kind, 'ripo');
// 闭环证明：grade 变化翻转结论（同一爻同一日辰）
eq('闭环：旺衰翻转结论', ad.kind !== rp.kind, true);
// 动爻被日冲 → 冲散（不论旺衰；未值旬空）
const cs = C.ruleDayChong(mkLine({ zhi: '巳', zhiIdx: 5, wx: '火', moving: true }), mkPil({ monthZhi: 5, dayZhi: 11 }), '旺', '官鬼');
eq('动爻被日冲=冲散', cs.kind, 'chongsan');
// 动爻逢冲且值旬空 → 冲空则实（中-2，2026-11-03 补）：
// 与 ruleXunKong「动不为空」同向，一次断卦不再输出互斥结论。
// 旧版此场景恒判冲散（test-rules.js:44-46 曾把它锁死，且构造无旬空、覆盖不到该分支）。
const csKong = C.ruleDayChong(mkLine({ zhi: '巳', zhiIdx: 5, wx: '火', moving: true }), mkPil({ monthZhi: 5, dayZhi: 11, kong: [5], kongStr: '甲寅' }), '旺', '官鬼');
eq('动爻逢冲且旬空=冲实', csKong.kind, 'chongshi');
eq('冲实文本含「冲空则实」', csKong.judgments[0].text.indexOf('冲空则实') >= 0, true);
// 闭环：同爻同日辰，空与不空翻转结论
eq('闭环：旬空翻转冲散为冲实', cs.kind !== csKong.kind, true);
// 不被冲 → 无判定
const nc = C.ruleDayChong(L1, mkPil({ monthZhi: 5, dayZhi: 0 }), '旺', '官鬼');
eq('不被日冲无判定', nc.kind, null);

// P1-1：lineStates 必须与 ruleDayChong 同口径（2026-11-09）。
// 三爻申金动而值旬空（申酉空）、日辰寅冲申：ruleDayChong 判「冲实」；
// lineStates 旧版只按 moving 判「冲散」，同一张盘的两节提示词互相矛盾。
const panChongKong = C.paipan([0, 0, 9, 0, 0, 0], new Date(2026, 0, 4, 12, 0));
eq('lineStates 动空逢日冲=冲实', C.lineStates(panChongKong)[2].text.indexOf('日冲·冲实') >= 0, true);
eq('lineStates 动空逢日冲不再写冲散', C.lineStates(panChongKong)[2].text.indexOf('冲散') < 0, true);

// ---------- 3. 月破真假 ----------
// 午火爻，子月冲午；火死于冬 → 真破（无日生扶）
const zp = C.ruleYuePo(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ monthZhi: 0, dayZhi: 0 }), '死', false, '官鬼');
eq('休囚无救=真月破', zp.zhen, true);
// 同爻得日辰生扶 → 假破
const jp = C.ruleYuePo(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ monthZhi: 0, dayZhi: 2 }), '死', true, '官鬼');
eq('得日生扶=假破', jp.zhen, false);
// 非冲 → 无
const np = C.ruleYuePo(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ monthZhi: 1, dayZhi: 2 }), '死', false, '官鬼');
eq('非月破', np.isPo, false);

// ---------- 4. 旬空与真空 ----------
// 旬空+月破 → 真空
const zk = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ monthZhi: 0, dayZhi: 0, kong: [6, 7], kongStr: '午未' }), true, false, '死', '官鬼');
eq('旬空+月破=真空', zk.zhen, true);
// 动不为空
const dk = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火', moving: true }), mkPil({ kong: [6, 7], kongStr: '午未' }), false, true, '旺', '官鬼');
eq('动不为空', dk.judgments[0].rule, '动不为空');
// 不空 → 无判定
const bk = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ kong: [] }), false, false, '旺', '官鬼');
eq('不空无判定', bk.isKong, false);

// 真空以「安静」为前提（《卜筮正宗·旬空论第十》：动爻永不真空）——两条真空分支逐条覆盖
// (a) 休囚无日扶 + 旬空：静者真空，动者「动不为空」
const kWeakStatic = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ kong: [6, 7], kongStr: '午未' }), false, false, '囚', '官鬼');
eq('休囚无扶+空+静 = 真空', kWeakStatic.zhen, true);
const kWeakMoving = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火', moving: true }), mkPil({ kong: [6, 7], kongStr: '午未' }), false, false, '囚', '官鬼');
eq('休囚无扶+空+动 ≠ 真空', kWeakMoving.zhen, false);
eq('休囚无扶+空+动 → 动不为空', kWeakMoving.judgments[0].rule, '动不为空');
// (b) 旬空 + 月破：静者真空，动者亦不为真空（「静逢月破值此旬空者」）
const kPoStatic = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火' }), mkPil({ kong: [6, 7], kongStr: '午未' }), true, true, '旺', '官鬼');
eq('空+月破+静 = 真空', kPoStatic.zhen, true);
const kPoMoving = C.ruleXunKong(mkLine({ zhi: '午', zhiIdx: 6, wx: '火', moving: true }), mkPil({ kong: [6, 7], kongStr: '午未' }), true, false, '囚', '官鬼');
eq('空+月破+动 ≠ 真空', kPoMoving.zhen, false);
eq('空+月破+动 → 动不为空', kPoMoving.judgments[0].rule, '动不为空');
// 文案自洽：真空必称「安静」，动不为空必称「发动」（防改判定时漏改文案）
eq('真空文案称「安静」', kWeakStatic.judgments[0].text.indexOf('安静') >= 0, true);
eq('动不为空文案称「发动」', kWeakMoving.judgments[0].text.indexOf('发动') >= 0, true);
eq('动不为空仍计入旬空', kWeakMoving.isKong, true);

// ---------- 5. 进神退神 ----------
const jin = C.ruleDongBian(mkLine({ zhi: '寅', zhiIdx: 2, wx: '木', moving: true, bian: { zhi: '卯', wx: '木', lq: '兄弟' } }), '兄弟');
eq('寅化卯=进神', jin.judgments.some(function (j) { return j.rule === '化进神'; }), true);
const tui = C.ruleDongBian(mkLine({ zhi: '卯', zhiIdx: 3, wx: '木', moving: true, bian: { zhi: '寅', wx: '木', lq: '兄弟' } }), '兄弟');
eq('卯化寅=退神', tui.judgments.some(function (j) { return j.rule === '化退神'; }), true);
const hsh = C.ruleDongBian(mkLine({ zhi: '子', zhiIdx: 0, wx: '水', moving: true, bian: { zhi: '酉', wx: '金', lq: '父母' } }), '妻财');
eq('变爻生本爻=回头生', hsh.judgments.some(function (j) { return j.rule === '化回头生'; }), true);
const hkk = C.ruleDongBian(mkLine({ zhi: '子', zhiIdx: 0, wx: '水', moving: true, bian: { zhi: '未', wx: '土', lq: '官鬼' } }), '妻财');
eq('变爻克本爻=回头克', hkk.judgments.some(function (j) { return j.rule === '化回头克'; }), true);
// 子化亥：同五行，亥在子前（逆）→ 退神
const bh = C.ruleDongBian(mkLine({ zhi: '子', zhiIdx: 0, wx: '水', moving: true, bian: { zhi: '亥', wx: '水', lq: '兄弟' } }), '妻财');
eq('子化亥=非进神', bh.judgments.some(function (j) { return j.rule === '化进神'; }), false);
eq('子化亥=退神', bh.judgments.some(function (j) { return j.rule === '化退神'; }), true);
// 化耗：本爻克变爻（木克土）。旧版 ruleDongBian 独缺此分支——
// 用神木化土一类动变整条无判定输出（analyze 失声），本轮补齐。
const hh = C.ruleDongBian(mkLine({ zhi: '寅', zhiIdx: 2, wx: '木', moving: true, bian: { zhi: '未', wx: '土', lq: '妻财' } }), '兄弟');
eq('本爻克变爻=化耗气', hh.judgments.some(function (j) { return j.rule === '化耗气'; }), true);
eq('化耗 kind', hh.kind, '化耗');
// 五值完备性：动变关系必居「比和／得生／受克／泄／耗」之一，任一组合都不得失声
const FIVE_REL = [
  ['丑', '土', '未', '土', '化比和'],   // 比和（土化土；丑未相冲故另附化回头冲，属正常）
  ['寅', '木', '子', '水', '化回头生'], // 得生（水生木）
  ['寅', '木', '申', '金', '化回头克'], // 受克（金克木）
  ['寅', '木', '午', '火', '化泄气'],   // 泄（木生火）
  ['寅', '木', '未', '土', '化耗气']    // 耗（木克土）★ 本轮新增
];
FIVE_REL.forEach(function (c) {
  const r = C.ruleDongBian(mkLine({
    zhi: c[0], zhiIdx: C.ZHI.indexOf(c[0]), wx: c[1], moving: true,
    bian: { zhi: c[2], wx: c[3], lq: '妻财' }
  }), '兄弟');
  eq('动变五值完备（' + c[1] + '→' + c[3] + '）', r.judgments.some(function (j) { return j.rule === c[4]; }), true);
  eq('动变五值必有 kind（' + c[1] + '→' + c[3] + '）', r.kind !== null, true);
});

// ---------- 6. 贲卦修复回归（差分发现的真实 bug） ----------
eq('下离上艮=山火贲', C.hexName([1, 0, 1, 0, 0, 1]), '山火贲');
eq('下艮上离=火山旅', C.hexName([0, 0, 1, 1, 0, 1]), '火山旅');
// 64 卦名无重复
const allNames = Object.values(C.HEXNAMES);
eq('64卦名唯一', new Set(allNames).size, 64);

// ---------- 7. 三合局 ----------
// 构造三动爻申子辰：用 paipan 真实排盘——乾为天（子寅辰午申戌）取 1,9,1,1,9,1? 
// 直接找一卦：需 卦宫坎…简单起见合成 pan 交给 ruleSanHe
const fakePan = {
  lines: [
    mkLine({ zhi: '申', zhiIdx: 8, moving: true }),
    mkLine({ zhi: '子', zhiIdx: 0, moving: true, pos: 1 }),
    mkLine({ zhi: '辰', zhiIdx: 4, moving: true, pos: 2 }),
    mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
  ]
};
const sh = C.ruleSanHe(fakePan, '官鬼');
eq('申子辰三合水局', sh.length === 1 && sh[0].text.indexOf('三合水局') >= 0, true);
const shNo = C.ruleSanHe({ lines: fakePan.lines.map(function (l) { return Object.assign({}, l, { moving: false }); }) }, '官鬼');
eq('无动爻不成局', shNo.length, 0);

// ---------- 8. analyze 全链：无 score、trend 合法 ----------
// 乾为天 六爻全动（用神官鬼=午火四爻）：2026-06-15（甲午月? 实算）
const panA = C.paipan([9, 9, 9, 9, 9, 9], new Date(2026, 5, 15, 10, 0));
const resA = C.analyze(panA, '官鬼');
eq('analyze 无 score 键', Object.keys(resA).indexOf('score') < 0, true);
eq('trend 合法值', ['吉', '凶', '平', '待审'].indexOf(resA.trend) >= 0, true);
eq('judgments 非空', resA.judgments.length > 0, true);
eq('yongshen 结构完整', !!(resA.yongshen && resA.yongshen.wang && resA.yongshen.source), true);
// 伏神路径：坤为地（六亲全? 坤宫土：未巳卯丑亥酉 → 兄弟子孙妻财… 六亲可能全）找缺用神的卦：
// 天风姤（乾宫）：丑亥酉未巳卯 → 乾宫金：丑土父母 亥水子孙 酉金兄弟 未土父母 巳火官鬼 卯木妻财 → 全；需找缺卦
// 泽火革（坎宫水）：卯木子孙 丑土官鬼 亥水兄弟 亥水兄弟 酉金父母 未土官鬼 → 缺妻财（火）
const panFu = C.paipan([1, 0, 1, 1, 1, 0], new Date(2026, 8, 24, 9, 0)); // 泽火革
const resFu = C.analyze(panFu, '妻财');
eq('用神不上卦取伏神', resFu.yongshen.source, '伏神');
eq('伏神判定含飞神', resFu.judgments.some(function (j) { return j.tag === '伏神'; }), true);
// 无用神路径：真实排盘不可达——八宫首卦六亲必全，故伏神恒存在
// （实测：64 卦 × 5 六亲 = 320 组合，primary/source 为空者 0 例），
// 故此处构造「本卦无妻财、且去掉其伏神」的盘来验证该分支。
const panNone = C.paipan([1, 0, 1, 1, 1, 0], new Date(2026, 8, 24, 9, 0)); // 泽火革（妻财伏于三爻）
panNone.lines.forEach(function (l) { if (l.fu && l.fu.lq === '妻财') l.fu = null; });
const yNone = C.pickYongshen(panNone, '妻财');
eq('无伏无现 → primary 为 null', yNone.primary, null);
eq('无伏无现 → source 为 null', yNone.source, null);
const resNone = C.analyze(panNone, '妻财');
eq('无用神 → yongshen 为 null', resNone.yongshen, null);
eq('无用神 → trend 待审', resNone.trend, '待审');
// 对照：同一卦保留伏神时必有用神（证上一步是构造而非卦本身无解）
eq('保留伏神时有解（对照）', C.analyze(panFu, '妻财').yongshen.source, '伏神');
// 真实排盘的六亲用神必可取得（八宫首卦六亲必全，故伏神恒存）
const unreachable = (function () {
  let bad = 0;
  const targets = ['妻财', '官鬼', '父母', '子孙', '兄弟'];
  for (let m = 0; m < 64; m++) {
    const arr = []; for (let i = 0; i < 6; i++) arr.push((m >> i) & 1);
    const p = C.paipan(arr, new Date(2026, 8, 24, 9, 0));
    targets.forEach(function (t) { const y = C.pickYongshen(p, t); if (!y || !y.primary) bad++; });
  }
  return bad;
})();
eq('64 卦 × 5 用神全部取得到（无用神分支现实不可达）', unreachable, 0);

// ---------- 9. 汇聚表 ----------
const agg1 = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: true, zhenYuePo: false, judgments: [{ tag: '旬空', rule: '真空' }] });
eq('真空→凶', agg1.trend, '凶');
const agg2 = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false, judgments: [{ tag: '月建', rule: '临月建' }, { tag: '日辰', rule: '临日辰' }] });
eq('旺+生扶→吉', agg2.trend, '吉');
const agg3 = C.aggregateTrend({ hasYongshen: false, grade: '', daySupports: false, zhenKong: false, zhenYuePo: false, judgments: [] });
eq('无用神→待审', agg3.trend, '待审');
const agg4 = C.aggregateTrend({ hasYongshen: true, grade: '休', daySupports: false, zhenKong: false, zhenYuePo: false, judgments: [] });
eq('无生无克→平', agg4.trend, '平');
// 失令（休囚）虽得日辰生扶，亦不与吉断——旧版「有生扶→吉」兜底分支把 STRONG 门废掉，
// 使「用神泄气于月／克月建 ＋ 日辰生扶」被静默判吉，与《增删卜易》「月建为提纲」相左。
const agg5 = C.aggregateTrend({ hasYongshen: true, grade: '休', daySupports: true, zhenKong: false, zhenYuePo: false,
  judgments: [{ tag: '月建', rule: '泄气于月' }, { tag: '日辰', rule: '日辰生扶' }] });
eq('休（泄气于月）得日生→平', agg5.trend, '平');
eq('泄气于月不入 harms（非伤克）', agg5.harms.length, 0);
eq('泄气于月不入 supports', agg5.supports.indexOf('月建:泄气于月'), -1);
const agg6 = C.aggregateTrend({ hasYongshen: true, grade: '囚', daySupports: true, zhenKong: false, zhenYuePo: false,
  judgments: [{ tag: '月建', rule: '克月建' }, { tag: '日辰', rule: '日辰生扶' }] });
eq('囚（克月建）得日生→平', agg6.trend, '平');
// 对照：旺相得生扶仍判吉（STRONG 门真正生效，而非被兜底分支架空）
const agg7 = C.aggregateTrend({ hasYongshen: true, grade: '相', daySupports: true, zhenKong: false, zhenYuePo: false,
  judgments: [{ tag: '月建', rule: '月建生扶' }, { tag: '日辰', rule: '日辰生扶' }] });
eq('相（月建生扶）得日生→吉', agg7.trend, '吉');

// ---------- 10. 源码级验收：analyze.js 代码中无 score 残留（剔除字符串与注释后扫描） ----------
// 注意顺序：先剥字符串再剥注释。否则 'https://x' 里的 // 会被当行注释，把后半行代码一并吃掉。
const src = fs.readFileSync(__dirname + '/public/core/analyze.js', 'utf8')
  .replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g, '""') // 字符串字面量
  .replace(/\/\*[\s\S]*?\*\//g, '')               // 块注释
  .replace(/\/\/.*$/gm, '');                      // 行注释
eq('analyze.js 代码无 score 字样', (src.match(/\bscore\b/g) || []).length, 0);
eq('剥离后仍保留代码主体（非空且含函数声明）', src.indexOf('function ') >= 0, true);

// ---------- 11. 夜子时流派（M2） ----------
const late = new Date(2026, 8, 24, 23, 30);
C.nightZiMode = 'day';
const pDay = C.fourPillars(late);
eq('默认夜子时归当日', pDay.dayGZ, C.fourPillars(new Date(2026, 8, 24, 12, 0)).dayGZ);
eq('默认时支为子', pDay.hourZhi, 0);
// 夜子时正法：时干按【次日】日干五鼠遁（辛丑日 23:30 → 次日壬寅遁 → 庚子时；najia/lunar-javascript 实证一致）
eq('夜子时时干按次日日干遁', pDay.hourGZ, '庚子');
eq('早子时时干按当日日干遁', C.fourPillars(new Date(2026, 8, 24, 0, 30)).hourGZ, '戊子');
eq('亥时不受夜子时影响', C.fourPillars(new Date(2026, 8, 24, 22, 30)).hourGZ, '己亥');
C.nightZiMode = 'next';
const pNext = C.fourPillars(late);
eq('夜子时归次日（day-advances 流派）', pNext.dayGZ, C.fourPillars(new Date(2026, 8, 25, 12, 0)).dayGZ);
eq('夜子标记', pNext.nightZi, true);
eq('换日说时柱', pNext.hourGZ, '庚子');
C.nightZiMode = 'day'; // 还原默认

// ---------- 11·五、ruleShi 伏神伏世下（不误报用神持世） ----------
(function () {
  // 乾坤 nid：乾为天（世在六爻/上九）。构造伏神虚拟爻：伏于世爻之下
  const pan = C.paipan([1, 1, 1, 1, 1, 1], new Date(2026, 8, 24, 10, 0)); // 乾为天，静卦
  const S = pan.lines[pan.shi];
  const fuVirtual = mkLine({ pos: pan.shi, isFu: true, wx: '火', zhi: '巳', zhiIdx: 5, lq: '子孙' });
  const rs = C.ruleShi(pan, fuVirtual, '子孙');
  eq('伏神伏世下：不误报用神持世', rs.some(function (j) { return j.rule === '用神持世'; }), false);
  eq('伏神伏世下：出「用神伏世下」判定', rs.some(function (j) { return j.rule === '用神伏世下'; }), true);
  // 对照：非伏神本爻持世 → 正常报持世
  const rs2 = C.ruleShi(pan, Object.assign({}, S, { isFu: false }), '父母');
  eq('本爻持世正常报持世', rs2.some(function (j) { return j.rule === '用神持世'; }), true);
})();

// ---------- 11·六、伏神 pos 传递（ruleShi「用神伏世下」的隐式依赖） ----------
// ruleShi 用 L.pos === pan.shi 区分「用神持世」与「用神伏世下」，该判定隐式依赖
// pickYongshen 取伏神时保留飞神位的 pos（makeFu 用 Object.assign 复制 fl，pos 随之带出）。
// 若日后有人改 makeFu 丢掉 pos，此处会静默误报「用神持世」——故直接钉住这一传递。
(function () {
  let fuCases = 0, posBad = 0;
  for (let m = 0; m < 64; m++) {
    const arr = []; for (let i = 0; i < 6; i++) arr.push((m >> i) & 1);
    const p = C.paipan(arr, new Date(2026, 8, 24, 10, 0));
    ['妻财', '官鬼', '父母', '子孙', '兄弟'].forEach(function (t) {
      const y = C.pickYongshen(p, t);
      if (!y || y.source !== '伏神') return;
      fuCases++;
      const host = p.lines[y.primary.pos]; // pos 应为飞神位
      if (!host || !host.fu || host.fu.lq !== t) posBad++;
    });
  }
  eq('伏神用例样本数 > 0', fuCases > 0, true);
  eq('伏神 pos 恒承自飞神位（' + fuCases + ' 例）', posBad, 0);
})();

// ---------- 11·六、用神两现取舍（发动者 → 临世应者 → 旺者 → 初现） ----------
(function () {
  // 合成卦：六爻皆静，月令子（水旺）
  function mkPan(lines, monthZhi) {
    return { lines: lines, shi: 0, ying: 3, pillars: { monthZhi: monthZhi } };
  }
  const l = function (o) { return Object.assign(mkLine({ lq: '妻财' }), o); };

  // ① 发动者优先（即使旺衰更差）
  var p1 = mkPan([
    l({ pos: 0, zhi: '午', zhiIdx: 6, wx: '火', moving: false }),
    l({ pos: 3, zhi: '子', zhiIdx: 0, wx: '水', moving: true })
  ], 0);
  eq('两现取发动者', C.pickYongshen(p1, '妻财').primary.pos, 3);

  // ② 皆静：临世应者优先（世在 pos 0）
  var p2 = mkPan([
    l({ pos: 0, zhi: '午', zhiIdx: 6, wx: '火', shi: true }),
    l({ pos: 3, zhi: '子', zhiIdx: 0, wx: '水' })
  ], 0);
  eq('两现取临世应者', C.pickYongshen(p2, '妻财').primary.pos, 0);

  // ③ 皆静且不临世应：取月令旺者（子月水旺 → 取水爻，尽管水爻在后）
  var p3 = mkPan([
    l({ pos: 0, zhi: '午', zhiIdx: 6, wx: '火' }),   // 子月 火死
    l({ pos: 3, zhi: '子', zhiIdx: 0, wx: '水' })    // 子月 水旺
  ], 0);
  var r3 = C.pickYongshen(p3, '妻财');
  eq('两现皆静取月令旺者', r3.primary.pos, 3);
  eq('两现取舍注明旺衰依据', r3.note.indexOf('旺者') >= 0, true);

  // ④ 皆静、不临世应、旺衰相同 → 退化取初现
  var p4 = mkPan([
    l({ pos: 0, zhi: '子', zhiIdx: 0, wx: '水' }),
    l({ pos: 3, zhi: '亥', zhiIdx: 11, wx: '水' })
  ], 0);
  eq('旺衰相同退取初现', C.pickYongshen(p4, '妻财').primary.pos, 0);

  // ⑤ 旺衰翻转即翻转取舍（闭环：同一卦、仅换月令）
  var p5 = mkPan([
    l({ pos: 0, zhi: '午', zhiIdx: 6, wx: '火' }),
    l({ pos: 3, zhi: '子', zhiIdx: 0, wx: '水' })
  ], 6); // 午月：火旺水死
  eq('旺衰翻转则取舍翻转', C.pickYongshen(p5, '妻财').primary.pos, 0);
})();


// 2026 白露 09-07 22:41：22:40 仍属申月（七月节后为酉…白露交节后为酉月）
eq('交节前一分钟属前月', C.ZHI[C.monthZhiIndex(2026, 9, 7, 22, 40)], '申');
eq('交节当刻起属本月', C.ZHI[C.monthZhiIndex(2026, 9, 7, 22, 41)], '酉');
// 立春 2026-02-04 04:02
eq('立春前一分钟属前一年', C.GAN[C.yearGanZhiIndex(2026, 2, 4, 4, 1) % 10] + C.ZHI[C.yearGanZhiIndex(2026, 2, 4, 4, 1) % 12], '乙巳');
eq('立春当刻起属新年', C.GAN[C.yearGanZhiIndex(2026, 2, 4, 4, 2) % 10] + C.ZHI[C.yearGanZhiIndex(2026, 2, 4, 4, 2) % 12], '丙午');

// ---------- 12. relation5 五值完备（月建/日辰兜底漏判的根因修复） ----------
eq('relation5 比和', C.relation5('水', '水'), '比和');
eq('relation5 得生', C.relation5('木', '水'), '得生');
eq('relation5 受克', C.relation5('木', '金'), '受克');
eq('relation5 泄', C.relation5('木', '火'), '泄');
eq('relation5 耗', C.relation5('木', '土'), '耗');
// 五值遍历：任意两行必有确定关系（旧版 else 兜底会把「同五行不同支」吞成克/比和）
(function () {
  const WX = ['金', '木', '水', '火', '土'];
  let uncovered = 0;
  WX.forEach(function (a) { WX.forEach(function (b) { if (!C.relation5(a, b)) uncovered++; }); });
  eq('relation5 全覆盖 25 组合', uncovered, 0);
})();
eq('旧 relationText 与 relation5 同源', C.relationText('木', '土'), '受制');

// ---------- 13. 规则回归：同五行不同支不得落入兜底 ----------
// #1 月建子水 / 用神亥水：旧版穿落 else 误报「用神克月建」，与 grade='旺' 自相矛盾
const Lhai = mkLine({ zhi: '亥', zhiIdx: 11, wx: '水', lq: '子孙' });
const mHai = C.ruleMonth(Lhai, mkPil({ monthZhi: 0 }), '子孙');
eq('月建子水/用神亥水 → 月建同气', mHai.judgments[0].rule, '月建同气');
eq('月建同气 grade 为旺', mHai.grade, '旺');
eq('月建同气不误报克月建', mHai.judgments[0].rule === '克月建', false);
eq('月建同气文本不自相矛盾', mHai.judgments[0].text.indexOf('克月建') < 0, true);

// #2 用神木 / 日辰土：旧版落 else 误判「日辰比和」且 supports=true（污染月破/真空/trend）
const Lmu = mkLine({ zhi: '寅', zhiIdx: 2, wx: '木', lq: '官鬼' });
const dMu = C.ruleDay(Lmu, mkPil({ monthZhi: 2, dayZhi: 4 }), '官鬼'); // 日辰辰土
eq('用神木克日辰土 → 耗于日辰', dMu.judgments[0].rule, '耗于日辰');
eq('耗于日辰不计日辰生扶', dMu.supports, false);
eq('耗于日辰不误报比和', dMu.judgments[0].rule === '日辰比和', false);
// 交叉影响：耗不得救月破 → 真破（同一 pan 只换月令为申，寅申相冲）
const yuepoMu = C.ruleYuePo(Lmu, mkPil({ monthZhi: 8, dayZhi: 4 }), '死', dMu.supports, '官鬼');
eq('耗于日辰不得救月破（真破）', yuepoMu.zhen, true);
// 交叉影响：耗不得救旬空 → 休囚+空+无扶 = 真空
const kongMu = C.ruleXunKong(Object.assign({}, Lmu, { zhiIdx: 2 }), mkPil({ monthZhi: 8, dayZhi: 4, kong: [2], kongStr: '寅卯' }), false, dMu.supports, '死', '官鬼');
eq('休囚耗气又旬空 → 真空', kongMu.zhen, true);
// 对照：日辰子水生用神寅木 → 日辰生扶（原路径不受影响）
eq('日辰生扶路径仍生效', C.ruleDay(Lmu, mkPil({ monthZhi: 2, dayZhi: 0 }), '官鬼').supports, true);
// 对照：日辰寅木临用神 → 临日辰
eq('临日辰路径仍生效', C.ruleDay(Lmu, mkPil({ monthZhi: 2, dayZhi: 2 }), '官鬼').judgments[0].rule, '临日辰');

// #3 月建侧的「耗」（用神克月建）：旧版由 else 兜底，五值恰好穷举故等价，
//     但全仓无一条正面断言——实测禁用该分支后 64 卦×12 月建×5 用神共 768 例输出变化，而全部测试仍全绿。
const Ltu = mkLine({ zhi: '辰', zhiIdx: 4, wx: '土', lq: '妻财' });
const mTu = C.ruleMonth(Ltu, mkPil({ monthZhi: 0 }), '妻财'); // 月建子水，土克水 = 耗
const mTuRule = (mTu.judgments[0] || {}).rule || '';
const mTuText = (mTu.judgments[0] || {}).text || '';
eq('用神土克月子水 → 克月建（耗）', mTuRule, '克月建');
eq('克月建文本含「克月建」', mTuText.indexOf('克月建') >= 0, true);
eq('克月建时 grade 为囚', mTu.grade, '囚');
eq('克月建不误报月建生扶（且非无输出）', mTuRule !== '' && mTuRule !== '月建生扶', true);
// 对照：用神金生月子水 → 泄气于月（与耗相邻，防两分支互相穿落）
const Ljin = mkLine({ zhi: '申', zhiIdx: 8, wx: '金', lq: '妻财' });
const mJin = C.ruleMonth(Ljin, mkPil({ monthZhi: 0 }), '妻财');
eq('用神金生月子水 → 泄气于月', (mJin.judgments[0] || {}).rule, '泄气于月');
eq('泄气于月时 grade 为休', mJin.grade, '休');
// 口径：耗/泄于月建都不算生扶（与「耗于日辰」「泄气于月不入 supports」同口径）
const aggKeYue = C.aggregateTrend({
  hasYongshen: true, grade: '囚', zhenKong: false, zhenYuePo: false, daySupports: false,
  judgments: [{ tag: '月建', rule: '克月建' }]
});
eq('克月建不入 supports', aggKeYue.supports.length, 0);
eq('克月建不入 harms（非四大凶）', aggKeYue.harms.length, 0);
// 结构：ruleMonth 五值 × 12 月建全有输出（无 else 兜底后，漏值必须由此变红）
(function () {
  const WXS = ['金', '木', '水', '火', '土'];
  const ZHI_OF = { 金: ['申', 8], 木: ['寅', 2], 水: ['亥', 11], 火: ['午', 6], 土: ['辰', 4] };
  const RULES = ['临月建', '月建同气', '月建生扶', '月建克伤', '泄气于月', '克月建'];
  let missing = 0, unexpected = 0, noText = 0;
  WXS.forEach(function (wx) {
    for (let mz = 0; mz < 12; mz++) {
      const z = ZHI_OF[wx];
      const r = C.ruleMonth(mkLine({ zhi: z[0], zhiIdx: z[1], wx: wx, lq: '妻财' }), mkPil({ monthZhi: mz }), '妻财');
      if (r.judgments.length !== 1) missing++;
      else if (RULES.indexOf(r.judgments[0].rule) < 0) unexpected++;
      else if (!r.judgments[0].text) noText++;
    }
  });
  eq('ruleMonth 五值×12 月建组合均有且仅有一条断语（60 组合）', missing, 0);
  eq('ruleMonth 不产出名单外规则名', unexpected, 0);
  eq('ruleMonth 断语文本均非空', noText, 0);
})();

// ---------- 14. #3 其余动爻对用神的作用（原判定链缺环） ----------
(function () {
  const pan = {
    lines: [
      mkLine({ pos: 0, zhi: '巳', zhiIdx: 5, wx: '火', lq: '妻财' }),
      // 动爻寅木生用神巳火（原神发动）
      mkLine({ pos: 1, zhi: '寅', zhiIdx: 2, wx: '木', lq: '兄弟', moving: true }),
      // 动爻子水克用神巳火（忌神发动），且化出亥水再克
      mkLine({ pos: 2, zhi: '子', zhiIdx: 0, wx: '水', lq: '父母', moving: true, bian: { lq: '兄弟', zhi: '亥', zhiIdx: 11, wx: '水' } }),
      mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
    ],
    shi: 0, ying: 3, pillars: mkPil({})
  };
  const ms = C.ruleMovingOthers(pan, pan.lines[0], '妻财');
  const rules = ms.map(function (j) { return j.rule; });
  eq('动爻生用（原神发动）', rules.indexOf('动爻生用') >= 0, true);
  eq('动爻克用（忌神发动）', rules.indexOf('动爻克用') >= 0, true);
  eq('变爻克用（后患在变）', rules.indexOf('变爻克用') >= 0, true);
  eq('动爻判定数（2 动爻各 1 + 1 变爻）', ms.length, 3);
  // 用神自身动变不在此判（由 ruleDongBian 管），不重复计数
  const msSelf = C.ruleMovingOthers(pan, pan.lines[2], '父母');
  eq('用神自身动变不重复计入', msSelf.some(function (j) { return j.text.indexOf('三爻') >= 0; }), false);
  // 汇聚表：动爻生用入 supports、动爻克用入 harms
  const agg = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: false, zhenKong: false, zhenYuePo: false, judgments: ms });
  eq('动爻生用计入 supports', agg.supports.indexOf('动爻:动爻生用') >= 0, true);
  eq('动爻克用计入 harms', agg.harms.indexOf('动爻:动爻克用') >= 0, true);
  // analyze 全链：真实排盘（地泽临，二爻官鬼卯木动、用神妻财亥水静）中出现动爻标签
  const cast2 = C.paipan([1, 9, 0, 0, 0, 0], new Date(2026, 8, 24, 10, 0));
  const res2 = C.analyze(cast2, '妻财');
  const yongPos2 = res2.yongshen ? res2.yongshen.line.pos : -1;
  const otherMoving = cast2.lines.some(function (l) { return l.moving && l.pos !== yongPos2; });
  eq('analyze 用例存在他爻发动', otherMoving, true);
  eq('analyze 判定链含动爻标签', res2.judgments.some(function (j) { return j.tag === '动爻'; }), true);
})();

// ---------- 15. #7 三合局纳入变爻（两动爻 + 一变爻） ----------
(function () {
  const panSH = {
    lines: [
      mkLine({ pos: 0, zhi: '申', zhiIdx: 8, moving: true, lq: '兄弟' }),
      mkLine({ pos: 1, zhi: '子', zhiIdx: 0, moving: true, lq: '父母' }),
      mkLine({ pos: 2, zhi: '戌', zhiIdx: 10, moving: true, lq: '官鬼', bian: { lq: '父母', zhi: '辰', zhiIdx: 4, wx: '土' } }),
      mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
    ]
  };
  const s = C.ruleSanHe(panSH, '官鬼');
  eq('两动爻+一变爻成申子辰水局', s.length === 1 && s[0].text.indexOf('三合水局') >= 0, true);
  eq('三合文本标注变爻来源', s[0].text.indexOf('（变爻') >= 0, true);
  eq('三合文本含来源标注', s[0].text.indexOf('（本卦') >= 0, true);
  // 同一爻本变不得双算：单动爻（本申 变辰）只有两支，不成局
  const panSH2 = {
    lines: [
      mkLine({ pos: 0, zhi: '申', zhiIdx: 8, moving: true, lq: '兄弟', bian: { lq: '父母', zhi: '辰', zhiIdx: 4, wx: '土' } }),
      mkLine({ pos: 1 }), mkLine({ pos: 2 }), mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
    ]
  };
  eq('单爻本变两支不成局', C.ruleSanHe(panSH2, '官鬼').length, 0);
  // P1-2（2026-11-09）：上面的 panSH2 没有 pillars，会在 src.length<3 处早退；
  // 真实排盘永远带月建/日辰。坤为地之晋（上爻酉动化巳、四爻丑动化酉）旧版
  // 把上爻的酉与巳同时入局，输出「巳酉丑三合金局」。owner 改按爻位后，
  // 同一动爻的本/变不能再同局。
  const panSH3 = C.paipan([0, 0, 0, 6, 0, 6], new Date(2026, 0, 1, 12, 0));
  const sameLine = C.ruleSanHe(panSH3, '妻财').filter(function (j) {
    const parts = j.text.split('、');
    return parts.some(function (x) { return x.indexOf('本卦上爻') >= 0; }) &&
      parts.some(function (x) { return x.indexOf('（变爻') >= 0; });
  });
  eq('真实盘：同一动爻本变不得同局', sameLine.length, 0);
})();

// ---------- 16. #11/#12 伏神取法与飞伏同气 ----------
(function () {
  // 伏神两现：乾宫首卦父母（辰、戌）两现，其一伏于世下 → 取临世应者
  const mkFuPan = function () {
    return {
      lines: [
        mkLine({ pos: 0, zhi: '子', zhiIdx: 0, wx: '水', lq: '兄弟', fu: { lq: '父母', zhi: '辰', wx: '土', zhiIdx: 4 } }),
        mkLine({ pos: 1, zhi: '寅', zhiIdx: 2, wx: '木', lq: '妻财' }),
        mkLine({ pos: 2, zhi: '辰', zhiIdx: 4, wx: '土', lq: '子孙' }),
        mkLine({ pos: 3, zhi: '午', zhiIdx: 6, wx: '火', lq: '官鬼', fu: { lq: '父母', zhi: '戌', wx: '土', zhiIdx: 10 } }),
        mkLine({ pos: 4, zhi: '申', zhiIdx: 8, wx: '金', lq: '兄弟' }),
        mkLine({ pos: 5, zhi: '戌', zhiIdx: 10, wx: '土', lq: '子孙' })
      ], shi: 0, ying: 3, pillars: mkPil({ monthZhi: 0 })
    };
  };
  const pk = C.pickYongshen(mkFuPan(), '父母');
  eq('伏神两现取临世应者', pk.primary.pos, 0);
  eq('伏神两现说明取法', pk.note.indexOf('临世应') >= 0, true);
  eq('伏神 all 列出全部候选', pk.all.length, 2);
  // 皆不临世应 → 退取在前之爻（伏神同六亲必同五行，旺衰恒同）
  // 注意：ying 必须避开候选位（原 ying=3 会让 pos3 命中「临世应」）
  const pan2 = mkFuPan();
  pan2.ying = 5;
  pan2.lines[0].fu = null;
  pan2.lines[1].fu = { lq: '父母', zhi: '辰', wx: '土', zhiIdx: 4 };
  const pk2 = C.pickYongshen(pan2, '父母');
  eq('伏神皆不临世应退取前爻', pk2.primary.pos, 1);
  eq('退取时说明理由', pk2.note.indexOf('在前之爻') >= 0, true);

  // #12 飞伏同气：飞神与伏神同五行
  const panSame = {
    lines: [
      mkLine({ pos: 0, zhi: '子', zhiIdx: 0, wx: '水', lq: '兄弟', fu: { lq: '子孙', zhi: '亥', wx: '水', zhiIdx: 11 } }),
      mkLine({ pos: 1 }), mkLine({ pos: 2 }), mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
    ], shi: 0, ying: 3, pillars: mkPil({})
  };
  const fuL = Object.assign({}, panSame.lines[0], { isFu: true, wx: '水', zhi: '亥', zhiIdx: 11, lq: '子孙' });
  const rf = C.ruleFu(panSame, fuL, mkPil({}), '子孙');
  eq('飞伏同气单独成条（不再落「无生克」）', rf.some(function (j) { return j.rule === '飞伏同气'; }), true);
  eq('飞伏同气不误报无生克', rf.some(function (j) { return j.rule === '飞伏无关'; }), false);
  eq('飞伏同气计入 supports', C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: false, zhenKong: false, zhenYuePo: false, judgments: rf }).supports.indexOf('伏神:飞伏同气') >= 0, true);
  // 伏克飞：伏神能制飞神（旧版误入「飞伏无关」）
  const panKe = {
    lines: [
      mkLine({ pos: 0, zhi: '子', zhiIdx: 0, wx: '水', lq: '兄弟' }),
      mkLine({ pos: 1 }), mkLine({ pos: 2 }), mkLine({ pos: 3 }), mkLine({ pos: 4 }), mkLine({ pos: 5 })
    ], shi: 0, ying: 3, pillars: mkPil({})
  };
  const fuL2 = Object.assign({}, panKe.lines[0], { isFu: true, wx: '土', zhi: '辰', zhiIdx: 4, lq: '父母' });
  eq('伏克飞单列', C.ruleFu(panKe, fuL2, mkPil({}), '父母').some(function (j) { return j.rule === '伏克飞神'; }), true);
})();

// ---------- 17. 第六轮：三合局纳入汇聚表（依《增删卜易·六合章第十九》） ----------
// 原文：「三合其局者，用神旺则无不为吉……如占功名，合成官局谓之官旺；合成财局，财旺生官；
//        倘合成子孙局者，乃伤用之神也」——「合成子孙局」即「局泄用神」的五行表述，
//        故三合吉凶由「局五行 对 用神五行」的生克定，ruleSanHe 因而需用神（target 恢复启用）。
(function () {
  const L = function (o) { return Object.assign({ pos: 0, zhi: '巳', zhiIdx: 5, wx: '火', lq: '官鬼', moving: false, bian: null, isFu: false }, o); };
  // 三动爻申子辰成水局；用神取四爻妻财，其五行可变，以遍历「局对用神」五态
  const mkPan = function (yWx) {
    return { lines: [
      L({ pos: 0, zhi: '申', zhiIdx: 8, wx: '金', lq: '兄弟', moving: true }),
      L({ pos: 1, zhi: '子', zhiIdx: 0, wx: '水', lq: '父母', moving: true }),
      L({ pos: 2, zhi: '辰', zhiIdx: 4, wx: '土', lq: '官鬼', moving: true }),
      L({ pos: 3, zhi: '卯', zhiIdx: 3, wx: yWx, lq: '妻财' }),
      L({ pos: 4, zhi: '巳', zhiIdx: 5, wx: '火', lq: '兄弟' }),
      L({ pos: 5, zhi: '未', zhiIdx: 7, wx: '土', lq: '父母' })
    ] };
  };
  const rel = function (yWx) { return C.ruleSanHe(mkPan(yWx), '妻财')[0].relation; };
  eq('水局 × 用神水 → 同气', rel('水'), '同气');
  eq('水局 × 用神木 → 生用（水生木）', rel('木'), '生用');
  eq('水局 × 用神火 → 克用（水克火）', rel('火'), '克用');
  eq('水局 × 用神金 → 泄用（用神生局）', rel('金'), '泄用');
  eq('水局 × 用神土 → 耗用（用神克局）', rel('土'), '耗用');
  eq('不传 target 时不判助伤（兼容旧调用，只陈述成局）', C.ruleSanHe(mkPan('木'))[0].relation, '');
  eq('成局事实不受 target 影响（局名与来源仍照出）', C.ruleSanHe(mkPan('木'))[0].text.indexOf('三合水局') >= 0, true);

  const agg = function (relation) {
    return C.aggregateTrend({
      hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false,
      judgments: [{ tag: '三合', rule: '申子辰三合水局', relation: relation }]
    });
  };
  eq('三合生用 → 入 supports', agg('生用').supports.length, 1);
  eq('三合同气 → 入 supports', agg('同气').supports.length, 1);
  eq('三合同气（旺相）→ trend 吉', agg('同气').trend, '吉');
  eq('三合克用 → 入 harms', agg('克用').harms.length, 1);
  eq('三合克用（旺相、无他生扶）→ 不判吉', agg('克用').trend, '平');
  eq('三合泄用 → 不入 supports', agg('泄用').supports.length, 0);
  eq('三合泄用 → 不入 harms（与「泄气于月不入 harms」同口径）', agg('泄用').harms.length, 0);
  eq('三合耗用 → 不入 harms', agg('耗用').harms.length, 0);
  eq('supports 条目带局名与关系', agg('生用').supports[0], '三合:申子辰三合水局（生用）');
  eq('relation 缺省时不入表（只陈述）', agg('').supports.length + agg('').harms.length, 0);
  // 端到端：真实排盘（乾为天六爻全动）应同时体现「火局同气」与「水局克用」两条三合判词
  const resSH = C.analyze(C.paipan([9, 9, 9, 9, 9, 9], new Date(2026, 5, 15, 10, 0)), '官鬼');
  eq('真实卦：三合入 supports', resSH.supports.some(function (s) { return s.indexOf('三合:') === 0; }), true);
  eq('真实卦：三合入 harms', resSH.harms.some(function (h) { return h.indexOf('三合:') === 0; }), true);
})();

// ---------- 18. 第六轮：刑害与世爻关系「不」入汇聚表（依经典定论） ----------
// 《增删卜易·三刑章第二十一》野鹤自述「只以三刑为证而应验，这数十年，我只得到这一卦」，
//   并谓子卯、丑未之刑「多是附和为凶」——刑非凶之主因，只在用神本已虚弱时附和；
//   该语义由「WEAK + harms>0 + 无 supports → 凶」分支天然实现，无需入表。
//   反之若入 harms，会让「旺相用神遇单刑」由吉降平，与「旺者不畏刑」相悖。
// 《黄金策》《增删卜易》「用克世勿作凶看……如占求财，财爻克世者必得；占行人，用神克世者即归；
//   占医药，子孙克世者即愈……若占功名，官鬼克世，非祸即灾」——吉凶随占类翻转，
//   无法映射为单一方向；且其作用对象是世爻（事与己），非用神旺衰，故只作 bullet 陈述。
(function () {
  const agg = function (grade, js) {
    return C.aggregateTrend({ hasYongshen: true, grade: grade, daySupports: true, zhenKong: false, zhenYuePo: false, judgments: js });
  };
  const xh = [
    { tag: '月建', rule: '临月建' }, { tag: '相刑', rule: '寅巳相刑' },
    { tag: '相害', rule: '六害' }, { tag: '世爻', rule: '用神克世' }, { tag: '世爻', rule: '世克用神' }
  ];
  eq('刑害/世爻不入 supports', agg('旺', xh).supports, ['月建:临月建']);
  eq('刑害/世爻不入 harms', agg('旺', xh).harms.length, 0);
  eq('旺相 + 刑害/世爻 → 仍判吉（旺者不畏刑）', agg('旺', xh).trend, '吉');
  // 附和为凶：用神本已虚弱且另有伤克时，凶由伤克定（刑只是附和）
  eq('虚弱 + 伤克（另有刑）→ 凶', agg('死', [{ tag: '月破', rule: '真月破' }, { tag: '相刑', rule: '寅巳相刑' }]).trend, '凶');
  eq('仅刑害、无伤克、旺相 → 不因刑而降吉', agg('相', [{ tag: '月建', rule: '月建生扶' }, { tag: '相刑', rule: '寅巳相刑' }]).trend, '吉');
})();

// ---------- 19. 三刑判定的端到端覆盖（第二十轮补：直测生产者，而非手工喂标签） ----------
// 第 18 节用 agg() 手工构造 { tag:'相刑' } 喂给 aggregateTrend，测的是「汇聚表如何处理相刑标签」，
// 从未调用生产者 ruleXingHai。于是 data.js 的 LY.XING 只写单向键时，反向组合
// （用神申遇日辰巳、用神戌遇日辰丑 等 6 组）永远判不出，而测试依然全绿——断言不空转，但测错了对象。
// 本节直接驱动 ruleXingHai，锁死「所有相刑关系都能判出」且「非刑不得误判」。
(function () {
  const I = {};
  C.ZHI.forEach(function (z, i) { I[z] = i; });
  // ruleXingHai 同时比对日辰与月建；把月建固定为「辰」——辰只与辰自刑，
  // 与子卯寅巳申丑戌未均不成刑，故不干扰被测的那一对
  const NEUTRAL = I['辰'];
  const line = function (z) { return mkLine({ zhi: z, zhiIdx: I[z] }); };
  const isXing = function (a, b) {
    return C.ruleXingHai(line(a), mkPil({ monthZhi: NEUTRAL, dayZhi: I[b] }), '官鬼')
      .some(function (j) { return j.tag === '相刑'; });
  };

  // 全部有序相刑对（含双向）：子卯 2 + 寅巳申 6 + 丑戌未 6 = 14
  const pairs = [
    ['子', '卯'], ['卯', '子'],
    ['寅', '巳'], ['巳', '寅'], ['巳', '申'], ['申', '巳'], ['申', '寅'], ['寅', '申'],
    ['丑', '戌'], ['戌', '丑'], ['戌', '未'], ['未', '戌'], ['未', '丑'], ['丑', '未']
  ];
  // 修复前这 14 对里有 6 对（巳寅/申巳/寅申/戌丑/未戌/丑未）判不出
  eq('14 个有序相刑对全部判出（用神→日辰）',
    pairs.filter(function (p) { return !isXing(p[0], p[1]); }).map(function (p) { return p.join(''); }), []);
  // 第 18 节的原始漏判样例，单独留一条可读断言
  eq('回归：用神申遇日辰巳 → 判相刑', isXing('申', '巳'), true);

  // 自刑：辰午酉亥，同支相见（4 组，合计 18 个相刑组合）
  const selfMissed = ['辰', '午', '酉', '亥'].filter(function (z) { return !isXing(z, z); });
  eq('4 个自刑全部判出', selfMissed, []);

  // 反向自查：非刑关系不得产出「相刑」（防止补表补过头）
  const nonXing = [['子', '午'], ['寅', '卯'], ['丑', '辰'], ['未', '申'], ['戌', '亥'], ['子', '未']];
  eq('非相刑关系不误判',
    nonXing.filter(function (p) { return isXing(p[0], p[1]); }).map(function (p) { return p.join(''); }), []);

  // 表规模自证：12 键（单向版）→ 18 键（双向版）应到 18 键
  const xingKeys = Object.keys(C.XING).length;
  eq('XING 表键数（子卯2 + 寅巳申6 + 丑戌未6 + 自刑4）', xingKeys, 18);
})();

// ---------- 20. 日辰月建同支的刑害去重（第二十一轮 N1）＋ 回头冲/合的依据补全（C3） ----------
(function () {
  const I = {};
  C.ZHI.forEach(function (z, i) { I[z] = i; });
  const line = function (z) { return mkLine({ zhi: z, zhiIdx: I[z] }); };
  const xh = function (lz, mz, dz) { return C.ruleXingHai(line(lz), mkPil({ monthZhi: I[mz], dayZhi: I[dz] }), '官鬼'); };

  // N1：辰月辰日遇用神辰。旧版对日辰、月建各判一次，输出两条 rule 完全相同的「自刑」
  const both = xh('辰', '辰', '辰').filter(function (j) { return j.tag === '相刑'; });
  eq('日辰月建同支 → 相刑只陈述一条', both.length, 1);
  eq('同支时同时点出日辰与月建', both[0].text.indexOf('日辰月建') >= 0, true);
  eq('同支时仍判为自刑', both[0].rule, '自刑');
  eq('同支时文本不自相重复（不出现「日日」）', /日辰月建（同支辰）/.test(both[0].text), true);

  // 六害同样去重
  eq('日辰月建同支 → 相害只陈述一条',
    xh('子', '未', '未').filter(function (j) { return j.tag === '相害'; }).length, 1);

  // 非同支路径必须逐字沿用旧文本（去重改动不得波及既有判词）
  const oldText = xh('子', '辰', '卯').filter(function (j) { return j.tag === '相刑'; })[0].text;
  eq('非同支：沿用旧格式「与日辰卯相刑（…）」',
    /与日辰卯相刑（子卯相刑（无礼之刑）），刑则有伤。$/.test(oldText), true);
  eq('非同支：文本不出现合并措辞', oldText.indexOf('日辰月建') < 0, true);
  // 用神寅：与月建申成寅申刑、与日辰巳成寅巳刑，日支≠月支 → 两条各自成立
  eq('非同支：日辰月建各判一次（两条）',
    xh('寅', '申', '巳').filter(function (j) { return j.tag === '相刑'; }).length, 2);

  // C3：回头冲／回头合的经典依据必须落到 basis 上（旧版两处 basis 为空）
  // 卯化酉：卯酉相冲 ∧ 酉金克卯木 —— 正是《增删卜易·反伏章》实例「比之井」的世爻动变
  const dong = C.ruleDongBian(mkLine({
    zhi: '卯', zhiIdx: I['卯'], wx: '木', moving: true,
    bian: { gan: '辛', zhi: '酉', wx: '金', lq: '官鬼' }
  }), '官鬼');
  const chongJud = dong.judgments.filter(function (j) { return j.rule === '化回头冲'; });
  eq('化回头冲 判出', chongJud.length, 1);
  eq('化回头冲 依据引《反伏章》', chongJud[0].basis.indexOf('反伏章') >= 0, true);
  eq('卯化酉 同时判出化回头克（对应原文「冲克」并见）',
    dong.judgments.filter(function (j) { return j.rule === '化回头克'; }).length, 1);
  const aggX = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false, judgments: dong.judgments });
  eq('化回头冲 不入 harms（其克向量由化回头克承担）', aggX.harms.indexOf('动变:化回头冲'), -1);
  eq('卯化酉 的 harms 只来自化回头克', aggX.harms, ['动变:化回头克']);

  // 寅化亥：寅亥六合 ∧ 亥水生寅木 —— 原文称此为「化扶」（得他扶助之意），非「羁绊」
  const heJud = C.ruleDongBian(mkLine({
    zhi: '寅', zhiIdx: I['寅'], wx: '木', moving: true,
    bian: { gan: '乙', zhi: '亥', wx: '水', lq: '父母' }
  }), '官鬼').judgments.filter(function (j) { return j.rule === '化回头合'; });
  eq('化回头合 判出', heJud.length, 1);
  eq('化回头合 依据引《六合章》', heJud[0].basis.indexOf('六合章') >= 0, true);
  eq('化回头合 用原文术语「化扶」', heJud[0].text.indexOf('化扶') >= 0, true);
  eq('化回头合 不再误作「羁绊」（合绊是与日月动爻合，非化出之爻回头合）', heJud[0].text.indexOf('羁绊') < 0, true);
  // 口径：不入汇聚表（吉凶随用神旺衰翻转，原文「用若失陷無益」，非单向）
  const aggH = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false, judgments: [{ tag: '动变', rule: '化回头合' }] });
  eq('化回头合 不入 supports', aggH.supports.length, 0);
  eq('化回头合 不入 harms', aggH.harms.length, 0);
  // 反向自查：空 basis 的「纯陈述」项不应被误当作有依据——发动/化比和仍为有意留空
  const plain = C.ruleDongBian(mkLine({ zhi: '子', zhiIdx: I['子'], wx: '水', moving: true, bian: { gan: '甲', zhi: '子', wx: '水', lq: '兄弟' } }), '官鬼')
    .judgments.filter(function (j) { return j.rule === '发动' || j.rule === '化比和'; });
  eq('发动/化比和 仍为无方向的纯陈述（basis 空）', plain.every(function (j) { return j.basis === ''; }), true);
})();


// ---------- 21. M16-① 卦型（六冲/六合/游魂/归魂及其相变） ----------
(function () {
  // 本卦卦型：真实卦画驱动（paipan 的 isLiuChong/isLiuHe/soul 由 test-gua-types 锁定，此处测规则链）
  const jOf = function (toss, target) {
    const pan = C.paipan(toss, new Date(2024, 3, 16, 12));
    return C.ruleGuaXing(pan).map(function (j) { return j.rule; });
  };
  // 六冲卦：八纯 + 无妄 + 大壮
  ['[1,1,1,1,1,1]', '[0,1,0,0,1,0]', '[1,0,1,1,0,1]', '[1,0,0,1,0,0]'].forEach(function (t) {
    eq('八纯六冲 ' + t, jOf(JSON.parse(t)).indexOf('六冲卦') >= 0, true);
  });
  eq('天雷无妄为六冲卦', jOf([1,0,0,1,1,1]).indexOf('六冲卦') >= 0, true);
  eq('雷天大壮为六冲卦', jOf([1,1,1,1,0,0]).indexOf('六冲卦') >= 0, true);
  // 六合卦：否泰困节旅贲豫复
  eq('天地否为六合卦', jOf([0,0,0,1,1,1]).indexOf('六合卦') >= 0, true);
  eq('地天泰为六合卦', jOf([1,1,1,0,0,0]).indexOf('六合卦') >= 0, true);
  eq('泽水困为六合卦', jOf([0,1,0,1,1,0]).indexOf('六合卦') >= 0, true);
  eq('水泽节为六合卦', jOf([1,1,0,0,1,0]).indexOf('六合卦') >= 0, true);
  eq('火山旅为六合卦', jOf([0,0,1,1,0,1]).indexOf('六合卦') >= 0, true);
  eq('山火贲为六合卦', jOf([1,0,1,0,0,1]).indexOf('六合卦') >= 0, true);
  eq('雷地豫为六合卦', jOf([0,0,0,1,0,0]).indexOf('六合卦') >= 0, true);
  eq('地雷复为六合卦', jOf([1,0,0,0,0,0]).indexOf('六合卦') >= 0, true);
  // 游魂/归魂
  eq('火地晋为游魂卦', jOf([0,0,0,1,0,1]).indexOf('游魂卦') >= 0, true);
  eq('火天大有为归魂卦', jOf([1,1,1,1,0,1]).indexOf('归魂卦') >= 0, true);
  // 非冲非合非游魂归魂：无任何卦型判定
  eq('天泽履无卦型判定', jOf([1,1,0,1,1,1]), []);
  // 相变四型（卦画均取自定本案例）
  eq('离之旅＝六冲卦+六冲变六合', jOf([9,0,1,1,0,1]), ['六冲卦', '六冲变六合']);
  eq('否之乾＝六合卦+六合变六冲', jOf([6,6,6,1,1,1]), ['六合卦', '六合变六冲']);
  eq('困之节＝六合卦+六合变六合', jOf([6,1,0,9,1,0]), ['六合卦', '六合变六合']);
  eq('离之震＝六冲卦+六冲变六冲', jOf([1,0,9,1,0,9]), ['六冲卦', '六冲变六冲']);
  eq('大有之大壮＝卦变六冲（本卦归魂、非冲非合）', jOf([1,1,1,1,0,9]), ['归魂卦', '卦变六冲']);
  /* 「卦变六冲」的断语文字不能套六合章那句「合而变冲」——本卦压根不合。
   * 2026-12-04 修：原来 else if (bianLC) 直接抄〈六合章第十九〉「独嫌卦变六冲，
   * 合而变冲，不久之兆」，而这条路恰恰是**本卦非冲非合**的情形，
   * 「合」字名不副实（穷举有 460 盘踩这条）。 */
  (function () {
    const p = C.paipan([1,1,1,1,0,9], new Date(2024, 3, 16, 12));
    const j = C.ruleGuaXing(p).filter(function (x) { return x.rule === '卦变六冲'; })[0];
    eq('卦变六冲：文本不再写「合而变冲」', /合而变冲/.test(j.text), false);
    eq('卦变六冲：文本说明本卦非六合', /本卦非六合/.test(j.text), true);
    eq('卦变六冲：依据引六冲章而非六合章', /六冲章第二十/.test(j.basis), true);
    eq('卦变六冲：依据不再独引「独嫌卦变六冲」', /独嫌卦变六冲/.test(j.basis), false);
  })();
  // 静卦无相变判定（泰无动爻 → 只有六合卦）
  eq('静卦只判本卦卦型', jOf([1,1,1,0,0,0]), ['六合卦']);
  // 卦型全部只陈述、不入 trend
  const gx = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false, judgments: C.ruleGuaXing(C.paipan([1,0,9,1,0,9], new Date(2024, 3, 16, 12))) });
  eq('卦型族不入 supports', gx.supports.length, 0);
  eq('卦型族不入 harms', gx.harms.length, 0);
  // 依据非空（每条都有定本引文）
  const allGx = C.ruleGuaXing(C.paipan([9,0,1,1,0,1], new Date(2024, 3, 16, 12)));
  eq('卦型每条 basis 非空', allGx.every(function (j) { return j.basis && j.basis.length > 10; }), true);
})();

// ---------- 22. M16-② 生旺墓绝（长生十二宫四正位 + 觉子曰三宽） ----------
(function () {
  const T = C.SHENGWANG_MUJUE;
  // 章表：金巳酉丑寅 / 木亥卯未申 / 水土申子辰巳 / 火寅午戌亥
  eq('章表·金（巳酉丑寅）', [T['金'].sheng, T['金'].wang, T['金'].mu, T['金'].jue], [5, 9, 1, 2]);
  eq('章表·木（亥卯未申）', [T['木'].sheng, T['木'].wang, T['木'].mu, T['木'].jue], [11, 3, 7, 8]);
  eq('章表·水（申子辰巳）', [T['水'].sheng, T['水'].wang, T['水'].mu, T['水'].jue], [8, 0, 4, 5]);
  eq('章表·土（寄生申，与水同宫）', [T['土'].sheng, T['土'].wang, T['土'].mu, T['土'].jue], [8, 0, 4, 5]);
  eq('章表·火（寅午戌亥）', [T['火'].sheng, T['火'].wang, T['火'].mu, T['火'].jue], [2, 6, 10, 11]);

  // 直测生产者：pan 只需 lines（动变层与墓支冲开的输入），四柱用 mkPil
  const I = {}; C.ZHI.forEach(function (z, i) { I[z] = i; });
  const panOf = function (lines) { return { lines: lines }; };
  const rulesOf = function (wx, zhi, grade, mz, dz, opts) {
    opts = opts || {};
    const L = mkLine({ zhi: zhi, zhiIdx: I[zhi], wx: wx, pos: 0,
      moving: !!opts.moving, bian: opts.bian ? { gan: 'X', zhi: opts.bian, zhiIdx: I[opts.bian], wx: C.ZHI_WX[I[opts.bian]], lq: '官鬼' } : null });
    const others = (opts.others || []).map(function (z) {
      return mkLine({ zhi: z, zhiIdx: I[z], wx: C.ZHI_WX[I[z]], pos: 5, moving: true });
    });
    return C.ruleChangsheng(panOf([L].concat(others)), L, mkPil({ monthZhi: I[mz], dayZhi: I[dz] }), grade, !!opts.daySupports, '官鬼')
      .map(function (j) { return j.rule; });
  };
  // 月日层四态
  eq('亥水逢申日=长生于日辰', rulesOf('水', '亥', '相', '卯', '申').indexOf('长生于日辰') >= 0, true);
  eq('子水逢申月=长生于月建', rulesOf('水', '子', '相', '申', '寅').indexOf('长生于月建') >= 0, true);
  eq('亥水逢辰日=墓于日辰', rulesOf('水', '亥', '休', '申', '辰').indexOf('墓于日辰') >= 0, true);
  eq('午火逢戌月=墓于月建', rulesOf('火', '午', '相', '戌', '寅').indexOf('墓于月建') >= 0, true);
  eq('酉金逢寅日=绝于日辰', rulesOf('金', '酉', '旺', '申', '寅').indexOf('绝于日辰') >= 0, true);
  eq('旺相亦谓之绝（文本含「虽旺」）', (function () {
    const L = mkLine({ zhi: '酉', zhiIdx: I['酉'], wx: '金', pos: 0 });
    const j = C.ruleChangsheng({ lines: [L] }, L, mkPil({ monthZhi: I['申'], dayZhi: I['寅'] }), '旺', false, '官鬼')
      .filter(function (x) { return x.rule === '绝于日辰'; })[0];
    return j.text.indexOf('虽旺') >= 0;
  })(), true);
  // 觉子曰三宽（月日层）
  eq('烈火煎金：申金死于巳月=论克不论生', rulesOf('金', '申', '死', '巳', '午').indexOf('论克不论生') >= 0, true);
  eq('烈火煎金反向：申金逢巳日而得生扶仍谓长生', rulesOf('金', '申', '旺', '寅', '巳').indexOf('长生于日辰') >= 0, true);
  eq('论生不论墓（月建）：申金丑月逢未日冲开', rulesOf('金', '申', '相', '丑', '未').indexOf('论生不论墓') >= 0, true);
  eq('论生不论墓反向：墓支不冲则仍判墓于月建', rulesOf('金', '申', '相', '丑', '寅').indexOf('墓于月建') >= 0, true);
  eq('论生不论墓本限于金：亥水辰日虽逢戌冲仍判墓于日辰', rulesOf('水', '亥', '休', '戌', '辰').indexOf('墓于日辰') >= 0, true);
  eq('论生不论绝（月建）：未土相于巳月', rulesOf('土', '未', '相', '巳', '午').indexOf('论生不论绝') >= 0, true);
  eq('论生不论绝反向：休囚土逢巳仍谓之绝', rulesOf('土', '未', '死', '巳', '寅').indexOf('绝于月建') >= 0, true);
  eq('论生不论绝惟土：酉金逢寅日（金绝在寅）不论生', rulesOf('金', '酉', '旺', '申', '寅').indexOf('论生不论绝'), -1);
  // 动变四态
  eq('巳火化寅=化长生', rulesOf('火', '巳', '旺', '寅', '午', { moving: true, bian: '寅' }).indexOf('化长生') >= 0, true);
  eq('寅木化卯=化旺', rulesOf('木', '寅', '旺', '卯', '卯', { moving: true, bian: '卯' }).indexOf('化旺') >= 0, true);
  eq('午火化戌=化墓', rulesOf('火', '午', '旺', '寅', '寅', { moving: true, bian: '戌' }).indexOf('化墓') >= 0, true);
  eq('子水化巳=化绝', rulesOf('水', '子', '旺', '寅', '寅', { moving: true, bian: '巳' }).indexOf('化绝') >= 0, true);
  // 动变层三宽（与觉子曰对称落地）
  eq('烈火煎金及于动变：申金休囚化巳又逢巳午火多=论克不论生', rulesOf('金', '申', '死', '午', '午', { moving: true, bian: '巳' }).indexOf('论克不论生') >= 0, true);
  eq('烈火煎金反向：申金休囚化巳而火不多=不判化长生（由主链化回头克覆盖）', rulesOf('金', '申', '死', '寅', '卯', { moving: true, bian: '巳' }).indexOf('化长生'), -1);
  eq('烈火煎金不误伤旺金：申金旺相化巳=化长生', rulesOf('金', '申', '旺', '寅', '卯', { moving: true, bian: '巳' }).indexOf('化长生') >= 0, true);
  eq('论生不论墓及于动变：酉金化丑逢未月冲开', rulesOf('金', '酉', '相', '未', '寅', { moving: true, bian: '丑' }).indexOf('论生不论墓') >= 0, true);
  eq('论生不论墓（动变）本限于金：亥水化辰仍判化墓', rulesOf('水', '亥', '休', '寅', '寅', { moving: true, bian: '辰' }).indexOf('化墓') >= 0, true);
  eq('论生不论绝及于动变：辰土相于午月化巳', rulesOf('土', '辰', '相', '午', '寅', { moving: true, bian: '巳' }).indexOf('论生不论绝') >= 0, true);
  eq('论生不论绝（动变）惟土：子水化巳仍判化绝', rulesOf('水', '子', '旺', '午', '寅', { moving: true, bian: '巳' }).indexOf('化绝') >= 0, true);
  // 全族只陈述、不入 trend
  const L2 = mkLine({ zhi: '亥', zhiIdx: I['亥'], wx: '水', pos: 0, moving: true, bian: { gan: 'X', zhi: '申', zhiIdx: 8, wx: '金', lq: '父母' } });
  const agg22 = C.aggregateTrend({ hasYongshen: true, grade: '旺', daySupports: true, zhenKong: false, zhenYuePo: false,
    judgments: C.ruleChangsheng({ lines: [L2] }, L2, mkPil({ monthZhi: I['卯'], dayZhi: I['申'] }), '旺', true, '官鬼') });
  eq('生旺墓绝族不入 supports', agg22.supports.length, 0);
  eq('生旺墓绝族不入 harms', agg22.harms.length, 0);
  // 每条 basis 引《生旺墓绝章》
  const allSW = C.ruleChangsheng({ lines: [L2] }, L2, mkPil({ monthZhi: I['卯'], dayZhi: I['申'] }), '旺', true, '官鬼');
  eq('生旺墓绝每条 basis 引章名', allSW.every(function (j) { return j.basis.indexOf('生旺墓绝章') >= 0; }), true);
})();

// ---------- 23. M16-③ 元神/忌神/仇神（三神识别与有力无力） ----------
(function () {
  const I = {}; C.ZHI.forEach(function (z, i) { I[z] = i; });
  const mk = function (zhi, moving, bianZhi, pos) {
    const idx = I[zhi];
    return mkLine({ pos: pos, zhi: zhi, zhiIdx: idx, wx: C.ZHI_WX[idx], moving: !!moving,
      bian: bianZhi ? { gan: 'X', zhi: bianZhi, zhiIdx: I[bianZhi], wx: C.ZHI_WX[I[bianZhi]], lq: '官鬼' } : null });
  };
  // pan 必须带 pillars（identifyYJC/ruleYJC 读月建日辰）
  const panOf = function (lines, mz, dz) { return { lines: lines, pillars: mkPil({ monthZhi: I[mz], dayZhi: I[dz] }) }; };
  const L = mk('寅', false, null, 0); // 用神寅木：元神=水、忌神=金、仇神=土（土克水而生金）
  // 三神识别（月建午、日辰巳皆火，对寅木不生不克，不掺入候选）
  const pan = panOf([mk('寅', false, null, 0), mk('子', false, null, 1), mk('酉', false, null, 2), mk('辰', false, null, 3)], '午', '巳');
  const yjc = C.identifyYJC(pan, L);
  eq('元神=子水（生木）', yjc.yuanshen.map(function (c) { return c.line.zhi; }), ['子']);
  eq('忌神=酉金（克木）', yjc.jishen.map(function (c) { return c.line.zhi; }), ['酉']);
  eq('仇神=辰土（克元神子水、生忌神酉金）', yjc.choushen.map(function (c) { return c.line.zhi; }), ['辰']);
  // 仇神双条件：只克元神而不生忌神者不算仇神（午火克子水，但火不克金反克——不生忌神）
  const pan2 = panOf([mk('寅', false, null, 0), mk('子', false, null, 1), mk('酉', false, null, 2), mk('午', false, null, 3)], '午', '巳');
  eq('单条件（克元神不生忌神）不算仇神', C.identifyYJC(pan2, L).choushen.length, 0);
  // 日月候选：结构内保留（仇神检测需要），isRiYue 标记（月建亥=元神、日辰申=忌神）
  const pan3 = panOf([mk('寅', false, null, 0)], '亥', '申');
  const yjc3 = C.identifyYJC(pan3, L);
  eq('日月候选进入三神结构（月建亥=元神、日辰申=忌神）', [yjc3.yuanshen[0].from, yjc3.jishen[0].from], ['月建', '日辰']);
  eq('日月候选带 isRiYue 标记', yjc3.yuanshen[0].isRiYue && yjc3.jishen[0].isRiYue, true);
  // 判定输出：日月候选不进（其旺衰克生由主链月建/日辰族覆盖）
  const js3 = C.ruleYJC(pan3, L, 'shi', yjc3);
  eq('日月候选不产生判定输出（元神/忌神两条皆空）', js3.length, 0);
  // 静元神：旺相或得日月生扶即可生用
  const panYs = panOf([mk('寅', false, null, 0), mk('子', false, null, 1)], '申', '寅');
  const ys = C.ruleYJC(panYs, L, 'shi', C.identifyYJC(panYs, L));
  eq('静元神亦判（子水得月建申生扶）', ys[0].rule, '元神有力');
  eq('元神有力理由含「得日月动爻生扶」', ys[0].text.indexOf('得日月动爻生扶') >= 0, true);
  // 静元神休囚不动 → 无力（未月水死、寅日不生）
  const panYs2 = panOf([mk('寅', false, null, 0), mk('子', false, null, 1)], '未', '寅');
  const ys2 = C.ruleYJC(panYs2, L, 'shi', C.identifyYJC(panYs2, L));
  eq('静元神休囚不动=元神无力', ys2[0].rule, '元神无力');
  // 忌神宜静不宜兴：静忌神不判
  const panJs = panOf([mk('寅', false, null, 0), mk('酉', false, null, 1)], '午', '巳');
  eq('静忌神不判（忌神宜静不宜兴）', C.ruleYJC(panJs, L, 'shi', C.identifyYJC(panJs, L)).length, 0);
  // 忌神发动临月建 → 有力
  const panJs2 = panOf([mk('寅', false, null, 0), mk('酉', true, '申', 1)], '酉', '寅');
  const js2 = C.ruleYJC(panJs2, L, 'shi', C.identifyYJC(panJs2, L));
  eq('忌神发动临月建=忌神有力', js2[0].rule, '忌神有力');
  // 贪生忘克：忌神与元神同动，忌神反生元神 → 无力（覆盖两侧「同动」条目）
  const panTS = panOf([mk('寅', false, null, 0), mk('子', true, '亥', 1), mk('酉', true, '申', 2)], '午', '巳');
  const ts = C.ruleYJC(panTS, L, 'shi', C.identifyYJC(panTS, L)).filter(function (j) { return j.tag === '忌神'; });
  eq('贪生忘克=忌神无力', ts.length === 1 && ts[0].rule, '忌神无力');
  eq('贪生忘克引《卜筮正宗·原忌仇神论第四》', ts[0].basis.indexOf('原忌仇神论') >= 0, true);
  // 仇神只判动爻（其余静爻的元神/忌神判定不纳入本组断言）
  const panCs = panOf([mk('寅', false, null, 0), mk('子', false, null, 1), mk('酉', false, null, 2), mk('辰', true, '丑', 3)], '午', '巳');
  const cs = C.ruleYJC(panCs, L, 'shi', C.identifyYJC(panCs, L)).filter(function (j) { return j.tag === '仇神'; });
  eq('仇神发动判出', cs.length, 1);
  const panCsJ = panOf([mk('寅', false, null, 0), mk('子', false, null, 1), mk('酉', false, null, 2), mk('辰', false, null, 3)], '午', '巳');
  eq('仇神不动不判', C.ruleYJC(panCsJ, L, 'shi', C.identifyYJC(panCsJ, L)).filter(function (j) { return j.tag === '仇神'; }).length, 0);
  // 端到端：大过变鼎（巳月乙未日自占病）——元神有力 + 忌神无力（贪生忘克），日辰未土不重复判
  const dg = C.paipan([0,1,1,1,9,6], new Date(2026, 4, 21, 12));
  const dgRes = C.analyze(dg, 'shi');
  const dgYjc = dgRes.judgments.filter(function (j) { return ['元神', '忌神', '仇神'].indexOf(j.tag) >= 0; });
  eq('大过变鼎：元神有力（三爻、五爻两酉）', dgYjc.filter(function (j) { return j.rule === '元神有力'; }).length, 2);
  eq('大过变鼎：忌神无力（贪生忘克）', dgYjc.filter(function (j) { return j.rule === '忌神无力'; }).length, 1);
  eq('大过变鼎：日辰未土候选不产生第二条忌神判定', dgYjc.filter(function (j) { return j.tag === '忌神'; }).length, 1);
  eq('大过变鼎：用神月破日克 → trend 凶', dgRes.trend, '凶');
  eq('大过变鼎：日辰未土候选仍保留在三神结构中（from=日辰）', dgRes.yjs.jishen.some(function (c) { return c.from === '日辰'; }), true);
})();

// ---------- 12. 取用神两现口径开关 ysDupMode（M18·任务⑥，模式照抄夜子时组） ----------
(function () {
  // 合成盘：妻财两现（一爻午火值旬空、一爻亥水不空），六爻皆静、不临世应。
  // 月令申：水相 / 火囚 → 通行次序取旺者亥水为主用爻；kongpo 口径下锚点为空者午火。
  function mkDupPan(kong, monthZhi) {
    const lines = [
      mkLine({ pos: 0, zhi: '子', zhiIdx: 0, wx: '水', lq: '父母' }),
      mkLine({ pos: 1, zhi: '午', zhiIdx: 5, wx: '火', lq: '妻财' }),
      mkLine({ pos: 2, zhi: '辰', zhiIdx: 4, wx: '土', lq: '子孙' }),
      mkLine({ pos: 3, zhi: '未', zhiIdx: 7, wx: '土', lq: '父母' }),
      mkLine({ pos: 4, zhi: '亥', zhiIdx: 11, wx: '水', lq: '妻财' }),
      mkLine({ pos: 5, zhi: '卯', zhiIdx: 3, wx: '木', lq: '官鬼' })
    ];
    return { lines: lines, shi: 0, ying: 3, pillars: mkPil({ monthZhi: monthZhi, kong: kong, kongStr: kong.length ? '甲辰旬' : '' }) };
  }
  const panDup = mkDupPan([5], 8); // 申月，午空

  // ① 默认 priority：无「两现」断语，dupMode 照写默认值
  C.ysDupMode = 'priority';
  const rDefault = C.analyze(panDup, '妻财');
  eq('默认 priority 同盘无两现断语', rDefault.judgments.filter(function (j) { return j.tag === '两现'; }).length, 0);
  eq('默认 dupMode 字段照写', rDefault.yongshen.dupMode, 'priority');
  eq('默认主用爻取旺者亥', rDefault.yongshen.line.zhi, '亥');

  // ② kongpo 空分歧：出断语、含门派名、锚点为空者
  try {
    C.ysDupMode = 'kongpo';
    const rKp = C.analyze(panDup, '妻财');
    const dup = rKp.judgments.filter(function (j) { return j.tag === '两现' && j.rule === '用空破者应期'; });
    eq('kongpo 空分歧出断语', dup.length, 1);
    eq('断语文本含野鹤法门派名', dup[0].text.indexOf('野鹤法') >= 0 && dup[0].text.indexOf('两现章第三十二') >= 0, true);
    eq('锚点为空者午', dup[0].anchor.zhi === '午' && dup[0].anchor.kind === 'kong', true);
    eq('锚点线索入主层', rKp.yingqiLayers.main.some(function (c) { return c.indexOf('两现野鹤法') >= 0; }), true);
    eq('主用爻仍取亥（不动）', rKp.yongshen.line.zhi, '亥');
    eq('kongpo 下 trend 与默认相同（陈述层零迁移）', rKp.trend, rDefault.trend);
    eq('kongpo dupMode 字段照写', rKp.yongshen.dupMode, 'kongpo');
  } finally { C.ysDupMode = 'priority'; }

  // ③ 破分歧：无空分歧而破者/不破者并存（亥月，巳火逢冲为破，午火不破）
  const panPo = mkDupPan([], 11);
  panPo.lines[1] = mkLine({ pos: 1, zhi: '巳', zhiIdx: 5, wx: '火', lq: '妻财' });
  try {
    C.ysDupMode = 'kongpo';
    const rPo = C.analyze(panPo, '妻财');
    const dupPo = rPo.judgments.filter(function (j) { return j.tag === '两现' && j.rule === '用空破者应期'; });
    eq('破分歧出断语', dupPo.length, 1);
    eq('破锚点 kind=po', dupPo[0].anchor.zhi === '巳' && dupPo[0].anchor.kind === 'po', true);
  } finally { C.ysDupMode = 'priority'; }

  // ④ 无分歧静默回退（两现但无空破）：与默认口径完全一致
  try {
    C.ysDupMode = 'kongpo';
    const rSilent = C.analyze(mkDupPan([], 8), '妻财');
    eq('无分歧静默回退', rSilent.judgments.filter(function (j) { return j.tag === '两现'; }).length, 0);
  } finally { C.ysDupMode = 'priority'; }

  // ⑤ 还原后输出与默认一致
  const rRestore = C.analyze(panDup, '妻财');
  eq('还原默认后断语数一致', rRestore.judgments.length, rDefault.judgments.length);
  eq('还原默认后无两现断语', rRestore.judgments.filter(function (j) { return j.tag === '两现'; }).length, 0);
})();

console.log('PASS:', pass, ' FAIL:', fail);
if (fail > 0) process.exit(1);

