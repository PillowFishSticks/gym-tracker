import { load, save as persist, uid, blank } from './store.js';
import * as L from './logic.js';
import * as Sync from './sync.js';

let S = load();
const ui = { day: null, sheet: null, runForm: null, np: null, archiveTab: 'exercises', archiveQ: '', liftQ: '', range: '1m', open: {} };
const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LONG = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
const RUN = { threshold: 'Threshold run', long: 'Long run', easy: 'Easy run' };
const RUN_SHORT = { threshold: 'Threshold', long: 'Long', easy: 'Easy' };
const RUN_TYPES = ['threshold', 'long', 'easy'];
const NUDGE = 0.5; // kg per tap on the weight +/- buttons when logging or editing
const LIME = '#C6F432', BLUE = '#6CBCFF', ORANGE = '#FF8A3D', GREY = '#9A9DA3';

// ---------- small helpers ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => L.isoDate();
const todayKey = () => DAYS[(new Date().getDay() + 6) % 7];
const fmtW = (w) => (w ? String(w) : 'BW');
const kgUnit = (w) => (w ? '<span class="unit"> kg</span>' : '');
const int = (v, min, max, def) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? L.clamp(n, min, max) : def;
};
const num = (v) => {
  const n = parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? L.round(n) : null;
};

function save() {
  followPlan();
  S.savedAt = Date.now();
  if (!persist(S)) toast('Could not save — phone storage may be full');
  if (!S.demo && Sync.getSession()) {
    Sync.setDirty(true);
    schedulePush();
  }
}

// ---------- Google Sheet sync ----------
// The phone keeps its own copy (fast, works offline); changes go to the person's sheet in the
// background, and the sheet's copy is loaded when the app opens if it's newer.

let pushTimer = 0;
let pushing = false;
function schedulePush(delay = 1500) {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, delay);
}

async function pushNow() {
  const sess = Sync.getSession();
  if (!sess || S.demo || !Sync.isDirty()) return;
  if (pushing) return schedulePush(2000);
  if (!navigator.onLine) return setSync('offline');
  pushing = true;
  const sentAt = S.savedAt;
  try {
    const r = await Sync.pushRemote(sess.code, S, sentAt);
    if (!r.ok && r.error === 'code') return codeChanged();
    if (!r.ok) throw new Error(r.error);
    if (S.savedAt === sentAt) Sync.setDirty(false);
    setSync('ok');
  } catch (e) {
    setSync('error');
    schedulePush(30000);
  } finally {
    pushing = false;
  }
}

async function pullRemote() {
  const sess = Sync.getSession();
  if (!sess || S.demo) return;
  if (Sync.isDirty()) return pushNow();
  try {
    const r = await Sync.loadRemote(sess.code);
    if (!r.ok && r.error === 'code') return codeChanged();
    if (!r.ok) return;
    if (r.url && r.url !== sess.url) Sync.setSession({ ...sess, url: r.url });
    if (r.state && (r.savedAt || 0) > (S.savedAt || 0) && !Sync.isDirty()) {
      S = { ...blank(), ...r.state };
      persist(S);
      applyFixes();
      render();
    }
    setSync('ok');
  } catch (e) { /* offline: keep the phone's copy */ }
}

// The saved code no longer works (it was changed): sign in again. Unsaved changes on this
// phone are kept and sent up after signing in, because the sheet is the same one.
function codeChanged() {
  Sync.setSession(null);
  ui.sheet = null;
  ui.loginMsg = 'Your code has changed. Sign in with your new code.';
  location.hash = '#/today';
  render(true);
}

function setSync(state) {
  ui.sync = state;
  syncNote();
}

// A one-line note at the top of the page when something isn't in the sheet.
function syncNote() {
  const el = document.getElementById('syncnote');
  if (!el) return;
  let msg = '';
  if (Sync.getSession() && S.demo) {
    el.innerHTML = 'Demo data: nothing here is saved. <button class="linkbtn" data-act="clearDemo" style="padding:0;font-size:inherit;color:var(--lift)">Back to my data</button>';
    el.hidden = false;
    return;
  }
  else if (Sync.getSession() && Sync.isDirty() && (ui.sync === 'error' || ui.sync === 'offline')) msg = 'Not saved to your Google Sheet yet. It’ll retry when you’re online.';
  el.textContent = msg;
  el.hidden = !msg;
}

window.addEventListener('online', () => pushNow());

let toastTimer = 0;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 2600);
}

const svg = (d, size = 22, sw = 2) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  back: svg('<path d="M15 6l-6 6 6 6"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  list: svg('<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>'),
  pencil: svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>', 26),
  cal: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', 14),
  repeat: svg('<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>', 14),
  checkBig: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 38, 3.2),
  undo: svg('<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  bin: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', 20),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 30, 3),
  chevron: svg('<path d="M9 6l6 6-6 6"/>', 18),
  plus: svg('<path d="M12 5v14M5 12h14"/>', 24, 3),
  today: svg('<path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/>', 24),
  week: svg('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', 24),
  run: svg('<circle cx="14" cy="4.5" r="1.5"/><path d="M8 21l3-6 3 2v4M7 12l3-4h4l2 3 3 1M10 8l1 7"/>', 24),
  chart: svg('<path d="M4 19h16M5 15l4-4 4 3 6-7"/>', 24),
  search: svg('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>', 18),
  grip: svg('<circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/>', 22),
};

function arrow(dir) {
  if (dir === 'up') return `<span style="color:${LIME}" role="img" aria-label="Better">${svg('<path d="M12 19V5M6 11l6-6 6 6"/>', 20, 2.5)}</span>`;
  if (dir === 'down') return `<span style="color:${ORANGE}" role="img" aria-label="Worse">${svg('<path d="M12 5v14M6 13l6 6 6-6"/>', 20, 2.5)}</span>`;
  return `<span style="color:${GREY}" role="img" aria-label="Same">${svg('<path d="M5 12h14"/>', 20, 2.5)}</span>`;
}

// ---------- data helpers ----------

const cur = () => S.programs.find((p) => p.id === S.currentId && !p.archived) || null;
const prog = (id) => S.programs.find((p) => p.id === id);
const exName = (id) => S.exercises[id]?.name || 'Exercise';
// Reps-only exercises (e.g. abs) have no weight jump: reps just keep climbing.
const REPS_TOP = 100;
const repsOnly = (id) => !!S.exercises[id]?.repsOnly;
const exStep = (id) => (repsOnly(id) ? 0 : S.exercises[id]?.step ?? 2.5);
const rangeText = (it) => (repsOnly(it.exId) ? `${it.min}+` : `${it.min}–${it.max}`);
function setRepsOnly(ex, on, max) {
  if (!!ex.repsOnly === on) return;
  if (on) ex.repsOnly = true;
  else delete ex.repsOnly;
  // The switch belongs to the exercise, so every workout in the plan that uses it follows.
  for (const w of Object.values(cur()?.workouts || {})) for (const i of w.items) if (i.exId === ex.id) i.max = on ? REPS_TOP : Math.max(i.min, max);
}
// Programs with weeks: 0 have no end.
const lengthText = (p) => (p.weeks ? `${p.weeks} weeks` : 'No end');

// Next target for an exercise in a workout: weight plus a rep target per set.
// Targets and history are tracked per workout: hack squats in Tuesday's workout and in
// Thursday's are separate lifts with their own targets. S.targets['<exId>@<workoutId>'] is that
// workout's own target; S.targets['<exId>'] is the exercise's latest from any workout, used as
// the starting point the first time a workout does it.
const tKey = (exId, wid) => (wid ? `${exId}@${wid}` : exId);
const getT = (exId, wid) => (wid && S.targets[tKey(exId, wid)]) || S.targets[exId] || null;
function setT(exId, wid, t) {
  if (wid) S.targets[tKey(exId, wid)] = t;
  S.targets[exId] = { ...t };
}
const activeWid = () => S.active?.workoutId || null;

function targetFor(exId, item, wid) {
  const t = getT(exId, wid) || { weight: 0, reps: item.min };
  const sets = L.setTargets(t, item);
  return { weight: t.weight, sets, reps: sets[0] };
}
const setReps = (t, i) => t.sets[Math.min(i, t.sets.length - 1)];
// During a workout: the next set's target, adjusted to how the sets so far actually went.
const liveFor = (it, logs) => L.liveSet(it, targetFor(it.exId, it, activeWid()), exStep(it.exId), logs || []);
// '12' or '12·11·10' for a stored target
const tReps = (t) => L.repsText(t.sets && t.sets.length ? t.sets : [t.reps]);

function findExByName(name) {
  const n = name.trim().toLowerCase();
  return n ? Object.values(S.exercises).find((e) => e.name.toLowerCase() === n) : null;
}

