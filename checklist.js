/* ============================================================
   S&S Entry Checklist engine
   Pure logic: state in -> rows + verdict out. No DOM here.
   Rules come from SS_Strategy_AI_Handoff.md plus the user's
   answers of 2026-12-12 (apex on NQ only, choppy/trend for
   pre-market high/low, SMT = last leg + sweep in both symbols,
   IF handling for NQ / ES).
   ============================================================ */
(function (global) {
  'use strict';

  const OPT = {
    range: [['in', 'داخل پری‌مارکت'], ['high', 'سقف پری‌مارکت'], ['low', 'کف پری‌مارکت'], ['out', 'خارج پری‌مارکت']],
    ext: [['bsl', 'BSL اکسترنال'], ['ssl', 'SSL اکسترنال']],
    yesNo: [['yes', 'بله'], ['no', 'خیر']],
    mkt: [['chop', 'چاپ‌چاپ'], ['trend', 'روند / شیفت ۱۵']],
    path: [['cont', 'رسم بلاک · در جهت روند'], ['smt', 'SMT تا بلاک']],
    evChop: [['crt', 'CRT'], ['box', 'BOX'], ['smt', 'SMT']],
    evTrend: [['brk', 'گرفتن سطح با F'], ['smt', 'SMT']],
    kind: [['sweep', 'سوئیپ'], ['break', 'بریک']],
    sweepType: [['wick', 'با شدو'], ['crt', 'CRT'], ['box', 'BOX'], ['smt', 'SMT']],
    entry: [['fvg', 'FVG'], ['ob', 'Order Block']],
    delivery: [['fvg', 'FVG'], ['ob', 'Order Block']],
    bsize: [['normal', 'معمولی'], ['big', 'بزرگ']],
    refine: [['none', 'بدون ریفاین'], ['fvg', 'FVG'], ['ob', 'بلاک کوچک‌تر']],
    fState: [['ok', 'F در NQ و ES سالم است'], ['nqIf', 'F در NQ تبدیل به IF شد'], ['esIf', 'F در ES تبدیل به IF شد'], ['noEs', 'F در ES وجود ندارد']],
    altPoi: [['fvg', 'FVG دیگر در NQ'], ['ob', 'بلاک معتبر در NQ']],
    mss: [['f', 'FVG در لگ MSS'], ['if', 'FVG لگ قبل IF شد']],
    leg: [['small', 'کوچک'], ['big', 'بزرگ']],
    retS: [['ob', 'OB'], ['bb', 'BB']],
    retB: [['poi', 'POI (OB / FVG / BB)'], ['minor', 'BSL / SSL مینور سوئیپ شد']]
  };

  /* Changing a key clears every key with a higher level. */
  const LEVEL = {
    range: 1, ext: 2, p100: 3, kind: 3, mkt: 3.5, sweepType: 3.5, wickAfter: 3.7, b100: 3.5, bF: 3.5, path: 4, event: 4,
    smtLast: 4.5, smtBoth: 4.5, smtDist: 4.5,
    entry: 5, delivery: 5, bsize: 5.5, refine: 5.7,
    fState: 6, esOk: 6.3, altPoi: 6.5, oppPoi: 6.5, oppNote: 6.7, nqApex: 6.8,
    mss: 7, mssClose: 7, leg: 7, ret: 8, pb: 9
  };
  const TOGGLES = ['b100', 'bF', 'smtLast', 'smtBoth', 'smtDist', 'esOk', 'mssClose', 'pb'];

  const label = (list, v) => { const x = list.find(i => i[0] === v); return x ? x[1] : ''; };

  function set(s, key, value) {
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
      one(r, 'delivery', OPT.delivery);
      r.notes.push({ kind: 'info', text: 'داخل محدوده فقط دلیوری FVG یا OB؛ BSL/SSL جدید برای سوئیپ رسم نمی‌شود.' });
      if (s.delivery) scenario.push('دلیوری ' + label(OPT.delivery, s.delivery));
      finish(r, !!s.delivery);
      return oneMinute();
    }

    /* ---------- Outside: choose POI first ---------- */
    let rEvent;
    if (s.range === 'out') {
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

    const smtBlock = (withDistance) => {
      tog(r, 'smtLast', 'در لگ آخر', 'شرط‌های SMT');
      tog(r, 'smtBoth', 'سوئیپ در هر دو نماد (شدو / CRT / BOX)');
      if (withDistance) tog(r, 'smtDist', 'فاصله تا بلاک برای فری شدن کافی است');
      return !!s.smtLast && !!s.smtBoth && (!withDistance || !!s.smtDist);
    };
    const entryBlock = (in5m, noFvg) => {
      one(r, 'entry', noFvg ? OPT.entry.filter(o => o[0] === 'ob') : OPT.entry, 'ناحیه ورود');
      if (s.entry === 'ob' && in5m) return true;   // block already drawn on 5m
      if (s.entry === 'ob') {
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

    if (s.range === 'out') {
      /* Outside: first sweep or break. */
      one(r, 'kind', OPT.kind, 'سوئیپ شد یا بریک؟');
      if (s.kind === 'sweep') {
        one(r, 'sweepType', OPT.sweepType, 'نوع سوئیپ');
        const st = s.sweepType;
        if (st) { dir = dirReverse(s); scenario.push('سوئیپ ' + label(OPT.sweepType, st)); }
        if (st === 'wick') {
          const side = s.ext === 'bsl' ? 'بالای' : 'پایین';
          one(r, 'wickAfter', [['held', 'قیمت برگشت و ' + side + ' شدو نرفت'], ['crtbox', side + ' شدو زد و CRT یا BOX شد'], ['closed', 'دو کلوز بدنه ' + side + ' شدو']], 'بعد از شدو چه شد؟ (۱۵ دقیقه)');
          r.notes.push({ kind: 'info', text: 'اگر قیمت ' + side + ' شدو بزند، یا باید CRT بشود یا BOX. دو کلوز بدنه ' + side + ' شدو = کنسل؛ منتظر سناریوی جدید.' });
          if (s.wickAfter === 'closed') cancel = { text: 'دو کلوز بدنه ' + side + ' شدو · سناریو کنسل. منتظر سناریوی جدید.' };
          ok = s.wickAfter === 'held' || s.wickAfter === 'crtbox';
          if (s.wickAfter === 'crtbox') scenario.push('CRT/BOX بعد از شدو');
        } else if (st === 'smt') ok = smtBlock(false);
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
        one(r, 'event', OPT.evChop, 'چه شد؟');
      } else if (s.mkt === 'trend') {
        r.notes.push({ kind: 'info', text: 'بازار روند: روی F معامله می‌کنیم؛ سوئیپ مهم نیست.' });
        one(r, 'event', OPT.evTrend, 'چه شد؟');
      }
      if (s.mkt) scenario.push(label(OPT.mkt, s.mkt));
      const ev = s.event;
      if (ev === 'crt' || ev === 'box') { dir = dirReverse(s); scenario.push(ev.toUpperCase()); ok = true; }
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
      one(z, 'fState', OPT.fState, 'وضعیت F');
      let zok = false;
      let apex = false;           // we will trade an FVG in NQ -> ask apex
      if (s.fState === 'ok') { apex = true; }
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
        z.notes.push({ kind: 'warn', text: 'ادامه‌دهنده کنسل شد · در NQ دنبال POI ' + opp + ' باش.' });
        one(z, 'oppPoi', [['fvg', 'FVG ' + opp], ['bpr', 'ناحیه BPR']], 'POI ' + opp + ' در NQ');
        if (s.oppPoi) dir = dir === 'BUY' ? 'SELL' : 'BUY';
        if (s.oppPoi === 'fvg') apex = true;
        if (s.oppPoi === 'bpr') zok = true;
      }
      if (apex) {
        one(z, 'nqApex', OPT.yesNo, 'این F در NQ رأس است؟');
        if (s.nqApex === 'yes') cancel = { text: 'F در NQ رأس است · اجازه معامله نداریم.' };
        if (s.nqApex === 'no') zok = true;
      }
      if (s.fState === 'ok' || s.altPoi === 'fvg' || s.oppPoi === 'fvg') {
        z.notes.push({ kind: 'remind', text: 'موقع برگشت قیمت به F، ES را نگاه کن: SMT جدید = F کنسل.' });
      }
      if (s.fState) scenario.push(label(OPT.fState, s.fState) + (s.oppPoi ? ' → ' + (s.oppPoi === 'bpr' ? 'BPR' : 'FVG') + ' خلاف جهت' : '') + (s.altPoi ? ' → ' + label(OPT.altPoi, s.altPoi) : ''));
      finish(z, zok && !cancel);
    }
    return oneMinute();

    /* ---------- 1-minute confirmation ---------- */
    function oneMinute() {
      if (cancel) return done();
      const m = row('MSS معتبر', '1m');
      one(m, 'mss', OPT.mss);
      tog(m, 'mssClose', 'کلوز بدنه پشت آخرین شدو');
      one(m, 'leg', OPT.leg, 'لگ MSS');
      finish(m, !!s.mss && !!s.mssClose && !!s.leg);

      const big = s.leg === 'big';
      const b = row(big ? 'برگشت در نیمه درست ۵۰٪' : 'قیمت برگشت به', '1m');
      one(b, 'ret', big ? OPT.retB : OPT.retS);
      if (big) b.notes.push({ kind: 'info', text: 'کافی است بخشی از POI در نیمه درست باشد و قیمت داخل همان POI برسد.' });
      finish(b, !!s.ret);

      const p = row('شکست PB', '1m');
      tog(p, 'pb', 'کلوز بدنه پشت آخرین شدو');
      finish(p, !!s.pb);
      return done();
    }

    function done() {
      const ready = !cancel && rows.length > 0 && rows.every(x => x.done) && rows[rows.length - 1].title === 'شکست PB';
      const progress = rows.filter(x => x.done).length;
      return {
        rows, cancel, ready, direction: dir,
        scenario: scenario.filter(Boolean).join(' · '),
        progress, total: Math.max(rows.length, 4)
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
