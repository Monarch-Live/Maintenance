/* Monarch Live (maintenance, parts, deliveries) - phone app.  Plain JavaScript, no build step. */
(function () {
  'use strict';

  // ------------------------------------------------------------ setup
  var API = window.MONARCH_API || '';
  var qs = new URLSearchParams(location.search);
  if (qs.get('api') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) API = qs.get('api'); // local testing only
  var TOKEN = qs.get('u') || store('monarch_u') || '';
  if (qs.get('u')) store('monarch_u', qs.get('u'));
  // ?q=CODE comes from a hoist sticker. With a personal link saved, it just opens that hoist.
  // Without one (e.g. the Reliance tech's phone), the app shows only that hoist and lets them log service.
  var QR = String(qs.get('q') || '').trim().toUpperCase();
  var QRMODE = !!(QR && !TOKEN);
  var SCANQ = QR, SCANNED = '', CANTSCAN = '';   // the sticker code this visit came from, and which hoist it opened (5.0: only a scan checks a hoist off)
  // ?app=inventory = opened from the "Monarch Inventory" home-screen icon: same app, starts on Inventory (Mark 12/9)
  var APPMODE = qs.get('app') === 'inventory';

  // ?go=production = opened from a tapped notification
  var GO = String(qs.get('go') || '');
  if (GO) { qs.delete('go'); try { history.replaceState(null, '', location.pathname + (String(qs) ? '?' + qs : '')); } catch (e) { /* fine */ } }

  var D = null;                 // data from the sheet
  var plant = store('monarch_plant') || '';
  var tab = APPMODE ? 'stock' : 'home';
  var stack = [];               // detail pages: {kind:'equip'|'issue', id}
  var search = '';
  var invSearch = '';
  var invPick = ''; // PC: the category shown beside the category list
  var invOpen = {}; // category sections the person has opened (Mark 11/29: collapsible)
  try { invOpen = JSON.parse(store('monarch_invopen') || '{}') || {}; } catch (e) { invOpen = {}; }
  var formSearch = '';
  var delSearch = '';
  var formOpen = {}; // form categories the person has opened
  try { formOpen = JSON.parse(store('monarch_formopen') || '{}') || {}; } catch (e) { formOpen = {}; }
  var showLater = false;
  var mineOnly = store('monarch_mine') === '1';
  var PLANTS = { NBT: 'Newberrytown', ST: 'Strinestown' };
  var UNITS = [['days', 'day(s)'], ['workdays', 'workday(s) Mon-Sat'], ['weeks', 'week(s)'], ['months', 'month(s)'], ['years', 'year(s)']];

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var view = $('#view');

  function store(k, v) {
    try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; }
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function linkify(s) {
    return esc(s).replace(/https?:\/\/[^\s<]+/g, function (u) { return '<a href="' + u + '" target="_blank" rel="noopener">' + u + '</a>'; });
  }

  // ------------------------------------------------------------ dates (yyyy-mm-dd strings)
  function utc(s) { var p = String(s).split('-'); return Date.UTC(+p[0], +p[1] - 1, +p[2]); }
  function days(a, b) { return Math.round((utc(b) - utc(a)) / 864e5); }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  function pretty(s) { if (!isYmd(s)) return s || ''; var d = new Date(utc(s)); return DOW[d.getUTCDay()] + ' ' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate(); }
  function short(s) {
    if (!isYmd(s)) return s || ''; var d = new Date(utc(s));
    var str = (d.getUTCMonth() + 1) + '/' + d.getUTCDate();
    return d.getUTCFullYear() === new Date(utc(D.today)).getUTCFullYear() ? str : str + '/' + String(d.getUTCFullYear()).slice(2);
  }
  function full(s) { if (!isYmd(s)) return s || ''; var p = s.split('-'); return (+p[1]) + '/' + (+p[2]) + '/' + p[0].slice(2); }
  function localToday() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // How many days ahead a task shows as "Due soon": the Settings number, but never more than
  // about a third of the task's own interval (so a weekly task just done doesn't stay on the list).
  function soonWindow(t) {
    var per = { days: 1, workdays: 1, weeks: 7, months: 30, years: 365 }[t.unit] || 30;
    return Math.min(D.dueSoonDays, Math.round(per * (+t.every || 1) / 3));
  }
  function taskState(t) {
    if (!isYmd(t.nextDue)) return { cls: 'ok', text: 'No due date', n: 9999, soon: false };
    var n = days(D.today, t.nextDue), soon = n >= 0 && n <= soonWindow(t);
    var text = n === 0 ? 'Due today' : n === 1 ? 'Due tomorrow' : 'Due ' + pretty(t.nextDue);
    if (n < 0) return { cls: 'overdue', text: (-n) + (n === -1 ? ' day' : ' days') + ' overdue', n: n, soon: false };
    return { cls: soon ? 'soon' : 'ok', text: text, n: n, soon: soon };
  }
  // "for 4 weeks" / "for 3 months": how long until the next task in the list is due (Mark 11/29, Mine filter)
  function untilText(list) {
    var n = list.reduce(function (m, t) { var d = taskState(t).n; return d >= 0 && d < m ? d : m; }, 9999);
    if (n >= 9999) return 'right now';
    var plural = function (x, u) { return x + ' ' + u + (x === 1 ? '' : 's'); };
    if (n < 14) return 'for ' + plural(n, 'day');
    if (n < 60) return 'for ' + plural(Math.floor(n / 7), 'week');
    if (n < 730) return 'for ' + plural(Math.floor(n / 30.4), 'month');
    return 'for ' + plural(Math.floor(n / 365), 'year');
  }
  function everyText(t) {
    if (t.gauge) return 'By tank reading';
    var u = { days: 'day', workdays: 'workday', weeks: 'week', months: 'month', years: 'year' }[t.unit] || t.unit;
    if (+t.every === 1) return u === 'workday' ? 'Every workday' : 'Every ' + u;
    if (t.unit === 'months' && +t.every === 3) return 'Every 3 months (quarterly)';
    if (t.unit === 'months' && +t.every === 6) return 'Every 6 months (2x a year)';
    return 'Every ' + t.every + ' ' + u + 's';
  }

  // Short "how often" for list rows (Ed's notes 11/29): "Grease rebar cutter · Weekly · Due Sat 12/5"
  function freqText(t) {
    if (t.gauge) return 'By tank reading';
    var e = +t.every || 1, u = t.unit;
    if (u === 'workdays') return e === 1 ? 'Every workday' : 'Every ' + e + ' workdays';
    if (e === 1) return { days: 'Daily', weeks: 'Weekly', months: 'Monthly', years: 'Yearly' }[u] || everyText(t);
    if (u === 'months' && e === 3) return 'Quarterly';
    if (u === 'months' && e === 6) return 'Twice a year';
    if (u === 'months' && e === 12) return 'Yearly';
    return everyText(t);
  }
  // Areas group the To-do list. The Sheet's Area column wins; blank = from the equipment type.
  var AREA_ORDER = ['Mixer', 'Hoists', 'Batch Plant', 'Forms', 'Safety', 'Shop & yard'];
  var AREA_BY_TYPE = { 'Mixer': 'Mixer', 'Hoist': 'Hoists', 'Lifting': 'Hoists', 'Batch plant': 'Batch Plant', 'Forms': 'Forms', 'Safety': 'Safety' };
  function taskArea(t) {
    if (t.area) return t.area;
    var e = D.equipment.find(function (x) { return x.id === t.equip; });
    return (e && AREA_BY_TYPE[e.type]) || 'Shop & yard';
  }
  function areaRank(a) { var list = D.areas || AREA_ORDER, i = list.indexOf(a); return i < 0 ? 99 : i; }
  function byArea(a, b) {
    var x = taskArea(a), y = taskArea(b);
    return (areaRank(x) - areaRank(y)) || x.localeCompare(y) || (taskState(a).n - taskState(b).n) || String(a.task).localeCompare(String(b.task));
  }
  // One card per section, tasks grouped by area with a small label when the area changes
  function taskCard(list) {
    var last = null, multi = list.some(function (t) { return taskArea(t) !== taskArea(list[0]); }) || list.length > 2;
    return '<div class="card">' + list.slice().sort(byArea).map(function (t) {
      var a = taskArea(t), lab = multi && a !== last ? '<div class="area-h">' + esc(a) + '</div>' : '';
      last = a; return lab + taskRow(t, true);
    }).join('') + '</div>';
  }

  // ------------------------------------------------------------ data access
  function api(action, payload) {
    if (!API) return Promise.reject(new Error('The app is not connected to the Google Sheet yet.'));
    var req;
    if (action === 'load') {
      req = fetch(API + (API.indexOf('?') < 0 ? '?' : '&') + 'action=load&' + (QRMODE ? 'q=' + encodeURIComponent(QR) : 'u=' + encodeURIComponent(TOKEN)), { redirect: 'follow' });
    } else {
      var body = Object.assign(QRMODE ? { action: action, q: QR } : { action: action, u: TOKEN }, payload || {});
      var key = pendKey(action, body);
      if (key && pending[key]) return Promise.reject(new Error('Still sending that one. Give it a few seconds.'));
      if (curJob && !body.rid) { body.rid = curJob.rid + '-' + (curJob.n++); }
      if (body.rid) outboxAdd({ rid: body.rid, action: action, payload: body, label: curJob ? curJob.label : '', at: Date.now() });
      if (key) pending[key] = 1;
      apiStarted++;
      // text/plain avoids a CORS preflight, which Apps Script cannot answer
      req = fetch(API, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    }
    var done = function () { if (key) delete pending[key]; };
    return req.then(function (r) { return r.json(); }).then(function (res) {
      done();
      if (body && body.rid) { if (res.ok) outboxRemove(body.rid); else outboxHold(body.rid, res.error || 'It was not saved.'); } // not saved: kept on the phone until they fix or discard it
      if (!res.ok) { var e = new Error(res.error || 'Something went wrong'); e.code = res.code; throw e; }
      if (res.data) setData(res.data);
      else if (res.stock) setStock(res.stock); // Inventory saves send back just the stock list
      return res;
    }, function (e) { done(); throw e; });
  }

  // ------------------------------------------------------------ saving in the background (Mark 11/30)
  // Save closes the form right away and a "Sending…" bar shows at the bottom while the Sheet is updated; you can keep
  // using the app. If it fails, the bar turns red and stays until you tap it: the form comes back exactly as you filled
  // it in, with the reason, so you can Save again or Cancel. Each save carries an id (rid) so sending it twice only
  // saves once. Saves the phone never heard back about are kept on the phone and sent again when the app next opens.
  var pending = {}, jobs = [], curJob = null, apiStarted = 0, resent = false;
  function pendKey(action, b) {
    var id = b.taskId || b.issueId || b.partId || b.orderId || b.prodId || (action === 'formStatus' ? b.id : '');
    return id ? action + ':' + id : '';
  }
  function newRid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function outbox() { try { return JSON.parse(store('monarch_outbox') || '[]') || []; } catch (e) { return []; } }
  function outboxSave(list) {
    var put = function () { try { localStorage.setItem('monarch_outbox', JSON.stringify(list)); return true; } catch (e) { return false; } };
    for (var i = 0; !put() && i < list.length; i++) { // too big (photos): drop photos one entry at a time, keep the words, and say so later
      var p = Object.assign({}, list[i].payload), had = p.photo || (p.photos && p.photos.length) || p.file;
      delete p.photo; delete p.photos; delete p.file;
      list[i] = Object.assign({}, list[i], { payload: p, lost: list[i].lost || !!had });
    }
  }
  function outboxAdd(x) { // sent again: keep the first time and its name (the Sheet only remembers an id for 6 hours)
    var l = outbox(), was = l.find(function (o) { return o.rid === x.rid; });
    if (was) { x.at = was.at; x.label = x.label || was.label; if (was.lost && !(x.payload.photo || (x.payload.photos || []).length || x.payload.file)) x.lost = true; }
    l = l.filter(function (o) { return o.rid !== x.rid; }); l.push(x); outboxSave(l);
  }
  function outboxRemove(rid) { var l = outbox(), m = l.filter(function (o) { return o.rid !== rid; }); if (m.length !== l.length) outboxSave(m); }
  function outboxHold(rid, why) { outboxSave(outbox().map(function (o) { return o.rid === rid ? Object.assign({}, o, { hold: why }) : o; })); }
  function outboxDropJob(rid) { outboxSave(outbox().filter(function (o) { return String(o.rid).indexOf(rid + '-') !== 0; })); }
  // Still being sent, or already on the red bar / open in the form: not "from before"
  function outboxBusy(o) {
    var f = !sheetWrap.hidden && $('form', sheet), on = function (rid) { return rid && String(o.rid).indexOf(rid + '-') === 0; };
    return jobs.some(function (j) { return on(j.rid); }) || (f && on(f._rid));
  }
  function outboxMine(o) { return !QRMODE || !!(o.payload && o.payload.q); }
  function heldList() { return outbox().filter(function (o) { return o.hold && outboxMine(o) && !outboxBusy(o); }); }
  // App opened again: send what never got an answer last time (the id makes sure nothing is saved twice).
  // More than 5 hours old: the Sheet may no longer know the id, so ask the person instead of guessing (12/21; it used to be dropped).
  function resendOutbox() {
    outboxSave(outbox().map(function (o) {
      return !o.hold && !outboxBusy(o) && Date.now() - o.at >= 5 * 3600 * 1000 ? Object.assign({}, o, { hold: 'It never got an answer, so it may or may not have been saved. Check the app before you send it again.' }) : o;
    }));
    renderJobs();
    outbox().filter(function (o) { return !o.hold && outboxMine(o) && !outboxBusy(o); }).reduce(function (pr, o) {
      return pr.then(function () { return outboxSend(o).catch(function (e) { if (isNetErr(e)) resent = false; }); }); // no signal: try again at the next refresh
    }, Promise.resolve()).then(renderJobs);
  }
  function isNetErr(e) { return /fetch|network|load failed/i.test(e.message); }
  function outboxSend(o) {
    return api(o.action, o.payload).then(function (r) {
      toast('✓ Sent from before: ' + (o.label || r.message || 'saved'));
      if (o.lost) { var l = outbox(); l.push({ rid: o.rid + '-photo', action: o.action, payload: {}, label: o.label, at: o.at, note: true, hold: 'This was saved, but the photo didn’t fit on the phone while it waited. Please add the photo again in the app.' }); outboxSave(l); }
      renderJobs();
    });
  }
  function heldText(o) { // what they typed, so they can tell which one it is
    var p = o.payload || {}, eq = p.equip && D ? equipName(p.equip) : '';
    return [eq].concat(['item', 'problem', 'text', 'fix', 'note', 'notes', 'count', 'qty', 'value'].map(function (k) { return typeof p[k] === 'string' || typeof p[k] === 'number' ? String(p[k]).slice(0, 140) : ''; })).filter(Boolean).join(' · ');
  }
  function heldSheet() {
    var l = heldList(); if (!l.length) { renderJobs(); return; }
    openSheet('<h3>Not sent yet</h3><div class="sub">These were saved on this phone but didn’t make it to the app’s records.</div>' + l.map(function (o) {
      var d = new Date(o.at), t = heldText(o);
      return '<div class="held"><b>' + esc(o.label || 'Entry') + '</b><div class="meta">' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (t ? ' · ' + esc(t) : '') + '</div>' +
        '<div class="held-why">' + esc(o.hold) + (o.lost ? ' The photo didn’t fit on the phone, so add it again afterwards.' : '') + '</div>' +
        '<div class="btn-row">' + (o.note ? '<button type="button" class="btn btn-plain" data-act="heldDrop" data-note="1" data-id="' + esc(o.rid) + '">OK, got it</button>' :
          '<button type="button" class="btn btn-red" data-act="heldSend" data-id="' + esc(o.rid) + '">Send again</button><button type="button" class="btn btn-plain" data-act="heldDrop" data-id="' + esc(o.rid) + '">Discard</button>') + '</div></div>';
    }).join(''), function () { closeSheet(); return null; }, { wait: true });
    $('#saveBtn').textContent = 'Close';
    var c = sheet.querySelector('[data-act=cancel]'); if (c) c.hidden = true;
  }
  function heldSend(rid) {
    var o = outbox().find(function (x) { return x.rid === rid; }); if (!o) return;
    outboxSave(outbox().map(function (x) { return x.rid === rid ? Object.assign({}, x, { at: Date.now(), hold: '' }) : x; }));
    closeSheet(); showBusy('Sending…');
    outboxSend(o).catch(function (e) {
      if (isNetErr(e)) outboxHold(rid, 'No connection. Try again when you have signal.');
      toast('Not sent: ' + friendlyErr(e), true);
    }).then(function () { hideBusy(); renderJobs(); if (heldList().length) heldSheet(); });
  }
  function heldDrop(rid, note) {
    if (!note && !confirm('Discard this entry? It will not be saved.')) return;
    outboxRemove(rid); closeSheet(); renderJobs(); if (heldList().length) heldSheet();
  }
  function friendlyErr(e) { return /Failed to fetch|NetworkError|Load failed/.test(e.message) ? 'No connection.' : e.message; }
  function renderJobs() {
    var bar = $('#jobBar');
    if (!bar) { bar = document.createElement('button'); bar.id = 'jobBar'; bar.type = 'button'; document.body.appendChild(bar); bar.onclick = function () { if (jobs.length) reopenJob(); else if (sheetWrap.hidden) heldSheet(); }; }
    var failed = jobs.filter(function (j) { return j.failed; }), sending = jobs.length - failed.length, held = jobs.length ? [] : heldList();
    bar.hidden = !jobs.length && !held.length;
    document.body.classList.toggle('has-jobbar', !bar.hidden);
    bar.className = 'jobbar' + (failed.length || held.length ? ' bad' : '');
    if (held.length) { bar.innerHTML = '⚠ <b>Not sent:</b> ' + (held.length === 1 ? esc(held[0].label || 'an entry from before') : held.length + ' entries from before') + '. <u>Tap to look</u>'; return; }
    bar.innerHTML = failed.length ? '⚠ <b>Not saved:</b> ' + esc(failed[0].label) + '. ' + esc(failed[0].error) + ' <u>Tap to fix</u>' + (failed.length > 1 ? ' (+' + (failed.length - 1) + ')' : '')
      : '<span class="jb-spin"></span> Sending' + (sending > 1 ? ' ' + sending + ' things' : ': ' + esc(jobs[0] ? jobs[0].label : '')) + '…';
  }
  function reopenJob() {
    var j = jobs.find(function (x) { return x.failed; });
    if (!j) return;
    if (!sheetWrap.hidden) { toast('Finish or cancel the open form first.', true); return; }
    jobs.splice(jobs.indexOf(j), 1);
    sheet.innerHTML = ''; sheet.appendChild(j.form); sheetWrap.hidden = false; sheet.scrollTop = 0; renderJobs();
    j.form._dirty = true; j.form._failed = true; // Cancel asks first, then really drops it
    pendingPhotos = j.photos; pendingFile = j.file; renderPrevs();
    var btn = $('#saveBtn', j.form); btn.disabled = false; btn.textContent = j.saveText;
    var er = $('#formErr', j.form); er.hidden = false; er.textContent = j.error + ' Tap ' + j.saveText + ' to try again.';
  }

  function setData(d) {
    D = d;
    if (QR && !QRMODE) { // scanned a sticker with a personal link saved: jump to that hoist
      var hit = d.equipment.find(function (e) { return e.qr === QR; });
      QR = '';
      if (hit) { plant = hit.plant; tab = 'equipment'; stack = [{ kind: 'equip', id: hit.id }]; SCANNED = hit.id; }
      else setTimeout(function () { toast('That hoist sticker isn\u2019t on your plant list.', true); }, 300);
    }
    if (!setData.runsOnce && d.sections && d.sections.runs === 'own' && !QR) { setData.runsOnce = true; tab = homeOn() ? 'home' : 'runs'; stack = []; } // 5.7: drivers open on their runs (their Home shows them)
    var okTabs = tabsAllowed(); // a tab this person doesn't have: go to the first one they do (Inventory-only people land on Inventory)
    if (okTabs.length && okTabs.indexOf(tab) < 0) { tab = okTabs[0]; stack = []; }
    invBrand();
    if (QRMODE) { if (!plant || D.user.plants.indexOf(plant) < 0) plant = D.user.plants[0]; render(); return; } // don't keep a sticker visit as this phone's data
    try { localStorage.setItem('monarch_data', JSON.stringify(d)); } catch (e) { /* storage full: fine */ }
    if (!plant || D.user.plants.indexOf(plant) < 0) plant = D.user.plants[0];
    render();
  }

  function load(quiet) {
    var btn = $('#refreshBtn'); btn.classList.add('spin');
    return api('load').then(function () { D.offline = false; render(); if (GO) { goTab(GO); GO = ''; } setTimeout(pushCheck, 1000); setTimeout(nextPrompt, 450); setTimeout(usagePing, 1500); if (!resent) { resent = true; resendOutbox(); } })
      .catch(function (e) {
        if (e.code === 'BADTOKEN' && QRMODE) return showMessage('Sticker not recognized', 'This hoist sticker isn\u2019t on Monarch\u2019s list any more. Please let Monarch know, or use the hoist link Monarch gave you.');
        if (e.code === 'BADTOKEN') { D = null; store('monarch_data', ''); return askForLink('Link not recognized', 'This app tried the code <b>' + esc(TOKEN) + '</b>, which isn\u2019t on the list.'); }
        if (D) { D.offline = true; render(); if (!quiet) toast('Could not reach the server. Showing saved data.', true); }
        else showMessage('Can’t connect', esc(e.message) + '<br><br>Check your signal and tap ↻ to try again.');
      })
      .then(function () { btn.classList.remove('spin'); });
  }

  function equipById(id) { return D.equipment.find(function (e) { return e.id === id; }); }
  function equipName(id) { var e = equipById(id); return e ? label(e) : (id ? id : 'Whole plant'); }
  // Hoists move, so they're shown by where they are now: "Rail #2 — Position 3 · H-8 · 5 T".
  function isHoist(e) { return e.type === 'Hoist' && !/\(all\)/.test(e.name); }
  function hoistCap(e) {
    var m = String(e.name).match(/\(([^)]*)\)/), t = m ? m[1] : '';
    var d = t.match(/derated to (\d+(?:\.\d+)?)/i) || t.match(/(\d+(?:\.\d+)?)\s*(?:t\b|ton)/i);
    return d ? d[1] + ' T' : '';
  }
  function label(e) {
    if (isForm(e)) return e.num + (e.form ? ' · ' + e.form : '');
    if (!isHoist(e)) return e.name;
    var hid = (String(e.name).match(/\bH-\w+/) || [e.id.replace(/^\w+-/, '')])[0];
    var where = e.location || e.position || 'No position';
    return [where, hid, hoistCap(e)].filter(Boolean).join(' · ');
  }
  function sortKey(e) {
    if (isForm(e)) return '2' + e.num;
    if (!isHoist(e)) return (/\(all\)/.test(e.name) ? '0' : '1') + e.name;
    var pos = String(e.position || 'ZZ');
    return '1' + (/^BR/i.test(pos) ? 'Y' : 'X') + pos; // rails first, then bridges
  }
  // Forms (Mark + Doug 11/30): each physical form is its own page, like a hoist. They come in the equipment list as type "Form".
  function isForm(e) { return !!e && e.type === 'Form'; }
  function formOut(e) { return isForm(e) && e.status === 'Out of service'; }
  function formsHere() { return D.equipment.filter(function (e) { return inPlant(e) && isForm(e); }); }
  function byLabel(a, b) { return sortKey(a).localeCompare(sortKey(b), undefined, { numeric: true }); }
  function inPlant(x) { return x.plant === plant; }
  function tasksHere() { return D.tasks.filter(inPlant); }
  // Assigned tasks (Mark 11/29): blank = anyone at the plant. A name = everyone sees it, only that person (or an owner) checks it off.
  function sameName(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
  function isMine(t) { return !!t.assigned && sameName(t.assigned, D.user.name); }
  function canDo(t) { return !t.assigned || D.user.owner || isMine(t); }
  function peopleSelect(sel, forPlant) {
    var ppl = (D.people || []).filter(function (u) { return u.plants.indexOf(forPlant) >= 0; });
    if (sel && !ppl.some(function (u) { return sameName(u.name, sel); })) ppl = ppl.concat([{ name: sel }]);
    return '<select name="assigned"><option value="">Anyone at the plant</option>' + ppl.map(function (u) {
      return '<option value="' + esc(u.name) + '"' + (sameName(u.name, sel) ? ' selected' : '') + '>' + esc(u.name) + '</option>'; }).join('') + '</select>';
  }
  function openIssuesHere() { return D.issues.filter(function (x) { return inPlant(x) && x.status !== 'Closed'; }); }

  // ------------------------------------------------------------ rendering
  // Truck + spinning gear while the app first loads (Mark 11/28); fades out once there's something to show.
  function hideSplash() {
    var sp = document.getElementById('splash'); if (!sp || sp.dataset.closing) return;
    sp.dataset.closing = '1';
    var wait = Math.max(0, 2500 - performance.now()); // Mark 11/28: show it at least 2.5 seconds
    setTimeout(function () { sp.classList.add('out'); setTimeout(function () { sp.remove(); }, 400); }, wait);
  }
  // Same truck + gear while something saves (Mark 11/28: saving a problem with photos takes a few seconds).
  function showBusy(text) {
    if (document.getElementById('busy')) return;
    var el = document.createElement('div');
    el.id = 'busy'; el.className = 'splash busy';
    el.innerHTML = '<img src="icons/truck.png" alt="" class="splash-truck"><svg class="splash-gear" viewBox="-50 -50 100 100" aria-hidden="true">' +
      '<circle r="34" fill="none" stroke="#C8102E" stroke-width="13" stroke-dasharray="9.3 8.5"/><circle r="27" fill="none" stroke="#C8102E" stroke-width="14"/>' +
      '<circle r="7" fill="#C8102E"/></svg><div class="splash-text">' + esc(text || 'Saving…') + '</div>';
    document.body.appendChild(el);
  }
  function hideBusy() { var el = document.getElementById('busy'); if (el) el.remove(); }
  function render() {
    if (!D) return;
    hideSplash();
    renderPlantToggle();
    // Monarch Live (Mark 12/1, 12/9): the Users tab says who sees Maintenance, Deliveries and Inventory.
    // Up to 5 buttons on the bar; with more, the last is "More" and the person picks which stay on the bar.
    var sec = D.sections || { maint: true, del: false }, allowed = tabsAllowed(), bar = barTabs(), shown = allowed.length, bdg = tabBadges();
    var BADGE_EL = { todo: 'badgeTodo', problems: 'badgeProblems', inventory: 'badgeInv', deliveries: 'badgeDel', stock: 'badgeStock', counts: 'badgeCounts', production: 'badgeProd' };
    Object.keys(BADGE_EL).forEach(function (t) { var el = document.getElementById(BADGE_EL[t]); if (el) el.textContent = bdg[t] || ''; });
    document.querySelectorAll('#tabs button[data-tab]').forEach(function (b) {
      b.hidden = bar.indexOf(b.dataset.tab) < 0;
      b.classList.toggle('on', b.dataset.tab === tab);
    });
    var moreTabs = allowed.filter(function (t) { return bar.indexOf(t) < 0; });
    $('#moreBtn').hidden = !moreTabs.length || homeOn(); // Home has a button for every section, so no More
    $('#moreBtn').classList.toggle('on', moreTabs.indexOf(tab) >= 0);
    $('#badgeMore').textContent = moreTabs.reduce(function (n, t) { return n + (bdg[t] || 0); }, 0) || '';
    $('#topTitle').textContent = !stack.length && tab === 'home' ? 'Home' : !stack.length && tab === 'runs' ? 'Truck runs' : !stack.length && tab === 'deliveries' ? 'Incoming' : !stack.length && tab === 'stock' ? 'Inventory' : tab === 'counts' ? 'Counts' : tab === 'production' ? 'Production' :
      sec.maint ? 'Maintenance' : sec.del ? 'Incoming' : sec.stock ? 'Inventory' : sec.counts ? 'Counts' : 'Production';
    var html = D.offline ? '<div class="offline">Offline: showing the last saved copy. Changes need a signal.</div>' : '';
    html += pushCard();
    var top = stack[stack.length - 1];
    $('#usageBtn').hidden = !(D.user.owner && D.usage && !D.user.noStats) || QRMODE;
    $('#howtoBtn').hidden = !D.v53 || !!D.user.contractor || QRMODE;
    usageNote(top ? { equip: tab, issue: 'problems', hoists: 'hoists', forms: 'forms', hf: 'forms', hfcount: 'forms', usage: 'usage', cnt: 'counts', cntcount: 'counts', cntorder: 'counts', prodlist: 'production', proditem: 'production' }[top.kind] : tab);
    // Mark 12/25: no bottom bar on a phone's Home, its buttons already go everywhere (the PC side menu stays)
    var noTabs = !!D.user.contractor || shown < 2 || (tab === 'home' && !top && !isWide());
    $('#tabs').hidden = noTabs;
    document.body.classList.toggle('no-tabs', noTabs);
    document.body.classList.toggle('contractor', !!D.user.contractor);
    if (D.user.contractor && !top) html += D.user.qrEquip ? equipPage(D.user.qrEquip) : hoistsPage();
    else if (top && top.kind === 'equip') html += equipPage(top.id);
    else if (top && top.kind === 'issue') html += issuePage(top.id);
    else if (top && top.kind === 'hoists') html += hoistsPage();
    else if (top && top.kind === 'forms') html += formsPage();
    else if (top && top.kind === 'hf') html += hfPage();
    else if (top && top.kind === 'hfcount') html += hfCountPage();
    else if (top && top.kind === 'usage') html += usagePage();
    else if (top && top.kind === 'cnt') html += cntListPage(top.id);
    else if (top && top.kind === 'cntcount') html += cntCountPage(top.id);
    else if (top && top.kind === 'cntorder') html += cntOrderPage(top.id);
    else if (top && top.kind === 'prodlist') html += prodListPage(top.id);
    else if (top && top.kind === 'proditem') html += prodItemPage(top.id);
    else if (tab === 'home') html += homePage();
    else if (tab === 'runs') html += runsPage();
    else if (tab === 'todo') html += todoPage();
    else if (tab === 'equipment') html += equipmentPage();
    else if (tab === 'inventory') html += inventoryPage();
    else if (tab === 'deliveries') html += deliveriesPage();
    else if (tab === 'stock') html += stockPage();
    else if (tab === 'counts') html += countsPage();
    else if (tab === 'production') html += productionPage();
    else html += problemsPage();
    html += pushLink();
    var keepFocus = document.activeElement && /^(searchBox|invSearchBox|formSearchBox|delSearchBox|stockSearchBox|prodSearchBox)$/.test(document.activeElement.id) && document.activeElement.id;
    view.innerHTML = html;
    if (keepFocus) { var sb = $('#' + keepFocus); if (sb) { sb.focus(); sb.setSelectionRange(sb.value.length, sb.value.length); } }
    var page = tab + '|' + plant + '|' + stack.map(function (x) { return x.kind + ':' + x.id; }).join('|');
    if (page !== zoomPage) { zoomPage = page; resetZoom(); }
  }
  // Mark 12/28: pinched in on the hoist map, the next page opened zoomed in too. A new page starts at normal size;
  // a refresh of the same page leaves the zoom alone. Browsers have no "zoom out" call, but holding the page's
  // largest zoom at 1 for a moment does it, and then pinching works again.
  var zoomPage = '', zoomTimer = 0;
  function resetZoom() {
    var vv = window.visualViewport, m = document.querySelector('meta[name=viewport]');
    if (!m || !vv || vv.scale < 1.01 || zoomTimer) return;
    var was = m.getAttribute('content');
    m.setAttribute('content', was + ', maximum-scale=1');
    zoomTimer = setTimeout(function () {
      var de = document.documentElement;
      m.setAttribute('content', was); zoomTimer = 0;
      de.style.width = '99.9%'; void de.offsetWidth; de.style.width = ''; // Chrome only allows pinching again after a new layout
    }, 400);
  }

  function renderPlantToggle() {
    var el = $('#plantToggle');
    if ((tab === 'runs' || (tab === 'home' && ownRuns() && !(D.sections && D.sections.maint))) && !stack.length) { el.hidden = true; return; } // truck runs cover both yards
    if (tab === 'stock' && !stack.length && D.stock && !D.user.contractor) { // Inventory: every yard, for everyone (like the old app)
      el.hidden = false;
      var ys = myYards(); if (ys.length < 2) { el.hidden = true; return; }
      el.innerHTML = ys.map(function (y) { return '<button data-yard="' + y + '" class="' + (y === yardNow() ? 'on' : '') + '">' + PLANTS[y] + '</button>'; }).join('');
      return;
    }
    if (tab === 'production' && prodOn() && D.production.plants.length < 2) { el.hidden = true; return; } // one plant only
    if (D.user.plants.length < 2) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = D.user.plants.map(function (p) {
      return '<button data-plant="' + p + '" class="' + (p === plant ? 'on' : '') + '">' + PLANTS[p] + '</button>';
    }).join('');
  }

  // Lets a person paste their link (or just the code) when the app doesn't have a working one.
  function askForLink(title, body) {
    hideSplash();
    view.innerHTML = '<div class="notice"><h3 style="margin-top:0">' + esc(title) + '</h3><p>' + body + '</p>' +
      '<div class="field"><label for="linkBox">Paste your personal link</label><input type="text" id="linkBox" autocomplete="off" placeholder="https://\u2026?u=abcd2345"></div>' +
      '<button class="btn btn-red btn-block" id="linkSave">Open</button></div>';
    $('#linkSave').onclick = function () {
      var v = $('#linkBox').value.trim(), m = v.match(/[?&]u=([A-Za-z0-9]+)/);
      var code = m ? m[1] : (/^[A-Za-z0-9]{4,}$/.test(v) ? v : '');
      if (!code) { toast('That doesn\u2019t look like a personal link.', true); return; }
      store('monarch_u', code); store('monarch_data', '');
      location.href = location.pathname + '?u=' + encodeURIComponent(code);
    };
  }

  function showMessage(title, body) {
    hideSplash();
    view.innerHTML = '<div class="notice"><h3 style="margin-top:0">' + esc(title) + '</h3><p>' + body + '</p></div>';
  }

  // ---- To do
  // ---- hoist rounds (5.0): tasks with Scan to complete are checked off hoist by hoist
  var VISIT_TYPES = ['Semi-annual inspection', 'Repair', 'Other'];
  function roundOf(taskId) { return (D.rounds || []).find(function (x) { return x.task === taskId; }); }
  function roundLabel(name) { return String(name || '').replace(/\s*\((all|bay 3) hoists\)/i, '').replace(/,?\s*in-house/i, ''); }
  // Ticking a hoist off by hand (no scan) is for the owners only, as a backup for a torn sticker (Mark 12/11).
  function canHand() { return !!(D.canHand && D.user && D.user.owner); }
  function roundCount(rd) { return Object.keys(rd.done).length; }
  function roundRow(t, showEquip, rd) {
    var st = taskState(t), n = roundCount(rd), tot = rd.scope.length, pct = tot ? Math.round(n / tot * 100) : 0;
    var rel = rd.mode === 'reliance';
    return '<div class="row ' + (st.cls === 'ok' ? '' : st.cls) + '">' +
      '<button class="main" style="background:none;border:0;padding:0;text-align:left" data-act="rounds" data-id="' + esc(t.id) + '">' +
      '<div class="title">' + esc(roundLabel(t.task)) + ' <span class="freq">· ' + freqText(t) + '</span></div>' +
      '<div class="meta"><span class="when ' + st.cls + '">' + st.text + '</span> · ' + n + ' of ' + tot + (rel ? ' logged by Reliance' : ' hoists done') + '</div>' +
      '<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="' + tot + '" aria-valuenow="' + n + '"><i style="width:' + pct + '%"></i></div></button>' +
      '<button class="roundbtn" data-act="rounds" data-id="' + esc(t.id) + '">Hoists<br>›</button></div>';
  }
  function roundsSheet(taskId) {
    var rd = roundOf(taskId); if (!rd) return;
    var n = roundCount(rd), tot = rd.scope.length, rel = rd.mode === 'reliance';
    var todo = rd.scope.filter(function (h) { return !rd.done[h.id]; }), done = rd.scope.filter(function (h) { return rd.done[h.id]; });
    var h = '<h3>' + esc(roundLabel(rd.name)) + '</h3><div class="sub">' + PLANTS[rd.plant] + ' · ' + n + ' of ' + tot + (rel ? ' logged by Reliance' : ' hoists done') +
      (rd.due ? ' · due ' + pretty(rd.due) : '') + '</div><div class="meter big"><i style="width:' + (tot ? Math.round(n / tot * 100) : 0) + '%"></i></div>';
    h += rel ? '<div class="sub">Counted from the service records Reliance logs on each hoist\u2019s page.</div>'
             : '<div class="sub">' + (canHand() ? 'Scan each hoist\u2019s sticker to check it off. If a sticker is missing, tap \u201cby hand\u201d.' : 'Scan each hoist\u2019s sticker to check it off. If a sticker won\u2019t scan, tap \u201ccan\u2019t scan\u201d.') + '</div>';
    h += '<h2>Still to do <span class="count">' + todo.length + '</span></h2>';
    h += todo.length ? '<div class="card">' + todo.map(function (x) {
      return '<div class="row"><div class="main"><div class="title">' + esc(x.num) + '</div><div class="meta">' + esc(x.where) + '</div></div>' +
        (rel ? '' : canHand() ? '<button class="btn btn-plain" style="flex:none;width:auto;padding:8px 12px;margin:0" data-act="handTick" data-id="' + esc(x.id) + '" data-task="' + esc(taskId) + '">by hand</button>'
          : '<button class="btn btn-plain" style="flex:none;width:auto;padding:8px 12px;margin:0" data-act="cantScanList" data-equip="' + esc(x.id) + '">can\u2019t scan</button>') + '</div>';
    }).join('') + '</div>' : '<div class="allgood">\u2713 Every hoist is done</div>';
    if (done.length) h += '<h2>Done <span class="count">' + done.length + '</span></h2><div class="card">' + done.map(function (x) {
      var d = rd.done[x.id];
      return '<div class="row"><div class="main"><div class="title">' + esc(x.num) + ' <span class="meta">' + esc(x.where) + '</span></div><div class="meta">' + esc(d.by) + ' \u00b7 ' + short(d.date) +
        (d.hand ? ' \u00b7 <b style="color:var(--amber)">by hand, not scanned</b>' : '') + '</div></div></div>';
    }).join('') + '</div>';
    openSheet(h, function () { return null; });
    $('#saveBtn').hidden = true; $('[data-act=cancel]', sheet).textContent = 'Close';
  }
  // The tick boxes on a hoist's page. Opens from a sticker scan; an owner can also tick by hand, the crew via "Can't read the QR code" (Mark emailed).
  function scanPanel(e) {
    if (!D.rounds || !isHoist(e) || D.user.contractor) return '';
    var rs = D.rounds.filter(function (x) { return x.mode === 'scan' && x.plant === e.plant && x.scope.some(function (h) { return h.id === e.id; }); });
    if (!rs.length) return '';
    var scanned = SCANNED === e.id && !!SCANQ, hand = !scanned && canHand(), cant = !scanned && !hand && CANTSCAN === e.id;
    var todo = rs.filter(function (x) { return !x.done[e.id]; }), did = rs.filter(function (x) { return !!x.done[e.id]; });
    var h = '<div class="scanpanel' + (scanned ? ' scanned' : '') + '" id="scanPanel">';
    did.forEach(function (x) { var d = x.done[e.id]; h += '<div class="scandone">\u2713 ' + esc(roundLabel(x.name)) + ': ' + esc(d.by) + ', ' + short(d.date) + (d.hand ? ' (by hand)' : '') + '</div>'; });
    if (todo.length && (scanned || hand || cant)) {
      // Only one check due on this hoist (Mark 12/11): no tick box, just one button that says what it checks off
      var one = todo.length === 1, oneName = one ? roundLabel(todo[0].name) : '';
      if (!(scanned && one)) h += '<div class="group-h">' + (scanned ? 'Tick what you did' : cant ? 'Can\u2019t read the QR code' : 'Check off by hand <span class="hint">(no scan)</span>') + '</div>';
      todo.forEach(function (x) {
        if (one) h += '<input type="hidden" data-tick value="' + esc(x.task) + '">';
        else h += '<label class="chk"><input type="checkbox" data-tick value="' + esc(x.task) + '"' + (/guide|rectifier/i.test(x.name) ? '' : ' checked') + '> ' + esc(roundLabel(x.name)) + '</label>';
      });
      if (cant) h += '<div class="field" style="margin:10px 0"><textarea id="cantNote" style="min-height:64px" placeholder="What\u2019s wrong with the sticker? (torn, faded, missing\u2026)"></textarea></div>';
      h += '<button class="btn btn-green big-done" data-act="scanDone" data-equip="' + esc(e.id) + '">\u2713 ' +
        (one ? 'Done: ' + esc(oneName.charAt(0).toLowerCase() + oneName.slice(1)) : 'Done') + '</button>';
      if (cant) h += '<div class="sub">Mark gets an email so he can print a new sticker.</div>';
      if (hand) h += '<div class="sub">Shows in the history as \u201cby hand, not scanned\u201d.</div>';
    } else if (todo.length) {
      h += '<div class="assigned-note">To check this hoist off, scan the sticker on it with your phone\u2019s camera.</div>' +
        '<button class="link" data-act="cantScan" data-equip="' + esc(e.id) + '">Can\u2019t read the QR code?</button>';
    }
    return h + '</div>';
  }
  function doScan(equipId, ticks, hand) {
    if (!ticks.length) { toast('Tick what you did first.', true); return; }
    var p = { equip: equipId, ticks: ticks };
    if (hand && !canHand()) { // the crew's "Can't read the QR code": needs a note, and Mark is emailed
      var note = ($('#cantNote') || {}).value || '';
      if (!note.trim()) { toast('Say what\u2019s wrong with the sticker first.', true); return; }
      p.cantScan = true; p.note = note.trim(); CANTSCAN = '';
    } else if (hand) p.hand = true; else p.q = SCANQ;
    showBusy('Saving\u2026');
    api('scanDone', p).then(function (r) { hideBusy(); toast(r.message); }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
  }

  function taskRow(t, showEquip) {
    var rdo = t.scan && roundOf(t.id); if (rdo) return roundRow(t, showEquip, rdo);
    var st = taskState(t);
    return '<div class="row ' + (st.cls === 'ok' ? '' : st.cls) + (pending['completeTask:' + t.id] ? ' sending' : '') + '">' +
      '<button class="main" style="background:none;border:0;padding:0;text-align:left" data-act="task" data-id="' + esc(t.id) + '">' +
      '<div class="title">' + esc(t.task) + ' <span class="freq">· ' + freqText(t) + '</span></div>' +
      '<div class="meta">' + (showEquip ? esc(equipName(t.equip)) + ' · ' : '') + '<span class="when ' + st.cls + '">' + st.text + '</span>' +
      (t.lastDone ? ' · last ' + short(t.lastDone) + (t.lastBy ? ' ' + esc(t.lastBy) : '') : '') +
      (t.assigned ? ' <span class="who' + (isMine(t) ? ' me' : '') + '">' + (isMine(t) ? 'You' : esc(t.assigned)) + '</span>' : '') + '</div></button>' +
      (canDo(t) ? '<button class="check" aria-label="Mark done" data-act="done" data-id="' + esc(t.id) + '">&#x2713;</button>'
                : '<button class="locked" data-act="task" data-id="' + esc(t.id) + '">Assigned to<br>' + esc(t.assigned) + '</button>') + '</div>';
  }

  function todoPage() {
    var all = tasksHere(), mineCount = all.filter(isMine).length;
    var useMine = mineOnly && mineCount > 0; // the "Mine" filter only shows for people who have an assigned task here
    var ts = all.filter(function (t) { return !useMine || isMine(t); });
    var over = ts.filter(function (t) { return taskState(t).n < 0; });
    var soon = ts.filter(function (t) { return taskState(t).soon; });
    var later = ts.filter(function (t) { var st = taskState(t); return st.n >= 0 && !st.soon; });
    var h = '<div class="sub">Hi ' + esc(D.user.name) + ' · ' + PLANTS[plant] + '</div>';
    h += '<button class="btn btn-outline big-report" data-act="report" style="margin-top:12px">⚠ Report a problem</button>';
    if (mineCount) h += '<div class="chips mine-chips"><button class="chip' + (useMine ? '' : ' on') + '" data-act="mine" data-id="0">Everything</button>' +
      '<button class="chip' + (useMine ? ' on' : '') + '" data-act="mine" data-id="1">Mine <span>' + mineCount + '</span></button></div>';
    h += '<div class="todo-cols"><div class="todo-col">'; // two columns side by side on a PC, one after the other on a phone
    var fix = formsToFix();
    if (fix.length) h += '<h2 class="red">Forms to fix <span class="count">' + fix.length + '</span></h2><div class="card">' + fix.map(function (e) { return formRow(e, true); }).join('') + '</div>';
    if (over.length) h += '<h2 class="red">Overdue <span class="count">' + over.length + '</span></h2>' + taskCard(over);
    if (soon.length) h += '<h2 class="amber">Due soon <span class="count">' + soon.length + '</span></h2>' + taskCard(soon);
    if (!over.length && !soon.length) h += '<div class="allgood">✓ Nothing ' + (useMine ? 'of yours due ' + untilText(later) : 'due soon') + '</div>';
    h += '</div><div class="todo-col">';
    var open = openIssuesHere();
    if (open.length) {
      h += '<h2>Open problems <span class="count">' + open.length + '</span></h2><div class="card">' + open.slice(0, 3).map(issueRow).join('') + '</div>';
      if (open.length > 3) h += '<button class="link" data-tab-go="problems">See all ' + open.length + ' open problems ›</button>';
    }
    h += '<h2>Later <span class="count">' + later.length + '</span></h2>';
    if (showLater) h += taskCard(later) +
      '<button class="link" data-act="toggleLater">Hide</button>';
    else h += '<button class="link" data-act="toggleLater">Show everything coming up ›</button>';
    h += '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="addTask">+ Add a recurring task</button></div>';
    h += '</div></div>';
    return h;
  }

  // ---- Equipment list + keyword search
  function equipStatus(id) {
    if (formOut(equipById(id))) return 'red';
    var bad = D.issues.some(function (x) { return x.equip === id && x.status !== 'Closed'; }) ||
      D.tasks.some(function (t) { return t.equip === id && taskState(t).n < 0; });
    if (bad) return 'red';
    return D.tasks.some(function (t) { return t.equip === id && taskState(t).cls === 'soon'; }) ? 'amber' : '';
  }

  function equipmentPage() {
    var h = '<input id="searchBox" class="search" type="search" placeholder="Search equipment, problems, history…" value="' + esc(search) + '" autocomplete="off">';
    var eq = D.equipment.filter(inPlant);
    var q = search.trim().toLowerCase();
    if (!q) eq = eq.filter(function (e) { return !isForm(e); }); // forms have their own page
    if (q) {
      var words = q.split(/\s+/);
      var hit = function (s) { s = String(s || '').toLowerCase(); return words.every(function (w) { return s.indexOf(w) >= 0; }); };
      var e2 = eq.filter(function (e) { return hit([e.name, e.type, e.model, e.serial, e.location, e.position, e.notes, e.id, e.cat, e.num].join(' ')); });
      var t2 = tasksHere().filter(function (t) { return hit(t.task + ' ' + t.notes + ' ' + equipName(t.equip)); });
      var i2 = D.issues.filter(inPlant).filter(function (x) { return hit([x.problem, x.checked, x.cause, x.fix, x.part, x.id, equipName(x.equip)].join(' ')); });
      var h2 = D.history.filter(inPlant).filter(function (r) { return !r.issue && hit(r.details + ' ' + r.by + ' ' + equipName(r.equip)); }).reverse();
      var p2 = D.parts ? partsHere().filter(function (p) { return hit(partText(p)); }) : [];
      if (!e2.length && !t2.length && !i2.length && !h2.length && !p2.length) return h + '<div class="empty">Nothing found for “' + esc(search) + '”.</div>';
      if (e2.length) h += '<div class="group-h">Equipment</div><div class="card">' + e2.map(equipRow).join('') + '</div>';
      if (i2.length) h += '<div class="group-h">Problems</div><div class="card">' + i2.map(issueRow).join('') + '</div>';
      if (t2.length) h += '<div class="group-h">Recurring tasks</div><div class="card">' + t2.map(function (t) { return taskRow(t, true); }).join('') + '</div>';
      if (p2.length) h += '<div class="group-h">Parts &amp; supplies</div><div class="card">' + p2.slice(0, 40).map(partRow).join('') + '</div>';
      if (h2.length) h += '<div class="group-h">History</div><div class="card timeline">' + h2.slice(0, 60).map(function (r) { return histRow(r, true); }).join('') + '</div>';
      return h;
    }
    var groups = {};
    eq.forEach(function (e) { (groups[e.type || 'Other'] = groups[e.type || 'Other'] || []).push(e); });
    var hoists = groups.Hoist; delete groups.Hoist;
    if (D.forms) groups.Forms = groups.Forms || [];
    if (hoists) {
      var hs = hoists.map(function (e) { return equipStatus(e.id); });
      var hst = hs.indexOf('red') >= 0 ? 'red' : hs.indexOf('amber') >= 0 ? 'amber' : '';
      var n = hoists.filter(isHoist).length;
      h += '<div class="group-h">Hoists</div><div class="card"><button class="row" data-act="openHoists"><span class="dot ' + hst + '"></span><span class="main">' +
        '<div class="title">Hoist map &amp; list</div><div class="meta">' + n + ' hoist' + (n === 1 ? '' : 's') + ' at ' + PLANTS[plant] + '. Tap a hoist on the map to open it.</div></span><span class="chev">›</span></button></div>';
    }
    var hfDone = false; // Mark 12/16: the hole former count is its own group, right after Forms
    var order = ['Batch plant', 'Mixer', 'Production', 'Hoist', 'Lifting', 'Mobile', 'Shop', 'Forms', 'Safety'];
    Object.keys(groups).sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
    }).forEach(function (g) {
      var list = groups[g].sort(function (a, b) {
        return byLabel(a, b);
      });
      h += '<div class="group-h">' + esc(g === 'Hoist' ? 'Hoists' : g) + '</div><div class="card">' + (g === 'Forms' && D.forms ? formsCardRow() : '') + list.map(equipRow).join('') + '</div>';
      if (g === 'Forms') { h += hfGroup(); hfDone = true; }
    });
    if (!hfDone) h += hfGroup();
    if (D.user.owner || D.user.canAddEquip) h += '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="addEquip">+ Add equipment</button></div>';
    return h;
  }

  // ------------------------------------------------------------ hoist map (same layout as the old Excel floor plans)
  // Each slot is a fixed position ID. A hoist shows in the slot that matches its Position, so moving a hoist moves it on the map.
  var Y = '#E8B500';
  function rail(x1, x2, y) { return '<line x1="' + x1 + '" y1="' + y + '" x2="' + x2 + '" y2="' + y + '" stroke="' + Y + '" stroke-width="3"/>'; }
  function vrail(x, y1, y2) { return '<line x1="' + x + '" y1="' + y1 + '" x2="' + x + '" y2="' + y2 + '" stroke="' + Y + '" stroke-width="3"/>'; }
  function box(x1, y1, x2, y2) { return '<rect x="' + x1 + '" y="' + y1 + '" width="' + (x2 - x1) + '" height="' + (y2 - y1) + '" fill="none" stroke="#2B2B2B" stroke-width="2"/>'; }
  function txt(x, y, t, anchor, size) { return '<text x="' + x + '" y="' + y + '" font-size="' + (size || 11) + '" font-weight="700" fill="#2B2B2B" text-anchor="' + (anchor || 'start') + '">' + t + '</text>'; }
  var MAPS = {
    NBT: (function () {
      var g = '', slots = [], ry = { 4: 140, 3: 172, 2: 204, 1: 236 }, px = { 5: 32, 4: 82, 3: 190, 2: 296, 1: 336 };
      g += box(10, 18, 300, 118) + box(10, 118, 356, 258) + box(10, 258, 140, 312) + box(250, 258, 330, 312) + txt(290, 290, 'Office', 'middle', 10);
      [[3, 50], [2, 140], [1, 230]].forEach(function (b) { g += vrail(b[1], 20, 118) + txt(b[1] + 4, 32, 'Bridge #' + b[0], 'start', 10); slots.push({ pos: 'BR1-H' + b[0], x: b[1], y: 72, num: 21 + b[0] }); });
      [4, 3, 2, 1].forEach(function (r) {
        g += rail(10, 356, ry[r]) + txt(362, ry[r] + 4, 'Rail #' + r);
        [5, 4, 3, 2, 1].forEach(function (p) { slots.push({ pos: 'R' + r + '-P' + p, x: px[p], y: ry[r], num: (r - 1) * 5 + p }); });
      });
      [5, 4, 3, 2, 1].forEach(function (p) { g += txt(px[p], 254, 'Pos ' + p, 'middle', 9); });
      g += rail(10, 140, 285) + txt(86, 307, 'Rail #5 (Cage Room)', 'middle', 9);
      slots.push({ pos: 'R5-P1', x: 96, y: 285, num: 21 });
      return { w: 410, h: 320, g: g, slots: slots };
    })(),
    ST: (function () {
      var g = '', slots = [];
      g += box(8, 10, 340, 92) + box(8, 92, 380, 168) + box(8, 168, 380, 316);
      g += vrail(186, 10, 92) + txt(192, 22, 'Bridge #8'); slots.push({ pos: 'BR8-H1', x: 186, y: 40 }, { pos: 'BR8-H2', x: 186, y: 72 });
      g += vrail(262, 10, 92) + txt(268, 22, 'Bridge #7'); slots.push({ pos: 'BR7-H1', x: 262, y: 56 });
      [[6, 96], [5, 156], [4, 216]].forEach(function (b) { g += vrail(b[1], 92, 168) + txt(b[1] + 4, 104, 'Bridge #' + b[0], 'start', 10); slots.push({ pos: 'BR' + b[0] + '-H1', x: b[1], y: 136 }); });
      [[3, 30], [2, 104], [1, 176]].forEach(function (b) { g += vrail(b[1], 168, 316) + txt(b[1] + 5, 180, 'Bridge #' + b[0], 'start', 10); slots.push({ pos: 'BR' + b[0] + '-H1', x: b[1], y: 250 }); });
      [[5, 188], [4, 215], [3, 242], [2, 269], [1, 296]].forEach(function (r) {
        g += rail(214, 380, r[1]) + txt(386, r[1] + 4, 'Rail #' + r[0]);
        slots.push({ pos: 'R' + r[0] + '-P1', x: 304, y: r[1] });
        if (r[0] === 5) slots.push({ pos: 'R5-P2', x: 356, y: r[1] });
      });
      return { w: 430, h: 324, g: g, slots: slots };
    })()
  };
  // 5.7 (Mark 12/14): Reliance sees how far their inspection round is (a bar per plant, a check on each hoist logged)
  // 5.8 (Mark 12/14): Reliance normally sees the map like we do (red = open problem); "Start inspection" switches to the round view
  var relMode = (function () { try { return localStorage.getItem('monarch_relmode') === '1'; } catch (e) { return false; } })();
  function relOn(p) { return !!(D.user.contractor && relMode && (D.relRounds || []).some(function (r) { return r.total && (!p || r.plant === p); })); }
  function relDoneSet() { var o = {}; (D.relRounds || []).forEach(function (r) { r.done.forEach(function (id) { o[id] = 1; }); }); return o; }
  function relBar(r) {
    var n = r.done.length, pct = r.total ? Math.round(n * 100 / r.total) : 0, all = r.total && n >= r.total;
    return '<div class="relbar"><div class="relbar-top"><b>' + esc(PLANTS[r.plant] || r.plant) + '</b><span>' + (all ? 'All done \u2713' : n + ' of ' + r.total + ' logged') + '</span></div>' +
      '<div class="relbar-track"><div class="relbar-fill' + (all ? ' full' : '') + '" style="width:' + pct + '%"></div></div></div>';
  }
  function relBars(onlyPlant) {
    var rs = (D.relRounds || []).filter(function (r) { return r.total && (!onlyPlant || r.plant === onlyPlant); });
    if (!rs.length) return '';
    return '<div class="relbars"><div class="relbars-h">Inspection round progress</div>' + rs.map(relBar).join('') + '</div>';
  }
  // Hoists that have the oil-the-guides / blow-out-the-rectifier tasks (the new EMH hoists)
  function careHoist(id) {
    if (D.careIds) return D.careIds.indexOf(id) >= 0;
    return (D.rounds || []).some(function (r) { return /rope guide|cable guide|rectifier/i.test(r.name) && r.scope.some(function (h) { return h.id === id; }); });
  }
  function hoistId(e) { return (String(e.name).match(/\bH-\w+/) || [e.id.replace(/^\w+-/, '')])[0]; }
  function hoistMap(hoists) {
    var m = MAPS[plant]; if (!m) return { svg: '', off: hoists };
    var at = {}, off = [];
    hoists.forEach(function (e) {
      var k = String(e.position || '').toUpperCase().replace(/\s+/g, '');
      if (m.slots.some(function (s) { return s.pos === k; })) (at[k] = at[k] || []).push(e); else off.push(e);
    });
    var fill = { red: '#C8102E', amber: '#D98A00', '': '#2E7D4F' };
    var rel = relOn(plant) ? relDoneSet() : null; // Reliance: green + check = logged this round
    var g = m.g;
    m.slots.forEach(function (s) {
      var list = at[s.pos] || [];
      if (!list.length) { // empty spot; Newberrytown spots keep their number (Mark 12/11), shown in grey
        g += '<rect x="' + (s.x - 17) + '" y="' + (s.y - 10) + '" width="34" height="20" rx="4" fill="#fff" stroke="#B9B2A8" stroke-dasharray="3 2"/>' +
          (s.num ? '<text x="' + s.x + '" y="' + (s.y + 4) + '" font-size="10" font-weight="700" fill="#B9B2A8" text-anchor="middle">H-' + s.num + '</text>' : '');
        return;
      }
      list.forEach(function (e, i) {
        var x = s.x + i * 8, y = s.y + i * 8;
        g += '<g class="hmap-h" data-act="openEquip" data-id="' + esc(e.id) + '"><title>' + esc(label(e)) + '</title>' +
          '<rect x="' + (x - 17) + '" y="' + (y - 10) + '" width="34" height="20" rx="4" fill="' + (rel ? (rel[e.id] ? '#2E7D4F' : '#77706A') : fill[equipStatus(e.id)]) + '" stroke="#1E1E1E" stroke-width="1.2"/>' +
          '<text x="' + x + '" y="' + (y + 4) + '" font-size="10.5" font-weight="800" fill="#fff" text-anchor="middle">' + esc(hoistId(e)) + '</text>' +
          (rel && rel[e.id] ? '<circle cx="' + (x + 16) + '" cy="' + (y - 9) + '" r="6.5" fill="#fff" stroke="#2E7D4F" stroke-width="1.5"/><text x="' + (x + 16) + '" y="' + (y - 6) + '" font-size="9" font-weight="900" fill="#2E7D4F" text-anchor="middle">\u2713</text>' : '') + '</g>';
      });
    });
    return { svg: '<div class="hmap"><svg viewBox="0 0 ' + m.w + ' ' + m.h + '" role="img" aria-label="Hoist map">' + g + '</svg></div>', off: off };
  }
  function hoistsPage() {
    var all = D.equipment.filter(function (e) { return inPlant(e) && e.type === 'Hoist'; });
    var hoists = all.filter(isHoist).sort(byLabel), general = all.filter(function (e) { return !isHoist(e); });
    var hm = hoistMap(hoists);
    var h = (D.user.contractor ? '' : '<button class="back" data-act="back">‹ Back</button>') + '<h1 class="detail-h">Hoists · ' + PLANTS[plant] + '</h1>';
    var relKey = relOn(plant);
    if (D.user.contractor) {
      h += '<div class="sub">Tap a hoist to see its history and log service. Tip: the sticker on each hoist opens its page directly.</div>';
      if (relKey) h += relBars(plant) + '<button class="btn btn-plain btn-block" data-act="relMode" data-on="0">Done \u2013 back to normal view</button>';
      else if ((D.relRounds || []).some(function (r) { return r.total && r.plant === plant; })) h += '<button class="btn btn-red btn-block relstart" data-act="relMode" data-on="1">\u25B6 Start inspection</button>';
    }
    h += hm.svg + (relKey ? '<div class="hmap-key"><span><i style="background:#2E7D4F"></i>\u2713 Logged this round</span><span><i style="background:#77706A"></i>Not logged yet</span></div>' : D.user.contractor ? '<div class="hmap-key"><span><i style="background:#2E7D4F"></i>OK</span><span><i style="background:#C8102E"></i>Open problem</span><span><i class="hk-empty"></i>Empty spot</span></div>' : '<div class="hmap-key"><span><i style="background:#2E7D4F"></i>OK</span><span><i style="background:#D98A00"></i>Due soon</span>' +
      '<span><i style="background:#C8102E"></i>Overdue or open problem</span><span><i class="hk-empty"></i>Empty spot</span></div>');
    if (hm.off.length) h += '<div class="sub" style="margin-top:6px">Not on the map (position not set or not a known spot): ' + hm.off.map(function (e) { return esc(hoistId(e)); }).join(', ') + '. Open it and tap “Hoist moved?” to set its spot.</div>';
    if (general.length && !D.user.contractor) h += '<div class="group-h">All hoists</div><div class="card">' + general.map(equipRow).join('') + '</div>';
    h += '<div class="group-h">Each hoist</div><div class="card">' + hoists.map(equipRow).join('') + '</div>';
    if (D.user.owner) h += '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="labels">🖨 Print hoist QR stickers</button></div>';
    return h;
  }

  // ---- Forms: one row on the Equipment tab opens the forms page (categories > form > each copy)
  function formsCardRow() {
    var fs = formsHere(), bad = fs.filter(function (e) { return equipStatus(e.id) === 'red'; }).length;
    return '<button class="row" data-act="openForms"><span class="dot ' + (bad ? 'red' : '') + '"></span><span class="main"><div class="title">Every form, by category</div>' +
      '<div class="meta">' + fs.length + ' form' + (fs.length === 1 ? '' : 's') + ' at ' + PLANTS[plant] +
      (bad ? ' · <span class="when overdue">' + bad + ' need' + (bad === 1 ? 's' : '') + ' fixing</span>' : '') + '</div></span><span class="chev">›</span></button>';
  }
  function formCats(list) {
    var cats = [];
    (D.formCats || []).concat(list.map(function (e) { return e.cat; }).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }))
      .forEach(function (c) { if (c && cats.indexOf(c) < 0) cats.push(c); });
    return cats.filter(function (c) { return c !== 'Other'; }).concat(['Other']);
  }
  function openIssuesOn(id) { return D.issues.filter(function (x) { return x.equip === id && x.status !== 'Closed'; }); }
  function formRow(e, full) {
    var open = openIssuesOn(e.id), meta = [];
    if (formOut(e)) meta.push('<span class="pill red">OUT OF SERVICE</span>');
    if (open.length) meta.push('<span class="when overdue">' + esc(String(open[0].problem).slice(0, 70)) + (open.length > 1 ? ' (+' + (open.length - 1) + ' more)' : '') + '</span>');
    if (e.needsLabel) meta.push('<span class="nolabel">No label yet</span>');
    if (!meta.length && e.notes) meta.push(esc(String(e.notes).slice(0, 70)));
    return '<button class="row" data-act="openEquip" data-id="' + esc(e.id) + '"><span class="dot ' + equipStatus(e.id) + '"></span><span class="main">' +
      '<div class="title">' + esc(full ? label(e) : e.num) + '</div>' + (meta.length ? '<div class="meta">' + meta.join(' · ') + '</div>' : '') + '</span><span class="chev">›</span></button>';
  }
  function byNum(a, b) { return String(a.num).localeCompare(String(b.num), undefined, { numeric: true }); }
  // 5.3 (Mark 12/11): forms reported broken or out of service land on the To do list of the Settings "Form repairs" person (Doug)
  function isFormFixer() { return !!(D && D.formRepair && sameName(D.formRepair, D.user.name)); }
  function formsToFix() {
    if (!isFormFixer()) return [];
    return formsHere().filter(function (e) { return equipStatus(e.id) === 'red'; }).sort(function (a, b) { return formOut(b) - formOut(a) || byNum(a, b); });
  }
  function formsPage() {
    var all = formsHere();
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">Forms · ' + PLANTS[plant] + '</h1>' +
      '<div class="sub">Tap a form to report a problem, mark it out of service, or see what was done to it.</div>';
    var need = all.filter(function (e) { return equipStatus(e.id) === 'red'; }).sort(function (a, b) { return formOut(b) - formOut(a) || byNum(a, b); });
    if (need.length) h += '<h2 class="red">Needs fixing <span class="count">' + need.length + '</span></h2><div class="card">' + need.map(function (e) { return formRow(e, true); }).join('') + '</div>';
    if (!all.length) {
      h += '<div class="empty">No forms listed yet.' + (D.user.owner ? ' Paste your list into the Forms tab of the Google Sheet, or tap + Add a form.' : ' Mark is adding them.') + '</div>';
    } else {
      h += '<input id="formSearchBox" class="search" style="margin-top:18px" type="search" placeholder="Search forms: 3x4-02, endwall…" value="' + esc(formSearch) + '" autocomplete="off">';
      var q = formSearch.trim().toLowerCase();
      if (q) {
        var words = q.split(/\s+/);
        var hits = all.filter(function (e) {
          var t = [e.num, e.form, e.cat, e.notes].join(' ').toLowerCase(); t += ' ' + t.replace(/[-\s]/g, '');
          return words.every(function (w) { return t.indexOf(w) >= 0; });
        }).sort(byNum);
        h += hits.length ? '<div class="card" style="margin-top:10px">' + hits.slice(0, 80).map(function (e) { return formRow(e, true); }).join('') + '</div>'
          : '<div class="empty">No form matches “' + esc(formSearch) + '”.</div>';
      } else {
        formCats(all).forEach(function (c) {
          var list = all.filter(function (e) { return e.cat === c; });
          if (!list.length) return;
          var open = !!formOpen[c], bad = list.filter(function (e) { return equipStatus(e.id) === 'red'; }).length;
          h += '<button class="cat-h' + (open ? ' open' : '') + '" data-act="formCat" data-cat="' + esc(c) + '" aria-expanded="' + open + '"><span class="tri">' + (open ? '▾' : '▸') + '</span>' +
            '<span class="cat-name">' + esc(c) + '</span><span class="count">' + list.length + '</span>' + (bad ? '<span class="pill red">' + bad + ' to fix</span>' : '') + '</button>';
          if (!open) return;
          var groups = {};
          list.forEach(function (e) { var g = e.form || c; (groups[g] = groups[g] || []).push(e); });
          Object.keys(groups).sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).forEach(function (g) {
            var fs = groups[g].sort(byNum);
            h += '<div class="group-h">' + esc(g) + (fs.length > 1 ? ' <span class="count">' + fs.length + ' copies</span>' : '') + '</div><div class="card">' + fs.map(function (e) { return formRow(e, false); }).join('') + '</div>';
          });
          if (D.user.owner) h += '<button class="link" data-act="addForm" data-cat="' + esc(c) + '">+ Add a form to ' + esc(c) + ' ›</button>';
        });
      }
    }
    if (D.user.owner) h += '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="addForm">+ Add a form</button></div>' +
      '<div class="sub" style="margin-top:10px">Long lists are quickest in the Google Sheet: paste them into the Forms tab (Plant, Category, Form, Form #). Leave Form # blank and the app numbers it.</div>';
    return h;
  }

  // ---- Hole former count (6.0, Mark 12/16): Newberrytown's sanitary manhole hole formers, counted every January.
  // Chart for the office (print, show/hide the change since last count, Request more on a size) and a count screen
  // for the foreman (MH chips, - / + boxes that start at the last count, a check per size, + Add a size).
  var HF_MHS = ["4'", "5'", "6'", "8'"];
  var hfMh = store('monarch_hfmh') || "4'", hfChg = store('monarch_hfchg') === '1', hfDraft = null;
  function hfOn() { return !!(D && D.hf && D.hf.rows); }
  function hfHere() { return hfOn() && (tab === 'stock' ? yardNow() : plant) === D.hf.plant; }
  function hfRows(mh) { return D.hf.rows.filter(function (r) { return r.mh === mh; }); }
  function hfMhs() { return HF_MHS.concat(D.hf.rows.map(function (r) { return r.mh; })).filter(function (m, i, a) { return a.indexOf(m) === i; }); }
  function hfIsTask(id) { return hfOn() && !!D.hf.taskId && D.hf.taskId === id; }
  function hfOpen() { go(D.hf.canCount && D.hf.due && days(D.today, D.hf.due) <= 31 ? 'hfcount' : 'hf'); }
  function monthYear(s) { if (!isYmd(s)) return ''; var p = s.split('-'); return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+p[1] - 1] + ' ' + p[0]; }
  function hfCountedText() {
    var c = D.hf.counted, h = PLANTS[D.hf.plant];
    h += c ? ' · counted ' + full(c.date) + (c.by ? ' by ' + esc(c.by) : '') : ' · from the old chart (not counted in the app yet)';
    if (D.hf.due) h += ' · next count due ' + monthYear(D.hf.due);
    return h;
  }
  function hfQty(r) { return r.qty === null || r.qty === undefined ? '–' : r.qty; }
  function hfChange(r) { var c = r.qty !== null && r.last !== null && r.last !== undefined ? r.qty - r.last : 0; return c; }
  function hfTable(mh, chg) {
    var rows = hfRows(mh), tot = rows.reduce(function (s, r) { return s + (Number(r.qty) || 0); }, 0), rq = rows.some(function (r) { return r.req; });
    return '<table class="hf-table"><thead><tr><th class="cap" colspan="' + (2 + (chg ? 1 : 0) + (rq ? 1 : 0)) + '">' + esc(mh) + ' DIA. MH</th></tr>' +
      '<tr><th>Size</th><th class="q">Qty</th>' + (chg ? '<th class="q">+/−</th>' : '') + (rq ? '<th></th>' : '') + '</tr></thead><tbody>' +
      rows.map(function (r) {
        var c = hfChange(r);
        return '<tr><td class="sz">' + esc(r.size) + '</td><td class="q' + (r.qty === 0 ? ' zero' : '') + '">' + hfQty(r) + '</td>' +
          (chg ? '<td class="q ch ' + (c > 0 ? 'up' : c < 0 ? 'dn' : '') + '">' + (c ? (c > 0 ? '+' : '') + c : '') + '</td>' : '') +
          (rq ? '<td class="rq">' + (r.req ? '<span class="pill amber">' + esc(r.req) + '</span>' : '') + '</td>' : '') + '</tr>';
      }).join('') + '</tbody><tfoot><tr><td>Total</td><td class="q">' + tot + '</td>' + (chg ? '<td></td>' : '') + (rq ? '<td></td>' : '') + '</tr></tfoot></table>';
  }
  function hfPage() {
    if (!hfOn()) return '<button class="back" data-act="back">‹ Back</button><div class="empty">The hole former chart isn’t set up yet. Mark: run Monarch > First-time setup.</div>';
    var wide = WIDE && WIDE.matches, chg = hfChg && !!D.hf.prevCol;
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">Sanitary Hole Former count</h1><div class="sub">' + hfCountedText() + '</div>' +
      '<div class="hf-btns">' + (D.hf.canCount ? '<button class="btn btn-red" data-act="hfCount">Count now</button>' : '') +
      (D.hf.prevCol ? '<button class="btn btn-plain' + (chg ? ' on' : '') + '" data-act="hfChg">' + (chg ? 'Hide' : 'Show') + ' change since last count</button>' : '') +
      '<button class="btn btn-plain" data-act="hfReq">Request more</button><button class="btn btn-plain" data-act="hfPrint">🖨 Print</button></div>';
    h += '<div class="hf-sheet"><div class="hf-title">SANITARY MANHOLE HOLE FORMERS</div>';
    if (wide) h += '<div class="hf-cols">' + hfMhs().map(function (m) { return hfTable(m, chg); }).join('') + '</div>';
    else {
      if (hfMhs().indexOf(hfMh) < 0) hfMh = hfMhs()[0];
      h += '<div class="seg">' + hfMhs().map(function (m) { return '<button class="' + (m === hfMh ? 'on' : '') + '" data-act="hfMh" data-id="' + esc(m) + '">' + esc(m) + ' MH</button>'; }).join('') + '</div>' + hfTable(hfMh, chg);
    }
    h += '</div><div class="sub" style="margin-top:10px">Need more of a size? Tap Request more and Mark gets it on his order list.</div>';
    if (D.hf.past && D.hf.past.length > 1) h += '<h2>Past counts</h2><div class="card">' + D.hf.past.map(function (c) {
      return '<div class="row"><span class="main"><div class="title">' + esc(c.col) + '</div><div class="meta">' + full(c.date) + (c.by ? ' · ' + esc(c.by) : '') + ' · ' + esc(c.total) + ' in all' + (c.changed ? ' · ' + esc(c.changed) + ' sizes changed' : '') + '</div></span></div>';
    }).join('') + '</div>';
    return h;
  }
  // The count screen keeps what's typed on this phone until it's saved, so a call or a closed app loses nothing
  function hfDraftGet() {
    if (hfDraft) return hfDraft;
    try { hfDraft = JSON.parse(store('monarch_hfdraft') || 'null'); } catch (e) { hfDraft = null; }
    if (!hfDraft || hfDraft.col !== D.hf.col) hfDraft = { col: D.hf.col, vals: {}, ticked: {}, added: [] };
    return hfDraft;
  }
  function hfDraftSave() { try { localStorage.setItem('monarch_hfdraft', JSON.stringify(hfDraft)); } catch (e) { /* fine */ } }
  function hfVal(r) { var d = hfDraftGet(); return r.id in d.vals ? d.vals[r.id] : (r.qty === null ? 0 : r.qty); }
  function hfCountPage() {
    if (!hfOn()) return hfPage();
    var d = hfDraftGet(), all = D.hf.rows, done = all.filter(function (r) { return d.ticked[r.id]; }).length + d.added.length, n = all.length + d.added.length;
    if (hfMhs().indexOf(hfMh) < 0) hfMh = hfMhs()[0];
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">Count sanitary hole formers</h1><div class="sub">Sanitary manhole hole formers · ' + PLANTS[D.hf.plant] + '</div>' +
      '<div class="walk-card"><div class="walk-big">' + done + ' <span>of ' + n + ' sizes counted</span></div><div class="walk-bar"><i style="width:' + Math.round(done / Math.max(1, n) * 100) + '%"></i></div>' +
      '<div class="sub">Count what’s on the rack. Each box starts at the last count: use − / + or type the number, then tap ✓.</div></div>';
    h += '<div class="seg">' + hfMhs().map(function (m) {
      var rs = hfRows(m), k = rs.filter(function (r) { return d.ticked[r.id]; }).length + d.added.filter(function (a) { return a.mh === m; }).length, t = rs.length + d.added.filter(function (a) { return a.mh === m; }).length;
      return '<button class="' + (m === hfMh ? 'on' : '') + '" data-act="hfMh" data-id="' + esc(m) + '">' + esc(m) + ' MH <span class="hf-k">' + (k === t ? '✓' : k + '/' + t) + '</span></button>';
    }).join('') + '</div><div class="card">';
    h += hfRows(hfMh).map(function (r) {
      var v = hfVal(r), ok = !!d.ticked[r.id];
      return '<div class="row hf-crow' + (ok ? ' ok' : '') + '"><span class="main"><div class="hf-size">' + esc(r.size) + '</div><div class="meta">Last: ' + hfQty(r) + '</div></span>' +
        '<button class="hf-step" data-act="hfStep" data-id="' + esc(r.id) + '" data-d="-1" aria-label="One less">−</button>' +
        '<input class="hf-in" type="number" inputmode="numeric" min="0" data-hf="' + esc(r.id) + '" value="' + v + '" aria-label="' + esc(r.size) + ' count">' +
        '<button class="hf-step" data-act="hfStep" data-id="' + esc(r.id) + '" data-d="1" aria-label="One more">+</button>' +
        '<button class="hf-ok" data-act="hfTick" data-id="' + esc(r.id) + '" aria-label="Counted">✓</button></div>';
    }).join('') + d.added.filter(function (a) { return a.mh === hfMh; }).map(function (a, i) {
      return '<div class="row hf-crow ok"><span class="main"><div class="hf-size">' + esc(a.size) + ' <span class="pill green">New</span></div><div class="meta">' + a.qty + ' counted</div></span>' +
        '<button class="link" data-act="hfUnadd" data-id="' + d.added.indexOf(a) + '">Remove</button></div>';
    }).join('') + '</div><button class="link" data-act="hfAdd">+ Add a size to ' + esc(hfMh) + ' MH ›</button>';
    h += '<div class="stock-savebar"><button class="btn btn-red btn-block" data-act="hfSave">Save count' + (done < n ? ' (' + done + ' of ' + n + ' checked)' : '') + '</button></div>';
    return h;
  }
  function hfSaveCount() {
    var d = hfDraftGet(), left = D.hf.rows.filter(function (r) { return !d.ticked[r.id]; });
    var send = function () {
      var counts = D.hf.rows.map(function (r) { return { id: r.id, qty: hfVal(r) }; });
      showBusy('Saving the count…');
      return api('hfSave', { counts: counts, added: d.added }).then(function (r) {
        hideBusy(); hfDraft = null; try { localStorage.removeItem('monarch_hfdraft'); } catch (e) { /* fine */ }
        stack.pop(); if (!stack.length || stack[stack.length - 1].kind !== 'hf') stack.push({ kind: 'hf' }); render(); window.scrollTo(0, 0); toast('✓ ' + r.message);
      }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
    };
    if (!left.length) { send(); return; }
    openSheet('<h3>Save the count?</h3><div class="sub">' + left.length + ' size' + (left.length === 1 ? ' isn’t' : 's aren’t') + ' checked yet (' +
      left.slice(0, 6).map(function (r) { return esc(r.mh + ' ' + r.size); }).join(', ') + (left.length > 6 ? '…' : '') + '). They’ll be saved with the number in their box (the last count unless you changed it).</div>',
      function () { closeSheet(); send(); return null; }, { wait: true });
    $('#saveBtn').textContent = 'Save anyway';
  }
  function hfAddSize() {
    openSheet('<h3>Add a size to ' + esc(hfMh) + ' MH</h3><div class="sub">For a hole former that isn’t on the chart yet.</div>' +
      '<div class="field"><label>Size</label><input type="text" name="size" placeholder="Example: 15&quot; PAR"></div>' +
      '<div class="field"><label>How many are there?</label><input type="number" inputmode="numeric" min="0" name="qty" value="1"></div>',
      function (v) {
        if (!v.size) throw new Error('Type the size, like 15" PAR.');
        if (/^\d+(\.\d+)?$/.test(v.size)) v.size += '"';
        var d = hfDraftGet(), lower = v.size.toLowerCase();
        if (hfRows(hfMh).some(function (r) { return r.size.toLowerCase() === lower; }) || d.added.some(function (a) { return a.mh === hfMh && a.size.toLowerCase() === lower; })) throw new Error(v.size + ' is already on the ' + hfMh + ' MH list.');
        d.added.push({ mh: hfMh, size: v.size, qty: Math.max(0, Math.round(Number(v.qty) || 0)) }); hfDraftSave(); closeSheet(); render(); return null;
      }, { wait: true });
    $('#saveBtn').textContent = 'Add';
  }
  // One "Request more" button (Mark 12/16: a Request on every size was too much): pick the MH, then the size
  function hfRequest() {
    var mh = hfMhs().indexOf(hfMh) >= 0 ? hfMh : hfMhs()[0];
    var opts = function (m) { return '<option value="">Pick a size</option>' + hfRows(m).map(function (r) {
      return '<option value="' + esc(r.id) + '"' + (r.req ? ' disabled' : '') + '>' + esc(r.size) + ' (have ' + hfQty(r) + ')' + (r.req ? ', already ' + esc(r.req.toLowerCase()) : '') + '</option>'; }).join(''); };
    openSheet('<h3>Request more hole formers</h3><div class="sub">' + PLANTS[D.hf.plant] + ' · Mark gets it on his order list.</div>' +
      '<div class="field"><label>Manhole size</label><div class="seg" id="hfReqMh">' + hfMhs().map(function (m) {
        return '<button type="button" data-hfm="' + esc(m) + '" class="' + (m === mh ? 'on' : '') + '">' + esc(m) + ' MH</button>'; }).join('') + '</div></div>' +
      '<div class="field"><label>Hole size</label><select name="id" id="hfReqSize">' + opts(mh) + '</select></div>' +
      '<div class="field"><label>How many more?</label><input type="number" inputmode="numeric" min="1" name="qty" value="1"></div>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><input type="text" name="notes" placeholder="Example: needed for a job in February"></div>',
      function (v) {
        var r = D.hf.rows.find(function (x) { return x.id === v.id; });
        if (!r) throw new Error('Pick the hole size.');
        if (!(Number(v.qty) >= 1)) throw new Error('How many more?');
        return api('hfRequest', { id: r.id, qty: v.qty, notes: v.notes, have: r.qty });
      });
    $('#saveBtn').textContent = 'Send request';
    $('#hfReqMh').addEventListener('click', function (ev) {
      var bt = ev.target.closest('[data-hfm]'); if (!bt) return;
      mh = bt.dataset.hfm; $('#hfReqSize').innerHTML = opts(mh);
      $('#hfReqMh').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === bt); });
    });
  }
  function hfPrint() {
    var cols = hfMhs(), chg = hfChg && !!D.hf.prevCol;
    var tbl = function (m) {
      var rows = hfRows(m), tot = rows.reduce(function (s, r) { return s + (Number(r.qty) || 0); }, 0);
      return '<table><tr><th colspan="' + (chg ? 3 : 2) + '" class="cap">' + esc(m) + ' DIA. MH</th></tr><tr><th>Size</th><th>Qty</th>' + (chg ? '<th>Change</th>' : '') + '</tr>' +
        rows.map(function (r) { var c = hfChange(r); return '<tr><td>' + esc(r.size) + '</td><td class="q">' + hfQty(r) + '</td>' + (chg ? '<td class="q">' + (c ? (c > 0 ? '+' : '') + c : '') + '</td>' : '') + '</tr>'; }).join('') +
        '<tr class="tot"><td>Total</td><td class="q">' + tot + '</td>' + (chg ? '<td></td>' : '') + '</tr></table>';
    };
    var html = '<!doctype html><html><head><meta charset="utf-8"><title>Sanitary manhole hole formers</title><style>' +
      'body{font:13px Arial,sans-serif;margin:24px;color:#111}h1{text-align:center;font-size:20px;margin:0 0 4px}.sub{text-align:center;color:#555;margin-bottom:14px}' +
      '.cols{display:flex;gap:18px;justify-content:center;align-items:flex-start}table{border-collapse:collapse}th,td{border:1px solid #999;padding:3px 10px}' +
      'th.cap{background:#222;color:#fff}th{background:#eee}td.q{text-align:center;font-weight:bold}.tot td{font-weight:bold;border-top:2px solid #111}' +
      '@page{size:landscape;margin:12mm}</style></head><body><h1>SANITARY MANHOLE HOLE FORMERS</h1><div class="sub">' + hfCountedText() + '</div><div class="cols">' +
      cols.map(tbl).join('') + '</div><script>setTimeout(function(){window.print()},300)<\/script></body></html>';
    var w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to print.', true); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }
  function hfRowBtn() {
    return hfHere() ? '<button class="row" data-act="hfOpen"><span class="dot"></span><span class="main"><div class="title">Sanitary Hole Former count</div>' +
      '<div class="meta">Sanitary manhole hole formers · counted every January</div></span><span class="chev">›</span></button>' : '';
  }
  function hfGroup() { return hfHere() ? '<div class="group-h">Sanitary hole formers</div><div class="card">' + hfRowBtn() + '</div>' : ''; }
  function hfMiniBtn() { return hfHere() && !(D.sections && D.sections.maint) ? '<button class="mini-btn" data-act="hfOpen">📋 Sanitary hole formers</button>' : ''; }

  // ---- Count sheets (6.5, Mark 12/18-12/20): Matt's gasket + mesh roll count (monthly), the weekly mesh sheet count
  // (Matt or Jayden) and the Conseal mastic skids (drivers, forklift, Larry). Users "Counts" says who gets which list.
  // Count screen: each box starts at the last count, - / + or type, Save. Owners: buying history + Build order (emails Mark only).
  var cntDraft = {};
  function cntOn() { return !!(D && D.counts && D.counts.items); }
  function cntList(name) { return cntOn() ? D.counts.lists.find(function (l) { return l.name === name; }) : null; }
  function cntItems(name, pl) { return D.counts.items.filter(function (i) { return i.list === name && (!pl || i.plant === pl); }); }
  function cntListsHere() { return cntOn() ? D.counts.lists.filter(function (l) { return cntItems(l.name, plant).length; }) : []; }
  function cntFrac(q) { // 2.75 -> 2 ¾
    if (q === null || q === undefined || q === '') return '–';
    var w = Math.floor(q), f = Math.round((q - w) * 4), fr = ['', '¼', '½', '¾'][f] || '';
    return fr ? (w ? w + ' ' : '') + fr : String(w);
  }
  function cntQty(i) { return i.step < 1 ? cntFrac(i.qty) : (i.qty === null ? '–' : i.qty); }
  function cntLow(i) { return i.qty !== null && i.orderPoint !== null && i.qty <= i.orderPoint; }
  // 6.7 (Mark 12/20): an order already placed shows "On order" and is left out of the next order
  function cntNeed(i) { return cntLow(i) && !i.onOrder; }
  function cntOnOrder(i) { return i.onOrder ? '<span class="pill amber">On order ' + i.onOrder.q + (i.onOrder.d ? ' · ' + short(i.onOrder.d) : '') + '</span>' : ''; }
  function cntLast(name, pl) { // newest count on this list at this plant
    var best = null;
    cntItems(name, pl).forEach(function (i) { if (i.counted && (!best || i.counted > best.date)) best = { date: i.counted, by: i.by }; });
    return best;
  }
  function cntDue(l, pl) { // ymd the next count is due (blank = no schedule)
    if (!l.every) return '';
    var last = cntLast(l.name, pl);
    if (!last) return D.today;
    var p = last.date.split('-').map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    if (l.every === 'week') d.setUTCDate(d.getUTCDate() + 7); else d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString().slice(0, 10);
  }
  function cntDueCount() { return cntListsHere().filter(function (l) { var due = cntDue(l, plant); return due && days(D.today, due) <= 0; }).length; }
  function cntStatus(l, pl) {
    var last = cntLast(l.name, pl), due = cntDue(l, pl), n = due ? days(D.today, due) : null;
    var txt = (l.every === 'week' ? 'Weekly' : l.every === 'month' ? 'Monthly' : 'Update when it changes') +
      (last ? ' · ' + (l.every ? 'counted ' : 'updated ') + full(last.date) + (last.by ? ' by ' + esc(last.by) : '') : ' · not counted yet');
    var pill = n === null ? '' : n <= 0 ? '<span class="pill red">Count due</span>' : n <= 2 ? '<span class="pill amber">Due ' + (n === 1 ? 'tomorrow' : 'in ' + n + ' days') + '</span>' : '';
    return { txt: txt, pill: pill };
  }
  function cntChips(i) {
    return i.label ? i.label.split(/\s*·\s*/).map(function (c) { return '<span class="cnt-chip' + (/gauge/.test(c) ? ' ga' : '') + '">' + esc(c) + '</span>'; }).join('') : '';
  }
  // Who builds which orders: 6.9 says so per list (Settings Count order builders), older backends all or nothing
  function cntCanOrder(name) { var l = cntList(name); return !!(l && (l.canOrder === undefined ? D.counts.canOrder : l.canOrder)); }
  function cntOrderFreq(i) {
    var o = (i.orders || []).filter(function (x) { return x.q; }); if (!o.length) return 'No orders on file';
    var last = o[o.length - 1], since = o.filter(function (x) { return days(x.d, D.today) <= 3 * 365; });
    var txt = 'Last bought ' + monthYear(last.d) + ' (' + last.q + ')';
    if (since.length > 1) {
      var span = days(since[0].d, since[since.length - 1].d) / 30.4, every = Math.max(1, Math.round(span / (since.length - 1)));
      txt += ' · ' + since.length + '× in 3 yrs, about every ' + every + ' mo';
    } else if (since.length === 1) txt += ' · once in 3 yrs';
    return txt;
  }
  // Mark 12/20: keep stock low but fewer orders. From the last 3 years of buying: how long one order (a skid) lasts.
  // One skid gone in 6 months or less = suggest 2 skids (about a year or less on hand, one less order).
  var CNT_TWO_MONTHS = 6;
  function cntSkidMonths(i) {
    if (!i.orderQty || i.list === 'Mastic') return null;
    var got = (i.orders || []).filter(function (x) { return x.q && days(x.d, D.today) <= 1096; }).reduce(function (s, x) { return s + x.q; }, 0);
    return got ? i.orderQty / (got / 36) : null;
  }
  // Mark 12/20: group orders to save freight. Not low yet, but at this rate it reaches the order point within 2 months.
  var CNT_SOON_MONTHS = 2;
  function cntUsePerMonth(i) {
    var got = (i.orders || []).filter(function (x) { return x.q && days(x.d, D.today) <= 1096; }).reduce(function (s, x) { return s + x.q; }, 0);
    return got / 36;
  }
  function cntSoon(i) { // months until the order point, or null. Only when the same supplier already has something on this order.
    if (i.list === 'Mastic' || i.onOrder || i.qty === null || i.orderPoint === null || cntLow(i) || !i.orderQty) return null;
    var sup = (i.supplier || '').toLowerCase(), l = cntList(i.list);
    if (!cntItems(i.list).some(function (o) { return o.id !== i.id && (o.supplier || '').toLowerCase() === sup && cntOrderQty(o, l) > 0; })) return null;
    var u = cntUsePerMonth(i); if (!u) return null;
    var m = (i.qty - i.orderPoint) / u;
    return m <= CNT_SOON_MONTHS ? m : null;
  }
  function cntSoonText(m) { var w = Math.max(1, Math.round(m * 4.35)); return w < 8 ? 'about ' + w + ' week' + (w === 1 ? '' : 's') : 'about 2 months'; }
  function cntTwoTip(i) {
    var m = cntSkidMonths(i); if (m === null || m > CNT_TWO_MONTHS) return '';
    return 'One order of ' + i.orderQty + ' lasts about ' + Math.round(m) + ' mo; 2 (' + i.orderQty * 2 + ') ≈ ' + Math.round(m * 2) + ' mo, one less order';
  }
  function countsPage() {
    var ls = cntListsHere();
    var h = '<h1 class="detail-h">Counts</h1><div class="sub">' + PLANTS[plant] + (D.counts && D.counts.canOrder ? ' · tap a list to count it, see what was bought when, or build an order' : ' · tap a list to count it') + '</div>';
    if (!ls.length) return h + '<div class="empty">Nothing to count at ' + PLANTS[plant] + '.</div>';
    h += '<div class="card" style="margin-top:12px">' + ls.map(function (l) {
      var st = cntStatus(l, plant), its = cntItems(l.name, plant), low = its.filter(cntNeed).length;
      return '<button class="row" data-act="cntOpen" data-id="' + esc(l.name) + '"><span class="dot' + (st.pill.indexOf('red') > 0 ? ' red' : '') + '"></span><span class="main"><div class="title">' + esc(l.title) + ' ' + st.pill + '</div>' +
        '<div class="meta">' + its.length + ' item' + (its.length === 1 ? '' : 's') + ' · ' + st.txt + '</div></span>' +
        (low && cntCanOrder(l.name) ? '<span class="pill red">' + low + ' low</span>' : '') + '<span class="chev">›</span></button>';
    }).join('') + '</div>';
    return h;
  }
  function cntListPage(name) {
    var l = cntList(name);
    if (!l) return '<button class="back" data-act="back">‹ Back</button><div class="empty">That count isn’t on your list.</div>';
    var its = cntItems(name, plant), st = cntStatus(l, plant), own = cntCanOrder(name);
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">' + esc(l.title) + '</h1><div class="sub">' + PLANTS[plant] + ' · ' + st.txt + ' ' + st.pill + '</div>' +
      '<div class="hf-btns"><button class="btn btn-red" data-act="cntCount" data-id="' + esc(name) + '">' + (l.every ? 'Count now' : 'Update counts') + '</button>' +
      (own ? '<button class="btn btn-plain" data-act="cntOrder" data-id="' + esc(name) + '">Build order</button>' : '') + '</div>';
    if (!its.length) return h + '<div class="empty">Nothing on this list at ' + PLANTS[plant] + '.</div>';
    h += '<div class="card">' + its.map(function (i) {
      var prev = (i.hist || []).slice(1, 4).map(function (x) { return i.step < 1 ? cntFrac(x.q) : x.q; });
      var meta = [];
      if (prev.length) meta.push((l.every === 'week' ? 'Weeks before: ' : 'Before: ') + prev.join(' · '));
      if (own && i.orderPoint !== null) meta.push('order at ' + i.orderPoint + (i.orderQty ? ', order ' + i.orderQty : ''));
      if (own && (i.orders || []).length) meta.push(cntOrderFreq(i));
      if (own && cntTwoTip(i)) meta.push('<span class="cnt-tip">💡 Order 2 at a time</span>');
      if (own && cntSoon(i) !== null) meta.push('<span class="cnt-tip">🚚 Order point in ' + cntSoonText(cntSoon(i)) + '</span>');
      return '<button class="row cnt-row' + (cntNeed(i) ? ' low' : '') + '" data-act="cntItem" data-id="' + esc(i.id) + '"><span class="main"><div class="title">' + esc(i.item) + ' ' + cntChips(i) + (own ? ' ' + cntOnOrder(i) : '') + '</div>' +
        (meta.length ? '<div class="meta">' + meta.join(' · ') + '</div>' : '') + '</span>' +
        '<span class="cnt-q">' + cntQty(i) + (i.unit ? '<small>' + esc(i.unit) + '</small>' : '') + '</span><span class="chev">›</span></button>';
    }).join('') + '</div>';
    if (l.hint) h += '<div class="sub" style="margin-top:10px">' + esc(l.hint) + '</div>';
    return h;
  }
  function cntItemSheet(id) {
    var i = D.counts.items.find(function (x) { return x.id === id; }); if (!i) return;
    var own = cntCanOrder(i.list), h = '<h3>' + esc(i.item) + '</h3><div class="sub">' + cntChips(i) + ' ' + PLANTS[i.plant] + (i.onOrder && (own || D.counts.canReceive) ? ' ' + cntOnOrder(i) : '') + '</div>' +
      '<div class="cnt-big">' + cntQty(i) + ' <span>' + esc(i.unit || 'on hand') + '</span></div>';
    if (i.onOrder && D.counts.canReceive) h += '<button type="button" class="btn btn-outline btn-block" style="margin:8px 0" data-act="cntCame" data-id="' + esc(i.id) + '">It came in</button>'; // Mark 12/21
    if (own && cntTwoTip(i)) h += '<div class="cnt-tip">💡 ' + cntTwoTip(i) + '</div>';
    if (own) h += '<div class="sub">' + [i.orderPoint !== null ? 'Order point ' + i.orderPoint : '', i.orderQty ? 'Order qty ' + i.orderQty : '', i.clamps ? i.clamps + ' clamp' + (i.clamps === 1 ? '' : 's') + (i.clampNo ? ' ' + esc(i.clampNo) : '') : '', i.supplier ? esc(i.supplier) : ''].filter(Boolean).join(' · ') + '</div>';
    if (i.notes) h += '<div class="sub">' + esc(i.notes) + '</div>';
    h += '<h2>Last counts</h2>' + ((i.hist || []).length ? '<div class="card">' + i.hist.map(function (x) {
      return '<div class="row"><span class="main">' + full(x.d) + (x.by ? ' · ' + esc(x.by) : '') + '</span><b>' + (i.step < 1 ? cntFrac(x.q) : x.q) + '</b></div>'; }).join('') + '</div>' : '<div class="sub">Not counted in the app yet.</div>');
    if (own) {
      var o = (i.orders || []).slice().reverse(), yrs = {};
      o.forEach(function (x) { var y = x.d.slice(0, 4); (yrs[y] = yrs[y] || []).push(x); });
      h += '<h2>Bought</h2><div class="sub">' + cntOrderFreq(i) + '</div>' + (o.length ? '<div class="card cnt-buy">' + Object.keys(yrs).sort().reverse().map(function (y) {
        return '<div class="row"><span class="cnt-yr">' + y + '</span><span class="main">' + yrs[y].map(function (x) {
          return '<span class="cnt-ord">' + (x.note && /month only/.test(x.note) ? monthYear(x.d).slice(0, 3) : short(x.d)) + ': <b>' + x.q + '</b></span>'; }).join('') + '</span></div>';
      }).join('') + '</div>' : '');
    }
    openSheet(h, function () { closeSheet(); return null; }, { wait: true });
    $('#saveBtn').textContent = 'Done';
    var c = sheet.querySelector('[data-act=cancel]'); if (c) c.hidden = true;
  }
  // An order arrived: no waiting for the next count to clear "On order" (Mark 12/21)
  function cntCame(id) {
    var i = D.counts.items.find(function (x) { return x.id === id; }); if (!i || !i.onOrder) return;
    openSheet('<h3>' + esc(i.item) + ' came in</h3><div class="sub">' + i.onOrder.q + ' ordered' + (i.onOrder.d ? ' ' + short(i.onOrder.d) : '') + '. This takes off the “On order” tag.</div>' +
      '<div class="field"><label>How many on hand now? <span class="hint">(leave blank if you didn’t count)</span></label><input type="number" name="qty" inputmode="' + (i.step < 1 ? 'decimal' : 'numeric') + '" min="0" step="' + i.step + '"></div>' +
      '<div class="hint">The app shows ' + (i.qty === null ? 'no count yet' : cntQty(i)) + ' from the last count.</div>',
      function (v) { return api('cntReceived', { id: id, qty: v.qty }); });
    $('#saveBtn').textContent = 'Mark received';
  }
  // The count screen keeps what's typed on this phone until it's saved
  function cntKey(name) { return 'monarch_cnt_' + name + '_' + plant; }
  function cntDraftGet(name) {
    var k = cntKey(name);
    if (!cntDraft[k]) { try { cntDraft[k] = JSON.parse(store(k) || 'null'); } catch (e) { cntDraft[k] = null; } }
    if (!cntDraft[k]) cntDraft[k] = { vals: {} };
    return cntDraft[k];
  }
  function cntDraftSave(name) { try { localStorage.setItem(cntKey(name), JSON.stringify(cntDraftGet(name))); } catch (e) { /* fine */ } }
  function cntVal(name, i) { var d = cntDraftGet(name); return i.id in d.vals ? d.vals[i.id] : i.qty; }
  function cntCountPage(name) {
    var l = cntList(name); if (!l) return cntListPage(name);
    var its = cntItems(name, plant), d = cntDraftGet(name), changed = its.filter(function (i) { return i.id in d.vals && d.vals[i.id] !== i.qty; }).length;
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">' + (l.every ? 'Count: ' : 'Update: ') + esc(l.title) + '</h1>' +
      '<div class="sub">' + PLANTS[plant] + ' · each box starts at the last count. Use − / + or type the number.' + (l.hint ? ' ' + esc(l.hint) : '') + '</div><div class="card" style="margin-top:12px">';
    h += its.map(function (i) {
      var v = cntVal(name, i), ch = i.id in d.vals && d.vals[i.id] !== i.qty, prev = (i.hist || []).slice(0, 3);
      return '<div class="row hf-crow cnt-crow' + (ch ? ' ok' : '') + '"><span class="main"><div class="hf-size">' + esc(i.item) + '</div>' +
        (i.label ? '<div>' + cntChips(i) + '</div>' : '') +
        '<div class="meta">' + (prev.length ? (l.every === 'week' ? 'Last weeks: ' : 'Last: ') + prev.map(function (x) { return i.step < 1 ? cntFrac(x.q) : x.q; }).join(' · ') : i.qty !== null ? 'Now: ' + cntQty(i) : 'Not counted yet') + (i.unit && (prev.length || i.qty !== null) ? ' ' + esc(i.unit) : '') + '</div></span>' +
        '<button class="hf-step" data-act="cntStep" data-id="' + esc(i.id) + '" data-d="-1" aria-label="Less">−</button>' +
        '<input class="hf-in' + (i.step < 1 ? ' frac' : '') + '" type="number" inputmode="' + (i.step < 1 ? 'decimal' : 'numeric') + '" min="0" step="' + i.step + '" data-cnt="' + esc(i.id) + '" data-list="' + esc(name) + '" value="' + (v === null || v === undefined ? '' : v) + '" placeholder="?" aria-label="' + esc(i.item) + ' count">' +
        '<button class="hf-step" data-act="cntStep" data-id="' + esc(i.id) + '" data-d="1" aria-label="More">+</button>' +
        (i.step < 1 ? '<span class="cnt-fr" data-fr="' + esc(i.id) + '">' + cntFrac(v) + '<small>skids</small></span>' : '') + '</div>';
    }).join('') + '</div>';
    h += '<div class="stock-savebar"><button class="btn btn-red btn-block" data-act="cntSave" data-id="' + esc(name) + '">Save' + (changed ? ' (' + changed + ' changed)' : '') + '</button></div>';
    return h;
  }
  function cntSaveCount(name) {
    var its = cntItems(name, plant), d = cntDraftGet(name), l = cntList(name);
    var counts = its.map(function (i) { var v = cntVal(name, i); return v === null || v === undefined || v === '' ? null : { id: i.id, qty: v }; }).filter(Boolean);
    if (!l.every) counts = counts.filter(function (c) { return c.id in d.vals; }); // mastic: just what was changed
    var blank = its.length - its.filter(function (i) { var v = cntVal(name, i); return v !== null && v !== undefined && v !== ''; }).length;
    var send = function () {
      if (!counts.length) { toast('Nothing changed.', true); return; }
      showBusy('Saving…');
      api('cntSave', { list: name, plant: plant, counts: counts }).then(function (r) {
        hideBusy(); delete cntDraft[cntKey(name)]; try { localStorage.removeItem(cntKey(name)); } catch (e) { /* fine */ }
        stack.pop(); render(); window.scrollTo(0, 0); toast('✓ ' + r.message);
      }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
    };
    if (l.every && blank) {
      openSheet('<h3>Save the count?</h3><div class="sub">' + blank + ' line' + (blank === 1 ? ' is' : 's are') + ' blank and won’t be saved.</div>', function () { closeSheet(); send(); return null; }, { wait: true });
      $('#saveBtn').textContent = 'Save anyway'; return;
    }
    send();
  }
  // Owners: build an order (mastic counts up to a truckload). Emailed to Mark (orders Shane builds: to Shane, Mark cc’d), then logged as ordered.
  var cntOrd = {};
  function cntMailWho() { return esc(D.counts.orderTo || 'Count order email not set') + (D.counts.orderCc ? ', copy to Mark' : ''); }
  function cntOrderQty(i, l) { if (i.id in cntOrd) return cntOrd[i.id]; return i.orderQty && !i.onOrder && (l.prefill === 'all' || cntLow(i)) ? i.orderQty : 0; }
  function cntOrderPage(name) {
    var l = cntList(name); if (!l || !cntCanOrder(name)) return cntListPage(name);
    var its = cntItems(name), tot = its.reduce(function (s, i) { return s + cntOrderQty(i, l); }, 0), tk = D.counts.truckSkids;
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">' + esc(l.title) + ' order</h1>' +
      '<div class="sub">' + (l.truck ? 'Fill a truck. ' : 'Starts with the order qty for everything at or below its order point that isn’t already on order. 🚚 = getting close: add it now to save freight. ') + 'It’s emailed to you' + (D.counts.orderCc ? '' : ' only') + ' (' + cntMailWho() + '), ready to copy to the supplier.</div>';
    if (l.truck) h += '<div class="walk-card cnt-truck' + (tot === tk ? ' full' : tot > tk ? ' over' : '') + '"><div class="walk-big">' + tot + ' <span>of ' + tk + ' skids</span></div><div class="walk-bar"><i style="width:' + Math.min(100, Math.round(tot / tk * 100)) + '%"></i></div>' +
      (D.counts.winter ? '<div class="sub">Winter: 1 1/4" and 1 1/2" go out as CS-202.</div>' : '') + '</div>';
    h += '<div class="card" style="margin-top:12px">' + its.map(function (i) {
      var q = cntOrderQty(i, l);
      return '<div class="row hf-crow' + (q ? ' ok' : '') + '"><span class="main"><div class="hf-size">' + esc(i.item) + (l.truck ? ' <span class="cnt-chip">' + i.plant + '</span>' : '') + '</div>' +
        (/^Mesh/.test(i.list) && i.label ? '<div>' + cntChips(i) + '</div>' : '') +
        '<div class="meta">Have ' + cntQty(i) + (cntNeed(i) ? ' <span class="pill red">low</span>' : '') + (i.onOrder ? ' ' + cntOnOrder(i) : '') + ' · ' + cntOrderFreq(i) + '</div>' +
        (cntSoon(i) !== null ? '<div class="cnt-tip">🚚 Hits the order point in ' + cntSoonText(cntSoon(i)) + ': add it to save freight' + (!q ? ' <button class="link" data-act="cntAdd" data-id="' + esc(i.id) + '">Add ' + i.orderQty + '</button>' : '') + '</div>' : '') +
        (cntTwoTip(i) ? '<div class="cnt-tip">💡 ' + cntTwoTip(i) + (q && q < i.orderQty * 2 ? ' <button class="link" data-act="cntTwo" data-id="' + esc(i.id) + '">Make it ' + i.orderQty * 2 + '</button>' : '') + '</div>' : '') + '</span>' +
        '<button class="hf-step" data-act="cntOq" data-id="' + esc(i.id) + '" data-d="-1" aria-label="Less">−</button>' +
        '<input class="hf-in" type="number" inputmode="numeric" min="0" data-cntoq="' + esc(i.id) + '" value="' + q + '" aria-label="' + esc(i.item) + ' to order">' +
        '<button class="hf-step" data-act="cntOq" data-id="' + esc(i.id) + '" data-d="1" aria-label="More">+</button></div>';
    }).join('') + '</div>';
    var lines = its.filter(function (i) { return cntOrderQty(i, l) > 0; }).map(function (i) { return cntOrderQty(i, l) + ' - ' + i.orderAs; });
    h += '<h2>Email you’ll get</h2><pre class="cnt-mail">Good Afternoon,\nI would like to place an order for the following items:\n' + esc(lines.join('\n') || '(nothing yet)') + '\n\n' + (l.truck ? 'Let me know when we can pick this up.' : 'Thank you.') + '</pre>';
    h += '<div class="stock-savebar"><button class="btn btn-red btn-block" data-act="cntSend" data-id="' + esc(name) + '"' + (lines.length ? '' : ' disabled') + '>Email me this order' + (l.truck ? ' (' + tot + ' skids)' : '') + '</button></div>';
    return h;
  }
  function cntSendOrder(name) {
    var l = cntList(name), its = cntItems(name);
    var lines = its.map(function (i) { return { id: i.id, qty: cntOrderQty(i, l) }; }).filter(function (x) { return x.qty > 0; });
    var tot = lines.reduce(function (s, x) { return s + x.qty; }, 0);
    openSheet('<h3>Email you this order?</h3><div class="sub">' + (l.truck && tot !== D.counts.truckSkids ? '<b>' + tot + ' skids, not ' + D.counts.truckSkids + '.</b> ' : '') +
      'It goes to ' + (D.counts.orderCc ? cntMailWho() : esc(D.counts.orderTo) + ' only') + ' and is logged as ordered today.</div>', function () {
      closeSheet(); showBusy('Sending…');
      api('cntOrder', { list: name, lines: lines }).then(function (r) {
        hideBusy(); cntOrd = {}; stack.pop(); render(); window.scrollTo(0, 0); toast('✓ ' + r.message);
      }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
      return null;
    }, { wait: true });
    $('#saveBtn').textContent = 'Email it';
  }

  function equipRow(e) {
    var st = equipStatus(e.id);
    var meta = (isHoist(e) ? [e.position, e.model] : [e.position, e.location, e.model]).filter(Boolean).join(' · ');
    var logged = relOn(e.plant) ? (relDoneSet()[e.id] ? 1 : -1) : 0;
    return '<button class="row" data-act="openEquip" data-id="' + esc(e.id) + '"><span class="dot ' + (logged ? (logged > 0 ? 'green' : '') : st) + '"></span><span class="main">' +
      '<div class="title">' + esc(label(e)) + (logged > 0 ? ' <span class="logged">\u2713 Logged</span>' : '') + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</span><span class="chev">›</span></button>';
  }

  function thumbUrl(link) {
    var m = String(link || '').match(/\/d\/([^/]+)/) || String(link || '').match(/[?&]id=([^&]+)/);
    return m ? 'https://drive.google.com/thumbnail?id=' + m[1] + '&sz=w800' : '';
  }
  // A Photo cell can hold several Drive links, one per line.
  function photoLinks(field) { return String(field || '').split(/\s+/).filter(function (l) { return thumbUrl(l); }); }
  function photoThumbs(links) {
    if (typeof links === 'string') links = photoLinks(links);
    if (!links.length) return '';
    var g = esc(links.join(' '));
    return '<div class="thumbs">' + links.map(function (l, i) {
      return '<button type="button" class="thumb-btn" data-act="viewPhoto" data-gallery="' + g + '" data-i="' + i + '"><img class="thumb" loading="lazy" src="' +
        esc(thumbUrl(l)) + '" alt="Photo ' + (i + 1) + '"></button>';
    }).join('') + '</div>';
  }
  function photoThumb(field) { return photoThumbs(field); }

  function histRow(r, showEquip) {
    return '<div class="row"><div class="tdate">' + full(r.date) + '</div><div class="main">' +
      '<div class="title" style="font-weight:600">' + esc(r.type) + (showEquip ? ' · ' + esc(equipName(r.equip)) : '') + '</div>' +
      '<div class="meta" style="color:var(--ink)">' + linkify(r.details) + '</div>' +
      '<div class="meta">' + esc(r.by || '') + (r.issue ? ' · ' + esc(r.issue) : '') + '</div>' + photoThumb(r.photo) + '</div></div>';
  }

  // Documents on a machine page. A title like "ACT (Wiggert) > Electrical diagram" goes in a collapsible group named before the ">".
  // Files listed in drawings.js (files: [{title, href}]) are shown the same way.
  function docRow(d) {
    return '<a class="row" style="text-decoration:none;color:inherit" href="' + esc(d.link) + '" target="_blank" rel="noopener"><span class="main"><div class="title">' +
      esc(d.title) + '</div>' + (d.added ? '<div class="meta">Added ' + full(d.added) + ' ' + esc(d.by || '') + '</div>' : '') + '</span><span class="chev">↗</span></a>';
  }
  function docsSection(id) {
    var docs = D.docs.filter(function (d) { return d.equip === id; }).map(function (d) {
      var m = String(d.title || '').split(/\s*>\s*/); return { group: m.length > 1 ? m[0] : '', title: m.length > 1 ? m.slice(1).join(' > ') : d.title, link: d.link, added: d.added, by: d.by };
    });
    ((window.DRAWINGS_FILES || {})[id] || []).forEach(function (f) { docs.push({ group: f.group || '', title: f.title, link: f.href }); });
    if (!docs.length) return '';
    var plain = docs.filter(function (d) { return !d.group; }), groups = {}, order = [];
    docs.forEach(function (d) { if (d.group) { if (!groups[d.group]) { groups[d.group] = []; order.push(d.group); } groups[d.group].push(d); } });
    var h = '<h2>Documents</h2>';
    if (plain.length) h += '<div class="card">' + plain.map(docRow).join('') + '</div>';
    order.forEach(function (g) {
      h += '<details class="doc-group"><summary>' + esc(g) + ' <span class="count">' + groups[g].length + '</span></summary><div class="card">' + groups[g].map(docRow).join('') + '</div></details>';
    });
    return h;
  }
  // Drawings with part numbers (drawings.js). Tap a picture to open it full screen and pinch to zoom.
  function drawingsSection(id) {
    var ds = (window.DRAWINGS || {})[id]; if (!ds || !ds.length) return '';
    var gallery = ds.map(function (d) { return d.img; }).join(' ');
    return '<h2>Drawings <span class="count">' + ds.length + '</span></h2>' + ds.map(function (d, i) {
      return '<div class="card draw"><button type="button" class="draw-img" data-act="viewPhoto" data-gallery="' + esc(gallery) + '" data-i="' + i + '" aria-label="Open ' + esc(d.title) + ' full screen">' +
        '<img src="' + esc(d.img) + '" alt="' + esc(d.title) + '" loading="lazy"><span class="draw-zoom">Tap to zoom</span></button>' +
        '<div class="draw-body"><div class="title">' + esc(d.title) + '</div><div class="meta">' + esc(d.sub || '') + '</div>' +
        '<details class="draw-parts"><summary>Part numbers (' + d.parts.length + ')</summary><div class="plist">' +
        d.parts.map(function (p) { return '<div class="prow"><span class="pn">' + esc(p[0]) + '</span><span class="pd">' + esc(p[1]) + '</span><span class="pc">' + esc(p[2]) + '</span><span class="pq">' + (String(p[3]) ? 'x' + esc(String(p[3]).replace(/^x/, '')) : '') + '</span></div>'; }).join('') +
        '</div></details></div></div>';
    }).join('');
  }
  // ---- Paddle changes (Mark 12/7): every swap is logged per position, so we can see how long each one really lasts.
  function wearCfg(id) { return D.wearLog && (window.WEAR || {})[id] || null; }
  function wearAge(d) { return d < 14 ? d + (d === 1 ? ' day' : ' days') : d < 91 ? Math.round(d / 7) + ' wks' : Math.round(d / 30.4) + ' mo'; }
  function wearHours(d, cfg) { return Math.round(d / 7 * (cfg.hoursPerWeek || 0) / 10) * 10; }
  function wearStats(id) {
    var cfg = wearCfg(id), rows = (D.wear || []).filter(function (r) { return r.equip === id; });
    var yearAgo = addDaysYmd(D.today, -365), pooled = [];
    var spots = cfg.spots.map(function (sp) {
      var mine = rows.filter(function (r) { return String(r.pos) === sp.pos; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var gaps = [];
      for (var i = 1; i < mine.length; i++) { var g = days(mine[i - 1].date, mine[i].date); if (g > 0) gaps.push(g); }
      if (!sp.count) pooled = pooled.concat(gaps);
      var n12 = mine.filter(function (r) { return r.date >= yearAgo; }).reduce(function (a, r) { return a + (Number(r.qty) || 1); }, 0);
      var last = mine.length ? mine[mine.length - 1] : null;
      return { sp: sp, n: mine.length, last: last, age: last ? days(last.date, D.today) : null, n12: n12,
               avg: gaps.length ? Math.round(gaps.reduce(function (a, b) { return a + b; }, 0) / gaps.length) : null };
    });
    var avg = pooled.length ? Math.round(pooled.reduce(function (a, b) { return a + b; }, 0) / pooled.length) : null;
    return { cfg: cfg, rows: rows, spots: spots, avg: avg, gaps: pooled.length };
  }
  function addDaysYmd(s, n) { var d = new Date(utc(s) + n * 864e5); return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2); }
  function wearSection(id) {
    var cfg = wearCfg(id); if (!cfg) return '';
    var st = wearStats(id), h = '<h2>Paddle changes</h2>';
    var single = st.spots.filter(function (x) { return !x.sp.count; }), counted = st.spots.filter(function (x) { return x.sp.count; });
    var n12 = single.reduce(function (a, x) { return a + x.n12; }, 0), first = st.rows.reduce(function (a, r) { return !a || r.date < a ? r.date : a; }, '');
    var sum;
    if (!st.rows.length) sum = 'Nothing logged yet. Tap <b>Log paddle change</b> every time one is swapped, even just one. Once a spot has been changed twice, the app shows how long it lasts.';
    else {
      sum = '<b>' + n12 + '</b> paddle' + (n12 === 1 ? '' : 's') + ' and scrapers changed in the last 12 months' +
        counted.map(function (x) { return x.n12 ? ', plus ' + x.n12 + ' ' + esc(x.sp.name.toLowerCase()) : ''; }).join('') + '.';
      sum += st.avg !== null ? ' On average one lasts <b>' + wearAge(st.avg) + '</b>' + (cfg.hoursPerWeek ? ' (about ' + wearHours(st.avg, cfg) + ' mixer hours)' : '') + '.'
        : ' How long they last shows once a spot has been changed twice.';
      if (first > addDaysYmd(D.today, -365)) sum += ' <span class="sub">Logging since ' + full(first) + '.</span>';
    }
    h += '<div class="card"><div class="row"><div class="main"><div class="meta" style="color:var(--ink)">' + sum + '</div></div></div>' +
      st.spots.map(function (x) {
        var sp = x.sp, warn = !sp.count && x.avg !== null && x.age !== null && x.age >= x.avg;
        var meta = !x.last ? 'Not logged yet' : sp.count ? 'Last ' + full(x.last.date) + ' · ' + x.n12 + ' in the last 12 months'
          : 'Changed ' + full(x.last.date) + ' (' + (x.age === 0 ? 'today' : wearAge(x.age) + ' ago') + ')';
        var right = sp.count ? '<span class="pill">' + sp.count + ' on mixer</span>' : x.avg !== null ? '<span class="pill' + (warn ? ' amber' : '') + '">lasts ~' + wearAge(x.avg) + '</span>'
          : x.n ? '<span class="pill">' + x.n + 'x</span>' : '';
        return '<div class="row' + (warn ? ' soon' : '') + '"><div class="wpos">' + esc(sp.pos) + '</div><div class="main"><div class="title">' + esc(sp.name) +
          '</div><div class="meta">' + meta + (warn ? ' · <span class="when soon">older than average</span>' : '') + '</div></div>' + right + '</div>';
      }).join('') + '</div>';
    h += '<button class="btn btn-red btn-block" style="margin-top:10px" data-act="logWear" data-equip="' + esc(id) + '">+ Log paddle change</button>';
    return h;
  }
  function formWear(id) {
    var cfg = wearCfg(id), e = equipById(id); if (!cfg || !e) return;
    var single = cfg.spots.filter(function (sp) { return !sp.count; }), counted = cfg.spots.filter(function (sp) { return sp.count; });
    openSheet('<h3>Log paddle change</h3><div class="sub">' + esc(label(e)) + ' · ' + PLANTS[e.plant] + '</div>' +
      (cfg.img ? '<button type="button" class="wear-img" data-act="viewPhoto" data-gallery="' + esc(cfg.img + (cfg.detail ? ' ' + cfg.detail : '')) + '" data-i="0"><img src="' + esc(cfg.img) +
        '" alt="Paddle positions"><span class="draw-zoom">Tap to zoom: numbers are the positions</span></button>' +
        (cfg.detail ? '<button type="button" class="link wear-detail" data-act="viewPhoto" data-gallery="' + esc(cfg.img + ' ' + cfg.detail) + '" data-i="1">Show the maker&#39;s full drawings ›</button>' : '') : '') +
      '<div class="field"><label>Which ones were changed? <button type="button" class="link" style="padding:0 4px" data-act="wearAll">All</button></label><div class="wear-pick">' +
      single.map(function (sp) {
        return '<label class="wchip"><input type="checkbox" data-pos="' + esc(sp.pos) + '"><b>' + esc(sp.pos) + '</b><span>' + esc(sp.name) + '</span></label>';
      }).join('') + '</div></div>' +
      counted.map(function (sp, i) {
        return '<div class="field"><label>' + esc(sp.name) + ' (#' + esc(sp.pos) + '): how many? <span class="hint">(' + sp.count + ' on the mixer)</span></label>' +
          '<input type="number" inputmode="numeric" min="0" max="' + sp.count + '" name="wc' + i + '" value="0"></div>';
      }).join('') +
      '<div class="field"><label>When</label><input type="date" name="date" value="' + D.today + '" max="' + D.today + '"></div>' +
      '<label class="consent"><input type="checkbox" id="wearSpares" checked> <span>Took them from our spare parts (subtract from the count)</span></label>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><input type="text" name="note" placeholder="Example: worn down to the bolts"></div>',
      function (v) {
        var items = Array.prototype.map.call(sheet.querySelectorAll('.wear-pick input:checked'), function (b) {
          var sp = single.find(function (x) { return x.pos === b.dataset.pos; }); return { pos: sp.pos, part: sp.name, partNo: sp.part, qty: 1 };
        });
        counted.forEach(function (sp, i) {
          var n = Math.round(Number(v['wc' + i]) || 0);
          if (n < 0 || n > sp.count) throw new Error(sp.name + ': ' + sp.count + ' at most.');
          if (n) items.push({ pos: sp.pos, part: sp.name, partNo: sp.part, qty: n });
        });
        if (!items.length) throw new Error('Tap which ones were changed.');
        return api('logWear', { equip: id, date: v.date, note: v.note, fromSpares: $('#wearSpares').checked, items: items });
      });
  }
  function equipPage(id) {
    var e = equipById(id);
    if (!e) { stack.pop(); return tab === 'home' ? homePage() : tab === 'equipment' ? equipmentPage() : todoPage(); }
    var h = D.user.qrEquip ? '' : '<button class="back" data-act="back">‹ Back</button>';
    var fm = isForm(e);
    h += '<h1 class="detail-h">' + esc(fm ? 'Form ' + e.num : label(e)) + '</h1><div class="sub">' + PLANTS[e.plant] + ' · ' + esc(fm ? e.form : e.type || '') + '</div>';
    if (D.user.contractor) return h + contractorEquip(e);
    if (fm && formOut(e)) h += '<div class="oos"><div>⛔ <b>Out of service.</b> Don’t use this form until it’s fixed.</div>' +
      '<button class="btn btn-green" data-act="formIn" data-equip="' + esc(e.id) + '">✓ Back in service</button></div>';
    if (fm && e.needsLabel) h += '<div class="assigned-note">No label on this form yet. Mark it <b>' + esc(e.num) + '</b> so everyone can find it' +
      (D.user.owner ? ', then tap Edit form and check “marked on the form”.' : '.') + '</div>';
    var facts = (fm ? [['Category', e.cat], ['Form', e.form], ['Form #', e.num]] : [['Position', e.position], ['Location', e.location], ['Make / model', e.model], ['Serial', e.serial], ['Purchased', boughtText(e.bought)], ['Problems go to', e.alertTo]]).filter(function (f) { return f[1]; });
    if (facts.length) h += '<dl class="facts">' + facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>';
    if (e.notes) h += '<div class="notes clamp" data-act="unclamp">' + linkify(e.notes) + '</div>';
    h += scanPanel(e);
    h += '<div class="btn-row" style="margin-top:14px"><button class="btn btn-outline" data-act="report" data-equip="' + esc(e.id) + '">⚠ Report problem</button>' +
      '<button class="btn btn-plain" data-act="note" data-equip="' + esc(e.id) + '">+ Note / photo</button></div>';
    h += '<div class="btn-row" style="margin-top:8px"><button class="btn btn-plain" data-act="addTask" data-equip="' + esc(e.id) + '">+ Recurring task</button>' +
      '<button class="btn btn-plain" data-act="addDoc" data-equip="' + esc(e.id) + '">+ Document</button></div>';
    var linkRow = []; // Mark 12/10: separate buttons, not two links that run together on one line
    if (isHoist(e)) linkRow.push('<button class="btn btn-plain" data-act="move" data-equip="' + esc(e.id) + '">Hoist moved? Change position</button>');
    // Mark 11/30: three separate buttons, not links that run together
    if (fm && !formOut(e)) h += '<div class="btn-row" style="margin-top:8px"><button class="btn btn-outline" data-act="formOut" data-equip="' + esc(e.id) + '">⛔ Mark out of service</button></div>';
    if (fm && D.user.owner) h += '<div class="btn-row" style="margin-top:8px"><button class="btn btn-plain" data-act="editForm" data-equip="' + esc(e.id) + '">✎ Edit form</button>' +
      '<button class="btn btn-plain" data-act="copyForm" data-equip="' + esc(e.id) + '">⧉ Duplicate form</button></div>';
    else if (fm) { /* staff: no edit */ }
    else if (D.user.owner) linkRow.push('<button class="btn btn-plain" data-act="editEquip" data-equip="' + esc(e.id) + '">Edit details</button>');
    if (linkRow.length) h += '<div class="btn-row" style="margin-top:8px">' + linkRow.join('') + '</div>';
    if (fm) {
      var sibs = formsHere().filter(function (x) { return x.form === e.form && x.cat === e.cat && x.id !== e.id; }).sort(byNum);
      if (sibs.length) h += '<h2>Other copies <span class="count">' + sibs.length + '</span></h2><div class="chips wrap">' + sibs.map(function (x) {
        return '<button class="chip' + (equipStatus(x.id) === 'red' ? ' bad' : '') + '" data-act="openEquip" data-id="' + esc(x.id) + '">' + esc(x.num) + '</button>'; }).join('') + '</div>';
    }

    var iss = D.issues.filter(function (x) { return x.equip === id; });
    var open = iss.filter(function (x) { return x.status !== 'Closed'; });
    if (open.length) h += '<h2 class="red">Open problems</h2><div class="card">' + open.map(issueRow).join('') + '</div>';
    var ts = D.tasks.filter(function (t) { return t.equip === id; }).sort(function (a, b) { return taskState(a).n - taskState(b).n; });
    h += '<h2>Recurring tasks <span class="count">' + ts.length + '</span></h2>';
    h += ts.length ? '<div class="card">' + ts.map(function (t) { return taskRow(t, false); }).join('') + '</div>' : '<div class="sub">None yet.</div>';
    h += wearSection(id);
    if (D.parts && !fm) {
      var sp = partsHere().filter(function (p) { return p.equip === id; }).sort(byItem);
      h += '<h2>Spare parts <span class="count">' + sp.length + '</span></h2>';
      h += sp.length ? '<div class="card">' + sp.map(partRow).join('') + '</div>' : '<div class="sub">None listed yet.</div>';
      h += '<button class="link" data-act="addPart" data-equip="' + esc(id) + '">+ Add a spare part for this machine ›</button>';
    }
    h += docsSection(id);
    h += drawingsSection(id);
    var hist = D.history.filter(function (r) { return r.equip === id; }).slice().reverse();
    h += '<h2>History <span class="count">' + hist.length + '</span></h2>';
    h += hist.length ? '<div class="card timeline">' + hist.slice(0, 100).map(function (r) { return histRow(r, false); }).join('') + '</div>' : '<div class="sub">Nothing logged yet.</div>';
    return h;
  }

  // ---- Problems
  // What Reliance sees on a hoist: details, a big "Log service" button, documents and history. Nothing they can change.
  function contractorEquip(e) {
    var h = '';
    var facts = [['Position', e.position], ['Location', e.location], ['Make / model', e.model], ['Serial', e.serial], ['Purchased', boughtText(e.bought)]].filter(function (f) { return f[1]; });
    if (facts.length) h += '<dl class="facts">' + facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>';
    var open = D.issues.filter(function (x) { return x.equip === e.id && x.status !== 'Closed'; });
    if (open.length) h += '<h2 class="red">Open problems</h2><div class="card">' + open.map(function (x) {
      var age = isYmd(x.reported) ? days(x.reported, D.today) : 0, ph = String(x.photo || '').split(/\s+/).filter(Boolean)[0];
      return '<div class="row"><span class="dot red"></span><span class="main"><div class="title">' + esc(x.problem) + '</div><div class="meta">Reported ' +
        (age === 0 ? 'today' : age + (age === 1 ? ' day' : ' days') + ' ago') + (ph ? ' · <a href="' + esc(ph) + '" target="_blank" rel="noopener">Photo</a>' : '') + '</div></span></div>';
    }).join('') + '</div>';
    if (relOn(e.plant)) h += (relDoneSet()[e.id] ? '<div class="logged-box">\u2713 Logged in this inspection round</div>' : '') + relBars(e.plant);
    h += '<button class="btn btn-red btn-block big-report" style="margin-top:14px" data-act="service" data-equip="' + esc(e.id) + '">+ Log service on this hoist</button>';
    var docs = D.docs.filter(function (d) { return d.equip === e.id; });
    if (docs.length) h += '<h2>Documents</h2><div class="card">' + docs.map(function (d) {
      return '<a class="row" style="text-decoration:none;color:inherit" href="' + esc(d.link) + '" target="_blank" rel="noopener"><span class="main"><div class="title">' +
        esc(d.title) + '</div></span><span class="chev">↗</span></a>';
    }).join('') + '</div>';
    var hist = D.history.filter(function (r) { return r.equip === e.id; }).slice().reverse();
    h += '<h2>Service history <span class="count">' + hist.length + '</span></h2>';
    h += hist.length ? '<div class="card timeline">' + hist.slice(0, 100).map(function (r) { return histRow(r, false); }).join('') + '</div>' : '<div class="sub">Nothing logged yet.</div>';
    h += '<div class="sub" style="margin-top:18px">Monarch Concrete Products · hoist records</div>';
    return h;
  }
  function formService(equip) {
    var who = store('monarch_tech') || '';
    openSheet('<h3>Log service</h3><div class="sub">' + esc(equipName(equip)) + ' \u00b7 ' + PLANTS[equipById(equip).plant] + '</div>' +
      '<div class="field"><label>Your name</label><input type="text" name="by" value="' + esc(who) + '" autocomplete="name"></div>' +
      '<div class="field"><label>Type of visit</label><select name="visit">' + VISIT_TYPES.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>Date</label><input type="date" name="date" value="' + D.today + '" max="' + D.today + '"></div>' +
      '<div class="field"><label>What was done? <span class="hint">(optional on an inspection with no issues)</span></label><textarea name="text" placeholder="Example: Semi-annual inspection, adjusted brake, all OK"></textarea></div>' +
      '<div class="field"><label>Parts replaced <span class="hint">(optional)</span></label><input type="text" name="parts" placeholder="Example: pendant, wire rope"></div>' +
      (careHoist(equip) ? '<label class="chk"><input type="checkbox" name="care"> Also oiled the cable guides and blew out the rectifier <span class="hint">(a semi-annual inspection already includes this)</span></label>' : '') +
      '<label class="chk"><input type="checkbox" name="attention"> Needs attention: Monarch should look at this</label>' +
      photoField(), function (v) {
        if (!v.by) throw new Error('Type your name.');
        if (!v.text && !/inspection/i.test(v.visit || '')) throw new Error('Say what was done.'); // 5.7: optional on an inspection (Mark 12/14)
        store('monarch_tech', v.by);
        return api('addNote', { equip: equip, by: v.by, date: v.date, text: v.text, parts: v.parts, visit: v.visit, care: !!v.care, attention: !!v.attention, photo: pendingPhotos[0], photos: pendingPhotos });
      });
  }

  // First open: ask for a cell number and consent to texts (Mark 11/28). "Not now" asks again next time the app opens.
  var phoneAsked = false;
  function maybeAskPhone() {
    if (document.getElementById('splash')) { setTimeout(maybeAskPhone, 300); return; } // after the loading screen
    if (phoneAsked || QRMODE || !D || !D.user.askPhone || D.user.contractor || !sheetWrap.hidden) return;
    phoneAsked = true;
    // Consent wording is what Twilio toll-free verification reviews (12/7): keep it in step with sms-terms.html and sms-opt-in.html.
    openSheet('<h3>Your cell phone number</h3>' +
      '<div class="sub" style="margin-bottom:10px">Monarch Live can text you about your work: deliveries that arrived and where they were put, problems reported, and maintenance that is due. Texts are optional.</div>' +
      '<div class="field"><label>Cell number</label><input type="tel" name="phone" inputmode="tel" autocomplete="tel" placeholder="717-555-1234"></div>' +
      '<label class="consent"><input type="checkbox" id="consentBox"> <span>I agree to receive work text messages from Monarch Products (Monarch Live) at this number: ' +
      'delivery arrivals, problem reports and maintenance reminders. Message frequency varies. Message and data rates may apply. ' +
      'Reply HELP for help or STOP to opt out at any time. Consent is not a condition of employment.</span></label>' +
      '<div class="consent-links"><a href="sms-terms.html" target="_blank" rel="noopener">SMS terms</a> · <a href="privacy.html" target="_blank" rel="noopener">Privacy policy</a></div>',
      function (v) {
        if (!v.phone) throw new Error('Type your cell number.');
        if (!$('#consentBox').checked) throw new Error('Check the box to agree to texts.');
        return api('savePhone', { phone: v.phone, consent: true });
      }, { wait: true });
    var cancel = sheet.querySelector('[data-act=cancel]'); if (cancel) cancel.textContent = 'Not now';
  }

  // ---- 5.3 first-open prompts, one at a time: pop-ups waiting for this person, then the how-to video, then the phone number
  var noticeShown = {}, vidOpen = false;
  function nextPrompt() {
    if (document.getElementById('splash')) { setTimeout(nextPrompt, 300); return; } // after the loading screen
    if (QRMODE || !D || !D.user || D.user.contractor || D.offline || !sheetWrap.hidden || vidOpen || viewer) return;
    var fresh = (D.notices || []).filter(function (n) { return !noticeShown[n.id]; });
    if (fresh.length) { showNotices(fresh); return; }
    if (!hintDone && D.user.helpHint && !D.user.videoSeen && showHelpHint()) return; // 6.4: no autoplay, just point at the ▶ button
    maybeAskPhone();
  }
  // "What you requested showed up" / "Count is in" (Mark 12/11, 12/12): shown once, the next time the app opens
  function showNotices(list) {
    list.forEach(function (n) { noticeShown[n.id] = 1; });
    var h = '<h3>' + (list.length === 1 ? esc(list[0].title) : 'While you were away') + '</h3>' + list.map(function (n) {
      var links = photoLinks(n.photo);
      return '<div class="notice-pop' + (n.kind === 'Count' ? ' count' : '') + '">' + (list.length > 1 ? '<div class="np-title">' + esc(n.title) + '</div>' : '') +
        '<div class="np-msg">' + esc(n.msg) + '</div>' + (links.length ? photoThumbs(links) : '') + '</div>';
    }).join('');
    openSheet(h, function () { return null; });
    $('#saveBtn').textContent = 'OK, got it'; sheet.querySelector('[data-act=cancel]').hidden = true;
    afterSheet = function () { nextPrompt(); };
    api('noticeSeen', { ids: list.map(function (n) { return n.id; }) }).catch(function () { /* shown; fine */ });
  }
  // Help videos (Mark 12/18): nothing plays by itself. The ▶ button at the top opens a list of short videos for the parts of
  // the app this person can use (a 1-minute quick look first, the whole how-to last). A "Help videos are here" hint shows
  // on the first few opens (Settings "Help hint opens") and stops once they open the list.
  var HELP = [
    { k: 'overview', t: 'Quick look at Monarch Live', d: 'What the app does, in about a minute', len: '1:17', on: function () { return true; } },
    { k: 'phone', t: 'Put it on your phone', d: 'Your link, then Add to Home Screen', len: '0:14', on: function () { return true; } },
    { k: 'pc', t: 'Install it on a PC', d: 'Chrome or Edge, so it opens like a program', len: '0:29', on: function () { return true; } },
    { k: 'home', t: 'Your Home screen', d: 'What needs you, and a button for everything', len: '0:16', on: function () { return homeOn(); } },
    { k: 'todo', t: 'Your To-do list', d: 'What\u2019s due, checking things off, notes', len: '0:37', on: function (s) { return s.maint; } },
    { k: 'hoists', t: 'Hoist inspections', d: 'Scan each hoist, the hoist map', len: '0:35', on: function (s) { return s.maint; } },
    { k: 'problems', t: 'Report a problem, then close it out', d: 'One line and a photo; record the fix', len: '0:32', on: function (s) { return s.maint; } },
    { k: 'equipment', t: 'Equipment pages and drawings', d: 'Past fixes, drawings, paddle changes', len: '0:36', on: function (s) { return s.maint; } },
    { k: 'forms', t: 'Forms that need repair', d: 'Report a form, out of service', len: '0:22', on: function (s) { return s.maint; } },
    { k: 'holeformers-count', t: 'Hole former count', d: 'The January count, Request more', len: '0:20', on: function (s) { return s.maint && s.hf; } },
    { k: 'parts', t: 'Parts and ordering', d: 'Counts, Request order, running low', len: '0:37', on: function (s) { return s.maint; } },
    { k: 'deliveries', t: 'Incoming', d: 'Something came in, unclaimed', len: '0:40', on: function (s) { return s.del; } },
    { k: 'stock', t: 'Yard stock', d: 'Fix a count, count wanted, damaged piece', len: '0:54', on: function (s) { return s.stock; } },
    { k: 'holeformers', t: 'Hole formers', d: 'See the count, Request more', len: '0:14', on: function (s) { return !s.maint && s.hf; } },
    { k: 'truck-runs', t: 'Truck runs', d: 'Today and tomorrow for every driver', len: '0:39', on: function (s) { return s.owner; }, wide: true },
    { k: 'full', t: 'The whole how-to', d: 'Everything above in one video', len: '5:52', on: function (s) { return s.owner || (s.maint && s.video !== 'short'); } },
    { k: 'quick-start', t: 'The whole quick start', d: 'For drivers and the office', len: '3:21', on: function (s) { return s.owner || !s.maint || s.video === 'short'; } }
  ];
  function helpList() {
    var sec = D.sections || {}, u = D.user || {};
    var s = { maint: sec.maint !== false, del: !!sec.del, stock: !!sec.stock, owner: !!u.owner, video: u.video,
              hf: !!(typeof hfOn === 'function' && hfOn() && (u.plants || []).indexOf(D.hf.plant) >= 0) };
    return HELP.filter(function (h) { return h.on(s); });
  }
  function helpSeen(k) { return store('monarch_help_' + k) === '1'; }
  function showVideo() { // the ▶ button: the Help videos list
    if (vidOpen) return;
    vidOpen = true; hideHelpHint();
    if (!D.user.videoSeen) { D.user.videoSeen = true; D.user.helpHint = false; api('videoSeen', {}).catch(function () { /* fine */ }); }
    var wrap = document.createElement('div'); wrap.className = 'vid-wrap'; wrap.id = 'vidWrap';
    wrap.innerHTML = '<div class="vid-box" role="dialog" aria-modal="true" aria-label="Help videos">' +
      '<div class="vid-h"><b id="vidTitle">Help videos</b><button type="button" class="vid-x" aria-label="Close">&times;</button></div>' +
      '<div class="vid-body" id="vidBody"></div></div>';
    document.body.appendChild(wrap);
    var body = $('#vidBody', wrap), title = $('#vidTitle', wrap);
    function list() {
      title.textContent = 'Help videos';
      body.innerHTML = '<div class="vid-sub">Short videos on the parts of the app you use. Tap one to play it.</div><div class="help-list">' +
        helpList().map(function (h) {
          return '<button type="button" class="help-row' + (h.k === 'full' || h.k === 'quick-start' ? ' whole' : '') + '" data-hk="' + h.k + '">' +
            '<span class="help-thumb' + (h.wide ? ' wide' : '') + '" style="background-image:url(video/help/' + h.k + '.jpg)"><i>▶</i></span>' +
            '<span class="help-txt"><b>' + esc(h.t) + '</b><small>' + esc(h.d) + '</small></span>' +
            '<span class="help-len">' + (helpSeen(h.k) ? '<em>✓</em>' : '') + h.len + '</span></button>';
        }).join('') + '</div><button type="button" class="btn btn-plain btn-block vid-close">Close</button>';
      $('.vid-close', body).onclick = close;
    }
    function play(k) {
      var h = HELP.filter(function (x) { return x.k === k; })[0]; if (!h) return;
      title.textContent = h.t;
      body.innerHTML = '<video id="vid" controls playsinline autoplay preload="metadata" poster="video/help/' + k + '.jpg"><source src="video/help/' + k + '.mp4" type="video/mp4"></video>' +
        '<button type="button" class="btn btn-plain btn-block vid-back">\u2039 All help videos</button>';
      var vid = $('#vid', body);
      vid.addEventListener('timeupdate', function () { if (vid.currentTime > 5) store('monarch_help_' + k, '1'); });
      var pr = vid.play(); if (pr && pr.catch) pr.catch(function () { /* the play button is right there */ });
      $('.vid-back', body).onclick = function () { try { vid.pause(); } catch (e) { /* fine */ } list(); };
    }
    function close() {
      var v = $('#vid', wrap); if (v) try { v.pause(); } catch (e) { /* fine */ }
      wrap.remove(); vidOpen = false;
    }
    $('.vid-x', wrap).onclick = close;
    wrap.addEventListener('click', function (ev) {
      if (ev.target === wrap) close();
      var b = ev.target.closest('[data-hk]'); if (b) play(b.dataset.hk);
    });
    list();
  }
  // "Help videos are here": a small note by the ▶ button, a few opens only (counted on the Users tab)
  var hintDone = false;
  function showHelpHint() {
    hintDone = true;
    var btn = $('#howtoBtn'); if (!btn || btn.hidden) return false;
    var tip = document.createElement('div'); tip.className = 'help-hint'; tip.id = 'helpHint'; tip.setAttribute('role', 'status');
    tip.innerHTML = '<b>Help videos are here</b><span>Short videos on how to use the app. Tap \u25B6 up here any time.</span>' +
      '<div class="hh-btns"><button type="button" class="hh-show">Show me</button><button type="button" class="hh-ok">OK</button></div>';
    document.body.appendChild(tip);
    var r = btn.getBoundingClientRect();
    tip.style.top = (r.bottom + 10) + 'px'; tip.style.right = Math.max(8, window.innerWidth - r.right - 6) + 'px';
    tip.style.setProperty('--arrow', Math.max(14, window.innerWidth - r.right + r.width / 2 - Math.max(8, window.innerWidth - r.right - 6) - 7) + 'px');
    btn.classList.add('pulse');
    $('.hh-show', tip).onclick = function () { showVideo(); };
    $('.hh-ok', tip).onclick = function () { hideHelpHint(); setTimeout(nextPrompt, 250); };
    api('helpHint', {}).catch(function () { /* fine */ });
    return true;
  }
  function hideHelpHint() { var t = $('#helpHint'); if (t) t.remove(); var b = $('#howtoBtn'); if (b) b.classList.remove('pulse'); }
  // Count missing (Mark 12/12): a stage sticker with no job quantity. Photo + pick a PM; the PM is emailed and answers
  // from the email; the driver gets a pop-up with the count the next time they open the app.
  // Damaged piece in the yard (Mark 12/12, mainly truck drivers): photo, plant, tap where it is on the aerial photo.
  // Emailed to Settings "Yard damage email" (Mark + Nathan Imler) with the map marked.
  var YARD_MAPS = { NBT: 'yard/nbt.jpg', ST: 'yard/st.jpg' };
  function damageBtn() {
    return D && D.yardDamage ? '<button class="mini-btn" data-act="damage">⚠ Damaged piece</button>' : '';
  }
  function formDamage() {
    var pl = hereNow(), pin = null, dps = myYards();
    if (dps.indexOf(pl) < 0) pl = dps[0];
    openSheet('<h3>Damaged piece in the yard</h3><div class="sub">Broken or chipped and needs repair? Take a photo and show roughly where it is. Mark gets an email.</div>' +
      '<div class="field"><label>Photo of the piece</label><div class="photo-pick"><div id="photoPrevs" class="prevs"></div>' +
      '<label class="btn btn-red" style="margin:0">📷 Take photo<input type="file" accept="image/*" capture="environment" multiple data-photo hidden></label></div></div>' +
      (dps.length > 1 ? '<div class="field"><label>Which plant?</label><div class="seg" id="dmgPlant">' + dps.map(function (k) {
        return '<button type="button" data-dp="' + k + '" class="' + (k === pl ? 'on' : '') + '">' + PLANTS[k] + '</button>'; }).join('') + '</div></div>' : '<div class="picked">' + PLANTS[pl] + '</div>') +
      '<div class="field"><label>Where is it? <span class="hint">(tap the map, optional)</span></label>' +
      '<div class="yard-map" id="yardMap"><img id="yardImg" src="' + YARD_MAPS[pl] + '" alt="Aerial photo of the yard"><span class="yard-pin" id="yardPin" hidden></span></div></div>' +
      '<div class="field"><label>What’s wrong? <span class="hint">(optional)</span></label><input type="text" name="note" placeholder="Example: chipped corner on a 4x4 box culvert"></div>',
      function (v) {
        if (!pendingPhotos.length) throw new Error('Take a photo of the piece first.');
        var p = { plant: pl, note: v.note, photos: pendingPhotos };
        if (pin) { p.x = pin.x; p.y = pin.y; p.map = markedMap(pin); }
        return api('damageReport', p);
      });
    $('#saveBtn').textContent = 'Send';
    var mapEl = $('#yardMap'), pinEl = $('#yardPin');
    mapEl.addEventListener('click', function (ev) {
      var r = $('#yardImg').getBoundingClientRect();
      pin = { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
      pinEl.style.left = (pin.x * 100) + '%'; pinEl.style.top = (pin.y * 100) + '%'; pinEl.hidden = false;
    });
    if ($('#dmgPlant')) $('#dmgPlant').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-dp]'); if (!b || b.dataset.dp === pl) return;
      pl = b.dataset.dp; pin = null; pinEl.hidden = true; $('#yardImg').src = YARD_MAPS[pl];
      $('#dmgPlant').querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); });
    });
  }
  // The map with a red pin, as a picture for the email
  function markedMap(pin) {
    try {
      var img = $('#yardImg'), w = 1200, h = Math.round(w * img.naturalHeight / img.naturalWidth) || 675;
      var c = document.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d'); g.drawImage(img, 0, 0, w, h);
      var x = pin.x * w, y = pin.y * h;
      g.lineWidth = 6; g.strokeStyle = '#fff'; g.fillStyle = '#C8102E';
      g.beginPath(); g.arc(x, y, 34, 0, Math.PI * 2); g.lineWidth = 8; g.strokeStyle = '#C8102E'; g.stroke();
      g.beginPath(); g.arc(x, y, 34, 0, Math.PI * 2); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
      g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill();
      return c.toDataURL('image/jpeg', 0.8);
    } catch (e) { return ''; }
  }
  function canCountMissing() { return !!(D && D.pms && D.pms.length); }
  function countMissingBtn() {
    return canCountMissing() ? '<button class="mini-btn" data-act="countMissing">🏷️ Inlet count missing</button>' : '';
  }
  // Mark 12/12: the two rarely-used reports sit side by side as small buttons under the big ones
  // Mark 12/12: one small "Report a problem" button. Newberrytown: pick Count missing or Damaged piece. Strinestown: Damaged piece only
  // (Count missing is Newberrytown only for now).
  function hereNow() { return tab === 'stock' ? yardNow() : plant; }
  function countHere() { return canCountMissing() && hereNow() === 'NBT'; }
  function miniBtns() {
    var hf = hfMiniBtn();
    return countHere() || (D && D.yardDamage) ? '<div class="mini-btns"><button class="mini-btn" data-act="yardProblem">\u26a0 Report a problem</button>' + hf + '</div>' : hf ? '<div class="mini-btns">' + hf + '</div>' : '';
  }
  function formYardProblem() {
    if (!countHere()) { formDamage(); return; }
    if (!(D && D.yardDamage)) { formCountMissing(); return; }
    openSheet('<h3>Report a problem</h3><div class="sub">' + PLANTS[hereNow()] + '</div><div class="pick-two">' +
      '<button type="button" class="btn btn-outline big-report" data-act="countMissing">\ud83c\udff7\ufe0f Inlet count missing on sticker</button>' +
      '<button type="button" class="btn btn-outline big-report" data-act="damage">\u26a0 Damaged piece in the yard</button></div>', function () { return null; });
    $('#saveBtn').hidden = true;
  }
  function countAskList() {
    var list = (D.countAsks || []).filter(function (c) { return c.plant === plant || (tab === 'stock' && c.plant === yardNow()); });
    if (!list.length) return '';
    return '<div class="card count-asks" style="margin-top:10px">' + list.slice().reverse().slice(0, 5).map(function (c) {
      var done = c.status === 'Answered';
      return '<button class="row" data-act="countAsk" data-id="' + esc(c.id) + '"><span class="main"><div class="title">' +
        (done ? 'Count is in: <b>' + esc(c.count) + '</b>' : 'Waiting on ' + esc(c.pm)) + '</div><div class="meta">' + (c.note ? esc(c.note) + ' · ' : '') +
        'asked ' + short(c.asked) + (done ? ' · ' + esc(c.pm) : '') + '</div></span>' + (done ? '<span class="pill green">✓</span>' : '<span class="pill amber">waiting</span>') + '</button>';
    }).join('') + '</div>';
  }
  function showCountAsk(id) {
    var c = (D.countAsks || []).find(function (x) { return x.id === id; }); if (!c) return;
    var links = photoLinks(c.photo);
    openSheet('<h3>' + (c.status === 'Answered' ? 'Count is in: ' + esc(c.count) : 'Waiting on ' + esc(c.pm)) + '</h3>' +
      '<div class="sub">Asked ' + short(c.asked) + ' · ' + esc(c.pm) + (c.note ? ' · ' + esc(c.note) : '') + '</div>' +
      (c.answerNote ? '<div class="np-msg" style="margin-top:8px">' + esc(c.pm) + ': ' + esc(c.answerNote) + '</div>' : '') +
      (links.length ? photoThumbs(links) : ''), function () { return null; });
    $('#saveBtn').hidden = true; sheet.querySelector('[data-act=cancel]').textContent = 'Close';
  }
  function formCountMissing() {
    var pl = 'NBT'; // Count missing is Newberrytown only for now (Mark 12/12)
    openSheet('<h3>Inlet count missing on sticker</h3><div class="sub">' + PLANTS[pl] + '. The PM you pick gets an email with your photo. When they send the count, it pops up here.</div>' +
      '<div class="field"><label>Photo of the sticker</label><div class="photo-pick"><div id="photoPrevs" class="prevs"></div>' +
      '<label class="btn btn-red" style="margin:0">📷 Take photo<input type="file" accept="image/*" capture="environment" data-photo hidden></label></div></div>' +
      '<div class="field"><label>Which PM?</label><div class="pm-pick">' + D.pms.map(function (n) {
        return '<label class="pm-opt"><input type="radio" name="pmPick" value="' + esc(n) + '"> <span>' + esc(n) + '</span></label>'; }).join('') + '</div></div>' +
      '<div class="field"><label>Note <span class="hint">(optional: job, product)</span></label><input type="text" name="note" placeholder="Example: Smith job, 48&quot; MH bases"></div>',
      function (v) {
        var pm = (sheet.querySelector('input[name=pmPick]:checked') || {}).value;
        if (!pendingPhotos.length) throw new Error('Take a photo of the sticker first.');
        if (!pm) throw new Error('Pick a PM.');
        return api('countAsk', { plant: pl, pm: pm, note: v.note, photos: pendingPhotos });
      });
    $('#saveBtn').textContent = 'Send to PM';
  }

  function issueRow(x) {
    var closed = x.status === 'Closed';
    var age = isYmd(x.reported) ? days(x.reported, D.today) : 0;
    return '<button class="row" data-act="openIssue" data-id="' + esc(x.id) + '"><span class="dot ' + (closed ? 'green' : 'red') + '"></span><span class="main">' +
      '<div class="title">' + esc(String(x.problem).slice(0, 110)) + (String(x.problem).length > 110 ? '…' : '') + '</div>' +
      '<div class="meta">' + esc(equipName(x.equip)) + ' · ' + (closed ? 'fixed ' + full(x.closed) : 'open ' + (age === 0 ? 'today' : age + (age === 1 ? ' day' : ' days'))) +
      ' · ' + esc(x.id) + '</div></span><span class="chev">›</span></button>';
  }

  function problemsPage() {
    var h = '<button class="btn btn-red big-report" data-act="report">⚠ Report a problem</button>';
    var all = D.issues.filter(inPlant);
    var open = all.filter(function (x) { return x.status !== 'Closed'; }).reverse();
    var closed = all.filter(function (x) { return x.status === 'Closed'; }).sort(function (a, b) { return String(b.closed).localeCompare(String(a.closed)); });
    h += '<h2 class="red">Open <span class="count">' + open.length + '</span></h2>';
    h += open.length ? '<div class="card">' + open.map(issueRow).join('') + '</div>' : '<div class="allgood">✓ No open problems</div>';
    h += '<h2>Fixed <span class="count">' + closed.length + '</span></h2>';
    h += closed.length ? '<div class="card">' + closed.slice(0, 40).map(issueRow).join('') + '</div>' +
      (closed.length > 40 ? '<div class="sub" style="margin-top:8px">Older ones: use Search on the Equipment tab.</div>' : '') : '<div class="sub">None yet.</div>';
    return h;
  }

  function issuePage(id) {
    var x = D.issues.find(function (i) { return i.id === id; });
    if (!x) { stack.pop(); return problemsPage(); }
    var closed = x.status === 'Closed';
    var h = '<button class="back" data-act="back">‹ Back</button>';
    h += '<div><span class="pill ' + (closed ? 'green' : 'red') + '">' + (closed ? 'FIXED' : 'OPEN') + '</span> <span class="sub">' + esc(x.id) + '</span></div>';
    h += '<h1 class="detail-h" style="margin-top:6px;font-size:18px;font-weight:650">' + esc(x.problem) + '</h1>';
    h += '<div class="sub"><a href="#" data-act="openEquip" data-id="' + esc(x.equip) + '" style="color:var(--red)">' + esc(equipName(x.equip)) + '</a> · reported ' + full(x.reported) + ' by ' + esc(x.by) + '</div>';
    h += '<h2>What we checked</h2>';
    h += x.checked ? '<div class="notes checked">' + linkify(x.checked) + '</div>' : '<div class="sub">Nothing yet.</div>';
    if (closed) {
      h += '<h2>Actual cause</h2><div class="notes">' + linkify(x.cause || '—') + '</div>';
      h += '<h2>Fix</h2><div class="notes">' + linkify(x.fix || '—') + (x.part ? '\n\nPart used: ' + esc(x.part) : '') + '</div>';
      h += '<div class="sub" style="margin-top:8px">Closed ' + full(x.closed) + ' by ' + esc(x.closedBy) + '</div>';
      h += '<div class="btn-row" style="margin-top:16px"><button class="btn btn-plain" data-act="reopen" data-id="' + esc(x.id) + '">It came back: reopen</button></div>';
    } else {
      h += '<div class="btn-row" style="margin-top:16px"><button class="btn btn-plain" data-act="check" data-id="' + esc(x.id) + '">+ What we checked</button>' +
        '<button class="btn btn-green" data-act="close" data-id="' + esc(x.id) + '">✓ Fixed it</button></div>';
    }
    var all = photoLinks(x.photo);
    D.history.filter(function (r) { return r.issue === id; }).forEach(function (r) {
      photoLinks(r.photo).forEach(function (l) { if (all.indexOf(l) < 0) all.push(l); });
    });
    if (all.length) h += '<h2>Photos <span class="count">' + all.length + '</span></h2>' + photoThumbs(all);
    return h;
  }

  // ------------------------------------------------------------ inventory (parts & supplies)
  // Each plant keeps its own count. Low = on hand at or below "reorder at". No message goes out when something
  // gets low: the Inventory tab gets a badge. Someone restocks it, or taps Request order (goes on Mark's order list).
  var INV_CATS = ['Spare parts', 'Shop supplies', 'Production materials'];
  function partsHere() { return (D.parts || []).filter(function (p) { return p.plants.indexOf(plant) >= 0; }); }
  function partById(id) { return (D.parts || []).find(function (p) { return p.id === id; }); }
  function stockOf(p) { return (p.stock && p.stock[plant]) || { on: null, min: null, since: '' }; }
  function isLowP(p) { var s = stockOf(p); return s.on !== null && s.on <= (s.min === null ? 0 : s.min); }
  function ordersHere() { return (D.orders || []).filter(inPlant); }
  function isOpen(o) { return o.status === 'Requested' || o.status === 'Ordered'; }
  function openOrderFor(p) { return ordersHere().find(function (o) { return isOpen(o) && o.partId === p.id; }); }
  function byItem(a, b) { return String(a.item).localeCompare(String(b.item), undefined, { numeric: true }); }
  function partText(p) { return [p.item, p.part, p.supplier, p.notes, p.cat, p.equip ? equipName(p.equip) : ''].join(' '); }
  // A category can have subsections (Mark 12/5): type "Hole formers > Poly hole formers" in the Sheet's Category.
  // The app shows one "Hole formers" section that opens to "Poly hole formers", "Fiberglass hole formers", ...
  function catOf(p) {
    var bits = String(p.cat || '').split('>').map(function (x) { return x.trim(); }).filter(Boolean);
    return bits.length ? bits.slice(0, 3).join(' > ') : 'Other';
  }
  // Up to three levels (Mark 12/6): "Hole formers > Poly hole formers > 48 in manhole"
  function catAt(p, n) { return catOf(p).split(' > ')[n] || ''; }
  function topCat(p) { return catAt(p, 0); }
  function subCat(p) { return catAt(p, 1); }
  // Mark's three first, then any category typed in the Sheet, A-Z (top level only)
  function catList(parts) {
    var cats = INV_CATS.slice();
    parts.forEach(function (p) { if (cats.indexOf(topCat(p)) < 0) cats.push(topCat(p)); });
    return INV_CATS.concat(cats.slice(INV_CATS.length).sort());
  }
  // For the Category pick list: each section, then its subsections right under it
  function catChoices(parts) {
    var out = [];
    catList(parts).forEach(function (c) {
      var subs = [], bare = INV_CATS.indexOf(c) >= 0;
      parts.forEach(function (p) {
        if (topCat(p) !== c) return;
        if (!subCat(p)) bare = true; else if (subs.indexOf(catOf(p)) < 0) subs.push(catOf(p));
      });
      if (bare || !subs.length) out.push(c);
      out = out.concat(subs.sort());
    });
    return out;
  }
  // Red list (badge): low with nothing ordered yet, plus requests nobody has ordered.
  function needsOrder() {
    var out = [];
    partsHere().forEach(function (p) { var o = openOrderFor(p); if (isLowP(p) && !(o && o.status === 'Ordered')) out.push({ p: p, o: o }); });
    ordersHere().forEach(function (o) {
      if (o.status !== 'Requested') return;
      var p = o.partId && partById(o.partId);
      if (!p || !isLowP(p)) out.push({ p: p || null, o: o });
    });
    return out;
  }
  function stockText(p) {
    var s = stockOf(p);
    if (s.on === null) return '';
    return s.on + ' on hand' + (s.min !== null ? ' · reorder at ' + s.min : '');
  }
  function orderText(o) {
    if (!o) return '';
    if (o.status === 'Requested') return 'Requested ' + short(o.requested) + ' by ' + o.reqBy + (o.qty ? ' (qty ' + o.qty + ')' : '');
    if (o.status === 'Ordered') return 'Ordered ' + short(o.ordered) + ' by ' + o.ordBy + (o.supplier ? ' from ' + o.supplier : '') + (o.qty ? ' (qty ' + o.qty + ')' : '');
    if (o.status === 'Received') return 'Received ' + short(o.received) + ' by ' + o.recBy;
    return o.status;
  }
  function firstSupplier(p) { return String(p.supplier || '').split(/\n|,/)[0].trim(); }
  function partRow(p) {
    var s = stockOf(p), low = isLowP(p), o = openOrderFor(p);
    var dot = o && o.status === 'Ordered' ? 'amber' : low ? 'red' : s.on !== null ? 'green' : '';
    var meta = o ? '<span class="when ' + (o.status === 'Ordered' ? 'soon' : 'overdue') + '">' + esc(orderText(o)) + '</span>'
      : [p.part, firstSupplier(p)].filter(Boolean).map(esc).join(' · ');
    var q = s.on === null ? '<span class="qty none">–</span>' : '<span class="qty' + (low ? ' low' : '') + '">' + s.on + '</span>';
    return '<button class="row" data-act="part" data-id="' + esc(p.id) + '"><span class="dot ' + dot + '"></span><span class="main"><div class="title">' + esc(p.item) + '</div>' +
      (meta ? '<div class="meta">' + meta + '</div>' : '') + '</span>' + q + '</button>';
  }
  function orderRow(o) {
    return '<button class="row" data-act="order" data-id="' + esc(o.id) + '"><span class="dot ' + (o.status === 'Ordered' ? 'amber' : 'red') + '"></span><span class="main">' +
      '<div class="title">' + esc(o.item) + '</div><div class="meta">' + esc(orderText(o)) + '</div></span><span class="chev">›</span></button>';
  }
  function needRow(n) {
    if (!n.p) return orderRow(n.o);
    var s = stockOf(n.p);
    return '<button class="row overdue" data-act="part" data-id="' + esc(n.p.id) + '"><span class="main"><div class="title">' + esc(n.p.item) + '</div>' +
      '<div class="meta">' + (s.on === null ? '' : '<span class="when overdue">' + s.on + ' left' + (s.min ? ' (reorder at ' + s.min + ')' : '') + '</span>') +
      (n.o ? (s.on === null ? '' : ' · ') + esc(orderText(n.o)) : ' · nobody has requested it yet') + (n.p.equip ? ' · ' + esc(equipName(n.p.equip)) : '') + '</div></span><span class="chev">›</span></button>';
  }

  function inventoryPage() {
    var h = '<div class="sub">Parts &amp; supplies · ' + PLANTS[plant] + '</div>';
    if (!D.parts) return h + '<div class="notice">Inventory needs the newest Google Sheet script (Code.gs version 2.0).' +
      (D.user.owner ? ' Paste it in, save, then Deploy &gt; Manage deployments &gt; pencil &gt; New version, and run Monarch &gt; First-time setup once.' : ' Mark is setting it up.') + '</div>';
    h += '<button class="btn btn-outline big-report" data-act="flagLow" style="margin-top:12px">⚑ Something’s running low</button>';
    var need = needsOrder();
    var onOrder = ordersHere().filter(function (o) { return o.status === 'Ordered'; });
    if (need.length) h += '<h2 class="red">Needs ordering <span class="count">' + need.length + '</span></h2><div class="card">' + need.map(needRow).join('') + '</div>' +
      '<div class="sub" style="margin-top:6px">These go out in the weekly low-parts email. Urgent? Tap it and Request order.</div>';
    if (onOrder.length) h += '<h2 class="amber">On order <span class="count">' + onOrder.length + '</span></h2><div class="card">' + onOrder.map(orderRow).join('') + '</div>';
    h += '<input id="invSearchBox" class="search" style="margin-top:18px" type="search" placeholder="Search parts, part #, supplier…" value="' + esc(invSearch) + '" autocomplete="off">';
    var all = partsHere(), q = invSearch.trim().toLowerCase();
    if (q) {
      var words = q.split(/\s+/);
      var hits = all.filter(function (p) { var t = partText(p).toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); }).sort(byItem);
      h += hits.length ? '<div class="card" style="margin-top:10px">' + hits.slice(0, 80).map(partRow).join('') + '</div>' : '<div class="empty">Nothing found for “' + esc(invSearch) + '”.</div>';
    } else if (isWide()) {
      // PC (Mark 12/9): categories down the left, the picked one open beside it
      var cats = catList(all).filter(function (c) { return INV_CATS.indexOf(c) >= 0 || all.some(function (p) { return topCat(p) === c; }); });
      if (cats.indexOf(invPick) < 0) invPick = cats[0];
      var inCat = function (c) { return all.filter(function (p) { return topCat(p) === c; }); };
      h += '<div class="split" id="split" style="margin-top:14px"><nav class="sec-nav">' + cats.map(function (c) {
        var l = inCat(c);
        return '<button class="' + (c === invPick ? 'on' : '') + '" data-act="invPick" data-cat="' + esc(c) + '"><span class="sn-name">' + esc(c) + '</span>' +
          (l.some(isLowP) ? '<i class="sn-dot red" title="Low"></i>' : '') + '<span class="sn-n">' + l.length + '</span></button>';
      }).join('') + '</nav><div class="split-body">';
      h += invSection(invPick, invPick, inCat(invPick), ' cat-top') + '</div></div>';
    } else {
      catList(all).forEach(function (c) {
        var list = all.filter(function (p) { return topCat(p) === c; });
        if (!list.length && INV_CATS.indexOf(c) < 0) return;
        h += invSection(c, c, list, '');
      });
    }
    h += '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="addPart">+ Add a part or supply</button></div>';
    h += '<div class="sub" style="margin-top:10px">The number on the right is how many are on the shelf (– = not counted). Tap a part to count it, set when to reorder, or order it.</div>';
    return h;
  }

  // One collapsible section. If its parts have subsections ("Hole formers > Poly hole formers"),
  // opening it shows a collapsible subsection for each, then any of its parts that have none.
  function invSection(key, label, list, cls, depth) {
    depth = depth || 1;
    var open = !!invOpen[key] || cls === ' cat-top', low = list.filter(isLowP).length;
    var h = '<button class="cat-h' + cls + (open ? ' open' : '') + '" data-act="invCat" data-cat="' + esc(key) + '" aria-expanded="' + open + '"><span class="tri">' + (open ? '▾' : '▸') + '</span>' +
      '<span class="cat-name">' + esc(label) + '</span><span class="count">' + list.length + '</span>' + (low ? '<span class="pill red">' + low + ' low</span>' : '') + '</button>';
    if (!open) return h;
    var subs = [];
    if (depth < 3) list.forEach(function (p) { var s = catAt(p, depth); if (s && subs.indexOf(s) < 0) subs.push(s); });
    if (subs.length) {
      h += '<div class="cat-subs">';
      subs.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); }).forEach(function (s) {
        h += invSection(key + ' > ' + s, s, list.filter(function (p) { return catAt(p, depth) === s; }), ' cat-sub', depth + 1);
      });
      list = list.filter(function (p) { return !catAt(p, depth); });
      h += '</div>';
      if (!list.length) return h;
    }
    var groups = {};
    list.forEach(function (p) { var g = p.equip ? equipName(p.equip) : 'General'; (groups[g] = groups[g] || []).push(p); });
    Object.keys(groups).sort(function (a, b) { return (a === 'General') - (b === 'General') || a.localeCompare(b); }).forEach(function (g) {
      // counted items first, so the shelf stock is easy to find
      var ps = groups[g].sort(function (a, b) { return (stockOf(a).on === null) - (stockOf(b).on === null) || byItem(a, b); });
      h += '<div class="group-h">' + esc(g) + '</div><div class="card">' + ps.map(partRow).join('') + '</div>';
    });
    h += '<button class="link" data-act="addPart" data-cat="' + esc(key) + '">+ Add to ' + esc(label) + ' ›</button>';
    return h;
  }

  // Tap a part: count it, set the reorder point, and order it.
  function formPart(id) {
    var p = partById(id); if (!p) return;
    var s = stockOf(p), o = openOrderFor(p);
    var facts = [['Part #', p.part], ['Supplier', String(p.supplier || '').replace(/\n/g, ', ')], ['Machine', p.equip ? equipName(p.equip) : ''],
                 ['Category', p.cat], ['Last ordered', p.last ? full(p.last) : '']].filter(function (f) { return f[1]; });
    var h = '<h3>' + esc(p.item) + '</h3><div class="sub">' + PLANTS[plant] + (p.plants.length > 1 ? ' (both plants keep their own count)' : '') + '</div>' +
      (facts.length ? '<dl class="facts">' + facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>' : '') +
      (p.notes ? '<div class="notes clamp" data-act="unclamp">' + linkify(p.notes) + '</div>' : '');
    if (o) h += '<div class="order-box ' + (o.status === 'Ordered' ? 'amber' : 'red') + '">' + esc(orderText(o)) + '</div>';
    h += '<div class="field"><label>On the shelf now</label><div class="stepper"><button type="button" class="btn btn-plain" data-act="step" data-d="-1" aria-label="One less">−</button>' +
      '<input type="number" inputmode="numeric" min="0" step="any" name="count" value="' + (s.on === null ? '' : s.on) + '" placeholder="not counted">' +
      '<button type="button" class="btn btn-plain" data-act="step" data-d="1" aria-label="One more">+</button></div></div>' +
      '<div class="field"><label>Reorder when down to <span class="hint">(blank = when it runs out)</span></label><input type="number" inputmode="numeric" min="0" step="any" name="min" value="' + (s.min === null ? '' : s.min) + '"></div>';
    h += '<div class="btn-row">';
    if (!o) h += '<button type="button" class="btn btn-outline" data-act="invRequest" data-id="' + esc(p.id) + '">Request order</button>' +
      '<button type="button" class="btn btn-plain" data-act="invOrdered" data-id="' + esc(p.id) + '">I ordered it</button>';
    else if (o.status === 'Requested') h += '<button type="button" class="btn btn-plain" data-act="invOrdered" data-order="' + esc(o.id) + '">Mark ordered</button>';
    else h += '<button type="button" class="btn btn-green" data-act="invReceived" data-order="' + esc(o.id) + '">✓ Received</button>';
    h += '</div><button type="button" class="link" data-act="editPart" data-id="' + esc(p.id) + '">Edit details ›</button>';
    openSheet(h, function (v) {
      var was = function (n) { return n === null ? '' : String(n); };
      if (v.count === was(s.on) && v.min === was(s.min)) return null;
      return api('invSave', { plant: plant, partId: p.id, count: v.count, min: v.min });
    });
  }

  // A row on the order list (also for "running low" items that aren't on the parts list).
  function formOrderInfo(id) {
    var o = ordersHere().find(function (x) { return x.id === id; }); if (!o) return;
    if (o.partId && partById(o.partId) && o.status !== 'Received' && o.status !== 'Canceled') return formPart(o.partId);
    var h = '<h3>' + esc(o.item) + '</h3><div class="sub">' + PLANTS[o.plant] + '</div><div class="order-box ' + (o.status === 'Ordered' ? 'amber' : 'red') + '">' + esc(orderText(o)) + '</div>' +
      (o.notes ? '<div class="notes" style="margin-top:8px">' + linkify(o.notes) + '</div>' : '');
    if (isOpen(o)) h += '<div class="btn-row" style="margin-top:12px">' + (o.status === 'Requested'
      ? '<button type="button" class="btn btn-plain" data-act="invOrdered" data-order="' + esc(o.id) + '">Mark ordered</button>'
      : '<button type="button" class="btn btn-green" data-act="invReceived" data-order="' + esc(o.id) + '">✓ Received</button>') + '</div>' +
      '<button type="button" class="link" data-act="invCancel" data-order="' + esc(o.id) + '">Take it off the list</button>';
    openSheet(h, function () { return null; });
    $('#saveBtn').hidden = true; sheet.querySelector('[data-act=cancel]').textContent = 'Close';
  }

  // "Request order" on a part, or "Something's running low" (free text) -> Mark's order list.
  function formRequest(partId) {
    var p = partId ? partById(partId) : null;
    openSheet('<h3>' + (p ? 'Request order' : 'Something’s running low') + '</h3><div class="sub">' + (p ? esc(p.item) + ' · ' : '') + PLANTS[plant] +
      '. It goes on Mark’s order list.</div>' +
      (p ? '' : '<div class="field"><label>What’s running low?</label><input type="text" name="item" id="lowItem" autocomplete="off" placeholder="Example: shop rags, 3/8 drill bits">' +
        '<div id="lowMatches" class="card pick-list low-matches" hidden></div></div>') +
      '<div class="field"><label>How many? <span class="hint">(optional)</span></label><input type="number" inputmode="numeric" min="0" step="any" name="qty"></div>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><input type="text" name="notes" placeholder="Example: need it by Friday"></div>', function (v) {
        if (!p && !v.item) throw new Error('Say what’s running low.');
        return api('invRequest', { plant: plant, partId: p ? p.id : '', item: v.item, qty: v.qty, notes: v.notes });
      });
    $('#saveBtn').textContent = 'Add to order list';
    if (!p) lowMatcher();
  }

  // Mark 12/5: typing in "Something's running low" shows parts already on the list; tap one to request that part instead.
  function lowMatcher() {
    var box = $('#lowItem'), list = $('#lowMatches');
    if (!box || !list) return;
    box.addEventListener('input', function () {
      var words = box.value.toLowerCase().split(/\s+/).filter(function (w) { return w.length > 1; });
      if (!words.length) { list.hidden = true; list.innerHTML = ''; return; }
      var hits = partsHere().filter(function (x) { var t = partText(x).toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); }).slice(0, 6);
      list.hidden = !hits.length;
      list.innerHTML = hits.length ? '<div class="hint" style="padding:8px 12px 2px">On the list already? Tap it:</div>' + hits.map(function (x) {
        var o = openOrderFor(x);
        return '<button type="button" class="row" data-act="' + (o ? 'part' : 'invRequest') + '" data-id="' + esc(x.id) + '"><span class="main"><div class="title">' + esc(x.item) + '</div>' +
          '<div class="meta">' + [x.part ? esc(x.part) : '', o ? (o.status === 'Ordered' ? 'already ordered' : 'already requested') : ''].filter(Boolean).join(' · ') +
          '</div></span><span class="chev">›</span></button>'; }).join('') : '';
    });
  }

  function formOrdered(partId, orderId) {
    var o = orderId ? ordersHere().find(function (x) { return x.id === orderId; }) : null;
    var p = partById(partId || (o && o.partId));
    var sup = (o && o.supplier) || (p ? firstSupplier(p) : '');
    var others = p ? String(p.supplier || '').split(/\n|,/).map(function (x) { return x.trim(); }).filter(Boolean) : [];
    openSheet('<h3>Ordered</h3><div class="sub">' + esc(p ? p.item : o.item) + ' · ' + PLANTS[plant] + '</div>' +
      '<div class="field"><label>From</label><input type="text" name="supplier" list="supList" value="' + esc(sup) + '">' +
      (others.length > 1 ? '<datalist id="supList">' + others.map(function (x) { return '<option value="' + esc(x) + '">'; }).join('') + '</datalist>' : '') + '</div>' +
      '<div class="field"><label>How many? <span class="hint">(optional)</span></label><input type="number" inputmode="numeric" min="0" step="any" name="qty" value="' + esc(o && o.qty || '') + '"></div>' +
      '<div class="field"><label>Note <span class="hint">(optional: PO, due date…)</span></label><input type="text" name="notes"></div>', function (v) {
        return api('invOrder', { plant: plant, orderId: orderId || '', partId: orderId ? '' : partId, supplier: v.supplier, qty: v.qty, notes: v.notes });
      });
    $('#saveBtn').textContent = 'Mark ordered';
  }

  function formReceived(orderId) {
    var o = ordersHere().find(function (x) { return x.id === orderId; }); if (!o) return;
    var p = o.partId ? partById(o.partId) : null;
    openSheet('<h3>✓ Received</h3><div class="sub">' + esc(o.item) + ' · ' + PLANTS[o.plant] + '</div>' +
      '<div class="field"><label>How many came in?' + (p ? ' <span class="hint">(added to the shelf count)</span>' : '') + '</label>' +
      '<input type="number" inputmode="numeric" min="0" step="any" name="qty" value="' + esc(o.qty || '') + '"></div>', function (v) {
        if (p && !v.qty) throw new Error('Type how many came in.');
        return api('invReceive', { orderId: orderId, qty: v.qty });
      });
    $('#saveBtn').textContent = 'Received'; $('#saveBtn').classList.replace('btn-red', 'btn-green');
  }

  function formPartEdit(id, equip, cat) {
    var p = id ? partById(id) : { item: '', part: '', cat: cat || 'Spare parts', supplier: '', equip: equip || '', notes: '' };
    var cats = catChoices((D.parts || []).filter(function (x) { return x.plants.indexOf(plant) >= 0; })); if (id) p = Object.assign({}, p, { cat: catOf(p) }); if (cats.indexOf(p.cat) < 0) cats.push(p.cat);
    var h = '<h3>' + (id ? 'Edit part' : 'Add a part or supply') + '</h3><div class="sub">' + PLANTS[plant] + '</div>' +
      '<div class="field"><label>What is it?</label><input type="text" name="item" value="' + esc(p.item) + '" placeholder="Example: Hoist pendant, 6-button"></div>' +
      '<div class="field"><label>Part # <span class="hint">(optional)</span></label><input type="text" name="part" value="' + esc(p.part || '') + '"></div>' +
      '<div class="field"><label>Category</label><select name="cat">' + cats.map(function (c) { return '<option' + (c === p.cat ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><label>For which machine? <span class="hint">(optional)</span></label>' + equipSelect(p.equip, true) + '</div>' +
      '<div class="field"><label>Where we buy it <span class="hint">(one supplier per line)</span></label><textarea name="supplier" style="min-height:70px">' + esc(p.supplier || '') + '</textarea></div>' +
      '<div class="field"><label>Notes <span class="hint">(optional)</span></label><input type="text" name="notes" value="' + esc(p.notes || '') + '"></div>';
    if (!id) h += '<div class="field"><label>How many on the shelf? <span class="hint">(blank = don’t count it)</span></label><div class="inline">' +
      '<input type="number" inputmode="numeric" min="0" step="any" name="count" placeholder="On hand"><input type="number" inputmode="numeric" min="0" step="any" name="min" placeholder="Reorder at"></div></div>' +
      (D.user.plants.length > 1 ? '<div class="field"><label><input type="checkbox" name="both" value="1" id="bothBox"> Add it to the other plant’s list too</label></div>' : '');
    openSheet(h, function (v) {
      if (!v.item) throw new Error('Say what the part is.');
      return withMachine(v).then(function (eqId) {
        var body = { plant: plant, partId: id || '', item: v.item, part: v.part, cat: v.cat, equip: eqId || '', supplier: v.supplier, notes: v.notes };
        if (!id) { body.count = v.count; body.min = v.min; body.both = !!($('#bothBox') && $('#bothBox').checked); }
        return api('invSave', body);
      });
    });
  }

  // "Did you use a spare part?" on Close out: pick it from the list (this machine's spares first) and it comes off the shelf.
  function sparePartField(x) {
    if (!D.parts || !x) return '<div class="field"><label>Did you use a spare part? <span class="hint">(optional)</span></label><input type="text" name="part" placeholder="Example: Phoenix Contact 2961192 relay"></div>';
    var here = (D.parts || []).filter(function (p) { return p.plants.indexOf(x.plant) >= 0; });
    var opt = function (p) {
      var s = p.stock && p.stock[x.plant];
      return '<option value="' + esc(p.id) + '">' + esc(String(p.item).slice(0, 70)) + (s && s.on !== null ? ' (' + s.on + ' on shelf)' : '') + '</option>';
    };
    var mine = here.filter(function (p) { return x.equip && p.equip === x.equip; }).sort(byItem);
    var rest = here.filter(function (p) { return !(x.equip && p.equip === x.equip) && (p.cat === 'Spare parts' || (p.stock[x.plant] && p.stock[x.plant].on !== null)); }).sort(byItem);
    return '<div class="field"><label>Did you use a spare part?</label><select name="partId"><option value="">No</option>' +
      (mine.length ? '<optgroup label="Spares for this machine">' + mine.map(opt).join('') + '</optgroup>' : '') +
      (rest.length ? '<optgroup label="Other parts">' + rest.map(opt).join('') + '</optgroup>' : '') +
      '<option value="__other">Something else (type it)</option></select></div>' +
      '<div class="field" id="partQtyWrap" hidden><label>How many?</label><input type="number" inputmode="numeric" min="1" step="any" name="partQty" value="1"></div>' +
      '<div class="field" id="partOtherWrap" hidden><label>Which part?</label><input type="text" name="part" placeholder="Example: 1/2 in air hose"></div>';
  }

  // ------------------------------------------------------------ deliveries (Monarch Live, from Orders Arrived)
  // Waiting on something -> it comes in -> whoever unloads it taps where it went + a photo -> whoever ordered it is emailed.
  // Nobody listed it -> Unclaimed, and the owner taps "That's mine". No "picked up" step (Mark 12/1).
  function delsHere() { return (D.deliveries || []).filter(inPlant); }
  function delById(id) { return (D.deliveries || []).find(function (x) { return x.id === id; }); }
  function unclaimedHere() { return delsHere().filter(function (x) { return x.status === 'Here' && x.unclaimed; }); }
  function locsHere() { return (D.locations && D.locations[plant]) || []; }
  function timeText(ms) {
    if (!ms) return '';
    var d = new Date(ms), h = d.getHours(), m = d.getMinutes();
    var day = localToday() === (d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')) ? 'Today' : DOW[d.getDay()] + ' ' + (d.getMonth() + 1) + '/' + d.getDate();
    return day + ' ' + ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm');
  }
  function whereText(x) { return x.loc + (x.spot ? ' – ' + x.spot : ''); }
  function delText(x) { return [x.item, x.from, x.by, x.loc, x.spot, x.recBy, x.notes].join(' ').toLowerCase(); }
  function delRow(x) {
    var mine = sameName(x.by, D.user.name), meta, dot;
    if (x.status === 'Waiting') {
      dot = 'amber';
      meta = [x.from ? 'from ' + esc(x.from) : '', mine ? '<b>you</b>' : esc(x.by), x.added ? 'added ' + short(x.added) : ''].filter(Boolean).join(' · ');
    } else {
      dot = x.unclaimed ? 'red' : 'green';
      meta = '<span class="when ' + (x.unclaimed ? 'overdue' : 'ok') + '" style="color:' + (x.unclaimed ? '' : 'var(--ink)') + '">' + esc(whereText(x)) + '</span> · ' + esc(timeText(x.arrived)) +
        (x.unclaimed ? ' · <b class="red-t">unclaimed</b>' : ' · ' + (mine ? '<b>yours</b>' : esc(x.by || '')));
    }
    var th = x.photo && x.status === 'Here' ? '<img class="del-th" loading="lazy" alt="" src="' + esc(thumbUrl(photoLinks(x.photo)[0] || '')) + '">' : '<span class="chev">›</span>';
    return '<button class="row" data-act="delOpen" data-id="' + esc(x.id) + '"><span class="dot ' + dot + '"></span><span class="main"><div class="title">' + esc(x.item) + '</div>' +
      '<div class="meta">' + meta + '</div></span>' + th + '</button>';
  }
  function byArrived(a, b) { return (b.arrived || 0) - (a.arrived || 0); }
  function byAdded(a, b) { return String(b.added || '').localeCompare(String(a.added || '')) || String(b.id).localeCompare(String(a.id), undefined, { numeric: true }); }
  function deliveriesPage() {
    var h = '<div class="sub">Incoming orders and packages · ' + PLANTS[plant] + '</div>';
    h += '<button class="btn btn-red big-report" data-act="delCameIn" style="margin-top:12px">📦 Something came in</button>' +
      // Receive only (forklift drivers, Mark 12/4): they mark things in but don't add to the waiting list
      (D.sections && D.sections.add === false ? '' : '<button class="btn btn-outline big-report" data-act="delAdd" style="margin-top:8px">+ Placed an order?<span class="btn-sub">Expecting a delivery? Add it here</span></button>') +
      miniBtns() + countAskList();
    var all = delsHere(), q = delSearch.trim().toLowerCase();
    h += '<input id="delSearchBox" class="search" style="margin-top:18px" type="search" placeholder="Search incoming…" value="' + esc(delSearch) + '" autocomplete="off">';
    if (q) {
      var words = q.split(/\s+/);
      var hits = all.filter(function (x) { var t = delText(x); return words.every(function (w) { return t.indexOf(w) >= 0; }); })
        .sort(function (a, b) { return (a.status === 'Waiting' ? 0 : 1) - (b.status === 'Waiting' ? 0 : 1) || byArrived(a, b) || byAdded(a, b); });
      return h + (hits.length ? '<div class="card" style="margin-top:10px">' + hits.slice(0, 100).map(delRow).join('') + '</div>' : '<div class="empty">Nothing found for “' + esc(delSearch) + '”.</div>');
    }
    var un = unclaimedHere().sort(byArrived);
    if (un.length) h += '<h2 class="red">Unclaimed <span class="count">' + un.length + '</span></h2><div class="card">' + un.map(delRow).join('') + '</div>' +
      '<div class="sub" style="margin-top:6px">Came in, but nobody was waiting on it. Yours? Tap it, then That’s mine.</div>';
    var wait = all.filter(function (x) { return x.status === 'Waiting'; });
    var mineW = wait.filter(function (x) { return sameName(x.by, D.user.name); }).sort(byAdded), others = wait.filter(function (x) { return !sameName(x.by, D.user.name); }).sort(byAdded);
    h += '<h2 class="amber">Waiting on <span class="count">' + wait.length + '</span></h2>' +
      (wait.length ? '<div class="card">' + mineW.concat(others).map(delRow).join('') + '</div>' : '<div class="empty">Nothing on the list.</div>');
    var cutoff = Date.now() - 30 * 864e5;
    var came = all.filter(function (x) { return x.status === 'Here' && !x.unclaimed && x.arrived > cutoff; }).sort(byArrived);
    h += '<h2>Came in <span class="count">' + came.length + '</span></h2>' +
      (came.length ? '<div class="card">' + came.map(delRow).join('') + '</div>' : '<div class="empty">Nothing in the last 30 days.</div>') +
      '<div class="sub" style="margin-top:8px">Last 30 days. Older deliveries: use Search.</div>';
    return h;
  }

  // Tap a delivery: what it is, where it went, the photo, and what you can do with it.
  function formDelivery(id) {
    var x = delById(id); if (!x) return;
    var mine = sameName(x.by, D.user.name);
    var facts = [['From', x.from], ['For', x.unclaimed ? '' : (mine ? 'You' : x.by)], ['Added', x.added ? full(x.added) : ''],
                 ['Came in', x.arrived ? timeText(x.arrived) : ''], ['Marked in by', x.recBy], ['Order', x.orderId]].filter(function (f) { return f[1]; });
    var h = '<h3>' + esc(x.item) + '</h3><div class="sub">' + PLANTS[x.plant] + '</div>' +
      (x.status === 'Here' ? '<div class="order-box ' + (x.unclaimed ? 'red' : 'green') + '">' + (x.unclaimed ? 'Unclaimed · ' : '') + 'It’s in <b>' + esc(whereText(x)) + '</b></div>'
                           : '<div class="order-box amber">Not here yet</div>') +
      (facts.length ? '<dl class="facts">' + facts.map(function (f) { return '<dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd>'; }).join('') + '</dl>' : '') +
      (x.photo ? photoThumbs(x.photo) : '') + (x.notes ? '<div class="notes clamp" data-act="unclamp" style="margin-top:8px">' + linkify(x.notes) + '</div>' : '');
    h += '<div class="btn-row" style="margin-top:12px">';
    if (x.status === 'Waiting') h += '<button type="button" class="btn btn-green" data-act="delPick" data-id="' + esc(x.id) + '">📦 It came in</button>';
    if (x.unclaimed) h += '<button type="button" class="btn btn-red" data-act="delClaim" data-id="' + esc(x.id) + '">That’s mine</button>';
    h += '</div>';
    if (x.status === 'Waiting' && (mine || D.user.owner)) h += '<button type="button" class="link" data-act="delRemove" data-id="' + esc(x.id) + '">Not coming: take it off the list</button>';
    if (x.status === 'Here' && (sameName(x.recBy, D.user.name) || D.user.owner) && Date.now() - x.arrived < 7 * 864e5)
      h += '<button type="button" class="link" data-act="delUndo" data-id="' + esc(x.id) + '">' + (x.unclaimed ? 'Logged by mistake: take it off' : 'Marked in by mistake: undo') + '</button>';
    openSheet(h, function () { return null; });
    $('#saveBtn').hidden = true; sheet.querySelector('[data-act=cancel]').textContent = 'Close';
  }

  // "Something came in": find it on the waiting list, or say it isn't on the list.
  function formCameIn() {
    var wait = delsHere().filter(function (x) { return x.status === 'Waiting'; }).sort(function (a, b) { return String(a.item).localeCompare(String(b.item), undefined, { numeric: true }); });
    var h = '<h3>📦 What came in?</h3><div class="sub">' + PLANTS[plant] + '. Tap it on the list.</div>' +
      (wait.length > 6 ? '<input id="delPickBox" class="search" type="search" placeholder="Type to find it…" autocomplete="off" style="margin-bottom:10px">' : '') +
      (wait.length ? '<div class="card pick-list">' + wait.map(function (x) {
        return '<button type="button" class="row" data-act="delPick" data-id="' + esc(x.id) + '" data-text="' + esc(delText(x)) + '"><span class="main"><div class="title">' + esc(x.item) + '</div>' +
          '<div class="meta">' + [x.from ? 'from ' + esc(x.from) : '', esc(x.by)].filter(Boolean).join(' · ') + '</div></span><span class="chev">›</span></button>'; }).join('') + '</div>'
        : '<div class="empty">Nobody is waiting on anything right now.</div>') +
      '<button type="button" class="btn btn-outline btn-block" data-act="delNew" style="margin-top:12px">It’s not on the list</button>';
    openSheet(h, function () { return null; });
    $('#saveBtn').hidden = true;
  }

  // Where did you put it? (+ photo). id = a waiting delivery, or none for something that wasn't on the list.
  function formDelReceive(id) {
    var x = id ? delById(id) : null, locs = locsHere();
    var h = '<h3>' + (x ? '📦 ' + esc(x.item) : 'Not on the list') + '</h3><div class="sub">' + (x ? (x.from ? 'From ' + esc(x.from) + ' · ' : '') + 'for ' + esc(x.by) :
        PLANTS[plant] + '. It gets logged as unclaimed so the owner can claim it.') + '</div>' +
      (x ? '' : '<div class="field"><label>What is it? <span class="hint">(roughly is fine)</span></label><input type="text" name="item" placeholder="Example: 2 boxes of gaskets"></div>' +
               '<div class="field"><label>Who is it from? <span class="hint">(optional, from the label)</span></label><input type="text" name="from" placeholder="Example: Grainger"></div>') +
      '<div class="field"><label>Where did you put it?</label><input type="hidden" name="loc" value=""><div class="loc-pick">' +
      locs.map(function (l) { return '<button type="button" class="btn btn-plain" data-act="pickLoc" data-loc="' + esc(l) + '">' + esc(l) + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="field"><label>Exact spot <span class="hint">(optional)</span></label><input type="text" name="spot" placeholder="Example: top shelf by the door"></div>' +
      photoField('Photo of it');
    openSheet(h, function (v) {
      if (!x && !v.item) throw new Error('Say what it is, even roughly.');
      if (!v.loc) throw new Error('Tap where you put it.');
      if (x) return api('delReceive', { id: x.id, loc: v.loc, spot: v.spot, photo: pendingPhotos[0], photos: pendingPhotos });
      return api('delUnclaimed', { plant: plant, item: v.item, from: v.from, loc: v.loc, spot: v.spot, photo: pendingPhotos[0], photos: pendingPhotos });
    });
    $('#saveBtn').textContent = 'Save'; $('#saveBtn').classList.replace('btn-red', 'btn-green');
  }

  function formDelAdd() {
    openSheet('<h3>Expecting a delivery</h3><div class="sub">' + PLANTS[plant] + '. When it comes in you get an email with where it was put and a photo.</div>' +
      '<div class="field"><label>What is it?</label><input type="text" name="item" placeholder="Example: anchor bolts for the Blank Street job"></div>' +
      '<div class="field"><label>Coming from <span class="hint">(company)</span></label><input type="text" name="from" placeholder="Example: Grainger"></div>', function (v) {
        if (!v.item) throw new Error('Say what you’re waiting on.');
        return api('delAdd', { plant: plant, item: v.item, from: v.from });
      });
    $('#saveBtn').textContent = 'Add to the list';
  }

  // ------------------------------------------------------------ forms (bottom sheet)
  var sheetWrap = $('#sheetWrap'), sheet = $('#sheet'), sheetPanel = $('#sheetPanel');
  var pendingPhotos = [], pendingFile = null;

  // opts.wait = stay on the form until it's saved (used where the app then opens what was just added)
  function openSheet(html, onSubmit, opts) {
    opts = opts || {};
    pendingPhotos = []; pendingFile = null;
    sheet.innerHTML = '<form novalidate>' + html + '<div class="err" id="formErr" hidden></div><div class="sheet-actions">' +
      '<button type="button" class="btn btn-plain" data-act="cancel">Cancel</button><button type="submit" class="btn btn-red" id="saveBtn">Save</button></div></form>';
    sheetWrap.hidden = false; sheet.scrollTop = 0;
    var form = $('form', sheet);
    var first = form.querySelector('textarea, input[type=text]');
    if (first && window.innerWidth > 700) first.focus();
    form.onsubmit = function (ev) {
      ev.preventDefault();
      var vals = {};
      Array.prototype.forEach.call(form.elements, function (el) { if (el.name) vals[el.name] = el.value.trim(); });
      var btn = $('#saveBtn', form), saveText = btn.textContent;
      $('#formErr', form).hidden = true;
      // run the form's own checks first; if it starts talking to the Sheet, the rest happens in the background
      var job = { rid: form._rid || (form._rid = newRid()), n: 0, label: ($('h3', form) || {}).textContent || 'Saving', form: form,
                  photos: pendingPhotos.slice(), file: pendingFile, saveText: saveText };
      var before = apiStarted, pr;
      curJob = opts.wait ? null : job;
      try { pr = Promise.resolve(onSubmit(vals)); } catch (e) { pr = Promise.reject(e); }
      curJob = null;
      if (!opts.wait && apiStarted > before) {
        jobs.push(job); renderJobs();
        sheetWrap.hidden = true; if (form.parentNode === sheet) sheet.removeChild(form);
        pr.then(function (res) {
          jobs.splice(jobs.indexOf(job), 1); renderJobs();
          toast('✓ ' + ((res && res.message) || 'Saved.'));
        }).catch(function (e) {
          job.failed = true; job.error = friendlyErr(e); renderJobs();
        });
        return;
      }
      btn.disabled = true; btn.textContent = 'Saving…';
      var busyTimer = setTimeout(function () { showBusy(pendingPhotos.length ? 'Saving photos…' : 'Saving…'); }, 250);
      pr.then(function (res) {
        clearTimeout(busyTimer); hideBusy();
        closeSheet(); if (res && res.message) toast(res.message);
      }).catch(function (e) {
        clearTimeout(busyTimer); hideBusy();
        btn.disabled = false; btn.textContent = saveText;
        var er = $('#formErr', form); er.hidden = false;
        er.textContent = /Failed to fetch|NetworkError|Load failed/.test(e.message) ? 'No connection. Try again when you have signal.' : e.message;
      });
    };
  }
  function closeSheet() {
    sheetWrap.hidden = true; sheet.innerHTML = ''; sheetPanel.style.transform = '';
    var cb = afterSheet; afterSheet = null; if (cb) setTimeout(cb, 350);
  }
  var afterSheet = null; // runs once the open pop-up closes (the next first-open prompt)
  // Swipe down / X / tap outside: close, but ask first if something was typed and not saved
  function tryCloseSheet() {
    var f = $('form', sheet);
    if (f && f._dirty && !confirm('Close without saving? What you typed will be lost.')) { snapSheetBack(); return; }
    if (f && f._failed) outboxDropJob(f._rid);
    closeSheet(); renderJobs();
  }
  function snapSheetBack() {
    sheetPanel.classList.add('snap'); sheetPanel.style.transform = '';
    setTimeout(function () { sheetPanel.classList.remove('snap'); }, 250);
  }
  sheet.addEventListener('input', function (ev) { markDirty(ev); });
  sheet.addEventListener('change', function (ev) { markDirty(ev); });
  function markDirty(ev) {
    var t = ev.target; if (!t || !t.form || t.id === 'delPickBox') return;
    if (t.type === 'file' || t.type === 'text' || t.type === 'number' || t.type === 'date' || t.type === 'url' || t.tagName === 'TEXTAREA') t.form._dirty = true;
  }
  // Drag: from the handle any time, or from inside the form when it's scrolled to the very top
  (function () {
    var y0 = 0, x0 = 0, t0 = 0, dy = 0, mode = '', grab = false;
    sheetPanel.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) { mode = 'no'; return; }
      var tg = ev.target;
      grab = !!tg.closest('#sheetGrab') && !tg.closest('.sheet-x');
      var ta = tg.closest('textarea');
      mode = grab || (sheet.scrollTop <= 0 && !(ta && ta.scrollTop > 0) && !tg.closest('select')) ? '' : 'no';
      y0 = ev.touches[0].clientY; x0 = ev.touches[0].clientX; t0 = Date.now(); dy = 0;
    }, { passive: true });
    sheetPanel.addEventListener('touchmove', function (ev) {
      if (mode === 'no') return;
      var d = ev.touches[0].clientY - y0, dx = ev.touches[0].clientX - x0;
      if (mode === '') {
        if (Math.abs(d) < 8 && Math.abs(dx) < 8) return;
        if (d <= 0 || Math.abs(dx) > Math.abs(d) || (!grab && sheet.scrollTop > 0)) { mode = 'no'; return; }
        mode = 'drag'; if (document.activeElement && document.activeElement.blur && !grab) document.activeElement.blur();
      }
      dy = Math.max(0, d);
      ev.preventDefault();
      sheetPanel.style.transform = 'translateY(' + dy + 'px)';
    }, { passive: false });
    function end() {
      if (mode !== 'drag') { mode = ''; return; }
      mode = '';
      var fast = dy > 40 && dy / Math.max(1, Date.now() - t0) > 0.6;
      if (dy > Math.min(140, sheetPanel.offsetHeight * 0.25) || fast) tryCloseSheet(); else snapSheetBack();
    }
    sheetPanel.addEventListener('touchend', end);
    sheetPanel.addEventListener('touchcancel', function () { if (mode === 'drag') snapSheetBack(); mode = ''; });
  })();

  // Swipe back (Mark 12/10): a finger pulled from the left edge to the right goes back one screen, same as the ‹ Back button.
  // Only starts within 30px of the left edge, only when the page has a Back button and no pop-up or photo viewer is open.
  (function () {
    var x0 = 0, y0 = 0, t0 = 0, dx = 0, mode = '';
    function canBack() { return sheetWrap.hidden && !viewer && !!view.querySelector('.back[data-act="back"]'); }
    document.addEventListener('touchstart', function (ev) {
      mode = 'no';
      if (ev.touches.length !== 1 || ev.touches[0].clientX > 30 || !canBack()) return;
      x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; t0 = Date.now(); dx = 0; mode = '';
    }, { passive: true });
    document.addEventListener('touchmove', function (ev) {
      if (mode === 'no') return;
      var mx = ev.touches[0].clientX - x0, my = ev.touches[0].clientY - y0;
      if (mode === '') {
        if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
        if (mx <= 0 || Math.abs(my) > mx) { mode = 'no'; return; }
        mode = 'drag'; view.style.transition = 'none';
      }
      dx = Math.max(0, mx);
      ev.preventDefault();
      view.style.transform = 'translateX(' + dx + 'px)'; view.style.opacity = String(Math.max(0.4, 1 - dx / 600));
    }, { passive: false });
    function reset() { view.style.transition = 'transform .18s ease, opacity .18s ease'; view.style.transform = ''; view.style.opacity = ''; }
    function end() {
      if (mode !== 'drag') { mode = ''; return; }
      mode = '';
      var fast = dx > 50 && dx / Math.max(1, Date.now() - t0) > 0.5;
      reset();
      if ((dx > Math.min(110, window.innerWidth * 0.3) || fast) && canBack()) { stack.pop(); render(); window.scrollTo(0, 0); }
    }
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', function () { if (mode === 'drag') reset(); mode = ''; });
  })();

  function renderPrevs() {
    var box = $('#photoPrevs'); if (!box) return;
    box.innerHTML = pendingPhotos.map(function (d, i) {
      return '<span class="prev"><img src="' + d + '" alt=""><button type="button" data-act="rmPhoto" data-i="' + i + '" aria-label="Remove photo">×</button></span>';
    }).join('');
  }
  function photoField(label) {
    return '<div class="field"><label>' + (label || 'Photos') + ' <span class="hint">(optional, up to 8)</span></label><div class="photo-pick">' +
      '<div id="photoPrevs" class="prevs"></div>' +
      '<label class="btn btn-plain" style="margin:0">📷 Add photo<input type="file" accept="image/*" multiple data-photo hidden></label></div></div>';
  }
  function equipSelect(selected, allowNone, formOption) {
    var picked = equipById(selected);
    // forms are picked with their own two lists (category, then form), not mixed into the machine list
    var eq = D.equipment.filter(function (e) { return inPlant(e) && (!isForm(e) || (!formOption && e.id === selected)); }).slice().sort(function (a, b) {
      return (a.type || '').localeCompare(b.type || '') || byLabel(a, b);
    });
    var groups = {};
    eq.forEach(function (e) { (groups[e.type || 'Other'] = groups[e.type || 'Other'] || []).push(e); });
    var h = '<select name="equip">' + (allowNone ? '<option value="">Whole plant / not one machine</option>' : '<option value="">Pick one…</option>');
    Object.keys(groups).forEach(function (g) {
      h += '<optgroup label="' + esc(g) + '">' + groups[g].map(function (e) {
        return '<option value="' + esc(e.id) + '"' + (e.id === selected ? ' selected' : '') + '>' + esc(label(e)) + '</option>';
      }).join('') + '</optgroup>';
    });
    if (formOption && formsHere().length) h += '<optgroup label="Forms"><option value="__form"' + (isForm(picked) ? ' selected' : '') + '>A form (pick it below)…</option></optgroup>';
    if (canAddMachine()) h += '<option value="__new">+ Add a new machine…</option>';
    return h + '</select>' + (formOption && formsHere().length ? formPicker(isForm(picked) ? picked : null) : '') + (canAddMachine() ? '<div id="newMachine" hidden>' +
      '<div class="field"><label>New machine name</label><input type="text" name="newName" placeholder="Example: Air compressor #2"></div>' +
      '<div class="field"><label>Type</label><select name="newType">' + EQUIP_TYPES.map(function (t) { return '<option>' + t + '</option>'; }).join('') + '</select></div></div>' : '');
  }
  // Report a problem on a form: pick the category, then the form. "Out of service" so nobody pours with it.
  function formPicker(picked) {
    var all = formsHere(), cats = formCats(all).filter(function (c) { return all.some(function (e) { return e.cat === c; }); });
    return '<div id="formPick"' + (picked ? '' : ' hidden') + '><div class="field"><label>Which form?</label><select name="formCat">' +
      '<option value="">Category…</option>' + cats.map(function (c) { return '<option' + (picked && picked.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>' +
      '<div class="field"><select name="formId">' + formOptions(picked ? picked.cat : '', picked ? picked.id : '') + '</select></div>' +
      '<div class="field"><label class="check-line"><input type="checkbox" id="outBox"' + (picked && formOut(picked) ? ' checked disabled' : '') + '> ⛔ Out of service: nobody should use it until it’s fixed</label></div></div>';
  }
  function formOptions(cat, sel) {
    var list = formsHere().filter(function (e) { return !cat || e.cat === cat; }).sort(byNum);
    return '<option value="">' + (cat ? 'Pick the form…' : 'Pick a category first') + '</option>' + (cat ? list.map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === sel ? ' selected' : '') + '>' + esc(label(e)) + (formOut(e) ? ' (out of service)' : '') + '</option>'; }).join('') : '');
  }
  var EQUIP_TYPES = ['Batch plant', 'Mixer', 'Production', 'Hoist', 'Lifting', 'Mobile', 'Shop', 'Forms', 'Safety', 'Other'];
  // Owners and managers add a missing machine (Mark 12/11; Users Role = Management). Older Code.gs: Mark only.
  function canAddMachine() { return !!(D && (D.user.canAddEquip || (D.user.owner && /^mark\b/i.test(D.user.name || '')))); }
  // If "+ Add a new machine…" was picked, create it first, then carry on with the new machine's ID.
  function withMachine(v) {
    if (v.equip !== '__new') return Promise.resolve(v.equip);
    if (!v.newName) return Promise.reject(new Error('Name the new machine.'));
    return api('addEquipment', { plant: plant, name: v.newName, type: v.newType }).then(function (r) {
      // point the pick list at the new machine so a retry (e.g. no signal) doesn't add it twice
      var sel = sheet.querySelector('select[name=equip]');
      if (sel) { var o = document.createElement('option'); o.value = r.id; o.textContent = v.newName; sel.appendChild(o); sel.value = r.id; $('#newMachine').hidden = true; }
      return r.id;
    });
  }
  function unitSelect(sel) {
    return '<select name="unit">' + UNITS.map(function (u) { return '<option value="' + u[0] + '"' + (u[0] === sel ? ' selected' : '') + '>' + u[1] + '</option>'; }).join('') + '</select>';
  }

  // resize photos on the phone so uploads are quick (max 1600 px, JPEG)
  function readPhoto(file) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var max = 1600, w = img.naturalWidth, h = img.naturalHeight, s = Math.min(1, max / Math.max(w, h));
        var c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.72));
      };
      img.onerror = function () { reject(new Error('Could not read that photo.')); };
      img.src = url;
    });
  }
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 20 * 1024 * 1024) return reject(new Error('That file is over 20 MB. Add it to Google Drive and paste the link instead.'));
      var r = new FileReader(); r.onload = function () { resolve(r.result); }; r.onerror = function () { reject(new Error('Could not read the file.')); };
      r.readAsDataURL(file);
    });
  }

  sheet.addEventListener('change', function (ev) {
    var el = ev.target;
    if (el.name === 'partId') { $('#partQtyWrap').hidden = !el.value || el.value === '__other'; $('#partOtherWrap').hidden = el.value !== '__other'; }
    if (el.name === 'equip' && $('#formPick')) {
      $('#formPick').hidden = el.value !== '__form';
      var pt = sheet.querySelector('textarea[name=problem]'); if (pt) pt.placeholder = el.value === '__form' ? pt.dataset.formex : MACHINE_PROBLEM_EX;
    }
    if (el.name === 'formCat') sheet.querySelector('select[name=formId]').innerHTML = formOptions(el.value, '');
    if (el.name === 'equip' || el.name === 'formId' || el.name === 'formCat') updateMailWho();
    if (el.id === 'fixedBox') {
      $('#fixedWrap').hidden = !el.checked; updateMailWho();
      var ob = $('#outBox'); if (ob && !ob.disabled) { ob.checked = false; ob.closest('.field').hidden = el.checked; }
      $('#saveBtn').textContent = el.checked ? 'Save to history' : 'Save';
      $('#saveBtn').classList.replace(el.checked ? 'btn-red' : 'btn-green', el.checked ? 'btn-green' : 'btn-red');
      if (el.checked) { var fx = sheet.querySelector('textarea[name=fix]'); if (fx) fx.focus(); }
    }
    if (el.name === 'equip' && $('#newMachine')) { $('#newMachine').hidden = el.value !== '__new'; if (el.value === '__new') $('input[name=newName]').focus(); }
    if (el.matches('[data-photo]') && el.files.length) {
      var files = Array.prototype.slice.call(el.files, 0, 8 - pendingPhotos.length);
      if (el.files.length > files.length) toast('Up to 8 photos.', true);
      Promise.all(files.map(readPhoto)).then(function (list) { pendingPhotos = pendingPhotos.concat(list); renderPrevs(); })
        .catch(function (e) { toast(e.message, true); });
      el.value = '';
    }
    if (el.matches('[data-file]') && el.files[0]) {
      var f = el.files[0];
      (/^image\//.test(f.type) ? readPhoto(f) : readFile(f)).then(function (d) {
        pendingFile = { data: d, name: f.name }; $('#fileName').textContent = f.name;
        var t = sheet.querySelector('input[name=title]'); if (t && !t.value) t.value = f.name.replace(/\.[^.]+$/, '');
      }).catch(function (e) { toast(e.message, true); });
    }
  });

  // Examples on forms (Mark 11/30): one problem / fix pair, taking turns
  var FORM_EX = [['clamp is broken', 'Clamp broken', 'Welded new clamp'], ['core does not expand fully', 'Hinge dirty and worn', 'Cleaned and repaired hinge']];
  var formExN = 0;
  function formEx() { return FORM_EX[(formExN++) % FORM_EX.length]; }
  var MACHINE_PROBLEM_EX = 'Example: water over-batching again, ran to 600 lb';
  function formReport(equip) {
    var fe = equipById(equip), onForm = isForm(fe), ex = formEx();
    openSheet('<h3>Report a problem</h3><div class="sub">' + PLANTS[plant] + '. One line is enough. A photo helps.</div>' +
      // from a form's own page the form is already picked: no lists to go through
      (onForm ? '<div class="picked">Form <b>' + esc(fe.num) + '</b> · ' + esc(fe.form) + '</div><input type="hidden" name="equip" value="__form"><input type="hidden" name="formId" value="' + esc(fe.id) + '">' +
          '<div class="field"><label class="check-line"><input type="checkbox" id="outBox"' + (formOut(fe) ? ' checked disabled' : '') + '> ⛔ Out of service: nobody should use it until it’s fixed</label></div>'
        : '<div class="field"><label>What machine or form?</label>' + equipSelect(equip, true, true) + '</div>') +
      '<div class="field"><label>What’s wrong?</label><textarea name="problem" data-formex="Example: ' + esc(ex[0]) + '" placeholder="' +
        (onForm ? 'Example: ' + esc(ex[0]) : MACHINE_PROBLEM_EX) + '"></textarea></div>' +
      fixedField(onForm) + photoField() + '<div class="mail-who" id="mailWho">' + mailWhoText(onForm ? fe.id : equip) + '</div>', function (v) {
        if (!v.problem) throw new Error('Say what’s wrong.');
        var fixed = alreadyFixed();
        if (fixed && !v.fix) throw new Error('Say what fixed it.');
        var extra = fixed ? { fixed: true, cause: v.cause, fix: v.fix, date: v.fixedOn } : {};
        if (v.equip === '__form') {
          if (!v.formId) throw new Error('Pick which form.');
          var out = !fixed && $('#outBox') && $('#outBox').checked && !$('#outBox').disabled;
          return api('reportIssue', Object.assign({ plant: plant, equip: v.formId, problem: v.problem, out: out, photo: pendingPhotos[0], photos: pendingPhotos }, extra));
        }
        return withMachine(v).then(function (eqId) { return api('reportIssue', Object.assign({ plant: plant, equip: eqId, problem: v.problem, photo: pendingPhotos[0], photos: pendingPhotos }, extra)); });
      });
  }
  // Mark 12/17: "Already fixed" logs a problem straight into the history with its fix, closed, and emails nobody.
  function fixedField(onForm) {
    if (!D.alreadyFixed) return '';
    var ex = onForm ? formEx() : null;
    return '<div class="field fixed-box"><label class="check-line"><input type="checkbox" id="fixedBox"> Already fixed: just save it to the history (no emails)</label>' +
      '<div id="fixedWrap" hidden>' +
      '<div class="field"><label>What fixed it?</label><textarea name="fix" placeholder="Example: ' + (ex ? esc(ex[2]) : 'replaced relay 13K4') + '"></textarea></div>' +
      '<div class="field"><label>What was actually wrong? <span class="hint">(optional)</span></label><input type="text" name="cause" placeholder="Example: ' + (ex ? esc(ex[1]) : 'relay contacts sticking when hot') + '"></div>' +
      '<div class="field"><label>Fixed on</label><input type="date" name="fixedOn" value="' + D.today + '" max="' + D.today + '"></div></div></div>';
  }
  function alreadyFixed() { var b = $('#fixedBox'); return !!(b && b.checked); }
  // Who a new problem will email: the machine's "Problems go to" names, else the plant's Problem alerts list
  function mailWhoText(equipId) {
    if (!D.alertDefault) return '';
    if (alreadyFixed()) return '✉ No emails: it’s saved as fixed.';
    var e = equipById(equipId), who = e && !isForm(e) && e.alertTo ? e.alertTo : (D.alertDefault[plant] || []).join(', ');
    return who ? '✉ Will email: ' + esc(who) : '✉ Nobody is set up to get an email for this.';
  }
  function updateMailWho() {
    var m = $('#mailWho'); if (!m) return;
    var sel = sheet.querySelector('select[name=equip]'), id = sel ? sel.value : '';
    if (id === '__form') { var f = sheet.querySelector('select[name=formId]'); id = f ? f.value : ''; }
    m.innerHTML = mailWhoText(id);
  }

  function formDone(taskId) {
    var t = D.tasks.find(function (x) { return x.id === taskId; });
    var today = D.today || localToday();
    openSheet('<h3>✓ ' + esc(t.task) + '</h3><div class="sub">' + esc(equipName(t.equip)) + ' · ' + everyText(t) + '</div>' +
      (t.notes ? '<div class="notes" style="margin-bottom:6px">' + linkify(t.notes) + '</div>' : '') +
      // 6.3 tank reading (Mark 12/17): inches on the stick -> gallons from the tank's chart; the reading sets the next check
      (t.gauge ? '<div class="field"><label>Inches on the stick</label><input type="number" name="reading" id="gaugeIn" min="0" max="' + t.gauge.max + '" step="0.5" inputmode="decimal" placeholder="Example: 40">' +
        '<div class="hint" id="gaugeOut" style="margin-top:4px">' + (t.gauge.last ? 'Last reading ' + t.gauge.last.toLocaleString() + ' gal. ' : '') + 'Order at ' + (t.gauge.orderAt || 0).toLocaleString() + ' gal.</div></div>' : '') +
      '<div class="field"><label>Done on</label><input type="date" name="date" value="' + today + '" max="' + today + '"></div>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><input type="text" name="note" placeholder="Anything worth knowing next time"></div>' +
      photoField(), function (v) {
        if (t.gauge && (v.reading === '' || v.reading == null || isNaN(+v.reading))) throw new Error('Type the inches on the stick.');
        return api('completeTask', { taskId: taskId, date: v.date, note: v.note, reading: t.gauge ? v.reading : undefined, photo: pendingPhotos[0], photos: pendingPhotos });
      });
    if (t.gauge) $('#gaugeIn').addEventListener('input', function () {
      var x = +this.value, c = t.gauge.chart, out = $('#gaugeOut');
      if (this.value === '' || isNaN(x) || x < 0 || x > c.length) { out.textContent = 'Order at ' + (t.gauge.orderAt || 0).toLocaleString() + ' gal.'; return; }
      var i = Math.floor(x), lo = i ? c[i - 1] : 0, g = Math.round(i >= c.length ? c[c.length - 1] : lo + (c[i] - lo) * (x - i));
      out.innerHTML = '<b>= ' + g.toLocaleString() + ' gal</b>' + (t.gauge.orderAt && g <= t.gauge.orderAt ? ' · <span style="color:#C8102E;font-weight:700">at the order level</span>' : '');
    });
    $('#saveBtn').textContent = 'Mark done';
    $('#saveBtn').classList.replace('btn-red', 'btn-green');
  }

  function formTaskInfo(taskId) {
    var t = D.tasks.find(function (x) { return x.id === taskId; });
    var st = taskState(t);
    var h = '<h3>' + esc(t.task) + '</h3><div class="sub">' + esc(equipName(t.equip)) + '</div>' +
      '<dl class="facts"><dt>How often</dt><dd>' + everyText(t) + '</dd><dt>Next due</dt><dd><span class="when ' + st.cls + '">' + pretty(t.nextDue) + ' (' + st.text + ')</span></dd>' +
      '<dt>Last done</dt><dd>' + (t.lastDone ? full(t.lastDone) + ' ' + esc(t.lastBy || '') : 'Not yet') + '</dd>' +
      (t.assigned ? '<dt>Assigned to</dt><dd>' + (isMine(t) ? 'You' : esc(t.assigned)) + '</dd>' : '') + '</dl>' +
      (!canDo(t) ? '<div class="assigned-note">Assigned to ' + esc(t.assigned) + '. Only ' + esc(t.assigned) + ' can check this one off. You can still add a note.</div>' : '') +
      (t.notes ? '<div class="notes">' + linkify(t.notes) + '</div>' : '');
    if (D.user.owner) {
      h += '<h3 style="margin-top:18px;font-size:16px">Edit this task\u2019s parameters</h3>' +
        '<div class="sub" style="margin:-4px 0 10px">Section only visible to those with edit permission</div>' +
        '<div class="field"><label>Task</label><input type="text" name="task" value="' + esc(t.task) + '"></div>' +
        '<div class="field"><label>How often</label><div class="inline"><input type="number" min="1" name="every" value="' + esc(t.every) + '">' + unitSelect(t.unit) + '</div></div>' +
        '<div class="field"><label>Next due</label><input type="date" name="nextDue" value="' + esc(t.nextDue) + '"></div>' +
        (D.areas ? '<div class="field"><label>Area <span class="hint">(groups the To-do list)</span></label><select name="area">' +
          (D.areas.indexOf(taskArea(t)) < 0 ? D.areas.concat([taskArea(t)]) : D.areas).map(function (a) {
            return '<option' + (a === taskArea(t) ? ' selected' : '') + '>' + esc(a) + '</option>'; }).join('') + '</select></div>' : '') +
        (D.assign ? '<div class="field"><label>Assigned to <span class="hint">(only they can check it off; everyone still sees it)</span></label>' + peopleSelect(t.assigned, t.plant) + '</div>' : '') +
        '<div class="field"><label>Notes</label><textarea name="notes">' + esc(t.notes || '') + '</textarea></div>' +
        '<button type="button" class="link" data-act="removeTask" data-id="' + esc(t.id) + '">Remove this task</button>';
    } else if (D.taskNotes) { // Mark 11/28: staff can add a dated note, not change or remove notes
      h += '<div class="field" style="margin-top:14px"><label>Add a note <span class="hint">(saved with today\u2019s date and your name)</span></label>' +
        '<div class="inline"><input type="text" id="taskNoteBox" placeholder="Example: use the long hose" enterkeyhint="send">' +
        '<button type="button" class="btn btn-plain" style="margin:0;flex:none" data-act="addTaskNote" data-id="' + esc(t.id) + '">Add</button></div></div>';
    }
    openSheet(h, function (v) {
      if (!D.user.owner) return null;
      var p = { taskId: taskId, task: v.task, every: v.every, unit: v.unit, nextDue: v.nextDue, notes: v.notes };
      if (D.assign) p.assigned = v.assigned;
      if (D.areas) p.area = v.area;
      return api('editTask', p);
    });
    if (!canDo(t)) { $('#saveBtn').hidden = true; $('[data-act=cancel]', sheet).textContent = 'Close'; }
    else if (!D.user.owner) { $('#saveBtn').textContent = 'Mark done'; $('#saveBtn').classList.replace('btn-red', 'btn-green');
      $('form', sheet).onsubmit = function (ev) { ev.preventDefault(); formDone(taskId); }; }
  }

  function addTaskNote(taskId) {
    var box = $('#taskNoteBox'), text = box ? box.value.trim() : '';
    if (!text) { toast('Type a note first.', true); return; }
    showBusy('Saving…');
    api('addTaskNote', { taskId: taskId, text: text }).then(function (r) { hideBusy(); toast(r.message); formTaskInfo(taskId); })
      .catch(function (e) { hideBusy(); toast(e.message, true); });
  }
  // Enter in the note box adds the note (instead of submitting the sheet as "Mark done")
  sheet.addEventListener('keydown', function (ev) {
    if (ev.target.id === 'taskNoteBox' && ev.key === 'Enter') { ev.preventDefault(); var b = sheet.querySelector('[data-act=addTaskNote]'); if (b) b.click(); }
  });

  function formAddTask(equip) {
    openSheet('<h3>Add a recurring task</h3><div class="sub">' + PLANTS[plant] + '. It will show up on the To do list when it comes due.</div>' +
      '<div class="field"><label>What needs doing?</label><input type="text" name="task" placeholder="Example: Grease conveyor bearings"></div>' +
      '<div class="field"><label>Which machine?</label>' + equipSelect(equip, true) + '</div>' +
      '<div class="field"><label>How often?</label><div class="inline"><input type="number" min="1" name="every" value="1">' + unitSelect('months') + '</div></div>' +
      '<div class="field"><label>First due <span class="hint">(blank = one interval from today)</span></label><input type="date" name="firstDue"></div>' +
      (D.user.owner && D.assign ? '<div class="field"><label>Assigned to <span class="hint">(blank = anyone at the plant)</span></label>' + peopleSelect('', plant) + '</div>' : '') +
      '<div class="field"><label>Notes <span class="hint">(optional: grease type, part #…)</span></label><input type="text" name="notes"></div>', function (v) {
        if (!v.task) throw new Error('Type what needs doing.');
        return withMachine(v).then(function (eqId) { 
          return api('addTask', { plant: plant, equip: eqId, task: v.task, every: v.every, unit: v.unit, firstDue: v.firstDue, notes: v.notes, assigned: v.assigned || '' }); });
      });
  }

  function formNote(equip) {
    openSheet('<h3>Add a note or photo</h3><div class="sub">' + esc(equipName(equip)) + '. For service visits, repairs, anything worth remembering.</div>' +
      '<div class="field"><label>Type</label><select name="type"><option value="Note">Note</option><option value="Service">Service visit (outside company)</option></select></div>' +
      '<div class="field"><label>What happened?</label><textarea name="text"></textarea></div>' +
      '<div class="field"><label>Who did it? <span class="hint">(blank = you)</span></label><input type="text" name="by" placeholder="Example: Reliance"></div>' +
      '<div class="field"><label>Date</label><input type="date" name="date" value="' + D.today + '" max="' + D.today + '"></div>' +
      photoField(), function (v) {
        if (!v.text && !pendingPhotos.length) throw new Error('Type a note or add a photo.');
        return api('addNote', { plant: plant, equip: equip, type: v.type, text: v.text, by: v.by, date: v.date, photo: pendingPhotos[0], photos: pendingPhotos });
      });
  }

  function formDoc(equip) {
    openSheet('<h3>Add a document</h3><div class="sub">' + esc(equipName(equip)) + '. Manual, drawing, lube chart, wiring diagram…</div>' +
      '<div class="field"><label>File</label><label class="btn btn-plain" style="margin:0">📎 Pick a file<input type="file" data-file hidden></label> <span id="fileName" class="sub"></span></div>' +
      '<div class="field"><label>…or paste a link <span class="hint">(Google Drive, website)</span></label><input type="url" name="link" placeholder="https://"></div>' +
      '<div class="field"><label>Name</label><input type="text" name="title" placeholder="Example: Teka lube chart"></div>', function (v) {
        if (!pendingFile && !v.link) throw new Error('Pick a file or paste a link.');
        return api('addDoc', { plant: plant, equip: equip, title: v.title, link: v.link,
          file: pendingFile && pendingFile.data, fileName: pendingFile && pendingFile.name });
      });
  }

  function formCheck(id) {
    openSheet('<h3>What did you check?</h3><div class="sub">Even “checked X, it was fine” helps the next person.</div>' +
      '<div class="field"><textarea name="text" placeholder="Example: relay 13K4 LED goes off correctly"></textarea></div>' + photoField(), function (v) {
        if (!v.text) throw new Error('Type what you checked.');
        return api('addCheck', { issueId: id, text: v.text, photo: pendingPhotos[0], photos: pendingPhotos });
      });
  }

  function formClose(id) {
    var xi = D.issues.find(function (i) { return i.id === id; }), onForm = isForm(xi && equipById(xi.equip)), ex = onForm ? formEx() : null;
    openSheet('<h3>✓ Close out the problem</h3><div class="sub">This is what makes the history useful next time.</div>' +
      '<div class="field"><label>What was actually wrong?</label><textarea name="cause" placeholder="Example: ' + (ex ? esc(ex[1]) : 'relay contacts sticking when hot') + '"></textarea></div>' +
      '<div class="field"><label>What fixed it?</label><textarea name="fix" placeholder="Example: ' + (ex ? esc(ex[2]) : 'replaced relay 13K4') + '"></textarea></div>' +
      sparePartField(D.issues.find(function (i) { return i.id === id; })) + backInField(id) +
      photoField('Photo of the fix'), function (v) {
        if (!v.fix) throw new Error('Say what fixed it.');
        var pid = v.partId && v.partId !== '__other' ? v.partId : '';
        if (v.partId === '__other' && !v.part) throw new Error('Type which part you used, or pick No.');
        return api('closeIssue', { issueId: id, cause: v.cause, fix: v.fix, part: pid ? '' : v.part, partId: pid, partQty: pid ? v.partQty : '',
          backIn: !!($('#backInBox') && $('#backInBox').checked),
          photo: pendingPhotos[0], photos: pendingPhotos });
      });
    $('#saveBtn').textContent = 'Close out'; $('#saveBtn').classList.replace('btn-red', 'btn-green');
  }

  // Closing a problem on a form that is out of service: put it back in service (checked unless they uncheck it).
  function backInField(issueId) {
    var x = D.issues.find(function (i) { return i.id === issueId; }), e = x && equipById(x.equip);
    if (!formOut(e)) return '';
    return '<div class="field"><label class="check-line"><input type="checkbox" id="backInBox" checked> Put form ' + esc(e.num) + ' back in service</label></div>';
  }
  function formOutSheet(id, out) {
    var e = equipById(id);
    openSheet('<h3>' + (out ? '⛔ Out of service: ' : '✓ Back in service: ') + esc(e.num) + '</h3><div class="sub">' + esc(e.form) + '. ' +
      (out ? 'Everyone sees it in red so nobody uses it. If something is broken, Report problem is better: it does this too and Doug gets the details.' : 'Fixed and ready to use again.') + '</div>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><input type="text" name="note" placeholder="' + (out ? 'Example: waiting on new bulkhead' : 'Example: welded the crack') + '"></div>', function (v) {
        return api('formStatus', { id: id, out: out, note: v.note });
      });
    if (!out) $('#saveBtn').classList.replace('btn-red', 'btn-green');
  }
  // Owners add forms (one or several copies at once) and change a form's category, name, Form # and notes.
  function formFormEdit(id, cat, copyOf) {
    var e = id ? equipById(id) : copyOf ? equipById(copyOf) : { cat: cat || '', form: '', num: '', notes: '' };
    var all = formsHere(), uniq = function (a) { return a.filter(function (x, i) { return x && a.indexOf(x) === i; }).sort(function (p, q) { return p.localeCompare(q, undefined, { numeric: true }); }); };
    var cats = uniq((D.formCats || []).concat(all.map(function (x) { return x.cat; }))), names = uniq(all.map(function (x) { return x.form; }));
    openSheet('<h3>' + (id ? 'Edit form ' + esc(e.num) : copyOf ? 'Another copy of ' + esc(e.form) : 'Add a form at ' + PLANTS[plant]) + '</h3>' +
      '<datalist id="formCatList">' + cats.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '<datalist id="formNameList">' + names.map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
      '<div class="field"><label>Category <span class="hint">(its section on the Forms page)</span></label><input type="text" name="cat" list="formCatList" value="' + esc(e.cat === 'Other' ? '' : e.cat) + '" placeholder="Example: 3x4"></div>' +
      '<div class="field"><label>Form <span class="hint">(copies share this name)</span></label><input type="text" name="form" list="formNameList" value="' + esc(e.form) + '" placeholder="Example: 3x4 box culvert"></div>' +
      (id ? '' : '<div class="field"><label>How many?</label><input type="number" name="count" min="1" max="30" value="1"></div>') +
      '<div class="field"><label>Form # <span class="hint">(the label on it; blank = the app numbers it)</span></label><input type="text" name="num" value="' + esc(id ? e.num : '') + '" placeholder="Example: 3X4-05"></div>' +
      '<div class="field"><label class="check-line"><input type="checkbox" id="labeledBox"' + (id && !e.needsLabel ? ' checked' : '') + '> The Form # is marked on the form</label></div>' +
      '<div class="field"><label>Notes <span class="hint">(optional)</span></label><textarea name="notes">' + esc(id ? e.notes || '' : '') + '</textarea></div>' +
      (id ? '<button type="button" class="link" data-act="removeForm" data-id="' + esc(id) + '">Remove this form (scrapped or sold)</button>' : ''), function (v) {
        if (!v.form) throw new Error('Name the form (example: 3x4 box culvert).');
        var body = { id: id || '', plant: plant, cat: v.cat, form: v.form, num: v.num, notes: v.notes, labeled: $('#labeledBox').checked };
        if (!id) body.count = v.count;
        return api('formSave', body).then(function (r) {
          if (!id && r.id && Number(v.count || 1) === 1) { stack.push({ kind: 'equip', id: r.id }); render(); }
          return r;
        });
      }, { wait: !id });
  }

  function formReopen(id) {
    openSheet('<h3>Reopen this problem</h3><div class="field"><label>What happened?</label><input type="text" name="text" placeholder="Example: did it again today"></div>', function (v) {
      return api('reopenIssue', { issueId: id, text: v.text });
    });
  }

  function formMove(id) {
    var e = equipById(id);
    openSheet('<h3>Move ' + esc((String(e.name).match(/\bH-\w+/) || [e.name])[0]) + '</h3><div class="sub">Now at: ' + esc(e.position || 'not set') + (e.location ? ' (' + esc(e.location) + ')' : '') + '</div>' +
      '<div class="field"><label>New position ID <span class="hint">(example R2-P3 or BR1-H1)</span></label><input type="text" name="position" value="' + esc(e.position || '') + '"></div>' +
      '<div class="field"><label>Description <span class="hint">(example Rail #2, Position 3)</span></label><input type="text" name="location" value="' + esc(e.location || '') + '"></div>', function (v) {
        return api('moveHoist', { id: id, position: v.position, location: v.location });
      });
  }

  // Purchased (5.1, Mark 12/11: track how old each hoist is): "2026-10-20", "2026-10" or "2005" -> "Oct 2026 (2 months old)"
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function boughtText(b) {
    var m = String(b || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/);
    if (!m) return b || '';
    var t = D.today.split('-'), y = +m[1], mo = m[2] ? +m[2] : 0;
    var shown = m[3] ? full(b) : mo ? MONTHS[mo - 1] + ' ' + y : String(y);
    var months = mo ? (+t[0] - y) * 12 + (+t[1] - mo) : (+t[0] - y) * 12;
    var age = months < 1 ? 'new' : months < 24 ? months + ' month' + (months === 1 ? '' : 's') + ' old' : (mo ? '' : 'about ') + Math.floor(months / 12) + ' years old';
    return shown + ' (' + age + ')';
  }
  function boughtInput(b) { var m = String(b || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/); return !m ? (b || '') : m[3] ? full(b) : m[2] ? (+m[2]) + '/' + m[1] : m[1]; }

  function formEquip(id) {
    var e = id ? equipById(id) : { name: '', type: '', location: '', model: '', serial: '', notes: '', bought: '' };
    var types = EQUIP_TYPES;
    openSheet('<h3>' + (id ? 'Edit ' + esc(e.name) : 'Add equipment at ' + PLANTS[plant]) + '</h3>' +
      '<div class="field"><label>Name</label><input type="text" name="name" value="' + esc(e.name) + '"></div>' +
      // a hoist stays a hoist (Mark 11/29): no Type picker when editing one
      (id && e.type === 'Hoist' ? '' : '<div class="field"><label>Type</label><select name="type">' + types.map(function (t) { return '<option' + (t === e.type ? ' selected' : '') + '>' + t + '</option>'; }).join('') + '</select></div>') +
      '<div class="field"><label>Location</label><input type="text" name="location" value="' + esc(e.location) + '"></div>' +
      '<div class="field"><label>Make / model</label><input type="text" name="model" value="' + esc(e.model) + '"></div>' +
      '<div class="field"><label>Serial #</label><input type="text" name="serial" value="' + esc(e.serial) + '"></div>' +
      '<div class="field"><label>Purchased <span class="hint">(like 10/2026, 10/20/2026, or just the year: 2005)</span></label><input type="text" name="bought" value="' + esc(boughtInput(e.bought)) + '"></div>' +
      '<div class="field"><label>Notes</label><textarea name="notes">' + esc(e.notes) + '</textarea></div>', function (v) {
        if (!v.name) throw new Error('Name the equipment.');
        return id ? api('editEquipment', Object.assign({ id: id }, v)) : api('addEquipment', Object.assign({ plant: plant }, v)).then(function (r) {
          if (r.id) { stack = [{ kind: 'equip', id: r.id }]; render(); } return r;
        });
      }, { wait: !id });
  }

  // ------------------------------------------------------------ photo viewer (full screen, pinch to zoom)
  var viewer = null;
  function bigUrl(link) { return /^drawings\//.test(link) ? link : thumbUrl(link).replace('sz=w800', 'sz=w2400'); }
  function openViewer(links, i) {
    viewer = { links: links, i: i, s: 1, x: 0, y: 0 };
    var el = document.createElement('div');
    el.className = 'viewer'; el.id = 'viewer';
    el.innerHTML = '<img id="vImg" alt="Photo"><div class="v-top"><span id="vCount"></span><button type="button" data-act="vClose" aria-label="Close">×</button></div>' +
      (links.length > 1 ? '<button type="button" class="v-nav v-prev" data-act="vPrev" aria-label="Previous">‹</button><button type="button" class="v-nav v-next" data-act="vNext" aria-label="Next">›</button>' : '') +
      '<div class="v-hint">Pinch or double-tap to zoom</div>';
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    showViewerImg(); bindZoom($('#vImg'));
    history.pushState({ viewer: 1 }, '');
  }
  function showViewerImg() {
    var v = viewer; v.s = 1; v.x = 0; v.y = 0;
    var img = $('#vImg'); img.src = bigUrl(v.links[v.i]); applyZoom();
    $('#vCount').textContent = v.links.length > 1 ? (v.i + 1) + ' of ' + v.links.length : '';
  }
  function applyZoom() { var v = viewer; if (v) $('#vImg').style.transform = 'translate(' + v.x + 'px,' + v.y + 'px) scale(' + v.s + ')'; }
  function closeViewer(fromBack) {
    var el = $('#viewer'); if (!el) return;
    el.remove(); document.body.style.overflow = ''; viewer = null;
    if (!fromBack) history.back();
  }
  window.addEventListener('popstate', function () { if (viewer) closeViewer(true); });
  function bindZoom(img) {
    var pts = {}, start = null, lastTap = 0;
    function list() { return Object.keys(pts).map(function (k) { return pts[k]; }); }
    function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
    img.addEventListener('pointerdown', function (e) {
      img.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var p = list(), v = viewer;
      start = { s: v.s, x: v.x, y: v.y, p: p.map(function (q) { return { x: q.x, y: q.y }; }), d: p.length > 1 ? dist(p[0], p[1]) : 0 };
      var now = Date.now();
      if (p.length === 1 && now - lastTap < 300) { v.s = v.s > 1 ? 1 : 2.5; v.x = 0; v.y = 0; applyZoom(); start = null; }
      lastTap = now;
    });
    img.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId] || !start) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var p = list(), v = viewer;
      if (p.length > 1 && start.d) {
        v.s = Math.min(6, Math.max(1, start.s * dist(p[0], p[1]) / start.d));
      } else if (p.length === 1 && v.s > 1) {
        v.x = start.x + (p[0].x - start.p[0].x); v.y = start.y + (p[0].y - start.p[0].y);
      }
      if (v.s === 1) { v.x = 0; v.y = 0; }
      applyZoom();
    });
    function up(e) {
      var v = viewer; if (!v) return;
      var moved = start && start.p.length === 1 && pts[e.pointerId] ? pts[e.pointerId].x - start.p[0].x : 0;
      delete pts[e.pointerId];
      // swipe left/right to change photo when not zoomed
      if (v.s === 1 && v.links.length > 1 && Math.abs(moved) > 60) { v.i = (v.i + (moved < 0 ? 1 : -1) + v.links.length) % v.links.length; showViewerImg(); }
      var p = list(); start = p.length ? { s: v.s, x: v.x, y: v.y, p: p, d: p.length > 1 ? dist(p[0], p[1]) : 0 } : null;
    }
    img.addEventListener('pointerup', up); img.addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------ who uses the app (Mark 12/9, owners see it)
  // After the app has loaded it sends one small "ping" on the side, so it never slows anything down.
  // An "open" counts when the app starts or comes back after 30+ minutes away. The ping also says which sections the
  // person looked at today (each section is sent once a day). The Sheet keeps one Usage row per person per day.
  var USAGE_GAP = 30 * 60 * 1000, usageData = null, usageErr = '';
  function usageState() {
    var u = null; try { u = JSON.parse(store('monarch_usage') || 'null'); } catch (e) { u = null; }
    var d = localToday();
    if (!u || u.day !== d) u = { day: d, sent: {}, todo: {}, seen: u && u.seen || 0 };
    return u;
  }
  function usageNote(sec) {
    if (!D || !D.usage || QRMODE || !sec || sec === 'home') return; // Home isn't a section on the usage chart
    var u = usageState(); if (u.sent[sec] || u.todo[sec]) return;
    u.todo[sec] = 1; store('monarch_usage', JSON.stringify(u));
  }
  function usagePing(away) {
    if (!D || !D.usage || D.user.contractor || QRMODE || !API || !TOKEN) return;
    var u = usageState(), open = !away && Date.now() - (u.seen || 0) >= USAGE_GAP, secs = Object.keys(u.todo);
    u.seen = Date.now();
    if (!open && !secs.length) { store('monarch_usage', JSON.stringify(u)); return; }
    secs.forEach(function (s) { u.sent[s] = 1; }); u.todo = {};
    store('monarch_usage', JSON.stringify(u));
    var body = JSON.stringify({ action: 'ping', u: TOKEN, open: open, secs: secs });
    try {
      if (away && navigator.sendBeacon) { navigator.sendBeacon(API, new Blob([body], { type: 'text/plain;charset=utf-8' })); return; }
      fetch(API, { method: 'POST', redirect: 'follow', keepalive: true, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: body }).catch(function () {});
    } catch (e) { /* fine: this is only for the usage chart */ }
  }
  function usageAway() { usagePing(true); }
  function fetchUsage() {
    usageErr = '';
    api('usage').then(function (r) { usageData = r.usage; render(); }, function (e) { usageErr = friendlyErr(e); render(); });
  }
  function usageLast(p, T, short) {
    if (!p.last) return short ? 'Never' : 'Never opened';
    var n = days(p.last, T);
    return n <= 0 ? 'Today' + (p.lastTime && !short ? ' ' + esc(p.lastTime) : '') : n === 1 ? 'Yesterday' : n < 30 ? n + ' days ago' : 'Last ' + full(p.last);
  }
  function usagePage() {
    var h = '<button class="back" data-act="back">‹ Back</button><h1 class="detail-h">Who’s using the app</h1>';
    if (usageErr) return h + '<div class="empty">Couldn’t load it: ' + esc(usageErr) + '<br><br><button class="btn btn-plain" data-act="openUsage">Try again</button></div>';
    if (!usageData) return h + '<div class="loading">Loading…</div>';
    var T = usageData.today, cols = [];
    for (var i = 13; i >= 0; i--) cols.push(addDaysYmd(T, -i));
    var within = function (p, n) { return Object.keys(p.days).filter(function (d) { return days(d, T) < n; }); };
    var ppl = usageData.people.slice().sort(function (a, b) {
      return String(b.last).localeCompare(String(a.last)) || within(b, 30).length - within(a, 30).length || a.name.localeCompare(b.name);
    });
    var wk = ppl.filter(function (p) { return within(p, 7).length; }).length, mo = ppl.filter(function (p) { return within(p, 30).length; }).length;
    h += '<div class="usage-sum"><div><b>' + wk + '</b> of ' + ppl.length + '<span>used it in the last 7 days</span></div>' +
         '<div><b>' + mo + '</b> of ' + ppl.length + '<span>used it in the last 30 days</span></div></div>';
    h += '<h2>Last 2 weeks</h2><div class="card usage-grid"><div class="ug-row ug-head"><span class="ug-name"></span>' +
      cols.map(function (d) { var wd = new Date(utc(d)).getUTCDay(); return '<span class="ug-cell' + (wd === 0 ? ' sun' : '') + '">' + 'SMTWTFS'.charAt(wd) + '</span>'; }).join('') +
      '<span class="ug-n">7d</span><span class="ug-n">30d</span></div>' +
      ppl.map(function (p) {
        return '<div class="ug-row"><span class="ug-name">' + esc(p.name) + '<small>' + usageLast(p, T, true) + '</small></span>' +
          cols.map(function (d) {
            var n = p.days[d] || 0;
            return '<span class="ug-cell"><i class="ug-l' + Math.min(n, 3) + '" title="' + full(d) + ': ' + (n ? 'opened ' + n + (n === 1 ? ' time' : ' times') : 'not used') + '"></i></span>';
          }).join('') +
          '<span class="ug-n">' + within(p, 7).length + '</span><span class="ug-n">' + within(p, 30).length + '</span></div>';
      }).join('') + '</div>' +
      '<div class="sub" style="margin-top:6px">Each square is a day; darker means opened more times that day. 7d and 30d = how many days they used it.</div>';
    h += '<h2>Last 30 days</h2><div class="card">' + ppl.map(function (p) {
      var opens = within(p, 30).reduce(function (a, d) { return a + p.days[d]; }, 0);
      var secs = Object.keys(p.secs).sort(function (a, b) { return p.secs[b] - p.secs[a] || a.localeCompare(b); }).filter(function (s) { return s !== 'Usage'; });
      return '<div class="row"><span class="main"><div class="title">' + esc(p.name) + ' <span class="pill">' + esc(p.plant === 'Both' ? 'Both plants' : PLANTS[p.plant] || p.plant) + '</span></div>' +
        '<div class="meta">' + usageLast(p, T) + (opens ? ' · opened ' + opens + (opens === 1 ? ' time' : ' times') : '') +
        (p.logged ? ' · ' + p.logged + (p.logged === 1 ? ' thing' : ' things') + ' logged' : '') + '</div>' +
        (secs.length ? '<div class="meta">Uses: ' + secs.map(esc).join(', ') + '</div>' : '') + '</span></div>';
    }).join('') + '</div>' +
    '<div class="sub" style="margin-top:6px">From the Usage tab in the Google Sheet (one row per person per day). “Logged” counts their entries on the History tab.</div>';
    return h;
  }

  // ------------------------------------------------------------ Inventory: yard stock (Mark 12/9)
  // Mark's Monarch Inventory app, now a tab of Monarch Live. Works the same as before: Stock, Yard walk, Requests,
  // Paste sheet. Item IDs (nb-001) stay, so paper count sheets still paste. Every yard is visible to everyone who
  // has Inventory; the red bar at the top switches yards while on this tab.
  var DAY = 864e5;
  var yard = store('monarch_yard') || '';
  var stockSub = store('monarch_stocksub') || 'stock';           // stock | walk | requests | sheet
  var stockQ = '', stockFilter = 'all', walkFilter = 'todo';
  var stockOpenSecs = {}; try { stockOpenSecs = JSON.parse(store('monarch_stockopen') || '{}') || {}; } catch (e) { stockOpenSecs = {}; }
  var stockPend = {};                                               // counts saved but not back from the Sheet yet
  var pasteText = '', review = null;

  function sNum(v) { return typeof v === 'number' && isFinite(v); }
  function sStart() { var d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function sAgo(t) {
    if (!t) return 'never';
    var d = Math.floor((sStart() - new Date(t).setHours(0, 0, 0, 0)) / DAY);
    if (d <= 0) return 'today'; if (d === 1) return 'yesterday';
    if (d < 14) return d + ' days ago'; if (d < 60) return Math.round(d / 7) + ' weeks ago';
    return Math.round(d / 30) + ' months ago';
  }
  function sDate(t) { var d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + '/' + String(d.getFullYear()).slice(2); }
  function sFmt(v) { return v === null || v === undefined || v === '' ? '—' : String(v); }
  function sParse(s) { s = String(s == null ? '' : s).trim(); if (s === '') return null; return /^\d+(\.\d+)?$/.test(s) ? Number(s) : s.slice(0, 40); }
  function sWho(name, via) { if (!name || via === 'count sheet') return 'paper count'; return sameName(name, D.user.name) ? 'you' : name; }
  function sLow(it) { return sNum(it.count) && sNum(it.min) && it.count <= it.min; }
  function sStale(it) { return (it.updatedAt ? Math.floor((Date.now() - it.updatedAt) / DAY) : 9999) > ((D.stock && D.stock.staleDays) || 14); }
  function sToday(it) { return (it.updatedAt || 0) >= sStart(); }
  function stockAll() { return (D && D.stock && D.stock.items) || []; }
  // Mark 12/12: Inventory shows only the plants on your Users row (Both = both)
  function myYards() { var ps = (D && D.user.plants || []).filter(function (p) { return p === 'NBT' || p === 'ST'; }); return ps.length ? ps : ['NBT', 'ST']; }
  function yardNow() { var ys = myYards(); if (ys.indexOf(yard) < 0) yard = ys[0]; return yard; }
  function yardList() { var y = yardNow(); return stockAll().filter(function (i) { return i.yard === y; }).sort(function (a, b) { return (a.order || 0) - (b.order || 0); }); }
  function stockById(id) { return stockAll().find(function (i) { return i.id === id; }); }
  function reqYards() { return (D.stock && D.stock.reqYards) || ['NBT', 'ST']; }
  function stockRequests() {
    var ys = reqYards();
    return stockAll().filter(function (i) { return i.request && ys.indexOf(i.yard) >= 0; }).sort(function (a, b) { return (a.request.at || 0) - (b.request.at || 0); });
  }
  function sMatch(it, q) {
    if (!q) return true;
    var hay = (it.section + ' ' + it.name + ' ' + (it.note || '') + ' ' + it.id).toLowerCase().replace(/[“”]/g, '"');
    return q.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function bySection(list) {
    var out = [], cur = null;
    list.forEach(function (it) { if (!cur || cur.name !== it.section) { cur = { name: it.section, items: [] }; out.push(cur); } cur.items.push(it); });
    return out;
  }
  // The Sheet's answer, with counts still on their way kept as typed (so a yard walk doesn't jump back)
  function setStock(s) {
    if (!D || !s) return;
    Object.keys(stockPend).forEach(function (id) {
      var it = s.items.find(function (i) { return i.id === id; }), p = stockPend[id];
      if (it) { it.count = p.count; it.updatedAt = p.at; it.updatedBy = D.user.name; it.updatedVia = 'app'; it.request = null; }
    });
    D.stock = s;
    if (!QRMODE) { try { localStorage.setItem('monarch_data', JSON.stringify(D)); } catch (e) { /* fine */ } }
    render();
  }
  function stockSubs() {
    var s = D.stock || {}, out = [['stock', 'Stock']];
    if (s.walk !== false) out.push(['walk', 'Yard walk']);
    if (reqYards().length) out.push(['requests', 'Requests']);
    if (s.paste) out.push(['sheet', 'Paste sheet']);
    return out;
  }

  function stockRow(it, mode) {
    var low = sLow(it), req = !!it.request, today = sToday(it);
    var cls = 'row stock-row' + (mode === 'walk' ? (today ? ' done-today' : '') : low ? ' overdue' : req ? ' soon' : '');
    var meta = sAgo(it.updatedAt) + ' · ' + esc(sWho(it.updatedBy, it.updatedVia));
    if (mode !== 'walk' && sStale(it)) meta = '<span class="old">' + meta + '</span>';
    if (mode === 'req') meta = 'Asked by ' + esc(sWho(it.request.by)) + ' ' + sAgo(it.request.at) + (it.request.note ? ' · “' + esc(it.request.note) + '”' : '');
    if (it.perDay > 0 && mode !== 'req') meta += ' · makes ' + it.perDay + '/day';
    if (it.note && mode !== 'req') meta += ' · ' + esc(it.note);
    var pills = (req && mode !== 'req' ? ' <span class="pill amber">Count wanted</span>' : '') + (low && mode !== 'walk' ? ' <span class="pill red">Low</span>' : '');
    var top = mode === 'req' ? '<div class="meta" style="margin:0 0 2px">' + esc(PLANTS[it.yard] || it.yard) + ' · ' + esc(it.section) + '</div>' : '';
    var q = it.count, qcls = q === null || q === undefined || q === '' ? ' none' : sNum(q) ? (low ? ' low' : '') : ' words';
    return '<button class="' + cls + '" data-act="stockItem" data-id="' + esc(it.id) + '" data-mode="' + mode + '">' +
      (mode === 'walk' ? '<span class="walk-check" aria-label="' + (today ? 'Counted today' : 'Not counted today') + '">✓</span>' : '') +
      '<span class="main">' + top + '<div class="title">' + esc(it.name) + pills + '</div><div class="meta">' + meta + '</div></span>' +
      '<span class="qty' + qcls + '">' + esc(sFmt(q)) + '</span></button>';
  }
  function splitTop() { var el = document.getElementById('split'); if (el && el.getBoundingClientRect().top < 70) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 84); }
  function stockSecKey(name) { return yardNow() + '|' + name; }
  // PC (Mark 12/9): sections listed down the left of the page, the picked one shown beside it, instead of the long fold-out list.
  var stockPick = {};
  function isWide() { return !!(WIDE && WIDE.matches); }
  function stockSplit(list, mode) {
    var secs = bySection(list), key = yardNow() + '|' + mode;
    var cur = secs.filter(function (g) { return g.name === stockPick[key]; })[0] || secs[0];
    stockPick[key] = cur.name;
    var nav = secs.map(function (g) {
      var tally = mode === 'walk' ? g.items.filter(sToday).length + '/' + g.items.length : g.items.length;
      var dot = mode === 'walk' ? (g.items.every(sToday) ? '<i class="sn-done">✓</i>' : '') :
        (g.items.some(sLow) ? '<i class="sn-dot red" title="Low"></i>' : g.items.some(function (i) { return i.request; }) ? '<i class="sn-dot amber" title="Count wanted"></i>' : '');
      return '<button class="' + (g === cur ? 'on' : '') + '" data-act="stockPick" data-mode="' + mode + '" data-cat="' + esc(g.name) + '">' +
        '<span class="sn-name">' + esc(g.name || 'No section') + '</span>' + dot + '<span class="sn-n">' + tally + '</span></button>';
    }).join('');
    return '<div class="split" id="split"><nav class="sec-nav">' + nav + '</nav><div class="split-body">' +
      '<h2 class="split-h">' + esc(cur.name || 'No section') + ' <span class="count">' + cur.items.length + '</span></h2>' +
      '<div class="card">' + cur.items.map(function (i) { return stockRow(i, mode); }).join('') + '</div></div></div>';
  }
  function stockSecs(list, mode) {
    if (isWide() && !stockQ && list.length) return stockSplit(list, mode);
    var h = '';
    if (!stockQ && list.length) {
      var secs = bySection(list).map(function (g) { return g.name; }), allShut = secs.every(function (s) { return !stockOpenSecs[stockSecKey(s)]; });
      h += '<div class="fold-all"><button class="link" data-act="stockFoldAll" data-id="' + (allShut ? 'open' : 'shut') + '">' + (allShut ? 'Open all sections' : 'Close all sections') + '</button></div>';
    }
    bySection(list).forEach(function (g) {
      var open = !!stockQ || !!stockOpenSecs[stockSecKey(g.name)];
      var tally = mode === 'walk' ? g.items.filter(sToday).length + ' of ' + g.items.length : g.items.length;
      var flags = open || mode === 'walk' ? '' : (g.items.some(sLow) ? ' <span class="pill red">Low</span>' : '') + (g.items.some(function (i) { return i.request; }) ? ' <span class="pill amber">Count wanted</span>' : '');
      h += '<button class="cat-h' + (open ? ' open' : '') + '" data-act="stockSec" data-cat="' + esc(g.name) + '" aria-expanded="' + open + '"><span class="tri">' + (open ? '▾' : '▸') + '</span>' +
        '<span class="cat-name">' + esc(g.name || 'No section') + flags + '</span><span class="count">' + tally + '</span></button>';
      if (open) h += '<div class="card" style="margin-top:6px">' + g.items.map(function (i) { return stockRow(i, mode); }).join('') + '</div>';
    });
    return h;
  }
  function stockPage() {
    if (!D.stock) return '<div class="empty">Inventory isn’t set up in the Sheet yet. Mark: run Monarch > First-time setup, then Import from Monarch Inventory.</div>';
    var subs = stockSubs();
    if (!subs.some(function (s) { return s[0] === stockSub; })) stockSub = 'stock';
    var nReq = stockRequests().length;
    var h = subs.length > 1 ? '<div class="seg" role="tablist">' + subs.map(function (s) {
      return '<button class="' + (s[0] === stockSub ? 'on' : '') + '" data-act="stockSub" data-id="' + s[0] + '">' + s[1] +
        (s[0] === 'requests' && nReq ? ' <b class="seg-n">' + nReq + '</b>' : '') + '</button>';
    }).join('') + '</div>' : '';
    h += miniBtns() + countAskList();
    if (stockSub === 'walk') return h + stockWalk();
    if (stockSub === 'requests') return h + stockReqPage();
    if (stockSub === 'sheet') return h + (review ? stockReview() : stockPastePage());
    return h + stockList();
  }
  function stockList() {
    var all = yardList();
    var add = '<div style="margin-top:18px"><button class="btn btn-plain btn-block" data-act="stockAdd">+ Add an item to ' + esc(PLANTS[yardNow()]) + '</button></div>';
    if (!all.length) return '<div class="empty">No items yet for ' + esc(PLANTS[yardNow()]) + '.</div>' + add;
    var stale = (D.stock.staleDays || 14);
    var chips = [['all', 'Everything', all.length], ['low', 'Low', all.filter(sLow).length], ['req', 'Count wanted', all.filter(function (i) { return i.request; }).length],
                 ['stale', 'Older than ' + stale + ' days', all.filter(sStale).length]];
    var list = all.filter(function (i) { return sMatch(i, stockQ); });
    if (stockFilter === 'low') list = list.filter(sLow);
    if (stockFilter === 'req') list = list.filter(function (i) { return i.request; });
    if (stockFilter === 'stale') list = list.filter(sStale);
    var h = '<input class="search" id="stockSearchBox" type="search" placeholder="Search, e.g. 6&quot; M or lids" value="' + esc(stockQ) + '" autocomplete="off">' +
      '<div class="chips">' + chips.map(function (c) {
        return '<button class="chip' + (stockFilter === c[0] ? ' on' : '') + '" data-act="stockFilter" data-id="' + c[0] + '">' + c[1] + ' <span>' + c[2] + '</span></button>';
      }).join('') + '</div>';
    if (!list.length) h += '<div class="empty">Nothing matches.</div>';
    // a filter shows everything it found, open
    if (stockFilter !== 'all' && !stockQ) h += list.length ? '<div class="card" style="margin-top:10px">' + list.map(function (i) { return stockRow(i, 'stock'); }).join('') + '</div>' : '';
    else h += stockSecs(list, 'stock');
    return h + add;
  }
  function stockWalk() {
    var all = yardList();
    if (!all.length) return '<div class="empty">No items yet for ' + esc(PLANTS[yardNow()]) + '.</div>';
    var done = all.filter(sToday), mine = done.filter(function (i) { return sameName(i.updatedBy, D.user.name); }).length;
    var pct = Math.round(done.length / all.length * 100);
    var list = (walkFilter === 'todo' ? all.filter(function (i) { return !sToday(i); }) : all).filter(function (i) { return sMatch(i, stockQ); });
    var h = '<div class="walk-card"><div class="walk-big">' + done.length + ' <span>of ' + all.length + ' counted today</span></div>' +
      '<div class="walk-bar"><i style="width:' + pct + '%"></i></div><div class="sub">You did ' + mine + ' today. Tap an item to count it. Save takes you straight to the next one.</div></div>' +
      '<div class="chips"><button class="chip' + (walkFilter === 'todo' ? ' on' : '') + '" data-act="walkFilter" data-id="todo">Left to do <span>' + (all.length - done.length) + '</span></button>' +
      '<button class="chip' + (walkFilter === 'all' ? ' on' : '') + '" data-act="walkFilter" data-id="all">Everything <span>' + all.length + '</span></button></div>';
    if (!list.length) return h + '<div class="allgood">' + (walkFilter === 'todo' ? 'Everything at ' + esc(PLANTS[yardNow()]) + ' has been counted today. Nice work.' : 'Nothing matches.') + '</div>';
    return h + stockSecs(list, 'walk');
  }
  function stockReqPage() {
    var reqs = stockRequests();
    var h = '<h2>Counts people want</h2><div class="sub">Saving a count clears the request and emails the person who asked.</div>';
    if (!reqs.length) return h + '<div class="empty">No open requests. To ask for one, tap any item and choose “Ask for a new count”.</div>';
    reqYards().forEach(function (y) {
      var r = reqs.filter(function (i) { return i.yard === y; });
      if (r.length) h += '<div class="group-h">' + esc(PLANTS[y]) + ' <span class="count">' + r.length + '</span></div><div class="card">' + r.map(function (i) { return stockRow(i, 'req'); }).join('') + '</div>';
    });
    return h;
  }

  // ---- one item: count it, ask for a count, low-stock level / per day / note
  function walkNext(after) {
    var all = yardList().filter(function (i) { return sMatch(i, stockQ); }), idx = all.findIndex(function (i) { return i.id === after.id; });
    return all.slice(idx + 1).find(function (i) { return !sToday(i); }) || all.find(function (i) { return !sToday(i) && i.id !== after.id; }) || null;
  }
  function formStockItem(id, mode) {
    var it = stockById(id); if (!it) return;
    var q = it.count, words = !(q === null || q === undefined || sNum(q));
    var h = '<div class="eyebrow">' + esc(PLANTS[it.yard] || it.yard) + ' · ' + esc(it.section) + ' · ' + esc(it.id) + '</div><h3>' + esc(it.name) + '</h3>' +
      '<div class="stock-now"><span class="n' + (words ? ' words' : '') + '">' + esc(sFmt(q)) + '</span><span class="m">counted ' + sAgo(it.updatedAt) +
      (it.updatedAt ? ' (' + sDate(it.updatedAt) + ')' : '') + ' by ' + esc(sWho(it.updatedBy, it.updatedVia)) + '</span></div>';
    if (it.perDay > 0) h += '<div class="sub" style="margin:6px 0 0">We can make about <b>' + it.perDay + '</b> a day.</div>';
    if (it.note) h += '<div class="sub" style="margin:6px 0 0">Note: ' + esc(it.note) + '</div>';
    if (it.request) h += '<div class="order-box amber">' + esc(sWho(it.request.by)).replace(/^./, function (c) { return c.toUpperCase(); }) + ' asked for a new count ' + sAgo(it.request.at) +
      (it.request.note ? ': “' + esc(it.request.note) + '”' : '.') + '</div>';
    h += '<div class="field"><label>New count</label><div class="stepper stock-step">' +
      '<button type="button" class="btn btn-plain" data-act="sStep" data-d="-5">−5</button><button type="button" class="btn btn-plain" data-act="sStep" data-d="-1">−1</button>' +
      '<input type="text" name="count" inputmode="' + (words ? 'text' : 'numeric') + '" value="' + esc(q == null ? '' : q) + '" autocomplete="off">' +
      '<button type="button" class="btn btn-plain" data-act="sStep" data-d="1">+1</button><button type="button" class="btn btn-plain" data-act="sStep" data-d="5">+5</button></div>' +
      '<div class="hint" style="margin-top:6px">Type a number, or words like “2 skids”. <button type="button" class="link" style="padding:0" data-act="sKbd">' + (words ? 'Use number keypad' : 'Type words instead') + '</button></div></div>' +
      '<button type="button" class="btn btn-plain btn-block" data-act="stockSame">Count is still ' + esc(sFmt(q)) + '</button>';
    if (!it.request) h += '<div class="field"><button type="button" class="btn btn-outline btn-block" data-act="stockAsk">Ask for a new count</button>' +
      '<div id="reqForm" hidden style="margin-top:8px"><input type="text" id="reqNote" placeholder="Note (optional), e.g. quoting a job Monday" maxlength="120" class="search">' +
      '<button type="button" class="btn btn-red btn-block" style="margin-top:8px" data-act="stockAskSend" data-id="' + esc(it.id) + '">Send request</button>' +
      '<div class="hint">You’ll get an email when someone counts it.</div></div></div>';
    else h += '<button type="button" class="link" data-act="stockAskCancel" data-id="' + esc(it.id) + '">Cancel this request</button>';
    h += '<div class="field"><label>Recent changes</label><div class="card stock-hist" id="stockHist"><div class="row"><span class="main meta">Loading…</span></div></div></div>' +
      '<details class="stock-more"><summary>Low-stock alert, per day and note</summary>' +
      '<div class="field"><label>Turn red and email the low-stock list at or below</label><input type="number" id="sMin" inputmode="numeric" min="0" value="' + (sNum(it.min) ? it.min : '') + '" placeholder="No alert"></div>' +
      '<div class="field"><label>How many we can make in a day</label><input type="number" id="sPerDay" inputmode="numeric" min="0" value="' + (sNum(it.perDay) ? it.perDay : '') + '" placeholder="Not set"></div>' +
      '<div class="field"><label>Note</label><input type="text" id="sNote" maxlength="120" value="' + esc(it.note || '') + '" placeholder="e.g. 1 needs work"></div>' +
      '<button type="button" class="btn btn-plain btn-block" data-act="stockMeta" data-id="' + esc(it.id) + '">Save these</button></details>';
    openSheet(h, function (v) {
      var val = sParse(v.count);
      stockPend[it.id] = { count: val === null ? '' : val, at: Date.now() };
      var cur = stockById(it.id);
      if (cur) { cur.count = val; cur.updatedAt = Date.now(); cur.updatedBy = D.user.name; cur.updatedVia = 'app'; cur.request = null; }
      var nxt = mode === 'walk' ? walkNext(it) : null;
      var pr = api('stockSave', { itemId: it.id, value: val === null ? '' : val }).then(function (r) {
        delete stockPend[it.id]; if (r && r.stock) setStock(r.stock); return { message: 'Saved ' + it.name + ': ' + sFmt(val) };
      }, function (e) { delete stockPend[it.id]; api('stockLoad').catch(function () {}); throw e; });
      render();
      if (nxt) { stockPick[yardNow() + '|walk'] = nxt.section; setTimeout(function () { formStockItem(nxt.id, 'walk'); }, 30); }
      return pr;
    });
    $('#saveBtn').textContent = mode === 'walk' ? 'Save and go to next' : 'Save count';
    sheet.querySelector('[data-act=cancel]').textContent = mode === 'walk' ? 'Stop' : 'Cancel';
    var cnt = sheet.querySelector('input[name=count]');
    if (mode === 'walk' && !words) setTimeout(function () { try { cnt.focus(); cnt.select(); } catch (e) { /* fine */ } }, 60);
    api('stockHistory', { itemId: it.id }).then(function (r) {
      var el = $('#stockHist'); if (!el) return;
      el.innerHTML = r.history.length ? r.history.map(function (l) {
        return '<div class="row"><span class="main">' + esc(sFmt(l.from)) + ' → <b>' + esc(sFmt(l.to)) + '</b></span><span class="meta">' + (l.at ? sDate(l.at) : '') + ' · ' + esc(sWho(l.by, l.via)) + '</span></div>';
      }).join('') : '<div class="row"><span class="main meta">No changes since the paper count.</span></div>';
    }).catch(function () { var el = $('#stockHist'); if (el) el.parentNode.hidden = true; });
  }
  function stockQuick(action, payload, done) {
    return api(action, payload).then(function (r) { if (r.stock) setStock(r.stock); closeSheet(); toast(r.message || 'Saved.'); if (done) done(); })
      .catch(function (e) { toast(friendlyErr(e), true); });
  }
  function formStockAdd() {
    var y = yardNow(), secs = [];
    yardList().forEach(function (i) { if (secs.indexOf(i.section) < 0) secs.push(i.section); });
    var h = '<div class="eyebrow">' + esc(PLANTS[y]) + '</div><h3>Add an item</h3>' +
      '<div class="field"><label>Section</label><select name="section" id="sAddSec">' + secs.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') +
      '<option value="__new">New section…</option></select><input type="text" name="newsec" id="sAddNewSec" placeholder="New section name" maxlength="60" hidden style="margin-top:8px"></div>' +
      '<div class="field" id="sAfterWrap"><label>Goes after</label><select name="after" id="sAddAfter"></select></div>' +
      '<div class="field"><label>Item name</label><input type="text" name="name" maxlength="80" placeholder="e.g. 4 x 4 w/ 2 x 4 Slot"></div>' +
      '<div class="field"><label>Count now <span class="hint">(leave blank if not counted)</span></label><input type="text" name="count" inputmode="numeric"></div>';
    openSheet(h, function (v) {
      var section = v.section === '__new' ? v.newsec : v.section;
      if (!section || !v.name) throw new Error('Give it a section and a name.');
      var after = v.section === '__new' ? '' : v.after;
      if (after === '__first') { var first = yardList().find(function (i) { return i.section === section; }); after = first ? '^' + first.id : ''; }
      return api('stockAdd', { yard: y, section: section, name: v.name, value: v.count, afterId: after });
    }, { wait: true });
    $('#saveBtn').textContent = 'Add item';
    var sel = $('#sAddSec');
    var fill = function () {
      var inSec = yardList().filter(function (i) { return i.section === sel.value; });
      $('#sAfterWrap').hidden = !inSec.length;
      $('#sAddAfter').innerHTML = inSec.map(function (i, n) { return '<option value="' + esc(i.id) + '"' + (n === inSec.length - 1 ? ' selected' : '') + '>' + esc(i.name) + '</option>'; }).join('') +
        (inSec.length ? '<option value="__first">Put it first</option>' : '');
      $('#sAddNewSec').hidden = sel.value !== '__new';
    };
    if (!secs.length) sel.value = '__new';
    sel.onchange = fill; fill();
  }

  // ---- paste a count sheet (people with Paste count sheets = YES)
  // Claude in the Monarch project reads a photo of the sheet and replies with lines like "nb-001 = 72"
  // ("date: 2026-10-08" first; a ? at the end means hard to read). Every number is shown to check before saving.
  function stockPastePage() {
    return '<h2>Update from a count sheet</h2><div class="sub">Send a photo or PDF of the filled-in sheet to Claude in the Monarch project and ask it for paste lines. Paste what it sends back here. You’ll see every number to check before anything is saved.</div>' +
      '<div class="field"><textarea class="paste" id="pasteBox" placeholder="date: 2026-10-08&#10;nb-001 = 72&#10;nb-002 = 75" autocomplete="off" spellcheck="false">' + esc(pasteText) + '</textarea></div>' +
      '<button class="btn btn-red btn-block" data-act="readPaste">Check these counts</button>';
  }
  function readPaste() {
    var byId = {}; stockAll().forEach(function (i) { byId[i.id.toLowerCase()] = i; });
    var today = localToday(), date = null, rows = [], unmatched = [], seen = {};
    pasteText.split(/\r?\n/).forEach(function (line) {
      line = line.replace(/[`*]/g, '').trim(); if (!line) return;
      var dm = /^date\s*[:=]\s*(\d{4}-\d{2}-\d{2})/i.exec(line);
      if (dm) { date = dm[1]; return; }
      var m = /^((?:nb|st)-[\w]+)\s*[=:|,\t]\s*(.*?)\s*(\?)?\s*$/i.exec(line);
      if (!m) { unmatched.push({ label: line, value: '' }); return; }
      var it = byId[m[1].toLowerCase()];
      if (!it) { unmatched.push({ label: m[1], value: m[2] }); return; }
      if (seen[it.id]) return; seen[it.id] = 1;
      var v = sParse(m[2]);
      rows.push({ id: it.id, value: v === null ? '' : String(v), sure: !m[3], on: !m[3] && v !== null });
    });
    if (!rows.length) { toast('No counts found. Each line should look like nb-001 = 72.', true); return; }
    var ys = []; rows.forEach(function (r) { var y = PLANTS[stockById(r.id).yard]; if (ys.indexOf(y) < 0) ys.push(y); });
    review = { yard: ys.join(' and '), date: date && date <= today ? date : today, rows: rows, unmatched: unmatched };
    render(); window.scrollTo(0, 0);
  }
  function sheetStamp(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return Date.now();
    var noon = new Date(+m[1], +m[2] - 1, +m[3], 12).getTime();
    return noon < sStart() ? noon : Date.now();
  }
  function stockReview() {
    var stamp = sheetStamp(review.date), newer = function (it) { return (it.updatedAt || 0) > stamp; };
    review.rows.forEach(function (r) { var it = stockById(r.id); if (it && newer(it)) r.on = false; });
    var rows = review.rows.filter(function (r) { return stockById(r.id); }).sort(function (a, b) { return (stockById(a.id).order || 0) - (stockById(b.id).order || 0); });
    var changed = rows.filter(function (r) { return String(r.value) !== String(sFmt(stockById(r.id).count)); }).length;
    var nOn = rows.filter(function (r) { return r.on; }).length, nNewer = rows.filter(function (r) { return newer(stockById(r.id)); }).length;
    var two = review.yard.indexOf(' and ') >= 0;
    var h = '<h2>Check the counts</h2><div class="sub">' + rows.length + ' items read for ' + esc(review.yard) + ', ' + changed + ' different from the app. Orange ones were hard to read. Fix any number, untick anything wrong, then save.</div>' +
      '<div class="field"><label>Date the sheet was counted</label><input type="date" id="rvDate" class="search" value="' + esc(review.date) + '"></div>' +
      (nNewer ? '<div class="order-box amber">' + nNewer + (nNewer === 1 ? ' item has' : ' items have') + ' a newer count in the app than this sheet, so ' + (nNewer === 1 ? 'it' : 'they') + ' won’t be saved. Greyed out below.</div>' : '') +
      '<div class="review">';
    rows.forEach(function (r) {
      var it = stockById(r.id), nw = newer(it), same = String(r.value) === String(sFmt(it.count));
      var note = nw ? ' · newer count ' + sDate(it.updatedAt) + ' by ' + esc(sWho(it.updatedBy, it.updatedVia)) + ', not saving' : (r.sure ? '' : ' · hard to read');
      h += '<label class="rv' + (nw ? ' newer' : r.sure ? '' : ' unsure') + '"><input type="checkbox" data-rv="' + esc(r.id) + '"' + (r.on ? ' checked' : '') + (nw ? ' disabled' : '') + '>' +
        '<span class="rv-name">' + esc(it.name) + '<span class="meta">' + (two ? esc(PLANTS[it.yard]) + ' · ' : '') + esc(it.section) + ' · app has ' + esc(sFmt(it.count)) + (same ? ' (same)' : '') + note + '</span></span>' +
        '<input type="text" data-rvv="' + esc(r.id) + '" value="' + esc(r.value) + '" aria-label="Count for ' + esc(it.name) + '"' + (nw ? ' disabled' : '') + '></label>';
    });
    h += '</div>';
    if (review.unmatched.length) h += '<h2>On the sheet but not in the app</h2><div class="sub">Add these as items first if they should be tracked.</div><div class="card">' +
      review.unmatched.map(function (u) { return '<div class="row"><span class="main">' + esc(u.label) + '</span><span class="meta">' + esc(u.value) + '</span></div>'; }).join('') + '</div>';
    h += '<div class="btn-row stock-savebar"><button class="btn btn-red" data-act="pasteSave"' + (nOn ? '' : ' disabled') + '>Save ' + nOn + ' count' + (nOn === 1 ? '' : 's') + '</button>' +
      '<button class="btn btn-plain" data-act="pasteCancel">Cancel</button></div>';
    return h;
  }
  function pasteSave() {
    review.date = ($('#rvDate') || {}).value || review.date;
    var todo = review.rows.filter(function (r) { return r.on; }).map(function (r) { return { id: r.id, value: r.value }; });
    showBusy('Saving counts…');
    api('stockPaste', { rows: todo, date: review.date }).then(function (r) {
      hideBusy(); review = null; pasteText = ''; stockSub = 'stock'; store('monarch_stocksub', 'stock');
      if (r.stock) setStock(r.stock); toast(r.message);
    }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
  }
  // keeps the list fresh while it's open (like the old app): every 30 seconds, not while typing or saving
  setInterval(function () {
    if (!D || !D.sections || !D.sections.stock || tab !== 'stock' || stack.length || document.hidden || !sheetWrap.hidden || QRMODE) return;
    if (stockSub === 'sheet' || jobs.length || Object.keys(stockPend).length) return;
    api('stockLoad').then(function (r) { if (r.stock) setStock(r.stock); }).catch(function () { /* next time */ });
  }, 30000);

  // ---- bottom bar: up to 5 buttons. With more sections than that, the last one is "More" (Mark 12/9).
  var TAB_ORDER = ['home', 'runs', 'todo', 'equipment', 'problems', 'inventory', 'deliveries', 'stock', 'counts', 'production'];
  var TAB_NAMES = { home: 'Home', runs: 'Truck runs', todo: 'To do', equipment: 'Equipment', problems: 'Problems', inventory: 'Parts', deliveries: 'Incoming', stock: 'Inventory', counts: 'Counts', production: 'Production' };
  var BAR_MAX = 5;
  function tabsAllowed() {
    var s = (D && D.sections) || { maint: true };
    if (D && D.user && D.user.contractor) return [];
    var list = TAB_ORDER.filter(function (t) { return t === 'home' ? false : t === 'runs' ? !!s.runs : t === 'deliveries' ? !!s.del : t === 'stock' ? !!s.stock : t === 'counts' ? !!s.counts : t === 'production' ? !!(s.production && prodOn()) : s.maint !== false; });
    return list.length > 1 ? ['home'].concat(list) : list; // someone with one section (Jayden) goes straight to it
  }
  function homeOn() { return tabsAllowed()[0] === 'home'; }
  function barPick() { var p = null; try { p = JSON.parse(store('monarch_bar') || 'null'); } catch (e) { p = null; } return Array.isArray(p) ? p : ['todo', 'inventory', 'deliveries', 'stock']; }
  // PC screens (Mark 12/9): a side menu down the left instead of the bottom bar, with room for every tab, so no "More".
  var WIDE = window.matchMedia ? window.matchMedia('(min-width: 1000px)') : { matches: false };
  if (WIDE.addEventListener) WIDE.addEventListener('change', function () { render(); });
  else if (WIDE.addListener) WIDE.addListener(function () { render(); });
  function barTabs() {
    var all = tabsAllowed();
    if (all.length <= BAR_MAX || (WIDE && WIDE.matches)) return all;
    var pick = barPick().filter(function (t) { return t !== 'home' && all.indexOf(t) >= 0; });
    all.forEach(function (t) { if (t !== 'home' && pick.length < BAR_MAX - 1 && pick.indexOf(t) < 0) pick.push(t); });
    pick = pick.slice(0, BAR_MAX - 1);
    return TAB_ORDER.filter(function (t) { return t === 'home' ? all[0] === 'home' : pick.indexOf(t) >= 0; }); // Home + the 4 they picked
  }
  function tabBadges() {
    return { todo: tasksHere().filter(function (t) { return taskState(t).n < 0; }).length + (D.sections && D.sections.maint === false ? 0 : formsToFix().length), problems: openIssuesHere().length,
             inventory: D.parts ? needsOrder().length : 0, deliveries: D.sections && D.sections.del ? unclaimedHere().length : 0,
             stock: D.stock ? stockRequests().length : 0, counts: cntOn() ? cntDueCount() : 0, production: prodHere('', false).length };
  }
  function formMore() {
    var all = tabsAllowed().filter(function (t) { return t !== 'home'; }), bar = barTabs(), b = tabBadges(), hidden = homeOn() ? [] : all.filter(function (t) { return bar.indexOf(t) < 0; });
    var h = '<h3>' + (homeOn() ? 'Change the bottom bar' : 'More') + '</h3><div class="card" style="margin-top:8px">' + hidden.map(function (t) {
      return '<button type="button" class="row" data-tab="' + t + '"><span class="main"><div class="title">' + TAB_NAMES[t] + '</div></span>' +
        (b[t] ? '<span class="pill red">' + b[t] + '</span>' : '') + '<span class="chev">›</span></button>';
    }).join('') +
      (!homeOn() && D.user.owner && D.usage && !D.user.noStats ? '<button type="button" class="row" data-act="openUsage"><span class="main"><div class="title">Who’s using the app</div></span><span class="chev">›</span></button>' : '') + '</div>' +
      '<div class="field"><label>Your bottom bar <span class="hint">(pick ' + (BAR_MAX - 1) + '; ' + (homeOn() ? 'Home is always there and has the rest' : 'the rest stay here under More') + ')</span></label><div class="card bar-pick">' +
      all.map(function (t) {
        return '<label class="row"><input type="checkbox" data-bar="' + t + '"' + (bar.indexOf(t) >= 0 ? ' checked' : '') + '><span class="main">' + TAB_NAMES[t] + '</span></label>';
      }).join('') + '</div><div class="hint" style="margin-top:6px">Saved on this phone.</div></div>';
    if (D.sections && D.sections.stock) h += invIconHelp();
    openSheet(h, function () {
      var pick = Array.prototype.map.call(sheet.querySelectorAll('input[data-bar]:checked'), function (x) { return x.dataset.bar; });
      if (pick.length !== BAR_MAX - 1) throw new Error('Pick ' + (BAR_MAX - 1) + ' for the bar (you picked ' + pick.length + ').');
      store('monarch_bar', JSON.stringify(pick));
      if (pick.indexOf(tab) < 0 && !stack.length) render(); else render();
      return null;
    });
    $('#saveBtn').textContent = 'Save bar';
    sheet.querySelector('[data-act=cancel]').textContent = 'Close';
  }
  // A second home-screen icon, "Monarch Inventory", that opens this same app straight to Inventory (Mark 12/9)
  function invIconUrl() { return location.origin + location.pathname + '?app=inventory&u=' + encodeURIComponent(TOKEN); }
  function invIconHelp() {
    return '<details class="stock-more"><summary>Add a “Monarch Inventory” icon to this phone</summary>' +
      '<div class="sub" style="margin-top:8px">It opens this same app straight to Inventory. Tap the button, then: iPhone: Share › Add to Home Screen. Android: ⋮ › Add to Home screen.</div>' +
      '<a class="btn btn-plain btn-block" href="' + esc(invIconUrl()) + '">Open Monarch Inventory</a></details>';
  }
  // Opened as Monarch Inventory (or the person only has Inventory): the page names itself that, so
  // "Add to Home Screen" makes an icon called Monarch Inventory that opens straight to Inventory.
  function invBrand() {
    var only = D && D.sections && D.sections.stock && !D.sections.maint && !D.sections.del;
    if (!(APPMODE || only)) return;
    document.title = 'Monarch Inventory';
    var m = document.querySelector('meta[name=apple-mobile-web-app-title]'); if (m) m.content = 'Monarch Inventory';
    var l = document.querySelector('link[rel=manifest]'); if (l && !/inventory/.test(l.getAttribute('href'))) l.setAttribute('href', 'inventory.webmanifest');
    if (!/[?&]app=inventory/.test(location.search) && TOKEN) {
      try { history.replaceState(null, '', location.pathname + '?app=inventory&u=' + encodeURIComponent(TOKEN)); } catch (e) { /* fine */ }
    }
  }

  // ------------------------------------------------------------ Home (Mark 12/25, idea B): what needs YOU first, then a button for every section
  // "Needs you" stays short on purpose: only things this person has to act on, for the plant they're looking at.
  var OWNER_LATE = 7, OTHER_OWNER_LATE = 14; // same days as the overdue emails: Mark at 7, the other owners at 14
  var HOME_ICONS = {
    home: '<path d="M3 11l9-8 9 8v10h-6v-6H9v6H3z"/>', todo: '<path d="M4 12.5l5 5L20 6.5"/>',
    equipment: '<path d="M10.3 4.9V2.1h3.4v2.8l2.1.9 2-2 2.4 2.4-2 2 .9 2.1h2.8v3.4h-2.8l-.9 2.1 2 2-2.4 2.4-2-2-2.1.9v2.8h-3.4v-2.8l-2.1-.9-2 2-2.4-2.4 2-2-.9-2.1H2.1v-3.4h2.8l.9-2.1-2-2 2.4-2.4 2 2z"/><circle cx="12" cy="12" r="3"/>',
    problems: '<path d="M12 3.5L22 20.5H2zM12 10v5M12 17.6v.4"/>',
    inventory: '<g transform="rotate(-45 14 11)"><path d="M1.5 6.2q0-1.2 1.2-1.2H7v12H2.7q-1.2 0-1.2-1.2zM8.2 7.6h3.4v6.8H8.2zM12.7 7.6h2v6.8h-2zM15.8 7.6h2v6.8h-2zM18.9 7.6h2v6.8h-2zM22 7.6h1.6l2 1.6v3.6l-2 1.6H22z"/></g><path fill-rule="evenodd" d="M35.0 16.6L32.0 21.8L26.0 21.8L23.0 16.6L26.0 11.4L32.0 11.4zM26.3 16.6a2.7 2.7 0 1 0 5.4 0a2.7 2.7 0 1 0 -5.4 0z"/>', // bolt and nut (Mark 12/26)
    // a forklift bringing in a skid (Mark picked it 12/26), drawn solid like the truck
    deliveries: '<path fill-rule="evenodd" d="M2 19V11.6q0-1.2 1.2-1.2H7V3.4Q7 2 8.4 2h6.4q1 0 1.3 1l3.3 9.4q.4 1 .4 2V19zM9 4v6.4q0 1 1 1h6.6L14 4z"/><path d="M21.4 1h2v20.4h-2zM23.4 19.8H38v1.6H23.4zM25.4 5.4h11.4v9.4H25.4zM24.6 15.8h13v1.3h-13zM25.4 17.1h2v2h-2zM30.1 17.1h2v2h-2zM34.8 17.1h2v2h-2z"/><circle cx="6.4" cy="20.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="16" cy="20.6" r="2.1" fill="none" stroke="currentColor" stroke-width="1.8"/>',
    stock: '<path fill-rule="evenodd" d="M12.4 17.6h17.4v-3.2h4v8.6h-21.4zM20.40 20.50a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0zM26.40 20.50a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0z"/><path fill-rule="evenodd" d="M7.5 11.4h17.4v-3.2h4v8.6h-21.4zM15.50 14.30a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0zM21.50 14.30a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0z"/><path fill-rule="evenodd" d="M2.6 5.2h17.4v-3.2h4v8.6h-21.4zM10.60 8.10a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0zM16.60 8.10a0.5 0.5 0 1 0 1.0 0a0.5 0.5 0 1 0 -1.0 0z"/>', // stacked curb inlet tops (Mark 12/26)
    // an endwall: 9 inch curb above the wings, pipe opening, dashed step hole (Mark's design 12/28)
    production: '<path fill-rule="evenodd" d="M10.2 3.5H25.8V20.6H10.2zM14 14.9a4 4 0 1 0 8 0a4 4 0 1 0 -8 0zM24.3 15.47A6.33 6.33 0 0 1 23.92 17.12L23.31 16.89A5.67 5.67 0 0 0 23.65 15.41zM23.43 18.14A6.33 6.33 0 0 1 22.37 19.47L21.92 19A5.67 5.67 0 0 0 22.87 17.81zM21.48 20.18L21.24 20.33L21 20.47L20.74 20.6L20.49 20.6L20.22 20.6L19.95 20.6L19.75 20.3L19.99 20.21L20.23 20.12L20.46 20.01L20.69 19.9L20.91 19.77L21.13 19.64zM16.05 20.6L15.78 20.6L15.51 20.6L15.26 20.6L15 20.47L14.76 20.33L14.52 20.18L14.87 19.64L15.09 19.77L15.31 19.9L15.54 20.01L15.77 20.12L16.01 20.21L16.25 20.3zM13.63 19.47A6.33 6.33 0 0 1 12.57 18.14L13.13 17.81A5.67 5.67 0 0 0 14.08 19zM12.08 17.12A6.33 6.33 0 0 1 11.7 15.47L12.35 15.41A5.67 5.67 0 0 0 12.69 16.89zM11.7 14.33A6.33 6.33 0 0 1 12.08 12.68L12.69 12.91A5.67 5.67 0 0 0 12.35 14.39zM12.57 11.66A6.33 6.33 0 0 1 13.63 10.33L14.08 10.8A5.67 5.67 0 0 0 13.13 11.99zM14.52 9.62A6.33 6.33 0 0 1 16.05 8.88L16.25 9.5A5.67 5.67 0 0 0 14.87 10.16zM17.15 8.63A6.33 6.33 0 0 1 18.85 8.63L18.76 9.28A5.67 5.67 0 0 0 17.24 9.28zM19.95 8.88A6.33 6.33 0 0 1 21.48 9.62L21.13 10.16A5.67 5.67 0 0 0 19.75 9.5zM22.37 10.33A6.33 6.33 0 0 1 23.43 11.66L22.87 11.99A5.67 5.67 0 0 0 21.92 10.8zM23.92 12.68A6.33 6.33 0 0 1 24.3 14.33L23.65 14.39A5.67 5.67 0 0 0 23.31 12.91z"/><path d="M1.5 20.6V17L9.6 6.7V20.6zM34.5 20.6V17L26.4 6.7V20.6zM.8 21.2H35.2V23.2H.8z"/>',
    counts: '<path d="M5 4h14v17H5zM9 2.5h6v3H9zM8.5 11h7M8.5 15h7"/>',
    // our straight truck with the boom resting over the cab (Mark picked it 12/26). Solid and wider than the others, see .hi-truck
    runs: '<path d="M1 16.2h30.2v2.4H1z"/><path fill-rule="evenodd" d="M32.2 18.6V10.2q0-1 1-1h3q.8 0 1.1.7l1.6 3.6 3 .8q1.3.4 1.3 1.7v2.6zM34 10.9v3h3l-1.2-3z"/><path d="M3.6 15.4L4.4 6.2 2.2 5V2.2h4.2L33.6 5.6q1 .2 1 1v1.8h-2.2V7.6L8.6 6.2l1 9.2z"/><path d="M12 9.6h8.2v5.8H12zM21.2 9.6h8.2v5.8h-8.2z"/><circle cx="7.5" cy="22.3" r="1.9" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="13" cy="22.3" r="1.9" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="18.5" cy="22.3" r="1.9" fill="none" stroke="currentColor" stroke-width="1.7"/><circle cx="37.6" cy="22.3" r="1.9" fill="none" stroke="currentColor" stroke-width="1.7"/>',
    cart: '<path d="M2.5 4H5l2.5 11h10.5l2.5-8H6"/><circle cx="9" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>'
  };
  // the solid pictures are wider than the line ones: their own box and class
  var WIDE_ICONS = { runs: ['hi-truck', '0 0 44 25.2'], deliveries: ['hi-truck hi-fork', '0 0 40 24'], inventory: ['hi-truck hi-bolt', '0 0 36 24'], stock: ['hi-truck hi-bolt', '0 0 36 24'], production: ['hi-truck hi-bolt', '0 0 36 24'] };
  function homeIcon(k) {
    var w = WIDE_ICONS[k];
    return '<svg class="hi' + (w ? ' ' + w[0] : '') + '" viewBox="' + (w ? w[1] : '0 0 24 24') + '" aria-hidden="true">' + HOME_ICONS[k] + '</svg>';
  }
  function isMark() { return !!(D.user.owner && /^mark\b/i.test(D.user.name || '')); } // order requests and count orders go to him
  function sinceText(ymd) { var n = isYmd(ymd) ? days(ymd, D.today) : 0; return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; }
  function homeNeeds() {
    var out = [], s = D.sections || {}, add = function (icon, cls, act, id, title, meta) { out.push({ icon: icon, cls: cls, act: act, id: id, title: title, meta: meta }); };
    if (s.maint !== false) {
      var late = D.user.owner ? (isMark() ? OWNER_LATE : OTHER_OWNER_LATE) : 0, driver = /^truck driver$/i.test(D.user.role || '');
      tasksHere().filter(function (t) {
        var n = taskState(t).n, rd = t.scan && roundOf(t.id);
        if (rd && rd.mode === 'reliance' && !D.user.owner) return false; // Reliance does those, not the crew
        if (isMine(t)) return n <= 2;                       // yours by name: from 2 days before
        if (D.user.owner) return n <= -late;
        return !t.assigned && !driver && n <= 0;            // anyone's: due today or overdue
      }).sort(function (a, b) { return taskState(a).n - taskState(b).n; }).forEach(function (t) {
        var st = taskState(t), rd = t.scan && roundOf(t.id);
        add('todo', st.n < 0 ? 'red' : 'amber', rd ? 'rounds' : 'task', t.id, rd ? roundLabel(t.task) : t.task, st.text + (rd ? ' · ' + roundCount(rd) + ' of ' + rd.scope.length + ' done' : ''));
      });
      formsToFix().forEach(function (e) { add('equipment', 'red', 'openEquip', e.id, 'Fix form ' + label(e), formOut(e) ? 'Out of service' : 'Problem reported'); });
      if (isMark()) ordersHere().filter(function (o) { return o.status === 'Requested'; }).forEach(function (o) {
        add('cart', 'amber', 'order', o.id, 'Order ' + o.item, (sameName(o.reqBy, D.user.name) ? 'You asked ' : (o.reqBy || 'Someone') + ' asked ') + sinceText(o.requested) + (o.qty ? ' · qty ' + o.qty : ''));
      });
    }
    if (s.del) {
      delsHere().filter(function (x) { return x.status === 'Here' && !x.unclaimed && sameName(x.by, D.user.name) && !sameName(x.recBy, D.user.name) && Date.now() - x.arrived < 2 * 864e5; }).sort(byArrived)
        .forEach(function (x) { add('deliveries', '', 'delOpen', x.id, x.item + ' came in', whereText(x) + ' · ' + timeText(x.arrived)); });
      if (s.add !== false) unclaimedHere().filter(function (x) { return !sameName(x.recBy, D.user.name); }).sort(byArrived).forEach(function (x) { add('deliveries', 'amber', 'delOpen', x.id, 'Is this yours? ' + x.item, 'Unclaimed · ' + whereText(x)); });
    }
    if (cntOn()) cntListsHere().forEach(function (l) {
      if (D.user.owner) { // owners don't count; Mark orders
        var low = isMark() && D.counts.canOrder ? cntItems(l.name, plant).filter(cntNeed) : [];
        if (low.length) add('counts', 'amber', 'cntOpen', l.name, 'Order ' + l.title.toLowerCase(), low.slice(0, 2).map(function (i) { return i.item; }).join(', ') + (low.length > 2 ? ' + ' + (low.length - 2) + ' more' : '') + (low.length === 1 ? ' is' : ' are') + ' low');
        return;
      }
      var due = cntDue(l, plant), n = due ? days(D.today, due) : 99;
      if (n <= 0) add('counts', 'amber', 'cntOpen', l.name, 'Count ' + l.title.toLowerCase(), n === 0 ? 'Due today' : (-n) + (n === -1 ? ' day' : ' days') + ' overdue');
    });
    if (s.stock && D.stock && !D.user.owner && !ownRuns()) stockRequests().filter(function (i) { return i.yard === plant && !sameName(i.request.by, D.user.name); }).forEach(function (i) {
      add('stock', 'amber', 'stockItem', i.id, 'Count wanted: ' + i.name, i.section + (i.request.by ? ' · ' + i.request.by + ' asked' : ''));
    });
    return out;
  }
  function homeRow(x) {
    return '<button class="row hrow"' + (x.plant ? ' data-at="' + x.plant + '"' : '') + ' data-act="' + x.act + '" data-id="' + esc(x.id) + '"><span class="hico ' + x.cls + '">' + homeIcon(x.icon) + '</span><span class="main"><div class="title">' + esc(x.title) + '</div>' +
      '<div class="meta ' + x.cls + '">' + esc(x.meta) + '</div></span><span class="chev">›</span></button>';
  }
  var HOME_MAX = 5, homeAll = false;
  function homePage() {
    var hr = new Date().getHours(), first = String(D.user.name || '').split(' ')[0], s = D.sections || {}, d = new Date();
    var h = '<div class="home"><h1 class="home-hi">' + (hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + esc(first) : '') + '</h1>' +
      '<div class="sub">' + d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }) + (D.user.plants.length === 1 && !ownRuns() ? ' · ' + PLANTS[plant] : '') + '</div>';
    var report = s.maint !== false ? 'report' : countHere() || D.yardDamage ? 'yardProblem' : '';
    if (report) report = '<button class="btn btn-outline big-report" data-act="' + report + '">⚠ Report a problem</button>';
    if (isWide()) return h + homeWide() + report + '</div>';
    if (ownRuns()) h += homeRuns();
    var need = homeNeeds(), show = homeAll ? need : need.slice(0, HOME_MAX);
    if (need.length) h += '<h2>Needs you <span class="count">' + need.length + '</span></h2><div class="card">' + show.map(homeRow).join('') + '</div>' +
      (need.length > HOME_MAX ? '<button class="link" data-act="homeAll">' + (homeAll ? 'Show fewer' : 'Show all ' + need.length + ' ›') + '</button>' : '');
    else if (!ownRuns()) h += '<h2>Needs you</h2><div class="allgood" style="margin-top:0">✓ You’re all caught up' + (D.user.plants.length > 1 ? ' at ' + PLANTS[plant] : '') + '</div>';
    // both plants: say so when the other one has something, so nothing hides behind the switch
    if (D.user.plants.length > 1 && (s.maint !== false || s.del)) {
      var here = plant;
      D.user.plants.forEach(function (p) {
        if (p === here) return;
        plant = p; var n = homeNeeds().length; plant = here;
        if (n) h += '<button class="row home-other" data-plant="' + p + '"><span class="main"><b>' + PLANTS[p] + '</b> has ' + n + ' more for you</span><span class="chev">›</span></button>';
      });
    }
    h += '<h2>Go to</h2>';
    var b = tabBadges(), tiles = tabsAllowed().filter(function (t) { return t !== 'home'; });
    h += '<div class="home-tiles' + (tiles.length === 4 || tiles.length > 6 ? ' four' : '') + '">' + tiles.map(function (t) {
      return '<button class="home-tile" data-tab-go="' + t + '">' + homeIcon(t) + '<span>' + TAB_NAMES[t] + '</span>' + (b[t] ? '<b class="tile-n">' + b[t] + '</b>' : '') + '</button>';
    }).join('') + '</div>';
    h += report;
    if (tiles.length + 1 > BAR_MAX) h += '<button class="link home-bar" data-act="more">Change the bottom bar</button>';
    return h + '</div>';
  }
  // PC (Mark 12/25): the left menu already lists every section, so no buttons here; people with both plants see them side by side
  function homeWide() {
    var here = plant, two = D.user.plants.length > 1, runs = ownRuns();
    var cols = D.user.plants.map(function (p) {
      plant = p; var need = homeNeeds(); plant = here;
      need.forEach(function (x) { x.plant = p; });
      if (runs && !need.length) return ''; // drivers: their runs are the page, a plant only shows when it needs them
      return '<div class="todo-col"><h2>' + (two ? PLANTS[p] : 'Needs you') + (need.length ? ' <span class="count">' + need.length + '</span>' : '') + '</h2>' +
        (need.length ? '<div class="card">' + need.map(homeRow).join('') + '</div>' : '<div class="allgood" style="margin-top:0">✓ You’re all caught up</div>') + '</div>';
    }).join('');
    if (runs) return cols ? '<div class="todo-cols"><div class="todo-col">' + homeRuns() + '</div><div class="todo-col">' + cols + '</div></div>' : '<div class="home-one">' + homeRuns() + '</div>';
    return two ? '<div class="todo-cols">' + cols + '</div>' : '<div class="home-one">' + cols + '</div>';
  }
  // Truck drivers: today's runs right on Home, tomorrow one tap away
  function homeRuns() {
    if (!RUNS && !runsBusy && !runsErr) setTimeout(function () { loadRuns(false); }, 0);
    else if (RUNS && !runsBusy && Date.now() - runsAt > 10 * 60000) setTimeout(function () { loadRuns(false); }, 0);
    if (!RUNS) return '<h2 class="runs-day">Today</h2><div class="rcard rnone">' + (runsErr ? esc(runsErr) + ' <button class="link" data-act="runsRefresh">Try again</button>' : 'Reading the truck schedule…') + '</div>';
    return RUNS.days.map(function (d) {
      var me = d.drivers[0], runs = me ? me.runs : [], n = runs.filter(function (r) { return !r.off && r.stops.length; }).length;
      if (d.key !== 'today') return '<button class="row home-other" data-tab-go="runs"><span class="main"><b>' + runsDayTitle(d) + ':</b> ' + (!d.found ? 'not on the schedule yet' : me && me.off ? 'off' : n ? n + (n === 1 ? ' run' : ' runs') : 'no runs for you') +
        (n ? '<div class="meta">Can change until the tickets are in your bin</div>' : '') + '</span><span class="chev">›</span></button>';
      return '<h2 class="runs-day">Today' + (n ? ' <span>' + n + (n === 1 ? ' run' : ' runs') + '</span>' : '') + '</h2>' +
        (!d.found ? '<div class="rcard rnone">No truck schedule for today</div>' : !runs.length ? '<div class="rcard rnone">No runs for you on the schedule</div>' : me.off ? '<div class="rcard rnone">Off</div>' : runs.map(function (r) { return runCard(me, r); }).join(''));
    }).join('');
  }

  // ------------------------------------------------------------ Production (6.10, Mark 12/27): pieces to make at Strinestown, was its own app
  // Product lists with the open count in red > the list (To make / Finished, by month) > the item with its note and drawing.
  // level: 1 = add, 2 = add + finish, 3 = also delete (Users column "Production"; owners have it all).
  var prodTab = 'open', prodQ = '';
  function prodOn() { return !!(D && D.production && D.production.items); }
  function prodPlant() { return D.production.plants.indexOf(plant) >= 0 ? plant : D.production.plants[0]; } // one-plant section: always that plant
  function prodHere(product, done) {
    return !prodOn() ? [] : D.production.items.filter(function (i) { return i.plant === prodPlant() && (!product || i.product === product) && (done === undefined || !!i.done === done); });
  }
  function prodItem(id) { return prodOn() ? D.production.items.find(function (i) { return i.id === id; }) : null; }
  function prodDate(ymd) { return isYmd(ymd) ? new Date(ymd + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }
  function prodRow(i, withProduct) {
    var meta = [withProduct ? i.product : '', i.done ? 'Finished ' + prodDate(i.done) + (i.doneBy ? ' by ' + i.doneBy : '') : '', i.file ? 'Drawing' : '', i.note ? 'Note' : ''].filter(Boolean).join(' · ');
    return '<div class="row prod-row"><button type="button" class="main prod-open" data-act="prodItem" data-id="' + esc(i.id) + '"><div class="title">' + esc(i.item) + '</div>' + (meta ? '<div class="meta">' + esc(meta) + '</div>' : '') + '</button>' +
      (!i.done && D.production.level > 1 ? '<button type="button" class="check" data-act="prodFinish" data-id="' + esc(i.id) + '" aria-label="Finish ' + esc(i.item) + '">✓</button>' : '<span class="chev">›</span>') + '</div>';
  }
  function prodMonths(list, key) {
    var out = [], last = null;
    list.forEach(function (i) {
      var m = isYmd(i[key]) ? new Date(i[key].slice(0, 7) + '-15T12:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'No date';
      if (!last || last.m !== m) out.push(last = { m: m, rows: [] });
      last.rows.push(i);
    });
    return out.map(function (g) { return '<div class="group-h">' + g.m + '</div><div class="card">' + g.rows.map(function (i) { return prodRow(i); }).join('') + '</div>'; }).join('');
  }
  function prodAddBtn() { return '<button class="btn btn-red btn-block prod-add" data-act="prodAdd">+ Add item</button>'; }
  function productionPage() {
    var h = '<div class="prod-page"><h1 class="detail-h">Production</h1><div class="sub">' + PLANTS[prodPlant()] + '</div>' + prodAddBtn() +
      '<input class="search" id="prodSearchBox" type="search" placeholder="Search job, size or person" aria-label="Search Production" value="' + esc(prodQ) + '">';
    var words = prodQ.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      var hits = prodHere().filter(function (i) { var t = [i.item, i.note, i.by, i.doneBy, i.product].join(' ').toLowerCase(); return words.every(function (w) { return t.indexOf(w) >= 0; }); });
      return h + (hits.length ? '<div class="card">' + hits.slice(0, 100).map(function (i) { return prodRow(i, true); }).join('') + '</div>' : '<div class="empty">Nothing found.</div>') + '</div>';
    }
    return h + '<div class="prods">' + D.production.products.map(function (p) {
      var n = prodHere(p, false).length;
      return '<button type="button" class="prod" data-act="prodList" data-id="' + esc(p) + '"><span>' + esc(p) + '</span>' + (n ? '<b class="num" aria-label="' + n + ' to make">' + n + '</b>' : '') + '<i class="chev">›</i></button>';
    }).join('') + '</div></div>';
  }
  function prodListPage(product) {
    var open = prodHere(product, false), done = prodHere(product, true);
    return '<div class="prod-page"><button class="back" data-act="back">‹ Production</button><h1 class="detail-h">' + esc(product) + '</h1><div class="seg">' +
      '<button class="' + (prodTab === 'open' ? 'on' : '') + '" data-act="prodTab" data-id="open">To make (' + open.length + ')</button>' +
      '<button class="' + (prodTab === 'done' ? 'on' : '') + '" data-act="prodTab" data-id="done">Finished (' + done.length + ')</button></div>' +
      (prodTab === 'open' ? prodAddBtn() + (open.length ? prodMonths(open, 'added') : '<div class="allgood">Nothing to make here.</div>')
                          : done.length ? prodMonths(done, 'done') : '<div class="empty">Nothing finished yet.</div>') + '</div>';
  }
  function prodIsPdf(i) { return /\.pdf$/i.test(i.fileName); }
  function prodItemPage(id) {
    var i = prodItem(id), lv = prodOn() ? D.production.level : 0, h = '<div class="prod-page"><button class="back" data-act="back">‹ Back</button>';
    if (!i) return h + '<div class="empty">That item isn’t on the list any more.</div></div>';
    h += '<h1 class="detail-h">' + esc(i.item) + '</h1><div class="sub">' + esc(i.product) + '</div><dl class="facts"><dt>Added</dt><dd>' + prodDate(i.added) + (i.by ? ' by ' + esc(i.by) : '') + '</dd>' +
      (i.done ? '<dt>Finished</dt><dd>' + prodDate(i.done) + (i.doneBy ? ' by ' + esc(i.doneBy) : '') + '</dd>' : '') + '</dl>';
    if (i.note) h += '<div class="notes">' + linkify(i.note) + '</div>';
    if (i.file) h += prodIsPdf(i) ? '<a class="prod-pic" href="' + esc(i.file) + '" target="_blank" rel="noopener"><img src="' + esc(thumbUrl(i.file)) + '" alt=""><span>Open ' + esc(i.fileName) + ' ↗</span></a>'
      : '<button type="button" class="prod-pic" data-act="viewPhoto" data-gallery="' + esc(i.file) + '" data-i="0"><img src="' + esc(thumbUrl(i.file)) + '" alt="Drawing"><span>Tap to make it bigger</span></button>';
    h += '<div class="prod-acts">';
    if (lv > 1) h += i.done ? '<button class="btn btn-plain btn-block" data-act="prodUndo" data-id="' + esc(id) + '">Put back on the list</button>' : '<button class="btn btn-green btn-block" data-act="prodFinish" data-id="' + esc(id) + '">✓ Finish</button>';
    if (!i.done && (lv > 1 || sameName(i.by, D.user.name))) h += '<button class="btn btn-plain btn-block" data-act="prodEdit" data-id="' + esc(id) + '">Change item, note or drawing</button>';
    if (lv > 2) h += '<button class="link prod-del" data-act="prodDelete" data-id="' + esc(id) + '">Delete</button>';
    return h + '</div></div>';
  }
  function prodFields(i) {
    return '<div class="field"><label>What to make</label><input type="text" name="item" maxlength="200" placeholder="Job - piece - size - initials" value="' + esc(i ? i.item : '') + '"></div>' +
      '<div class="field"><label>Note <span class="hint">(optional)</span></label><textarea name="note" maxlength="1000">' + esc(i ? i.note : '') + '</textarea></div>' +
      '<div class="field"><label>Photo or PDF drawing <span class="hint">(optional' + (i && i.file ? ', replaces the one there now' : '') + ')</span></label><label class="btn btn-plain" style="margin:0">📎 Pick a photo or PDF<input type="file" accept="image/*,application/pdf" data-file hidden></label> <span id="fileName" class="sub"></span></div>';
  }
  function prodPayload(v, more) {
    if (v.item.length < 3) throw new Error('Type what needs to be made.');
    return Object.assign({ item: v.item, note: v.note, file: pendingFile && pendingFile.data, fileName: pendingFile && pendingFile.name }, more);
  }
  function formProdAdd() {
    var top = stack[stack.length - 1], cur = top && top.kind === 'prodlist' ? top.id : '';
    openSheet('<h3>Add an item</h3><div class="field"><label>Product</label><select name="product">' + (cur ? '' : '<option value="">Pick one…</option>') + D.production.products.map(function (p) {
      return '<option' + (p === cur ? ' selected' : '') + '>' + esc(p) + '</option>'; }).join('') + '</select></div>' + prodFields(), function (v) {
      if (!v.product) throw new Error('Pick a product.');
      return api('prodAdd', prodPayload(v, { product: v.product, plant: prodPlant() }));
    });
    $('#saveBtn').textContent = 'Add';
  }
  function formProdEdit(id) {
    var i = prodItem(id); if (!i) return;
    openSheet('<h3>Change this item</h3>' + prodFields(i), function (v) { return api('prodEdit', prodPayload(v, { prodId: id })); });
  }
  function prodAsk(id, title, btn, cls, action) {
    var i = prodItem(id); if (!i) return;
    if (pending[action + ':' + id]) { toast('Still sending that one…'); return; }
    openSheet('<h3>' + title + '</h3><p class="prod-ask">' + esc(i.item) + '</p>', function () {
      var pr = api(action, { prodId: id }), top = stack[stack.length - 1];
      if (top && top.kind === 'proditem' && action === 'prodDelete') { stack.pop(); render(); }
      return pr;
    });
    $('#saveBtn').textContent = btn; $('#saveBtn').classList.replace('btn-red', cls);
  }

  // ------------------------------------------------------------ phone notifications (6.11, Mark 12/27): turned on once per phone
  // D.push only comes for people Mark allows (Settings "Phone notifications"). ids = the ends of the addresses the Sheet has.
  function pushCan() { return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window; }
  function pushIsIos() { return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function pushIsOn() { var e = store('monarch_push'); return !!(e && D.push && D.push.ids.indexOf(e.slice(-16)) >= 0 && pushCan() && Notification.permission === 'granted'); }
  function pushHere() { return !!(D && D.push && !QRMODE && !stack.length && (tab === 'home' || tabsAllowed()[0] === tab)); }
  function pushCard() { // asks once at the top of the first page; "Maybe later" leaves only the link at the bottom
    if (!pushHere() || pushIsOn() || store('monarch_push_later') || (!pushCan() && !pushIsIos())) return '';
    return '<div class="card push-card"><b>Get notifications on this ' + (isWide() ? 'computer' : 'phone') + '</b><div class="sub">' +
      (pushCan() ? 'You’ll see right away when something needs you, even with the app closed.' : 'On an iPhone this only works from the Monarch icon on your home screen. Open the app from there and this button will be here.') + '</div><div class="push-btns">' +
      (pushCan() ? '<button class="btn btn-red" data-act="pushOn">Turn on</button>' : '') + '<button class="btn btn-plain" data-act="pushLater">' + (pushCan() ? 'Maybe later' : 'OK') + '</button></div></div>';
  }
  function pushLink() {
    if (!pushHere() || !pushCan()) return '';
    return pushIsOn() ? '<div class="push-link">🔔 Notifications are on. <button class="link" data-act="pushOff">Turn off</button></div>'
      : store('monarch_push_later') ? '<div class="push-link"><button class="link" data-act="pushOn">🔔 Turn on notifications</button></div>' : '';
  }
  function pushDevice() {
    var u = navigator.userAgent;
    return /iPhone/.test(u) ? 'iPhone' : pushIsIos() ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows PC' : /Mac/.test(u) ? 'Mac' : 'Computer';
  }
  function pushSubscribe() {
    var raw = atob(D.push.key.replace(/-/g, '+').replace(/_/g, '/')), key = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i);
    var opts = { userVisibleOnly: true, applicationServerKey: key };
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager.subscribe(opts).catch(function (e) { // left over from an older key: start clean
        return reg.pushManager.getSubscription().then(function (s) { if (!s) throw e; return s.unsubscribe().then(function () { return reg.pushManager.subscribe(opts); }); });
      });
    });
  }
  function pushSend(sub, quiet) {
    return api('pushOn', { sub: sub.toJSON(), device: pushDevice(), quiet: quiet }).then(function (r) { store('monarch_push', sub.endpoint); render(); return r; });
  }
  function pushTurnOn() { // the phone only shows its question straight from the tap, so nothing may come before it
    Notification.requestPermission().then(function (p) {
      if (p !== 'granted') {
        if (p === 'denied') pushSaid('no');
        toast(p === 'denied' ? 'Notifications are blocked for this app. Allow them in the ' + (isWide() ? 'browser’s site settings' : 'phone’s Settings > Notifications') + ', then try again.' : 'Notifications were not turned on.', true);
        return;
      }
      showBusy('Turning on…');
      return pushSubscribe().then(function (s) { return pushSend(s); }).then(function (r) { hideBusy(); toast(r.message); });
    }).catch(function (e) { hideBusy(); toast(friendlyErr(e), true); });
  }
  function pushSaid(what) { api('pushSaid', { what: what }).catch(function () { /* only fills in the Users tab */ }); }
  function pushTurnOff() {
    var e = store('monarch_push');
    api('pushOff', { endpoint: e }).then(function (r) {
      store('monarch_push', ''); store('monarch_push_later', '1'); render(); toast(r.message);
      navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }).then(function (s) { if (s) s.unsubscribe(); }).catch(function () { /* off in the Sheet, which is what counts */ });
    }).catch(function (x) { toast(friendlyErr(x), true); });
  }
  // Now and then a phone gets a new address by itself: tell the Sheet, once each time the app opens
  var pushChecked = false;
  function pushCheck() {
    var had = store('monarch_push');
    if (pushChecked || !had || !D.push || QRMODE || !pushCan() || Notification.permission !== 'granted') return;
    pushChecked = true;
    navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (s) { return s && s.endpoint === had ? null : (s ? Promise.resolve(s) : pushSubscribe()).then(function (n) { return pushSend(n, true); }); }).catch(function () { /* next time */ });
  }
  // A tapped notification opens its part of the app (?go=production, or a message when the app is already open)
  function goTab(t) {
    if (!t || tabsAllowed().indexOf(t) < 0) return;
    var f = $('form', sheet); if (!sheetWrap.hidden && f && f._dirty) return; // don't lose what they're typing
    if (!sheetWrap.hidden) closeSheet();
    tab = t; stack = []; render(); window.scrollTo(0, 0);
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', function (ev) { if (D && ev.data && ev.data.go !== undefined) { goTab(ev.data.go); load(true); } });

  // ------------------------------------------------------------ truck runs (5.7, Mark 12/12-12/14)
  // Read live from the office truck schedule. Drivers: their own runs, today and the next day. Owners: every driver.
  var RUNS = null, runsBusy = false, runsErr = '', runsAt = 0, runsDay = 'today';
  function loadRuns(force) {
    if (runsBusy) return;
    runsBusy = true; runsErr = ''; if (force) RUNS = null; if (runsShown()) render();
    api('truckRuns', force ? { force: 1 } : {}).then(function (res) {
      RUNS = res; runsAt = Date.now(); runsBusy = false; if (runsShown()) render();
      if (res && res.all) api('truckMiles', {}).then(function (m) { // 5.9: estimated miles fill in a moment later
        if (RUNS === res && m && m.miles) { RUNS.miles = m.miles; if (runsShown()) render(); }
      }).catch(function () {});
    }).catch(function (e) {
      runsBusy = false; runsErr = friendlyErr(e); if (runsShown()) render();
    });
  }
  function mmdd(ymd) { var p = String(ymd).split('-'); return p.length === 3 ? +p[1] + '-' + +p[2] : ymd; }
  function dayName(ymd) { var p = String(ymd).split('-'); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()]; }
  function runsDayTitle(d) {
    var tomorrow = d.key === 'next' && RUNS.days[0] && Math.round((Date.parse(d.date) - Date.parse(RUNS.days[0].date)) / 86400000) === 1;
    return d.key === 'today' ? 'Today' : tomorrow ? 'Tomorrow' : ({ Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' })[dayName(d.date)];
  }
  var RUNS_NOTE = '<div class="runs-note"><b>Important Note:</b> Deliveries are subject to change until the tickets are in your bin.</div>';
  function sizeChip(sz) {
    if (/^full$/i.test(sz)) return '<span class="rchip">Full load</span>';
    if (/^(1\/2|½|half)$/i.test(sz)) return '<span class="rchip half">½ load</span>';
    return sz ? '<span class="rchip">' + esc(sz) + '</span>' : '';
  }
  function mapUrl(st) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(st.town + ', PA'); }
  function stopHtml(st, i, n) {
    return '<div class="rstop">' + (n > 1 ? '<div class="rstop-n">Stop ' + (i + 1) + ' of ' + n + '</div>' : '') +
      '<div class="rjob">' + esc(st.job || '(no job name)') + '</div>' +
      '<div class="rcon">' + (st.cod ? '<span class="cod">COD</span> ' : '') + esc(st.contractor || '') + '</div>' +
      (st.town ? '<div class="rtown"><span>' + esc(st.town) + '</span><a class="btn btn-red rmap" href="' + mapUrl(st) + '" target="_blank" rel="noopener">↗ Map</a></div>' : '') +
      '<div class="rchips">' + (st.material ? '<span class="rchip mat">' + esc(st.material) + '</span>' : '') + sizeChip(st.size) + (st.rep ? '<span class="rchip rep">Rep ' + esc(st.rep) + '</span>' : '') + '</div>' +
      (st.cod ? '<div class="rcod">COD: collect payment at delivery</div>' : '') + '</div>';
  }
  function runCard(d, r) {
    var h = '<div class="rcard"><div class="rcard-h"><span class="rnum">Run ' + r.n + '</span>' + (d.truck ? '<span class="rtruck">Truck ' + esc(d.truck) + '</span>' : '') + '</div>';
    if (r.off) h += '<div class="rstop rempty">Off</div>';
    else if (!r.stops.length) h += '<div class="rstop rempty">Nothing on this run yet</div>';
    else h += r.stops.map(function (st, i) { return stopHtml(st, i, r.stops.length); }).join('');
    return h + '</div>';
  }
  function runsFoot() {
    return '<div class="sub runs-foot">From the office truck schedule' + (RUNS && RUNS.updated ? ' · updated ' + esc(RUNS.updated) : '') +
      ' · <button class="link" data-act="runsRefresh">Refresh</button></div>';
  }
  function ownRuns() { return !!(D && D.sections && D.sections.runs === 'own'); }
  function runsShown() { return tab === 'runs' || (tab === 'home' && !stack.length && ownRuns()); }
  function runsPage() {
    if (!RUNS && !runsBusy && !runsErr) setTimeout(function () { loadRuns(false); }, 0);
    else if (RUNS && !runsBusy && Date.now() - runsAt > 10 * 60000) setTimeout(function () { loadRuns(false); }, 0);
    if (!RUNS) return runsErr ? '<div class="notice"><p>' + esc(runsErr) + '</p><button class="btn btn-red btn-block" data-act="runsRefresh">Try again</button></div>'
      : '<div class="sub" style="margin-top:24px;text-align:center">Reading the truck schedule…</div>';
    return RUNS.all ? runsBoard() : runsMine();
  }
  // A driver's own runs: today, then the next day (with the note above it)
  function runsMine() {
    var h = '<div class="sub">Hi ' + esc(String(D.user.name || '').split(' ')[0]) + ' · your truck runs</div>';
    RUNS.days.forEach(function (d) {
      var me = d.drivers[0], runs = me ? me.runs : [], live = runs.filter(function (r) { return !r.off && r.stops.length; }).length;
      h += '<h2 class="runs-day">' + runsDayTitle(d) + ' <span>' + dayName(d.date) + ' ' + mmdd(d.date) + (live ? ' · ' + live + ' run' + (live === 1 ? '' : 's') : '') + '</span></h2>';
      if (d.key === 'next') h += RUNS_NOTE;
      if (!d.found) h += '<div class="rcard rnone">' + (d.key === 'today' ? 'No truck schedule for today' : 'Not on the schedule yet') + '</div>';
      else if (!me || !runs.length) h += '<div class="rcard rnone">No runs for you on the schedule</div>';
      else if (me.off) h += '<div class="rcard rnone">Off</div>';
      else h += runs.map(function (r) { return runCard(me, r); }).join('');
    });
    return h + runsFoot();
  }
  // Owners: every driver for the day, Run 1 / Run 2 side by side (a card per driver on a phone)
  // 5.9 (Mark 12/15): estimated miles for the driver's day (yard > towns > yard, every run), from the server a moment after the runs
  function runsMi(d, dr) {
    var m = RUNS.miles && RUNS.miles[d.key] && RUNS.miles[d.key][dr.name];
    if (!m) return '';
    return '<span class="bmi" title="Estimated: yard to each town and back, every run">\u2248 ' + m.mi + ' mi' + (m.rough ? '+' : '') + '</span>';
  }
  function runsBoard() {
    var d = RUNS.days.filter(function (x) { return x.key === runsDay; })[0] || RUNS.days[0];
    var h = '<div class="runs-toggle">' + RUNS.days.map(function (x) {
      return '<button data-act="runsDay" data-id="' + x.key + '" class="' + (x === d ? 'on' : '') + '"><b>' + runsDayTitle(x) + '</b><span>' + dayName(x.date) + ' ' + mmdd(x.date) + '</span></button>';
    }).join('') + '</div>' + RUNS_NOTE;
    h += '<div class="sub">You see every driver. ' + (RUNS.driversOn ? 'Drivers see only their own runs.' : 'Drivers don\u2019t see this yet (Settings: Truck runs for drivers = NO).') + '</div>';
    if (!d.found) return h + '<div class="rcard rnone">Not on the schedule yet</div>' + runsFoot();
    var most = d.drivers.reduce(function (m, x) { return Math.max(m, x.runs.reduce(function (k, r) { return Math.max(k, r.n); }, 0)); }, 1);
    var cols = []; for (var i = 1; i <= most; i++) cols.push(i);
    var cell = function (dr, n) {
      var r = dr.runs.filter(function (x) { return x.n === n; })[0];
      if (!r) return '<span class="rdash">—</span>';
      if (r.off) return '<i class="roff">Off</i>';
      if (!r.stops.length) return '<span class="rdash">—</span>';
      return r.stops.map(function (st) {
        return '<div class="bstop"><div class="bjob">' + (st.cod ? '<span class="cod">COD</span> ' : '') + esc(st.job || st.town || st.contractor || 'No job name') + (/^(1\/2|½)$/.test(st.size) ? ' <span class="rchip half sm">½</span>' : '') + '</div>' +
          '<div class="bmeta">' + [st.job ? st.town : '', st.contractor, st.material, st.rep ? 'Rep ' + st.rep : ''].filter(Boolean).map(esc).join(' · ') + '</div></div>';
      }).join('');
    };
    h += '<div class="rboard" style="--runs:' + cols.length + '"><div class="rrow rhead"><span>Driver</span><span>Truck</span>' + cols.map(function (n) { return '<span>Run ' + n + '</span>'; }).join('') + '</div>' +
      d.drivers.map(function (dr) {
        return '<div class="rrow' + (dr.outside ? ' outside' : '') + '"><div class="bhead"><span class="bname">' + esc(dr.name) + (dr.outside ? ' <span class="pill tan">Outside</span>' : '') + runsMi(d, dr) + '</span><span class="btruck">' + esc(dr.truck || '') + '</span></div>' +
          cols.map(function (n) { return '<span class="brun"><em>Run ' + n + '</em>' + cell(dr, n) + '</span>'; }).join('') + '</div>';
      }).join('') + '</div>';
    return h + runsFoot();
  }

  // ------------------------------------------------------------ events
  function go(kind, id) { stack.push({ kind: kind, id: id }); render(); window.scrollTo(0, 0); }

  document.addEventListener('click', function (ev) {
    var el = ev.target.closest('[data-act],[data-tab],[data-plant],[data-tab-go],[data-yard]');
    if (!el) return;
    if (el.dataset.tab || el.dataset.tabGo) {
      if (el.closest('#sheet')) closeSheet(); // picked from the More menu
      tab = el.dataset.tab || el.dataset.tabGo; stack = []; render(); window.scrollTo(0, 0); return;
    }
    if (el.dataset.yard) { yard = el.dataset.yard; store('monarch_yard', yard); review = null; render(); return; }
    if (el.dataset.plant) { plant = el.dataset.plant; store('monarch_plant', plant); stack = []; render(); return; }
    if (el.dataset.at && el.dataset.at !== plant) { plant = el.dataset.at; store('monarch_plant', plant); render(); } // a Home row for the other plant
    var a = el.dataset.act, id = el.dataset.id, eq = el.dataset.equip;
    if (el.tagName === 'A' && a) ev.preventDefault();
    switch (a) {
      case 'cancel': if (($('form', sheet) || {})._failed) tryCloseSheet(); else closeSheet(); break;
      case 'more': formMore(); break;
      case 'homeAll': homeAll = !homeAll; render(); break;
      case 'stockSub': stockSub = id; store('monarch_stocksub', id); stockQ = ''; render(); window.scrollTo(0, 0); break;
      case 'stockFilter': stockFilter = stockFilter === id && id !== 'all' ? 'all' : id; render(); break;
      case 'walkFilter': walkFilter = id; render(); break;
      case 'stockSec':
        var sk = stockSecKey(el.dataset.cat);
        if (stockOpenSecs[sk]) delete stockOpenSecs[sk]; else stockOpenSecs[sk] = 1;
        store('monarch_stockopen', JSON.stringify(stockOpenSecs)); render(); break;
      case 'stockFoldAll':
        bySection(yardList()).forEach(function (g) { if (id === 'open') stockOpenSecs[stockSecKey(g.name)] = 1; else delete stockOpenSecs[stockSecKey(g.name)]; });
        store('monarch_stockopen', JSON.stringify(stockOpenSecs)); render(); break;
      case 'stockItem': formStockItem(id, el.dataset.mode === 'walk' ? 'walk' : 'stock'); break;
      case 'stockAdd': formStockAdd(); break;
      case 'sStep':
        var sc = sheet.querySelector('input[name=count]'), scv = sParse(sc.value), sit = null;
        sc.value = Math.max(0, (sNum(scv) ? scv : 0) + Number(el.dataset.d)); sc.setAttribute('inputmode', 'numeric'); break;
      case 'sKbd':
        var kc = sheet.querySelector('input[name=count]'); kc.setAttribute('inputmode', kc.getAttribute('inputmode') === 'text' ? 'numeric' : 'text'); kc.blur(); kc.focus(); break;
      case 'stockSame':
        var sf = $('form', sheet), sv = sheet.querySelector('input[name=count]'), si = sheet.querySelector('[data-act=stockMeta]');
        var cur0 = si ? stockById(si.dataset.id) : null; if (cur0) sv.value = cur0.count == null ? '' : cur0.count;
        if (sf.requestSubmit) sf.requestSubmit(); else $('#saveBtn', sf).click(); break;
      case 'stockAsk': $('#reqForm').hidden = false; $('#reqNote').focus(); break;
      case 'stockAskSend': stockQuick('stockRequest', { itemId: id, note: ($('#reqNote') || {}).value || '' }); break;
      case 'stockAskCancel': stockQuick('stockCancel', { itemId: id }); break;
      case 'stockMeta': stockQuick('stockDetails', { itemId: id, min: $('#sMin').value.trim(), perDay: $('#sPerDay').value.trim(), note: $('#sNote').value.trim() }); break;
      case 'readPaste': pasteText = ($('#pasteBox') || {}).value || pasteText; readPaste(); break;
      case 'pasteSave': pasteSave(); break;
      case 'pasteCancel': review = null; render(); break;
      case 'sheetX': tryCloseSheet(); break;
      case 'viewPhoto': openViewer(el.dataset.gallery.split(' '), +el.dataset.i); break;
      case 'vClose': closeViewer(); break;
      case 'vPrev': viewer.i = (viewer.i - 1 + viewer.links.length) % viewer.links.length; showViewerImg(); break;
      case 'vNext': viewer.i = (viewer.i + 1) % viewer.links.length; showViewerImg(); break;
      case 'rmPhoto': pendingPhotos.splice(+el.dataset.i, 1); renderPrevs(); break;
      case 'back': stack.pop(); render(); break;
      case 'runsDay': runsDay = id; render(); break;
      case 'runsRefresh': loadRuns(true); break;
      case 'toggleLater': showLater = !showLater; render(); break;
      case 'mine': mineOnly = id === '1'; store('monarch_mine', mineOnly ? '1' : '0'); render(); break;
      case 'openEquip': if (equipById(id)) go('equip', id); break;
      case 'openIssue': go('issue', id); break;
      case 'openHoists': go('hoists'); break;
      case 'openForms': go('forms'); break;
      case 'openUsage': if (!stack.length || stack[stack.length - 1].kind !== 'usage') go('usage'); fetchUsage(); break;
      case 'formCat':
        if (formOpen[el.dataset.cat]) delete formOpen[el.dataset.cat]; else formOpen[el.dataset.cat] = 1;
        store('monarch_formopen', JSON.stringify(formOpen)); render(); break;
      case 'formOut': formOutSheet(eq, true); break;
      case 'formIn': formOutSheet(eq, false); break;
      case 'editForm': formFormEdit(eq); break;
      case 'copyForm': formFormEdit(null, '', eq); break;
      case 'addForm': formFormEdit(null, el.dataset.cat || ''); break;
      case 'removeForm':
        if (confirm('Remove this form from the list? (Its history stays in the Sheet.)')) {
          api('formSave', { id: id, remove: true }).then(function (r) { closeSheet(); stack.pop(); render(); toast(r.message); }).catch(function (e) { toast(e.message, true); });
        }
        break;
      case 'unclamp': el.classList.toggle('clamp'); break;
      case 'done': if (hfIsTask(id)) hfOpen(); else if (pending['completeTask:' + id]) toast('Still sending that one…'); else formDone(id); break;
      case 'task': if (hfIsTask(id)) hfOpen(); else formTaskInfo(id); break;
      case 'hfOpen': go('hf'); break;
      case 'cntOpen': go('cnt', id); break;
      case 'cntCount': go('cntcount', id); break;
      case 'cntOrder': cntOrd = {}; go('cntorder', id); break;
      case 'cntItem': cntItemSheet(id); break;
      case 'cntCame': cntCame(id); break;
      case 'prodList': prodTab = 'open'; go('prodlist', id); break;
      case 'prodItem': go('proditem', id); break;
      case 'prodTab': prodTab = id; render(); break;
      case 'prodAdd': formProdAdd(); break;
      case 'prodEdit': formProdEdit(id); break;
      case 'prodFinish': prodAsk(id, 'Is this finished?', 'Yes, finished', 'btn-green', 'prodFinish'); break;
      case 'prodUndo': prodAsk(id, 'Put this back on the list?', 'Put it back', 'btn-red', 'prodUndo'); break;
      case 'prodDelete': prodAsk(id, 'Delete this item?', 'Delete', 'btn-red', 'prodDelete'); break;
      case 'pushOn': pushTurnOn(); break;
      case 'pushOff': pushTurnOff(); break;
      case 'pushLater': store('monarch_push_later', '1'); render(); pushSaid(!pushCan() ? 'icon' : Notification.permission === 'denied' ? 'no' : 'later'); break;
      case 'heldSend': heldSend(id); break;
      case 'heldDrop': heldDrop(id, el.dataset.note); break;
      case 'cntSave': cntSaveCount(id); break;
      case 'cntSend': cntSendOrder(id); break;
      case 'cntAdd': (function () { var i = D.counts.items.find(function (x) { return x.id === id; }); if (i) { cntOrd[id] = i.orderQty; render(); } })(); break;
      case 'cntTwo': (function () { var i = D.counts.items.find(function (x) { return x.id === id; }); if (i) { cntOrd[id] = i.orderQty * 2; render(); } })(); break;
      case 'cntStep': (function () {
        var i = D.counts.items.find(function (x) { return x.id === id; }); if (!i) return;
        var d = cntDraftGet(i.list), v = cntVal(i.list, i); d.vals[id] = Math.max(0, Math.round(((v || 0) + Number(el.dataset.d) * i.step) * 4) / 4); cntDraftSave(i.list); render(); })(); break;
      case 'cntOq': (function () {
        var i = D.counts.items.find(function (x) { return x.id === id; }); if (!i) return;
        cntOrd[id] = Math.max(0, cntOrderQty(i, cntList(i.list)) + Number(el.dataset.d)); render(); })(); break;
      case 'hfCount': go('hfcount'); break;
      case 'hfMh': hfMh = id; store('monarch_hfmh', id); render(); break;
      case 'hfChg': hfChg = !hfChg; store('monarch_hfchg', hfChg ? '1' : '0'); render(); break;
      case 'hfPrint': hfPrint(); break;
      case 'hfReq': hfRequest(); break;
      case 'hfAdd': hfAddSize(); break;
      case 'hfUnadd': hfDraftGet().added.splice(+id, 1); hfDraftSave(); render(); break;
      case 'hfSave': hfSaveCount(); break;
      case 'hfStep': (function () { var r = D.hf.rows.find(function (x) { return x.id === id; }); if (!r) return; var d = hfDraftGet(); d.vals[id] = Math.max(0, hfVal(r) + Number(el.dataset.d)); d.ticked[id] = 1; hfDraftSave(); render(); })(); break;
      case 'hfTick': (function () { var d = hfDraftGet(); if (d.ticked[id]) delete d.ticked[id]; else d.ticked[id] = 1; hfDraftSave(); render(); })(); break;

      case 'rounds': roundsSheet(id); break;
      case 'scanDone': doScan(el.dataset.equip, Array.prototype.filter.call(view.querySelectorAll('#scanPanel [data-tick]'), function (c) { return c.type === 'hidden' || c.checked; }).map(function (c) { return c.value; }), !(SCANNED === el.dataset.equip && SCANQ)); break;
      case 'cantScan': CANTSCAN = el.dataset.equip; render(); break;
      case 'cantScanList': closeSheet(); CANTSCAN = el.dataset.equip; go('equip', el.dataset.equip); break;
      case 'handTick': closeSheet(); doScan(el.dataset.id, [el.dataset.task], true); break;
      case 'report': formReport(eq); break;
      case 'addTask': formAddTask(eq); break;
      case 'note': formNote(eq); break;
      case 'service': formService(eq); break;
      case 'relMode': relMode = el.getAttribute('data-on') === '1'; store('monarch_relmode', relMode ? '1' : '0'); window.scrollTo(0, 0); render(); break;
      case 'labels': location.href = 'labels.html?plant=' + plant; break;
      case 'addDoc': formDoc(eq); break;
      case 'logWear': formWear(eq); break;
      case 'wearAll':
        var wb = sheet.querySelectorAll('.wear-pick input'), allOn = Array.prototype.every.call(wb, function (b) { return b.checked; });
        Array.prototype.forEach.call(wb, function (b) { b.checked = !allOn; }); break;
      case 'move': formMove(eq); break;
      case 'editEquip': formEquip(eq); break;
      case 'addEquip': formEquip(null); break;
      case 'check': formCheck(id); break;
      case 'close': formClose(id); break;
      case 'reopen': formReopen(id); break;
      case 'part': formPart(id); break;
      case 'order': formOrderInfo(id); break;
      case 'invPick': invPick = el.dataset.cat; render(); splitTop(); break;
      case 'stockPick': stockPick[yardNow() + '|' + el.dataset.mode] = el.dataset.cat; render(); splitTop(); break;
      case 'invCat':
        if (invOpen[el.dataset.cat]) delete invOpen[el.dataset.cat]; else invOpen[el.dataset.cat] = 1;
        store('monarch_invopen', JSON.stringify(invOpen)); render(); break;
      case 'flagLow': formRequest(null); break;
      case 'invRequest': formRequest(id); break;
      case 'invOrdered': formOrdered(id, el.dataset.order); break;
      case 'invReceived': formReceived(el.dataset.order); break;
      case 'invCancel':
        if (confirm('Take this off the order list?')) {
          api('invCancel', { orderId: el.dataset.order }).then(function (r) { closeSheet(); toast(r.message); }).catch(function (e) { toast(e.message, true); });
        }
        break;
      case 'editPart': formPartEdit(id, null); break;
      case 'addPart': formPartEdit(null, eq || '', el.dataset.cat); break;
      case 'step':
        var ci = sheet.querySelector('input[name=count]');
        if (ci) ci.value = Math.max(0, (Number(ci.value) || 0) + Number(el.dataset.d));
        break;
      case 'addTaskNote': addTaskNote(id); break;
      case 'delCameIn': formCameIn(); break;
      case 'countMissing': if (!sheetWrap.hidden) closeSheet(); formCountMissing(); break;
      case 'damage': if (!sheetWrap.hidden) closeSheet(); formDamage(); break;
      case 'yardProblem': formYardProblem(); break;
      case 'countAsk': showCountAsk(id); break;
      case 'howto': showVideo(); break;
      case 'delAdd': formDelAdd(); break;
      case 'delOpen': formDelivery(id); break;
      case 'delPick': formDelReceive(id); break;
      case 'delNew': formDelReceive(null); break;
      case 'pickLoc':
        sheet.querySelectorAll('[data-act=pickLoc]').forEach(function (b) { b.classList.toggle('on', b === el); });
        sheet.querySelector('input[name=loc]').value = el.dataset.loc; break;
      case 'delClaim':
        api('delClaim', { id: id }).then(function (r) { closeSheet(); toast(r.message); }).catch(function (e) { toast(friendlyErr(e), true); }); break;
      case 'delUndo':
        if (confirm('Undo this? It goes back on the waiting list.')) api('delUndo', { id: id }).then(function (r) { closeSheet(); toast(r.message); }).catch(function (e) { toast(friendlyErr(e), true); });
        break;
      case 'delRemove':
        if (confirm('Take this off the waiting list?')) api('delRemove', { id: id }).then(function (r) { closeSheet(); toast(r.message); }).catch(function (e) { toast(friendlyErr(e), true); });
        break;
      case 'removeTask':
        if (confirm('Remove this task? (It stays in the Sheet, marked Active = NO.)')) {
          api('editTask', { taskId: id, remove: true }).then(function (r) { closeSheet(); toast(r.message); }).catch(function (e) { toast(e.message, true); });
        }
        break;
    }
  });
  sheetWrap.addEventListener('click', function (ev) { if (ev.target === sheetWrap) tryCloseSheet(); });
  view.addEventListener('input', function (ev) {
    if (ev.target.id === 'searchBox') { search = ev.target.value; render(); }
    if (ev.target.id === 'invSearchBox') { invSearch = ev.target.value; render(); }
    if (ev.target.id === 'formSearchBox') { formSearch = ev.target.value; render(); }
    if (ev.target.id === 'delSearchBox') { delSearch = ev.target.value; render(); }
    if (ev.target.id === 'prodSearchBox') { prodQ = ev.target.value; render(); }
    if (ev.target.id === 'stockSearchBox') { stockQ = ev.target.value; render(); }
    if (ev.target.id === 'pasteBox') pasteText = ev.target.value;
    if (ev.target.dataset && ev.target.dataset.hf && hfOn()) {
      var hd = hfDraftGet(), hv = ev.target.value === '' ? 0 : Math.max(0, Math.round(Number(ev.target.value) || 0));
      hd.vals[ev.target.dataset.hf] = hv; hd.ticked[ev.target.dataset.hf] = 1; hfDraftSave();
      var row = ev.target.closest('.hf-crow'); if (row) row.classList.add('ok');
    }
    if (ev.target.dataset && ev.target.dataset.cnt && cntOn()) { // 6.5 count screen box typed in
      var ci = D.counts.items.find(function (x) { return x.id === ev.target.dataset.cnt; });
      if (ci) {
        var cd = cntDraftGet(ci.list), cv = ev.target.value === '' ? null : Math.max(0, Math.round(Number(ev.target.value) / ci.step) * ci.step);
        cd.vals[ci.id] = cv; cntDraftSave(ci.list);
        var crow = ev.target.closest('.cnt-crow'); if (crow) crow.classList.toggle('ok', cv !== ci.qty);
        var fr = view.querySelector('[data-fr="' + ci.id + '"]'); if (fr) fr.innerHTML = cntFrac(cv) + '<small>skids</small>';
      }
    }
    if (ev.target.dataset && ev.target.dataset.cntoq && cntOn()) { cntOrd[ev.target.dataset.cntoq] = Math.max(0, Math.round(Number(ev.target.value) || 0)); }
    if (ev.target.dataset && ev.target.dataset.rvv && review) { var rr = review.rows.find(function (r) { return r.id === ev.target.dataset.rvv; }); if (rr) rr.value = ev.target.value; }
  });
  view.addEventListener('change', function (ev) {
    var t = ev.target;
    if (t.dataset && t.dataset.rv && review) { var rr = review.rows.find(function (r) { return r.id === t.dataset.rv; }); if (rr) { rr.on = t.checked; render(); } }
    if (t.id === 'rvDate' && review) { review.date = t.value || review.date; render(); }
    if (t.dataset && t.dataset.cntoq) render(); // 6.5 order screen: total + email text catch up
  });
  sheet.addEventListener('input', function (ev) {
    if (ev.target.id !== 'delPickBox') return;
    var words = ev.target.value.trim().toLowerCase().split(/\s+/);
    sheet.querySelectorAll('.pick-list [data-text]').forEach(function (b) { b.hidden = !words.every(function (w) { return b.dataset.text.indexOf(w) >= 0; }); });
  });
  $('#howtoBtn').addEventListener('click', function () { showVideo(); });
  $('#refreshBtn').addEventListener('click', function () { load(false); if (stack.length && stack[stack.length - 1].kind === 'usage') fetchUsage(); });
  $('#usageBtn').addEventListener('click', function () { if (!stack.length || stack[stack.length - 1].kind !== 'usage') go('usage'); fetchUsage(); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { usageAway(); return; }
    if (D && sheetWrap.hidden) load(true);
  });
  window.addEventListener('pagehide', usageAway);

  var toastTimer;
  function toast(msg, bad) {
    var t = $('#toast'); t.textContent = msg; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
  }

  // ------------------------------------------------------------ start
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  if (QRMODE && API) {
    load(true);
  } else if (!TOKEN) {
    askForLink('Welcome', 'Paste your personal link from Mark (it ends in <b>?u=</b> and a code). You only need to do this once.');
  } else if (!API) {
    showMessage('Almost ready', 'The app is not connected to the Google Sheet yet.');
  } else {
    try { var saved = JSON.parse(localStorage.getItem('monarch_data') || 'null'); if (saved && saved.user) { D = saved; if (!plant || D.user.plants.indexOf(plant) < 0) plant = D.user.plants[0]; render(); } } catch (e) { /* ignore */ }
    load(true);
  }
})();