// Every logged session of one exercise, oldest first.
// Sessions of an exercise, oldest first; only those from workout `wid` when it's given.
function exSessions(exId, wid) {
  const out = [];
  for (const s of S.sessions) {
    if (wid && s.workoutId !== wid) continue;
    for (const e of s.entries) if (e.exId === exId) out.push({ id: s.id, date: s.date, programId: s.programId, workoutId: s.workoutId, workoutName: s.workoutName, sets: e.sets });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
// Workouts are matched by name across programs (a new program copies them with new ids).
const wNameOf = (wid) => S.programs.find((p) => p.workouts?.[wid])?.workouts[wid].name || '';
const sameW = (s, wid, name) => s.workoutId === wid || (!!name && (s.workoutName || '').toLowerCase() === name.toLowerCase());
// The last time this workout did the exercise (or any workout, if this one never has).
function lastSession(exId, wid) {
  const all = exSessions(exId);
  const name = wid && wNameOf(wid);
  return (wid && all.filter((s) => sameW(s, wid, name)).at(-1)) || all.at(-1) || null;
}

// Most recent sets/rep-range used for an exercise in any program.
function lastConfig(exId) {
  const list = [cur(), ...S.programs.slice().reverse()].filter(Boolean);
  for (const p of list) for (const w of Object.values(p.workouts)) {
    const it = w.items.find((i) => i.exId === exId);
    if (it) return it;
  }
  return null;
}

const runsOf = (type) => S.runs.filter((r) => r.type === type).sort((a, b) => a.date.localeCompare(b.date));
const lastRun = (type) => runsOf(type).at(-1) || null;

function setsText(sets) {
  const ws = new Set(sets.map((s) => s.weight));
  if (ws.size === 1) {
    const w = sets[0].weight;
    return `${sets.map((s) => s.reps).join(' / ')} × ${fmtW(w)}${w ? ' kg' : ''}`;
  }
  return sets.map((s) => `${s.reps}×${fmtW(s.weight)}`).join(', ');
}

function weekLabel(p) {
  const w = L.weekOf(p.startDate, today());
  if (w < 1) return `Starts ${L.fmtDate(p.startDate)}`;
  if (!p.weeks) return `Week ${w}`;
  if (w > p.weeks) return 'Finished';
  return `Week ${w} of ${p.weeks}`;
}

// Every run type is judged on pace (faster = better); within 2 s/km counts as the same.
function runDir(a, b) {
  if (!a || !b) return 'same';
  const d = L.paceOf(a) - L.paceOf(b);
  return Math.abs(d) < 2 ? 'same' : d < 0 ? 'up' : 'down';
}

// ---------- router ----------

function route() {
  const h = location.hash.slice(2) || 'today';
  const [name, q] = h.split('?');
  return { name, params: Object.fromEntries(new URLSearchParams(q || '')) };
}

function go(name, params) {
  const q = params && Object.keys(params).length ? '?' + new URLSearchParams(params) : '';
  const h = '#/' + name + q;
  if (location.hash === h) render(true);
  else location.hash = h;
}

window.addEventListener('hashchange', () => {
  ui.sheet = null;
  ui.showAll = false;
  render(true);
});

const VIEWS = {
  today: vToday, train: vTrain, summary: vSummary, week: vWeek, workout: vWorkout, run: vRun,
  progress: vProgress, exercise: vExercise, runtype: vRunType, programs: vPrograms,
  newprogram: vNewProgram, archive: vArchive, program: vProgramDetail,
};
const TAB_OF = {
  today: 'today', summary: 'today', week: 'week', workout: 'week', programs: 'week', newprogram: 'week',
  program: 'progress', run: 'run', progress: 'progress', exercise: 'progress', runtype: 'progress', archive: 'progress',
};

function render(toTop) {
  const r = route();
  // #/demo is a shortcut that reloads fresh demo data (asks first if there's data already).
  if (r.name === 'demo') {
    history.replaceState(null, '', '#/today');
    A.loadDemo().finally(() => render(true));
    return;
  }
  let view = VIEWS[r.name] || vToday;
  if (r.name === 'train' && !S.active) view = vToday;
  if (!Sync.getSession()) {
    $app.className = 'full';
    $app.innerHTML = vLogin();
    renderSheet();
    return;
  }
  const full = view === vTrain;
  $app.className = full ? 'full' : '';
  $app.innerHTML = '<div id="syncnote" class="small missc" hidden></div>' + view(r.params) + (full ? '' : nav(TAB_OF[r.name] || 'today'));
  syncNote();
  if (toTop) window.scrollTo(0, 0);
  renderSheet();
  if (ui.reopen) { // a panel to show again after navigating back
    const f = ui.reopen;
    ui.reopen = null;
    f();
  }
}

function nav(active) {
  const tabs = [['today', 'Today', I.today], ['week', 'Program', I.week], ['run', 'Run', I.run], ['progress', 'Progress', I.chart]];
  return `<nav class="nav" aria-label="Main"><div class="nav-inner">${tabs
    .map(([k, l, ic]) => `<a href="#/${k}" data-act="tab" data-to="${k}" class="${k === 'run' ? 'runtab' : ''}" ${active === k ? 'aria-current="page"' : ''}>${ic}${l}</a>`)
    .join('')}</div></nav>`;
}

// ---------- sheet ----------

function openSheet(fn) {
  ui.sheet = fn;
  renderSheet();
}
function closeSheet() {
  ui.sheet = null;
  renderSheet();
}
function renderSheet() {
  $sheet.innerHTML = ui.sheet
    ? `<div class="backdrop" data-act="closeSheet"></div><div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div>${ui.sheet()}</div>`
    : '';
}

// The number in the middle is a real input, so any value can be typed as well as nudged.
// `obj` names the ui object it writes to (ui.miss, ui.tgt).
const stepper = (act, field, val, label, cls, obj) => `
  <div class="stepper">
    <button type="button" data-act="${act}" data-f="${field}" data-d="-1" aria-label="Less ${label}">−</button>
    <input class="val ${cls || ''}" value="${val}" inputmode="${field === 'reps' ? 'numeric' : 'decimal'}" data-input="typed" data-obj="${obj}" data-f="${field}" aria-label="${label}">
    <button type="button" data-act="${act}" data-f="${field}" data-d="1" aria-label="More ${label}">+</button>
  </div>`;

const backBtn = (to) => `<button class="iconbtn" data-act="${to ? 'go' : 'back'}" ${to ? `data-to="${to}"` : ''} aria-label="Back">${I.back}</button>`;

// =====================================================================
// Views
// =====================================================================

function vLogin() {
  return `
    <div class="grow"></div>
    <div class="stack4"><div class="eyebrow">Sort It Out</div><h1>Sign in</h1>
      <div class="sub">Enter your code. You’ll stay signed in on this phone.</div></div>
    <form class="stack" data-submit="login" autocomplete="off" style="gap:12px">
      <input class="input num" name="code" type="password" inputmode="numeric" pattern="[0-9]*" required aria-label="Your code" style="height:68px;font-size:34px;letter-spacing:.25em">
      <div class="small missc" id="loginerr" ${ui.loginMsg ? '' : 'hidden'}>${esc(ui.loginMsg || '')}</div>
      <button class="btn btn-primary" type="submit">Sign in</button>
    </form>
    <div class="grow" style="flex-grow:2"></div>`;
}

function vToday() {
  const p = cur();
  if (!p) {
    const had = S.programs.length > 0;
    return `
      <div class="stack4"><div class="eyebrow">${DAY_LONG[todayKey()]}</div><h1>${had ? 'No program running' : 'Welcome'}</h1></div>
      <p class="sub">${had
        ? 'Your last program is in the Archive. Start the next one when you’re ready.'
        : 'Set up your week once: which workout or run goes on which day. Then just open the app and tap Start.'}</p>
      <button class="btn btn-primary" data-act="go" data-to="newprogram">${had ? 'Start next program' : 'Set up my program'}</button>
      ${had ? '<button class="btn btn-ghost" data-act="go" data-to="archive">Open Archive</button>' : '<button class="btn btn-ghost" data-act="loadDemo">Try it with demo data first</button>'}`;
  }

  const key = ui.day || todayKey();
  const d = planDays(p)[key];
  const w = d.workout ? p.workouts[d.workout] : null;
  const finished = p.weeks > 0 && L.weekOf(p.startDate, today()) > p.weeks;
  const notToday = ui.day && ui.day !== todayKey();

  let h = `${notToday ? (ui.dayFrom === 'week' ? `<button class="backtoday" data-act="backWeek">${I.back} This week</button>` : `<button class="backtoday" data-act="cancelDay">${I.close} Cancel</button>`) : ''}
    <div class="stack4">
      <div class="eyebrow">${DAY_LONG[key]}${notToday ? ' (picked)' : ''} · ${esc(weekLabel(p))}</div>
      <h1>${esc(w ? w.name : d.run ? RUN[d.run] : 'Rest day')}</h1>
    </div>`;

  if (finished) {
    h += `<div class="card">
        <div class="eyebrow lift">Program complete</div>
        <div class="sub">${esc(p.name)} has finished its ${p.weeks} weeks. Start the next one and this one moves to the Archive.</div>
        <button class="btn btn-primary" data-act="go" data-to="newprogram">Start next program</button>
      </div>`;
  }
  const ws = weekStatus(p);
  const liftDone = ws.slots.find((s) => s.day === key && s.kind === 'lift' && s.doneOn);
  const runDone = ws.slots.find((s) => s.day === key && s.kind === 'run' && s.doneOn);

  // Another day of this week with everything planned already done: just show what was done.
  // (Today always keeps its buttons, in case another workout gets added.)
  if (notToday && (w || d.run) && (!w || liftDone) && (!d.run || runDone)) {
    const date = L.addDays(ws.mon, DAYS.indexOf(key));
    const ss = S.sessions.filter((s) => s.date === date);
    if (liftDone && !ss.includes(liftDone.ref)) ss.unshift(liftDone.ref);
    const rs = S.runs.filter((r) => r.date === date);
    if (runDone && !rs.includes(runDone.ref)) rs.unshift(runDone.ref);
    const back = `<button class="backtoday" data-act="cancelDay">${I.close} Cancel</button>`;
    return h.replace(back, `<button class="backtoday" data-act="cancelDay">${I.back} Today</button>`).replace(' (picked)', '')
      + ss.map((s) => sessionCard(s)).join('') + rs.map(runCard).join('');
  }

  if (S.active) h += `<button class="btn btn-primary" data-act="go" data-to="train">Resume workout</button>`;
  // Everything finished today stays on screen, whichever day it was planned for,
  // so doing another day's workout or a run adds to the list instead of replacing it.
  h += S.sessions.filter((s) => s.date === today()).map(sessionCard).join('');
  h += S.runs.filter((r) => r.date === today()).map(runCard).join('');

  const repeatNote = (s) => `<div class="hrow small lift" style="gap:6px;margin-top:-4px">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 16, 3)}
    Done ${s.doneOn === today() ? 'today' : DAY_LONG[DAYS[(L.parseDate(s.doneOn).getDay() + 6) % 7]]} · doing it again adds another session</div>`;

  if (w && liftDone && !notToday) {
    // Today's own workout already done this week (today's are shown above): no targets or Start.
    if (liftDone.ref.date !== today()) h += sessionCard(liftDone.ref);
  } else if (w) {
    // A picked day can always be done, even if it was done earlier this week.
    if (liftDone) h += repeatNote(liftDone);
    if (!w.items.length) {
      h += `<div class="empty">No exercises in ${esc(w.name)} yet.</div>
        <button class="btn btn-ghost" data-act="go" data-to="workout" data-id="${w.id}">Add exercises</button>`;
    } else {
      h += exList(w);
      if (!S.active) h += `<button class="btn btn-primary" data-act="start" data-id="${w.id}">Start workout</button>`;
      if (!S.active && notToday) h += `<button class="btn btn-ghost" data-act="cancelDay">Cancel</button>`;
      if (!S.active && !notToday) h += `<button class="linkbtn skipbtn" data-act="askSkip" data-kind="lift">Skip ${esc(w.name)} today</button>`;
    }
  }

  if (d.run && runDone && !notToday) {
    if (runDone.ref.date !== today()) h += runCard(runDone.ref);
  } else if (d.run) {
    if (runDone) h += repeatNote(runDone);
    const last = lastRun(d.run);
    h += `<div class="card">
        <div class="spread" style="align-items:center"><span class="tag run">${RUN[d.run]}</span>
        ${last ? `<span class="small">Last: ${L.fmtKm(last.distKm)} km · ${L.fmtDuration(L.paceOf(last))}/km</span>` : ''}</div>
        <button class="btn btn-run" data-act="logRun" data-type="${d.run}">Log run</button>
        ${notToday ? '' : `<button class="linkbtn skipbtn" data-act="askSkip" data-kind="run" style="margin:-4px 0 -8px">Skip ${RUN[d.run].toLowerCase()} today</button>`}
      </div>`;
  }

  if (!w && !d.run) {
    h += `<p class="sub">Nothing planned${notToday ? '' : ' today'}.</p>
      <button class="btn btn-ghost" data-act="daySheet" data-day="${key}">Plan ${DAY_LONG[key]}</button>`;
  }
  h += `<button class="btn btn-ghost" data-act="pickDay">Do a different day</button>`;
  const ws2 = weekStatus(p);
  const nDone = ws2.slots.filter((s) => s.doneOn).length;
  h += `<button class="row" data-act="openWeek">
      <span><span class="name">This week</span><span class="meta" style="display:block">${nDone} of ${ws2.slots.length} done${weekChanged(p) ? ' · changed for this week' : ''}</span></span>
      <span class="muted">${I.chevron}</span></button>`;
  return h;
}

// A workout's exercises with their next targets (Today and the day viewer).
function exList(w) {
  return `<div class="stack">${w.items
    .map((it, i) => {
      const t = targetFor(it.exId, it, w.id);
      return `<div class="row exrow ${ssClass(w.items, i)}"><div><div class="name">${esc(exName(it.exId))}</div><div class="meta">${it.group ? '<span class="lift">Superset</span> · ' : ''}${it.sets} sets · ${rangeText(it)} reps</div></div>
        <div class="big">${L.repsText(t.sets)} × ${fmtW(t.weight)}${kgUnit(t.weight)}</div></div>`;
    })
    .join('')}</div>`;
}

const doneWhen = (iso) => (iso === today() ? 'today' : `on ${DAY_LONG[DAYS[(L.parseDate(iso).getDay() + 6) % 7]]}`);
const tickIcon = () => svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 22, 3);

// A finished workout: what was done on each exercise. This week's have a pencil that opens
// the whole workout for fixing.
function sessionCard(s, from = '') {
  const sets = s.entries.reduce((n, e) => n + e.sets.length, 0);
  const edit = s.date >= weekMonday();
  return `<div class="card done">
      <div class="hrow lift" style="gap:8px"><span>${tickIcon()}</span><span class="cond grow" style="font-size:26px">${esc(s.workoutName)} complete</span>
        ${edit ? `<button class="iconbtn delbtn" data-act="editWorkout" data-id="${s.id}" data-from="${from}" aria-label="Edit ${esc(s.workoutName)}" style="margin-right:-14px">${svg('<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>', 20)}</button>` : ''}
        <button class="iconbtn delbtn" data-act="askDelSession" data-id="${s.id}" aria-label="Delete ${esc(s.workoutName)}">${I.bin}</button></div>
      <div class="small">Done ${doneWhen(s.date)} · ${sets} sets · ${s.minutes} min</div>
      <div class="stack4">${s.entries.map((e) => `<div class="line-item" style="padding:9px 0;min-height:0"><span>${esc(exName(e.exId))}</span><span class="muted">${esc(setsText(e.sets))}</span></div>`).join('')}</div>
    </div>`;
}

function runCard(r) {
  return `<div class="card done">
      <div class="hrow runc" style="gap:8px"><span>${tickIcon()}</span><span class="cond grow" style="font-size:24px">${RUN[r.type]} logged</span>
        <button class="iconbtn delbtn" data-act="askDelRun" data-id="${r.id}" aria-label="Delete ${RUN[r.type].toLowerCase()}">${I.bin}</button></div>
      <div class="small">Done ${doneWhen(r.date)} · ${L.fmtKm(r.distKm)} km in ${L.fmtDuration(r.timeSec)} · ${L.fmtDuration(L.paceOf(r))}/km</div>
    </div>`;
}

// Confirmation panel: ui.ask = { title, body, yes, act, id }
function sAsk() {
  const a = ui.ask;
  return `
    <div class="stack4"><h2>${esc(a.title)}</h2><div class="sub">${esc(a.body)}</div></div>
    <div class="grid2">
      <button class="btn btn-ghost" data-act="closeSheet">Cancel</button>
      <button class="btn btn-delete" data-act="${a.act}" data-id="${a.id}">${esc(a.yes)}</button>
    </div>`;
}

// Remove a logged workout. Exercises it moved on get their previous target back,
// as long as nothing newer has been logged for them since.
function deleteSession(id) {
  const s = S.sessions.find((x) => x.id === id);
  if (!s) return;
  S.sessions = S.sessions.filter((x) => x !== s);
  for (const e of s.entries) {
    const newer = S.sessions.some((x) => x.date >= s.date && x.workoutId === s.workoutId && x.entries.some((y) => y.exId === e.exId));
    if (!newer && e.target) setT(e.exId, s.workoutId, { weight: e.target.weight, reps: e.target.reps, sets: e.target.sets, miss: 0 });
  }
}

function sPickDay() {
  const p = cur();
  return `<h2>Which day?</h2><div class="stack">${DAYS.map((k) => {
    const d = planDays(p)[k];
    const w = d.workout && p.workouts[d.workout];
    const label = [w && w.name, d.run && RUN[d.run]].filter(Boolean).join(' + ') || 'Rest';
    return `<button class="row ${k === todayKey() ? 'today' : ''}" data-act="setDay" data-day="${k}"><span class="name">${DAY_LONG[k]}</span><span class="small">${esc(label)}</span></button>`;
  }).join('')}</div>`;
}

// ---------- active workout ----------

function vTrain() {
  const a = S.active;
  const it = a.items[a.ex];
  if (!it) {
    // Last set logged: pause here so there's a chance to add one more exercise before finishing.
    const sets = Object.values(a.logs).reduce((n, l) => n + l.length, 0);
    return `
    <div class="spread" style="align-items:center">
      <button class="iconbtn" data-act="undo" aria-label="Undo last set" ${a.hist.length ? '' : 'disabled'}>${I.undo}</button>
      <button class="iconbtn" data-act="pickEx" aria-label="See today's exercises">${I.list}</button>
    </div>
    <div class="stack4"><h1>All done</h1><div class="sub">${sets} set${sets === 1 ? '' : 's'} logged. Fancy one more, or call it a day?</div></div>
    <div class="grow"></div>
    ${(() => { const p = justDone(a, null); return p ? `<button class="btn btn-ghost" data-act="moreSet" data-k="${p.k}">+ One more set of ${esc(exName(p.exId))}</button>` : ''; })()}
    <button class="btn btn-ghost" data-act="addTodayForm">+ Add another exercise</button>
    <button class="btn btn-primary" data-act="finishNow">Finish workout</button>`;
  }
  const logs = a.logs[it.k] || [];
  const t = liveFor(it, logs);
  const prev = lastSession(it.exId, a.workoutId);
  const bars = Array.from({ length: Math.max(it.sets, logs.length) }, (_, i) =>
    i < logs.length ? (logs[i].hit ? 'hit' : 'missed') : i === logs.length ? 'now' : '');

  return `
    <div class="spread" style="align-items:center">
      <button class="iconbtn" data-act="endWorkout" aria-label="End workout">${I.close}</button>
      <button class="linkbtn" data-act="pickEx" style="color:var(--muted);font-weight:500">Exercise ${a.ex + 1} of ${a.items.length}</button>
      <span class="hrow" style="gap:8px">
        <button class="iconbtn" data-act="undo" aria-label="Undo last set" ${a.hist.length ? '' : 'disabled'}>${I.undo}</button>
        <button class="iconbtn" data-act="pickEx" aria-label="Choose which exercise to do next">${I.list}</button>
      </span>
    </div>
    <div class="stack4">
      ${it.group ? `<div><span class="tag lift">Superset${(() => { const n = nextInSuperset(a, it); return n ? ` · next: ${esc(exName(n.exId))}` : ' · last one'; })()}</span></div>` : ''}
      <h1>${esc(exName(it.exId))}</h1>
      <div class="sub">Range ${rangeText(it)} reps · ${prev ? `last time ${esc(setsText(prev.sets))}` : 'first time'}</div>
      ${todayNote(it) ? `<div class="small">${esc(todayNote(it))}</div>` : ''}
      <button class="linkbtn" data-act="exOpts" data-k="${it.k}" style="align-self:flex-start;padding:4px 0">Sets, swap, skip or superset</button>
      ${(() => { const p = justDone(a, it); return p ? `<button class="linkbtn" data-act="moreSet" data-k="${p.k}" style="align-self:flex-start;padding:0;color:var(--muted);font-weight:500">+ One more set of ${esc(exName(p.exId))}</button>` : ''; })()}
    </div>
    <div class="setbars" aria-hidden="true">${bars.map((c) => `<span class="${c}"></span>`).join('')}</div>
    <div class="setcard">
      <div class="eyebrow">Set ${logs.length + 1} of ${it.sets}</div>
      <div class="setnum"><span class="n">${t.reps}</span><span class="x">×</span><span class="n">${fmtW(t.weight)}</span></div>
      <div class="setlabels"><span>reps</span><span>${t.weight ? 'kg' : 'bodyweight'}</span></div>
      ${t.why ? `<div class="small" style="margin-top:6px">${esc(t.why)}</div>` : ''}
      ${logs.length ? `<button class="linkbtn" data-act="editActive" data-k="${it.k}" style="margin-top:8px;color:var(--muted);font-weight:500">Done: ${esc(setsText(logs))} · <span class="lift">&nbsp;Edit</span></button>` : ''}
    </div>
    ${(() => {
      // One row: Different (pencil) · same as last week · same as last set · Done (tick)
      const wk = lastWeekSet(it, logs.length);
      const ls = logs.at(-1);
      const lbl = (s) => `${s.reps} × ${fmtW(s.weight)}`;
      return `<div class="actrow">
        <button class="act-diff" data-act="missed" aria-label="Different: log other reps or weight">${I.pencil}</button>
        <button class="act-quick" data-act="sameWeek" ${wk ? '' : 'disabled'} aria-label="Same as last week${wk ? ': ' + lbl(wk) : ''}">${I.cal}<b>${wk ? lbl(wk) : '—'}</b></button>
        <button class="act-quick" data-act="sameSet" ${ls ? '' : 'disabled'} aria-label="Same as last set${ls ? ': ' + lbl(ls) : ''}">${I.repeat}<b>${ls ? lbl(ls) : '—'}</b></button>
        <button class="act-done" data-act="done" aria-label="Done">${I.checkBig}</button>
      </div>`;
    })()}`;
}

// Logs are keyed by each item's `k` (not its position) so skipped exercises can move to the end.
function sQueue() {
  const a = S.active;
  const now = a.items[a.ex];
  const open = (i) => i >= a.ex && a.items[i] && !isDone(a, a.items[i]);
  const chain = svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 16, 2.2);
  return `
    <div class="stack4"><h2>What's next?</h2><div class="sub">Drag ⠿ to change the order. Tap ${chain.replace('<svg', '<svg style="vertical-align:-3px"')} between two exercises to superset them (link three for a tri-set). Just for today.</div></div>
    <div class="stack queue" data-sortable="queue">${a.items.map((it, i) => {
      const done = (a.logs[it.k] || []).length;
      const status = `${done}/${it.sets} sets`;
      const note = todayNote(it) ? `<div class="meta">${esc(todayNote(it))}</div>` : '';
      const name = `<div class="grow"><div class="name${i < a.ex ? ' muted' : ''}">${esc(exName(it.exId))}${it.group ? '<span class="sslabel">Superset</span>' : ''}</div>${note}</div>`;
      // A link button on the boundary with the next exercise (both still to do).
      const linked = !!it.group && a.items[i + 1]?.group === it.group;
      const link = open(i) && open(i + 1)
        ? `<button class="linker${linked ? ' on' : ''}" data-act="qLink" data-i="${i}" aria-pressed="${linked}" aria-label="${linked ? 'Unlink' : 'Superset'} ${esc(exName(it.exId))} and ${esc(exName(a.items[i + 1].exId))}">${chain}${linked ? '' : '<span>Superset</span>'}</button>`
        : '';
      let row;
      if (i < a.ex) {
        row = `<button class="row ${ssClass(a.items, i)}" data-act="editActive" data-k="${it.k}">${name}<span class="hrow small" style="gap:6px"><span class="lift">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 18, 3)}</span>${it.stop ? 'Stopped' : 'Done'} · edit</span></button>`;
      } else {
        const grip = `<span class="handle" data-handle aria-label="Drag to reorder">${I.grip}</span>`;
        row = `<button class="row ${ssClass(a.items, i)}" data-act="exOpts" data-k="${it.k}" style="justify-content:flex-start${i === a.ex ? `;box-shadow: inset 0 0 0 2px ${LIME}` : ''}">${grip}${name}<span class="small${i === a.ex ? ' lift' : ''}" style="white-space:nowrap">${i === a.ex ? 'Now · ' : ''}${status}</span></button>`;
      }
      return `<div class="qitem" data-idx="${i}" ${i < a.ex ? 'data-locked' : ''}>${row}${link}</div>`;
    }).join('')}</div>
    <button class="btn btn-ghost btn-small" data-act="addTodayForm">+ Add an exercise for today</button>
    <button class="btn btn-ghost btn-small" data-act="editPlan">Change the plan for this workout</button>
    ${now ? `<button class="btn btn-ghost" data-act="closeSheet">Keep going with ${esc(exName(now.exId))}</button>` : ''}`;
}

// ---------- today-only changes during a workout ----------
// Swaps, skips, extra exercises and superset changes only touch S.active, never the plan.
// it.from = the planned exercise a swap replaced; it.today = added just for today;
// it.tg = superset changed today (plan edits won't regroup it); it.stop = finished early.

const planKey = (x) => x.from || x.exId;
const isDone = (a, x) => !!x.stop || (a.logs[x.k] || []).length >= x.sets;
// The exercise whose last set was just logged, if it's now finished and isn't `now`.
function justDone(a, now) {
  const p = activeItem(a.hist.at(-1));
  return p && p !== now && isDone(a, p) ? p : null;
}
const activeItem = (k) => S.active.items.find((x) => String(x.k) === String(k));

function nextK(a) {
  const used = [...a.items.map((x) => x.k), ...Object.keys(a.logs).map(Number)];
  a.nextK = Math.max(a.nextK || 0, ...used.map((k) => k + 1), 0);
  return a.nextK++;
}

function todayNote(it) {
  if (it.today) return 'Added today';
  if (it.from) return `Instead of ${exName(it.from)} today`;
  return '';
}

const planOf = (a) => prog(a.programId)?.workouts[a.workoutId] || null;
const planSig = (w) => JSON.stringify(w.items.map((x) => [x.exId, x.sets, x.min, x.max, x.group || '']));

// The plan for this workout was edited mid-workout: bring the changes into the workout in
// progress, keeping what's been logged and today's own swaps, skips and extras.
function followPlan() {
  const a = S.active;
  const w = a && planOf(a);
  if (!w) return;
  const sig = planSig(w);
  if (a.planSig === sig) return;
  const first = a.planSig == null; // older workouts didn't record it: just start following
  a.planSig = sig;
  if (first) return;
  const skipped = a.skipped || [];
  const logged = (x) => (a.logs[x.k] || []).length > 0;
  const used = new Set();
  const order = [];
  for (const p of w.items) {
    let x = a.items.find((y) => !used.has(y) && planKey(y) === p.exId);
    if (!x) {
      if (skipped.includes(p.exId)) continue;
      x = { exId: p.exId, sets: p.sets, min: p.min, max: p.max, k: nextK(a), ...(p.group ? { group: p.group } : {}) };
    } else if (!x.from) {
      Object.assign(x, { sets: p.sets, min: p.min, max: p.max });
    }
    if (!x.tg) {
      if (p.group) x.group = p.group;
      else delete x.group;
    }
    used.add(x);
    order.push(x);
  }
  // Extras added today, and anything already logged that's no longer in the plan, stay.
  const extras = a.items.filter((x) => !used.has(x) && (x.today || logged(x)));
  const keep = new Set([...order, ...extras]);
  const now = a.items[a.ex];
  const done = a.items.filter((x) => keep.has(x) && isDone(a, x));
  // The exercise you're on (with its superset partners, in their current turn order) stays put
  // once any of them has a set logged.
  const block = now && keep.has(now) && !isDone(a, now)
    ? [now, ...(now.group ? a.items.slice(a.ex + 1).filter((x) => x.group === now.group && keep.has(x) && !isDone(a, x)) : [])]
    : [];
  const pinned = block.some(logged) ? block : [];
  const todo = order.filter((x) => !isDone(a, x) && !pinned.includes(x));
  for (const e of extras) {
    if (isDone(a, e) || pinned.includes(e)) continue;
    const before = a.items.slice(0, a.items.indexOf(e)).reverse().find((y) => todo.includes(y));
    todo.splice(before ? todo.indexOf(before) + 1 : 0, 0, e);
  }
  a.items = [...done, ...pinned, ...todo];
  a.ex = done.length;
  normGroups(a.items);
}

// Options for one exercise in the workout in progress.
function sExOpts() {
  const a = S.active;
  const it = activeItem(ui.opt);
  if (!it) return '<div class="empty">That exercise has gone.</div>';
  const i = a.items.indexOf(it);
  const n = (a.logs[it.k] || []).length;
  const others = a.items.filter((x, j) => j >= a.ex && x !== it && (!it.group || x.group !== it.group));
  return `
    <div class="stack4"><h2>${esc(exName(it.exId))}</h2><div class="sub">${n}/${it.sets} sets${todayNote(it) ? ' · ' + esc(todayNote(it)) : ''}</div></div>
    ${i !== a.ex ? `<button class="btn btn-primary" data-act="jumpEx" data-i="${i}">Do this now</button>` : ''}
    <div class="eyebrow">Just for today</div>
    <div class="stack" style="gap:8px">
      <div class="spread" style="align-items:center;background:var(--bg);border-radius:14px;padding:6px 6px 6px 14px">
        <span style="font-size:16px;font-weight:600">Sets today${it.plan && it.plan !== it.sets ? ` <span class="small">(plan ${it.plan})</span>` : ''}</span>
        <span class="hrow" style="gap:6px">
          <button class="iconbtn" data-act="lessSet" data-k="${it.k}" aria-label="One set fewer" ${it.sets <= Math.max(1, n) ? 'disabled' : ''} style="font-size:24px">−</button>
          <span class="cond" style="font-size:28px;min-width:28px;text-align:center">${it.sets}</span>
          <button class="iconbtn" data-act="moreSet" data-k="${it.k}" data-stay="1" aria-label="One more set" style="font-size:24px">+</button>
        </span>
      </div>
      ${n ? '' : `<button class="btn btn-ghost btn-small" data-act="swapForm" data-k="${it.k}">Swap for another exercise</button>`}
      ${it.group ? `<button class="btn btn-ghost btn-small" data-act="ssOut" data-k="${it.k}">Take out of superset</button>` : ''}
      ${others.map((x) => `<button class="btn btn-ghost btn-small" data-act="ssWith" data-k="${it.k}" data-w="${x.k}" style="color:var(--lift)">${it.group ? 'Add' : 'Superset with'} ${esc(exName(x.exId))}${it.group ? ' to superset' : ''}</button>`).join('')}
      <button class="btn btn-ghost btn-small" data-act="skipEx" data-k="${it.k}" style="color:var(--miss)">${n ? `Stop here · ${n} set${n > 1 ? 's' : ''} is enough` : 'Skip it today'}</button>
    </div>
    <div class="small">Your plan stays the same. To change it for good, use “Change the plan” in the exercise list.</div>`;
}

