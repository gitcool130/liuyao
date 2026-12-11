/* ============================================================
 * 截图导入排盘 · 解析层回归（node test-ocr-paipan.js）
 *
 * 样本是两张真实的「六爻排盘宝」手机截图，经 Windows 自带 OCR
 * （Windows.Media.Ocr / zh-Hans-CN）原样输出的文本，未做任何人工清洗。
 * 样本文件在 tests/fixtures/ocr/ 下。
 *
 * 断言口径（都是「不可推算的事实」，不是我的推断）：
 *   盘一：震宫雷水解 之 坤为地，二、四爻动，丙午年 己亥月 乙未日，戌月？
 *   盘二：坤宫雷天大壮（静），丙午年 己亥月 乙未日，占问「快递何时来」
 * 另钉几个「读歪了也得救回来」的用例：巳→已、月日那行的丙午年、单卦静卦。
 * ============================================================ */
const fs = require('fs');
const path = require('path');

const C = require('./core.js');
const LY = globalThis.LY;
require('./public/core/ocr-paipan.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra ? '　【' + extra + '】' : '')); }
}
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  ok(name, a === b, '得 ' + a + '，应 ' + b);
}

const bitsOfName = function (n) {
  if (!n) return null;
  const ks = Object.keys(C.HEXNAMES).filter(function (k) { return C.HEXNAMES[k] === n; });
  if (!ks.length) return null;
  const k = ks[0];
  return C.TRIG[k[0]].bits.concat(C.TRIG[k[1]].bits);
};

const FIX = path.join(__dirname, 'tests', 'fixtures', 'ocr');
function load(name) {
  return fs.readFileSync(path.join(FIX, name), 'utf8')
    .split('\n').filter(function (l) { return /^\d+\t\d+\t/.test(l); }).join('\n');
}

/* 解析两次：第一次拿卦名，第二次带 bits 好让「两卦差异」反推动爻 */
function parseTwice(raw) {
  let r = LY.ocrPaipan.parse(raw);
  const bb = bitsOfName(r.benName), xb = bitsOfName(r.bianName);
  return LY.ocrPaipan.parse(raw, { benBits: bb, bianBits: xb });
}

console.log('截图导入 · 解析层');

/* ---------- 盘一：有变卦、有两处动 ---------- */
const r1 = parseTwice(load('pan-jie.txt'));
eq('盘一 · 认出本卦', r1.benName, '雷水解');
eq('盘一 · 认出变卦', r1.bianName, '坤为地');
eq('盘一 · 本变卦是「同一横排左本右变」认出来的', r1.pairHow, 'same-row');
eq('盘一 · 动爻 2、4（由两卦差异反推）', r1.dong, [2, 4]);
eq('盘一 · 动爻来源', r1.dongFrom, 'diff');
eq('盘一 · 四柱', [r1.pillars.yearGZ, r1.pillars.monthGZ, r1.pillars.dayGZ], ['丙午', '己亥', '乙未']);
eq('盘一 · 日柱落了索引（乙未=31）', r1.pillars.dayIdx, 31);
eq('盘一 · 方式', r1.method, '电脑卦');
eq('盘一 · 公历时刻', r1.solar, { y: 2026, m: 11, d: 17, hh: 16, mm: 35 });
eq('盘一 · 卦名无需模糊兜底', r1.hexes.every(function (h) { return h.dist === 0; }), true);
ok('盘一 · ok 为真（卦名 + 日柱都拿到）', r1.ok);

/* 重排后必须与截图上的变卦一致——这是「差异即动爻」的自洽性证明 */
const pp1 = C.paipan(
  [0, 1, 0, 1, 0, 0].map(function (b, i) {   // 雷水解 初→上
    const moving = r1.dong.indexOf(i + 1) >= 0;
    return b === 1 ? (moving ? 9 : 1) : (moving ? 6 : 0);
  }),
  null,
  { pillars: C.pillarsFromGanzhi({ yearIdx: 42, monthZhi: 11, dayIdx: 31, hourZhi: 8 }) }
);
eq('盘一 · 按解析结果重排，本卦对得上', pp1.benName, '雷水解');
eq('盘一 · 按解析结果重排，变卦对得上', pp1.bianName, '坤为地');
eq('盘一 · 重排后旬空与截图一致（空 辰巳）', pp1.pillars.kongStr, '辰巳');
eq('盘一 · 重排后卦宫（震宫）', pp1.palace, '震');
/* 排盘宝在这一格标的是**变卦**的卦型：本卦雷水解非六冲，变卦坤为地才是六冲。
 * 盘二（雷天大壮静卦）标的则是本卦。所以断言按「谁六冲就谁六冲」写。 */
