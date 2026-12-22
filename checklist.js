/* ============================================================
   S&S Entry Checklist engine
   Pure logic: state in -> rows + verdict out. No DOM here.
   Rules come from SS_Strategy_AI_Handoff.md plus the user's
   answers of 2026-12-12 (apex on NQ only, choppy/trend for
   pre-market high/low, SMT = last leg + one symbol sweeps
   (wick/CRT/BOX) while the other does not reach the level,
   IF handling for NQ / ES).
   ============================================================ */
(function (global) {
  'use strict';

  const OPT = {
    range: [['in', 'داخل پری‌مارکت'], ['high', 'سقف پری‌مارکت'], ['low', 'کف پری‌مارکت'], ['del', 'سوئینگ دلیوری'], ['out', 'خارج پری‌مارکت']],
    ext: [['bsl', 'BSL اکسترنال'], ['ssl', 'SSL اکسترنال']],
    extDel: [['bsl', 'BSL'], ['ssl', 'SSL']],
    yesNo: [['yes', 'بله'], ['no', 'خیر']],
    mkt: [['chop', 'چاپ‌چاپ'], ['trend', 'روند / شیفت ۱۵']],
    path: [['cont', 'رسم بلاک · در جهت روند'], ['smt', 'SMT تا بلاک']],
    evChop: [['wick', 'با شدو'], ['crt', 'CRT'], ['box', 'BOX'], ['smt', 'SMT']],
    evTrend: [['brk', 'گرفتن سطح با F'], ['wick', 'سوئیپ با شدو'], ['crt', 'CRT'], ['box', 'BOX'], ['smt', 'SMT']],
    kind: [['sweep', 'سوئیپ'], ['break', 'بریک']],
    sweepType: [['wick', 'با شدو'], ['crt', 'CRT'], ['box', 'BOX'], ['smt', 'SMT']],
    /* v11: wick, CRT and BOX are one choice, "sweep"; SMT stays on its own. */
    kind11: [['sweep', 'سوئیپ'], ['smt', 'SMT'], ['break', 'بریک']],
    evChop11: [['sw', 'سوئیپ'], ['smt', 'SMT']],
    evTrend11: [['brk', 'گرفتن سطح با F'], ['sw', 'سوئیپ'], ['smt', 'SMT']],
    entry: [['fvg', 'FVG'], ['ob', 'Order Block'], ['bb', 'Breaker']],
    delivery: [['fvg', 'FVG'], ['ob', 'Order Block'], ['bb', 'Breaker']],
    bsize: [['normal', 'معمولی'], ['big', 'بزرگ']],
    refine: [['none', 'بدون ریفاین'], ['fvg', 'FVG'], ['ob', 'بلاک کوچک‌تر']],
    fState: [['ok', 'F در NQ و ES سالم است'], ['nqIf', 'F در NQ تبدیل به IF شد'], ['esIf', 'F در ES تبدیل به IF شد'], ['noEs', 'F در ES وجود ندارد']],
    altPoi: [['fvg', 'FVG دیگر در NQ'], ['ob', 'بلاک معتبر در NQ']],
    mss: [['f', 'FVG در لگ MSS'], ['if', 'FVG لگ قبل IF شد']],
    mssType: [['main', 'MSS اصلی'], ['int', 'MSS اینترنال']],
    leg: [['small', 'کوچک'], ['big', 'بزرگ']],
    retS: [['ob', 'OB'], ['bb', 'BB']],
    retB: [['poi', 'POI (OB / FVG / BB)'], ['minor', 'BSL / SSL مینور سوئیپ شد']]
  };

  /* Changing a key clears every key with a higher level. */
  const LEVEL = {
    range: 1, ext: 2, dsExt: 2.5, dsDel: 2.5, p100: 3, kind: 3, mkt: 3.5, sweepType: 3.5, wickAfter: 3.7, b100: 3.5, bF: 3.5, path: 4, event: 4, pmWick: 4.2,
    smtLast: 4.5, smtBoth: 4.5, smtDist: 4.5,
    entry: 5, delivery: 5, bsize: 5.5, refine: 5.7,
    fState: 6, esOk: 6.3, altPoi: 6.5, oppPoi: 6.5, oppNote: 6.7, esLast: 6.4, nqApex: 6.8, esApex: 6.9,
    mssType: 6.95, mss: 7, mssClose: 7, mssInt: 7, leg: 7, ret: 8, ret50: 8.5, pb: 9
  };
  const TOGGLES = ['dsExt', 'dsDel', 'b100', 'bF', 'smtLast', 'smtBoth', 'smtDist', 'esOk', 'esLast', 'mssClose', 'mssInt', 'ret50', 'pb'];

  const label = (list, v) => { const x = list.find(i => i[0] === v); return x ? x[1] : ''; };

  /* Rule version of a checklist. v2 (2026-12-12): every SMT needs the
     "not inside an opposite block/breaker" check. Older saved checklists
     keep the old rule so past trades are not re-graded.
     v3 (2026-12-12): the 1m return zone must sit (at least partly) in the
     correct 50% half of the MSS leg, for small and big legs.
     v4 (2026-12-12): no "MSS leg small/big" and no "block size" questions;
     refine on 5m is a single optional row.
     v5 (2026-12-13): Breaker is no longer a 15m POI (delivery / entry zone).
     SMT: the symbol that takes the level must do it without F (wick, CRT,
     BOX or even several small closes); an SMT in the last leg cancels the
     FVG / OB of that same leg; against a block of an earlier leg the SMT is
     valid only if the block is far enough that TP is reached first.
     v6 (2026-12-13): apex — an F that is apex in NQ is still tradable when
     the same F is NOT apex in ES (cancel only if apex in both). The LAST F
     in ES counts even if NQ has no matching F: if it turned IF, the common
     F below/above it is cancelled for continuation. SMT sweep without F
     includes one, two or more body closes beyond the level.
     v7 (2026-12-13): Breaker is a 15m POI again (pre-market delivery and
     entry zone). 1m: MSS can be the main MSS or an internal MSS; the
     internal one breaks an F / turns the earlier Fs into IF like the main
     one, and PB breaks (entry) before price reaches the main MSS.
     v8 (2026-12-16): correlation with ES is only for FVG, never for blocks.
     Last ES F turned IF cancels the F only: a valid NQ block in the same
     direction is still tradable (or an opposite FVG / BPR as before).
     Reminders: MSS candle must not be an inside bar; an SMT against the
     trade = go breakeven / place no limit.
     v9 (2026-12-16): SMT condition 2 = one symbol reached the level and the
     other one swept it (the sweep must happen in that other symbol).
     v10 (2026-12-21): texts only, scoring unchanged. A new leg ends the POIs
     of the earlier legs (last leg, last F, last block), so the reminder no
     longer says that earlier blocks survive an SMT. A swing inside the
     pre-market is a valid BSL / SSL only when it is external and has a
     delivery behind it.
     v11 (2026-12-22): new start "delivery swing": a BSL / SSL inside the
     pre-market that is external and has an unused delivery behind it (the
     07:00 rule is known to the user and is not asked, on request).
     It counts as a main BSL / SSL, so after its two conditions
     the only questions are sweep or SMT (never a break). It is used when
     price takes it before the pre-market high / low, or after they were taken.
     Everywhere: wick / CRT / BOX became one choice, "sweep" (what happens after
     a wick is a help text, not a question). Saved checklists keep their old
     choices until they are edited; then upgrade() maps them. */
  const RULES_V = 11;
  const OLD_SWEEP = ['wick', 'crt', 'box'];
  function upgrade(s) {
    if (OLD_SWEEP.includes(s.event)) s.event = 'sw';
    if (s.kind === 'sweep' && s.sweepType === 'smt') s.kind = 'smt';
    delete s.sweepType; delete s.wickAfter; delete s.pmWick;
  }
  function set(s, key, value) {
    if ((s._rv || 1) < 11 && ['sweepType', 'wickAfter', 'pmWick'].includes(key)) { s[key] = value; if (key === 'sweepType' && !s.kind) s.kind = 'sweep'; upgrade(s); s._rv = RULES_V; return s; }
    if (key === 'event' && OLD_SWEEP.includes(value)) value = 'sw';
    if (key !== '_model') { if ((s._rv || 1) < 11) upgrade(s); s._rv = RULES_V; }
    const isToggle = TOGGLES.includes(key);
    if (isToggle) s[key] = !s[key];
    else { if (s[key] === value) return s; s[key] = value; }
    const lv = LEVEL[key];
    if (lv !== undefined) Object.keys(LEVEL).forEach(k => { if (LEVEL[k] > lv) delete s[k]; });
    return s;
  }

  /* Direction helpers. level: 'high' | 'low' | 'bsl' | 'ssl' */
  const top = s => s.range === 'high' || s.ext === 'bsl';
  const dirReverse = s => (top(s) ? 'SELL' : 'BUY');
  const dirCont = s => (top(s) ? 'BUY' : 'SELL');

  function evaluate(raw) {
    const s = raw || {};
    const rows = [];
    let open = true;          // previous rows complete
    let cancel = null;        // {text}
    let dir = null;
    const scenario = [];
    let n = 0;

    const row = (title, tf) => {
      const r = { n: ++n, title, tf, groups: [], notes: [], done: false, locked: !open || !!cancel };
      rows.push(r);
      return r;
    };
    const one = (r, key, opts, sub) => r.groups.push({ type: 'one', key, opts, sub, value: s[key] });
    const tog = (r, key, text, sub) => r.groups.push({ type: 'toggle', key, opts: [[key, text]], sub, value: !!s[key] });
    /* Required conditions: shown as a numbered list of checkboxes with a short hint each. */
    const conds = (r, title, items) => r.groups.push({ type: 'conds', title, opts: items.map(i => [i[0], i[1]]), hints: items.map(i => i[2] || ''), values: items.map(i => !!s[i[0]]) });
    const v4 = (s._rv || 1) >= 4;
    const v5 = (s._rv || 1) >= 5;
    const v6 = (s._rv || 1) >= 6;
    const v7 = (s._rv || 1) >= 7;
    const v8 = (s._rv || 1) >= 8;
    const v9 = (s._rv || 1) >= 9;
    const v10 = (s._rv || 1) >= 10;
    const v11 = (s._rv || 1) >= 11;
    const SMT_RISK = 'SMT همیشه SMT است. اگر خلاف معامله‌ات رخ داد: معامله را فری کن؛ اگر هنوز ورود نداده، لیمیت نگذار. به ریسکش نمی‌ارزد.';
    /* v5: Breaker is not a 15m POI any more (kept for older checklists). */
    const noBB = list => (v5 && !v7 ? list.filter(o => o[0] !== 'bb') : list);
    const SMT_LAST = 'اگر در لگ آخر SMT شکل بگیرد، FVG و OB همین لگ آخر نقض می‌شوند؛ روی آن‌ها معامله نمی‌کنیم و با SMT معامله می‌کنیم. ' + (v10 ? 'با لگ جدید، POIهای لگ قبل دیگر اعتبار ندارند.' : 'بلاک لگ‌های قبلی با SMT نقض نمی‌شود.');
    const finish = (r, ok) => { r.done = !!ok && !r.locked; open = open && r.done; };

    /* ---------- 1. Range ---------- */
    const r1 = row('قیمت کجاست؟', '15m');
    one(r1, 'range', OPT.range);
    if (s.range) scenario.push(label(OPT.range, s.range));

    if (!s.range) { finish(r1, false); return done(); }

    /* ---------- Inside pre-market ---------- */
    if (s.range === 'in') {
      finish(r1, true);
      const r = row('دلیوری‌ام چیه؟', '15m');
      one(r, 'delivery', noBB(OPT.delivery));
      r.notes.push({ kind: 'info', text: v10 ? 'داخل محدوده: دلیوری FVG، OB یا Breaker. سوئینگ داخل پری‌مارکت فقط وقتی BSL/SSL معتبر است که اکسترنال باشد و پشتش دلیوری باشد.' : v5 && !v7 ? 'داخل محدوده فقط دلیوری FVG یا OB؛ BSL/SSL جدید برای سوئیپ رسم نمی‌شود.' : 'داخل محدوده فقط دلیوری FVG، OB یا Breaker؛ BSL/SSL جدید برای سوئیپ رسم نمی‌شود.' });
      if (s.delivery) scenario.push('دلیوری ' + label(OPT.delivery, s.delivery));
      finish(r, !!s.delivery);
      return oneMinute();
    }

    /* ---------- Outside: choose POI first ---------- */
    let rEvent;
    if (s.range === 'del') {
      finish(r1, true);
      scenario.length = 0;    // the level name below says it all
      const rp = row('کدام سوئینگ؟', '15m');
      one(rp, 'ext', OPT.extDel);
      conds(rp, 'شرط‌های سوئینگ دلیوری · همه لازم است', [
        ['dsExt', 'اکسترنال است'],
        ['dsDel', 'پشتش دلیوری استفاده‌نشده است', 'F یا بلاکی که ۵۰٪ آن هنوز تاچ نشده.']
      ]);
      rp.notes.push({ kind: 'info', text: 'این سوئینگ مثل BSL / SSL اصلی است؛ فرقی ندارد قیمت قبل از سقف و کف پری‌مارکت آن را بگیرد یا بعد از آن‌ها.' });
      scenario.push('سوئینگ دلیوری' + (s.ext ? ' ' + label(OPT.extDel, s.ext) : ''));
      finish(rp, !!s.ext && !!s.dsExt && !!s.dsDel);
      rEvent = row('چه شد؟', '15m');
    } else if (s.range === 'out') {
      finish(r1, true);
      const rp = row('POI ام چیه؟', '15m');
      one(rp, 'ext', OPT.ext);
      if (s.ext) scenario.push(label(OPT.ext, s.ext));
      finish(rp, !!s.ext);
      rEvent = row('چه شد؟', '15m');
    } else {
      rEvent = r1;            // high / low: the event lives in row 1
      rEvent.title = 'سطح پری‌مارکت گرفته شد؛ چه شد؟';
    }

    let needZone = false;     // entry is an FVG that needs the correlation check
    let ok = false;
    const r = rEvent;
    if (r.locked) { finish(r, false); return done(); }

    /* Every SMT: last leg + one symbol reaches the level and the other sweeps it
       (up to v8: one symbol sweeps while the other does not reach),
       and it is not inside an opposite block/breaker with room to get free. */
    const smtBlock = (oldDistance) => {
      if (v8) {
        /* v8 display: short labels, no hints (a checklist is not the place for explanations). */
        conds(r, 'شرط‌های SMT · همه لازم است', [
          ['smtLast', 'در لگ آخر است'],
          ['smtBoth', v9 ? 'یک نماد به سطح رسید و نماد دیگر سوئیپ کرد' : 'یک نماد سطح را بدون F گرفت و نماد دیگر نرسید'],
          ['smtDist', 'قیمت داخل اوردر بلاک نیست']
        ]);
        return !!s.smtLast && !!s.smtBoth && !!s.smtDist;
      }
      if (v6) {
        conds(r, 'شرط‌های SMT · همه لازم است', [
          ['smtLast', 'در لگ آخر است', 'SMT در لگ آخر، FVG و OB همان لگ آخر را نقض می‌کند؛ با SMT معامله می‌کنیم.'],
          ['smtBoth', 'یک نماد سطح را بدون F گرفت (شدو / CRT / BOX / یک یا چند کلوز بدون F) و نماد دیگر نرسید', 'کلوز زیر SSL یا بالای BSL بدون F هم سوئیپ است و SMT معتبر است (قانون «دو کلوز پشت شدو = کنسل» مخصوص مسیر شدو است). نمادی که سطح را گرفت F گذاشت؟ سوئیپ نیست؛ SMT نداریم.'],
          ['smtDist', 'بلاک مخالفِ لگ‌های قبل نزدیک نیست؛ آن‌قدر فاصله هست که TP قبل از بلاک گرفته شود', 'قیمت داخل یا نزدیک بلاک است؟ SMT فیل است؛ در بلاک معامله می‌کنیم.']
        ]);
        return !!s.smtLast && !!s.smtBoth && !!s.smtDist;
      }
      if (v5) {
        conds(r, 'شرط‌های SMT · همه لازم است', [
          ['smtLast', 'در لگ آخر است', 'SMT در لگ آخر، FVG و OB همان لگ آخر را نقض می‌کند؛ با SMT معامله می‌کنیم.'],
          ['smtBoth', 'یک نماد سطح را بدون F گرفت (شدو / CRT / BOX / چند کلوز بدون F) و نماد دیگر نرسید', 'نمادی که سطح را گرفت F گذاشت؟ سوئیپ نیست؛ SMT نداریم.'],
          ['smtDist', 'بلاک مخالفِ لگ‌های قبل نزدیک نیست؛ آن‌قدر فاصله هست که TP قبل از بلاک گرفته شود', 'قیمت داخل یا نزدیک بلاک است؟ SMT فیل است؛ در بلاک معامله می‌کنیم.']
        ]);
        return !!s.smtLast && !!s.smtBoth && !!s.smtDist;
      }
      const needDist = (s._rv || 1) >= 2 || oldDistance;
      const items = [
        ['smtLast', 'در لگ آخر است'],
        ['smtBoth', 'یک نماد سوئیپ کرد (شدو / CRT / BOX) و نماد دیگر نرسید', 'نماد دیگر با دو کلوز بدنه از سطح رد شد؟ سوئیپ نیست؛ SMT نداریم.']
      ];
      if (needDist) items.push(['smtDist', 'داخل بلاک یا بریکر مخالف نیست و تا آن جای فری شدن هست', 'قیمت داخل بلاک یا بریکر است؟ اولویت با بلاک/بریکر؛ معامله خلاف جهت ممنوع.']);
      conds(r, 'شرط‌های SMT · همه لازم است', items);
      return !!s.smtLast && !!s.smtBoth && (!needDist || !!s.smtDist);
    };
    /* Wick sweep: valid only if price comes back, or makes CRT/BOX beyond the wick;
       two 15m body closes beyond the wick cancel the scenario. */
    const wickBlock = (key) => {
      const side = top(s) ? 'بالای' : 'پایین';
      one(r, key, [['held', 'قیمت برگشت و ' + side + ' شدو نرفت'], ['crtbox', side + ' شدو زد و CRT یا BOX شد'], ['closed', 'دو کلوز بدنه ' + side + ' شدو']], 'بعد از شدو چه شد؟ (۱۵ دقیقه)');
      r.notes.push({ kind: 'info', text: 'اگر قیمت ' + side + ' شدو بزند، یا باید CRT بشود یا BOX. دو کلوز بدنه ' + side + ' شدو = کنسل؛ منتظر سناریوی جدید.' });
      if (s[key] === 'closed') cancel = { text: 'دو کلوز بدنه ' + side + ' شدو · سناریو کنسل. منتظر سناریوی جدید.' };
      if (s[key] === 'crtbox') scenario.push('CRT/BOX بعد از شدو');
      return s[key] === 'held' || s[key] === 'crtbox';
    };
    const sweepNote = () => {
      const side = top(s) ? 'بالای' : 'پایین';
      r.notes.push({ kind: 'info', text: 'سوئیپ یعنی با شدو، CRT یا BOX. اگر با شدو بود و قیمت دوباره ' + side + ' شدو زد، باید CRT یا BOX بشود؛ دو کلوز بدنه ' + side + ' شدو = کنسل، منتظر سناریوی جدید.' });
    };
    const entryBlock = (in5m, noFvg) => {
      one(r, 'entry', noBB(noFvg ? OPT.entry.filter(o => o[0] !== 'fvg') : OPT.entry), 'ناحیه ورود');
      const isBlock = s.entry === 'ob' || s.entry === 'bb';
      if (isBlock) r.notes.push({ kind: 'info', text: v5 && !v7 ? 'بلاک تا وقتی فیل نشده و پشتش کلوز نخورده معتبر است؛ ورود دوم و سوم هم ممکن است.' : 'بلاک یا بریکر تا وقتی فیل نشده و پشتش کلوز نخورده معتبر است؛ ورود دوم و سوم هم ممکن است.' });
      if (v5 && (s.entry === 'ob' || (v7 && s.entry === 'bb'))) r.notes.push({ kind: 'remind', text: 'قبل از ورود، ES را نگاه کن. ' + SMT_LAST });
      if (isBlock && in5m) return true;   // block already drawn on 5m
      if (isBlock && v4) {
        one(r, 'refine', OPT.refine, 'ریفاین در ۵ دقیقه (اختیاری)');
        if (s.refine && s.refine !== 'none') scenario.push('ریفاین ' + label(OPT.refine, s.refine));
        return true;
      }
      if (isBlock) {
        one(r, 'bsize', OPT.bsize, 'اندازه بلاک');
        if (s.bsize === 'big') one(r, 'refine', OPT.refine, 'ریفاین در ۵ دقیقه (اختیاری)');
        if (s.refine && s.refine !== 'none') scenario.push('ریفاین ' + label(OPT.refine, s.refine));
        return s.bsize === 'normal' || (s.bsize === 'big' && !!s.refine);
      }
      if (s.entry === 'fvg') { needZone = true; return true; }
      return false;
    };

    /* Break: block is valid if price ran >100 pips OR left an F at the moment of the break.
       Both can be true; then the block and the F are both drawn. */
    const breakBlock = (has100) => {
      if (!has100) tog(r, 'b100', 'عبور بیش از ۱۰۰ پیپ با کلوز بدنه', 'نوع بریک (هر کدام که درست است)');
      tog(r, 'bF', 'شکست با F', has100 ? 'لحظه شکست F هم گذاشت؟ (اختیاری)' : null);
      const p100 = has100 || !!s.b100, pF = !!s.bF;
      if (!p100 && !pF) return false;
      r.notes.push({ kind: 'info', text: 'بلاک معتبر است و رسم می‌شود.' + (p100 && pF ? ' علاوه بر بلاک، F هم رسم می‌شود.' : '') + (p100 ? ' CRT و BOX برای خلاف جهت حذف‌اند.' : '') });
      if (p100 && !has100) scenario.push('عبور بیش از ۱۰۰ پیپ با کلوز بدنه');
      if (pF) scenario.push('شکست با F');
      let res = false;
      const cont = () => { scenario.push('در جهت روند'); dir = dirCont(s); return entryBlock(false, !pF); };
      if (p100) {
        one(r, 'path', OPT.path, 'مسیر معامله');
        if (s.path === 'cont') res = cont();
        if (s.path === 'smt') { res = smtBlock(true); dir = dirReverse(s); scenario.push('SMT تا بلاک'); }
      } else res = cont();
      return res;
    };

    if (v11 && (s.range === 'out' || s.range === 'del')) {
      const del = s.range === 'del';
      one(r, 'kind', del ? OPT.evChop11.map(o => (o[0] === 'sw' ? ['sweep', o[1]] : o)) : OPT.kind11);
      if (s.kind === 'sweep') { dir = dirReverse(s); scenario.push('سوئیپ'); sweepNote(); ok = true; }
      else if (s.kind === 'smt') { dir = dirReverse(s); scenario.push('SMT'); ok = smtBlock(false); }
      else if (s.kind === 'break' && !del) ok = breakBlock(false);
    } else if (s.range === 'out') {
      /* Outside: first sweep or break. */
      one(r, 'kind', OPT.kind, 'سوئیپ شد یا بریک؟');
      if (s.kind === 'sweep') {
        one(r, 'sweepType', OPT.sweepType, 'نوع سوئیپ');
        const st = s.sweepType;
        if (st) { dir = dirReverse(s); scenario.push('سوئیپ ' + label(OPT.sweepType, st)); }
        if (st === 'wick') ok = wickBlock('wickAfter');
        else if (st === 'smt') ok = smtBlock(false);
        else if (st) ok = true;
      } else if (s.kind === 'break') {
        ok = breakBlock(false);
      }
    } else {
    one(r, 'p100', OPT.yesNo, 'عبور بیش از ۱۰۰ پیپ با کلوز بدنه؟');
    if (s.p100 === 'yes') {
      ok = breakBlock(true);
    } else if (s.p100 === 'no') {
      one(r, 'mkt', OPT.mkt, 'نوع بازار قبل از گرفتن سطح');
      if (s.mkt === 'chop') {
        r.notes.push({ kind: 'info', text: 'بازار چاپ‌چاپ: روی سوئیپ معامله می‌کنیم؛ F مهم نیست.' });
        one(r, 'event', v11 ? OPT.evChop11 : OPT.evChop, 'چه شد؟');
      } else if (s.mkt === 'trend') {
        r.notes.push({ kind: 'info', text: 'بازار روند: اگر سطح با F گرفته شد، روی F معامله می‌کنیم. اگر بدون F گرفته شد و سوئیپ شد (شدو، CRT یا BOX)، سوئیپ معتبر است.' });
        one(r, 'event', v11 ? OPT.evTrend11 : OPT.evTrend, 'چه شد؟');
      }
      if (s.mkt) scenario.push(label(OPT.mkt, s.mkt));
      const ev = s.event;
      if (ev === 'crt' || ev === 'box') { dir = dirReverse(s); scenario.push(ev.toUpperCase()); ok = true; }
      else if (ev === 'sw') { dir = dirReverse(s); scenario.push('سوئیپ'); sweepNote(); ok = true; }
      else if (ev === 'wick') { dir = dirReverse(s); scenario.push('سوئیپ با شدو'); ok = wickBlock('pmWick'); }
      else if (ev === 'smt') { ok = smtBlock(false); dir = dirReverse(s); scenario.push('SMT'); }
      else if (ev === 'brk') { dir = dirCont(s); scenario.push('گرفتن با F'); ok = entryBlock(); }
    }
    }
    if (ok && dir && s.path === 'smt') r.notes.push({ kind: 'dir', text: 'جهت: ' + dir + ' · تا بلاک' });
    finish(r, ok);

    /* ---------- Entry zone (FVG + correlation) ---------- */
    if (needZone) {
      const z = row('ناحیه ورود · اعتبار F', '15m');
      if (z.locked) { finish(z, false); return done(); }
      one(z, 'fState', v6 ? OPT.fState.map(o => o[0] === 'esIf' ? ['esIf', 'آخرین F در ES تبدیل به IF شد (حتی اگر در NQ نباشد)'] : o) : OPT.fState, 'وضعیت F');
      let zok = false;
      let apex = false;           // we will trade an FVG in NQ -> ask apex
      if (s.fState === 'ok' && v6) {
        conds(z, 'شرط آخرین F', [['esLast', 'آخرین F در ES (حتی اگر در NQ نباشد) IF نشده', 'آخرین F در ES، بالاتر یا پایین‌تر از F مشترک، IF شده؟ F مشترک برای ادامه‌دهنده کنسل است؛ «آخرین F در ES تبدیل به IF شد» را انتخاب کن.']]);
        if (s.esLast) apex = true;
      } else if (s.fState === 'ok') { apex = true; }
      else if (s.fState === 'nqIf') {
        tog(z, 'esOk', 'F در ES سالم است', 'شرط لازم');
        if (s.esOk) one(z, 'altPoi', OPT.altPoi, 'ناحیه جایگزین در NQ');
        else z.notes.push({ kind: 'info', text: 'فقط وقتی F در ES سالم باشد، دنبال ناحیه جایگزین (FVG دیگر یا بلاک معتبر) می‌گردیم.' });
        if (s.altPoi === 'fvg') apex = true;
        if (s.altPoi === 'ob') zok = true;
      } else if (s.fState === 'noEs') {
        cancel = { text: 'عدم همبستگی · F نزدک معتبر نیست. سناریو کنسل.' };
      } else if (s.fState === 'esIf') {
        const opp = dir === 'BUY' ? 'نزولی' : 'صعودی';
        if (v8) {
          z.notes.push({ kind: 'warn', text: 'F کنسل شد، نه بلاک · همبستگی فقط برای F است. بلاک معتبر NQ در همان جهت هنوز قابل معامله است؛ یا در NQ دنبال POI ' + opp + ' باش.' });
          one(z, 'oppPoi', [['ob', 'بلاک معتبر در NQ · همان جهت'], ['fvg', 'FVG ' + opp], ['bpr', 'ناحیه BPR ' + opp]], 'ناحیه بعدی در NQ');
        } else {
          z.notes.push({ kind: 'warn', text: 'ادامه‌دهنده کنسل شد · در NQ دنبال POI ' + opp + ' باش.' });
          one(z, 'oppPoi', [['fvg', 'FVG ' + opp], ['bpr', 'ناحیه BPR']], 'POI ' + opp + ' در NQ');
        }
        if (s.oppPoi && s.oppPoi !== 'ob') dir = dir === 'BUY' ? 'SELL' : 'BUY';
        if (s.oppPoi === 'ob') zok = true;
        if (s.oppPoi === 'fvg') apex = true;
        if (s.oppPoi === 'bpr') zok = true;
      }
      if (apex && v6) {
        one(z, 'nqApex', OPT.yesNo, 'این F در NQ رأس است؟');
        if (s.nqApex === 'yes') {
          one(z, 'esApex', OPT.yesNo, 'همین F در ES هم رأس است؟');
          if (s.esApex === 'yes') cancel = { text: 'F در NQ و ES هر دو رأس است · اجازه معامله نداریم.' };
          if (s.esApex === 'no') { zok = true; z.notes.push({ kind: 'info', text: 'F در NQ رأس است ولی در ES رأس نیست · با توجه به ES روی همین F معامله مجاز است.' }); }
        }
        if (s.nqApex === 'no') zok = true;
      } else if (apex) {
        one(z, 'nqApex', OPT.yesNo, 'این F در NQ رأس است؟');
        if (s.nqApex === 'yes') cancel = { text: 'F در NQ رأس است · اجازه معامله نداریم.' };
        if (s.nqApex === 'no') zok = true;
      }
      if (s.fState === 'ok' || s.altPoi === 'fvg' || s.oppPoi === 'fvg') {
        z.notes.push({ kind: 'remind', text: v5 ? 'موقع برگشت قیمت به F، ES را نگاه کن: SMT جدید در لگ آخر = F کنسل و با SMT معامله می‌کنیم.' : 'موقع برگشت قیمت به F، ES را نگاه کن: SMT جدید = F کنسل.' });
      }
      if (s.fState) scenario.push(label(OPT.fState, s.fState) + (s.oppPoi === 'ob' ? ' → بلاک معتبر NQ در همان جهت' : s.oppPoi ? ' → ' + (s.oppPoi === 'bpr' ? 'BPR' : 'FVG') + ' خلاف جهت' : '') + (s.altPoi ? ' → ' + label(OPT.altPoi, s.altPoi) : ''));
      finish(z, zok && !cancel);
    }
    return oneMinute();

    /* ---------- 1-minute confirmation ---------- */
    function oneMinute() {
      if (cancel) return done();
      const m = row('MSS معتبر', '1m');
      if (v7) {
        one(m, 'mssType', OPT.mssType, 'نوع MSS');
        if (s.mssType) scenario.push(label(OPT.mssType, s.mssType));
        one(m, 'mss', OPT.mss, s.mssType === 'int' ? 'مثل MSS اصلی: F شکست یا Fهای قبل IF شد' : null);
        const c = [['mssClose', 'کلوز بدنه پشت آخرین شدو', 'شدوی بلندتر جدید آمد؟ مرجع، آخرین شدو است.']];
        if (s.mssType === 'int') c.push(['mssInt', 'قبل از رسیدن به MSS اصلی، PB شکست و ورود داد', 'قیمت اول به MSS اصلی رسید؟ این MSS اینترنال نیست؛ «MSS اصلی» را انتخاب کن.']);
        conds(m, s.mssType === 'int' ? 'شرط‌های MSS اینترنال' : 'شرط MSS', c);
        if (v8) m.notes.push({ kind: 'remind', text: 'دقت کن: کندل MSS باید واضح باشد و اینساید بار نباشد.' });
        if (v8 && s.mssType === 'int') m.notes.push({ kind: 'remind', text: SMT_RISK });
        finish(m, !!s.mssType && !!s.mss && !!s.mssClose && (s.mssType !== 'int' || !!s.mssInt));
        /* Internal MSS: PB already broke before the main MSS = entry. No 50% return / PB rows. */
        if (s.mssType === 'int') {
          m.notes.push({ kind: 'info', text: 'MSS اینترنال: ورود همان شکست PB قبل از MSS اصلی است؛ مرحلهٔ برگشت ۵۰٪ و شکست PB جداگانه نداریم.' });
          return done();
        }
      } else if (v4) {
        one(m, 'mss', OPT.mss);
        conds(m, 'شرط MSS', [['mssClose', 'کلوز بدنه پشت آخرین شدو', 'شدوی بلندتر جدید آمد؟ مرجع، آخرین شدو است.']]);
        finish(m, !!s.mss && !!s.mssClose);
      } else {
        one(m, 'mss', OPT.mss);
        tog(m, 'mssClose', 'کلوز بدنه پشت آخرین شدو');
        one(m, 'leg', OPT.leg, 'لگ MSS');
        finish(m, !!s.mss && !!s.mssClose && !!s.leg);
      }

      const big = s.leg === 'big';
      const need50 = (s._rv || 1) >= 3;     // v3: 50% half matters for small legs too
      const b = row(big || need50 ? 'برگشت در نیمه درست ۵۰٪' : 'قیمت برگشت به', '1m');
      if (need50) {
        /* v3: same zones for small and big legs; minor liquidity follows direction. */
        const minor = dir === 'SELL' ? 'BSL مینور' : dir === 'BUY' ? 'SSL مینور' : 'BSL / SSL مینور';
        one(b, 'ret', [['bb', 'BB'], ['ob', 'OB'], ['fvg', 'FVG'], ['minor', minor]]);
      } else one(b, 'ret', big ? OPT.retB : OPT.retS);
      if (need50) {
        const half = dir === 'BUY' ? 'زیر ۵۰٪ (دیسکانت)' : dir === 'SELL' ? 'بالای ۵۰٪ (دیسکانت)' : 'در نیمه درست · دیسکانت (BUY زیر ۵۰٪، SELL بالای ۵۰٪)';
        if (v4) conds(b, 'شرط ۵۰٪', [['ret50', 'حداقل بخشی از این ناحیه ' + half + ' لگ MSS است', 'یه قسمت کافیه، نه همه‌اش. هیچ بخشی در نیمه درست نیست؟ PB همان‌جا ورود نیست؛ صبر تا لگ بزرگ‌تر شود یا قیمت به نقدینگی مینور / OB داخل نیمه درست برسد.']]);
        else {
          tog(b, 'ret50', 'حداقل بخشی از این ناحیه ' + half + ' لگ MSS است');
          b.notes.push({ kind: 'info', text: 'کافی است یه قسمت از ناحیه در نیمه درست باشد، نه همه‌اش. اگر هیچ بخشی از بریکر/بلاک در نیمه درست نیست، روی شکست PB همان‌جا وارد نمی‌شویم؛ صبر می‌کنیم تا لگ بزرگ‌تر شود، یا قیمت به سل‌ساید/بای‌ساید یا Order Block داخل نیمه درست برسد.' });
        }
      } else if (big) b.notes.push({ kind: 'info', text: 'کافی است بخشی از POI در نیمه درست باشد و قیمت داخل همان POI برسد.' });
      finish(b, !!s.ret && (!need50 || !!s.ret50));

      const p = row('شکست PB', '1m');
      if (v4) conds(p, 'شرط ورود', [['pb', 'کلوز بدنه پشت آخرین شدو', 'سوئینگ جدید ساخته شد؟ مرجع PB آپدیت می‌شود.']]);
      else tog(p, 'pb', 'کلوز بدنه پشت آخرین شدو');
      if (v8) p.notes.push({ kind: 'remind', text: SMT_RISK });
      finish(p, !!s.pb);
      return done();
    }

    function done() {
      const ready = !cancel && rows.length > 0 && rows.every(x => x.done) && (rows[rows.length - 1].title === 'شکست PB' || (s.mssType === 'int' && rows[rows.length - 1].title === 'MSS معتبر'));
      const progress = rows.filter(x => x.done).length;
      return {
        rows, cancel, ready, direction: dir,
        scenario: scenario.filter(Boolean).join(' · '),
        progress, total: ready ? rows.length : Math.max(rows.length, 4)
      };
    }
  }

  /* ---------------- Models ----------------
     poi     : main model (the engine above)
     crt48 / cisd48 / mss48 : archived models 1–3 from the old journal,
               kept as simple step lists so old trades still read back */
  const ARCHIVE = {
    crt48: { label: 'مدل ۱ | CRT / BOX', steps: [
      ['Liquidity / POI', '15m', ['BSL', 'SSL']], ['مدل تأیید ۱۵ دقیقه', '15m', ['CRT', 'BOX']],
      ['تأیید یک‌دقیقه‌ای', '1m', ['CISD', 'MSS']], ['پولبک به ۵۰٪', '1m', ['قیمت به ۵۰٪ لگ ایجادکننده CISD / MSS برگشت']],
      ['وضعیت Follow Through', '1m', ['سه کلوز متوالی؛ SR الزامی است', 'یک یا دو کلوز؛ SR الزامی نیست']],
      ['Stop Run', '1m', ['نقدینگی سوئینگِ بعد از پولبک گرفته شد', 'SR الزامی نبود']], ['شکست PB', '1m', ['✓']]] },
    cisd48: { label: 'مدل ۲ | iFVG + CISD / MSS', steps: [
      ['Liquidity / POI', '15m', ['SSL', 'BSL', 'FVG', 'iFVG', 'OB', 'RJB']],
      ['iFVG سپس CISD / MSS', '1m', ['FVGهای مرتبط ابتدا iFVG شدند', 'CISD تأیید شد', 'MSS تأیید شد']],
      ['بلاک قبل از CISD', '1m', ['دارد', 'ندارد']], ['بازگشت قیمت به', '1m', ['OB', 'BB']], ['شکستن Propulsion Block', '1m', ['✓']]] },
    mss48: { label: 'مدل ۳ | MSS + FVG', steps: [
      ['همبستگی', '15m', ['رفتار NQ و ES همبستگی دارد']], ['Liquidity / POI', '15m', ['SSL', 'BSL', 'FVG', 'iFVG', 'OB', 'RJB']],
      ['MSS با FVG و کلوز بدنه تأیید شد', '1m', ['✓']], ['قبل از FVG، بلاک تشکیل شده؟', '1m', ['بله، بلاک دارد', 'خیر، فقط FVG']],
      ['بازگشت قیمت', '1m', ['قیمت به بلاک برگشت', 'قیمت به FVG برگشت']], ['شکست PB', '1m', ['با کلوز بدنه، شدوی بلاک شکسته شد']]] }
  };
  const MODELS = {
    poi: { label: 'Pre-Market Swing + POI Model', short: 'Swing + POI', main: true },
    crt48: { label: ARCHIVE.crt48.label, archived: true },
    cisd48: { label: ARCHIVE.cisd48.label, archived: true },
    mss48: { label: ARCHIVE.mss48.label, archived: true }
  };
  /* Trades imported from the old journal keep their original checklist in t.legacy;
     here they only carry a label. */
  const LEGACY = {
    standard: 'چک‌لیست استراتژی (قدیمی)', owner57: 'Pre-Market Swing Model (قدیمی)', owner104: 'Pre-Market Swing + POI (نسخه قبلی)',
    cisd24: 'چک‌لیست ورود iFVG / CISD / MSS (قدیمی)', crt24: 'CRT / BOX (قدیمی)',
    crt48: 'مدل ۱ | CRT / BOX', cisd48: 'مدل ۲ | iFVG + CISD / MSS', mss48: 'مدل ۳ | MSS + FVG',
    crt47: 'مدل ۱ | CRT / BOX', cisd47: 'مدل ۲ | iFVG + CISD / MSS', mss47: 'مدل ۳ | MSS + FVG'
  };
  MODELS.legacy = { label: 'چک‌لیست ژورنال قبلی', legacy: true };
  const modelOf = s => (s && MODELS[s._model] ? s._model : 'poi');

  function evaluateArchive(id, s) {
    const rows = []; let open = true; const picked = [];
    ARCHIVE[id].steps.forEach(([title, tf, items], i) => {
      const r = { n: i + 1, title, tf, groups: [], notes: [], locked: !open };
      const keys = items.map((_, j) => 'a' + i + '_' + j);
      r.groups.push({ type: 'toggle', key: null, opts: items.map((t, j) => [keys[j], t]), values: keys.map(k => !!s[k]), multi: true });
      r.done = !r.locked && keys.some(k => s[k]);
      items.forEach((t, j) => { if (s[keys[j]] && t !== '✓') picked.push(t); });
      open = open && r.done; rows.push(r);
    });
    const ready = rows.every(r => r.done);
    return { rows, cancel: null, ready, direction: null, scenario: MODELS[id].label + (picked.length ? ' · ' + picked.slice(0, 4).join(' · ') : ''), progress: rows.filter(r => r.done).length, total: rows.length };
  }
  function evaluateModel(s) {
    const m = modelOf(s);
    if (m === 'poi') return evaluate(s);
    if (ARCHIVE[m]) return evaluateArchive(m, s);
    if (m === 'legacy') return { rows: [], cancel: null, ready: false, direction: null, scenario: LEGACY[s.setup] || 'چک‌لیست قدیمی', progress: 0, total: 1, legacy: true };
    return { rows: [], cancel: null, ready: false, direction: null, scenario: MODELS[m].label, progress: 0, total: 1, pending: true };
  }
  function setModel(s, key, value) {
    if (modelOf(s) === 'poi') return set(s, key, value);
    s[key] = !s[key]; return s;
  }

  global.SSChecklist = { evaluate: evaluateModel, set: setModel, OPT, LEVEL, MODELS, modelOf, LEGACY };
})(window);