// The name / sets / reps / kg fields, shared by "Add exercise" in the plan and today's swaps and extras.
function exFields(d = {}) {
  const names = Object.values(S.exercises).map((e) => e.name).sort((a, b) => a.localeCompare(b));
  return `
      <label class="field">Name<input class="input" name="exname" list="exlist" data-input="exname" required placeholder="e.g. Bicycle crunch" autocapitalize="sentences"></label>
      <datalist id="exlist">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
      <div class="grid4">
        <label class="field">Sets<input class="input num" name="sets" type="number" inputmode="numeric" min="1" max="20" value="${d.sets ?? 3}" required></label>
        <label class="field">Min reps<input class="input num" name="min" type="number" inputmode="numeric" min="1" max="100" value="${d.min ?? 10}" required></label>
        <label class="field">Max reps<input class="input num" name="max" type="number" inputmode="numeric" min="1" max="100" value="${d.max ?? 15}" required></label>
        <label class="field">kg<input class="input num" name="kg" type="text" inputmode="decimal" placeholder="0"></label>
      </div>
      <label class="hrow small" style="justify-content:space-between">When you hit the top of the range, add
        <span class="hrow" style="gap:8px"><input class="input num" name="step" type="text" inputmode="decimal" value="2.5" style="width:84px;height:46px" aria-label="Weight jump in kg">kg</span></label>
      <label class="toggle" style="border:0;min-height:44px"><span>Reps only, never add weight</span><input type="checkbox" name="repsonly"${d.exId && repsOnly(d.exId) ? ' checked' : ''}></label>
      <div class="small" id="exhint"></div>`;
}

// Read exFields: finds or creates the exercise and sets its starting target if needed.
function exFromForm(f, wid) {
  const name = f.exname.value.trim();
  if (!name) return null;
  const sets = int(f.sets.value, 1, 20, 3);
  const min = int(f.min.value, 1, 100, 10);
  const only = f.repsonly.checked;
  const max = only ? REPS_TOP : Math.max(min, int(f.max.value, 1, 100, min));
  const kg = only ? 0 : f.kg.value.trim() === '' ? null : num(f.kg.value);
  const step = num(f.step.value) || 2.5;
  let ex = findExByName(name);
  const known = !!ex;
  if (!ex) {
    ex = { id: uid(), name, step };
    S.exercises[ex.id] = ex;
  } else {
    ex.step = step;
  }
  setRepsOnly(ex, only, max);
  const t = getT(ex.id, wid);
  if (!t) setT(ex.id, wid, { weight: kg || 0, reps: min, sets: [min], miss: 0 });
  else if (kg != null && kg !== t.weight) setT(ex.id, wid, { weight: kg, reps: min, sets: [min], miss: 0 });
  return { ex, sets, min, max, carried: known && !!t };
}

// Swap an exercise (ui.swap = { k }) or add one (ui.swap = { k: null }) for today only.
function sSwap() {
  const it = ui.swap.k != null ? activeItem(ui.swap.k) : null;
  return `
    <div class="stack4"><h2>${it ? `Swap ${esc(exName(it.exId))}` : 'Add an exercise'}</h2>
      <div class="sub">Just for today${it && it.group ? ' · stays in the superset' : ''}. Your plan stays the same.</div></div>
    <form class="addform" data-submit="${it ? 'swapEx' : 'addToday'}" autocomplete="off" style="margin:0">
      ${exFields(it || {})}
      <button class="btn btn-primary" type="submit" style="height:58px;font-size:24px">${it ? 'Swap' : 'Add'}</button>
    </form>`;
}

// Edit logged sets: used during a workout and for past sessions.
// ui.es = { title, sub, sets: [{reps, weight}], step, save(sets) }
function sEditSets() {
  const es = ui.es;
  const mini = (i, f, v) => `
    <div class="mini">
      <button type="button" data-act="esStep" data-i="${i}" data-f="${f}" data-d="-1" aria-label="Less ${f}">−</button>
      <input value="${v}" inputmode="${f === 'reps' ? 'numeric' : 'decimal'}" data-input="typed" data-obj="es" data-i="${i}" data-f="${f}" aria-label="Set ${i + 1} ${f}">
      <button type="button" data-act="esStep" data-i="${i}" data-f="${f}" data-d="1" aria-label="More ${f}">+</button>
    </div>`;
  return `
    <div class="stack4"><h2>${esc(es.title)}</h2><div class="sub">${esc(es.sub)}</div></div>
    <div class="setedit small"><span></span><span class="center">Reps</span><span class="center">kg</span><span></span></div>
    <div class="stack">${es.sets.map((s, i) => `
      <div class="setedit"><span class="small">${i + 1}</span>${mini(i, 'reps', s.reps)}${mini(i, 'weight', s.weight)}
        <button class="iconbtn" data-act="esDel" data-i="${i}" aria-label="Delete set ${i + 1}">${I.close}</button></div>`).join('')}
      ${es.sets.length ? '' : '<div class="empty">No sets. Saving removes this exercise from the session.</div>'}
    </div>
    <button class="btn btn-ghost btn-small" data-act="esAdd">+ Add a set</button>
    <button class="btn btn-primary" data-act="esSave">Save changes</button>`;
}

// Apply corrected sets to one exercise of a finished workout. No sets = it was never done.
// If this is the latest session of that workout for the exercise, next time's target is
// re-worked out from the corrected sets (or put back to before, if removed). Returns true then.
function applyEntryEdit(s, e, sets) {
  const latest = exSessions(e.exId, s.workoutId).at(-1);
  const isLatest = latest && latest.id === s.id && e.target;
  if (sets.length) {
    if (e.target && e.cfg) {
      const tr = L.setTargets(e.target, e.cfg);
      e.sets = sets.map((x, i) => ({ ...x, hit: L.beats(x, e.target.weight, tr[Math.min(i, tr.length - 1)]) }));
    } else e.sets = sets.map((x) => ({ ...x }));
    if (isLatest && e.cfg) {
      const nx = L.nextTarget({ ...e.cfg, sets: Math.min(e.cfg.sets, sets.length) }, exStep(e.exId), e.target, e.sets, 0);
      setT(e.exId, s.workoutId, { weight: nx.weight, reps: nx.reps, sets: nx.sets, miss: nx.miss });
    }
  } else {
    s.entries = s.entries.filter((x) => x !== e);
    if (isLatest) setT(e.exId, s.workoutId, { weight: e.target.weight, reps: e.target.reps, sets: e.target.sets, miss: 0 });
  }
  return !!isLatest;
}

// Fix a whole finished workout at once: every exercise's sets on one screen.
// ui.ws = { sid, from, entries: [{ exId, sets }] } is a draft; nothing changes until Save.
function sEditWorkout() {
  const ws = ui.ws;
  const s = S.sessions.find((x) => x.id === ws.sid);
  if (!s) return '<div class="empty">That workout has gone.</div>';
  const mini = (e, i, f, v) => `
    <div class="mini">
      <button type="button" data-act="wsStep" data-e="${e}" data-i="${i}" data-f="${f}" data-d="-1" aria-label="Less ${f}">−</button>
      <input value="${v}" inputmode="${f === 'reps' ? 'numeric' : 'decimal'}" data-input="typed" data-obj="ws" data-e="${e}" data-i="${i}" data-f="${f}" aria-label="Set ${i + 1} ${f}">
      <button type="button" data-act="wsStep" data-e="${e}" data-i="${i}" data-f="${f}" data-d="1" aria-label="More ${f}">+</button>
    </div>`;
  return `
    <div class="stack4"><h2>Edit ${esc(s.workoutName)}</h2><div class="sub">${esc(L.fmtDate(s.date, { weekday: 'long' }))}</div></div>
    ${ws.entries.map((x, e) => `
      <div class="stack" style="gap:8px">
        <div class="spread" style="align-items:center"><span style="font-size:18px;font-weight:600">${esc(exName(x.exId))}</span>
</div>
        ${x.sets.length ? `<div class="setedit small"><span></span><span class="center">Reps</span><span class="center">kg</span><span></span></div>` : ''}
        ${x.sets.map((st, i) => `
          <div class="setedit"><span class="small">${i + 1}</span>${mini(e, i, 'reps', st.reps)}${mini(e, i, 'weight', st.weight)}
            <button class="iconbtn" data-act="wsDel" data-e="${e}" data-i="${i}" aria-label="Delete set ${i + 1}">${I.close}</button></div>`).join('')}
        ${x.sets.length ? '' : '<div class="small missc">No sets: saving removes it from this workout, as if skipped.</div>'}
        <button class="linkbtn" data-act="wsAdd" data-e="${e}" style="align-self:flex-start;padding:4px 0">+ Add a set</button>
      </div>`).join('<div style="border-top:1px solid var(--line2)"></div>')}
    <div class="sheetbar grid2">
      <button class="btn btn-ghost" data-act="wsCancel">Cancel</button>
      <button class="btn btn-primary" data-act="wsSave" style="height:52px;font-size:22px">Save</button>
    </div>`;
}

function openSetEditor(title, sub, sets, step, onSave, after) {
  ui.es = { title, sub, sets: sets.map((s) => ({ ...s })), step, save: onSave, after };
  openSheet(sEditSets);
}

// What was done on set `i` the last time this exercise was done (its last set if it had fewer).
function lastWeekSet(it, i) {
  const prev = lastSession(it.exId, activeWid());
  if (!prev || !prev.sets.length) return null;
  return prev.sets[Math.min(i, prev.sets.length - 1)];
}

// Log a set with given reps/weight, judged against this set's target.
function logAs(s) {
  const a = S.active;
  const it = a.items[a.ex];
  logSet({ reps: s.reps, weight: s.weight, hit: hitPlan(it, (a.logs[it.k] || []).length, s) });
}

// ---------- supersets ----------
// Exercises next to each other with the same item.group are a superset: their sets alternate
// (A1, B1, A2, B2 ...). Groups are always kept contiguous and at least two long.

function normGroups(items) {
  let i = 0;
  while (i < items.length) {
    const g = items[i].group;
    if (!g) { i++; continue; }
    let j = i;
    while (j < items.length && items[j].group === g) j++;
    const id = uid();
    for (let x = i; x < j; x++) {
      if (j - i > 1) items[x].group = id;
      else delete items[x].group;
    }
    i = j;
  }
}

// Row classes so a superset reads as one joined block in lists.
function ssClass(items, i) {
  const g = items[i].group;
  if (!g) return '';
  const first = i === 0 || items[i - 1].group !== g;
  const last = i === items.length - 1 || items[i + 1].group !== g;
  return `ss${first ? ' ss-first' : ''}${last ? ' ss-last' : ''}`;
}

// The superset member that comes after `it` (wrapping round), skipping finished ones.
function nextInSuperset(a, it) {
  if (!it.group) return null;
  let end = a.ex;
  while (end < a.items.length && a.items[end].group === it.group) end++;
  const block = a.items.slice(a.ex, end);
  const pos = block.indexOf(it);
  return [...block.slice(pos + 1), ...block.slice(0, pos)].find((x) => !isDone(a, x)) || null;
}

// Set bars stay honest against the plan's own target for that set, judged on strength
// so more reps at a lighter weight can still count (15 × 45 beats 10 × 50).
function hitPlan(it, i, s) {
  const t = targetFor(it.exId, it, activeWid());
  return L.beats(s, t.weight, setReps(t, i));
}

function logSet(set) {
  const a = S.active;
  const it = a.items[a.ex];
  (a.logs[it.k] = a.logs[it.k] || []).push(set);
  a.hist.push(it.k);
  const done = (x) => isDone(a, x);
  if (it.group) {
    // Rotate the superset so the next member with sets left comes up; finished ones move behind.
    let end = a.ex;
    while (end < a.items.length && a.items[end].group === it.group) end++;
    const block = a.items.slice(a.ex, end);
    const pos = block.indexOf(it);
    const cycle = [...block.slice(pos + 1), ...block.slice(0, pos + 1)];
    const finished = block.filter(done);
    const open = cycle.filter((x) => !done(x));
    a.items.splice(a.ex, block.length, ...finished, ...open);
    a.ex += finished.length;
  } else if (done(it)) {
    a.ex++;
  }
  save();
  render(true);
}

const vsCls = (v, target) => (v > target ? 'lift' : v < target ? 'missc' : '');

function sMissed() {
  const m = ui.miss;
  return `
    <div class="stack4"><h2>What did you get?</h2><div class="sub">Target was ${m.t.reps} × ${fmtW(m.t.weight)}${m.t.weight ? ' kg' : ''}</div></div>
    <div class="stack"><div class="eyebrow">Reps</div>${stepper('mstep', 'reps', m.reps, 'reps', vsCls(m.reps, m.t.reps), 'miss')}</div>
    <div class="stack"><div class="eyebrow">Weight (kg)</div>${stepper('mstep', 'weight', m.weight, 'weight', vsCls(m.weight, m.t.weight), 'miss')}</div>
    <div class="small">More or less than the target — your next set and next week's target adjust to what you actually did.</div>
    <button class="btn btn-primary" data-act="saveMissed">Save set</button>`;
}

function finishWorkout() {
  const a = S.active;
  const entries = [];
  a.items.forEach((it) => {
    const sets = a.logs[it.k];
    // cfg.sets is the planned count: sets added on the day are extra work, not part of the target.
    const planned = it.plan || it.sets;
    if (sets && sets.length) entries.push({ exId: it.exId, cfg: { sets: Math.min(it.stop ? sets.length : it.sets, planned), min: it.min, max: it.max }, target: targetFor(it.exId, { ...it, sets: planned }, a.workoutId), sets });
  });
  S.active = null;
  wake(false);
  if (!entries.length) {
    save();
    toast('Nothing logged');
    go('today');
    return;
  }
  const items = entries.map((e) => {
    const prev = getT(e.exId, a.workoutId) || {};
    const nx = L.nextTarget(e.cfg, exStep(e.exId), e.target, e.sets, prev.miss || 0);
    setT(e.exId, a.workoutId, { weight: nx.weight, reps: nx.reps, sets: nx.sets, miss: nx.miss });
    return { exId: e.exId, dir: nx.dir, why: nx.why };
  });
  const minutes = Math.max(1, Math.round((Date.now() - a.started) / 60000));
  S.sessions.push({ id: uid(), date: a.date, programId: a.programId, workoutId: a.workoutId, workoutName: a.workoutName, minutes, entries });
  ui.day = null; // back on Today, everything done today is listed together
  S.lastSummary = { name: a.workoutName, wid: a.workoutId, sets: entries.reduce((n, e) => n + e.sets.length, 0), minutes, items };
  save();
  go('summary');
}

function vSummary() {
  const s = S.lastSummary;
  if (!s) return vToday();
  return `
    <div class="stack4">
      <div style="width:56px;height:56px;border-radius:16px;background:${LIME};color:#0E0F11;display:flex;align-items:center;justify-content:center">${I.check}</div>
      <h1 style="margin-top:12px">${esc(s.name)} done</h1>
      <div class="sub">${s.sets} sets · ${s.minutes} min</div>
    </div>
    <div class="eyebrow">Next time</div>
    <div class="stack">${s.items
      .map((x) => {
        const t = getT(x.exId, s.wid) || { reps: 0, weight: 0 };
        const cls = dirCls(x.dir); // progress green, setbacks orange, holds grey
        return `<button class="row" data-act="editTarget" data-ex="${x.exId}" data-wid="${s.wid || ''}">
          <div><div class="name">${esc(exName(x.exId))}</div><div class="meta ${cls}">${esc(x.why)}</div></div>
          <div class="hrow"><span class="big">${tReps(t)} × ${fmtW(t.weight)}</span>${arrow(x.dir)}</div></button>`;
      })
      .join('')}</div>
    <div class="small">Tap a row to change next time's target.</div>
    <div class="grow"></div>
    <button class="btn btn-primary" data-act="go" data-to="today">Finish</button>`;
}

function sTarget() {
  const t = ui.tgt;
  return `
    <div class="stack4"><h2>${esc(exName(t.exId))}</h2><div class="sub">Next target</div></div>
    <div class="stack"><div class="eyebrow">Reps</div>${stepper('tstep', 'reps', t.reps, 'reps', '', 'tgt')}<div class="small">Applies to every set.</div></div>
    <div class="stack"><div class="eyebrow">Weight (kg)</div>${stepper('tstep', 'weight', t.weight, 'weight', '', 'tgt')}</div>
    <button class="btn btn-primary" data-act="saveTarget">Save</button>`;
}

// ---------- weekly program ----------

// ---------- this week's changes ----------
// p.thisWeek = { mon: '<monday iso>', days: { mon: { workout, run }, ... } } holds this week's own
// copy of the days once you swap or change one. A new week ignores it, so the plan is untouched.

const weekMonday = () => L.addDays(today(), -((new Date().getDay() + 6) % 7));

// Days from today to Sunday: the ones a plan change should still reach this week.
const comingDays = () => DAYS.filter((k, i) => L.addDays(weekMonday(), i) >= today());

function weekDays(p) {
  const t = p.thisWeek;
  if (!t || t.mon !== weekMonday()) return null;
  if (t.map && !t.days) { // older format: a day-to-day mapping
    t.days = Object.fromEntries(DAYS.map((k) => [k, { ...(p.days[t.map[k]] || {}) }]));
    delete t.map;
  }
  // Copies made before plan edits reached this week can be holding stale days
  // (e.g. a day planned on the Plan tab still showing as rest on Today). Bring the
  // coming days back in line with the plan once.
  if (!t.v) {
    for (const k of comingDays()) t.days[k] = { ...(p.days[k] || {}) };
    t.v = 2;
  }
  return t.days;
}

// This week's days, creating the copy on first change.
function ensureWeek(p) {
  if (!weekDays(p)) p.thisWeek = { v: 2, mon: weekMonday(), days: Object.fromEntries(DAYS.map((k) => [k, { ...(p.days[k] || {}) }])) };
  return p.thisWeek.days;
}

// A change on the Plan tab also applies to today and the rest of this week,
// so Today never shows something different from the plan you just set.
function planToWeek(p, keys) {
  const o = weekDays(p);
  if (!o) return;
  const coming = comingDays();
  for (const k of keys) if (coming.includes(k)) o[k] = { ...(p.days[k] || {}) };
}

function planDays(p) {
  const o = weekDays(p);
  return Object.fromEntries(DAYS.map((k) => [k, (o ? o[k] : p.days[k]) || {}]));
}

const weekChanged = (p) => {
  const o = weekDays(p);
  const same = (a = {}, b = {}) => (a.workout || null) === (b.workout || null) && (a.run || null) === (b.run || null);
  return !!o && DAYS.some((k) => !same(o[k], p.days[k]));
};

// This week's plan matched against what was actually logged. A planned workout or run
// counts as done when it was logged on ANY day this week, so swapping days is no problem.
function weekStatus(p) {
  const mon = L.addDays(today(), -((new Date().getDay() + 6) % 7));
  const sun = L.addDays(mon, 6);
  const inWeek = (x) => x.date >= mon && x.date <= sun;
  const sessions = S.sessions.filter(inWeek);
  const runs = S.runs.filter(inWeek);
  const usedS = new Set(), usedR = new Set();
  const slots = [];
  const days = planDays(p);
  DAYS.forEach((k, i) => {
    const d = days[k];
    const date = L.addDays(mon, i);
    if (d.workout && p.workouts[d.workout]) {
      const s = sessions.find((x) => x.workoutId === d.workout && !usedS.has(x.id));
      if (s) usedS.add(s.id);
      slots.push({ day: k, date, kind: 'lift', key: d.workout, name: p.workouts[d.workout].name, doneOn: s ? s.date : null, ref: s || null });
    }
    if (d.run) {
      const r = runs.find((x) => x.type === d.run && !usedR.has(x.id));
      if (r) usedR.add(r.id);
      slots.push({ day: k, date, kind: 'run', key: d.run, name: RUN[d.run], doneOn: r ? r.date : null, ref: r || null });
    }
  });
  const extras = [
    ...sessions.filter((s) => !usedS.has(s.id)).map((s) => ({ kind: 'lift', name: s.workoutName, date: s.date })),
    ...runs.filter((r) => !usedR.has(r.id)).map((r) => ({ kind: 'run', name: RUN[r.type], date: r.date })),
  ];
  return { mon, sun, slots, extras };
}

const dayShort = (iso) => DAY_LONG[DAYS[(L.parseDate(iso).getDay() + 6) % 7]].slice(0, 3);

function slotTag(s) {
  const kind = s.kind === 'run' ? 'run' : 'lift';
  if (s.doneOn) {
    const moved = s.doneOn !== s.date ? ` <span style="font-weight:500;opacity:.8">(${dayShort(s.doneOn)})</span>` : '';
    return `<span class="tag ${kind}">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 3)} ${esc(s.name)}${moved}</span>`;
  }
  if (s.date < today()) return `<span class="tag missed">${esc(s.name)} · missed</span>`;
  return `<span class="tag ${kind} todo">${esc(s.name)}</span>`;
}