eq('盘一 · 本卦雷水解不是六冲', pp1.isLiuChong, false);
const pp1b = C.paipan(bitsOfName('坤为地'), null,
  { pillars: C.pillarsFromGanzhi({ yearIdx: 42, monthZhi: 11, dayIdx: 31, hourZhi: 8 }) });
eq('盘一 · 变卦坤为地是六冲（截图底部「六冲卦」指的它）', pp1b.isLiuChong, true);
eq('盘一 · 重排后世爻在二爻（财辰土持世）', pp1.lines[1].shi, true);
eq('盘一 · 重排后世爻六亲（截图：妻财持世）', pp1.lines[1].lq, '妻财');

/* ---------- 盘二：单卦静卦、有占问 ---------- */
const r2 = parseTwice(load('pan-dazhuang.txt'));
eq('盘二 · 认出本卦', r2.benName, '雷天大壮');
eq('盘二 · 没有变卦', r2.bianName, null);
eq('盘二 · 按静卦处理', r2.dong, []);
eq('盘二 · 四柱', [r2.pillars.yearGZ, r2.pillars.monthGZ, r2.pillars.dayGZ], ['丙午', '己亥', '乙未']);
eq('盘二 · 占问', r2.question, '快递何时来');
eq('盘二 · 方式', r2.method, '电脑卦');
ok('盘二 · ok 为真', r2.ok);
ok('盘二 · 提示里明说「按静卦处理」',
  r2.warnings.some(function (w) { return w.indexOf('静卦') >= 0; }), r2.warnings.join(' / '));

const pp2 = C.paipan([1, 1, 1, 1, 0, 0], null,
  { pillars: C.pillarsFromGanzhi({ yearIdx: 42, monthZhi: 11, dayIdx: 31, hourZhi: 8 }) });
eq('盘二 · 重排后本卦', pp2.benName, '雷天大壮');
eq('盘二 · 重排后静卦（无变卦）', pp2.hasBian, false);
eq('盘二 · 重排后卦宫（坤宫）', pp2.palace, '坤');
eq('盘二 · 重排后世爻在四爻（父母持世）', [pp2.lines[3].shi, pp2.lines[3].lq], [true, '父母']);

/* ---------- 容错：读歪了也得救回来 ---------- */
console.log('容错');

/* 「巳」读成「已」——实测最常见的一种错 */
eq('「巳」被读成「已」时仍能认出干支',
  LY.ocrPaipan._internals.fixGanZhi('乙已'), '乙巳');
eq('非法组合（甲丑）直接丢弃', LY.ocrPaipan._internals.fixGanZhi('甲丑'), null);
eq('「午」被读成「干」也能救', LY.ocrPaipan._internals.fixGanZhi('甲干'), '甲午');

/* 纯文本（没有坐标）也要能吃：这是「手动粘贴别人盘的文本」那条路 */
const pasted = [
  '占问：货款何时到',
  '时间：阳历 2026 年 11 月 17 日 16 时 35 分',
  '月日：(丙午年) 己亥月 乙未日 (空 辰巳)',
  '震：雷水解        坤为地',
  '六冲卦'
].join('\n');
const r3 = LY.ocrPaipan.parse(pasted);
eq('纯文本 · 本卦', r3.benName, '雷水解');
eq('纯文本 · 变卦', r3.bianName, '坤为地');
eq('纯文本 · 日柱', r3.pillars.dayGZ, '乙未');
eq('纯文本 · 占问', r3.question, '货款何时到');
eq('纯文本 · 没有坐标时 hasCoord 为假', r3.hasCoord, false);

