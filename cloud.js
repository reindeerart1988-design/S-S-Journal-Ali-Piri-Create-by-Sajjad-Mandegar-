/* S&S Journal — Supabase: auth, subscription, cloud sync, old-data conversion, admin.
   Reads the old journal's data but NEVER writes to it (public.trades is untouched).
   New data lives in public.journal_v2 (one row per user, optimistic versioning). */
(function (global) {
  'use strict';
  const SUPABASE_URL = 'https://iazjcnpnybywhorfigvq.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_QLI3Adqlm-tk__4sUD8I1w_7GzJ8NPT';   // public key, same as the old site
  const sb = global.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const state = { user: null, sub: null, version: 0, exists: false, readOnly: true, saving: null, pending: null, timer: null, listeners: {} };
  const on = (ev, fn) => { (state.listeners[ev] = state.listeners[ev] || []).push(fn); };
  const emit = (ev, x) => (state.listeners[ev] || []).forEach(fn => { try { fn(x); } catch (e) { console.error(e); } });
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const num = v => (v === '' || v == null || isNaN(+v) ? null : +v);

  /* ---------------- Old → new conversion ---------------- */
  const OLD_SETUP = {
    standard: 'چک‌لیست استراتژی (قدیمی)', owner57: 'Pre-Market Swing Model (قدیمی)', owner104: 'Pre-Market Swing + POI (نسخه قبلی)',
    cisd24: 'چک‌لیست ورود iFVG / CISD / MSS (قدیمی)', crt24: 'CRT / BOX (قدیمی)',
    crt48: 'مدل ۱ | CRT / BOX', cisd48: 'مدل ۲ | iFVG + CISD / MSS', mss48: 'مدل ۳ | MSS + FVG',
    crt47: 'مدل ۱ | CRT / BOX', cisd47: 'مدل ۲ | iFVG + CISD / MSS', mss47: 'مدل ۳ | MSS + FVG'
  };
  function convertOld(payload) {
    const p = payload && typeof payload === 'object' ? payload : {};
    const src = Array.isArray(p.accounts) && p.accounts.length ? p.accounts
      : [{ id: 'primary', name: 'حساب اصلی', trades: Array.isArray(p.trades) ? p.trades : [], settings: p.settings || {} }];
    const accounts = [], trades = [];
    src.forEach((a, i) => {
      const st = { ...(a.settings || {}) };
      const initial = num(st.initialBalance) ?? num(a.initialBalance) ?? 10000;
      const perLot = num(st.commissionPerLot) ?? num(a.commissionPerLot) ?? 0;
      const id = typeof a.id === 'string' && a.id ? a.id : uuid();
      accounts.push({
        id, name: String(a.name || ('حساب ' + (i + 1))).slice(0, 60), firm: String(a.firm || '').slice(0, 60),
        stage: ['evaluation', 'funded', 'personal'].includes(a.stage) ? a.stage : 'evaluation',
        initial, commission: 0, archived: !!a.archived,
        targetPct: num(st.profitTargetPct), dailyLossPct: num(st.dailyLossPct), totalLossPct: num(st.totalLossPct), minDays: num(st.minTradingDays),
        cashflows: (Array.isArray(a.cashflows) ? a.cashflows : []).filter(x => x && num(x.amount) != null).map(x => ({ ...x, amount: +x.amount })),
        legacySettings: st
      });
      (Array.isArray(a.trades) ? a.trades : []).forEach(t => {
        if (!t || typeof t !== 'object') return;
        const result = ['win', 'loss', 'be'].includes(t.result) ? t.result : (num(t.rr) > 0 ? 'win' : num(t.rr) < 0 ? 'loss' : 'be');
        const note = [t.notes, t.exitReason ? 'دلیل خروج: ' + t.exitReason : ''].filter(Boolean).join('\n');
        trades.push({
          id: String(t.id || uuid()), accountId: id,
          createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
          date: String(t.date || '').slice(0, 10), time: /^\d{2}:\d{2}/.test(t.entryTime || '') ? t.entryTime.slice(0, 5) : '',
          symbol: t.symbol || 'NQ', direction: String(t.direction).toLowerCase() === 'sell' ? 'SELL' : 'BUY',
          result, entryNo: '1', r: num(t.rr), pnl: num(t.grossPL),
          fee: Math.round((num(t.lotSize) || 0) * perLot * 100) / 100,
          reason: String(t.entryReason || ''), notes: note,
          chart15: (t.links && t.links['15']) || '', chart1: (t.links && t.links['1']) || '',
          checklist: { _model: 'legacy', setup: t.setupId || 'standard' },
          legacy: { setupId: t.setupId, checklist: t.checklist, customSnapshot: t.customSnapshot || null, trend: t.trend, killzone: t.killzone, idealRR: t.idealRR, couldBeProfitOrBE: t.couldBeProfitOrBE, durationMinutes: t.durationMinutes, lotSize: t.lotSize, exitReason: t.exitReason, v: t.v }
        });
      });
    });
    const active = accounts.some(a => a.id === p.activeAccountId) ? p.activeAccountId : accounts[0].id;
    return { version: 2, accounts, activeAccount: active, trades, settings: { name: '' }, live: { _model: 'poi' }, migratedAt: new Date().toISOString(), legacyCustomChecklists: p.customChecklists || [],
      importedIds: trades.map(t => t.id), importedAccounts: accounts.map(a => a.id) };
  }

  /* Old-site trades recorded after the first copy are ADDED (never replaced). A trade or
     account is imported only once, so deleting it in the new journal does not bring it back. */
  function mergeOld(data, oldPayload) {
    const d = { ...data, trades: [...(data.trades || [])], accounts: [...(data.accounts || [])] };
    const conv = convertOld(oldPayload);
    if (!Array.isArray(d.importedIds)) {             // copied before this feature: treat everything up to now as imported
      d.importedIds = conv.trades.map(t => t.id); d.importedAccounts = conv.accounts.map(a => a.id);
      return { data: d, added: 0 };
    }
    const seenT = new Set([...d.importedIds, ...d.trades.map(t => t.id)]);
    const seenA = new Set([...(d.importedAccounts || []), ...d.accounts.map(a => a.id)]);
    let added = 0;
    conv.accounts.forEach(a => { if (!seenA.has(a.id)) { d.accounts.push(a); seenA.add(a.id); } });
    conv.trades.forEach(t => { if (!seenT.has(t.id)) { d.trades.push(t); added++; } });
    d.importedIds = Array.from(new Set([...d.importedIds, ...conv.trades.map(t => t.id)]));
    d.importedAccounts = Array.from(seenA);
    return { data: d, added };
  }

  /* ---------------- Auth ---------------- */
  const redirect = () => global.location.origin + global.location.pathname;
  async function signIn(email, password) { const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error; return data.user; }
  async function signUp(name, email, password) { const { error } = await sb.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: redirect() } }); if (error) throw error; }
  async function forgot(email) { const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirect() }); if (error) throw error; }
  async function newPassword(pw) { const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw error; }
  async function signOut() { flushNow(); try { await sb.auth.signOut(); } catch (e) {} state.user = null; global.location.reload(); }
  sb.auth.onAuthStateChange(ev => { if (ev === 'PASSWORD_RECOVERY') emit('recovery'); });

  /* ---------------- Subscription ---------------- */
  async function refreshSub() {
    const { data, error } = await sb.rpc('journal_subscription_status');
    if (error) {
      if (/awaiting approval/i.test(error.message || '')) { state.sub = { pending: true }; state.readOnly = true; emit('sub', state.sub); return state.sub; }
      throw error;
    }
    state.sub = data; state.readOnly = !data.can_write; emit('sub', data); return data;
  }

  /* ---------------- Load ---------------- */
  async function loadData() {
    const uid = state.user.id;
    const v2 = await sb.from('journal_v2').select('data, version').eq('user_id', uid).maybeSingle();
    if (v2.error) throw v2.error;
    const old = await sb.from('trades').select('id, trade_data').eq('user_id', uid).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (old.error) throw old.error;
    if (v2.data) {
      state.exists = true; state.version = v2.data.version;
      const merged = old.data ? mergeOld(v2.data.data, old.data.trade_data) : { data: v2.data.data, added: 0 };
      if (merged.added && !state.readOnly) queueSave(merged.data);
      return { data: merged.data, source: 'v2', added: merged.added };
    }
    state.exists = false; state.version = 0;
    if (!old.data) return { data: null, source: 'new' };
    const converted = convertOld(old.data.trade_data);
    if (!state.readOnly) {
      const ins = await sb.from('journal_v2').insert({ user_id: uid, data: converted, version: 1, migrated_from: old.data.id }).select('version').single();
      if (ins.error) {
        if (ins.error.code === '23505') return loadData();          // another tab already migrated
        throw ins.error;
      }
      state.exists = true; state.version = 1;
      return { data: converted, source: 'migrated', count: converted.trades.length };
    }
    return { data: converted, source: 'old-readonly', count: converted.trades.length };
  }

  /* ---------------- Save (debounced, versioned) ---------------- */
  function queueSave(data) {
    if (!state.user || state.readOnly) return;
    state.pending = data;
    clearTimeout(state.timer);
    emit('sync', 'pending');
    state.timer = setTimeout(flush, 900);
  }
  async function flush() {
    if (!state.pending || state.saving) return state.saving;
    const data = state.pending; state.pending = null;
    state.saving = (async () => {
      emit('sync', 'saving');
      try {
        if (!state.exists) {
          const r = await sb.from('journal_v2').insert({ user_id: state.user.id, data, version: 1 }).select('version').single();
          if (r.error) throw r.error;
          state.exists = true; state.version = 1;
        } else {
          const next = state.version + 1;
          const r = await sb.from('journal_v2').update({ data, version: next, updated_at: new Date().toISOString() })
            .eq('user_id', state.user.id).eq('version', state.version).select('version');
          if (r.error) throw r.error;
          if (!r.data || !r.data.length) { emit('conflict'); return; }
          state.version = next;
        }
        emit('sync', 'saved');
      } catch (e) {
        console.error('Cloud save failed', e);
        state.pending = state.pending || data;                   // retry later with latest data
        emit('sync', 'error');
        if (/row-level security|permission/i.test(e.message || '')) { await refreshSub().catch(() => {}); }
        else setTimeout(flush, 5000);
      } finally { state.saving = null; if (state.pending) setTimeout(flush, 300); }
    })();
    return state.saving;
  }
  function flushNow() { clearTimeout(state.timer); return flush(); }
  global.addEventListener('beforeunload', e => { if (state.pending || state.saving) { flushNow(); e.preventDefault(); e.returnValue = ''; } });

  /* ---------------- Admin ---------------- */
  const admin = {
    users: async () => { const { data, error } = await sb.rpc('journal_admin_users'); if (error) throw error; return data || []; },
    access: async (user, approved, suspended) => { const { error } = await sb.rpc('journal_admin_access', { p_user: user, p_approved: approved, p_suspended: suspended }); if (error) throw error; },
    extend: async (user, days) => { const { data, error } = await sb.rpc('journal_admin_extend', { p_user: user, p_days: days, p_request: uuid() }); if (error) throw error; return data; }
  };

  /* ---------------- Boot ---------------- */
  async function session() {
    const { data } = await sb.auth.getSession();
    state.user = data.session ? data.session.user : null;
    return state.user;
  }

  /* ---------------- Chart images (faraz.io blocks direct embedding → img-proxy function) ---------------- */
  const imgCache = new Map();
  const PROXY_HOSTS = ['faraz.io', 'www.faraz.io'];
  function imageUrl(link) {
    let u; try { u = new URL(link); } catch (e) { return Promise.reject(new Error('bad url')); }
    if (!/\.(webp|png|jpe?g|gif)$/i.test(u.pathname)) return Promise.reject(new Error('not an image link'));
    if (!PROXY_HOSTS.includes(u.hostname)) return Promise.resolve(link);
    if (!imgCache.has(link)) {
      const p = (async () => {
        const { data } = await sb.auth.getSession();
        const tok = data.session && data.session.access_token;
        if (!tok) throw new Error('no session');
        const r = await fetch(SUPABASE_URL + '/functions/v1/img-proxy?url=' + encodeURIComponent(link),
          { headers: { Authorization: 'Bearer ' + tok, apikey: SUPABASE_KEY } });
        if (!r.ok) throw new Error('proxy ' + r.status);
        return URL.createObjectURL(await r.blob());
      })();
      p.catch(() => imgCache.delete(link));
      imgCache.set(link, p);
    }
    return imgCache.get(link);
  }

  global.SSCloud = {
    sb, on, imageUrl, signIn, signUp, forgot, newPassword, signOut, session, refreshSub, loadData, queueSave, flushNow, admin, convertOld, mergeOld, OLD_SETUP,
    get user() { return state.user; }, set user(u) { state.user = u; },
    get sub() { return state.sub; }, get readOnly() { return state.readOnly; }
  };
})(window);