// Opened from Today: this week's days, what's done, and this-week-only changes.
function sThisWeek() {
  const p = cur();
  return `<h2>This week</h2>` + vThisWeek(p) + `
    <div class="sheetbar"><button class="btn btn-ghost" data-act="closeSheet">Close</button></div>`;
}

function vThisWeek(p) {
  const ws = weekStatus(p);
  const done = ws.slots.filter((s) => s.doneOn).length;
  const left = ws.slots.filter((s) => !s.doneOn && s.date >= today());
  return `
    <div class="sub">${esc(L.fmtDate(ws.mon))} – ${esc(L.fmtDate(ws.sun))} · <span class="${done === ws.slots.length && done ? 'lift' : ''}">${done} of ${ws.slots.length} done</span></div>
    ${left.length ? `<div class="small" style="margin-top:-10px">Left: ${left.map((s) => esc(s.name)).join(', ')}</div>` : ''}
    ${weekChanged(p) ? `<div class="hrow small" style="margin-top:-10px;gap:6px">Changed for this week <button class="linkbtn" data-act="resetWeek" style="padding:6px 0">Reset to plan</button></div>` : ''}
    <div class="stack" data-sortable="thisweek" data-mode="swap">${DAYS.map((k, i) => {
      const date = L.addDays(ws.mon, i);
      const past = date < today();
      const tags = ws.slots.filter((s) => s.day === k).map(slotTag).join('')
        + ws.extras.filter((x) => x.date === date).map((x) => `<span class="tag ${x.kind === 'run' ? 'run' : 'lift'}">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 14, 3)} ${esc(x.name)} <span style="font-weight:500;opacity:.8">(extra)</span></span>`).join('');
      return `<button class="row ${k === todayKey() ? 'today' : ''} ${tags ? '' : 'dashed'}" data-idx="${i}" ${past ? 'data-locked' : ''} data-act="weekDay" data-day="${k}" style="justify-content:flex-start">
        <span class="stack4" style="gap:0;width:40px;flex-shrink:0"><span class="dayname">${k.toUpperCase()}</span><span class="small">${L.parseDate(date).getDate()}</span></span>
        ${tags ? `<span class="tags">${tags}</span>` : '<span class="small grow">Rest</span>'}
        ${past ? '' : `<span class="handle" data-handle aria-label="Drag onto another day to swap them this week">${I.grip}</span>`}</button>`;
    }).join('')}</div>
    <div class="small">Tap a done day to see or fix it. Tap a coming day to change it, or drag ⠿ onto another day to swap — this week only, your plan stays the same. Any workout done on any day still ticks off its slot.</div>`;
}

// Change one coming day for this week only.
function sWeekDay() {
  const p = cur();
  const k = ui.wkDay;
  const d = planDays(p)[k];
  const date = L.addDays(weekMonday(), DAYS.indexOf(k));
  const opt = (id, name, meta) => {
    const on = (d.workout || '') === id;
    return `<button class="row" data-act="setWkWorkout" data-id="${id}" aria-pressed="${on}" style="${on ? `box-shadow: inset 0 0 0 2px ${LIME}` : ''}">
      <span><span class="name">${esc(name)}</span>${meta ? `<span class="meta" style="display:block">${esc(meta)}</span>` : ''}</span>
      ${on ? `<span class="lift">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 22, 3)}</span>` : ''}</button>`;
  };
  return `
    <div class="stack4"><h2>${DAY_LONG[k]} ${L.parseDate(date).getDate()}</h2><div class="sub">This week only. Your plan stays the same.</div></div>
    <div class="stack"><div class="eyebrow">Workout</div>
      ${opt('', 'No workout')}
      ${Object.values(p.workouts).map((w) => opt(w.id, w.name, `${w.items.length} exercise${w.items.length === 1 ? '' : 's'}`)).join('')}
    </div>
    <div class="stack"><div class="eyebrow">Run</div>
      <div class="seg run">${[['', 'None'], ...RUN_TYPES.map((t) => [t, RUN_SHORT[t]])]
        .map(([v, l]) => `<button data-act="setWkRun" data-v="${v}" aria-pressed="${(d.run || '') === v}">${l}</button>`).join('')}</div>
    </div>
    <div class="grid2">
      <button class="btn btn-ghost" data-act="doDay" data-day="${k}" ${d.workout || d.run ? '' : 'disabled'}>Do it now</button>
      <button class="btn btn-primary" data-act="openWeek" style="height:52px;font-size:22px">Done</button>
    </div>`;
}

// Program tab: tap a day to see its exercises; change it from there.
function sDayView() {
  const p = cur();
  const k = ui.dayEdit;
  const d = p.days[k] || {};
  const w = d.workout && p.workouts[d.workout];
  const sub = [w && `${w.items.length} exercise${w.items.length === 1 ? '' : 's'}`, d.run && RUN[d.run]].filter(Boolean).join(' · ');
  return `
    <div class="stack4"><div class="eyebrow">${DAY_LONG[k]}</div><h2>${esc(w ? w.name : d.run ? RUN[d.run] : 'Rest')}</h2>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    ${w ? (w.items.length ? exList(w) : `<div class="empty">No exercises in ${esc(w.name)} yet.</div>`) : ''}
    ${w && w.items.length ? '<div class="small">Weights and reps are your next targets.</div>' : ''}
    ${w ? `<button class="btn btn-ghost" data-act="editFromDay" data-id="${w.id}">Edit exercises</button>` : ''}
    <div class="grid2">
      <button class="btn btn-ghost" data-act="changeDay">Change day</button>
      <button class="btn btn-primary" data-act="closeSheet" style="height:52px;font-size:22px">Close</button>
    </div>`;
}

// Deleted workouts that can be put back: ones deleted since restore existed (kept whole in
// p.deletedWorkouts), plus older deletes rebuilt from the last time this program logged them.
function deletedWorkouts(p) {
  const out = {};
  for (const w of Object.values(p.deletedWorkouts || {})) if (!p.workouts[w.id]) out[w.id] = w;
  const byW = {};
  for (const s of S.sessions) {
    if (s.programId !== p.id || !s.workoutId || p.workouts[s.workoutId] || out[s.workoutId]) continue;
    (byW[s.workoutId] = byW[s.workoutId] || []).push(s);
  }
  for (const [id, list] of Object.entries(byW)) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const last = list.at(-1);
    const items = last.entries.filter((e) => e.cfg).map((e) => ({ exId: e.exId, sets: e.cfg.sets, min: e.cfg.min, max: e.cfg.max }));
    if (!items.length) continue;
    // The day it was done on most often is the day it was planned on.
    const count = {};
    for (const s of list) { const k = DAYS[(L.parseDate(s.date).getDay() + 6) % 7]; count[k] = (count[k] || 0) + 1; }
    const day = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
    out[id] = { id, name: last.workoutName, items, days: day ? [day] : [], rebuilt: true };
  }
  return Object.values(out);
}

function restoreWorkout(p, id) {
  const w = deletedWorkouts(p).find((x) => x.id === id);
  if (!w) return null;
  const { days = [], deletedAt, rebuilt, ...keep } = w;
  p.workouts[id] = keep;
  if (p.deletedWorkouts) delete p.deletedWorkouts[id];
  const put = days.filter((k) => !p.days[k]?.workout);
  for (const k of put) p.days[k] = { ...(p.days[k] || {}), workout: id };
  planToWeek(p, put);
  return { w: keep, put, busy: days.filter((k) => !put.includes(k)) };
}

function vWeek() {
  const p = cur();
  if (!p) {
    return `<h1>My week</h1><div class="empty">No program running.</div>
      <button class="btn btn-primary" data-act="go" data-to="newprogram">New program</button>
      <button class="btn btn-ghost" data-act="go" data-to="programs">Programs & Archive</button>
      <button class="linkbtn" data-act="askSignOut" style="align-self:center;color:var(--miss);font-weight:500">Log out</button>`;
  }
  const head = `<div class="stack4"><h1>My plan</h1><div class="small">${esc(p.name)} · ${esc(weekLabel(p))}</div></div>`;
  const foot = `<button class="btn btn-ghost" data-act="go" data-to="programs">Programs</button>
    <button class="linkbtn" data-act="askSignOut" style="align-self:center;color:var(--miss);font-weight:500">Log out</button>`;
  return head + `
    <div class="sub" style="margin-top:-8px">Your repeating week. Tap a day to see its exercises or change it, drag ⠿ onto another day to swap them for good.</div>
    <div class="stack" data-sortable="days" data-mode="swap">${DAYS.map((k, i) => {
      const d = p.days[k] || {};
      const w = d.workout && p.workouts[d.workout];
      const tags = (w ? `<span class="tag lift">${esc(w.name)}</span>` : '') + (d.run ? `<span class="tag run">${RUN[d.run]}</span>` : '');
      return `<button class="row ${tags ? '' : 'dashed'} ${k === todayKey() ? 'today' : ''}" data-idx="${i}" data-act="${tags ? 'viewDay' : 'daySheet'}" data-day="${k}" style="justify-content:flex-start">
        <span class="dayname">${k.toUpperCase()}</span>${tags ? `<span class="tags">${tags}</span><span class="small muted" style="margin-left:auto">View</span>` : '<span class="small grow">Rest · tap to add</span>'}
        <span class="handle" data-handle aria-label="Drag onto another day to swap">${I.grip}</span></button>`;
    }).join('')}</div>
    ${(() => {
      const del = deletedWorkouts(p);
      return del.length ? `<div class="stack"><div class="eyebrow">Deleted workouts</div>${del.map((w) => `
        <button class="row dashed" data-act="restoreWorkout" data-id="${w.id}">
          <span><span class="name">${esc(w.name)}</span><span class="meta" style="display:block">${w.items.length} exercise${w.items.length === 1 ? '' : 's'}${w.days?.length ? ' · was on ' + w.days.map((k) => DAY_LONG[k]).join(', ') : ''}</span></span>
          <span class="small lift" style="margin-left:auto">Restore</span></button>`).join('')}</div>` : '';
    })()}
    ${foot}`;
}

function sDay() {
  const p = cur();
  const k = ui.dayEdit;
  const d = p.days[k] || {};
  const ws = Object.values(p.workouts);
  const usedOn = (id) => DAYS.filter((x) => x !== k && p.days[x]?.workout === id).map((x) => DAY_LONG[x].slice(0, 3));
  const opt = (id, name, meta) => `
    <button class="row" data-act="setDayWorkout" data-id="${id}" aria-pressed="${(d.workout || '') === id}" style="${(d.workout || '') === id ? `box-shadow: inset 0 0 0 2px ${LIME}` : ''}">
      <span><span class="name">${esc(name)}</span>${meta ? `<span class="meta" style="display:block">${esc(meta)}</span>` : ''}</span>
      ${(d.workout || '') === id ? `<span class="lift">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 22, 3)}</span>` : ''}
    </button>`;
  return `
    <h2>${DAY_LONG[k]}</h2>
    <div class="stack"><div class="eyebrow">Workout</div>
      ${opt('', 'No workout')}
      ${ws.map((w) => {
        const also = usedOn(w.id);
        return opt(w.id, w.name, `${w.items.length} exercise${w.items.length === 1 ? '' : 's'}${also.length ? ' · also ' + also.join(', ') : ''}`);
      }).join('')}
      <button class="row dashed" data-act="newWorkout">+ New workout</button>
    </div>
    <div class="stack"><div class="eyebrow">Run</div>
      <div class="seg run">${[['', 'None'], ...RUN_TYPES.map((t) => [t, RUN_SHORT[t]])]
        .map(([v, l]) => `<button data-act="setDayRun" data-v="${v}" aria-pressed="${(d.run || '') === v}">${l}</button>`).join('')}</div>
    </div>
    ${d.workout ? `<button class="btn btn-ghost" data-act="editFromDay" data-id="${d.workout}">Edit ${esc(p.workouts[d.workout].name)}</button>` : ''}
    <button class="btn btn-primary" data-act="closeSheet" style="height:60px;font-size:24px">Done</button>`;
}

// ---------- edit workout ----------

function vWorkout(params) {
  const p = cur();
  const w = p && p.workouts[params.id];
  if (!w) return vWeek();
  const used = DAYS.filter((k) => p.days[k]?.workout === w.id).map((k) => DAY_LONG[k]).join(', ') || 'Not on any day yet';
  const live = S.active && S.active.programId === p.id && S.active.workoutId === w.id;
  return `
    <div class="hrow"><button class="iconbtn" data-act="backFromWorkout" aria-label="Back">${I.back}</button><div class="small">${esc(used)}</div></div>
    ${live ? `<div class="row" style="box-shadow: inset 0 0 0 2px ${LIME}"><div><div class="name">You're doing this workout now</div><div class="meta">Changes here update it straight away. Sets you've logged are kept.</div></div><button class="btn btn-primary btn-small" data-act="go" data-to="train" style="width:auto;padding:0 16px;white-space:nowrap">Back to it</button></div>` : ''}
    <label class="field">Workout name<input class="input" data-change="wname" data-id="${w.id}" value="${esc(w.name)}" style="font-family:var(--cond);font-size:26px;font-weight:700"></label>
    ${w.items.length > 1 ? '<div class="small" style="margin-bottom:-8px">Drag ⠿ to reorder · tap to edit</div>' : ''}
    <div class="stack" data-sortable="ex" data-wid="${w.id}">${w.items.length
      ? w.items.map((it, i) => {
          const t = targetFor(it.exId, it, w.id);
          return `<button class="row ${ssClass(w.items, i)}" data-idx="${i}" data-act="itemSheet" data-wid="${w.id}" data-i="${i}">
            ${w.items.length > 1 ? `<span class="handle" data-handle aria-label="Drag to reorder">${I.grip}</span>` : ''}
            <span class="grow"><span class="name">${esc(exName(it.exId))}</span>${it.group ? '<span class="sslabel">Superset</span>' : ''}</span>
            <span class="small" style="white-space:nowrap">${it.sets} × ${rangeText(it)} · ${fmtW(t.weight)}${t.weight ? ' kg' : ''}</span></button>`;
        }).join('')
      : '<div class="empty">No exercises yet. Add the first one below.</div>'}</div>
    <form class="addform" data-submit="addEx" data-id="${w.id}" autocomplete="off">
      <div class="eyebrow">Add exercise</div>
      ${exFields()}
      <button class="btn btn-primary" type="submit" style="height:58px;font-size:24px">Add</button>
    </form>
    <button class="btn btn-danger btn-small" data-act="delWorkout" data-id="${w.id}">Delete this workout</button>`;
}

function sItem() {
  const p = cur();
  const w = p.workouts[ui.item.wid];
  const it = w.items[ui.item.i];
  const ex = S.exercises[it.exId];
  const t = targetFor(it.exId, it, ui.item.wid);
  const last = ui.item.i === w.items.length - 1;
  return `
    <h2>${esc(ex.name)}</h2>
    <form class="stack" data-submit="saveItem" style="gap:14px" autocomplete="off">
      <label class="field">Name (changes it everywhere)<input class="input" name="exname" value="${esc(ex.name)}" required></label>
      <div class="grid3">
        <label class="field">Sets<input class="input num" name="sets" type="number" inputmode="numeric" min="1" max="20" value="${it.sets}" required></label>
        <label class="field">Min reps<input class="input num" name="min" type="number" inputmode="numeric" min="1" max="100" value="${it.min}" required></label>
        <label class="field">Max reps<input class="input num" name="max" type="number" inputmode="numeric" min="1" max="100" value="${repsOnly(it.exId) ? it.min + 4 : it.max}" required></label>
      </div>
      <div class="grid3">
        <label class="field">Next kg<input class="input num" name="kg" type="text" inputmode="decimal" value="${t.weight}"></label>
        <label class="field">Next reps<input class="input num" name="reps" type="number" inputmode="numeric" min="1" max="100" value="${t.reps}"></label>
        <label class="field">Weekly jump (kg)<input class="input num" name="step" type="text" inputmode="decimal" value="${ex.step}"></label>
      </div>
      <label class="toggle" style="border:0;min-height:44px"><span>Reps only, never add weight</span><input type="checkbox" name="repsonly"${ex.repsOnly ? ' checked' : ''}></label>
      <button class="btn btn-primary" type="submit" style="height:58px;font-size:24px">Save</button>
    </form>
    <div class="grid2">
      <button class="btn btn-ghost btn-small" data-act="moveItem" data-d="-1" ${ui.item.i === 0 ? 'disabled' : ''}>Move up</button>
      <button class="btn btn-ghost btn-small" data-act="moveItem" data-d="1" ${last ? 'disabled' : ''}>Move down</button>
    </div>
    <div class="stack" style="gap:8px">
      <div class="eyebrow">Superset</div>
      ${last ? '' : it.group && w.items[ui.item.i + 1].group === it.group
        ? `<button class="btn btn-ghost btn-small" data-act="unlinkNext">Unlink from ${esc(exName(w.items[ui.item.i + 1].exId))}</button>`
        : `<button class="btn btn-ghost btn-small" data-act="linkNext" style="color:var(--lift)">Superset with ${esc(exName(w.items[ui.item.i + 1].exId))}</button>`}
      ${it.group ? '<button class="btn btn-ghost btn-small" data-act="leaveSuperset">Take out of superset</button>' : ''}
      <div class="small">Superset exercises alternate set by set: A, B, A, B…</div>
    </div>
    <button class="btn btn-danger btn-small" data-act="removeItem">Remove from this workout</button>`;
}

// ---------- runs ----------

function vRun(params) {
  if (!ui.runForm) {
    const planned = cur()?.days[todayKey()]?.run;
    ui.runForm = { type: params.type || planned || 'easy', date: today(), dist: '', time: '', pace: '', order: [] };
  }
  const f = ui.runForm;
  // Runs list: All by default, or one type. Newest first, 10 at a time.
  const rf = RUN_TYPES.includes(ui.runF) ? ui.runF : '';
  const listed = S.runs.filter((r) => !rf || r.type === rf).sort((a, b) => b.date.localeCompare(a.date));
  const shown = listed.slice(0, ui.runN || 10);
  return `
    <div class="stack4"><div class="eyebrow">${f.date === today() ? 'Today' : esc(L.fmtDate(f.date, { weekday: 'long' }))}</div><h1>Log a run</h1></div>
    <div class="seg run" role="group" aria-label="Run type">${RUN_TYPES
      .map((t) => `<button data-act="runType" data-v="${t}" aria-pressed="${f.type === t}">${RUN_SHORT[t]}</button>`).join('')}</div>
    <div class="grid2">
      <label class="bigfield">Distance (km)<input data-input="runf" data-f="dist" inputmode="decimal" placeholder="0.0" value="${esc(f.dist)}"></label>
      <label class="bigfield">Time<input data-input="runf" data-f="time" inputmode="decimal" placeholder="mm:ss" value="${esc(f.time)}"></label>
    </div>
    <label class="bigfield pace" style="flex-direction:row;align-items:center;justify-content:space-between">Pace /km
      <input data-input="runf" data-f="pace" inputmode="decimal" placeholder="m:ss" value="${esc(f.pace)}" style="text-align:right;width:160px"></label>
    <div class="small" style="margin-top:-6px">Fill in any two and the third works itself out. Type 28.30 for 28:30, or 1.05.00 for an hour and 5.</div>
    <label class="field">Date<input class="input" type="date" data-input="runf" data-f="date" value="${f.date}" max="${today()}"></label>
    <div id="runcmp">${runCompareHtml()}</div>
    <button class="btn btn-run" data-act="saveRun">Save run</button>
    ${S.runs.length ? `<div class="stack" style="margin-top:8px">
      <div class="spread"><span class="eyebrow">Your runs</span><span class="small">${listed.length} run${listed.length === 1 ? '' : 's'}</span></div>
      <div class="seg run" role="group" aria-label="Show runs">${[['', 'All'], ...RUN_TYPES.map((t) => [t, RUN_SHORT[t]])]
        .map(([v, l]) => `<button data-act="runF" data-v="${v}" aria-pressed="${rf === v}">${l}</button>`).join('')}</div>
      <div class="stack4">${shown.length ? shown.map(runLine).join('') : `<div class="small" style="padding:12px 2px">No ${RUN_SHORT[rf].toLowerCase()} runs yet.</div>`}</div>
      ${listed.length > shown.length ? `<button class="btn btn-ghost btn-small" data-act="runMore">Show ${Math.min(20, listed.length - shown.length)} more</button>` : ''}
    </div>` : ''}`;
}