/* 卦名写坏一个字：靠编辑距离兜底，但要给警告 */
const typo = LY.ocrPaipan.parse('月日：(丙午年) 己亥月 乙未日\n震：雷水觧');
eq('卦名错一字仍能匹配', typo.benName, '雷水解');
ok('近似匹配会给出警告',
  typo.warnings.some(function (w) { return w.indexOf('近似匹配') >= 0; }), typo.warnings.join(' / '));

/* 什么都没认出来时不许假装成功 */
const empty = LY.ocrPaipan.parse('随便一段没有盘面的文字');
eq('无盘面文本 → ok 为假', empty.ok, false);
ok('无盘面文本 → 明确提示没认出卦名',
  empty.warnings.some(function (w) { return w.indexOf('本卦') >= 0; }), empty.warnings.join(' / '));

/* ---------- 阳历时刻（年月日时）：各种写法都要认 ---------- */
console.log('阳历时刻');
const solarOf = function (t) { return LY.ocrPaipan._internals.readSolar(t); };
/* 王哥 2026-11-28 那张截图的原文格式，一字不改 */
eq('「时间: 阳历2026年11月28日13时18分」',
  solarOf('时间:阳历2026年11月28日13时18分'), { y: 2026, m: 11, d: 28, hh: 13, mm: 18 });
eq('数字与汉字之间夹空格也认',
  solarOf('阳历 2026 年 11 月 28 日 13 时 18 分'), { y: 2026, m: 11, d: 28, hh: 13, mm: 18 });
eq('短横线写法（公历2026-11-28 13:18）',
  solarOf('公历2026-11-28 13:18'), { y: 2026, m: 11, d: 28, hh: 13, mm: 18 });
eq('斜杠写法（2026/11/28 13:18）',
  solarOf('2026/11/28 13:18'), { y: 2026, m: 11, d: 28, hh: 13, mm: 18 });
eq('只有日期没有时刻 → 时分记 0', solarOf('阳历2026年11月28日'), { y: 2026, m: 11, d: 28, hh: 0, mm: 0 });
eq('点号写法（2026.11.28）',
  solarOf('2026.11.28'), { y: 2026, m: 11, d: 28, hh: 0, mm: 0 });
eq('不像日期的直接丢（13 月 40 日）', solarOf('阳历2026年13月40日'), null);
/* 「月日:(丙午年)己亥月乙未日」这种干支行里根本没有数字日期，
 * 绝不能把丙午/己亥里的字当成年月日——认错了整张盘的日辰就跟着错。 */
ok('农历干支行不会被误当阳历', solarOf('月日:(丙午年)己亥月乙未日(空 辰巳)') === null);
ok('读歪的时分（13时75分）不当作有效时刻，退回整点',
  solarOf('阳历2026年11月28日13时75分').mm === 0);

/* 整条走一遍：截图原文（含阳历那行）→ 盘面该有的东西都在 */
const shot = [
  '占问：这个月业绩能达标吗',
  '时间: 阳历2026年11月28日13时18分',
  '月日:(丙午年)己亥月乙未日(空 辰巳)',
  '震:雷水解        坤为地'
].join('\n');
const r4 = LY.ocrPaipan.parse(shot);
eq('整条 · 阳历年月日时', r4.solar, { y: 2026, m: 11, d: 28, hh: 13, mm: 18 });
eq('整条 · 本卦', r4.benName, '雷水解');
eq('整条 · 日柱', r4.pillars.dayGZ, '乙未');
eq('整条 · 占问不被阳历那行截断', r4.question, '这个月业绩能达标吗');

/* ============================================================
 * 古籍卦例（2026-12-10）
 *
 * 王哥的《刘虹言卦例集整理版.docx》里，每个卦例长这样：
 *   预测策项:婚姻
 *   起卦钥语:与某女有夫妻之缘否?
 *   前提条件:
 *   起卦时间:2008年4月16日辰时
 *   丙辰月丙戌日（午未空）652卦
 *   　　《水风井》 《水山蹇》 六神
 * 与排盘 App 的截图不是一个路子：字段名不同（钥语而非占问）、
 * 多一个「数字卦算字」、卦名夹在书名号里。这一节把这几种写法钉死。
 * ============================================================ */

/* ① 卦名表必须与六十四卦标准写法一字不差。
 * 旧版把「水山蹇」写成「山水蹇」，编辑距离 2 > 容错 1，
 * 于是《水风井》《水山蹇》永远认不出（实测）。 */
