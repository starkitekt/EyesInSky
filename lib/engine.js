'use strict';
// Mission engine: pure functions over a JSON state. Rules come from notify/matrix.json (the notification model).
const M = require('../notify/matrix.json');
const EV = {};
for (const [id, step, name, src, rec, esc] of M.ev) EV[id] = { id, step, name, src, rec, esc };
const POLICY = M.policy;
const ROLES = ['pilot', 'operator', 'crew'];
const STEPS = ['Brief', 'Launch and transit', 'Search', 'Evidence review', 'Landing zone', 'Approach and landing', 'Return and complete'];

// who must answer: the recipient that has a timer, else the first that must acknowledge
function resolverOf(eid) {
  const rec = EV[eid].rec, rs = Object.keys(rec);
  return rs.find(r => rec[r][3] && rec[r][4]) || rs.find(r => rec[r][3]) || null;
}
// choices offered to the resolver; the first one is the default
const CHOICES = {
  E07: ['Hold', 'Resume'], E08: ['Accept', 'Decline'], E11: ['Extend', 'End search'],
  E16: ['Confirm', 'Decline'], E24: ['Clear', 'Not clear'], E30: ['Hold'],
};

function newState(now) {
  return { v: 1, seq: 0, step: 1, created: now, route: 'A', lz: 'Alpha', alerts: [], log: [] };
}
const clone = s => JSON.parse(JSON.stringify(s));
const hhmm = t => new Date(t).toISOString().slice(11, 19);
function log(s, t, text, role) { s.log.push({ t, text, role: role || null }); if (s.log.length > 200) s.log.shift(); }

function paused(s) { return s.alerts.some(a => a.eid === 'E33' && a.status !== 'resolved'); }

function raise(s, eid, now, by, sim) {
  const e = EV[eid];
  if (!e) return null;
  const live = s.alerts.find(a => a.eid === eid && a.status === 'live');
  if (live) { live.count++; live.updated = now; return live; } // dedupe: same id updates the live alert
  const a = { id: 'A' + (++s.seq), eid, name: e.name, step: s.step, created: now, src: by || null, sim: !!sim, count: 1, status: 'live', rec: {}, lead: false, fired: [] };
  for (const r of Object.keys(e.rec)) {
    const [pri, action, target, ack, exp] = e.rec[r];
    a.rec[r] = { pri, action, target, ack: !!ack, expAt: exp ? now + exp * 1000 : null, state: 'live', seen: false };
  }
  s.alerts.push(a);
  if (s.alerts.length > 120) { const i = s.alerts.findIndex(x => x.status === 'resolved'); if (i >= 0) s.alerts.splice(i, 1); }
  log(s, now, (sim ? '[simulated] ' : '') + e.name, by || 'system');
  return a;
}

function expire(s, a, now) {
  a.status = 'expired'; a.expiredAt = now;
  a.onexpiry = POLICY.onexpiry[a.eid] || '';
  if (/lead/.test(a.onexpiry)) a.lead = true;
  for (const r of Object.keys(a.rec)) if (a.rec[r].expAt) a.rec[r].state = 'missed';
  log(s, now, `No answer: ${a.name}. ${a.onexpiry}`.trim(), 'system');
  if (a.eid === 'E28') raise(s, 'E29', now, 'pilot');
}

// time-driven rules: escalation and expiry. Deterministic, safe to run on every read.
function tick(s, now) {
  let changed = false;
  for (const a of s.alerts) {
    if (a.status !== 'live') continue;
    EV[a.eid].esc.forEach(([after, targets, pri], i) => {
      if (a.fired.includes(i) || now < a.created + after * 1000) return;
      a.fired.push(i); changed = true;
      for (const t of targets) {
        if (t === 'lead') { a.lead = true; log(s, now, `Mission lead called by voice: ${a.name}`, 'system'); continue; }
        if (!a.rec[t]) a.rec[t] = { pri, action: 'Open', target: '', ack: false, expAt: null, state: 'live', seen: false };
        a.rec[t].pri = Math.min(a.rec[t].pri, pri); a.rec[t].escalated = true;
        log(s, now, `Escalated to ${t}: ${a.name}`, 'system');
      }
    });
    const due = Object.values(a.rec).some(r => r.expAt && now >= r.expAt && r.state === 'live');
    if (due) { expire(s, a, now); changed = true; }
  }
  return changed;
}