const runLine = (r) => `
  <button class="line-item" data-act="runSheet" data-id="${r.id}">
    <span class="hrow"><span class="tag run">${RUN_SHORT[r.type]}</span><span class="small">${esc(L.fmtDate(r.date, { weekday: 'short', ...(r.date.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}) }))}</span></span>
    <span style="font-size:16px">${L.fmtKm(r.distKm)} km · ${L.fmtDuration(L.paceOf(r))}/km</span>
  </button>`;

function signedTime(v) {
  const a = Math.abs(v);
  return `${v < 0 ? '−' : '+'}${a < 60 ? Math.round(a) + ' s' : L.fmtDuration(a)}`;
}

function runCompareHtml() {
  const f = ui.runForm;
  const last = lastRun(f.type);
  if (!last) return `<div class="small">First ${RUN[f.type].toLowerCase()} logged here — next time you'll see how it compares.</div>`;
  const d = L.parseKm(f.dist), t = L.parseDuration(f.time);
  const head = `Last ${RUN_SHORT[f.type].toLowerCase()} run · ${esc(L.fmtDate(last.date))}`;
  if (!d || !t) {
    return `<div class="card"><div class="eyebrow">${head}</div>
      <div class="sub">${L.fmtKm(last.distKm)} km in ${L.fmtDuration(last.timeSec)} · ${L.fmtDuration(L.paceOf(last))}/km</div></div>`;
  }
  const dd = d - last.distKm, dt = t - last.timeSec, dp = t / d - L.paceOf(last);
  const cell = (label, txt, dir) => {
    const color = dir === 'up' ? LIME : dir === 'down' ? ORANGE : 'var(--text)';
    return `<div class="stack4"><div class="small">${label}</div><div class="hrow" style="gap:6px;font-size:17px;font-weight:600;color:${color}">${arrow(dir)}${txt}</div></div>`;
  };
  const dDir = Math.abs(dd) < 0.05 ? 'same' : dd > 0 ? 'up' : 'down';
  const pDir = Math.abs(dp) < 2 ? 'same' : dp < 0 ? 'up' : 'down';
  return `<div class="card"><div class="eyebrow">vs ${head}</div><div class="grid3">
    ${cell('Distance', dDir === 'same' ? 'Same' : `${dd > 0 ? '+' : '−'}${L.fmtKm(Math.abs(dd))} km`, dDir)}
    ${cell('Time', Math.abs(dt) < 1 ? 'Same' : signedTime(dt), dDir === 'same' ? pDir : 'same')}
    ${cell('Pace', pDir === 'same' ? 'Same' : signedTime(dp), pDir)}
  </div></div>`;
}

function sRun() {
  const r = S.runs.find((x) => x.id === ui.runId);
  if (!r) return '<h2>Run not found</h2>';
  return `
    <div class="stack4"><h2>Edit run</h2><div class="sub">Pace is worked out from distance and time.</div></div>
    <form class="stack" data-submit="saveRunEdit" style="gap:14px" autocomplete="off">
      <div class="seg run">${RUN_TYPES.map((t) => `<button type="button" data-act="runEditType" data-v="${t}" aria-pressed="${r.type === t}">${RUN_SHORT[t]}</button>`).join('')}</div>
      <div class="grid2">
        <label class="field">Distance (km)<input class="input num" name="dist" inputmode="decimal" value="${L.fmtKm(r.distKm)}"></label>
        <label class="field">Time<input class="input num" name="time" inputmode="decimal" value="${L.fmtDuration(r.timeSec)}"></label>
      </div>
      <label class="field">Date<input class="input" type="date" name="date" value="${r.date}" max="${today()}"></label>
      <button class="btn btn-run" type="submit">Save changes</button>
    </form>
    <button class="btn btn-danger btn-small" data-act="delRun">Delete this run</button>`;
}

// ---------- progress ----------

const RANGES = [['1m', '1M', 30], ['3m', '3M', 91], ['6m', '6M', 182], ['1y', '1Y', 365], ['all', 'All', 0]];
const RANGE_TEXT = { '1m': 'last month', '3m': 'last 3 months', '6m': 'last 6 months', '1y': 'last year', all: 'all time' };

function rangeStart() {
  const r = RANGES.find((x) => x[0] === ui.range);
  return r && r[2] ? L.addDays(today(), -r[2]) : null;
}
function inRange(list) {
  const s = rangeStart();
  return s ? list.filter((x) => x.date >= s) : list;
}
const rangeSeg = () => `<div class="seg" role="group" aria-label="Time period">${RANGES
  .map(([k, l]) => `<button data-act="setRange" data-v="${k}" aria-pressed="${ui.range === k}">${l}</button>`).join('')}</div>`;

const dirCls = (dir) => (dir === 'up' ? 'lift' : dir === 'down' ? 'missc' : '');

// First vs last session inside the period (list is oldest first).
// The arrow is decided by estimated one-rep max, so weight and reps both count
// (e.g. 6 × 50 → 14 × 47.5 is up). Under 1% either way counts as no change.
// A weight increase still counts as up after the usual rep reset (15 × 40 → 10 × 42.5),
// unless the estimate fell by more than 8%.
// Only sessions of the same workout are compared (a heavy Tuesday and a lighter Thursday
// aren't progress or regress against each other): the workout done most recently wins.
function liftChange(all) {
  const by = {};
  all.forEach((s) => { const k = (s.workoutName || '').toLowerCase(); (by[k] = by[k] || []).push(s); });
  const ss = Object.values(by).filter((g) => g.length >= 2).sort((a, b) => b.at(-1).date.localeCompare(a.at(-1).date))[0];
  if (!ss) return null;
  const a = L.bestSet(ss[0].sets), b = L.bestSet(ss.at(-1).sets);
  const ea = L.e1rm(ss[0].sets), eb = L.e1rm(ss.at(-1).sets);
  let dir = Math.abs(eb - ea) < ea * 0.01 ? 'same' : eb > ea ? 'up' : 'down';
  if (b.weight > a.weight && eb > ea * 0.92) dir = 'up';
  return { dir, a, b, ea, eb };
}
// Both parts of the change side by side, e.g. "+2.5 kg   −5 reps".
function liftChangeText(c) {
  if (!c) return '';
  const parts = [];
  const d = L.round(c.b.weight - c.a.weight);
  if (d) parts.push(`${d > 0 ? '+' : '−'}${Math.abs(d)} kg`);
  const r = c.b.reps - c.a.reps;
  if (r) parts.push(`${r > 0 ? '+' : '−'}${Math.abs(r)} rep${Math.abs(r) === 1 ? '' : 's'}`);
  return parts.length ? `<span class="chg">${parts.map((p) => `<span>${p}</span>`).join('')}</span>` : 'no change';
}

// Every run type is judged on pace (faster = better); within 2 s/km counts as the same.
function runChange(rs) {
  if (rs.length < 2) return null;
  return { dir: runDir(rs.at(-1), rs[0]), a: rs[0], b: rs.at(-1) };
}
function runChangeText(type, c) {
  if (!c) return '';
  const d = L.paceOf(c.b) - L.paceOf(c.a);
  return Math.abs(d) < 2 ? 'no change' : `${Math.round(Math.abs(d))} s/km ${d < 0 ? 'faster' : 'slower'}`;
}

// Line chart on a real date axis from the start of the period to today.
function timeChart(points, { color, invert, fmt, label }) {
  const W = 320, H = 160, PL = 44, PR = 12, PT = 12, PB = 26;
  const start = rangeStart() || points[0].date;
  const t0 = L.parseDate(start).getTime();
  const t1 = L.parseDate(today()).getTime();
  const span = Math.max(t1 - t0, 86400000);
  const vals = points.map((p) => p.v);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max - min < 1e-9) {
    const pad = Math.max(Math.abs(max) * 0.05, 1);
    min -= pad;
    max += pad;
  }
  const x = (d) => PL + ((W - PL - PR) * (L.parseDate(d).getTime() - t0)) / span;
  const y = (v) => {
    const f = (v - min) / (max - min);
    return PT + (H - PT - PB) * (invert ? f : 1 - f);
  };
  const long = span > 200 * 86400000;
  const dl = (d) => esc(long ? L.parseDate(d).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : L.fmtDate(d));
  const mid = L.isoDate(new Date((t0 + t1) / 2));
  const txt = (xx, yy, s, anchor = 'start') =>
    `<text x="${xx}" y="${yy}" fill="${GREY}" font-size="11" font-family="Barlow, sans-serif" text-anchor="${anchor}">${s}</text>`;
  const pts = points.map((p) => `${x(p.date).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
    <line x1="${PL}" y1="${PT}" x2="${W - PR}" y2="${PT}" stroke="#2C2F35"/>
    <line x1="${PL}" y1="${H - PB}" x2="${W - PR}" y2="${H - PB}" stroke="#2C2F35"/>
    ${txt(0, PT + 4, fmt(invert ? min : max))}${txt(0, H - PB + 4, fmt(invert ? max : min))}
    ${txt(PL, H - 6, dl(start))}${txt((PL + W - PR) / 2, H - 6, dl(mid), 'middle')}${txt(W - PR, H - 6, dl(today()), 'end')}
    ${points.length > 1 ? `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` : ''}
    ${points.map((p, i) => `<circle cx="${x(p.date).toFixed(1)}" cy="${y(p.v).toFixed(1)}" r="${i === points.length - 1 ? 5 : 3.5}" fill="${color}"/>`).join('')}
  </svg>`;
}

const dateLong = (d) => L.fmtDate(d, { weekday: 'short', ...(ui.range === '6m' || ui.range === '1y' || ui.range === 'all' ? { year: 'numeric' } : {}) });

// Long lists show the latest 20 until "Show all" is tapped (reset on every screen change).
function capList(items, row) {
  const shown = ui.showAll ? items : items.slice(0, 20);
  return shown.map(row).join('') + (items.length > shown.length
    ? `<button class="btn btn-ghost btn-small" data-act="showAll" style="margin-top:8px">Show all ${items.length}</button>`
    : '');
}

const liftMatch = (name) => name.toLowerCase().includes(ui.liftQ.trim().toLowerCase());

// The current program's workouts in week order (each once), with the days they're on.
function programWorkouts(p) {
  const out = [];
  for (const k of DAYS) {
    const w = p.days[k]?.workout && p.workouts[p.days[k].workout];
    if (!w) continue;
    let o = out.find((x) => x.w === w);
    if (!o) out.push(o = { w, days: [] });
    o.days.push(DAY_LONG[k].slice(0, 3));
  }
  return out;
}

function vProgress() {
  const p = cur();
  const pws = p ? programWorkouts(p) : [];
  // Pick one workout to see just its lifts and their progress in that workout; default all.
  const pickW = pws.find((x) => x.w.id === ui.liftW)?.w || null;
  const wname = pickW ? pickW.name.toLowerCase() : '';
  const sessOf = (id) => (pickW ? exSessions(id).filter((x) => sameW(x, pickW.id, wname)) : exSessions(id));
  let ids = [];
  for (const { w } of pickW ? [{ w: pickW }] : pws) for (const it of w.items) if (!ids.includes(it.exId)) ids.push(it.exId);
  ids = ids.filter((id) => sessOf(id).length);
  const runTypes = RUN_TYPES.filter((t) => runsOf(t).length);

  const lifts = ids.length
    ? ids.map((id) => {
        const all = sessOf(id);
        const ss = inRange(all);
        const last = all.at(-1);
        const best = L.bestSet(last.sets);
        const c = liftChange(ss);
        const name = exName(id);
        return `<button class="line-item" data-act="openLift" data-id="${id}" data-w="${esc(wname)}" data-name="${esc(name.toLowerCase())}" ${liftMatch(name) ? '' : 'hidden'}>
          <span class="stack4" style="gap:2px"><span style="font-size:17px;font-weight:500">${esc(name)}</span><span class="small">Last ${esc(dateLong(last.date))}</span></span>
          <span class="stack4" style="gap:2px;align-items:flex-end">
            <span class="hrow" style="gap:6px;color:var(--text2)">${best.reps} × ${fmtW(best.weight)}${best.weight ? ' kg' : ''} ${arrow(c ? c.dir : 'same')}</span>
            <span class="small ${c ? dirCls(c.dir) : ''}">${c ? liftChangeText(c) : ss.length ? '1 session' : 'none in period'}</span>
          </span></button>`;
      }).join('')
    : `<div class="empty" style="margin-top:12px">${pickW ? `Nothing logged in ${esc(pickW.name)} yet.` : 'Finish a workout and your lifts show up here.'}</div>`;
  const liftPick = pws.length > 1 ? `
    <label class="selectwrap" style="margin-top:12px"><span class="sr">Workout</span>
      <select class="input" data-change="liftW" aria-label="Show lifts from">
        <option value="">All workouts</option>
        ${pws.map(({ w, days }) => `<option value="${w.id}" ${pickW === w ? 'selected' : ''}>${esc(w.name)} · ${days.join(', ')}</option>`).join('')}
      </select><span class="selchev" aria-hidden="true">${I.chevron}</span></label>` : '';
  const liftSearch = ids.length ? `
    <label class="hrow input" style="gap:10px;margin:12px 0 4px;background:var(--bg)"><span class="muted">${I.search}</span>
      <input type="search" data-input="liftq" value="${esc(ui.liftQ)}" placeholder="Search lifts" aria-label="Search lifts" style="flex-grow:1;border:none;background:transparent;font-size:17px;outline:none"></label>
    <div class="small" id="liftnone" style="padding:12px 2px" ${ids.some((id) => liftMatch(exName(id))) ? 'hidden' : ''}>No lifts match that.</div>` : '';

  const runs = runTypes.length
    ? runTypes.map((t) => {
        const all = runsOf(t);
        const rs = inRange(all);
        const r = all.at(-1);
        const c = runChange(rs);
        return `<button class="line-item" data-act="go" data-to="runtype" data-type="${t}">
          <span class="stack4" style="gap:2px"><span style="font-size:17px;font-weight:500;color:${BLUE}">${RUN_SHORT[t]}</span><span class="small">Last ${esc(dateLong(r.date))}</span></span>
          <span class="stack4" style="gap:2px;align-items:flex-end">
            <span class="hrow" style="gap:6px;color:var(--text2)">${L.fmtKm(r.distKm)} km · ${L.fmtDuration(L.paceOf(r))}/km ${arrow(c ? c.dir : 'same')}</span>
            <span class="small ${c ? dirCls(c.dir) : ''}">${c ? runChangeText(t, c) : rs.length ? '1 run' : 'none in period'}</span>
          </span></button>`;
      }).join('')
    : '<div class="empty">Logged runs show up here.</div>';

  const liftDirs = ids.map((id) => liftChange(inRange(sessOf(id)))?.dir);
  const runDirs = runTypes.map((t) => runChange(inRange(runsOf(t)))?.dir);
  return `
    <div class="spread" style="align-items:center"><h1>Progress</h1><button class="linkbtn" data-act="go" data-to="archive">Archive ${I.chevron}</button></div>
    ${rangeSeg()}
    <div class="small" style="margin-top:-8px">Arrows and changes compare your first and latest session in the ${RANGE_TEXT[ui.range]}.</div>
    ${accordion('lifts', `Lifts · ${pickW ? esc(pickW.name) : p ? 'this program' : 'all'}`, ids.length, ids.length === 1 ? 'lift' : 'lifts', liftDirs, liftPick + liftSearch + lifts)}
    ${accordion('runs', 'Runs', runTypes.length, runTypes.length === 1 ? 'run type' : 'run types', runDirs, runs)}`;
}

// Collapsible section; open/closed is kept in ui.open while the app is open.
function accordion(key, title, count, noun, dirs, body) {
  const open = !!ui.open[key];
  const up = dirs.filter((d) => d === 'up').length;
  const down = dirs.filter((d) => d === 'down').length;
  const summary = [`${count} ${noun}`, up && `<span class="lift">${up} up</span>`, down && `<span class="missc">${down} down</span>`].filter(Boolean).join(' · ');
  return `<section class="acc">
    <button class="acc-head" data-act="toggleSec" data-k="${key}" aria-expanded="${open}">
      <span class="stack4" style="gap:2px"><span class="acc-title">${title}</span><span class="small">${summary}</span></span>
      <span class="acc-chev" aria-hidden="true">${I.chevron}</span>
    </button>
    ${open ? `<div class="acc-body">${body}</div>` : ''}
  </section>`;
}

function yearAgo(list, pick) {
  const cutoff = L.addDays(today(), -365);
  const old = list.filter((x) => x.date <= cutoff).at(-1);
  return old ? pick(old) : null;
}

// Workouts in the current program that include an exercise, with the days they're on.
function workoutsWith(exId) {
  const p = cur();
  if (!p) return [];
  return Object.values(p.workouts)
    .filter((w) => w.items.some((it) => it.exId === exId))
    .map((w) => ({ w, days: DAYS.filter((k) => p.days[k]?.workout === w.id).map((k) => DAY_LONG[k].slice(0, 3)) }));
}

function vExercise(params) {
  const ex = S.exercises[params.id];
  if (!ex) return vProgress();
  let h = `<div class="hrow">${backBtn()}</div><h1>${esc(ex.name)}</h1>`;
  // Each workout has its own target.
  const ws = workoutsWith(ex.id);
  const tline = (t, wid, label) => `<div class="spread" style="align-items:center">
      <span class="stack4" style="gap:0">${label ? `<span class="small">${label}</span>` : ''}<span class="cond" style="font-size:${label ? 30 : 40}px">${tReps(t)} × ${fmtW(t.weight)}${kgUnit(t.weight)}</span></span>
      <button class="linkbtn" data-act="editTarget" data-ex="${ex.id}" data-wid="${wid || ''}">Change</button></div>`;
  if (ws.length) {
    h += `<div class="card"><div class="eyebrow">Next target${ws.length > 1 ? 's' : ''}</div>${ws.map(({ w, days }) => {
      const t = getT(ex.id, w.id);
      return t ? tline(t, w.id, ws.length > 1 ? esc(w.name + (days.length ? ' · ' + days.join(', ') : '')) : '') : '';
    }).join('')}</div>`;
  } else if (S.targets[ex.id]) {
    h += `<div class="card"><div class="eyebrow">Next target</div>${tline(S.targets[ex.id], null, '')}</div>`;
  }
  // Split the history by workout when it's done in more than one.
  // (grouped by workout name, so the same workout in an older program counts too)
  const every = exSessions(ex.id);
  const wk = (s) => (s.workoutName || 'Workout').toLowerCase();
  const names = [...new Set(every.map(wk))];
  const pick = names.includes(ui.exW?.[ex.id]) ? ui.exW[ex.id] : names.length > 1 ? wk(every.at(-1)) : null;
  if (names.length > 1) {
    h += `<div class="seg" role="group" aria-label="Workout">${names.map((n) => {
      const label = every.filter((s) => wk(s) === n).at(-1).workoutName || 'Workout';
      return `<button data-act="exW" data-ex="${ex.id}" data-v="${esc(n)}" aria-pressed="${n === pick}">${esc(label)}</button>`;
    }).join('')}</div>`;
  }
  const all = pick ? every.filter((s) => wk(s) === pick) : every;
  if (!all.length) return h + '<div class="empty">No sets logged yet.</div>';

  h += rangeSeg();
  const ss = inRange(all);
  if (!ss.length) {
    h += `<div class="empty">Nothing in the ${RANGE_TEXT[ui.range]}. Last session: ${esc(L.fmtDate(all.at(-1).date, { year: 'numeric' }))}.</div>`;
  } else {
    const c = liftChange(ss);
    const first = L.bestSet(ss[0].sets), last = L.bestSet(ss.at(-1).sets);
    h += `<div class="card">
      <div class="spread"><span class="eyebrow">Progression</span><span class="small">${ss.length} session${ss.length === 1 ? '' : 's'}</span></div>
      ${c ? `<div class="hrow" style="flex-wrap:wrap;gap:4px 10px"><span class="cond" style="font-size:28px">${first.reps} × ${fmtW(first.weight)} → <span class="${dirCls(c.dir)}">${last.reps} × ${fmtW(last.weight)}</span></span>
        <span class="small ${dirCls(c.dir)}">${liftChangeText(c)} in the ${RANGE_TEXT[ui.range]}</span></div>` : ''}
    </div>
    ${last.weight ? `<div class="card">
      <div class="spread"><span class="eyebrow">Weight</span><span class="small">kg lifted each session</span></div>
      ${timeChart(ss.map((s) => ({ date: s.date, v: L.bestSet(s.sets).weight })), { color: LIME, fmt: (v) => `${L.round(v)} kg`, label: `${ex.name} weight per session, ${RANGE_TEXT[ui.range]}` })}
    </div>` : ''}`;
  }

  const ya = yearAgo(all, (s) => L.bestSet(s.sets));
  const now = L.bestSet(all.at(-1).sets);
  if (ya) {
    h += `<div class="card"><div class="eyebrow">A year ago → now</div>
      <div class="cond" style="font-size:30px">${ya.reps} × ${fmtW(ya.weight)} → <span class="lift">${now.reps} × ${fmtW(now.weight)}</span></div></div>`;
  }

  const list = (ss.length ? ss : all.slice(-5)).slice().reverse();
  h += `<div class="stack4"><div class="spread"><span class="eyebrow">${ss.length ? 'Sessions' : 'Last sessions'}</span><span class="small">tap to fix a mistake</span></div>${capList(list, (s) => `
    <button class="line-item" data-act="editSession" data-sid="${s.id}" data-ex="${ex.id}"><span class="small">${esc(dateLong(s.date))}</span><span>${esc(setsText(s.sets))}</span></button>`)}</div>`;
  return h;
}