(function () {
  const std = (typeof LY.HEXNAMES === 'object') ? Object.keys(LY.HEXNAMES).map(function (k) { return LY.HEXNAMES[k]; }) : null;
  if (std) {
    const miss = std.filter(function (n) { return LY.ocrPaipan.HEX_FULL.indexOf(n) < 0; });
    eq('卦名表与六十四卦表完全一致（不增不减不改写）', miss, []);
  }
})();
ok('卦名表里有「水山蹇」（上坎下艮，不是山水蹇）',
  LY.ocrPaipan.HEX_FULL.indexOf('水山蹇') >= 0);
ok('卦名表里没有「山水蹇」这个错写',
  LY.ocrPaipan.HEX_FULL.indexOf('山水蹇') < 0);

/* ② 起卦钥语 = 占问 */
const GUJI_652 = [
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
].join('\n');
const g1 = LY.ocrPaipan.parse(GUJI_652);
eq('古籍 · 起卦钥语就是占问', g1.question, '与某女有夫妻之缘否?');
eq('古籍 · 本卦（书名号内）', g1.benName, '水风井');
eq('古籍 · 变卦（同一排右边那个）', g1.bianName, '水山蹇');
eq('古籍 · 月柱', g1.pillars.monthGZ, '丙辰');
eq('古籍 · 日柱', g1.pillars.dayGZ, '丙戌');
eq('古籍 · 日柱索引（丙戌=22）', g1.pillars.dayIdx, 22);
eq('古籍 · 公历', g1.solar, { y: 2008, m: 4, d: 16, hh: 0, mm: 0 });
eq('古籍 · 时辰地支（辰时=4）', g1.solarHourZhi, 4);
eq('古籍 · 算字照原文', g1.numCode, '652');
eq('古籍 · 动爻读自算字', g1.dong, [2]);
eq('古籍 · 动爻来源标 numgua', g1.dongFrom, 'numgua');
eq('古籍 · 没有警告', g1.warnings, []);

/* ③ 算字三种写法，各自反推出的卦必须与原文两卦一致 */
function numOf(txt) {
  const r = LY.ocrPaipan.parse(txt);
  return { ben: r.benName, bian: r.bianName, dong: r.dong, code: r.numCode };
}
eq('算字 652（单动）→ 水风井之 水山蹇，二爻动',
  numOf('起卦钥语:某\n丙辰月丙戌日 652卦'), { ben: '水风井', bian: '水山蹇', dong: [2], code: '652' });
eq('算字 263（单动）→ 泽水困 之 泽风大过，三爻动',
  numOf('起卦钥语:某\n丙辰月乙未日 263卦'), { ben: '泽水困', bian: '泽风大过', dong: [3], code: '263' });
eq('算字 68123456（六爻全动）→ 水地比 之 火天大有',
  numOf('起卦钥语:某\n丙辰月丙戌日 68123456卦'), { ben: '水地比', bian: '火天大有', dong: [1, 2, 3, 4, 5, 6], code: '68123456' });
eq('算字 68（静卦）→ 水地比，无变卦',
  numOf('起卦钥语:某\n丙辰月丙戌日 68卦'), { ben: '水地比', bian: null, dong: [], code: '68' });

/* ④ 反算：卦画 + 动爻 → 算字 */
(function () {
  const I = LY.ocrPaipan._internals;
  eq('反算 · 水风井二爻 → 652', I.numGuaCode(I.benBitsOfName('水风井'), [2]), '652');
  eq('反算 · 泽水困三爻 → 263', I.numGuaCode(I.benBitsOfName('泽水困'), [3]), '263');
  eq('反算 · 水地比全动 → 68123456', I.numGuaCode(I.benBitsOfName('水地比'), [1, 2, 3, 4, 5, 6]), '68123456');
  eq('反算 · 水地比静卦 → 68', I.numGuaCode(I.benBitsOfName('水地比'), []), '68');
  /* 六十四卦逐个过一遍：算字反推回来的卦必须是它自己 */
  let bad = [];
  LY.ocrPaipan.HEX_FULL.forEach(function (n) {
    const bits = I.benBitsOfName(n);
    const code = I.numGuaCode(bits, [2]);
    if (I.hexNameOfBits(bits) !== n || code.length !== 3) bad.push(n);
  });
  eq('反算 · 64 卦自反推全部回到自己', bad, []);
})();