function carry(s, now, from) {
  for (const a of s.alerts) {
    if (a.status === 'resolved') continue;
    for (const r of Object.values(a.rec)) {
      if (r.state === 'live' && r.pri >= 3) r.state = 'closed';
    }
    if (a.step < s.step) a.fromStep = a.step;
  }
  const open = s.alerts.some(a => a.status !== 'resolved' && a.eid !== 'E34' && Object.values(a.rec).some(r => r.pri <= 2 && r.state !== 'closed'));
  if (open) raise(s, 'E34', now, 'system');
}

const fail = msg => ({ error: msg });

// apply one action. returns { state } or { error }
function apply(state, act, now) {
  const s = clone(state);
  tick(s, now);
  const role = act.role;
  if (!ROLES.includes(role) && act.type !== 'reset') return fail('Unknown role');
  switch (act.type) {
    case 'reset': return { state: Object.assign(newState(now), { v: state.v + 1 }) };
    case 'raise': {
      const e = typeof act.eid === 'string' && Object.hasOwn(EV, act.eid) ? EV[act.eid] : null;
      if (!e) return fail('Unknown event');
      const sim = !!act.sim;
      if (!sim && e.src !== role) return fail(`${e.name} is raised by ${e.src || 'the system'}, not ${role}`);
      raise(s, act.eid, now, sim ? 'sim:' + role : role, sim);
      break;
    }
    case 'ack': {
      const a = s.alerts.find(x => x.id === act.alert);
      if (!a || !a.rec[role]) return fail('No such alert for this role');
      const r = a.rec[role];
      if (!r.seen) { r.seen = true; r.seenAt = now; log(s, now, `${role} acknowledged: ${a.name}`, role); }
      if (!r.ack && r.state === 'live') r.state = 'closed';
      break;
    }
    case 'resolve': {
      const a = s.alerts.find(x => x.id === act.alert);
      if (!a) return fail('No such alert');
      if (a.status === 'resolved') {
        return fail(`Already handled by ${a.resolvedBy} ${hhmm(a.resolvedAt)}`); // first actor wins
      }
      const owner = resolverOf(a.eid);
      const lateOperator = a.eid === 'E33' && a.status === 'expired' && role === 'operator';
      if (role !== owner && !lateOperator) return fail(`Only ${owner} can answer this`);
      if (paused(s) && a.eid !== 'E33' && ['E08', 'E16', 'E11'].includes(a.eid)) return fail('Approvals are paused: crew emergency open');
      const opts = CHOICES[a.eid] || [a.rec[role] ? a.rec[role].action : 'Done'];
      const choice = act.choice && opts.includes(act.choice) ? act.choice : opts[0];
      a.status = 'resolved'; a.resolvedBy = role; a.resolvedAt = now; a.choice = choice;
      for (const [r, x] of Object.entries(a.rec)) { if (r !== role) x.handledBy = role; x.state = 'closed'; }
      if (a.rec[role]) a.rec[role].seen = true;
      log(s, now, `${a.name}: ${choice}${lateOperator ? ' (pilot reached by voice)' : ''}`, role);
      if (a.eid === 'E16') raise(s, choice === 'Confirm' ? 'E18' : 'E19', now, role);
      if (a.eid === 'E28') raise(s, 'E29', now, role);
      if (a.eid === 'E08' && choice === 'Accept') s.route = 'B';
      if (a.eid === 'E24' && choice === 'Not clear') s.lz = 'Alpha held';
      break;
    }
    case 'step': {
      if (role === 'crew') return fail('Crew cannot change the step');
      const to = act.to;
      if (!Number.isInteger(to) || to < 1 || to > 7 || Math.abs(to - s.step) !== 1) return fail('Step must change by one');
      if (to < s.step && role !== 'operator') return fail('Only the operator can go back a step');
      if (paused(s)) return fail('Approvals are paused: crew emergency open');
      s.step = to; log(s, now, `Step ${to}: ${STEPS[to - 1]}`, role);
      carry(s, now, to);
      break;
    }
    default: return fail('Unknown action');
  }
  tick(s, now);
  s.v = state.v + 1;
  return { state: s };
}

// what a role sees: alerts ranked, banner = top live P1/P2 alert, others listed
function view(s, role, now) {
  const rank = id => POLICY.rank[id] || 99;
  const mine = s.alerts.filter(a => a.rec[role] && (a.rec[role].state !== 'closed' || a.status === 'resolved'))
    .map(a => ({ a, r: a.rec[role] }));
  const open = mine.filter(x => x.a.status !== 'resolved' && x.r.state !== 'closed')
    .sort((p, q) => p.r.pri - q.r.pri || rank(p.a.eid) - rank(q.a.eid) || q.a.created - p.a.created);
  return { open, paused: paused(s) };
}

module.exports = { EV, POLICY, ROLES, STEPS, CHOICES, newState, apply, tick, view, resolverOf, paused, raise };
