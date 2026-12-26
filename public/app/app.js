'use strict';
(() => {
  const RN = { pilot: 'Helicopter pilot', operator: 'Drone operator', crew: 'Ground crew', lead: 'Mission lead' };
  const SHORT = { pilot: 'Pilot', operator: 'Operator', crew: 'Crew', overview: 'Overview' };
  const ROLES = ['pilot', 'operator', 'crew'];
  const PL = { 1: 'Warning', 2: 'Caution', 3: 'Advisory', 4: 'Status' };
  const VIEWS = { mission: 'Mission', log: 'Log', reports: 'Reports', team: 'Team', account: 'Account' };
  // schematic marker positions by step: [helicopter, scout]
  const HP = [[128, 292], [150, 252], [262, 172], [300, 150], [400, 210], [430, 236], [128, 292]];
  const SP = [[128, 292], [160, 240], [290, 118], [330, 100], [410, 200], [430, 222], [136, 284]];

  const q = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };

  let user = null, database = null, S = null, M = null, off = 0, failed = 0, updated = 0;
  let route = 'mission', arg = '', consoleView = 'overview', logFilter = 'all';
  let tone = store('eis.tone') !== 'off', ac = null, seenP1 = null, seenCrew = null;
  let postSeq = 0, seq = 0, pollTimer = 0, expiryTimer = 0;

  const hhmm = t => t ? new Date(t).toTimeString().slice(0, 8) : '';
  const when = t => { const d = new Date(t); return isNaN(d) ? String(t || '') : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); };
  const fmt = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const now = () => Date.now() + off;
  const clean = t => String(t == null ? '' : t).replace(/^\[simulated\] /, 'Exercise: ');
  const logRole = l => String(l.role || 'system').startsWith('sim:') ? 'exercise' : l.role || 'system';
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const isLead = () => user && user.role === 'lead';
  const shownRoles = () => !isLead() ? [user.role] : consoleView === 'overview' ? ROLES : [consoleView];

  /* ---------- network ---------- */
  async function api(url, body) {
    const opts = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' };
    const r = await fetch(url, opts);
    if (r.status === 401) { location.href = '/'; return new Promise(() => {}); }
    let j = null;
    try { j = await r.json(); } catch (e) { /* non-JSON error page */ }
    return { ok: r.ok && j !== null, status: r.status, j: j || {} };
  }
  const errText = (r, fallback) => (r && r.j && r.j.error) || fallback;

  function setDatabase(v) {
    if (typeof v !== 'boolean') return;
    database = v;
    q('#dbline').hidden = v;
  }

  async function poll() {
    clearTimeout(pollTimer);
    const at = postSeq, mine = ++seq;
    let good = false;
    try {
      const r = await api('/api/mission');
      if (mine !== seq) return;
      if (r.ok && r.j.state) {
        good = true; failed = 0; updated = Date.now();
        off = r.j.now - Date.now();
        setDatabase(r.j.database);
        const firstMeta = !M && r.j.meta;
        if (r.j.meta) M = r.j.meta;
        if (at === postSeq) take(r.j.state, firstMeta);
      }
    } catch (e) { /* network down */ }
    if (mine !== seq) return;
    if (!good) failed++;
    syncStatus();
    if (!good && !S) renderMissionViews();
    pollTimer = setTimeout(poll, document.hidden ? 8000 : failed ? 4000 : 1500);
  }

  function take(state, force) {
    const changed = !S || S.v !== state.v || S.created !== state.created;
    if (!changed && !force) return;
    S = state;
    if (!M) return;
    alerting();
    chrome();
    renderMissionViews();
  }

  async function send(action, btn) {
    if (btn) btn.disabled = true;
    postSeq++;
    try {
      const r = await api('/api/mission', action);
      if (r.j.now) off = r.j.now - Date.now();
      if (!r.ok) toast(errText(r, 'Action failed'));
      if (r.j.state) { postSeq++; take(r.j.state); }
    } catch (e) { toast('No connection. Action not sent.'); }
    if (btn && btn.isConnected) btn.disabled = false;
    poll();
  }

  function syncStatus() {
    const el = q('#sync');
    const [cls, text] = failed ? ['off', 'Offline, retrying'] : updated ? ['', 'Live'] : ['wait', 'Connecting'];
    el.innerHTML = '<i class="dot ' + cls + '"></i><span>' + text + '</span>';
    const a = q('#acsync');
    if (a) a.textContent = text + (updated ? ' · last update ' + hhmm(updated) : '');
    const d = q('#acdb');
    if (d) d.textContent = database === null ? 'Checking' : database ? 'Database connected' : 'Database not connected';
  }

  /* ---------- tone and vibration ---------- */
  function audio() {
    try { ac = ac || new AudioContext(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; }
    return ac;
  }
  function beep() {
    if (!tone || !audio()) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = 660; g.gain.value = .08;
    o.connect(g); g.connect(ac.destination);
    o.start(); o.stop(ac.currentTime + .5);
  }
  function alerting() {
    const roles = shownRoles(), p1 = new Set(), crew = new Set();
    for (const a of S.alerts) {
      if (a.status !== 'live') continue;
      for (const role of roles) {
        const r = a.rec[role];
        if (!r || r.state !== 'live') continue;
        if (role === 'crew') { if (r.pri <= 2 && !r.seen) crew.add(a.id); }
        else if (r.pri === 1) p1.add(a.id);
      }
    }
    const fresh = (set, old) => old ? [...set].filter(id => !old.has(id)) : [];
    const newP1 = fresh(p1, seenP1), newCrew = fresh(crew, seenCrew);
    if (newP1.length) beep();
    if (newCrew.length && navigator.vibrate) navigator.vibrate(200);
    const said = [...newP1, ...newCrew].map(id => S.alerts.find(a => a.id === id)).filter(Boolean);
    if (said.length) q('#announce').textContent = 'New alert: ' + said.map(a => a.name).join(', ');
    seenP1 = p1; seenCrew = crew;
  }

  /* ---------- mission model ---------- */
  function openFor(role) {
    const rank = id => M.rank[id] || 99;
    return S.alerts.filter(a => a.rec[role] && a.status !== 'resolved' && a.rec[role].state !== 'closed')
      .sort((a, b) => a.rec[role].pri - b.rec[role].pri || rank(a.eid) - rank(b.eid) || b.created - a.created);
  }
  // an alert that needs a decision now: warning, caution or unanswered
  const pressing = role => openFor(role).filter(a => a.rec[role].pri <= 2 || a.status === 'expired');
  const paused = () => S.alerts.some(a => a.eid === 'E33' && a.status !== 'resolved');
  const handled = a => 'Handled by ' + esc(RN[a.resolvedBy] || a.resolvedBy) + ' ' + hhmm(a.resolvedAt) + (a.choice ? ' · ' + esc(a.choice) : '');

  function btn(label, cls, data) {
    const attrs = Object.entries(data).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('');
    return '<button type="button" class="btn ' + cls + '"' + attrs + ' data-k="' + esc(Object.values(data).join('|')) + '">' + esc(label) + '</button>';
  }

  function actions(a, role) {
    const r = a.rec[role], owner = M.ev[a.eid] ? M.ev[a.eid].owner : null;
    const late = a.eid === 'E33' && a.status === 'expired' && role === 'operator';
    if (a.status === 'resolved') return '<span class="note">' + handled(a) + '</span>';
    if (role === owner || late) {
      const choices = M.choices[a.eid] || [late ? 'Pilot reached by voice' : r.action || 'Done'];
      return choices.map((c, i) => btn(c, i ? '' : 'pri', { role, act: 'resolve', alert: a.id, choice: c })).join('');
    }
    if (r.ack && !r.seen) return btn('Acknowledge', 'pri', { role, act: 'ack', alert: a.id });
    if (r.ack && r.seen) return '<span class="note">Acknowledged</span>';
    return btn('Dismiss', 'quiet', { role, act: 'ack', alert: a.id });
  }

  const countdown = (a, r) => r.expAt && a.status === 'live' ? '<span class="tm" data-exp="' + Number(r.expAt) + '"></span>' : '';

  function band(a, role) {
    const r = a.rec[role], p = Number(r.pri), expired = a.status === 'expired';
    const src = a.src ? String(a.src) : '';
    const by = src.startsWith('sim:') ? 'Exercise input at ' : src && src !== 'system' ? 'Raised by ' + esc(RN[src] || src) + ' at ' : 'Detected at ';
    const body = (expired ? 'No answer. ' + esc(a.onexpiry || '') : by + hhmm(a.created)) +
      (r.escalated ? ' · escalated' : '') + (a.lead ? ' · mission lead called' : '') +
      (a.fromStep ? ' · open from step ' + Number(a.fromStep) : '');
    const tm = expired ? '<span class="tm r">0:00</span>' : countdown(a, r);
    return '<section class="band p' + (expired ? 1 : p) + '" aria-label="' + esc(PL[p] + ': ' + a.name) + '"><div class="bd"><div class="lb">' +
      (expired ? 'No answer' : PL[p] || '') + ' · P' + p + '</div><h3>' + esc(a.name) + (a.count > 1 ? ' · ×' + Number(a.count) : '') +
      '</h3><p>' + body + '</p></div>' + tm + '<div class="acts">' + actions(a, role) + '</div>' + who(a) + '</section>';
  }

  function item(a, role) {
    const r = a.rec[role], p = Number(r.pri), t = countdown(a, r);
    return '<li class="row"><span class="chip c' + p + '">P' + p + '</span><div class="tx"><b>' + esc(a.name) + (a.count > 1 ? ' · ×' + Number(a.count) : '') +
      '</b><small>' + hhmm(a.created) + (a.status === 'expired' ? ' · no answer' : '') + (a.fromStep ? ' · open from step ' + Number(a.fromStep) : '') + (t ? ' · ' + t : '') +
      '</small></div><div class="btns">' + actions(a, role) + '</div></li>';
  }

  function stepCard(role) {
    const step = Number(S.step), total = M.steps.length;
    let go = '';
    if (role === 'operator' && step > 1) go += btn('Back', 'quiet', { role, act: 'step', to: step - 1 });
    if ((role === 'pilot' || role === 'operator') && step < total) go += btn('Next step', pressing(role).length ? '' : 'pri', { role, act: 'step', to: step + 1 });
    return '<div class="panel stepbar"><div class="lbl"><small>Step ' + step + ' of ' + total + '</small><b>' + esc(M.steps[step - 1]) + '</b></div>' +
      (go ? '<div class="btns">' + go + '</div>' : '') +
      '<div class="segs" aria-hidden="true">' + M.steps.map((x, i) => '<i class="' + (i + 1 < step ? 'd' : i + 1 === step ? 'c' : '') + '"></i>').join('') + '</div></div>';
  }

    /* ---------- console panels, built only from mission data ---------- */
  function strip(role) {
    const step = Number(S.step), total = M.steps.length, ops = openFor(role);
    let go = '';
    if (role === 'operator' && step > 1) go += btn('Back', 'quiet', { role, act: 'step', to: step - 1 });
    if ((role === 'pilot' || role === 'operator') && step < total) go += btn('Next step', pressing(role).length ? '' : 'pri', { role, act: 'step', to: step + 1 });
    const n = p => ops.filter(a => Number(a.rec[role].pri) === p).length;
    const fact = (k, v, c) => '<div class="fact"><small>' + k + '</small><b class="' + (c || '') + '">' + v + '</b></div>';
    return '<div class="panel stepbar strip"><div class="facts">' +
      fact('Step ' + step + ' of ' + total, esc(M.steps[step - 1])) +
      fact('Warnings', n(1), n(1) ? 'r' : '') + fact('Cautions', n(2), n(2) ? 'a' : '') + fact('Other open', ops.length - n(1) - n(2)) +
      fact('Route', esc(S.route)) + fact('Landing zone', esc(S.lz)) +
      (go ? '<div class="btns">' + go + '</div>' : '') + '</div>' +
      '<ol class="steps">' + M.steps.map((x, i) => '<li class="' + (i + 1 < step ? 'd' : i + 1 === step ? 'c' : '') + '"' + (i + 1 === step ? ' aria-current="step"' : '') + '><span>' + (i + 1) + '</span>' + esc(x) + '</li>').join('') + '</ol></div>';
  }
  const panel = (title, body, cls) => '<section class="box ' + cls + '"><h4>' + title + '</h4>' + body + '</section>';
  function team(role) {
    return panel('Team', '<ul>' + ['pilot', 'operator', 'crew'].map(r => {
      const list = openFor(r), top = list[0];
      return '<li' + (r === role ? ' class="me"' : '') + '><b>' + RN[r] + (r === role ? ' (this console)' : '') + '</b><span class="n">' + list.length + ' open</span><small>' +
        (top ? '<span class="chip c' + Number(top.rec[r].pri) + '">P' + Number(top.rec[r].pri) + '</span> ' + esc(top.name) : 'Nothing open') + '</small></li>';
    }).join('') + '</ul>', 'team');
  }
  function activity() {
    const list = S.alerts.slice().sort((a, b) => b.created - a.created).slice(0, 6);
    return panel('Latest events', list.length ? '<ul>' + list.map(a => '<li><time>' + hhmm(a.created) + '</time><b>' + esc(a.name) + '</b><span class="n">' +
      (a.status === 'resolved' ? 'Handled' : a.status === 'expired' ? 'No answer' : 'Open') + '</span></li>').join('') + '</ul>' : '<p class="note">No events yet.</p>', 'feed');
  }
  function who(a) {
    return '<div class="who"><p>' + (a.onexpiry ? '<b>If no answer:</b> ' + esc(a.onexpiry) : '') + '</p><ul>' + Object.keys(a.rec).map(r => {
      const x = a.rec[r];
      return '<li><span>' + esc(RN[r] || r) + '</span><b>' + (x.ack && x.seen ? 'Acknowledged' : x.state === 'closed' ? 'Dismissed' : 'Notified') + '</b></li>';
    }).join('') + '</ul></div>';
  }
  function spot(a, h, c) {
    if (!a) return '';
    const n = a.name;
    const p = /LZ|wire/i.test(n) ? [430, 236] : /SCOUT|drone/i.test(n) ? c : /crew/i.test(n) ? [446, 262] : /image|crash/i.test(n) ? [330, 100] : h;
    const col = a.status === 'expired' || Object.values(a.rec).some(x => Number(x.pri) === 1) ? '#fa999c' : '#ec9a3c';
    const left = p[0] > 420;
    return '<g class="spot"><circle class="halo" cx="' + p[0] + '" cy="' + p[1] + '" r="16"/><circle cx="' + p[0] + '" cy="' + p[1] + '" r="16" stroke="' + col + '"/><text x="' + (p[0] + (left ? 16 : -16)) + '" y="' + (p[1] - 24) + '" text-anchor="' + (left ? 'end' : 'start') + '" fill="' + col + '">' + esc(n) + '</text></g>';
  }
  const ICONS = {
    mission: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
    log: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    reports: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7"/>',
    team: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-4 3-6 6-6s6 2 6 6M16 6a3 3 0 010 6M18 14c2 1 3 3 3 6"/>',
    account: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 4-7 8-7s8 2 8 7"/>',
    fold: '<path d="M4 4h16v16H4zM10 4v16"/>'
  };
  const icon = k => '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + (ICONS[k] || ICONS.log) + '</svg>';
  function foldMenu() {
    const shell = document.getElementById('shell'), b = document.createElement('button');
    b.type = 'button'; b.className = 'fold';
    const set = mini => {
      shell.classList.toggle('mini', mini);
      b.innerHTML = icon('fold') + '<span>' + (mini ? 'Expand menu' : 'Collapse menu') + '</span>';
      b.setAttribute('aria-expanded', String(!mini)); b.title = mini ? 'Expand menu' : 'Collapse menu';
      try { localStorage.setItem('eis-menu', mini ? '1' : '0'); } catch (e) {}
    };
    b.addEventListener('click', () => set(!shell.classList.contains('mini')));
    document.getElementById('navlist').after(b);
    let saved = null; try { saved = localStorage.getItem('eis-menu'); } catch (e) {}
    set(saved ? saved === '1' : innerWidth < 1100);
  }
  foldMenu();

  // bright light: a high-contrast mode, remembered on this device
  function glare(on) {
    document.documentElement.toggleAttribute('data-glare', on);
    document.getElementById('glare').setAttribute('aria-pressed', String(on));
  }
  document.getElementById('glare').addEventListener('click', () => {
    const on = !document.documentElement.hasAttribute('data-glare');
    glare(on); store('eis-glare', on ? '1' : '0');
  });
  glare(store('eis-glare') === '1');

  function mapFigure(alert) {
    const i = Math.min(Math.max(Number(S.step) - 1, 0), 6), h = HP[i], c = SP[i], held = S.lz === 'Alpha held';
    const svg = '<svg viewBox="0 0 640 360" role="img" aria-label="Terrain map of the Neelum Valley search area, step ' + (i + 1) + '"><image href="/app/neelum.jpg" width="640" height="360" preserveAspectRatio="xMidYMid slice"/>' +
      '<circle cx="128" cy="292" r="8" fill="none" stroke="#e6e9ed" stroke-width="1.5"/><text x="116" y="314" text-anchor="end" fill="#e6e9ed" font-size="12">Base</text>' +
      '<g font-size="12" fill="#e6e9ed"><rect x="422" y="228" width="16" height="16" fill="none" stroke="' + (held ? '#ec9a3c' : '#7fd9a8') + '"/><text x="444" y="242">LZ Alpha' + (held ? ' (held)' : '') + '</text><rect x="492" y="162" width="16" height="16" fill="none" stroke="#9aa3ad" stroke-dasharray="3 3"/><text x="514" y="176">LZ Bravo</text></g>' +
      (i >= 2 ? '<path d="M322 92l16 16M338 92l-16 16" stroke="' + (i >= 3 ? '#fa999c' : '#ec9a3c') + '" stroke-width="2.5"/><text x="346" y="90" font-size="12" fill="#e6e9ed">' + (i >= 3 ? 'Crash site' : 'Candidate') + '</text>' : '') +
      '<g data-m="scout" transform="translate(' + c[0] + ' ' + c[1] + ')"><path d="M0-8L7 6H-7Z" fill="#4c90f0"/><text x="10" y="4" font-size="11" fill="#4c90f0">SCOUT-1</text></g>' +
      '<g data-m="heli" transform="translate(' + h[0] + ' ' + h[1] + ')"><circle r="7" fill="#e6e9ed"/><text x="11" y="4" font-size="11" fill="#e6e9ed">Helicopter</text></g>' +
      '<g transform="translate(446 262)"><circle r="5" fill="#7fd9a8"/><text x="10" y="4" font-size="11" fill="#7fd9a8">Ground crew</text></g>' + spot(alert, h, c) + '</svg>';
    return '<figure class="map">' + svg + '<figcaption><span>Neelum Valley terrain</span><span>Route ' + esc(S.route) + ' · LZ ' + esc(S.lz) + '</span><small>Sentinel-2 cloudless 2016 (s2maps.eu) by EOX, modified Copernicus Sentinel data, CC BY 4.0 · Relief: AWS Terrain Tiles (Mapzen, SRTM)</small></figcaption></figure>';
  }

  function consoleHtml(role, compact) {
    const ops = openFor(role), due = a => a.status === 'live' && a.rec[role].pri <= 2 && a.rec[role].expAt > Date.now() ? a.rec[role].expAt : 0, top = ops.filter(due).sort((a, b) => due(a) - due(b))[0] || ops.find(a => a.rec[role].pri <= 2 || a.status === 'expired'), rest = ops.filter(a => a !== top);
    const closed = S.alerts.filter(a => a.rec[role] && (a.status === 'resolved' || a.rec[role].state === 'closed')).slice(-20).reverse();
    const own = Object.entries(M.ev).filter(([, e]) => e.src === role).sort((a, b) => a[1].step - b[1].step);
    // the crew emergency is reachable from every step, never folded away
    const always = ([id]) => role === 'crew' && id === 'E33';
    const current = own.filter(x => always(x) || x[1].step === S.step).sort((x, y) => always(y) - always(x));
    const other = own.filter(x => !current.includes(x));
    const raise = ([id, e]) => btn(e.name, always([id]) ? 'warn' : role === 'crew' && e.step === S.step ? 'pri' : '', { role, act: 'raise', eid: id });

    const work = '<div class="stack">' + (!compact && top ? band(top, role) : '') + '<section><h4>Open items (' + ops.length + ')</h4>' +
      (rest.length ? '<ul class="rows">' + rest.map(a => item(a, role)).join('') + '</ul>' : '<p class="none">' + (top ? 'Only the alert above.' : 'Nothing open.') + '</p>') +
      '</section><section class="do"><h4>Actions</h4>' +
      (current.length ? '<div class="btns">' + current.map(raise).join('') + '</div>' : '<p class="note">No actions specific to this step.</p>') +
      (other.length ? '<details data-d="' + role + '-other"><summary>Other actions (' + other.length + ')</summary><div class="btns">' + other.map(raise).join('') + '</div></details>' : '') +
      '</section><details data-d="' + role + '-closed"><summary>Closed (' + closed.length + ')</summary>' +
      (closed.length ? '<ul class="rows">' + closed.map(a => {
        const p = Number(a.rec[role].pri);
        return '<li class="row"><span class="chip c' + p + '">P' + p + '</span><div class="tx"><b>' + esc(a.name) + '</b><small>' +
          (a.status === 'resolved' ? handled(a) : a.status === 'expired' ? 'Missed ' + hhmm(a.expiredAt) : 'Dismissed · ' + hhmm(a.created)) + '</small></div></li>';
      }).join('') + '</ul>' : '<p class="none">Nothing closed yet.</p>') + '</details></div>';

    return '<section class="console stack ' + role + (compact ? ' compact' : '') + '" aria-label="' + RN[role] + ' console">' +
      (isLead() ? '<h2 class="role">' + RN[role] + '</h2>' : '') +
      (compact ? stepCard(role) + (top ? band(top, role) : '') : strip(role)) +
      (compact ? work : '<div class="cols">' + work + '<div class="aside">' + mapFigure(top) + team(role) + activity() + '</div>' + '</div>') + '</section>';
  }

  function exercise() {
    if (!isLead()) return '';
    const role = consoleView === 'overview' ? 'operator' : consoleView;
    const system = Object.entries(M.ev).filter(([, e]) => !e.src).sort((a, b) => a[1].step - b[1].step);
    const steps = M.steps.map((name, i) => {
      const list = system.filter(([, e]) => e.step === i + 1);
      return list.length ? '<div><h4>' + (i + 1) + '. ' + esc(name) + (i + 1 === S.step ? ' (current)' : '') + '</h4><div class="btns">' +
        list.map(([id, e]) => btn(e.name, 'sm', { role, act: 'raise', eid: id, sim: 1 })).join('') + '</div></div>' : '';
    }).join('');
    return '<details class="panel" data-d="exercise"><summary>Exercise controls</summary><div class="stack"><p class="note">Raise system events for training. Every connected console receives them.</p>' +
      steps + '<div>' + btn('Reset mission', 'warn', { role, act: 'reset' }) + '</div></div></details>';
  }

  /* ---------- views ---------- */
  const stateBox = (title, text, extra, err) => '<div class="state' + (err ? ' err' : '') + '"' + (err ? ' role="alert"' : '') + '><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p>' + (extra ? '<div class="btns">' + extra + '</div>' : '') + '</div>';
  const retryBtn = '<button type="button" class="btn" data-retry>Retry</button>';
  const loading = label => '<div class="stack" role="status"><span class="sr">' + esc(label) + '</span><div class="skel"></div><div class="skel tall"></div></div>';
  const missionPending = () => failed ? stateBox('Mission unavailable', 'The server could not be reached. Retrying automatically.', retryBtn, true) : loading('Loading mission');

  // replace view content, keeping open sections and keyboard focus
  /* FLIP: blocks that stay glide to their new place, new ones spring in, nothing blinks on repaint */
  const MOVERS = '.band,.row,.panel,.stepbar,.paused,.state,.map,section,details[data-d],[data-m]';
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  const softEase = () => getComputedStyle(document.documentElement).getPropertyValue('--soft').trim() || 'ease-out';
  let paintedRoute = null;
  function snapshot(root) {
    const seen = {}, out = new Map();
    root.querySelectorAll(MOVERS).forEach(el => {
      const name = el.dataset.m || el.dataset.d || (el.querySelector('h3,h4,b') || el).textContent.slice(0, 60);
      const base = el.tagName + '|' + el.classList[0] + '|' + name;
      seen[base] = (seen[base] || 0) + 1;
      const at = el.dataset.m ? el.transform.baseVal[0].matrix : el.getBoundingClientRect();
      out.set(base + '|' + seen[base], { el, x: el.dataset.m ? at.e : at.left, y: el.dataset.m ? at.f : at.top });
    });
    return out;
  }
  function settle(before, view) {
    const fresh = paintedRoute !== route;
    paintedRoute = route;
    if (calm.matches || !view.animate) return;
    const opts = { duration: 520, easing: softEase() };
    if (fresh) { view.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], opts); return; }
    const moved = new Set();
    snapshot(view).forEach((now, key) => {
      const was = before.get(key), el = now.el;
      if ([...moved].some(p => p.contains(el))) return;
      if (!was) { moved.add(el); if (!el.dataset.m) el.animate([{ opacity: 0, transform: 'translateY(8px) scale(.99)' }, { opacity: 1, transform: 'none' }], opts); return; }
      const dx = was.x - now.x, dy = was.y - now.y;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
      moved.add(el);
      if (el.dataset.m) el.animate([{ transform: 'translate(' + was.x + 'px,' + was.y + 'px)' }, { transform: 'translate(' + now.x + 'px,' + now.y + 'px)' }], { duration: 900, easing: softEase() });
      else el.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], opts);
    });
  }

  function paint(html) {
    const view = q('#view'), active = document.activeElement;
    const key = view.contains(active) ? active.getAttribute('data-k') : null;
    const sum = view.contains(active) && active.tagName === 'SUMMARY' ? active.parentElement.getAttribute('data-d') : null;
    const open = new Set([...view.querySelectorAll('details[open][data-d]')].map(d => d.dataset.d));
    const before = snapshot(view);
    view.innerHTML = html;
    view.querySelectorAll('details[data-d]').forEach(d => { if (open.has(d.dataset.d)) d.open = true; });
    const el = key ? [...view.querySelectorAll('[data-k]')].find(e => e.getAttribute('data-k') === key)
      : sum ? view.querySelector('details[data-d="' + sum + '"]>summary') : null;
    if (el) el.focus({ preventScroll: true });
    timers();
    settle(before, view);
  }

  // overview: the column with the most urgent alert goes first
  function byUrgency(roles) {
    const score = role => Math.min(Infinity, ...pressing(role).map(a => (a.status === 'expired' ? 0 : a.rec[role].pri) * 1e14 + (a.rec[role].expAt || 9e13)));
    return roles.map(r => [r, score(r)]).sort((a, b) => (a[1] > b[1]) - (a[1] < b[1])).map(x => x[0]);
  }

  function renderMission() {
    if (!S || !M) return paint(missionPending());
    const roles = shownRoles();
    let html = paused() ? '<p class="paused" role="status">Approvals are paused: crew emergency open.</p>' : '';
    html += roles.length > 1
      ? '<div class="overview">' + byUrgency(roles).map((r, i) => { const h = consoleHtml(r, true); return i ? h.replace(/class="btn pri"/g, 'class="btn "') : h; }).join('') + '</div><div class="ovmap">' + mapFigure() + '</div>'
      : consoleHtml(roles[0], false);
    paint('<div class="stack">' + html + exercise() + '</div>');
  }

  function renderLog() {
    if (!S) return paint(missionPending());
    const list = S.log.filter(l => logFilter === 'all' || logRole(l) === logFilter).slice().reverse();
    const opts = ['all', 'pilot', 'operator', 'crew', 'system', ...(isLead() ? ['exercise'] : [])].map(v => '<option value="' + v + '"' + (v === logFilter ? ' selected' : '') + '>' + (v === 'all' ? 'Everyone' : v === 'system' ? 'System' : v === 'exercise' ? 'Exercise' : RN[v]) + '</option>').join('');
    paint('<div class="stack"><div class="toolbar"><label>Show <select id="logf" data-k="logf">' + opts + '</select></label><span class="note">' + list.length + ' shown, newest first</span></div>' +
      (list.length ? '<ul class="rows">' + list.map(logRow).join('') + '</ul>' : stateBox('No activity', logFilter === 'all' ? 'Mission events appear here as they happen.' : 'No entries for this filter.')) + '</div>');
  }
  const logRow = l => '<li class="logrow"><time>' + hhmm(l.t) + '</time><em>' + esc(SHORT[logRole(l)] || (logRole(l) === 'exercise' ? 'Exercise' : 'System')) + '</em><span>' + esc(clean(l.text)) + (l.by ? ' · ' + esc(l.by) : '') + '</span></li>';

  function renderMissionViews() {
    if (route === 'mission') {
      renderMission();
    } else if (route === 'log') {
      if (document.activeElement && document.activeElement.id === 'logf' && S) return;
      renderLog();
    }
  }

  // shared loader for fetched views; ignores results that arrive after navigating away
  let viewToken = 0;
  async function load(url, label, render, key) {
    const token = ++viewToken;
    paint(loading(label));
    let r = null;
    try { r = await api(url); } catch (e) { /* offline */ }
    if (token !== viewToken) return;
    if (!r || !r.ok || !r.j[key]) {
      const back = arg ? '<a class="btn quiet" href="#' + route + '">Back</a>' : '';
      return paint(stateBox(label + ' failed', r ? errText(r, 'The server returned an error (' + r.status + ').') : 'No connection.', retryBtn + back, true));
    }
    render(r.j);
  }

  function renderReports() {
    load('/api/report', 'Loading reports', j => {
      const list = j.reports.slice().sort((a, b) => new Date(b.saved) - new Date(a.saved));
      paint('<div class="stack"><div class="toolbar"><span class="note">After-action reports of the mission</span><button type="button" class="btn pri" id="save">Save current report</button></div>' +
        (list.length ? '<ul class="rows">' + list.map(r => '<li class="row"><div class="tx"><b>' + esc(when(r.saved)) + '</b><small>Step ' + Number(r.step) + ' · ' + plural(Number(r.items), 'alert') + '</small></div><a class="btn sm" href="#reports/' + encodeURIComponent(r.id) + '">Open</a></li>').join('') + '</ul>'
          : stateBox('No reports yet', 'Save the current mission to create the first report.')) + '</div>');
    }, 'reports');
  }

  function renderReport(id) {
    load('/api/report?id=' + encodeURIComponent(id), 'Loading report', j => {
      const step = M && M.steps[j.step - 1];
      const status = { live: 'Open', expired: 'No answer', resolved: 'Handled' };
      paint('<div class="stack"><div class="toolbar"><a class="btn sm quiet" href="#reports">Back to reports</a><button type="button" class="btn" id="dl">Download JSON</button></div>' +
        '<div class="panel"><dl><dt>Saved</dt><dd>' + esc(when(j.saved)) + '</dd><dt>Type</dt><dd>' + esc(j.kind) + '</dd><dt>Step</dt><dd>' + Number(j.step) + (step ? ' · ' + esc(step) : '') +
        '</dd><dt>Route</dt><dd>' + esc(j.route) + '</dd><dt>Landing zone</dt><dd>' + esc(j.lz) + '</dd></dl></div>' +
        '<section><h4>Alerts (' + j.alerts.length + ')</h4>' + (j.alerts.length ? '<div class="tablewrap"><table><thead><tr><th scope="col">Alert</th><th scope="col">Step</th><th scope="col">Status</th><th scope="col">Answered by</th><th scope="col">Answer</th><th scope="col">Lead called</th></tr></thead><tbody>' +
          j.alerts.map(a => '<tr><td>' + esc(a.name) + '</td><td>' + Number(a.step) + '</td><td>' + esc(status[a.status] || a.status) + '</td><td>' + esc(a.by ? RN[a.by] || a.by : '-') + '</td><td>' + esc(a.choice || '-') + '</td><td>' + (a.lead ? 'Yes' : 'No') + '</td></tr>').join('') +
          '</tbody></table></div>' : '<p class="none">No alerts were raised.</p>') + '</section>' +
        '<section><h4>Log</h4>' + ((j.log || []).length ? '<ul class="rows">' + j.log.map(logRow).join('') + '</ul>' : '<p class="none">No log entries.</p>') + '</section></div>');
      q('#dl').onclick = () => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' }));
        a.download = 'eis-report-' + String(id).replace(/[^\w.-]+/g, '-') + (/\.json$/i.test(id) ? '' : '.json');
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      };
    }, 'alerts');
  }

  async function saveReport(b) {
    b.disabled = true;
    try {
      const r = await api('/api/report', {});
      if (!r.ok) toast(errText(r, 'Could not save the report'));
      else { toast('Report saved (' + plural(Number(r.j.items), 'alert') + ')', true); if (route === 'reports' && !arg) return renderReports(); }
    } catch (e) { toast('No connection. Report not saved.'); }
    b.disabled = false;
  }

  let users = [];
  function renderTeam() {
    load('/api/users', 'Loading team', j => { users = j.users; paintTeam(); }, 'users');
  }
  function paintTeam() {
    const order = { pending: 0, active: 1, disabled: 2 };
    const list = users.slice().sort((a, b) => (order[a.status] - order[b.status]) || String(a.name).localeCompare(String(b.name)));
    const pending = users.filter(u => u.status === 'pending').length;
    paint('<div class="stack"><p class="note">' + plural(users.length, 'account') + (pending ? ' · ' + pending + ' awaiting approval' : '') + '</p>' +
      (list.length ? '<ul class="rows">' + list.map(u => {
        const me = u.id === user.id;
        const cls = u.status === 'active' ? 'ok' : u.status === 'pending' ? 'c2' : 'c4';
        const opts = [...ROLES, 'lead'].map(r => '<option value="' + r + '"' + (r === u.role ? ' selected' : '') + '>' + RN[r] + '</option>').join('');
        const data = 'data-user="' + esc(u.id) + '"';
        const b = (label, c, op) => '<button type="button" class="btn ' + c + '" ' + data + ' data-op="' + op + '" data-k="' + esc(u.id + op) + '">' + label + '</button>';
        return '<li class="row"><div class="tx"><b>' + esc(u.name) + (me ? ' (you)' : '') + '</b><small>' + esc(u.email) + '</small></div><span class="chip ' + cls + '">' + esc(u.status) + '</span>' +
          '<select aria-label="' + esc('Role for ' + u.name) + '" ' + data + ' data-k="' + esc(u.id + 'role') + '"' + (me ? ' disabled' : '') + '>' + opts + '</select>' +
          (me ? '' : '<div class="btns">' + (u.status === 'pending' ? b('Approve', 'pri', 'approve') + b('Disable', 'quiet', 'disable')
            : b('Save role', '', 'role') + (u.status === 'disabled' ? b('Enable', '', 'approve') : b('Disable', 'quiet', 'disable'))) + '</div>') + '</li>';
      }).join('') + '</ul>' : stateBox('No accounts', 'Sign-up requests appear here for approval.')) + '</div>');
    // "Save role" only when the selection differs
    q('#view').querySelectorAll('[data-op=role]').forEach(b => { b.disabled = true; });
  }
  async function teamAction(b) {
    const u = users.find(x => String(x.id) === b.dataset.user);
    if (!u) return;
    const sel = [...q('#view').querySelectorAll('select[data-user]')].find(s => s.dataset.user === b.dataset.user);
    const op = b.dataset.op, body = { id: u.id, status: op === 'approve' ? 'active' : op === 'disable' ? 'disabled' : u.status };
    if (op !== 'disable') body.role = sel.value;
    if (op === 'disable' && !await confirmBox('Disable account', u.name + ' will lose access until the account is enabled again.', 'Disable')) return;
    b.disabled = true;
    try {
      const r = await api('/api/users', body);
      if (!r.ok || !r.j.user) { toast(errText(r, 'Could not update the account')); b.disabled = false; return; }
      users = users.map(x => x.id === u.id ? r.j.user : x);
      toast('Account updated', true);
      if (route === 'team') paintTeam();
    } catch (e) { toast('No connection. Nothing changed.'); b.disabled = false; }
  }

  function renderAccount() {
    paint('<div class="stack narrow"><section class="panel"><dl><dt>Name</dt><dd>' + esc(user.name) + '</dd><dt>Email</dt><dd>' + esc(user.email) + '</dd><dt>Role</dt><dd>' + esc(RN[user.role] || user.role) + '</dd></dl></section>' +
      '<section class="panel"><h4>Alerts</h4><label class="check"><input type="checkbox" id="tone"' + (tone ? ' checked' : '') + '>Alert tone for P1 warnings</label></section>' +
      '<section class="panel"><h4>Connection</h4><dl><dt>Data</dt><dd id="acdb"></dd><dt>Mission sync</dt><dd id="acsync"></dd></dl></section>' +
      '<div><button type="button" class="btn quiet" id="out">Sign out</button></div></div>');
    syncStatus();
  }

  /* ---------- shell ---------- */
  function chrome() {
    const views = Object.keys(VIEWS).filter(v => v !== 'team' || isLead());
    let count = 0, urgent = false;
    if (S && M) {
      const ids = new Set();
      for (const role of shownRoles()) for (const a of openFor(role)) { ids.add(a.id); if (a.rec[role].pri === 1 && a.status !== 'resolved') urgent = true; }
      count = ids.size;
    }
    const ul = q('#navlist');
    if (ul.children.length !== views.length) {
      ul.innerHTML = views.map(v => '<li><a href="#' + v + '" data-nav="' + v + '">' + icon(v) + '<span>' + VIEWS[v] + '</span></a></li>').join('');
    }
    ul.querySelectorAll('a').forEach(a => {
      if (a.dataset.nav === route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      if (a.dataset.nav !== 'mission') return;
      let badge = a.querySelector('.badge');
      if (!count) { if (badge) badge.remove(); return; }
      if (!badge) { badge = document.createElement('span'); a.append(badge); }
      badge.className = 'badge' + (urgent ? ' p1' : '');
      badge.textContent = count > 99 ? '99+' : count;
      badge.setAttribute('aria-label', count + ' open');
    });
    const sw = q('#switcher');
    sw.hidden = !(isLead() && route === 'mission');
    sw.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.console === consoleView));
    // warnings stay visible on every other view
    const pin = q('#pin');
    let warn = null;
    if (route !== 'mission' && S && M) for (const role of shownRoles()) warn = warn || openFor(role).find(a => a.rec[role].pri === 1);
    pin.hidden = !warn;
    if (warn) pin.textContent = 'Warning: ' + warn.name + '. Open mission';
    document.title = (urgent ? '(!) ' : '') + VIEWS[route] + ' · E.I.S.';
  }

  function go() {
    const [name, ...rest] = location.hash.slice(1).split('/');
    if (name === 'view') return; // skip link
    route = VIEWS[name] && (name !== 'team' || isLead()) ? name : 'mission';
    arg = '';
    try { arg = decodeURIComponent(rest.join('/')); } catch (e) { /* malformed hash */ }
    viewToken++;
    q('#title').textContent = VIEWS[route];
    q('#view').innerHTML = '';
    chrome();
    if (route === 'mission') renderMission();
    else if (route === 'log') renderLog();
    else if (route === 'reports') arg ? renderReport(arg) : renderReports();
    else if (route === 'team') renderTeam();
    else renderAccount();
    window.scrollTo(0, 0);
  }

  /* ---------- feedback ---------- */
  let toastTimer = 0;
  function toast(msg, ok) {
    const t = q('#toast');
    t.className = 'toast' + (ok ? ' ok' : '');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 4000);
  }
  function confirmBox(title, message, yes) {
    const d = q('#dlg');
    if (d.open) return Promise.resolve(false);
    q('#dlgt').textContent = title; q('#dlgm').textContent = message; q('#dlgy').textContent = yes;
    d.returnValue = '';
    d.showModal();
    return new Promise(res => d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }));
  }

  function timers() {
    let due = false;
    document.querySelectorAll('.tm[data-exp]').forEach(e => {
      const ms = Number(e.dataset.exp) - now(), s = Math.ceil(ms / 1000);
      e.textContent = fmt(ms);
      e.classList.toggle('r', s <= 3);
      e.classList.toggle('a', s <= 5 && s > 3);
      if (ms <= 0) due = true;
    });
    if (due && !expiryTimer) expiryTimer = setTimeout(() => { expiryTimer = 0; poll(); }, 400);
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async e => {
    const b = e.target.closest('button, #skip');
    if (!b) return;
    const d = b.dataset;
    if (b.id === 'skip') { e.preventDefault(); q('#view').focus(); return; }
    if (d.console) {
      consoleView = d.console;
      try { sessionStorage.setItem('eis.view', consoleView); } catch (x) { /* storage blocked */ }
      seenP1 = seenCrew = null;
      if (S && M) alerting();
      chrome(); renderMission();
      return;
    }
    if (b.hasAttribute('data-retry')) {
      if (!user) return boot();
      if (route === 'mission' || route === 'log') poll(); else go();
      return;
    }
    if (d.op) return teamAction(b);
    if (b.id === 'save') return saveReport(b);
    if (b.id === 'out') {
      b.disabled = true;
      try {
        const r = await api('/api/auth', { action: 'logout' });
        if (r.ok) { location.href = '/'; return; }
        toast(errText(r, 'Could not sign out'));
      } catch (x) { toast('No connection. You are still signed in.'); }
      b.disabled = false;
      return;
    }
    if (d.act) {
      const action = { role: d.role, type: d.act };
      if (d.act === 'reset' && (!isLead() || !await confirmBox('Reset mission', 'All alerts and the log are cleared and the mission returns to step 1 for every console.', 'Reset mission'))) return;
      if (d.alert) action.alert = d.alert;
      if (d.choice) action.choice = d.choice;
      if (d.to) action.to = Number(d.to);
      if (d.eid) action.eid = d.eid;
      if (d.sim && isLead()) action.sim = true;
      send(action, b);
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'logf') { logFilter = t.value; t.blur(); renderLog(); q('#logf').focus(); return; }
    if (t.id === 'tone') { tone = t.checked; store('eis.tone', tone ? 'on' : 'off'); if (tone) audio(); return; }
    if (t.matches('select[data-user]')) {
      const u = users.find(x => String(x.id) === t.dataset.user);
      const save = [...q('#view').querySelectorAll('[data-op=role]')].find(b => b.dataset.user === t.dataset.user);
      if (u && save) save.disabled = t.value === u.role;
    }
  });
  // browsers only allow sound after a gesture
  document.addEventListener('pointerdown', () => { if (tone) audio(); }, { once: true });

  /* ---------- start ---------- */
  function gate(title, text, extra) {
    q('#shell').hidden = true;
    const el = q('#boot');
    el.hidden = false;
    el.innerHTML = stateBox(title, text, extra, false);
  }

  async function boot() {
    q('#boot').textContent = 'Loading E.I.S.';
    let r = null;
    try { r = await api('/api/auth'); } catch (e) { /* offline */ }
    if (!r || !r.ok) return gate('Cannot reach E.I.S.', 'Check your connection and try again.', retryBtn);
    if (!r.j.user) { location.href = '/'; return; }
    const u = r.j.user;
    if (u.status && u.status !== 'active') {
      return gate(u.status === 'pending' ? 'Awaiting approval' : 'Account disabled', 'Ask the mission lead to enable ' + (u.email || 'your account') + '.', '<button type="button" class="btn quiet" id="out">Sign out</button>');
    }
    if (!RN[u.role]) return gate('No role assigned', 'Ask the mission lead to assign a role to your account.', '<button type="button" class="btn quiet" id="out">Sign out</button>');
    user = u;
    setDatabase(r.j.database);
    if (isLead()) {
      let saved = null;
      try { saved = sessionStorage.getItem('eis.view'); } catch (e) { /* storage blocked */ }
      consoleView = SHORT[saved] ? saved : 'overview';
      q('#switcher').innerHTML = [...ROLES, 'overview'].map(v => '<button type="button" data-console="' + v + '">' + SHORT[v] + '</button>').join('');
    } else consoleView = user.role;
    if (user.role === 'pilot' || user.role === 'crew') document.documentElement.dataset.gloved = '';
    q('#navfoot').innerHTML = '<b>' + esc(user.name) + '</b>' + esc(RN[user.role]);
    q('#boot').hidden = true;
    q('#shell').hidden = false;
    addEventListener('hashchange', go);
    addEventListener('visibilitychange', () => { if (!document.hidden) { poll(); recheck(); } });
    setInterval(timers, 250);
    setInterval(recheck, 60000);
    go();
    poll();
  }

  // pick up role or access changes made by the mission lead
  async function recheck() {
    try {
      const r = await api('/api/auth');
      if (!r.ok) return;
      if (!r.j.user) { location.href = '/'; return; }
      if (r.j.user.role !== user.role || r.j.user.status !== user.status) location.reload();
      setDatabase(r.j.database);
    } catch (e) { /* offline: the poll status covers it */ }
  }

  boot();
})();