function vRunType(params) {
  const type = RUN_TYPES.includes(params.type) ? params.type : 'easy';
  const all = runsOf(type);
  let h = `<div class="hrow">${backBtn()}</div><h1>${RUN[type]}s</h1>`;
  if (!all.length) return h + '<div class="empty">No runs of this type yet.</div>';
  h += rangeSeg();
  const rs = inRange(all);
  if (!rs.length) {
    return h + `<div class="empty">No ${RUN_SHORT[type].toLowerCase()} runs in the ${RANGE_TEXT[ui.range]}. Last one: ${esc(L.fmtDate(all.at(-1).date, { year: 'numeric' }))}.</div>`;
  }
  const c = runChange(rs);
  h += `${c ? `<div class="sub">${rs.length} runs · <span class="${dirCls(c.dir)}">${runChangeText(type, c)}</span> in the ${RANGE_TEXT[ui.range]}</div>` : ''}
    <div class="card"><div class="spread"><span class="eyebrow">Pace /km</span><span class="small">higher = faster</span></div>
      ${timeChart(rs.map((r) => ({ date: r.date, v: L.paceOf(r) })), { color: BLUE, invert: true, fmt: L.fmtDuration, label: `${RUN[type]} pace, ${RANGE_TEXT[ui.range]}` })}</div>
    <div class="card"><div class="eyebrow">Distance</div>
      ${timeChart(rs.map((r) => ({ date: r.date, v: r.distKm })), { color: BLUE, fmt: (v) => `${L.fmtKm(v)} km`, label: `${RUN[type]} distance, ${RANGE_TEXT[ui.range]}` })}</div>
    <div class="stack4"><div class="eyebrow">Runs · tap to edit</div>${capList(rs.slice().reverse(), runLine)}</div>`;
  return h;
}

// ---------- programs ----------

function vPrograms() {
  const p = cur();
  const arch = S.programs.filter((x) => x.archived).sort((a, b) => b.startDate.localeCompare(a.startDate));
  let h = `<div class="hrow">${backBtn('week')}<h1 style="font-size:40px">Programs</h1></div>`;
  if (p) {
    const wk = L.weekOf(p.startDate, today());
    const pct = p.weeks ? L.clamp(Math.round((100 * wk) / p.weeks), 0, 100) : 0;
    h += `<div class="card">
      <div class="eyebrow lift">Current</div>
      <div class="spread"><span style="font-size:20px;font-weight:600">${esc(p.name)}</span><span class="cond" style="font-size:22px">${esc(weekLabel(p))}</span></div>
      ${p.weeks ? `<div class="progress"><span style="width:${pct}%"></span></div>` : ''}
      <div class="small">${p.startDate > today() ? 'Starts' : 'Started'} ${esc(L.fmtDate(p.startDate))}${p.weeks ? ` · ends ${esc(L.fmtDate(L.endOfProgram(p.startDate, p.weeks)))}. When it's done you'll be asked to start the next one, and this one moves to the Archive.` : '. It runs until you end it.'}</div>
      ${wk !== 1 ? `<button class="btn btn-ghost btn-small" data-act="progWeek1">Make this week week 1</button>` : ''}
      <label class="field">Week 1 started on<input class="input" type="date" data-change="progStart" value="${p.startDate}" max="${today()}"></label>
      <div class="small" style="margin-top:-6px">Changing this only renumbers the weeks. Everything you've logged stays.</div>
      <button class="btn btn-ghost btn-small" data-act="endProgram">End early and archive</button>
    </div>`;
  } else {
    h += '<div class="empty">No program running.</div>';
  }
  h += `<button class="btn btn-primary" data-act="go" data-to="newprogram">${I.plus}New program</button>
    <div class="spread" style="margin-top:6px"><span class="eyebrow">Archive</span>${arch.length ? '<button class="linkbtn" data-act="archiveTab" data-v="programs">See all</button>' : ''}</div>
    ${arch.length ? `<div class="stack4">${arch.slice(0, 3).map(programLine).join('')}</div>` : '<div class="small">Finished programs land here, with everything you logged.</div>'}`;
  return h;
}

const programLine = (p) => `
  <button class="line-item" data-act="go" data-to="program" data-id="${p.id}">
    <span class="stack4" style="gap:2px"><span style="font-size:17px;font-weight:500">${esc(p.name)}${p.id === S.currentId && !p.archived ? ' <span class="tag lift" style="font-size:12px;padding:2px 8px">Current</span>' : ''}</span>
    <span class="small">${lengthText(p)} · ${esc(L.fmtMonthYear(p.startDate))} – ${p.endDate ? esc(L.fmtMonthYear(p.endDate)) : 'now'}</span></span>
    <span class="muted">${I.chevron}</span>
  </button>`;

function seasonName() {
  const d = new Date();
  const s = ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter'][d.getMonth()];
  const base = `${s} ${d.getFullYear()}`;
  let name = base;
  for (let n = 2; S.programs.some((p) => p.name === name); n++) name = `${base} (${n})`;
  return name;
}

function vNewProgram(params) {
  const all = S.programs.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
  if (!ui.np) {
    const from = params.from || cur()?.id || all[0]?.id || '';
    ui.np = { name: seasonName(), weeks: 12, other: false, start: today(), mode: from ? 'copy' : 'blank', from, workouts: true, runs: true, keep: true };
  }
  const np = ui.np;
  const c = cur();
  const chip = (v) => `<button data-act="npWeeks" data-v="${v}" aria-pressed="${!np.other && np.weeks === v}">${v}</button>`;
  const toggle = (k, label, sub) => `
    <label class="toggle"><span class="stack4" style="gap:2px"><span>${label}</span>${sub ? `<span class="small">${sub}</span>` : ''}</span>
    <input type="checkbox" data-change="npToggle" data-f="${k}" ${np[k] ? 'checked' : ''}></label>`;
  return `
    <div class="hrow">${backBtn('programs')}<h1 style="font-size:40px">New program</h1></div>
    <label class="field">Name<input class="input" data-input="npf" data-f="name" value="${esc(np.name)}"></label>
    <div class="stack"><div class="eyebrow">Length (weeks)</div>
      <div class="chips">${[6, 8, 10, 12].map(chip).join('')}<button data-act="npOther" aria-pressed="${np.other}" style="font-family:Barlow,sans-serif;font-size:15px;font-weight:600">Other</button></div>
      <div class="chips" style="grid-template-columns:1fr"><button data-act="npWeeks" data-v="0" aria-pressed="${!np.other && np.weeks === 0}" style="font-family:Barlow,sans-serif;font-size:15px;font-weight:600">No end, runs until I stop it</button></div>
      ${np.other ? `<input class="input num" type="number" inputmode="numeric" min="1" max="104" data-input="npf" data-f="weeks" value="${np.weeks}" aria-label="Number of weeks">` : ''}
    </div>
    <label class="field">Start date<input class="input" type="date" data-input="npf" data-f="start" value="${np.start}"></label>
    ${all.length ? `
      <div class="stack"><div class="eyebrow">Start from</div>
        <div class="seg"><button data-act="npMode" data-v="blank" aria-pressed="${np.mode === 'blank'}">Blank</button><button data-act="npMode" data-v="copy" aria-pressed="${np.mode === 'copy'}">A previous program</button></div>
        ${np.mode === 'copy' ? `
          <label class="field">Copy from<select class="input" data-change="npFrom">${all.map((p) => `<option value="${p.id}" ${p.id === np.from ? 'selected' : ''}>${esc(p.name)}${p.id === S.currentId && !p.archived ? ' (current)' : ''}</option>`).join('')}</select></label>
          <div class="card" style="gap:0;padding:4px 16px">
            ${toggle('workouts', 'Workouts and days')}
            ${toggle('runs', 'Runs')}
            ${toggle('keep', 'Keep latest weights & reps', 'Picks up from your last session. Off: same weights, reps back to the bottom of each range')}
          </div>` : '<div class="small">Exercises you’ve done before still remember their last weight when you add them.</div>'}
      </div>` : ''}
    ${c ? `<div class="small">${esc(c.name)} will move to the Archive.</div>` : ''}
    <div class="grow"></div>
    <button class="btn btn-primary" data-act="createProgram">Create program</button>`;
}

function createProgram() {
  const np = ui.np;
  const weeks = np.weeks === 0 ? 0 : int(np.weeks, 1, 104, 12);
  if (!np.start) return toast('Pick a start date');
  const src = np.mode === 'copy' ? prog(np.from) : null;
  const days = {}, workouts = {}, idMap = {};
  if (src) {
    if (np.workouts) {
      for (const w of Object.values(src.workouts)) {
        const nw = { id: uid(), name: w.name, items: w.items.map((i) => ({ ...i })) };
        idMap[w.id] = nw.id;
        workouts[nw.id] = nw;
      }
    }
    for (const k of DAYS) {
      const d = src.days[k] || {};
      const nd = {};
      if (d.workout && idMap[d.workout]) nd.workout = idMap[d.workout];
      if (np.runs && d.run) nd.run = d.run;
      if (nd.workout || nd.run) days[k] = nd;
    }
    // The copied workouts carry on each old workout's own targets.
    for (const [oldId, newId] of Object.entries(idMap)) {
      for (const it of workouts[newId].items) {
        const t = S.targets[tKey(it.exId, oldId)];
        if (t) S.targets[tKey(it.exId, newId)] = { ...t };
      }
    }
    if (!np.keep) {
      for (const w of Object.values(workouts)) for (const it of w.items) {
        for (const key of [it.exId, tKey(it.exId, w.id)]) {
          const t = S.targets[key];
          if (t) S.targets[key] = { ...t, reps: it.min, sets: [it.min], miss: 0 };
        }
      }
    }
  }
  archiveCurrent();
  const p = { id: uid(), name: np.name.trim() || seasonName(), weeks, startDate: np.start, endDate: null, archived: false, days, workouts };
  S.programs.push(p);
  S.currentId = p.id;
  ui.np = null;
  ui.day = null;
  save();
  toast(src ? 'Program created' : 'Program created — now plan your week');
  go('week');
}

function archiveCurrent() {
  const p = cur();
  if (!p) return;
  p.archived = true;
  p.endDate = today();
  S.currentId = null;
}

// ---------- archive ----------

function vArchive() {
  const tab = ui.archiveTab;
  let h = `<div class="hrow">${backBtn()}<h1 style="font-size:40px">Archive</h1></div>
    <div class="seg" role="tablist">
      <button role="tab" data-act="archiveTab" data-v="programs" aria-pressed="${tab === 'programs'}" aria-selected="${tab === 'programs'}">Programs</button>
      <button role="tab" data-act="archiveTab" data-v="exercises" aria-pressed="${tab === 'exercises'}" aria-selected="${tab === 'exercises'}">Exercises</button>
    </div>`;
  if (tab === 'programs') {
    const all = S.programs.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
    return h + (all.length ? `<div class="stack4">${all.map(programLine).join('')}</div>` : '<div class="empty">No programs yet.</div>');
  }
  // Same layout as Progress: collapsible Lifts (with search) and Runs, comparing a year ago with now.
  const lifts = archLifts();
  const runs = archRuns();
  const liftBody = lifts.length ? `
    <label class="hrow input" style="gap:10px;margin:12px 0 4px;background:var(--bg)"><span class="muted">${I.search}</span>
      <input type="search" data-input="archq" value="${esc(ui.archiveQ)}" placeholder="Search lifts" aria-label="Search lifts" style="flex-grow:1;border:none;background:transparent;font-size:17px;outline:none"></label>
    <div id="archlist">${archListHtml(lifts)}</div>` : '<div class="empty">Nothing logged yet.</div>';
  const runBody = runs.length ? archHead('Run') + runs.map((r) => r.html).join('') : '<div class="empty">Logged runs show up here.</div>';
  return h + `
    <div class="small" style="margin-top:-8px">Your best a year ago compared with now.</div>
    ${accordion('archLifts', 'Lifts', lifts.length, lifts.length === 1 ? 'lift' : 'lifts', lifts.map((x) => x.dir), liftBody)}
    ${accordion('archRuns', 'Runs', runs.length, runs.length === 1 ? 'run type' : 'run types', runs.map((x) => x.dir), runBody)}`;
}

const ARCH_GRID = 'display:grid;grid-template-columns:1fr 84px 84px;gap:8px';
const archHead = (first) => `<div style="${ARCH_GRID};padding:12px 2px 6px" class="eyebrow"><span>${first}</span><span>Year ago</span><span>Now</span></div>`;

// Every exercise ever logged: year-ago best weight vs latest.
function archLifts() {
  return Object.values(S.exercises)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => {
      const ss = exSessions(e.id);
      if (!ss.length) return null;
      const ya = yearAgo(ss, (s) => L.bestSet(s.sets).weight);
      const now = L.bestSet(ss.at(-1).sets).weight;
      const dir = ya == null ? null : now > ya ? 'up' : now < ya ? 'down' : 'same';
      const color = dir === 'up' ? LIME : dir === 'down' ? ORANGE : 'var(--text2)';
      return { name: e.name, dir, html: `<button class="line-item" data-act="go" data-to="exercise" data-id="${e.id}" style="${ARCH_GRID}">
        <span style="font-size:16px;font-weight:500">${esc(e.name)}</span><span class="small">${ya == null ? '—' : fmtW(ya) + (ya ? ' kg' : '')}</span>
        <span style="font-weight:600;color:${color}">${fmtW(now)}${now ? ' kg' : ''}</span></button>` };
    })
    .filter(Boolean);
}

// Each run type: year-ago pace vs latest (faster = better).
function archRuns() {
  return RUN_TYPES.map((t) => {
    const rs = runsOf(t);
    if (!rs.length) return null;
    const val = (r) => `${L.fmtDuration(L.paceOf(r))}/km`;
    const old = yearAgo(rs, (r) => r);
    const dir = old ? runDir(rs.at(-1), old) : null;
    const color = dir === 'up' ? LIME : dir === 'down' ? ORANGE : BLUE;
    return { dir, html: `<button class="line-item" data-act="go" data-to="runtype" data-type="${t}" style="${ARCH_GRID}">
      <span style="font-size:16px;font-weight:500;color:${BLUE}">${RUN_SHORT[t]} pace</span>
      <span class="small">${old ? val(old) : '—'}</span><span style="font-weight:600;color:${color}">${val(rs.at(-1))}</span></button>` };
  }).filter(Boolean);
}

function archListHtml(lifts = archLifts()) {
  const q = ui.archiveQ.trim().toLowerCase();
  const rows = lifts.filter((x) => x.name.toLowerCase().includes(q));
  if (!rows.length) return '<div class="small" style="padding:12px 2px">No lifts match that.</div>';
  return archHead('Exercise') + rows.map((x) => x.html).join('');
}

function vProgramDetail(params) {
  const p = prog(params.id);
  if (!p) return vArchive();
  const sessions = S.sessions.filter((s) => s.programId === p.id);
  const runs = S.runs.filter((r) => r.programId === p.id);
  const sets = sessions.reduce((n, s) => n + s.entries.reduce((m, e) => m + e.sets.length, 0), 0);
  const best = {};
  for (const s of sessions) for (const e of s.entries) best[e.exId] = L.bestSet([...(best[e.exId] ? [best[e.exId]] : []), ...e.sets]);
  const stat = (v, l) => `<div class="card" style="gap:2px;padding:14px"><div class="cond" style="font-size:32px">${v}</div><div class="small">${l}</div></div>`;
  return `
    <div class="hrow">${backBtn()}</div>
    <div class="stack4"><h1>${esc(p.name)}</h1>
      <div class="sub">${lengthText(p)} · ${esc(L.fmtDate(p.startDate, { year: 'numeric' }))} – ${p.endDate ? esc(L.fmtDate(p.endDate, { year: 'numeric' })) : 'now'}</div></div>
    <div class="grid3">${stat(sessions.length, 'workouts')}${stat(sets, 'sets')}${stat(runs.length, 'runs')}</div>
    <div class="stack4"><div class="eyebrow">Week</div>${DAYS.map((k) => {
      const d = p.days[k] || {};
      const w = d.workout && p.workouts[d.workout];
      const label = [w && w.name, d.run && RUN[d.run]].filter(Boolean).join(' + ');
      return label ? `<div class="line-item"><span class="dayname">${k.toUpperCase()}</span><span class="grow">${esc(label)}</span></div>` : '';
    }).join('')}</div>
    ${Object.keys(best).length ? `<div class="stack4"><div class="eyebrow">Best sets</div>${Object.entries(best).map(([id, b]) => `
      <button class="line-item" data-act="go" data-to="exercise" data-id="${id}"><span>${esc(exName(id))}</span><span class="muted">${b.reps} × ${fmtW(b.weight)}${b.weight ? ' kg' : ''}</span></button>`).join('')}</div>` : ''}
    ${p.archived ? `<button class="btn btn-ghost" data-act="go" data-to="newprogram" data-from="${p.id}">Start a new program from this one</button>` : ''}`;
}

// ---------- screen wake lock during workouts ----------