/* ⑤ 单字简称：「《蒙》」「《蹇》」「井之蹇」 */
(function () {
  const r = LY.ocrPaipan.parse('《蒙》 之 《蹇》\n丙辰月丙戌日');
  eq('单字简称 · 《蒙》= 山水蒙', r.benName, '山水蒙');
  eq('单字简称 · 《蹇》= 水山蹇', r.bianName, '水山蹇');
  const r2 = LY.ocrPaipan.parse('井之蹇\n丙辰月丙戌日');
  eq('单字简称 · 「井之蹇」本卦', r2.benName, '水风井');
  eq('单字简称 · 「井之蹇」变卦', r2.bianName, '水山蹇');
  /* 有歧义的字绝不能认：「过」既是大过又是小过，「有」既是同人又是有 */
  const I = LY.ocrPaipan._internals;
  ok('歧义单字「过」不进简称表', !('过' in I.HEX_SHORT));
  ok('歧义单字「有」不进简称表', !('有' in I.HEX_SHORT));
  ok('歧义单字「人」不进简称表', !('人' in I.HEX_SHORT));
})();

/* ⑥ 日期不能被当成算字（「2008年4月16日」里的数字满篇都是） */
(function () {
  const r = LY.ocrPaipan.parse('起卦钥语:某\n起卦时间:2008年4月16日辰时\n丙辰月丙戌日（午未空）\n《水风井》 《水山蹇》');
  eq('无算字 · 不会被「16日」后面的数字凑成假算字', r.numCode, '');
  eq('无算字 · 卦名照样认', [r.benName, r.bianName], ['水风井', '水山蹇']);
  ok('无算字 · 反算出一个给对勘用', r.numCodeCalc.length >= 2, r.numCodeCalc);
})();

/* ⑦ 同一排两个卦名必须**都**读到（旧版只读到右边那个） */
(function () {
  const built = LY.ocrPaipan._internals.toRows('《水地比》 《火天大有》');
  const groups = LY.ocrPaipan._internals.groupRows(built.rows);
  const hexes = LY.ocrPaipan._internals.readHexNames(groups);
  eq('并排两卦 · 两个都读到', hexes.map(function (h) { return h.name; }), ['水地比', '火天大有']);
  eq('并排两卦 · 左边是本卦', LY.ocrPaipan._internals.readPair('《水地比》 《火天大有》', hexes),
    { ben: '水地比', bian: '火天大有', how: 'same-row' });
})();

/* ⑧ 六神在**行尾**也要认出动爻（2026-12-10 王哥粘古籍原文踩到）
 *
 * 古籍版式是「爻画 … 六神」——六神在最右边。旧实现只认
 * `comp.indexOf(六神) === 0`，于是整段一行都匹配不上、byGlyph 恒为 null，
 * 动爻只能退回「两卦差异」反推；那次还因为六神名被映射到错的爻位，
 * 算出「动爻 3」（真实是 2），界面多出一条自相矛盾的警告。
 */
