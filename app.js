/* S&S Journal — app shell, storage, views */
(function () {
  'use strict';
  const CL = window.SSChecklist;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const Cloud = window.SSCloud;
  const { L, term } = window.SSLang;
  const EN = () => window.SSLang.lang === 'en';

  /* ---------------- Storage ---------------- */
  const blank = () => ({ version: 2, accounts: [], activeAccount: null, trades: [], settings: { name: '' }, live: { _model: 'poi' } });
  let db = null, ready = false;
  function migrate(d) {
    const out = { ...blank(), ...d, settings: { name: '', ...(d.settings || {}) } };
    if (!Array.isArray(out.accounts) || !out.accounts.length) {
      out.accounts = [{ id: uid(), name: L('حساب اصلی', 'Main account'), firm: '', stage: 'personal', initial: num(d.settings?.startBalance) ?? 50000, commission: 0 }];
    }
    delete out.settings.startBalance;
    if (!out.accounts.some(a => a.id === out.activeAccount)) out.activeAccount = out.accounts[0].id;
    out.trades.forEach(t => { if (!t.accountId) t.accountId = out.accounts[0].id; });
    if (!out.live || typeof out.live !== 'object') out.live = { _model: 'poi' };
    out.version = 2;
    return out;
  }
  /* Every change goes to the cloud (debounced). Read-only accounts never write. */
  function save() { if (ready && !Cloud.readOnly) Cloud.queueSave(db); }
  function canWrite() {
    if (!Cloud.readOnly) return true;
    toast(Cloud.sub && Cloud.sub.pending ? L('حساب شما هنوز تأیید نشده است.', 'Your account is not approved yet.') : L('اشتراک فعال نیست؛ فقط مشاهده ممکن است.', 'No active subscription; view only.'));
    return false;
  }

  /* ---------------- Utils ---------------- */
  function uid() { return (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); }
  function num(v) { return (v === '' || v == null || isNaN(+v) ? null : +v); }
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (v, sign = true) => { if (v == null || !isFinite(v)) return '—'; const a = Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 2 }); return '\u2066' + (v < 0 ? '−$' : (sign && v > 0 ? '+$' : '$')) + a + '\u2069'; };   // isolated so the sign and $ stay on the left inside Persian text
  const rr = v => (v == null || !isFinite(v) ? '—' : '\u2066' + (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + 'R\u2069');
  const short = v => { const a = Math.abs(v), s = v < 0 ? '−' : v > 0 ? '+' : ''; return '\u2066' + s + (a >= 1000 ? (a / 1000).toFixed(1) + 'k' : Math.round(a)) + '\u2069'; };
  const pct = (v, d = 0) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d) + '%');
  const bd = s => '\u2068' + s + '\u2069';   // a name inside a sentence of the other language
  const dirOf = s => (/[\u0600-\u06FF]/.test(s || '') ? 'rtl' : 'ltr');
  const cls = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  let toastT;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400); }

  const RESULT = { get win() { return L('سود', 'Win'); }, get loss() { return L('ضرر', 'Loss'); }, get be() { return L('سر به سر', 'Break-even'); } };
  const STAGE = { get evaluation() { return L('چالش', 'Evaluation'); }, get funded() { return L('فاندد', 'Funded'); }, get personal() { return L('شخصی', 'Personal'); } };

  /* ---------------- Accounts ---------------- */
  const acc = () => db.accounts.find(a => a.id === db.activeAccount) || db.accounts[0];
  const accById = id => db.accounts.find(a => a.id === id) || acc();
  /* Imported trades carry their own fee (old lot × commission); new trades use the account's per-trade commission. */
  const feeOf = t => (num(t.pnl) == null ? 0 : (t.fee != null ? num(t.fee) || 0 : num(accById(t.accountId).commission) || 0));
  const net = t => { const p = num(t.pnl); if (p == null) return 0; return p - feeOf(t); };
  const tradesOf = (a = acc()) => db.trades.filter(t => t.accountId === a.id);
  function paintAccSelects() {
    const opts = db.accounts.map(a => `<option value="${a.id}"${a.id === db.activeAccount ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
    $$('[data-acc-select]').forEach(s => { s.innerHTML = opts; s.dir = dirOf(acc().name); });
  }
  document.addEventListener('change', e => {
    if (e.target.matches('[data-acc-select]')) { db.activeAccount = e.target.value; save(); paintAccSelects(); render(); }
  });

  /* ---------------- New York time ---------------- */
  function nyParts(d = new Date()) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).formatToParts(d).map(x => [x.type, x.value]));
    const hh = p.hour === '24' ? '00' : p.hour;
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${hh}:${p.minute}`, sec: p.second };
  }
  const SES = () => [L('پری‌مارکت', 'Pre-market'), L('کیل‌زون نیویورک', 'NY kill zone'), L('خارج سشن', 'Outside session')];
  const sessionOf = t => (t.time ? session(t.time) : (t.legacy && t.legacy.killzone) || '');
  /* Sessions (New York time): 00:00–09:30 pre-market, 09:30–16:00 NY kill zone. */
  function session(time) {
    if (!time) return '';
    const [h, m] = time.split(':').map(Number); const t = h * 60 + m;
    if (t < 570) return SES()[0];
    if (t < 960) return SES()[1];
    return SES()[2];
  }
  function tickClock() {
    const p = nyParts();
    $('#nyClock').innerHTML = `<span class="muted">${L('نیویورک', 'NY')}</span><span class="t">${p.time}<small class="muted">:${p.sec}</small></span><span class="s">${session(p.time)}</span>`;
  }
  /* Day ribbon: the New York trading day from 00:00 to 16:00 with the current time on it. */
  const DAY_END = 960;
  const hm = m => (m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + L(' ساعت', ' h') : m + L(' دقیقه', ' min'));
  let ribbonKey = '';
  function paintRibbon() {
    const p = nyParts();
    if (ribbonKey === p.date + p.time) return;
    ribbonKey = p.date + p.time;
    const [h, m] = p.time.split(':').map(Number), t = h * 60 + m;
    const we = new Date(p.date + 'T12:00:00').getDay() % 6 === 0;
    const at = x => (100 * x / DAY_END).toFixed(2);
    const now = we || t >= DAY_END ? null : t;
    const say = we ? [L('آخر هفته', 'Weekend'), ''] : t < 570 ? [SES()[0], L('تا باز شدن نیویورک ', 'New York opens in ') + hm(570 - t)] : t < 660 ? ['NY AM', L('تا پایان AM ', 'AM ends in ') + hm(660 - t)] : t < DAY_END ? ['NY PM', L('تا پایان سشن ', 'Session ends in ') + hm(DAY_END - t)] : [SES()[2], L('پری‌مارکت بعدی ساعت 00:00', 'Next pre-market at 00:00')];
    const zone = (a, b, c, l) => `<span class="rb-z ${c}${now != null && t >= a && t < b ? ' on' : ''}" style="left:${at(a)}%;width:${at(b - a)}%"><em>${l}</em></span>`;
    const html = `<div class="rb-s"><b>${say[0]}</b><span>${say[1]}</span></div>
      <div class="rb-t" dir="ltr">${zone(0, 570, 'pre', 'Pre-Market')}${zone(570, 660, 'am', 'AM')}${zone(660, DAY_END, 'pm', 'PM')}
        ${now == null ? '' : `<i class="rb-now" style="left:${at(now)}%"></i>`}
        ${[[0, '00:00'], [510, '08:30'], [570, '09:30'], [660, '11:00'], [DAY_END, '16:00']].map(([x, l]) => `<small class="en${x === 510 || x === 660 ? ' lo' : ''}" style="left:${at(x)}%">${l}</small>`).join('')}</div>`;
    $$('[data-ribbon]').forEach(el => { el.innerHTML = html; });
  }
  const tick = () => { tickClock(); paintRibbon(); };
  tick(); setInterval(tick, 1000);

  /* ---------------- Router ---------------- */
  let view = 'dashboard';
  function go(v) {
    if (v === 'more') { $('#moreDlg').showModal(); return; }
    if (!$('#v-' + v)) v = 'dashboard';
    view = v;
    $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
    entering = true;
    $$('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === v));
    if ($('#moreDlg').open) $('#moreDlg').close();
    render();
    window.scrollTo({ top: 0 });
    try { sessionStorage.setItem('ssj.view', v); } catch (e) {}
  }
  document.addEventListener('click', e => {
    const nv = e.target.closest('[data-view]'); if (nv) { go(nv.dataset.view); return; }
    const g = e.target.closest('[data-goto]'); if (g) { go(g.dataset.goto); return; }
    const c = e.target.closest('[data-close]'); if (c) { c.closest('dialog')?.close(); return; }
    const a = e.target.closest('[data-action]'); if (a) action(a.dataset.action, a);
  });

  function action(name, el) {
    switch (name) {
      case 'sign-out': Cloud.signOut(); break;
      case 'adm-refresh': renderAdmin(true); break;
      case 'forgot': forgot(); break;
      case 'subscribe': if ($('#moreDlg').open) $('#moreDlg').close(); $('#subDlg').showModal(); break;
      case 'new-trade': if (!canWrite()) return; openTrade(null, view === 'checklist' ? db.live : null); break;
      case 'cl-reset': db.live = { _model: CL.modelOf(db.live) }; save(); renderLive(); break;
      case 'mon-reset': seen.clear(); renderMonitor(); break;
      case 'new-account': if (!canWrite()) return; openAccount(null); break;
      case 'edit-account': openAccount(db.accounts.find(a => a.id === el.dataset.id)); break;
      case 'use-account': db.activeAccount = el.dataset.id; save(); paintAccSelects(); render(); toast(L('حساب فعال شد', 'Account activated')); break;
      case 'save-settings': if (!canWrite()) return; db.settings.name = $('#setName').value.trim().slice(0, 40); save(); toast(L('ذخیره شد', 'Saved')); break;
      case 'export': {
        const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'ss-journal-' + nyParts().date + '.json'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000); break;
      }
    }
  }
  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    if (!canWrite()) { e.target.value = ''; return; }
    try {
      const d = JSON.parse(await f.text());
      if (!d || !Array.isArray(d.trades)) throw 0;
      if (!confirm(L(`${d.trades.length} معامله وارد شود؟ همه داده فعلی شما روی سرور با این فایل جایگزین می‌شود.`, `Import ${d.trades.length} trades? This file will replace all your current data on the server.`))) return;
      db = migrate(d); save(); paintAccSelects(); render(); toast(L('وارد شد', 'Imported'));
    } catch (err) { toast(L('فایل معتبر نیست', 'This file is not valid')); }
    e.target.value = '';
  });

  /* ---------------- Checklist renderer ---------------- */
  function modelsHTML(state) {
    const cur = CL.modelOf(state);
    const chip = id => `<button type="button" class="chip${cur === id ? ' on' : ''}" data-model="${id}" aria-pressed="${cur === id}">${esc(CL.MODELS[id].label)}${CL.MODELS[id].main ? ' <span class="star">★</span>' : ''}</button>`;
    const arch = Object.keys(CL.MODELS).filter(id => CL.MODELS[id].archived);
    return `<div class="chips">${chip('poi')}</div>
      <details class="archive"${arch.includes(cur) ? ' open' : ''}><summary>چک‌لیست‌های قدیمی (آرشیو)</summary><div class="chips">${arch.map(chip).join('')}</div></details>`;
  }
  function checklistHTML(state, ui = {}) {
    const ev = CL.evaluate(state);
    if (ev.legacy) {
      return { ev, html: `<div class="card pending-model"><h3>${esc(ev.scenario)}</h3><p class="muted">این معامله در ژورنال قبلی ثبت شده و چک‌لیست اصلی‌اش همراه معامله نگه داشته شده است. اگر بخواهی می‌توانی از بالا یک چک‌لیست جدید برایش انتخاب کنی.</p></div>` };
    }
    if (ev.pending) {
      return { ev, html: `<div class="card pending-model"><h3>${esc(CL.MODELS[CL.modelOf(state)].label)}</h3><p class="muted">منطق این مدل در ژورنال قبلی داخل سوپابیس ذخیره شده و هنوز منتقل نشده است. بعد از دریافت کد آن از سوپابیس، اینجا اضافه می‌شود.</p></div>` };
    }
    let h = '';
    ev.rows.forEach(r => {
      /* One open step at a time: finished steps fold to one line (tap to reopen),
         upcoming steps show only their title. Explanations (hints, info and
         reminder notes) stay hidden behind the step's «؟» button. */
      const waiting = r.locked && !r.done && !ev.cancel;
      const folded = waiting || (ui.fold && r.done && !ev.cancel && r.n !== ui.keep && !(ui.open && ui.open.has(r.n)));
      const active = !r.done && !r.locked;
      const picked = folded && !waiting ? r.groups.flatMap(g => g.opts.filter(([v], i) => (g.multi || g.type === 'conds' ? g.values[i] : g.type === 'toggle' ? g.value : g.value === v)).map(o => o[1])) : [];
      const fresh = ui.prevDone && r.done && !ui.prevDone.has(r.n) ? ' just' : '';
      const appear = ui.prevRows != null && r.n > ui.prevRows ? ' appear' : '';
      const tips = r.notes.filter(nt => nt.kind === 'info' || nt.kind === 'remind');
      const hasHelp = !folded && (tips.length || r.groups.some(g => g.type === 'conds' && g.hints.some(Boolean)));
      const help = hasHelp && ui.help && ui.help.has(r.n);
      h += `<div class="step${r.done ? ' done' : ''}${r.locked ? ' locked' : ''}${active ? ' active' : ''}${folded ? ' folded' : ''}${waiting ? ' waiting' : ''}${fresh}${appear}" data-n="${r.n}" style="--i:${r.n}"><div class="step-h"${ui.fold && r.done ? ` data-fold="${r.n}" role="button" tabindex="0"` : ''}><span class="step-n">${r.n}</span><span class="step-t">${esc(r.title)}${folded && picked.length ? `<small class="step-sum">${esc(picked.join(' · '))}</small>` : ''}</span>${hasHelp ? `<button type="button" class="help-b${help ? ' on' : ''}" data-help="${r.n}" aria-expanded="${!!help}" aria-label="توضیح این مرحله" title="توضیح">؟</button>` : ''}${r.tf ? `<span class="tf ${r.tf === '1m' ? 'm1' : ''}">${r.tf}</span>` : ''}</div>`;
      if (folded) { h += '</div>'; return; }
      r.groups.forEach(g => {
        if (g.type === 'conds') {
          const got = g.values.filter(Boolean).length, all = g.values.length;
          h += `<div class="conds${got === all ? ' all' : ''}"><div class="conds-h"><span>${esc(g.title)}</span>${all > 1 ? `<span class="conds-c">${got} از ${all}</span>` : ''}</div>`;
          g.opts.forEach(([k, text], i) => {
            const on = g.values[i];
            h += `<button type="button" class="cond${on ? ' on' : ''}" data-k="${esc(k)}" data-v="${esc(k)}" aria-pressed="${on}"${r.locked ? ' disabled' : ''}><span class="cond-box" aria-hidden="true"></span><span class="cond-t">${esc(text)}${help && g.hints[i] ? `<small>${esc(g.hints[i])}</small>` : ''}</span></button>`;
          });
          h += '</div>';
          return;
        }
        h += '<div class="grp">' + (g.sub ? `<div class="grp-l">${esc(g.sub)}</div>` : '') + '<div class="chips">';
        g.opts.forEach(([v, text], i) => {
          const on = g.multi ? g.values[i] : g.type === 'toggle' ? g.value : g.value === v;
          const k = g.multi ? v : g.key;
          h += `<button type="button" class="chip${g.type === 'toggle' ? ' tog' : ''}${on ? ' on' : ''}" data-k="${esc(k)}" data-v="${esc(v)}" aria-pressed="${on}"${r.locked ? ' disabled' : ''}>${esc(text)}</button>`;
        });
        h += '</div></div>';
      });
      r.notes.filter(nt => nt.kind !== 'info' && nt.kind !== 'remind').forEach(nt => { h += `<div class="note ${nt.kind}">${esc(nt.text)}</div>`; });
      if (help && tips.length) h += `<div class="help">${tips.map(nt => `<p>${esc(nt.text)}</p>`).join('')}</div>`;
      h += '</div>';
    });
    if (ev.cancel) h += `<div class="cancel${ui.prevCancel ? '' : ' shake'}">✕ ${esc(ev.cancel.text)}</div>`;
    return { html: h, ev };
  }
  /* Mount picker + checklist. `getState` returns the live object; `setState` replaces it on model change. */
  function mountChecklist(pickEl, el, getState, setState, after) {
    const ui = { open: new Set(), help: new Set(), keep: null, prevDone: null, prevRows: null, prevCancel: false };
    const draw = () => {
      const state = getState();
      ui.fold = true;
      pickEl.innerHTML = modelsHTML(state);
      const r = checklistHTML(state, ui); el.innerHTML = r.html;
      ui.prevDone = new Set(r.ev.rows.filter(x => x.done).map(x => x.n));
      ui.prevRows = r.ev.rows.length; ui.prevCancel = !!r.ev.cancel;
      after && after(r.ev);
    };
    pickEl.onclick = e => {
      const b = e.target.closest('[data-model]'); if (!b) return;
      if (CL.modelOf(getState()) === b.dataset.model) return;
      setState({ _model: b.dataset.model }); ui.open.clear(); ui.help.clear(); ui.keep = null; draw();
    };
    el.onclick = e => {
      const q = e.target.closest('[data-help]');
      if (q) { const n = +q.dataset.help; ui.help.has(n) ? ui.help.delete(n) : ui.help.add(n); draw(); return; }
      const f = e.target.closest('[data-fold]');
      if (f && !e.target.closest('[data-k]')) { const n = +f.dataset.fold; ui.open.has(n) ? ui.open.delete(n) : ui.open.add(n); draw(); return; }
      const b = e.target.closest('[data-k]'); if (!b || b.disabled) return;
      const st = b.closest('.step'); ui.keep = st ? +st.dataset.n : null;   // the step being edited stays open
      CL.set(getState(), b.dataset.k, b.dataset.v); draw();
    };
    draw();
  }

  /* ---------------- Live checklist view ---------------- */
  function renderLive() {
    mountChecklist($('#liveModels'), $('#liveChecklist'), () => db.live, s => { db.live = s; }, ev => { save(); verdict(ev); });
  }
  let prevVerdict = { state: null, pct: 0 };
  function verdict(ev) {
    const v = $('#liveVerdict');
    const p = Math.round(100 * ev.progress / Math.max(ev.rows.length || 1, ev.total));
    let state = '', big = 'در حال بررسی…', btn = '';
    if (ev.pending) big = 'مدل در دسترس نیست';
    else if (ev.cancel) { state = 'cancel'; big = 'سناریو کنسل'; }
    else if (ev.ready) { state = 'ready'; big = '✓ ورود مجاز'; btn = '<button class="btn gold" data-action="new-trade">ثبت معامله با این چک‌لیست</button>'; }
    const changed = prevVerdict.state !== null && prevVerdict.state !== state && state;
    const target = ev.cancel ? 100 : p, from = prevVerdict.pct;
    prevVerdict = { state, pct: target };
    v.className = 'verdict ' + state + (changed ? ' flash' : '');
    v.innerHTML = `<div class="v-top"><div class="ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28" pathLength="100"/><circle class="arc" cx="32" cy="32" r="28" pathLength="100" style="stroke-dashoffset:${100 - from}"/></svg><b class="en">${ev.cancel ? '✕' : ev.ready ? '✓' : ev.progress}</b></div>
      <div><span class="lbl">${ev.cancel || ev.ready || ev.pending ? 'وضعیت' : 'مرحله‌ی کامل'}</span><span class="big">${big.replace('✓ ', '')}</span></div></div>
      ${ev.direction ? `<span class="tag ${ev.direction}">${ev.direction}</span>` : ''}
      <div class="scn">${esc(ev.scenario || 'از مرحله اول شروع کن')}</div>
      ${btn}
      ${ev.ready ? '<p class="muted" style="margin:10px 0 0;font-size:12.5px">دلیل ورود را هنگام ثبت بنویس.</p>' : ''}`;
    requestAnimationFrame(() => requestAnimationFrame(() => { const i = v.querySelector('.arc'); if (i) i.style.strokeDashoffset = 100 - target; }));
  }

  /* ---------------- Market Monitor ---------------- */
  const MONITOR = [
    ['پری‌مارکت', '', ['رسم سقف و کف و دلیوری‌ها (FVG، OB یا BB).', 'در بازار چاپ‌چاپ، اگر سقف یا کف پری‌مارکت گرفته بشه، روی سوئیپ معامله می‌کنیم و F مهم نیست.', 'اگر قبلش روند یا شیفت ۱۵ داشته باشیم و سقف یا کف با F گرفته بشه، روی F معامله می‌کنیم.', 'تو روند اگه سطح بدون F گرفته بشه و سوئیپ بشه (شدو، CRT یا BOX)، سوئیپ معتبره.']],
    ['اعتبار سوئینگ', 'C1 · C2 · C3', ['برای معامله روی سوئیپ، اول خود BSL یا SSL باید معتبر باشه.', 'BSL: های C2 بالاتر از C1 و C3؛ بعدش یه کندل (C3 یا کندل‌های بعدی) باید لوی کندل قبل از خودش رو بگیره. لازم نیست کف خود C2 رو بزنه. شدو یا بدنه مهم نیست.', 'SSL: لو C2 پایین‌تر از C1 و C3؛ بعدش یه کندل (C3 یا کندل‌های بعدی) باید های کندل قبل از خودش رو بگیره. لازم نیست سقف خود C2 رو بزنه. شدو یا بدنه مهم نیست.', 'سوئینگ داخل پری‌مارکت فقط وقتی BSL یا SSL معتبره که اکسترنال باشه، پشتش دلیوری باشه (F یا بلاکی که ۵۰٪ش تاچ نشده) و از ساعت ۰۷:۰۰ به بعد ساخته شده باشه؛ قبل از ۷ خیلی دوره. سوئینگ‌های ۰۸:۳۰ تا ۰۹:۳۰ این شرط رو ندارن.']],
    ['سوئیپ یا بریک', '', ['سوئیپ: با شدو، CRT، BOX یا SMT.', 'بعد از شدو، اگه قیمت از شدو رد بشه (بالای شدو در BSL، پایین شدو در SSL) یا باید BOX بشه یا CRT. دو کلوز بدنه پشت شدو = کنسل؛ منتظر سناریوی جدید.', 'بریک: یا بیش از ۱۰۰ پیپ با کلوز بدنه رد شده، یا لحظه شکست F گذاشته؛ در هر دو حالت بلاک می‌کشیم. اگه هر دو بود، F رو هم رسم می‌کنیم.']],
    ['بلاک معتبر', '', ['برای بلاک، کلوز بدنه پشت BSL یا SSL لازمه. فقط با شدو گرفت؟ هر چقدر هم شدو بلند باشه، حتی با FVG، اونجا بلاک نداریم. ولی اگه کندل بعدی پشت سطح کلوز بده، از همون‌جا بلاک قابل رسمه.', 'بعد از کلوز، یا بیش از ۱۰۰ پیپ از سطح عبور کرده باشه،', 'یا شکست با F: کندل شکست پشت سطح کلوز بده و خودش کندل وسط یا آخرِ F باشه، یا بعد از شکست F جدید ساخته بشه.', 'شیفت ۱۵ داشتیم، بریکر می‌کشیم. بریکر POI ۱۵ دقیقه‌ست: هم دلیوری داخل پری‌مارکت، هم ناحیه ورود.', 'بلاک یا بریکر تا وقتی فیل نشده و پشتش کلوز نخورده معتبره و می‌تونه ورود دوم و سوم هم بده.', 'بلاک خیلی بزرگ بود، در ۵ دقیقه ریفاین می‌کنیم (اختیاری).', 'وقتی سوئیپ اتفاق می‌افته، بلاک معتبر نیست؛ فقط FVG رسم میشه، به شرط وجود F معتبر در ES.']],
    ['آخرین لگ و ساختار بازار', 'LAST LEG', ['آخرین لگ همیشه آپدیت بشه.', 'همیشه آخرین F در آخرین لگ اهمیت داره.', 'یه طرف لگ اصلی خورد، لگ رو آپدیت می‌کنیم.', 'لگ جدید که اومد، چه هم‌جهت لگ قبل چه برعکس، POIهای لگ قبل دیگه اعتبار ندارن. همه‌چیز آخرینش: آخرین لگ، آخرین F، آخرین اوردر بلاک.', 'قیمت تو لگ اصلی گیر کرده؟ کاری با هیچ‌چیز داخلش نداریم؛ نه BSL و SSL داخلی، نه F.']],
    ['اعتبار FVG', 'LAST FVG', ['F در نزدک رأس بود؟ اگه همون F در ES رأس نباشه، با توجه به ES روش معامله می‌کنیم. فقط اگه در هر دو رأس باشه، کنسل.', 'F باید در ES هم وجود داشته باشه و سالم باشه.', 'آخرین F در ES مهمه، حتی اگه در NQ نباشه. اگه آخرین F در ES آی‌اف شد، F مشترک قبلی هم برای ادامه‌دهنده کنسله.', 'F در NQ آی‌اف شد؟ فقط اگه F در ES سالم باشه، FVG دیگر یا بلاک معتبرِ NQ قابل معامله‌ست.', 'F در ES آی‌اف شد؟ فقط F کنسله، نه بلاک؛ همبستگی فقط برای F هست. بلاک معتبرِ NQ هنوز قابل معامله‌ست. FVG یا ناحیه BPR خلاف جهت در NQ هم قابل معامله‌ست.']],
    ['اعتبار SMT', 'NEW SMT', ['SMT دو شرط داره: در لگ آخر باشه، و یه نماد به سطح برسه و نماد دیگه سوئیپ کنه. سوئیپ حتماً باید تو اون یکی اتفاق بیفته.', 'گرفتن بدون F یعنی سوئیپ: شدو، CRT، BOX، یا حتی یک یا چند کلوز بدون F. کلوز زیر SSL یا بالای BSL بدون F هم سوئیپه و SMT معتبره.', 'اگه با F گرفته ولی سوئیپ شده و نماد دیگه به سطحش نرسیده، SMT داریم و اولویت با SMTه. اگه با F به سطح رسیده ولی سوئیپ نشده، SMT کار نمی‌کنه.', 'نمادی که سطح رو می‌گیره حتماً باید سوئیپ کنه (شدو، CRT یا BOX). تا سوئیپ نشده، SMT نداریم.', 'SMT تو لگ آخر، FVG و اوردر بلاکِ همون لگ آخر رو نقض می‌کنه و با SMT معامله می‌کنیم. پس قبل از ورود تو F یا بلاک لگ آخر، ES رو نگاه کن!', 'قیمت داخل اوردر بلاکه و SMT خلاف جهتش میاد؟ اون SMT باطله.', 'SMT همیشه SMTه. اگه خلاف معامله‌مون رخ داد، فری می‌کنیم؛ اگه هنوز ستاپ نداده، لیمیت نمی‌ذاریم. به ریسکش نمی‌ارزه.']],
    ['مدیریت معامله و دلیوری', '', ['در معامله خلاف جهت دلیوری، واکنش قیمت به ناحیه مهمه.', 'با رسیدن به دلیوری معامله فری میشه، یا اگر قیمت از دلیوری عبور کرد تا تارگت ادامه میدیم.']],
    ['AM', '09:30 – 11:00', ['تو AM سوئینگ رسم نمی‌کنیم.', 'سوئینگ‌هایی که تو AM ساخته شدن، از ساعت ۱۱ به بعد رسم میشن و معتبرن.', 'iFVG که BPR بشه، معتبره.']],
    ['تأیید ۱ دقیقه · نیمه درست ۵۰٪', '1m', ['کندل MSS باید واضح باشه؛ دقت کن اینساید بار نباشه.', 'MSS اینترنال: مثل اصلی F بشکنه یا IF کنه و قبل از MSS اصلی PB بشکنه = ورود، بدون برگشت ۵۰٪.', 'بعد از MSS، ناحیه‌ای که منتظرشیم (بریکر، بلاک، F) باید حداقل یه قسمتش تو نیمه درست ۵۰٪ لگ (دیسکانت) باشه؛ برای بای زیر ۵۰٪، برای سل بالای ۵۰٪. همه‌ش لازم نیست.', 'هیچ قسمتی از بریکر تو نیمه درست نیست؟ صبر می‌کنیم تا لگ بزرگ‌تر بشه و یه قسمتش بیاد تو نیمه درست.', 'بریکر بیرون ۵۰٪ و زیرش (برای بای) سل‌ساید یا اوردر بلاک داریم؟ اگه قیمت فقط تو بریکر PB بشکنه، ورود نمی‌کنیم؛ صبر تا قیمت به همون سل‌ساید یا بلاک داخل نیمه درست برسه.', 'این ۵۰٪ هم تو لگ کوچیک مهمه، هم تو لگ بزرگ. ناحیه‌ها در هر دو: BB، OB، FVG، و برای سل BSL مینور، برای بای SSL مینور.']],
    ['ورود دوم', '', ['ورود دوم رو زیر نظر داشته باشیم.', 'اگر قیمت خیلی حرکت کرد، باید برگرده به نیمه درست ۵۰٪ و ناحیه‌ای مثل F، بلاک، سل‌ساید یا بای‌ساید مینور.', 'بعد از سوئیپ سوئینگ مینور، شکست PB دوباره بررسی میشه.', 'اعتبار سناریوی اولیه و آخرین لگ قبل از ورود دوم بررسی میشه.']]
  ];
  const seen = new Set();
  function renderMonitor() {
    $('#monitor').innerHTML = MONITOR.map(([t, en, items], i) =>
      `<div class="mon" data-c="${i}"><h3>${esc(t)}${en ? ` <span class="en">${en}</span>` : ''}<span class="mon-c en"></span></h3><ul>${items.map((x, j) => `<li data-m="${i}-${j}" class="${seen.has(i + '-' + j) ? 'seen' : ''}">${esc(x)}</li>`).join('')}</ul></div>`
    ).join('') + '<div class="mon mon-foot">SWEEP AND SHIFT</div>';
    paintMonProg();
  }
  function paintMonProg() {
    const total = MONITOR.reduce((s, m) => s + m[2].length, 0);
    MONITOR.forEach((m, i) => {
      const n = m[2].filter((_, j) => seen.has(i + '-' + j)).length, el = $(`#monitor [data-c="${i}"]`);
      el.classList.toggle('full', n === m[2].length); $('.mon-c', el).textContent = n + '/' + m[2].length;
    });
    $('#monProg').innerHTML = `<div class="track"><div class="fill" style="width:${100 * seen.size / total}%"></div></div><span><b class="en">${seen.size}</b> ${L('از', 'of')} <b class="en">${total}</b> ${L('مورد مرور شد', 'reviewed')}</span>`;
  }
  $('#monitor').addEventListener('click', e => {
    const li = e.target.closest('[data-m]'); if (!li) return;
    const k = li.dataset.m; seen.has(k) ? seen.delete(k) : seen.add(k); li.classList.toggle('seen'); paintMonProg();
  });

  /* ---------------- Stats ---------------- */
  const byTime = list => [...list].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  function inRange(t, range) {
    if (range === 'all') return true;
    const d = new Date(nyParts().date + 'T12:00:00'); d.setDate(d.getDate() - (+range - 1));
    return t.date >= d.toISOString().slice(0, 10);
  }
  function stats(list) {
    const pnl = list.map(net);
    const sum = a => a.reduce((x, y) => x + y, 0);
    const winsP = pnl.filter(v => v > 0), lossP = pnl.filter(v => v < 0);
    const wins = list.filter(t => t.result === 'win').length;
    const losses = list.filter(t => t.result === 'loss').length;
    const rs = list.map(t => num(t.r)).filter(v => v != null);
    const gp = sum(winsP), gl = Math.abs(sum(lossP));
    return {
      n: list.length, net: sum(pnl), wins, losses, be: list.filter(t => t.result === 'be').length,
      wr: wins + losses ? wins / (wins + losses) : null,
      avgR: rs.length ? sum(rs) / rs.length : null, totR: sum(rs),
      pf: gl ? gp / gl : (gp ? Infinity : null),
      avgWin: winsP.length ? gp / winsP.length : null, avgLoss: lossP.length ? -gl / lossP.length : null,
      best: pnl.length ? Math.max(...pnl) : null, worst: pnl.length ? Math.min(...pnl) : null,
      exp: pnl.length ? sum(pnl) / pnl.length : null
    };
  }
  const scenarioKey = t => {
    const st = t.checklist || {};
    const m = CL.modelOf(st);
    if (m === 'legacy') return term(CL.evaluate(st).scenario);
    if (m !== 'poi') return term(CL.MODELS[m].label);
    const s = CL.evaluate(st).scenario.split(' · ').filter(p => !/اکسترنال|سالم|IF|وجود|ریفاین/.test(p));
    return term(s.slice(0, 2).join(' · ')) || L('بدون چک‌لیست', 'No checklist');
  };

  /* ---------------- Dashboard ---------------- */
  let range = '30';
  $('#rangeSeg').addEventListener('click', e => { const b = e.target.closest('[data-range]'); if (!b) return; range = b.dataset.range; $$('#rangeSeg button').forEach(x => x.classList.toggle('on', x === b)); renderDash(); });
  const cashOf = a => (Array.isArray(a.cashflows) ? a.cashflows : []).reduce((s, x) => s + (num(x.amount) || 0), 0);
  function balanceOf(a) { return (num(a.initial) || 0) + cashOf(a) + tradesOf(a).reduce((s, t) => s + net(t), 0); }
  function renderDash() {
    const a = acc();
    const all = byTime(tradesOf(a));
    const list = all.filter(t => inRange(t, range));
    const st = stats(list);
    $('#dashSub').textContent = [db.settings.name && bd(db.settings.name), bd(a.name), range === 'all' ? L('کل دوره', 'All time') : L(range + ' روز اخیر', 'Last ' + range + ' days')].filter(Boolean).join(' · ');
    renderHero(a, all);
    const n3 = st.wins + st.losses + st.be;
    $('#leadNet').innerHTML = `<span class="k">${L('سود / زیان خالص', 'Net P&amp;L')}</span><span class="lead-v">${cnt(st.net, 'whole', cls(st.net))}</span>
      <span class="lead-b">${L('موجودی', 'Balance')} <b class="en">${money(balanceOf(a), false)}</b></span>
      ${n3 ? `<div class="wl" role="img" aria-label="${st.wins} ${RESULT.win}, ${st.be} ${RESULT.be}, ${st.losses} ${RESULT.loss}">${[['w', st.wins], ['b', st.be], ['l', st.losses]].filter(x => x[1]).map(([c, v]) => `<i class="${c}" style="flex:${v}"></i>`).join('')}</div>
      <div class="wl-l"><span><b class="en">${st.wins}</b> ${RESULT.win}</span>${st.be ? `<span><b class="en">${st.be}</b> ${RESULT.be}</span>` : ''}<span><b class="en">${st.losses}</b> ${RESULT.loss}</span></div>` : ''}`;
    countUp($('#leadNet'));
    $('#kpis').innerHTML = [
      ['', L('نرخ برد', 'Win Rate'), cnt(st.wr, 'pct'), `<span class="en">${st.wins}W · ${st.losses}L</span>`],
      ['', L('میانگین R', 'Average R'), cnt(st.avgR, 'r', cls(st.avgR)), `${L('جمع', 'Total')}: <span class="en">${rr(st.totR)}</span>`],
      ['', 'Profit Factor', st.pf === Infinity ? '∞' : cnt(st.pf, 'dec'), L('سود ناخالص ÷ ضرر ناخالص', 'Gross profit ÷ gross loss')],
      ['', L('تعداد معامله', 'Trades'), cnt(st.n, 'int'), list.filter(t => t.entryNo === '2').length + L(' ورود دوم', ' second entries')]
    ].map(([c, k, v, d]) => `<div class="kpi ${c}"><span class="k">${k}</span><span class="v">${v}</span><span class="d">${d}</span></div>`).join('');
    countUp($('#kpis'));
    renderRules(a, all);
    equity(list, all, a);
    const groups = {};
    list.forEach(t => { const k = scenarioKey(t); (groups[k] = groups[k] || []).push(t); });
    $('#byScenario').innerHTML = barsHTML(Object.entries(groups).map(([k, v]) => [k, stats(v)]).sort((x, y) => y[1].n - x[1].n).slice(0, 6)) || `<div class="empty">${L('هنوز معامله‌ای با چک‌لیست ثبت نشده.', 'No trades with a checklist yet.')}</div>`;
    const rec = [...list].reverse().slice(0, 5);
    $('#recent').innerHTML = rec.length ? '<div class="trade-list mini">' + rec.map(tradeRow).join('') + '</div>' : `<div class="empty">${L('معامله‌ای در این بازه نیست.', 'No trades in this period.')}<br><button class="btn gold" style="margin-top:12px" data-action="new-trade">${L('ثبت اولین معامله', 'Add your first trade')}</button></div>`;
    hours(list);
    const ses = {}; list.forEach(t => { const k = sessionOf(t); (ses[k] = ses[k] || []).push(t); });
    $('#bySession').innerHTML = barsHTML(Object.entries(ses).map(([k, v]) => [k, stats(v)]).sort((x, y) => y[1].n - x[1].n));
  }
  /* Entry time vs. result: one dot per trade, 07:00–16:00 New York, wins stack up and losses down. */
  function hours(list) {
    const A = 420, B = 960, STEP = 10, cols = {};
    const mins = t => { const [h, m] = (t.time || '').split(':').map(Number); return h * 60 + m; };
    const inn = list.filter(t => mins(t) >= A && mins(t) < B);
    inn.forEach(t => { const k = Math.floor((mins(t) - A) / STEP), s = t.result === 'win' ? 1 : t.result === 'loss' ? -1 : 0; const c = (cols[k] = cols[k] || { 1: [], '-1': [], 0: [] }); c[s].push(t); });
    const mx = Math.max(1, ...Object.values(cols).map(c => Math.max(c[1].length, c[-1].length)));
    const gap = Math.min(13, 62 / mx), x = m => 100 * (m - A) / (B - A);
    const dot = (t, k, s, i) => { const off = s ? s * (12 + i * gap) : 0; return `<button type="button" class="hd ${t.result}" data-trade="${t.id}" style="left:${x(A + (+k + .5) * STEP).toFixed(2)}%;top:calc(50% - ${off.toFixed(1)}px)" title="${t.date} · ${t.time} · ${rr(num(t.r))} · ${money(net(t))}" aria-label="${t.date} ${t.time} ${RESULT[t.result] || ''}"></button>`; };
    const out = list.length - inn.length;
    $('#byHour').innerHTML = inn.length ? `<div class="hr-p" dir="ltr">${[[A, 570, 'pre', 'Pre-Market'], [570, 660, 'am', 'AM'], [660, B, 'pm', 'PM']].map(([a, b, c, l]) => `<span class="hr-z ${c}" style="left:${x(a)}%;width:${x(b) - x(a)}%"><em>${l}</em></span>`).join('')}
      <i class="hr-0"></i>${Object.entries(cols).map(([k, c]) => [1, 0, -1].map(s => c[s].map((t, i) => dot(t, k, s, i)).join('')).join('')).join('')}</div>
      <div class="hr-x" dir="ltr">${[7, 8, 9.5, 11, 12, 13, 14, 15, 16].map(h => `<small class="en" style="left:${x(h * 60)}%">${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}</small>`).join('')}</div>
      ${out ? `<p class="muted hr-o">${out} ${L('معامله خارج از این ساعت‌هاست.', 'trades are outside these hours.')}</p>` : ''}` : `<div class="empty">${L('معامله‌ای در این بازه نیست.', 'No trades in this period.')}</div>`;
  }
  /* Count-up numbers: rendered at 0, animated to the real value. */
  const FMT = { money: v => money(v), whole: v => money(Math.round(v)), pct: v => pct(v), r: v => rr(v), dec: v => v.toFixed(2), int: v => String(Math.round(v)) };
  const cnt = (v, f, c = '') => (v == null || !isFinite(v) ? '—' : `<span class="en ${c}" data-count="${v}" data-fmt="${f}">${FMT[f](0)}</span>`);
  function countUp(root) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.querySelectorAll('[data-count]').forEach(el => {
      const to = +el.dataset.count, f = FMT[el.dataset.fmt];
      if (still) { el.textContent = f(to); return; }
      const t0 = performance.now(), dur = 900;
      const step = now => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = f(to * e); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
  }
  /* Top strip: today / this week / this month + last 14 trading days. */
  function renderHero(a, all) {
    const today = nyParts().date, d = new Date(today + 'T12:00:00');
    const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const month = today.slice(0, 7);
    const block = (label, l) => { const s = stats(l); return `<div class="hs"><span class="k">${label}</span><span class="v">${l.length ? cnt(s.net, 'money', cls(s.net)) : '<span class="en muted">$0</span>'}</span><span class="d">${l.length ? `<span class="en">${l.length}</span> ${L('معامله', 'trades')} · <span class="en">${s.wins}W ${s.losses}L</span>` : L('بدون معامله', 'No trades')}</span></div>`; };
    const days = []; const c = new Date(d);
    while (days.length < 14) { if (c.getDay() % 6) days.unshift(iso(c)); c.setDate(c.getDate() - 1); }
    const daily = days.map(x => [x, all.filter(t => t.date === x).reduce((s2, t) => s2 + net(t), 0), all.some(t => t.date === x)]);
    const mx = Math.max(1, ...daily.map(x => Math.abs(x[1])));
    $('#heroStrip').innerHTML = `<div class="card hero-strip">
      ${block(L('امروز', 'Today'), all.filter(t => t.date === today))}
      ${block(L('این هفته', 'This week'), all.filter(t => t.date >= iso(mon)))}
      ${block(L('این ماه', 'This month'), all.filter(t => t.date.startsWith(month)))}
      <div class="hs spark"><span class="k">${L('۱۴ روز معاملاتی اخیر', 'Last 14 trading days')}</span><div class="bars14">${daily.map(([x, v, has], i) => `<i class="${v > 0 ? 'p' : v < 0 ? 'n' : 'z'}" style="--h:${has ? Math.max(6, 100 * Math.abs(v) / mx) : 3}%;--i:${i}" title="${x}: ${money(v)}"></i>`).join('')}</div></div>
    </div>`;
    countUp($('#heroStrip'));
  }
  function barsHTML(gs) {
    if (!gs.length) return '';
    const maxN = Math.max(1, ...gs.map(g => g[1].n));
    return '<div class="bars">' + gs.map(([k, s]) => `<div class="b"><span class="name">${esc(k)}</span><span class="val ${cls(s.net)}">${money(s.net)} · ${pct(s.wr)} · ${s.n}</span><div class="track"><div class="fill" style="width:${100 * s.n / maxN}%"></div></div></div>`).join('') + '</div>';
  }

  /* Account rules: all optional. Loss limits are measured from the initial balance. */
  function ruleState(a, all) {
    const init = num(a.initial) || 0;
    const bal = balanceOf(a);
    const today = nyParts().date;
    const todayNet = all.filter(t => t.date === today).reduce((s, t) => s + net(t), 0);
    const days = new Set(all.map(t => t.date)).size;
    const r = [];
    if (num(a.targetPct)) { const goal = init * a.targetPct / 100; const got = bal - init; r.push({ k: L('هدف سود', 'Profit target'), v: `${money(got)} ${L('از', 'of')} ${money(goal, false)}`, p: goal ? got / goal : 0, kind: got >= goal ? 'ok' : 'goal' }); }
    if (num(a.dailyLossPct)) { const lim = init * a.dailyLossPct / 100; const used = Math.max(0, -todayNet); r.push({ k: L('افت امروز', 'Daily loss'), v: `${money(-used)} ${L('از', 'of')} ${money(-lim)}`, p: lim ? used / lim : 0, kind: used >= lim ? 'bad' : used >= lim * .7 ? 'warn' : 'risk' }); }
    if (num(a.totalLossPct)) { const lim = init * a.totalLossPct / 100; const used = Math.max(0, init - bal); r.push({ k: L('افت کلی', 'Total loss'), v: `${money(-used)} ${L('از', 'of')} ${money(-lim)} · ${L('کف', 'Floor')}: ${money(init - lim, false)}`, p: lim ? used / lim : 0, kind: used >= lim ? 'bad' : used >= lim * .7 ? 'warn' : 'risk' }); }
    if (num(a.minDays)) r.push({ k: L('روز معاملاتی', 'Trading days'), v: `${days} ${L('از', 'of')} ${a.minDays}`, p: days / a.minDays, kind: days >= a.minDays ? 'ok' : 'goal' });
    return r;
  }
  function renderRules(a, all) {
    const r = ruleState(a, all);
    $('#rulesCard').innerHTML = r.length ? `<div class="card rules"><div class="card-h"><h3>${L('قوانین حساب', 'Account rules')} · ${esc(bd(a.name))}</h3><span class="tag gold">${STAGE[a.stage] || ''}</span></div><div class="rule-grid">${r.map(x => `<div class="rule ${x.kind}"><div class="rule-h"><span>${x.k}</span><b class="en">${x.kind === 'ok' ? '✓' : Math.round(Math.max(0, x.p) * 100) + '%'}</b></div><div class="track"><div class="fill" style="width:${Math.max(0, Math.min(100, x.p * 100))}%"></div></div><small class="en">${x.v}</small></div>`).join('')}</div></div>` : '';
  }
  function equity(list, all, a) {
    const el = $('#equity');
    if (!list.length) { el.innerHTML = `<div class="empty">${L('داده‌ای برای نمودار نیست.', 'Nothing to chart yet.')}</div>`; $('#eqLabel').textContent = ''; return; }
    const first = list[0].date + list[0].time;
    const before = all.filter(t => (t.date + t.time) < first).reduce((s, t) => s + net(t), 0);
    let bal = (num(a.initial) || 0) + before;
    const pts = [bal], meta = [null]; list.forEach(t => { bal += net(t); pts.push(bal); meta.push(t); });
    const W = 600, H = 230, P = 12;
    const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
    const x = i => P + (W - 2 * P) * i / (pts.length - 1 || 1);
    const y = v => H - P - (H - 2 * P) * (v - min) / span;
    const line = pts.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
    const c = pts[pts.length - 1] >= pts[0] ? 'var(--gold)' : 'var(--neg)';
    const n = pts.length - 1;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><defs><linearGradient id="eqg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:${c}" stop-opacity=".28"/><stop offset="1" style="stop-color:${c}" stop-opacity="0"/></linearGradient>
      <clipPath id="eqclip"><rect x="0" y="0" height="${H}" width="${still ? W : 0}">${still ? '' : `<animate attributeName="width" from="0" to="${W}" dur="1.1s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".25 .7 .25 1"/>`}</rect></clipPath></defs>
      ${[0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" style="stroke:var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')}
      <g clip-path="url(#eqclip)"><path d="${line} L${x(n)} ${H} L${x(0)} ${H}Z" fill="url(#eqg)"/>
      <path d="${line}" fill="none" style="stroke:${c}" stroke-width="2.2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></g></svg>
      <span class="eq-dot end" style="left:${x(n) / W * 100}%;top:${y(pts[n]) / H * 100}%;background:${c}"></span>
      ${[0.25, 0.5, 0.75].map(f => `<small class="eq-y en" style="top:${f * 100}%">${money(Math.round(min + span * (H - P - H * f) / (H - 2 * P)), false)}</small>`).join('')}
      <div class="eq-x en" dir="ltr"><small>${list[0].date}</small><small>${list[list.length - 1].date}</small></div><span class="eq-guide" hidden></span><span class="eq-dot hov" hidden style="background:${c}"></span><div class="eq-tip" hidden></div>`;
    const guide = el.querySelector('.eq-guide'), dot = el.querySelector('.eq-dot.hov'), tip = el.querySelector('.eq-tip');
    const show = clientX => {
      const r = el.getBoundingClientRect();
      const px = (clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(n, Math.round((px - P) / (W - 2 * P) * n)));
      const lx = x(i) / W * 100, ly = y(pts[i]) / H * 100, t = meta[i];
      guide.hidden = dot.hidden = tip.hidden = false;
      guide.style.left = dot.style.left = lx + '%'; dot.style.top = ly + '%';
      tip.innerHTML = t
        ? `<small class="en">${t.date}${t.time ? ' · ' + t.time : ''}</small><b class="en">${money(pts[i], false)}</b><span class="en ${cls(net(t))}">${money(net(t))}${num(t.r) != null ? ' · ' + rr(num(t.r)) : ''}</span>`
        : `<small>${L('شروع بازه', 'Start of period')}</small><b class="en">${money(pts[i], false)}</b>`;
      const left = lx > 60;
      tip.style.left = left ? '' : `calc(${lx}% + 12px)`; tip.style.right = left ? `calc(${100 - lx}% + 12px)` : '';
      tip.style.top = Math.min(ly, 70) + '%';
    };
    const hide = () => { guide.hidden = dot.hidden = tip.hidden = true; };
    el.onmousemove = e => show(e.clientX);
    el.onmouseleave = hide;
    el.ontouchstart = el.ontouchmove = e => { if (e.touches[0]) show(e.touches[0].clientX); };
    el.ontouchend = () => setTimeout(hide, 1500);
    $('#eqLabel').textContent = money(min, false) + ' – ' + money(max, false);
  }

  /* ---------------- Reports ---------------- */
  let repRange = 'all';
  $('#repRange').addEventListener('click', e => { const b = e.target.closest('[data-range]'); if (!b) return; repRange = b.dataset.range; $$('#repRange button').forEach(x => x.classList.toggle('on', x === b)); renderReports(); });
  function streaks(list) {
    let w = 0, l = 0, mw = 0, ml = 0;
    list.forEach(t => { if (t.result === 'win') { w++; l = 0; } else if (t.result === 'loss') { l++; w = 0; } else { w = 0; l = 0; } mw = Math.max(mw, w); ml = Math.max(ml, l); });
    return { mw, ml };
  }
  function maxDD(list, start) {
    let bal = start, peak = start, dd = 0;
    list.forEach(t => { bal += net(t); peak = Math.max(peak, bal); dd = Math.max(dd, peak - bal); });
    return dd;
  }
  function table(title, rows) {
    if (!rows.length) return '';
    const mx = Math.max(1, ...rows.map(x => Math.abs(x[1].net)));
    return `<div class="card"><div class="card-h"><h3>${title}</h3></div><table class="tbl"><thead><tr><th></th><th>${L('تعداد', 'Trades')}</th><th>${L('برد', 'Win Rate')}</th><th>${L('R میانگین', 'Average R')}</th><th>${L('خالص', 'Net')}</th></tr></thead><tbody>${rows.map(([k, s]) => `<tr><td>${esc(k)}<i class="tb ${cls(s.net)}" style="width:${(100 * Math.abs(s.net) / mx).toFixed(1)}%"></i></td><td class="en">${s.n}</td><td class="en">${pct(s.wr)}</td><td class="en ${cls(s.avgR)}">${rr(s.avgR)}</td><td class="en ${cls(s.net)}">${money(s.net)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function group(list, fn, order) {
    const g = {}; list.forEach(t => { const k = fn(t); if (k != null) (g[k] = g[k] || []).push(t); });
    let e = Object.entries(g).map(([k, v]) => [k, stats(v)]);
    if (order) e.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])); else e.sort((a, b) => b[1].n - a[1].n);
    return e;
  }
  const ENTRY = () => [L('ورود اول', 'First entry'), L('ورود دوم', 'Second entry')];
  const DONE = () => [L('کامل', 'Complete'), L('ناقص', 'Incomplete'), L('کنسل‌شده', 'Cancelled')];
  function renderReports() {
    const a = acc();
    const all = byTime(tradesOf(a));
    const list = all.filter(t => inRange(t, repRange));
    $('#repSub').textContent = `${bd(a.name)} · ${list.length} ${L('معامله', 'trades')}`;
    if (!list.length) { $('#reports').innerHTML = `<div class="card empty">${L('برای گزارش، اول معامله ثبت کن.', 'Add a trade first to see reports.')}</div>`; return; }
    const st = stats(list), sk = streaks(list), dd = maxDD(list, num(a.initial) || 0);
    const rs = list.map(t => num(t.r)).filter(v => v != null);
    const card = (k, v, c = '') => `<div class="kpi"><span class="k">${k}</span><span class="v ${c}">${v}</span></div>`;
    const days = EN() ? ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] : ['یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه'];
    const buckets = [['≤ −1R', v => v <= -1], ['−1R … 0', v => v > -1 && v < 0], ['0', v => v === 0], ['0 … 1R', v => v > 0 && v < 1], ['1R … 2R', v => v >= 1 && v < 2], ['2R … 3R', v => v >= 2 && v < 3], ['≥ 3R', v => v >= 3]];
    const dist = buckets.map(([k, f]) => [k, rs.filter(f).length]);
    const maxD = Math.max(1, ...dist.map(x => x[1]));
    $('#reports').innerHTML = `
      <div class="rep-top"><div class="rep-s"><h3>${L('سود و ضرر', 'Profit and loss')}</h3><div class="rep-l">
        ${card(L('Expectancy (هر معامله)', 'Expectancy per trade'), money(st.exp), cls(st.exp))}
        ${card(L('میانگین سود', 'Average win'), money(st.avgWin), 'pos')}
        ${card(L('میانگین ضرر', 'Average loss'), money(st.avgLoss), 'neg')}
        ${card(L('بیشترین سود', 'Best trade'), money(st.best), 'pos')}
        ${card(L('بیشترین ضرر', 'Worst trade'), money(st.worst), 'neg')}
        ${card(L('میانگین سود ÷ ضرر', 'Average win ÷ loss'), st.avgWin && st.avgLoss ? (st.avgWin / -st.avgLoss).toFixed(2) : '—')}</div></div>
        <div class="rep-s"><h3>${L('ریسک و توالی', 'Risk and streaks')}</h3><div class="rep-l">${card(L('حداکثر افت (Drawdown)', 'Max drawdown'), money(-dd), dd ? 'neg' : '')}
        ${card(L('بیشترین برد متوالی', 'Longest win streak'), sk.mw)}
        ${card(L('بیشترین باخت متوالی', 'Longest loss streak'), sk.ml)}
        ${card(L('سر به سر / فری', 'Break-even'), st.be)}</div></div>
      </div>
      <div class="card"><div class="card-h"><h3>${L('توزیع R', 'R distribution')}</h3><span class="muted">${rs.length} ${L('معامله با R', 'trades with R')}</span></div>
        <div class="dist">${dist.map(([k, c], i) => `<div class="dcol ${i < 2 ? 'n' : i === 2 ? 'z' : 'p'}${c ? '' : ' none'}"><span class="dval en">${c || ''}</span><div class="dbar" style="height:${Math.max(3, 100 * c / maxD)}%"></div><span class="dlbl en">${k}</span></div>`).join('')}</div></div>
      <div class="grid2 rep-grid">
        ${table(L('بر اساس مدل / سناریو', 'By model / scenario'), group(list, scenarioKey))}
        ${table(L('بر اساس سشن', 'By session'), group(list, t => sessionOf(t), SES()))}
        ${table(L('بر اساس روز هفته', 'By weekday'), group(list, t => days[new Date(t.date + 'T12:00:00').getDay()], days))}
        ${table(L('بر اساس جهت', 'By direction'), group(list, t => t.direction || null, ['BUY', 'SELL']))}
        ${table(L('ورود اول / دوم', 'First / second entry'), group(list, t => ENTRY()[t.entryNo === '2' ? 1 : 0], ENTRY()))}
        ${table(L('چک‌لیست کامل یا ناقص', 'Checklist completion'), group(list, t => { const e = CL.evaluate(t.checklist || {}); return DONE()[e.ready ? 0 : e.cancel ? 2 : 1]; }, DONE()))}
      </div>`;
  }

  /* ---------------- Journal ---------------- */
  let lastSaved = null;
  function tradeRow(t) {
    const ev = CL.evaluate(t.checklist || {});
    const n = net(t);
    return `<div class="tr ${t.result || ''}${t.id === lastSaved ? ' new' : ''}" data-trade="${t.id}"><span class="bar"></span>
      <span class="when"><span class="wd">${t.date.slice(5).replace('-', '/')}</span><small><span class="wt">${t.time}</span> · ${sessionOf(t)}</small></span>
      <span class="what"><b><span class="tag ${t.direction || ''}">${t.direction || '—'}</span>${t.entryNo === '2' ? `<span class="tag gold">${ENTRY()[1]}</span>` : ''}${esc(scenarioKey(t))}</b><p dir="${dirOf(t.reason || term(ev.scenario || ''))}">${esc(t.reason || term(ev.scenario || ''))}</p></span>
      <span class="r ${cls(num(t.r))}">${rr(num(t.r))}</span>
      <span class="pnl ${cls(n)}">${num(t.pnl) == null ? '—' : money(n)}</span></div>`;
  }
  let jf = 'all';
  $('#jFilter').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if (!b) return; jf = b.dataset.f; $$('#jFilter button').forEach(x => x.classList.toggle('on', x === b)); renderJournal(); });
  function dayGroups(list) {
    const g = new Map(); list.forEach(t => { if (!g.has(t.date)) g.set(t.date, []); g.get(t.date).push(t); });
    return [...g].map(([d, l]) => {
      const s = stats(l), x = new Date(d + 'T12:00:00');
      return `<section class="dg"><header><span class="dg-n en">${d.slice(8)}</span><span class="dg-d"><b>${x.toLocaleDateString(L('fa-IR', 'en-US'), { weekday: 'long' })}</b><small class="en">${x.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}</small></span><span class="dg-s en ${cls(s.net)}">${money(s.net)}</span></header><div class="dg-l">${l.map(tradeRow).join('')}</div></section>`;
    }).join('');
  }
  function renderJournal() {
    const f = jf;
    const mine = tradesOf();
    const list = byTime(mine).reverse().filter(t => f === 'all' || t.result === f);
    $('#jSub').textContent = `${bd(acc().name)} · ${mine.length} ${L('معامله', 'trades')} · ${money(stats(mine).net)}`;
    $('#tradeList').innerHTML = list.length ? dayGroups(list) : `<div class="card empty">${L('معامله‌ای نیست. از دکمه «ثبت معامله» شروع کن.', 'No trades here. Start with the “New trade” button.')}</div>`;
  }
  document.addEventListener('click', e => { const r = e.target.closest('[data-trade]'); if (r) showDetail(r.dataset.trade); });

  function showDetail(id) {
    const t = db.trades.find(x => x.id === id); if (!t) return;
    const ev = CL.evaluate(t.checklist || {});
    const n = net(t), com = feeOf(t);
    $('#detailBody').innerHTML = `<header class="dlg-h res-${t.result || ''}"><h2><span class="tag ${t.direction}">${t.direction || '—'}</span> ${t.date} · <span class="en">${t.time}</span></h2><button class="x" data-close>×</button></header>
      <div class="detail">
        <div class="dl">
          <div><small>${L('نتیجه', 'Result')}</small><b class="${cls(n)}">${RESULT[t.result] || '—'}</b></div>
          <div><small>R</small><b class="${cls(num(t.r))}">${rr(num(t.r))}</b></div>
          <div><small>${L('سود / زیان خالص', 'Net P&amp;L')}</small><b class="${cls(n)}">${num(t.pnl) == null ? '—' : money(n)}</b></div>
          <div><small>${L('سشن', 'Session')}</small><b>${sessionOf(t)}</b></div>
          <div><small>${L('ورود', 'Entry')}</small><b>${t.entryNo === '2' ? L('دوم', 'Second') : L('اول', 'First')}</b></div>
          <div><small>${L('کمیسیون', 'Commission')}</small><b>${com ? money(-com) : '—'}</b></div>
        </div>
        <h3>${esc(term(CL.MODELS[CL.modelOf(t.checklist)].label))}</h3><p>${esc(term(ev.scenario || '—'))} <span class="tag ${ev.ready ? 'BUY' : ev.cancel ? 'SELL' : ''}">${DONE()[ev.ready ? 0 : ev.cancel ? 2 : 1]}</span></p>
        <h3>${L('دلیل ورود', 'Reason for entry')}</h3><p dir="${dirOf(t.reason)}">${esc(t.reason || '—')}</p>
        ${t.legacy ? `<p class="muted" style="font-size:12.5px">${L('از ژورنال قبلی', 'From the old journal')}${t.legacy.trend ? L(' · روند: ', ' · Trend: ') + esc(t.legacy.trend) : ''}${t.legacy.killzone ? L(' · کیل‌زون: ', ' · Kill zone: ') + esc(t.legacy.killzone) : ''}${t.legacy.lotSize ? L(' · لات: ', ' · Lot: ') + esc(t.legacy.lotSize) : ''}</p>` : ''}
        ${t.notes ? `<h3 style="margin-top:14px">${L('یادداشت', 'Notes')}</h3><p dir="${dirOf(t.notes)}">${esc(t.notes)}</p>` : ''}
        ${(() => { const cs = [[L('تصویر ۱۵ دقیقه', '15m chart'), t.chart15 || t.chart], [L('تصویر ۱ دقیقه', '1m chart'), t.chart1]].filter(c => c[1] && /^https?:\/\//.test(c[1]));
          return cs.length ? `<div class="chart-shots">${cs.map(c => `<figure class="chart-shot" data-link="${esc(c[1])}" data-title="${c[0]}"><div class="shot-frame"><span class="shot-msg">${L('در حال بارگذاری…', 'Loading…')}</span></div><figcaption><span>${c[0]}</span><a class="link" href="${esc(c[1])}" target="_blank" rel="noopener">${L('باز کردن', 'Open')} ↗</a></figcaption></figure>`).join('')}</div>` : ''; })()}
      </div>
      <footer class="dlg-f"><span class="grow"></span><button class="btn ghost" data-close>${L('بستن', 'Close')}</button><button class="btn gold" id="detailEdit">${L('ویرایش', 'Edit')}</button></footer>`;
    if (!$('#detailDlg').open) $('#detailDlg').showModal();
    $$('.chart-shot', $('#detailBody')).forEach(fig => {
      const frame = $('.shot-frame', fig);
      SSCloud.imageUrl(fig.dataset.link).then(src => {
        const img = new Image(); img.alt = fig.dataset.title; img.decoding = 'async';
        img.onload = () => { frame.innerHTML = ''; frame.appendChild(img); frame.classList.add('ready'); };
        img.onerror = () => { frame.innerHTML = `<span class="shot-msg">${L('تصویر نمایش داده نشد', 'The image could not be shown')}</span>`; };
        img.src = src;
        frame.onclick = () => { if (!frame.classList.contains('ready')) return; $('#imgFull').src = src; $('#imgCap').textContent = fig.dataset.title; $('#imgDlg').showModal(); };
      }).catch(() => { frame.innerHTML = `<span class="shot-msg">${L('پیش‌نمایش ندارد، از «باز کردن» ببینید', 'No preview; use “Open”')}</span>`; });
    });
    $('#detailEdit').onclick = () => { $('#detailDlg').close(); openTrade(t); };
  }

  /* ---------------- Trade form ---------------- */
  let editing = null, formState = {}, formCl = {};
  const form = $('#tradeForm');
  $$('[data-radio]', form).forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    if (g.dataset.radio === 'direction') formState.directionTouched = true;
    formState[g.dataset.radio] = b.dataset.v; paintRadios();
  }));
  function paintRadios() { $$('[data-radio]', form).forEach(g => $$('[data-v]', g).forEach(b => { const on = formState[g.dataset.radio] === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); })); }
  function clState(ev) {
    $('#dlgClState').textContent = ev.ready ? '· ✓ ' + DONE()[0] : ev.cancel ? '· ' + DONE()[2] : ev.rows.length > 1 ? `· ${ev.progress} ${L('از', 'of')} ${ev.rows.length}` : '';
    if (ev.direction && !formState.directionTouched) { formState.direction = ev.direction; paintRadios(); }
  }
  function openTrade(t, cl) {
    editing = t;
    const now = nyParts();
    formState = { direction: t?.direction || '', result: t?.result || '', entryNo: t?.entryNo || '1', directionTouched: !!t?.direction };
    formCl = JSON.parse(JSON.stringify(t?.checklist || cl || { _model: 'poi' }));
    form.reset();
    form.date.value = t?.date || now.date;
    form.time.value = t?.time || now.time;
    form.r.value = t?.r ?? ''; form.pnl.value = t?.pnl ?? '';
    form.reason.value = t?.reason || ''; form.notes.value = t?.notes || ''; form.chart15.value = t?.chart15 || t?.chart || ''; form.chart1.value = t?.chart1 || '';
    $('#dlgTitle').textContent = (t ? L('ویرایش معامله', 'Edit trade') : L('ثبت معامله', 'New trade')) + ' · ' + bd(accById(t?.accountId || db.activeAccount).name);
    $('#dlgDelete').hidden = !t;
    paintRadios();
    mountChecklist($('#formModels'), $('#formChecklist'), () => formCl, s => { formCl = s; }, clState);
    $('#tradeDlg').showModal();
  }
  form.addEventListener('submit', e => {
    e.preventDefault();
    if (!canWrite()) return;
    if (!formState.direction) return toast(L('جهت معامله را انتخاب کن.', 'Choose a direction.'));
    if (!formState.result) return toast(L('نتیجه را انتخاب کن.', 'Choose a result.'));
    if (!form.reason.value.trim()) { form.reason.focus(); return toast(L('دلیل ورود را بنویس.', 'Write your reason for entry.')); }
    let pnl = num(form.pnl.value), r = num(form.r.value);
    if (formState.result === 'loss') { if (pnl != null && pnl > 0) pnl = -pnl; if (r != null && r > 0) r = -r; }
    const t = {
      ...(editing || {}),
      id: editing?.id || uid(), accountId: editing?.accountId || db.activeAccount,
      createdAt: editing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
      date: form.date.value, time: form.time.value, direction: formState.direction, result: formState.result, entryNo: formState.entryNo,
      r, pnl, reason: form.reason.value.trim().slice(0, 2000), notes: form.notes.value.trim().slice(0, 4000),
      chart15: form.chart15.value.trim(), chart1: form.chart1.value.trim(), checklist: formCl, symbol: 'NQ'
    };
    if (editing) db.trades = db.trades.map(x => x.id === t.id ? t : x); else db.trades.push(t);
    lastSaved = t.id; setTimeout(() => { lastSaved = null; }, 2500);
    if (!editing && view === 'checklist') db.live = { _model: CL.modelOf(db.live) };
    save(); $('#tradeDlg').close(); render(); toast(editing ? L('به‌روزرسانی شد', 'Updated') : L('معامله ثبت شد', 'Trade saved'));
  });
  $('#dlgDelete').addEventListener('click', () => {
    if (!canWrite()) return;
    if (!editing || !confirm(L('این معامله حذف شود؟', 'Delete this trade?'))) return;
    db.trades = db.trades.filter(x => x.id !== editing.id); save(); $('#tradeDlg').close(); render(); toast(L('حذف شد', 'Deleted'));
  });

  /* ---------------- Accounts view ---------------- */
  function spark(a, list) {
    if (list.length < 2) return '<div class="acc-sp"></div>';
    let b = 0; const p = [0, ...byTime(list).map(t => (b += net(t)))], mn = Math.min(...p), sp = Math.max(...p) - mn || 1;
    return `<svg class="acc-sp" viewBox="0 0 300 56" preserveAspectRatio="none" aria-hidden="true"><path d="${p.map((v, i) => (i ? 'L' : 'M') + (300 * i / (p.length - 1)).toFixed(1) + ' ' + (52 - 48 * (v - mn) / sp).toFixed(1)).join('')}" vector-effect="non-scaling-stroke"/></svg>`;
  }
  function renderAccounts() {
    $('#accountCards').innerHTML = db.accounts.map(a => {
      const list = tradesOf(a), st = stats(list), bal = balanceOf(a), on = a.id === db.activeAccount;
      const rules = ruleState(a, byTime(list));
      return `<div class="card acc-card${on ? ' on' : ''}">
        <div class="card-h"><div><h3 class="acc-name">${esc(a.name)}</h3><span class="muted">${esc(a.firm || '—')} · ${STAGE[a.stage] || ''}</span></div>${on ? `<span class="tag gold">${L('فعال', 'Active')}</span>` : ''}</div>
        <div class="acc-bal en">${money(bal, false)}</div>${spark(a, list)}
        <div class="acc-meta"><span>${L('اولیه', 'Start')} <b class="en">${money(num(a.initial), false)}</b></span><span>${L('خالص', 'Net')} <b class="en ${cls(st.net)}">${money(st.net)}</b></span><span>${L('معامله', 'Trades')} <b class="en">${st.n}</b></span><span>${L('کمیسیون', 'Commission')} <b class="en">${num(a.commission) ? money(+a.commission, false) : '—'}</b></span></div>
        ${rules.length ? `<div class="acc-rules">${rules.map(x => `<span class="tag ${x.kind === 'bad' ? 'SELL' : x.kind === 'ok' ? 'BUY' : ''}">${x.k}: ${Math.round(Math.min(x.p, 9.99) * 100)}%</span>`).join('')}</div>` : `<p class="muted" style="font-size:12.5px;margin:10px 0 0">${L('بدون قوانین حساب', 'No account rules')}</p>`}
        <div class="row-btns" style="margin-top:14px">${on ? '' : `<button class="btn" data-action="use-account" data-id="${a.id}">${L('فعال کن', 'Make active')}</button>`}<button class="btn ghost" data-action="edit-account" data-id="${a.id}">${L('ویرایش', 'Edit')}</button></div>
      </div>`;
    }).join('');
  }
  let editingAcc = null, accStage = 'personal';
  const accForm = $('#accForm');
  $('[data-acc-radio="stage"]').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b) return; accStage = b.dataset.v; paintStage(); });
  function paintStage() { $$('[data-acc-radio="stage"] [data-v]').forEach(b => { const on = b.dataset.v === accStage; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
  function openAccount(a) {
    editingAcc = a || null;
    accForm.reset();
    ['name', 'firm', 'initial', 'commission', 'targetPct', 'dailyLossPct', 'totalLossPct', 'minDays'].forEach(k => { accForm[k].value = a?.[k] ?? ''; });
    accStage = a?.stage || 'personal'; paintStage();
    $('#accTitle').textContent = a ? L('ویرایش حساب', 'Edit account') : L('حساب جدید', 'New account');
    $('#accDelete').hidden = !a || db.accounts.length < 2;
    $('#accDlg').showModal();
  }
  accForm.addEventListener('submit', e => {
    e.preventDefault();
    if (!canWrite()) return;
    const name = accForm.name.value.trim();
    if (!name) return toast(L('نام حساب را بنویس.', 'Enter an account name.'));
    if (num(accForm.initial.value) == null) return toast(L('موجودی اولیه را وارد کن.', 'Enter the starting balance.'));
    const a = { id: editingAcc?.id || uid(), name: name.slice(0, 60), firm: accForm.firm.value.trim().slice(0, 60), stage: accStage };
    ['initial', 'commission', 'targetPct', 'dailyLossPct', 'totalLossPct', 'minDays'].forEach(k => { a[k] = num(accForm[k].value); });
    if (editingAcc) db.accounts = db.accounts.map(x => x.id === a.id ? a : x);
    else { db.accounts.push(a); db.activeAccount = a.id; }
    save(); paintAccSelects(); $('#accDlg').close(); render(); toast(editingAcc ? L('حساب به‌روزرسانی شد', 'Account updated') : L('حساب ساخته و فعال شد', 'Account created and activated'));
  });
  $('#accDelete').addEventListener('click', () => {
    if (!canWrite()) return;
    if (!editingAcc) return;
    const n = tradesOf(editingAcc).length;
    if (!confirm(L(`حساب «${editingAcc.name}»${n ? ` و ${n} معامله‌اش` : ''} حذف شود؟ این کار برگشت‌پذیر نیست.`, `Delete “${editingAcc.name}”${n ? ` and its ${n} trades` : ''}? This cannot be undone.`))) return;
    db.trades = db.trades.filter(t => t.accountId !== editingAcc.id);
    db.accounts = db.accounts.filter(a => a.id !== editingAcc.id);
    if (db.activeAccount === editingAcc.id) db.activeAccount = db.accounts[0].id;
    save(); paintAccSelects(); $('#accDlg').close(); render(); toast(L('حساب حذف شد', 'Account deleted'));
  });

  /* ---------------- Calendar ---------------- */
  let calOffset = 0;
  $$('[data-cal]').forEach(b => b.addEventListener('click', () => { calOffset += +b.dataset.cal; renderCal(); }));
  $('#calendar').addEventListener('click', e => {
    const c = e.target.closest('[data-day]'); if (!c) return;
    const day = c.dataset.day, list = byTime(tradesOf().filter(t => t.date === day)), st = stats(list);
    $('#detailBody').innerHTML = `<header class="dlg-h"><h2>${new Date(day + 'T12:00:00').toLocaleDateString(L('fa-IR-u-nu-latn', 'en-US'), { weekday: 'long' })} · <span class="en">${day}</span></h2><button class="x" data-close>×</button></header>
      <div class="detail"><div class="dl"><div><small>${L('خالص روز', 'Day net')}</small><b class="${cls(st.net)}">${money(st.net)}</b></div><div><small>${L('معامله', 'Trades')}</small><b>${st.n}</b></div><div><small>R</small><b class="${cls(st.totR)}">${rr(st.totR)}</b></div></div>
      <div class="trade-list mini">${list.map(tradeRow).join('')}</div></div>`;
    $('#detailDlg').showModal();
  });
  function renderCal() {
    const today = nyParts().date;
    const base = new Date(today + 'T12:00:00'); base.setDate(1); base.setMonth(base.getMonth() + calOffset);
    const y = base.getFullYear(), m = base.getMonth();
    $('#calTitle').textContent = base.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const byDay = {}; tradesOf().forEach(t => { (byDay[t.date] = byDay[t.date] || []).push(t); });
    const first = new Date(y, m, 1); const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const mKey = `${y}-${String(m + 1).padStart(2, '0')}`;
    const maxAbs = Math.max(1, ...Object.entries(byDay).filter(([k]) => k.startsWith(mKey)).map(([, l]) => Math.abs(l.reduce((a2, t) => a2 + net(t), 0))));
    let cell = 0;
    let h = (EN() ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه', 'شنبه', 'یکشنبه']).map((d, i) => `<div class="cal-h${i > 4 ? ' we' : ''}">${d}</div>`).join('') + `<div class="cal-h wk">${L('هفته', 'Week')}</div>`;
    const d = new Date(start), last = new Date(y, m + 1, 0);
    while (d <= last) {
      let wk = 0, wn = 0;
      for (let i = 0; i < 7; i++) {
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const list = byDay[iso] || []; const p = list.reduce((a, t) => a + net(t), 0);
        if (d.getMonth() === m) { wk += p; wn += list.length; }
        h += `<div class="day${i > 4 ? ' we' : ''}${d.getMonth() !== m ? ' out' : ''}${iso === today ? ' today' : ''}${list.length ? (p > 0 ? ' win' : p < 0 ? ' loss' : ' flat') : ''}" style="--a:${list.length ? (0.15 + 0.6 * Math.abs(p) / maxAbs).toFixed(2) : 0};--i:${cell++}"${list.length ? ` data-day="${iso}" role="button" tabindex="0"` : ''}><span class="dn">${d.getDate()}</span>${list.length ? `<span class="dc">${list.length} ${L('معامله', 'trades')}</span><span class="dp ${cls(p)}"><span class="dp-f">${money(p)}</span><span class="dp-s">${short(p)}</span></span>` : ''}</div>`;
        d.setDate(d.getDate() + 1);
      }
      h += `<div class="day week"><span class="dn">${L('جمع هفته', 'Week total')}</span>${wn ? `<span class="dc">${wn} ${L('معامله', 'trades')}</span><span class="dp ${cls(wk)}">${money(wk)}</span>` : ''}</div>`;
    }
    $('#calendar').innerHTML = h;
    const ms = Object.entries(byDay).filter(([k]) => k.startsWith(mKey)).map(([k, l]) => [k, l.reduce((s, t) => s + net(t), 0), l.length]);
    const up = ms.filter(x => x[1] > 0).length, dn = ms.filter(x => x[1] < 0).length, tot = ms.reduce((s, x) => s + x[1], 0);
    const top = ms.length ? ms.reduce((p, x) => (x[1] > p[1] ? x : p)) : null, low = ms.length ? ms.reduce((p, x) => (x[1] < p[1] ? x : p)) : null;
    const one = (k, v, s = '') => `<div><span class="k">${k}</span><b class="en ${s}">${v}</b></div>`;
    $('#calSum').innerHTML = ms.length ? one(L('خالص ماه', 'Month net'), money(tot), cls(tot)) + one(L('روز مثبت', 'Green days'), up) + one(L('روز منفی', 'Red days'), dn) + one(L('بهترین روز', 'Best day'), money(top[1]), cls(top[1])) + one(L('بدترین روز', 'Worst day'), money(low[1]), cls(low[1])) : '';
  }

  /* ---------------- Roadmap ---------------- */
  (function roadmap() {
    const tabs = $$('#v-roadmap .road-tabs [role="tab"]');
    const show = tab => tabs.forEach(t => {
      const on = t === tab; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1;
      const p = document.getElementById(t.getAttribute('aria-controls')); if (p) p.hidden = !on;
    });
    tabs.forEach(t => t.addEventListener('click', () => show(t)));
    if (tabs[0]) show(tabs[0]);
    $('#v-roadmap').addEventListener('click', e => {
      const c = e.target.closest('.road-image-card,.sample-card'); if (!c) return;
      const src = c.dataset.full || c.querySelector('img')?.src; if (!src) return;
      $('#imgFull').src = src; $('#imgCap').textContent = c.dataset.title || c.getAttribute('aria-label') || '';
      $('#imgDlg').showModal();
    });
  })();

  /* ---------------- Settings ---------------- */
  function renderSettings() { $('#setName').value = db.settings.name || ''; paintTheme(); }
  function paintTheme() { const t = document.documentElement.dataset.theme || 'dark'; $$('[data-theme-pick]').forEach(b => { const on = b.dataset.themePick === t; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }); }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-theme-pick]'); if (!b) return;
    document.documentElement.dataset.theme = b.dataset.themePick;
    try { localStorage.setItem('ssj.theme', b.dataset.themePick); } catch (err) {}
    paintTheme(); if (view === 'dashboard') renderDash();
  });

  /* Language: static texts are switched by i18n.js, everything drawn here is redrawn. */
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-lang-pick]'); if (!b || !window.SSLang.set(b.dataset.langPick)) return;
    ribbonKey = ''; tick(); authMsg('');
    if (db) { paintSub(Cloud.sub); $('#syncState').textContent = ''; render(); }
  });

  /* ---------------- Admin ---------------- */
  let admUsers = null;
  const fmtDate = d => (d ? new Date(d).toLocaleDateString('en-CA') : '—');
  const daysLeft = d => (d ? Math.ceil((new Date(d) - Date.now()) / 864e5) : null);
  function userState(u) {
    if (u.is_admin) return ['admin', L('مدیر', 'Admin')];
    if (!u.is_approved) return ['pending', L('در انتظار تأیید', 'Awaiting approval')];
    if (u.is_suspended) return ['suspended', L('معلق', 'Suspended')];
    const d = daysLeft(u.expires_at);
    if (d == null || d <= 0) return ['expired', L('منقضی', 'Expired')];
    return ['active', d + L(' روز مانده', ' days left')];
  }
  async function renderAdmin(force) {
    if (!Cloud.sub || !Cloud.sub.is_admin) return;
    const box = $('#admList');
    try {
      if (!admUsers || force) { box.innerHTML = `<div class="card empty">${L('در حال دریافت…', 'Loading…')}</div>`; admUsers = await Cloud.admin.users(); }
    } catch (e) { box.innerHTML = `<div class="card empty">${L('خطا', 'Error')}: ${esc(e.message)}</div>`; return; }
    const q = $('#admSearch').value.trim().toLowerCase(), f = $('#admFilter').value;
    const counts = { active: 0, expired: 0, pending: 0, suspended: 0 };
    admUsers.forEach(u => { const k = userState(u)[0]; if (counts[k] != null) counts[k]++; });
    $('#admSub').textContent = L(`${admUsers.length} کاربر · ${counts.active} فعال · ${counts.expired} منقضی · ${counts.pending} در انتظار تأیید · ${counts.suspended} معلق`, `${admUsers.length} users · ${counts.active} active · ${counts.expired} expired · ${counts.pending} awaiting approval · ${counts.suspended} suspended`);
    const list = admUsers.filter(u => (!q || (u.email || '').toLowerCase().includes(q)) && (f === 'all' || userState(u)[0] === f));
    box.innerHTML = list.length ? list.map(u => {
      const [k, label] = userState(u);
      return `<div class="adm-row" data-uid="${u.id}">
        <div class="adm-who"><b dir="ltr">${esc(u.email)}</b><small>${L('انقضا', 'Expires')}: <span class="en">${fmtDate(u.expires_at)}</span></small></div>
        <span class="tag st-${k}">${label}</span>
        ${u.is_admin ? '<span></span>' : `<div class="adm-acts">
          <div class="adm-extend"><input class="input sm en" type="number" min="1" max="365" value="30" aria-label="${L('تعداد روز', 'Days')}"><button class="btn gold" data-adm="extend">+ ${L('روز', 'days')}</button></div>
          <button class="btn ghost" data-adm="${u.is_approved ? 'unapprove' : 'approve'}">${u.is_approved ? L('لغو تأیید', 'Unapprove') : L('تأیید', 'Approve')}</button>
          <button class="btn ghost ${u.is_suspended ? '' : 'danger'}" data-adm="${u.is_suspended ? 'unsuspend' : 'suspend'}">${u.is_suspended ? L('رفع تعلیق', 'Unsuspend') : L('تعلیق', 'Suspend')}</button>
        </div>`}
      </div>`;
    }).join('') : `<div class="card empty">${L('کاربری پیدا نشد.', 'No users found.')}</div>`;
  }
  $('#admSearch').addEventListener('input', () => renderAdmin());
  $('#admFilter').addEventListener('change', () => renderAdmin());
  $('#admList').addEventListener('click', async e => {
    const b = e.target.closest('[data-adm]'); if (!b) return;
    const row = b.closest('[data-uid]'), u = admUsers.find(x => x.id === row.dataset.uid); if (!u) return;
    const act = b.dataset.adm;
    try {
      b.disabled = true;
      if (act === 'extend') {
        const days = Math.round(+row.querySelector('input').value);
        if (!(days >= 1 && days <= 365)) { toast(L('تعداد روز باید بین ۱ تا ۳۶۵ باشد.', 'Days must be between 1 and 365.')); return; }
        if (!confirm(L(`${days} روز به اشتراک ${u.email} اضافه شود؟`, `Add ${days} days to ${u.email}?`))) return;
        const exp = await Cloud.admin.extend(u.id, days);
        toast(L(`اشتراک تا ${fmtDate(exp)} تمدید شد`, `Subscription extended to ${fmtDate(exp)}`));
      } else {
        const approved = act === 'approve' ? true : act === 'unapprove' ? false : !!u.is_approved;
        const suspended = act === 'suspend' ? true : act === 'unsuspend' ? false : !!u.is_suspended;
        if (act === 'suspend' && !confirm(L(`حساب ${u.email} معلق شود؟`, `Suspend ${u.email}?`))) return;
        await Cloud.admin.access(u.id, approved, suspended);
        toast(L('انجام شد', 'Done'));
      }
      await renderAdmin(true);
    } catch (err) { toast(L('خطا: ', 'Error: ') + err.message); } finally { b.disabled = false; }
  });

  /* ---------------- Render ---------------- */
  let entering = false;
  function stagger() {
    const v = $('.view.on'); if (!v) return;
    let i = 0;
    $$('.card, .lead, .ribbon, .rep-s, .dg, .mon, .acc-card, .adm-row, .day, .step, .model-pick, .verdict', v).forEach(el => {
      if (el.closest('.card') !== el && el.closest('.card')) return;   // only top-level blocks
      el.style.setProperty('--i', Math.min(i++, 14)); el.classList.add('rise');
    });
    v.classList.remove('entered'); void v.offsetWidth; v.classList.add('entered');
  }
  function render() {
    if (!db) return;
    paintAccSelects();
    ({ dashboard: renderDash, checklist: renderLive, monitor: renderMonitor, journal: renderJournal, calendar: renderCal, reports: renderReports, accounts: renderAccounts, settings: renderSettings, admin: () => renderAdmin(), roadmap: () => {} }[view] || (() => {}))();
    if (entering) { entering = false; stagger(); }
  }

  /* ---------------- Account / subscription UI ---------------- */
  function paintSub(sub) {
    const banner = $('#subBanner');
    $$('.admin-only').forEach(x => { x.hidden = !(sub && sub.is_admin); });
    if (!sub || sub.pending) return;
    const d = daysLeft(sub.expires_at);
    let msg = '';
    if (sub.is_admin) msg = '';
    else if (sub.is_suspended) msg = L('حساب شما معلق شده است؛ فقط مشاهده ممکن است. برای پیگیری به @SajjadMandegar در تلگرام پیام دهید.', 'Your account is suspended; view only. Message @SajjadMandegar on Telegram.');
    else if (!sub.can_write) msg = L('اشتراک شما به پایان رسیده؛ داده‌هایت محفوظ است و فقط مشاهده ممکن است. برای تمدید به @SajjadMandegar در تلگرام پیام دهید.', 'Your subscription has ended. Your data is safe and view only. To renew, message @SajjadMandegar on Telegram.');
    else if (d != null && d <= 5) msg = L(`${d} روز از اشتراک شما باقی مانده است. برای تمدید به @SajjadMandegar در تلگرام پیام دهید.`, `${d} days left on your subscription. To renew, message @SajjadMandegar on Telegram.`);
    banner.hidden = !msg; banner.textContent = msg; banner.classList.toggle('warn', !!sub.can_write);
    const me = $('#meBox');
    if (me) me.innerHTML = `<div><span class="muted">${L('ایمیل', 'Email')}</span><b dir="ltr">${esc(Cloud.user?.email || '')}</b></div>
      <div><span class="muted">${L('وضعیت', 'Status')}</span><b>${sub.is_admin ? L('مدیر', 'Admin') : sub.is_suspended ? L('معلق', 'Suspended') : sub.can_write ? L('اشتراک فعال', 'Active subscription') : L('منقضی', 'Expired')}</b></div>
      ${sub.is_admin ? '' : `<div><span class="muted">${L('انقضای اشتراک', 'Subscription ends')}</span><b class="en">${fmtDate(sub.expires_at)}${d != null && d > 0 ? ` · ${d} ${L('روز', 'days')}` : ''}</b></div>`}`;
  }
  Cloud.on('sub', paintSub);
  Cloud.on('sync', st => {
    const el = $('#syncState'); if (!el) return;
    const map = { pending: ['…', L('در صف ذخیره', 'Waiting to save')], saving: ['…', L('در حال ذخیره', 'Saving')], saved: ['✓', L('ذخیره شد', 'Saved')], error: ['!', L('ذخیره نشد؛ دوباره تلاش می‌کنم', 'Not saved; trying again')] };
    const [i, t] = map[st] || ['', '']; el.className = 'sync ' + st; el.textContent = i + ' ' + t;
  });
  Cloud.on('conflict', () => {
    toast(L('داده‌ها در دستگاه یا تب دیگری تغییر کرده؛ نسخه جدید بارگذاری می‌شود.', 'Your data changed on another device or tab; loading the new version.'));
    setTimeout(() => global_reload(), 1500);
  });
  function global_reload() { window.location.reload(); }

  /* ---------------- Auth screens ---------------- */
  const authForm = $('#authForm'); let authMode = 'in';
  const authMsg = (m, ok) => { const el = $('#authMsg'); el.textContent = m || ''; el.classList.toggle('ok', !!ok); };
  function showAuth(which) {
    $('#auth').hidden = false; $('#appShell').hidden = true;
    $('#authLoading').hidden = which !== 'loading';
    authForm.hidden = which !== 'form'; $('#resetForm').hidden = which !== 'reset'; $('#pendingBox').hidden = which !== 'pending';
  }
  $$('[data-auth-mode]').forEach(b => b.addEventListener('click', () => {
    authMode = b.dataset.authMode;
    $$('[data-auth-mode]').forEach(x => x.classList.toggle('on', x === b));
    $$('[data-up-only]').forEach(x => { x.hidden = authMode !== 'up'; });
    $('#authSubmit').textContent = authMode === 'up' ? L('ثبت‌نام', 'Sign up') : L('ورود', 'Sign in');
    authForm.password.autocomplete = authMode === 'up' ? 'new-password' : 'current-password';
    authMsg('');
  }));
  authForm.addEventListener('submit', async e => {
    e.preventDefault();
    const email = authForm.email.value.trim(), pw = authForm.password.value;
    const btn = $('#authSubmit'); btn.disabled = true; authMsg('');
    try {
      if (authMode === 'up') {
        await Cloud.signUp(authForm.name.value.trim(), email, pw);
        authMsg(L('ثبت‌نام انجام شد. اگر ایمیل تأیید برایت آمد، اول آن را تأیید کن. هزینهٔ اشتراک ماهانه ۴۰۰ هزار تومان است؛ برای فعال‌سازی به @SajjadMandegar در تلگرام پیام بده.', 'You are signed up. If you got a confirmation email, confirm it first. The subscription is 400,000 Toman per month; message @SajjadMandegar on Telegram to activate it.'), true);
      } else {
        Cloud.user = await Cloud.signIn(email, pw);
        await enter();
      }
    } catch (err) {
      authMsg(/invalid login/i.test(err.message) ? L('ایمیل یا رمز عبور اشتباه است.', 'Wrong email or password.') : /not confirmed/i.test(err.message) ? L('ایمیلت هنوز تأیید نشده؛ صندوق ورودی را چک کن.', 'Your email is not confirmed yet; check your inbox.') : L('خطا: ', 'Error: ') + err.message);
    } finally { btn.disabled = false; }
  });
  async function forgot() {
    const email = authForm.email.value.trim();
    if (!email) { authMsg(L('اول ایمیلت را در کادر بالا وارد کن.', 'Enter your email above first.')); authForm.email.focus(); return; }
    try { await Cloud.forgot(email); authMsg(L('ایمیل بازیابی رمز ارسال شد؛ صندوق ورودی را چک کن.', 'Password reset email sent; check your inbox.'), true); }
    catch (err) { authMsg(L('خطا: ', 'Error: ') + err.message); }
  }
  let recovering = false;
  Cloud.on('recovery', () => { recovering = true; showAuth('reset'); });
  $('#resetForm').addEventListener('submit', async e => {
    e.preventDefault();
    const pw = e.target.password.value;
    if (pw.length < 6) { authMsg(L('رمز عبور باید حداقل ۶ کاراکتر باشد.', 'The password needs at least 6 characters.')); return; }
    try { await Cloud.newPassword(pw); authMsg(L('رمز عبور تغییر کرد. در حال ورود…', 'Password changed. Signing in…'), true); recovering = false; history.replaceState(null, '', location.pathname); setTimeout(enter, 800); }
    catch (err) { authMsg(L('خطا: ', 'Error: ') + err.message); }
  });

  async function enter() {
    showAuth('loading'); authMsg('');
    let sub;
    try { sub = await Cloud.refreshSub(); } catch (err) { showAuth('form'); authMsg(L('خطا در بررسی اشتراک: ', 'Could not check your subscription: ') + err.message); return; }
    if (sub.pending) { showAuth('pending'); return; }
    let res;
    try { res = await Cloud.loadData(); } catch (err) { showAuth('form'); authMsg(L('خطا در دریافت داده‌ها: ', 'Could not load your data: ') + err.message); return; }
    db = migrate(res.data || blank());
    if (!db.settings.name && Cloud.user?.user_metadata?.full_name) db.settings.name = Cloud.user.user_metadata.full_name;
    ready = true;
    $('#auth').hidden = true; $('#appShell').hidden = false;
    paintSub(sub);
    let startView = 'dashboard';
    try { startView = sessionStorage.getItem('ssj.view') || 'dashboard'; } catch (e) {}
    if (startView === 'admin' && !sub.is_admin) startView = 'dashboard';
    go(startView);
    if (res.source === 'migrated') toast(L(`${res.count} معامله از ژورنال قبلی منتقل شد ✓`, `${res.count} trades moved from the old journal ✓`));
    if (res.source === 'old-readonly') toast(L('داده‌های ژورنال قبلی نمایش داده می‌شود (فقط مشاهده).', 'Showing your old journal data (view only).'));
    if (res.added) toast(L(`${res.added} معامله جدید از ژورنال قبلی اضافه شد ✓`, `${res.added} new trades added from the old journal ✓`));
  }

  (async function boot() {
    showAuth('loading');
    if (/type=recovery/.test(location.hash)) { setTimeout(() => { if (!recovering) showAuth('form'); }, 4000); return; }   // recovery event shows the reset form
    const u = await Cloud.session().catch(() => null);
    if (recovering) return;
    if (u) await enter(); else showAuth('form');
  })();
})();