let lock = null;
async function wake(on) {
  try {
    if (on && 'wakeLock' in navigator && !lock) {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch (e) { /* not supported or not allowed: fine */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && S.active) wake(true);
});

// =====================================================================
// Actions
// =====================================================================

const A = {
  go(d) {
    if (d.to === 'newprogram') ui.np = null;
    const params = {};
    if (d.id) params.id = d.id;
    if (d.type) params.type = d.type;
    if (d.from) params.from = d.from;
    go(d.to, params);
  },
  tab(d) {
    if (d.to === 'today') ui.day = null;
    go(d.to);
  },
  back() {
    if (history.length > 1) history.back();
    else go('progress');
  },
  closeSheet,

  pickDay: () => openSheet(sPickDay),
  setDay(d) {
    ui.day = d.day === todayKey() ? null : d.day;
    ui.dayFrom = 'today';
    closeSheet();
    render(true);
  },
  // Picked a day by mistake: back to today's own plan, nothing started.
  cancelDay() {
    ui.day = null;
    render(true);
  },

  start(d) {
    const p = cur();
    const w = p.workouts[d.id];
    S.active = { programId: p.id, workoutId: w.id, workoutName: w.name, date: today(), started: Date.now(), items: w.items.map((i, k) => ({ ...i, k })), ex: 0, logs: {}, hist: [], nextK: w.items.length, skipped: [], planSig: planSig(w) };
    save();
    wake(true);
    go('train');
  },
  done() {
    const it = S.active.items[S.active.ex];
    const logs = S.active.logs[it.k] || [];
    const t = liveFor(it, logs);
    logSet({ reps: t.reps, weight: t.weight, hit: hitPlan(it, logs.length, t) });
  },
  sameWeek() {
    const a = S.active;
    const it = a.items[a.ex];
    const s = lastWeekSet(it, (a.logs[it.k] || []).length);
    if (s) logAs(s);
  },
  sameSet() {
    const a = S.active;
    const s = (a.logs[a.items[a.ex].k] || []).at(-1);
    if (s) logAs(s);
  },
  missed() {
    const it = S.active.items[S.active.ex];
    const logs = S.active.logs[it.k] || [];
    const t = liveFor(it, logs);
    ui.miss = { reps: t.reps, weight: t.weight, step: exStep(it.exId), t, it, i: logs.length };
    openSheet(sMissed);
  },
  mstep(d) {
    const m = ui.miss;
    if (d.f === 'reps') m.reps = Math.max(0, m.reps + Number(d.d));
    else m.weight = Math.max(0, L.round(m.weight + Number(d.d) * NUDGE));
    renderSheet();
  },
  saveMissed() {
    const m = ui.miss;
    closeSheet();
    logSet({ reps: m.reps, weight: m.weight, hit: hitPlan(m.it, m.i, m) });
  },
  undo() {
    const a = S.active;
    const k = a.hist.pop();
    a.logs[k].pop();
    // Bring that exercise back to be the current one (works inside supersets too).
    const i = a.items.findIndex((x) => x.k === k);
    const [it] = a.items.splice(i, 1);
    delete it.stop;
    if (i < a.ex) a.ex--;
    a.items.splice(a.ex, 0, it);
    save();
    render(true);
  },
  editActive(d) {
    const a = S.active;
    const it = a.items.find((x) => String(x.k) === d.k);
    const t = targetFor(it.exId, it, a.workoutId);
    openSetEditor(exName(it.exId), `Target ${L.repsText(t.sets)} × ${fmtW(t.weight)}${t.weight ? ' kg' : ''}`, a.logs[it.k] || [], exStep(it.exId), (sets) => {
      a.logs[it.k] = sets.map((s, i) => ({ ...s, hit: L.beats(s, t.weight, setReps(t, i)) }));
      a.hist = a.hist.filter((k) => k !== it.k).concat(sets.map(() => it.k));
      // a finished exercise that now has sets missing comes back as the current one
      const i = a.items.indexOf(it);
      if (i < a.ex && !isDone(a, it)) {
        a.items.splice(i, 1);
        a.items.splice(a.ex - 1, 0, it);
        a.ex--;
      }
      if (i === a.ex && isDone(a, it)) a.ex++;
    });
  },
  editSession(d) {
    const s = S.sessions.find((x) => x.id === d.sid);
    const e = s?.entries.find((x) => x.exId === d.ex);
    if (!e) return;
    openSetEditor(exName(e.exId), `${s.workoutName} · ${L.fmtDate(s.date, { weekday: 'short', year: 'numeric' })}`, e.sets, exStep(e.exId), (sets) => {
      const redo = applyEntryEdit(s, e, sets);
      if (!s.entries.length) S.sessions = S.sessions.filter((x) => x !== s);
      toast(!sets.length ? 'Removed · treated as skipped' : redo ? 'Saved · next target updated' : 'Saved · next target unchanged (tap Change to adjust)');
    });
  },
  editWorkout(d) {
    const s = S.sessions.find((x) => x.id === d.id);
    if (!s) return;
    ui.ws = { sid: s.id, from: d.from || '', entries: s.entries.map((e) => ({ exId: e.exId, sets: e.sets.map((x) => ({ reps: x.reps, weight: x.weight })) })) };
    openSheet(sEditWorkout);
  },
  wsStep(d) {
    const st = ui.ws.entries[Number(d.e)].sets[Number(d.i)];
    if (d.f === 'reps') st.reps = Math.max(0, st.reps + Number(d.d));
    else st.weight = Math.max(0, L.round(st.weight + Number(d.d) * NUDGE));
    renderSheet();
  },
  wsDel(d) {
    ui.ws.entries[Number(d.e)].sets.splice(Number(d.i), 1);
    renderSheet();
  },
  wsAdd(d) {
    const sets = ui.ws.entries[Number(d.e)].sets;
    const last = sets.at(-1) || { reps: 10, weight: 0 };
    sets.push({ reps: last.reps, weight: last.weight });
    renderSheet();
  },
  wsCancel() {
    const from = ui.ws?.from;
    ui.ws = null;
    if (from === 'week') openSheet(sThisWeek);
    else closeSheet();
  },
  wsSave() {
    const ws = ui.ws;
    const s = S.sessions.find((x) => x.id === ws.sid);
    if (!s) return closeSheet();
    let changed = 0;
    for (const x of ws.entries) {
      const e = s.entries.find((y) => y.exId === x.exId);
      if (!e) continue;
      const same = x.sets.length === e.sets.length && x.sets.every((v, i) => v.reps === e.sets[i].reps && v.weight === e.sets[i].weight);
      if (same) continue;
      applyEntryEdit(s, e, x.sets);
      changed++;
    }
    if (!s.entries.length) S.sessions = S.sessions.filter((x) => x !== s);
    ui.ws = null;
    save();
    if (ws.from === 'week') openSheet(sThisWeek);
    else closeSheet();
    render();
    toast(changed ? `${s.workoutName} updated` : 'No changes');
  },
  esStep(d) {
    const s = ui.es.sets[Number(d.i)];
    if (d.f === 'reps') s.reps = Math.max(0, s.reps + Number(d.d));
    else s.weight = Math.max(0, L.round(s.weight + Number(d.d) * NUDGE));
    renderSheet();
  },
  esDel(d) {
    ui.es.sets.splice(Number(d.i), 1);
    renderSheet();
  },
  esAdd() {
    const last = ui.es.sets.at(-1) || { reps: 10, weight: 0 };
    ui.es.sets.push({ reps: last.reps, weight: last.weight });
    renderSheet();
  },
  esSave() {
    const es = ui.es;
    closeSheet();
    es.save(es.sets);
    save();
    render();
    if (es.after) es.after();
  },

  // Machine busy? Pick any remaining exercise to do now; sets already done are kept.
  pickEx: () => openSheet(sQueue),
  jumpEx(d) {
    const a = S.active;
    const [it] = a.items.splice(Number(d.i), 1);
    // bring its superset partners along so they still alternate
    const mates = it.group ? a.items.filter((x, j) => j >= a.ex && x.group === it.group) : [];
    a.items = a.items.filter((x) => !mates.includes(x));
    a.items.splice(a.ex, 0, it, ...mates);
    save();
    closeSheet();
    render(true);
  },
  finishNow: () => finishWorkout(),
  exOpts(d) {
    ui.opt = d.k;
    openSheet(sExOpts);
  },
  // One more set of an exercise, just for today (never suggested, only when asked).
  // A finished exercise comes back as the current one for that extra set.
  moreSet(d) {
    const a = S.active;
    const it = activeItem(d.k);
    if (!it) return;
    it.plan = it.plan || it.sets;
    it.sets++;
    delete it.stop;
    const i = a.items.indexOf(it);
    if (i < a.ex) {
      a.items.splice(i, 1);
      a.ex--;
      a.items.splice(a.ex, 0, it);
    }
    save();
    if (d.stay) { render(); renderSheet(); return; }
    closeSheet();
    render(true);
    toast(`Set ${it.sets} of ${exName(it.exId)} added for today`);
  },
  // One set fewer, just for today. Can't go below the sets already logged (or 1).
  // If that finishes the exercise, the workout moves on as if its last set was just done.
  lessSet(d) {
    const a = S.active;
    const it = activeItem(d.k);
    if (!it) return;
    const n = (a.logs[it.k] || []).length;
    if (it.sets <= Math.max(1, n)) return;
    it.plan = it.plan || it.sets;
    it.sets--;
    const i = a.items.indexOf(it);
    if (i >= a.ex && isDone(a, it)) {
      a.items.splice(i, 1);
      a.items.splice(a.ex, 0, it);
      a.ex++;
      closeSheet();
      save();
      render(true);
      toast(`${exName(it.exId)} done · ${n} set${n > 1 ? 's' : ''} today`);
      return;
    }
    save();
    render();
    renderSheet();
  },
  swapForm(d) {
    ui.swap = { k: d.k };
    openSheet(sSwap);
  },
  addTodayForm() {
    ui.swap = { k: null };
    openSheet(sSwap);
  },
  skipEx(d) {
    const a = S.active;
    const it = activeItem(d.k);
    const name = exName(it.exId);
    const i = a.items.indexOf(it);
    a.items.splice(i, 1);
    if ((a.logs[it.k] || []).length) {
      it.stop = true; // keep what was logged; it now counts as finished
      a.items.splice(a.ex, 0, it);
      a.ex++;
    } else {
      if (!it.today) (a.skipped = a.skipped || []).push(planKey(it));
      if (i < a.ex) a.ex--;
    }
    normGroups(a.items);
    closeSheet();
    save();
    render(true);
    toast(`${name} skipped today`);
  },
  // Link / unlink an exercise with the one after it (today only). Linking next to an
  // existing superset joins it, so linking three in a row makes a tri-set.
  qLink(d) {
    const a = S.active;
    const i = Number(d.i);
    const x = a.items[i], y = a.items[i + 1];
    if (!x || !y) return;
    if (x.group && x.group === y.group) {
      // Split the superset at this point; normGroups drops any side left with one exercise.
      const g = x.group, ng = uid();
      for (let j = i + 1; j < a.items.length && a.items[j].group === g; j++) a.items[j].group = ng;
      a.items.forEach((z) => { if (z.group === g || z.group === ng) z.tg = true; });
      x.tg = y.tg = true;
    } else {
      const g = x.group || y.group || uid();
      const old = y.group;
      a.items.forEach((z) => { if (old && z.group === old) z.group = g; });
      x.group = y.group = g;
      a.items.forEach((z) => { if (z.group === g) z.tg = true; });
    }
    normGroups(a.items);
    save();
    render();
    renderSheet();
  },
  ssOut(d) {
    const a = S.active;
    const it = activeItem(d.k);
    const g = it.group;
    a.items.forEach((x) => { if (x.group === g) x.tg = true; });
    delete it.group;
    // move it out of the block so the others stay together
    a.items.splice(a.items.indexOf(it), 1);
    let end = a.items.length;
    for (let j = a.items.length - 1; j >= 0; j--) if (a.items[j].group === g) { end = j + 1; break; }
    a.items.splice(Math.max(end, a.ex), 0, it);
    normGroups(a.items);
    save();
    renderSheet();
    render();
    toast('Out of the superset for today');
  },
  ssWith(d) {
    const a = S.active;
    const it = activeItem(d.k);
    const b = activeItem(d.w);
    const now = a.items[a.ex];
    const g = it.group || uid();
    const old = b.group;
    a.items.forEach((x) => { if (old && x.group === old) x.tg = true; });
    a.items.splice(a.items.indexOf(b), 1);
    it.group = b.group = g;
    let end = a.items.indexOf(it) + 1;
    while (end < a.items.length && a.items[end].group === g) end++;
    a.items.splice(end, 0, b);
    a.items.forEach((x) => { if (x.group === g) x.tg = true; });
    // if this superset includes the exercise you're on, it starts now
    if (now && now.group === g) {
      const blk = a.items.filter((x) => x.group === g && !isDone(a, x));
      a.items = a.items.filter((x) => !blk.includes(x));
      const first = blk.indexOf(now);
      a.items.splice(a.ex, 0, ...blk.slice(first), ...blk.slice(0, first));
    }
    normGroups(a.items);
    save();
    closeSheet();
    render(true);
    toast(`Superset with ${exName(b.exId)} today`);
  },
  editPlan() {
    ui.editFromTrain = true;
    closeSheet();
    go('workout', { id: S.active.workoutId });
  },
  endWorkout() {
    const a = S.active;
    if (!a.hist.length) {
      if (!confirm('Cancel this workout? Nothing has been logged yet.')) return;
      S.active = null;
      wake(false);
      save();
      go('today');
      return;
    }
    if (confirm('Finish the workout now? Sets you logged are saved and next time’s targets are worked out.')) finishWorkout();
  },

  exW(d) {
    ui.exW = { ...(ui.exW || {}), [d.ex]: d.v };
    render();
  },
  editTarget(d) {
    const t = getT(d.ex, d.wid) || { weight: 0, reps: 10 };
    ui.tgt = { exId: d.ex, wid: d.wid || null, reps: (t.sets && t.sets[0]) || t.reps, weight: t.weight, step: exStep(d.ex) };
    openSheet(sTarget);
  },
  tstep(d) {
    const t = ui.tgt;
    if (d.f === 'reps') t.reps = Math.max(1, t.reps + Number(d.d));
    else t.weight = Math.max(0, L.round(t.weight + Number(d.d) * NUDGE));
    renderSheet();
  },
  saveTarget() {
    const t = ui.tgt;
    setT(t.exId, t.wid, { weight: t.weight, reps: t.reps, sets: [t.reps], miss: 0 });
    save();
    closeSheet();
    render();
  },

  daySheet(d) {
    ui.dayEdit = d.day;
    openSheet(sDay);
  },
  viewDay(d) {
    ui.dayEdit = d.day;
    openSheet(sDayView);
  },
  changeDay: () => openSheet(sDay),
  openWeek: () => openSheet(sThisWeek),
  setDayWorkout(d) {
    const p = cur();
    p.days[ui.dayEdit] = { ...(p.days[ui.dayEdit] || {}), workout: d.id || null };
    planToWeek(p, [ui.dayEdit]);
    save();
    render();
  },
  setDayRun(d) {
    const p = cur();
    p.days[ui.dayEdit] = { ...(p.days[ui.dayEdit] || {}), run: d.v || null };
    planToWeek(p, [ui.dayEdit]);
    save();
    render();
  },
  newWorkout() {
    const p = cur();
    const w = { id: uid(), name: `${DAY_LONG[ui.dayEdit]} workout`, items: [] };
    p.workouts[w.id] = w;
    p.days[ui.dayEdit] = { ...(p.days[ui.dayEdit] || {}), workout: w.id };
    planToWeek(p, [ui.dayEdit]);
    save();
    ui.editFromDay = ui.dayEdit;
    go('workout', { id: w.id });
  },
  // Opened from a day's panel on the Plan tab: Back returns to that panel.
  editFromDay(d) {
    ui.editFromDay = ui.dayEdit;
    ui.editFromSheet = ui.sheet === sDayView ? sDayView : sDay;
    go('workout', { id: d.id });
  },
  backFromWorkout() {
    if (ui.editFromTrain && S.active) {
      ui.editFromTrain = false;
      go('train');
      return;
    }
    const day = ui.editFromDay;
    ui.editFromDay = null;
    if (day) { const sh = ui.editFromSheet || sDay; ui.reopen = () => { ui.dayEdit = day; openSheet(sh); }; }
    go('week');
  },
  restoreWorkout(d) {
    const p = cur();
    const r = restoreWorkout(p, d.id);
    if (!r) return;
    save();
    render();
    toast(r.put.length ? `${r.w.name} is back on ${r.put.map((k) => DAY_LONG[k]).join(', ')}`
      : r.busy.length ? `${r.w.name} restored · ${DAY_LONG[r.busy[0]]} is taken, tap a day to add it`
      : `${r.w.name} restored · tap a day to add it`);
  },
  delWorkout(d) {
    const p = cur();
    const w = p.workouts[d.id];
    if (!confirm(`Delete ${w.name}? Everything you've logged is kept, and you can restore it from the Program tab.`)) return;
    const onDays = DAYS.filter((k) => p.days[k]?.workout === d.id);
    (p.deletedWorkouts = p.deletedWorkouts || {})[d.id] = { ...w, items: w.items.map((x) => ({ ...x })), days: onDays, deletedAt: today() };
    delete p.workouts[d.id];
    for (const k of DAYS) if (p.days[k]?.workout === d.id) p.days[k].workout = null;
    const wk = weekDays(p);
    if (wk) for (const k of DAYS) if (wk[k]?.workout === d.id) wk[k].workout = null;
    save();
    go('week');
  },
  itemSheet(d) {
    ui.item = { wid: d.wid, i: Number(d.i) };
    openSheet(sItem);
  },
  moveItem(d) {
    const items = cur().workouts[ui.item.wid].items;
    const i = ui.item.i, j = i + Number(d.d);
    if (j < 0 || j >= items.length) return;
    [items[i], items[j]] = [items[j], items[i]];
    ui.item.i = j;
    normGroups(items);
    save();
    render();
  },
  linkNext() {
    const items = cur().workouts[ui.item.wid].items;
    const a = items[ui.item.i], b = items[ui.item.i + 1];
    const g = a.group || b.group || uid();
    const old = b.group;
    for (const x of items) if (old && x.group === old) x.group = g; // joining onto an existing superset
    a.group = b.group = g;
    normGroups(items);
    save();
    render();
  },
  unlinkNext() {
    const items = cur().workouts[ui.item.wid].items;
    const g = items[ui.item.i].group;
    const ng = uid();
    for (let x = ui.item.i + 1; x < items.length && items[x].group === g; x++) items[x].group = ng;
    normGroups(items);
    save();
    render();
  },
  leaveSuperset() {
    const items = cur().workouts[ui.item.wid].items;
    delete items[ui.item.i].group;
    normGroups(items);
    save();
    render();
  },
  removeItem() {
    const items = cur().workouts[ui.item.wid].items;
    if (!confirm(`Remove ${exName(items[ui.item.i].exId)} from this workout? Its history is kept.`)) return;
    items.splice(ui.item.i, 1);
    normGroups(items);
    save();
    closeSheet();
    render();
  },

  logRun(d) {
    ui.runForm = null;
    go('run', { type: d.type });
  },
  runType(d) {
    ui.runForm.type = d.v;
    render();
  },
  saveRun() {
    const f = ui.runForm;
    const dist = L.parseKm(f.dist);
    let time = L.parseDuration(f.time);
    const pace = L.parseDuration(f.pace);
    if (!time && dist && pace) time = Math.round(pace * dist);
    if (!dist || !time) return toast('Enter distance and time (or pace)');
    S.runs.push({ id: uid(), date: f.date || today(), programId: cur()?.id || null, type: f.type, distKm: dist, timeSec: time });
    ui.runForm = null;
    ui.day = null;
    save();
    toast('Run saved');
    render(true);
  },
  runSheet(d) {
    ui.runId = d.id;
    openSheet(sRun);
  },
  runEditType(d) {
    const r = S.runs.find((x) => x.id === ui.runId);
    r.type = d.v;
    save();
    renderSheet();
  },
  delRun() {
    if (!confirm('Delete this run?')) return;
    S.runs = S.runs.filter((r) => r.id !== ui.runId);
    save();
    closeSheet();
    render();
  },

  // Renumber the weeks so this one is week 1. Logged workouts and runs aren't touched.
  progWeek1() {
    const p = cur();
    if (!confirm(`Make this week week 1 of ${p.name}? Your logged sessions and targets stay as they are.`)) return;
    p.startDate = today();
    save();
    render();
    toast('This week is now week 1');
  },
  endProgram() {
    const p = cur();
    if (!confirm(`End ${p.name} now and move it to the Archive? Everything you logged is kept.`)) return;
    archiveCurrent();
    save();
    render();
  },
  npWeeks(d) {
    ui.np.weeks = Number(d.v);
    ui.np.other = false;
    render();
  },
  npOther() {
    ui.np.other = true;
    ui.np.weeks = ui.np.weeks || 12;
    render();
  },
  npMode(d) {
    ui.np.mode = d.v;
    if (d.v === 'copy' && !ui.np.from) ui.np.from = S.programs.at(-1)?.id || '';
    render();
  },
  createProgram,
  archiveTab(d) {
    ui.archiveTab = d.v;
    if (route().name === 'archive') render();
    else go('archive');
  },

  askDelSession(d) {
    const s = S.sessions.find((x) => x.id === d.id);
    ui.ask = { title: `Delete ${s.workoutName}?`, body: 'This removes the sets you logged in this workout, and next time’s targets go back to what they were before it. This can’t be undone.', yes: 'Delete', act: 'delSession', id: d.id };
    openSheet(sAsk);
  },
  delSession(d) {
    deleteSession(d.id);
    save();
    closeSheet();
    toast('Workout deleted');
    render();
  },
  // Not doing today's planned workout/run: take it off today for this week only.
  askSkip(d) {
    const p = cur();
    const day = planDays(p)[todayKey()];
    const name = d.kind === 'run' ? `the ${RUN[day.run].toLowerCase()}` : p.workouts[day.workout].name;
    ui.ask = { title: `Skip ${name} today?`, body: `It’s taken off ${DAY_LONG[todayKey()]} for this week only. Your plan stays the same, and Today → This week → Reset to plan brings it back.`, yes: 'Skip', act: 'skipToday', id: d.kind };
    openSheet(sAsk);
  },
  skipToday(d) {
    const days = ensureWeek(cur());
    const k = todayKey();
    days[k] = { ...days[k], [d.id === 'run' ? 'run' : 'workout']: null };
    save();
    closeSheet();
    toast('Skipped for today');
    render();
  },
  askDelRun(d) {
    const r = S.runs.find((x) => x.id === d.id);
    ui.ask = { title: `Delete ${RUN[r.type].toLowerCase()}?`, body: `${L.fmtKm(r.distKm)} km in ${L.fmtDuration(r.timeSec)}. This can’t be undone.`, yes: 'Delete', act: 'delRunNow', id: d.id };
    openSheet(sAsk);
  },
  delRunNow(d) {
    S.runs = S.runs.filter((x) => x.id !== d.id);
    save();
    closeSheet();
    toast('Run deleted');
    render();
  },
  // This-week rows: coming days open the change panel; today and past days open on Today.
  weekDay(d) {
    const date = L.addDays(weekMonday(), DAYS.indexOf(d.day));
    if (date <= today()) return A.doDay(d);
    ui.wkDay = d.day;
    openSheet(sWeekDay);
  },
  setWkWorkout(d) {
    const days = ensureWeek(cur());
    days[ui.wkDay] = { ...days[ui.wkDay], workout: d.id || null };
    save();
    render();
  },
  setWkRun(d) {
    const days = ensureWeek(cur());
    days[ui.wkDay] = { ...days[ui.wkDay], run: d.v || null };
    save();
    render();
  },
  resetWeek() {
    delete cur().thisWeek;
    save();
    toast('Back to your plan for this week');
    render();
  },
  // From a picked day back to the week panel; Today goes back to showing today.
  backWeek() {
    ui.day = null;
    render(true);
    openSheet(sThisWeek);
  },
  // Show a day's planned workout/run on Today so it can be done now.
  doDay(d) {
    ui.day = d.day === todayKey() ? null : d.day;
    ui.dayFrom = 'week';
    closeSheet();
    go('today');
  },
  // Open a lift's page; with a workout picked, its history opens on that workout.
  openLift(d) {
    if (d.w) ui.exW = { ...(ui.exW || {}), [d.id]: d.w };
    go('exercise', { id: d.id });
  },
  runF(d) {
    ui.runF = d.v || '';
    ui.runN = 10;
    render();
  },
  runMore() {
    ui.runN = (ui.runN || 10) + 20;
    render();
  },
  toggleSec(d) {
    ui.open[d.k] = !ui.open[d.k];
    render();
  },
  showAll() {
    ui.showAll = true;
    render();
  },
  setRange(d) {
    ui.range = d.v;
    render();
  },

  async loadDemo() {
    const hasData = S.sessions.length || S.runs.length || S.programs.length;
    if (hasData && !confirm('Replace everything in the app with demo data?')) return;
    const { buildDemo } = await import('./demo.js');
    S = buildDemo();
    ui.day = null;
    save();
    closeSheet();
    toast('Demo data loaded');
    go('today');
  },
  // Demo data never goes to the sheet, so clearing it just reloads the person's own data.
  clearDemo() {
    S = blank();
    persist(S);
    Sync.setDirty(false);
    closeSheet();
    go('today');
    pullRemote().then(() => toast('Back to your data'));
  },
  askSignOut() {
    const unsaved = Sync.isDirty() && !S.demo;
    ui.ask = {
      title: 'Log out?',
      body: unsaved ? 'Some changes haven’t reached your Google Sheet yet and would be lost. Get online first if you can.' : 'Your data is safe in your Google Sheet. Sign in again with your code any time.',
      yes: 'Log out', act: 'signOut', id: '',
    };
    openSheet(sAsk);
  },
  signOut() {
    Sync.setSession(null);
    Sync.setDirty(false);
    S = blank();
    persist(S);
    ui.sheet = null;
    location.hash = '#/today';
    render(true);
  },

};

// input events (no re-render, so the keyboard stays open)
const INP = {
  exname(el) {
    const ex = findExByName(el.value);
    const f = el.form.elements;
    const hint = document.getElementById('exhint');
    if (ex) {
      const t = S.targets[ex.id];
      const cfg = lastConfig(ex.id);
      if (t) f.kg.value = t.weight || '';
      f.step.value = ex.step;
      if (cfg) {
        f.sets.value = cfg.sets;
        f.min.value = cfg.min;
        f.max.value = ex.repsOnly ? cfg.min + 4 : cfg.max;
      }
      f.repsonly.checked = !!ex.repsOnly;
      hint.className = 'small lift';
      hint.textContent = t ? `Done before · picks up at ${tReps(t)} × ${fmtW(t.weight)}${t.weight ? ' kg' : ''}` : 'Done before';
    } else {
      hint.className = 'small';
      hint.textContent = '';
    }
  },
  // typed straight into a stepper's number (no re-render, so the keyboard stays up)
  typed(el) {
    const o = el.dataset.obj;
    const target = o === 'es' ? ui.es.sets[Number(el.dataset.i)]
      : o === 'ws' ? ui.ws.entries[Number(el.dataset.e)]?.sets[Number(el.dataset.i)] : ui[o];
    const v = el.dataset.f === 'reps' ? int(el.value, 0, 999, null) : num(el.value);
    if (target && v != null) target[el.dataset.f] = v;
  },
  runf(el) {
    const f = ui.runForm;
    const k = el.dataset.f;
    f[k] = el.value;
    if (k === 'date') return;
    f.order = f.order.filter((x) => x !== k).concat(k);
    if (f.order.length >= 2) {
      const [a, b] = f.order.slice(-2);
      const third = ['dist', 'time', 'pace'].find((x) => x !== a && x !== b);
      const d = L.parseKm(f.dist), t = L.parseDuration(f.time), p = L.parseDuration(f.pace);
      let v = '';
      if (third === 'pace' && d && t) v = L.fmtDuration(t / d);
      if (third === 'time' && d && p) v = L.fmtDuration(p * d);
      if (third === 'dist' && t && p) v = L.fmtKm(t / p);
      if (v) {
        f[third] = v;
        document.querySelector(`[data-f="${third}"]`).value = v;
      }
    }
    document.getElementById('runcmp').innerHTML = runCompareHtml();
  },
  npf(el) {
    ui.np[el.dataset.f] = el.dataset.f === 'weeks' ? int(el.value, 1, 104, 12) : el.value;
  },
  // filters the Progress lift list in place so the keyboard stays open
  liftq(el) {
    ui.liftQ = el.value;
    let any = false;
    document.querySelectorAll('[data-name]').forEach((row) => {
      row.hidden = !liftMatch(row.dataset.name);
      any = any || !row.hidden;
    });
    document.getElementById('liftnone').hidden = any;
  },
  archq(el) {
    ui.archiveQ = el.value;
    document.getElementById('archlist').innerHTML = archListHtml();
  },
};

const CHG = {
  liftW(el) {
    ui.liftW = el.value || null;
    render();
  },
  progStart(el) {
    const p = cur();
    if (!p || !/^\d{4}-\d{2}-\d{2}$/.test(el.value)) return;
    p.startDate = el.value;
    save();
    render();
    toast(`Now ${weekLabel(p).toLowerCase()}`);
  },
  wname(el) {
    const w = cur()?.workouts[el.dataset.id];
    if (!w) return;
    w.name = el.value.trim() || 'Workout';
    save();
  },
  npToggle(el) {
    ui.np[el.dataset.f] = el.checked;
  },
  npFrom(el) {
    ui.np.from = el.value;
  },
};

const SUB = {
  async login(form) {
    const code = form.elements.code.value.trim();
    const err = document.getElementById('loginerr');
    const btn = form.querySelector('button');
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    err.hidden = true;
    try {
      const r = await Sync.loadRemote(code);
      if (!r.ok) throw new Error(r.error === 'code' ? 'That code isn’t right.' : 'Something went wrong. Try again.');
      Sync.setSession({ code, name: r.name, url: r.url });
      const local = !S.demo && (S.programs.length || S.sessions.length || S.runs.length);
      ui.loginMsg = '';
      if (local && S.owner === r.name && Sync.isDirty()) {
        // Same person signing back in with changes the sheet hasn't got yet: keep them.
      } else if (r.state) {
        S = { ...blank(), ...r.state };
        Sync.setDirty(false);
      } else if (local) {
        Sync.setDirty(true); // empty sheet: keep what's on this phone and send it up
      } else {
        S = blank();
        Sync.setDirty(false);
      }
      S.owner = r.name;
      persist(S);
      ui.day = null;
      location.hash = '#/today';
      render(true);
      toast(`Hi ${r.name}`);
      pushNow();
    } catch (e) {
      err.textContent = e.message.startsWith('That') || e.message.startsWith('Something') ? e.message : 'Couldn’t reach Google. Check your connection.';
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  },
  saveRunEdit(form) {
    const f = form.elements;
    const r = S.runs.find((x) => x.id === ui.runId);
    const dist = L.parseKm(f.dist.value), time = L.parseDuration(f.time.value);
    if (!dist || !time) return toast('Check the distance and time');
    Object.assign(r, { distKm: dist, timeSec: time, date: f.date.value || r.date });
    save();
    closeSheet();
    toast('Run updated');
    render();
  },
  addEx(form) {
    const w = cur().workouts[form.dataset.id];
    const r = exFromForm(form.elements, w.id);
    if (!r) return;
    w.items.push({ exId: r.ex.id, sets: r.sets, min: r.min, max: r.max });
    save();
    render();
    toast(r.carried ? `${r.ex.name} added · carries on from last time` : `${r.ex.name} added`);
  },
  swapEx(form) {
    const a = S.active;
    const it = activeItem(ui.swap.k);
    const r = it && exFromForm(form.elements, a.workoutId);
    if (!r) return;
    const was = exName(it.exId);
    if (r.ex.id !== it.exId) {
      if (!it.from && !it.today) it.from = it.exId;
      it.exId = r.ex.id;
      if (it.from === it.exId) delete it.from; // swapped back to the planned one
    }
    Object.assign(it, { sets: r.sets, min: r.min, max: r.max });
    save();
    closeSheet();
    render(true);
    toast(`${r.ex.name} instead of ${was} today`);
  },
  addToday(form) {
    const a = S.active;
    const r = exFromForm(form.elements, a.workoutId);
    if (!r) return;
    a.items.push({ exId: r.ex.id, sets: r.sets, min: r.min, max: r.max, k: nextK(a), today: true });
    save();
    closeSheet();
    render(true);
    toast(`${r.ex.name} added for today`);
  },
  saveItem(form) {
    const f = form.elements;
    const w = cur().workouts[ui.item.wid];
    const it = w.items[ui.item.i];
    const ex = S.exercises[it.exId];
    const name = f.exname.value.trim();
    const clash = findExByName(name);
    if (clash && clash.id !== ex.id) return toast('Another exercise already has that name');
    if (name) ex.name = name;
    ex.step = num(f.step.value) || ex.step || 2.5;
    it.sets = int(f.sets.value, 1, 20, it.sets);
    it.min = int(f.min.value, 1, 100, it.min);
    it.max = Math.max(it.min, int(f.max.value, 1, 100, it.max));
    const only = f.repsonly.checked;
    setRepsOnly(ex, only, it.max);
    if (only) it.max = REPS_TOP;
    const old = getT(it.exId, ui.item.wid) || {};
    const weight = only ? 0 : num(f.kg.value) ?? old.weight ?? 0;
    const reps = int(f.reps.value, 1, 100, it.min);
    const oldFirst = (old.sets && old.sets[0]) || old.reps;
    if (reps !== oldFirst) setT(it.exId, ui.item.wid, { weight, reps, sets: [reps], miss: 0 });
    else if (weight !== old.weight) setT(it.exId, ui.item.wid, { ...old, weight, miss: 0 });
    save();
    closeSheet();
    render();
  },
};

// ---------- drag to reorder ----------
// Lists marked data-sortable; items carry data-idx and a [data-handle] grip.
// data-mode="swap" swaps two items (week days); otherwise the item is moved and the rest slide.

const SORT = {
  // Today's order during a workout. Done exercises stay put. Dropping between two exercises
  // of a superset joins it; dragging one away from its superset takes it out.
  queue(list, from, to) {
    const a = S.active;
    if (!a || from < a.ex) return;
    to = Math.max(to, a.ex);
    if (to === from) return;
    const it = a.items.splice(from, 1)[0];
    a.items.splice(to, 0, it);
    const prev = a.items[to - 1], next = a.items[to + 1];
    const was = it.group;
    if (prev && next && to - 1 >= a.ex && prev.group && prev.group === next.group) it.group = prev.group;
    else if (it.group && prev?.group !== it.group && next?.group !== it.group) delete it.group;
    if (was !== it.group) {
      it.tg = true;
      a.items.forEach((z) => { if (z.group && (z.group === was || z.group === it.group)) z.tg = true; });
      toast(it.group ? `${exName(it.exId)} added to the superset` : `${exName(it.exId)} out of the superset`);
    }
    normGroups(a.items);
    renderSheet();
  },
  ex(list, from, to) {
    const items = cur().workouts[list.dataset.wid].items;
    items.splice(to, 0, items.splice(from, 1)[0]);
    normGroups(items);
  },
  // This week only: swap what two days show, without touching the plan.
  thisweek(list, from, to) {
    const p = cur();
    const mon = weekMonday();
    if (L.addDays(mon, from) < today() || L.addDays(mon, to) < today()) return toast('Past days can’t be moved');
    const days = ensureWeek(p);
    const a = DAYS[from], b = DAYS[to];
    [days[a], days[b]] = [days[b], days[a]];
    toast(`${DAY_LONG[a]} and ${DAY_LONG[b]} swapped for this week`);
  },
  days(list, from, to) {
    const p = cur();
    const a = DAYS[from], b = DAYS[to];
    [p.days[a], p.days[b]] = [p.days[b], p.days[a]];
    planToWeek(p, [a, b]);
    toast(`${DAY_LONG[a]} and ${DAY_LONG[b]} swapped`);
  },
};

let drag = null;
// The scrolling box a list sits in: a bottom sheet, or the page.
const scrollerOf = (el) => el.closest('.sheet') || document.scrollingElement;
document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('[data-handle]');
  const list = handle?.closest('[data-sortable]');
  if (!list) return;
  e.preventDefault();
  const items = [...list.querySelectorAll(':scope > [data-idx]')];
  const item = handle.closest('[data-idx]');
  const rects = items.map((el) => el.getBoundingClientRect());
  const from = items.indexOf(item);
  // How far the others slide to make room: the dragged item's height plus the gap.
  const gap = items.length > 1 ? (from < items.length - 1 ? rects[from + 1].top - rects[from].bottom : rects[from].top - rects[from - 1].bottom) : 0;
  const box = scrollerOf(list);
  drag = { list, items, item, rects, from, to: from, y: e.clientY, cy: e.clientY, swap: list.dataset.mode === 'swap', pitch: rects[from].height + gap, box, top0: box.scrollTop, raf: 0 };
  handle.setPointerCapture(e.pointerId);
  list.classList.add('is-dragging');
  item.classList.add('dragging');
  navigator.vibrate?.(8);
  autoScroll();
});
function dragMove() {
  const { items, item, rects, from, swap, pitch } = drag;
  const dy = drag.cy - drag.y + (drag.box.scrollTop - drag.top0);
  item.style.transform = `translateY(${dy}px)`;
  const centre = rects[from].top + rects[from].height / 2 + dy;
  let to = from;
  rects.forEach((r, i) => {
    if (i === from || items[i].hasAttribute('data-locked')) return;
    const mid = r.top + r.height / 2;
    if (swap) {
      if (centre > r.top && centre < r.bottom) to = i;
    } else if ((i < from && centre < mid) || (i > from && centre > mid)) {
      to = i < from ? Math.min(to, i) : Math.max(to, i);
    }
  });
  drag.to = to;
  items.forEach((el, i) => {
    if (el === item) return;
    if (swap) {
      el.classList.toggle('droptarget', i === to);
      return;
    }
    const shift = from < to && i > from && i <= to ? -pitch : from > to && i < from && i >= to ? pitch : 0;
    el.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}
// Near the top or bottom edge of the screen/sheet, keep scrolling while the finger is held there.
function autoScroll() {
  if (!drag) return;
  const box = drag.box;
  const r = box === document.scrollingElement ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect();
  const edge = 70;
  const v = drag.cy > r.bottom - edge ? (drag.cy - (r.bottom - edge)) / 4 : drag.cy < r.top + edge ? -((r.top + edge) - drag.cy) / 4 : 0;
  if (v) {
    const before = box.scrollTop;
    box.scrollTop += Math.max(-18, Math.min(18, v));
    if (box.scrollTop !== before) dragMove();
  }
  drag.raf = requestAnimationFrame(autoScroll);
}
document.addEventListener('pointermove', (e) => {
  if (!drag) return;
  drag.cy = e.clientY;
  dragMove();
});
function endDrag() {
  if (!drag) return;
  const { list, items, from, to } = drag;
  cancelAnimationFrame(drag.raf);
  items.forEach((el) => {
    el.style.transform = '';
    el.classList.remove('dragging', 'droptarget');
  });
  list.classList.remove('is-dragging');
  drag = null;
  if (from !== to) {
    SORT[list.dataset.sortable](list, from, to);
    save();
    render();
  }
}
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);

document.addEventListener('click', (e) => {
  if (e.target.closest('[data-handle]')) return;
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = A[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn({ ...el.dataset }, el);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (el && INP[el.dataset.input]) INP[el.dataset.input](el);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el && CHG[el.dataset.change]) CHG[el.dataset.change](el);
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-submit]');
  if (!form) return;
  e.preventDefault();
  SUB[form.dataset.submit](form);
});