(function () {
  const I = LY.ocrPaipan._internals;
  /* 丙戌日、水风井之 水山蹇：真动爻是二爻（父亥○ 那行在最下面第二行） */
  const guji = [
    '起卦钥语:与某女有夫妻之缘否?',
    '起卦时间:2008年4月16日辰时',
    '丙辰月丙戌日（午未空）652卦',
    '《水风井》 《水山蹇》 六神',
    '父子.. 　　  子..　　龙',
    '才戌、 震　  戌、　  玄',
    '孙午：官申.. 　　  申..　　虎',
    '官酉、 　　  申、　  蛇',
    '兄寅：父亥○ 应　  午..　　勾',
    '才丑.. 　　  辰..　　雀'
  ].join('\n');
  const g = I.groupRows(I.toRows(guji).rows);
  eq('六神在行尾 · byGlyph 读到二爻', I.readMovingFromBeasts(g), [2]);

  /* 同一内容把六神挪到行首，结论必须一样 */
  const moved = guji.split('\n').map(function (l) {
    const m = l.match(/([龙玄虎蛇勾雀])\s*$/);
    return m ? m[1] + ' ' + l.replace(/([龙玄虎蛇勾雀])\s*$/, '').trim() : l;
  }).join('\n');
  const g2 = I.groupRows(I.toRows(moved).rows);
  eq('六神在行首 · byGlyph 也是二爻', I.readMovingFromBeasts(g2), [2]);

  /* ⚠ 不能靠六神名推爻位：丙丁日朱雀起初爻、青龙反在上爻。
   * 旧实现写死「青龙=初爻」，遇到这种日干必错。这里用「朱雀在行首」的
   * 排法钉住：行序才是唯一可靠判据。 */
  const zhuque = [
    '雀 父子..', '勾 才戌、', '蛇 官申..',
    '虎 官酉、', '玄 父亥○', '龙 才丑..'
  ].join('\n');
  const g3 = I.groupRows(I.toRows(zhuque).rows);
  eq('不按六神名推爻位 · 朱雀在首行仍是二爻', I.readMovingFromBeasts(g3), [2]);

  /* 全段解析：算字与爻画必须互相印证，不许报警 */
  const r = LY.ocrPaipan.parse(guji);
  eq('古籍原样 · 算字读自原文', r.numCode, '652');
  eq('古籍原样 · 动爻二爻', r.dong, [2]);
  eq('古籍原样 · 零警告', r.warnings, []);

  /* 算字的邻近写法都要认：Word 里敲的整理稿会混全角数字，
   * 也可能写成「数字卦:652」这种带标签的样子 */
  const numOf = function (s) {
    const n = I.readNumGua(I.compactOf(s));
    return n ? n.code : null;
  };
  eq('算字 · 日柱紧邻', numOf('丙辰月丙戌日（午未空）652卦'), '652');
  eq('算字 · 无空亡', numOf('丙辰月丙戌日652卦'), '652');
  eq('算字 · 空格分隔', numOf('丙戌日 652卦'), '652');
  eq('算字 · 全角数字', numOf('丙戌日（午未空）６５２卦'), '652');
  eq('算字 · 写在前面', numOf('652卦 丙辰月丙戌日'), '652');
  eq('算字 · 带标签冒号', numOf('数字卦:652'), '652');
  eq('算字 · 跨行', numOf('丙辰月丙戌日（午未空）\n652卦'), '652');
})();

/* ⑨ 简写形态：王哥 2026-12-10 明确要求这几种也要认
 *
 * ① 完整四行（钥语/前提/起卦时间/干支行）
 * ② 只有两行：钥语 + 干支行（带空亡）
 * ③ 只有两行：钥语 + 干支行（无空亡、双空格隔开算字）
 *
 * 这些简写暴露过两个真问题：
 *   · 占问把整行「丙辰月丙戌日…652卦」一起吃了进去（norm 已去掉换行，
 *     旧正则的 `[^\n]` 收尾形同虚设）
 *   · 没给公历就弹「没认出公历时刻」的红字——卦盘明明全对，纯噪音 */
(function () {
  const three = [
    ['四行完整',
      ['起卦钥语:与某女有夫妻之缘否?', '前提条件:',
       '起卦时间:2008年4月16日辰时', '丙辰月丙戌日（午未空）652卦'].join('\n')],
    ['两行（带空亡）',
      ['起卦钥语:与某女有夫妻之缘否?', '丙辰月丙戌日（午未空）652卦'].join('\n')],
    ['两行（无空亡、双空格）',
      ['起卦钥语:与某女有夫妻之缘否?', '丙辰月丙戌日  652卦'].join('\n')]
  ];
  three.forEach(function (pair) {
    const label = pair[0], text = pair[1];
    const r = LY.ocrPaipan.parse(text);
    eq('简写「' + label + '」· 本卦水风井', r.benName, '水风井');
    eq('简写「' + label + '」· 变卦水山蹇', r.bianName, '水山蹇');
    eq('简写「' + label + '」· 算字读自原文', r.numCode, '652');
    eq('简写「' + label + '」· 动爻二爻', r.dong, [2]);
    /* 占问必须干净：不能把干支行 / 算字吃进来 */
    eq('简写「' + label + '」· 占问不带干支与算字', r.question, '与某女有夫妻之缘否?');
    eq('简写「' + label + '」· 零警告', r.warnings, []);
  });
})();