// ---------- boot ----------

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
// Offline cache on phones only; on localhost it would serve stale files while developing.
if ('serviceWorker' in navigator) {
  if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
    navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  } else {
    // When a new version takes over, reload once so the new screens show straight away
    // (otherwise the phone keeps showing its saved copy until the app is reopened).
    const hadController = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return;
      reloaded = true;
      location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
  }
}
// One-off data fixes, run on open and after loading the sheet's copy. Each one only acts if its
// exact problem is still there, so it's safe to run again and again.
function applyFixes() {
  let changed = seedWorkoutTargets();
  if (S.demo) return;
  // 15 Oct 2026: wrist curls were logged as 0 reps on every set — they should have been skipped.
  const DAY = '2026-10-15';
  const isWrist = (id) => /wrist\s*curl/i.test(S.exercises[id]?.name || '');
  const allZero = (sets) => sets.length > 0 && sets.every((x) => !Number(x.reps));
  for (const s of S.sessions.filter((x) => x.date === DAY)) {
    for (const e of s.entries.filter((x) => isWrist(x.exId) && allZero(x.sets))) {
      const latest = exSessions(e.exId, s.workoutId).at(-1);
      s.entries = s.entries.filter((x) => x !== e);
      if (latest && latest.id === s.id && e.target) {
        setT(e.exId, s.workoutId, { weight: e.target.weight, reps: e.target.reps, sets: e.target.sets, miss: 0 });
      }
      changed = true;
    }
    if (!s.entries.length) S.sessions = S.sessions.filter((x) => x !== s);
  }
  const a = S.active;
  if (a && a.date === DAY) {
    for (const it of a.items.filter((x) => isWrist(x.exId) && allZero(a.logs[x.k] || []))) {
      delete a.logs[it.k];
      a.hist = a.hist.filter((k) => k !== it.k);
      const i = a.items.indexOf(it);
      a.items.splice(i, 1);
      if (i < a.ex) a.ex--;
      if (!it.today) (a.skipped = a.skipped || []).push(planKey(it));
      normGroups(a.items);
      changed = true;
    }
  }
  if (changed) save();
}

// 15 Oct 2026: targets moved from one per exercise to one per workout. A workout that has
// done the exercise before gets its own target, worked out from its own last session (or the
// current one, if that workout was the last to do it). Runs every load; does nothing once set.
function seedWorkoutTargets() {
  const p = cur();
  if (!p) return false;
  let changed = false;
  for (const w of Object.values(p.workouts)) {
    for (const it of w.items) {
      const key = tKey(it.exId, w.id);
      if (S.targets[key]) continue;
      const mine = exSessions(it.exId, w.id).at(-1);
      if (!mine) continue;
      const lastAny = exSessions(it.exId).at(-1);
      if (lastAny && lastAny.id === mine.id && S.targets[it.exId]) {
        S.targets[key] = { ...S.targets[it.exId] };
      } else {
        const e = S.sessions.find((x) => x.id === mine.id)?.entries.find((x) => x.exId === it.exId);
        if (!e || !e.target || !e.cfg) continue;
        const nx = L.nextTarget(e.cfg, exStep(it.exId), e.target, e.sets, 0);
        S.targets[key] = { weight: nx.weight, reps: nx.reps, sets: nx.sets, miss: 0 };
      }
      changed = true;
    }
  }
  return changed;
}

applyFixes();
if (S.active) wake(true);
render(true);
// Get the sheet's latest copy on open and whenever the app comes back to the front.
pullRemote();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') pullRemote();
});
// While the app stays open, pick up changes made elsewhere (other phone, sheet edits) so this
// phone's older copy doesn't overwrite them on its next save.
setInterval(() => {
  const typing = document.activeElement && document.activeElement.matches('input, select, textarea');
  if (document.visibilityState === 'visible' && !Sync.isDirty() && !ui.sheet && !typing) pullRemote();
}, 30000);