/* ⑩ 算字的位数规则：前两位=上下卦，第 3 位起每位一个动爻
 *
 * 王哥 2026-12-11 报「2635卦 被读成 635卦」。
 * 根因：旧实现只硬写了两套规则（3 位单动、8 位全动），4 位的「2635」
 * 落进 3 位那条正则时，因为 `2` 后面不紧跟「卦」，正则就从第 2 个字符
 * 起匹配成 `635卦`，把最高位那一口整个丢掉。
 *
 * 教训：算字必须按「整段连续数字」认，绝不可以在数字中间起匹配。
 * 全书 174 处实测，位数分布 2..7 都有（2 位 19、3 位 111、4 位 31、
 * 5 位 11、6 位 2、7 位 1），全部遵循这一条规则。 */
(function () {
  const I = LY.ocrPaipan._internals;
  const codeOf = function (code) {
    const n = I.readNumGua(code + '卦');
    if (!n) return null;
    return { code: n.code, moving: n.moving };
  };

  /* 位数 = 2 + 动爻个数；前后两位绝不能被截掉 */
  eq('算字 2 位 · 68（静卦）', codeOf('68'), { code: '68', moving: [] });
  eq('算字 3 位 · 652', codeOf('652'), { code: '652', moving: [2] });
  eq('算字 4 位 · 2635（王哥报的那个）', codeOf('2635'), { code: '2635', moving: [3, 5] });
  eq('算字 4 位 · 被截成 3 位的反例', I.readNumGua('635卦').code, '635');
  eq('算字 5 位 · 65235', codeOf('65235'), { code: '65235', moving: [2, 3, 5] });
  eq('算字 6 位 · 471234', codeOf('471234'), { code: '471234', moving: [1, 2, 3, 4] });
  eq('算字 7 位 · 2812345', codeOf('2812345'), { code: '2812345', moving: [1, 2, 3, 4, 5] });
  eq('算字 8 位 · 68123456（六爻全动）', codeOf('68123456'), { code: '68123456', moving: [1, 2, 3, 4, 5, 6] });

  /* 动爻位重复或乱序也要能对齐（原文里「4623」这种不按大小写的不少） */
  eq('算字 · 动爻乱序按升序归一', codeOf('4623').moving, [2, 3]);

  /* 全段解析：王哥 2026-12-11 贴的原文 */
  const r = LY.ocrPaipan.parse([
    '起卦钥语:我会不会离婚',
    '前提条件:已经分居三个月。',
    '起卦时间:2006年3月11日戌时',
    '辛卯月己亥日（辰巳空）  2635卦'
  ].join('\n'));
  eq('2635 原文 · 本卦泽水困', r.benName, '泽水困');
  eq('2635 原文 · 变卦雷风恒', r.bianName, '雷风恒');
  eq('2635 原文 · 算字不截位', r.numCode, '2635');
  eq('2635 原文 · 动爻三、五', r.dong, [3, 5]);
  eq('2635 原文 · 零警告', r.warnings, []);
  eq('2635 原文 · 占问干净', r.question, '我会不会离婚');
  eq('2635 原文 · 戌时补上时支', r.solarHourZhi, 10);

  /* 反算必须与正读对称：4 位算字反算回来还是 4 位 */
  const rt = I.numGuaCode(I.benBitsOfName('泽水困'), [3, 5]);
  eq('反算 · 泽水困三五爻 → 2635', rt, '2635');
  eq('反算 · 再读一遍动爻', I.readNumGua(rt + '卦').moving, [3, 5]);

  /* 日期碎片不能当算字（「2008年4月16日」里的 16 形式上是合法静卦） */
  eq('日期 · 2008年4月16日 里的 16 不算算字', I.readNumGua('2008年4月16日'), null);
  eq('日期 · 丙戌日 后面的 68 是真算字', I.readNumGua('丙戌日 68卦').code, '68');
})();

/* ---------- 汇总 ---------- */
console.log('\n截图导入 · 解析层：' + pass + ' 项通过' + (fail ? '，' + fail + ' 项失败' : ''));
if (fail) process.exit(1);
