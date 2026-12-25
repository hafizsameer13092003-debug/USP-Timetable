/**
 * USP Timetable — automatic push notifications (OneSignal + Google Apps Script)
 *
 * This script lives inside your Notices Google Sheet and sends a push notification when:
 *   1) a new notice is added, or a notice is edited
 *   2) a new row appears in the "Changes" tab (cancelled class, room change, time change, notes)
 *   3) a class is about to start (REMIND_BEFORE_MIN minutes before)
 *   4) every morning: a summary of today's classes
 *   (no class reminders or morning summaries are sent on the holidays listed in HOLIDAYS below)
 *   5) (optional) the CR replies to a suggestion in the "Replies" tab
 *
 * SETUP (one time):
 *   - Project Settings: Time zone = Asia/Karachi (optional, the script already uses Karachi time)
 *   - Script properties: ONESIGNAL_KEY = your OneSignal REST API Key  [secret, never share it]
 *   - (optional) SITE_URL = your website link (opened when someone taps a notification)
 *   - Run "setup" once, then run "testPush".
 */
var CFG = {
  APP_ID: "98692f7f-e4fb-4886-b446-3b3b05eccd74",
  TZ: "Asia/Karachi",
  NOTICES_GID: 0,            // gid of the "Notices" tab
  CHANGES_GID: 1545877846,   // gid of the "Changes" tab
  REPLIES_GID: null,         // gid of the "Replies" tab (put the number here after you create the tab)
  NOTIFY_REPLIES: true,      // send a push when the CR replies to a suggestion
  REMIND_BEFORE_MIN: 10,     // how many minutes before class to remind
  MORNING_SUMMARY_AT: "07:30", // morning summary time (use "" to turn it off)
  ROOM: "ASF 4",
  STABLE_SEC: 90             // a new/edited row is announced only after it stops changing for this long (avoids pushes for half-typed rows)
};

// Timetable: [start, end, subject, type, teacher]  (update this if the timetable changes)
var TIMETABLE = {
  Monday: [
    ["09:00","11:00","Programming for AI","Theory","Sir Muhammad Umar Khan"],
    ["11:00","13:00","Programming for AI","Lab","Sir Muhammad Umar Khan"],
    ["13:30","15:30","Entrepreneurship","","Dr. Muhammad Abdullah"]
  ],
  Tuesday: [
    ["09:00","11:00","Machine Learning","Theory","Miss Faseeha Munir"],
    ["11:00","13:00","Machine Learning","Lab","Miss Faseeha Munir"],
    ["13:00","15:00","Human Computer Interaction","Theory","Miss Aqsa Altaf"]
  ],
  Wednesday: [
    ["09:00","11:00","Operating Systems","Theory","Miss Faseeha Munir"],
    ["11:00","13:00","Operating Systems","Lab","Miss Faseeha Munir"],
    ["13:00","15:00","Analysis of Algorithms","Theory","Miss Anoosha Nazir"]
  ],
  Thursday: [
    ["09:00","11:00","Human Computer Interaction","Lab",""]
  ]
};

// Official holidays (dates are inclusive, format yyyy-MM-dd). On these days NO class reminder and NO morning summary is sent.
// Edit the dates here if the university changes them (for example Eid, which depends on moon sighting).
var HOLIDAYS = [
  { name: "Winter Holidays", start: "2026-12-25", end: "2027-01-08" },   // the last class is Thursday 24 Dec (9-11 AM), so it is still reminded
  { name: "Kashmir Day",     start: "2027-02-05", end: "2027-02-05" },
  { name: "Eid ul Fitr",     start: "2027-03-10", end: "2027-03-12" }
];
function holidayOn_(iso) {
  for (var i = 0; i < HOLIDAYS.length; i++) if (iso >= HOLIDAYS[i].start && iso <= HOLIDAYS[i].end) return HOLIDAYS[i];
  return null;
}

var WD_ = {mon:1,monday:1,peer:1,pir:1,somwar:1,tue:2,tues:2,tuesday:2,mangal:2,wed:3,wednesday:3,budh:3,thu:4,thur:4,thurs:4,thursday:4,jumeraat:4,jumerat:4,fri:5,friday:5,jumma:5,juma:5,sat:6,saturday:6,hafta:6,sun:0,sunday:0,itwar:0,ittwar:0,itwaar:0};

/* ---------------- helpers ---------------- */
function nowMs_() { return Date.now(); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ""; }
function h_(s) {
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(s));
  return Utilities.base64Encode(d).replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
}
function nowParts_() {
  var d = new Date(nowMs_());
  return {
    date: Utilities.formatDate(d, CFG.TZ, "yyyy-MM-dd"),
    day: Utilities.formatDate(d, CFG.TZ, "EEEE"),
    dow: Number(Utilities.formatDate(d, CFG.TZ, "u")) % 7,
    min: Number(Utilities.formatDate(d, CFG.TZ, "H")) * 60 + Number(Utilities.formatDate(d, CFG.TZ, "m"))
  };
}
function addDays_(iso, n) {
  var t = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8)) + n * 86400000, d = new Date(t);
  function p(x) { return ("0" + x).slice(-2); }
  return d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
}
function normDate_(s) {
  s = String(s || "").trim();
  if (!s) return "";
  var np = nowParts_(), k = s.toLowerCase().replace(/[^a-z]/g, "");
  if (k && WD_.hasOwnProperty(k)) return addDays_(np.date, (WD_[k] - np.dow + 7) % 7);
  var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
  if (m) return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
  m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})$/);
  if (m) {
    var a = +m[1], b = +m[2], y = m[3].length === 2 ? 2000 + (+m[3]) : +m[3];
    var mo = b > 12 ? a : b, da = b > 12 ? b : a;
    return y + "-" + ("0" + mo).slice(-2) + "-" + ("0" + da).slice(-2);
  }
  return "";
}
function parseTime_(s) {
  s = String(s || "").trim().toLowerCase();
  if (!s) return -1;
  var m = s.match(/^(\d{1,2})(?::(\d{2}))?(?::\d{2})?\s*(am|pm|a\.m\.|p\.m\.)?$/);
  if (!m) return -1;
  var h = +m[1], mi = +(m[2] || 0), ap = m[3] ? m[3].charAt(0) : "";
  if (mi > 59 || h > 24) return -1;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  return h * 60 + mi;
}
function toMin_(hm) { var p = hm.split(":"); return (+p[0]) * 60 + (+p[1]); }
function fmt12_(min) { var h = Math.floor(min / 60) % 24, m = min % 60; return (h % 12 || 12) + ":" + ("0" + m).slice(-2) + " " + (h >= 12 ? "PM" : "AM"); }
function dayLabel_(iso, today) { return iso === today ? "Today" : iso === addDays_(today, 1) ? "Tomorrow" : iso; }

/* ---------------- OneSignal ---------------- */
function sendPush_(title, body) {
  var key = prop_("ONESIGNAL_KEY");
  if (!key) { Logger.log("ONESIGNAL_KEY is not set in Script properties"); return false; }
  var payload = { app_id: CFG.APP_ID, target_channel: "push", included_segments: ["Subscribed Users"], headings: { en: title }, contents: { en: body } };
  var url = prop_("SITE_URL");
  if (url) payload.url = url;
  var res = UrlFetchApp.fetch("https://api.onesignal.com/notifications", {
    method: "post", contentType: "application/json", headers: { Authorization: "Key " + key },
    payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code >= 200 && code < 300) return true;
  Logger.log("OneSignal error " + code + ": " + res.getContentText());
  return false;
}

/* ---------------- Reading the sheets ---------------- */
function readTable_(gid) {
  var sheets = SpreadsheetApp.getActiveSpreadsheet().getSheets(), sh = null;
  for (var i = 0; i < sheets.length; i++) if (sheets[i].getSheetId() === gid) sh = sheets[i];
  if (!sh) return { head: [], rows: [] };
  var v = sh.getDataRange().getDisplayValues();
  if (!v.length) return { head: [], rows: [] };
  return { head: v[0].map(function (x) { return String(x).trim().toLowerCase(); }), rows: v.slice(1) };
}
function find_(head, f) { for (var i = 0; i < head.length; i++) if (f(head[i])) return i; return -1; }
function noticeRows_() {
  var t = readTable_(CFG.NOTICES_GID), h = t.head;
  var iN = find_(h, function (x) { return x.indexOf("notice") > -1; }),
      iT = find_(h, function (x) { return x.indexOf("tag") > -1; }),
      iE = find_(h, function (x) { return x.indexOf("aakhri") > -1 && x.indexOf("tareekh") > -1; }),
      iW = find_(h, function (x) { return x.indexOf("waqt") > -1 || x === "time"; }),
      iS = find_(h, function (x) { return x.indexOf("subject") > -1; });
  if (iE < 0) iE = find_(h, function (x) { return x.indexOf("deadline") > -1 && x.indexOf("time") < 0 || x === "due"; });
  if (iN < 0) return [];
  var out = [];
  t.rows.forEach(function (r) {
    var text = String(r[iN] || "").trim();
    if (!text) return;
    var endRaw = iE > -1 ? String(r[iE] || "").trim() : "";
    out.push({ text: text, tag: iT > -1 ? String(r[iT] || "").trim() : "", endRaw: endRaw, end: normDate_(endRaw),
               timeRaw: iW > -1 ? String(r[iW] || "").trim() : "", subject: iS > -1 ? String(r[iS] || "").trim() : "" });
  });
  return out;
}
function ckind_(k) {
  k = String(k || "").toLowerCase();
  return /cancel|nahi|off|chutti|chhutti/.test(k) ? "c" : /room|kamra|kamre/.test(k) ? "r" : /time|waqt|reschedul|postpon/.test(k) ? "t" : "n";
}
function changeRows_() {
  var t = readTable_(CFG.CHANGES_GID), h = t.head;
  var iD = find_(h, function (x) { return x.indexOf("tareekh") > -1 || x === "date"; }),
      iS = find_(h, function (x) { return x.indexOf("subject") > -1; }),
      iK = find_(h, function (x) { return x.indexOf("kism") > -1 || x === "type"; }),
      iT = find_(h, function (x) { return x.indexOf("detail") > -1 || x.indexOf("note") > -1; }),
      iTm = find_(h, function (x) { return x === "time" || x === "timing" || x.indexOf("waqt") > -1; });
  var out = [];
  t.rows.forEach(function (r) {
    var d = normDate_(iD > -1 ? r[iD] : "");
    if (!d) return;
    out.push({ date: d, subject: iS > -1 ? String(r[iS] || "").trim() : "", k: ckind_(iK > -1 ? r[iK] : ""), detail: iT > -1 ? String(r[iT] || "").trim() : "", time: iTm > -1 ? String(r[iTm] || "").trim() : "" });
  });
  return out;
}
function chMatch_(ch, c) {
  var s = ch.subject.toLowerCase().trim();
  if (!s) return false;
  return (c[2] + " " + c[3]).toLowerCase().indexOf(s) > -1 || s === c[2].toLowerCase();
}
function changeFor_(changes, date, c) {
  for (var i = 0; i < changes.length; i++) if (changes[i].date === date && chMatch_(changes[i], c)) return changes[i];
  return null;
}

/* ---------------- Detecting new / edited notices and changes ---------------- */
// A new or edited item is sent only after it has stayed unchanged for STABLE_SEC (so half-typed rows are not announced).
function processItems_(name, items) {
  var P = PropertiesService.getScriptProperties();
  var state = JSON.parse(P.getProperty("S_" + name) || "null"), pend = JSON.parse(P.getProperty("P_" + name) || "{}");
  var first = (state === null); state = state || {};
  var now = nowMs_(), nextState = {}, nextPend = {}, out = [];
  items.forEach(function (it) {
    var k = h_(it.key), hh = h_(it.hash), known = state.hasOwnProperty(k);
    if (first) { nextState[k] = hh; return; }
    if (known && state[k] === hh) { nextState[k] = hh; return; }
    var pd = pend[k];
    if (pd && pd.h === hh) {
      if (now - pd.t >= CFG.STABLE_SEC * 1000) { out.push({ kind: known ? "update" : "new", it: it }); nextState[k] = hh; return; }
      nextPend[k] = pd;
    } else {
      nextPend[k] = { h: hh, t: now };
    }
    if (known) nextState[k] = state[k];
  });
  P.setProperty("S_" + name, JSON.stringify(nextState));
  P.setProperty("P_" + name, JSON.stringify(nextPend));
  return out;
}
function sendMany_(list) {
  var max = 4;
  list.slice(0, max).forEach(function (m) { sendPush_(m.title, m.body); });
  if (list.length > max) sendPush_("📨 " + (list.length - max) + " more updates", "Open the Notifications section of the app to see them.");
}
function diffNotices_() {
  var today = nowParts_().date;
  var items = noticeRows_().filter(function (n) { return !(n.end && n.end < today); }).map(function (n) {
    return { key: n.text.toLowerCase(), hash: [n.tag, n.endRaw, n.timeRaw, n.subject, n.text].join("|"), n: n };
  });
  var msgs = processItems_("NOTICES", items).map(function (o) {
    var n = o.it.n, urgent = n.tag.toLowerCase().indexOf("urgent") > -1;
    var title = o.kind === "update" ? "✏️ Notice updated" : urgent ? "🔥 URGENT notice" : "📢 New notice";
    var body = (n.subject ? n.subject + ": " : "") + n.text + (n.endRaw ? "\n⏰ Due: " + n.endRaw + (n.timeRaw ? ", " + n.timeRaw : "") : "");
    return { title: title, body: body };
  });
  sendMany_(msgs);
}
function changeMsg_(c, kind, today) {
  var when = dayLabel_(c.date, today), s = c.subject || "Class", tm = c.time ? "\n🕒 " + c.time : "", m;
  if (c.k === "c") m = { title: "❌ Class cancelled", body: s + " — " + when + (c.detail ? " (" + c.detail + ")" : "") };
  else if (c.k === "r") m = { title: "📍 Room changed", body: s + " — " + when + ", now in Room " + c.detail };
  else if (c.k === "t") m = { title: "🕒 Class time changed", body: s + " — " + when + ", new time " + c.detail };
  else m = { title: kind === "update" ? "📝 Update changed" : "📝 Class update", body: (c.subject ? c.subject + ": " : "") + c.detail + " (" + when + ")" };
  m.body += tm;
  return m;
}
function diffChanges_() {
  var today = nowParts_().date;
  var items = changeRows_().filter(function (c) { return c.date >= today; }).map(function (c) {
    return { key: [c.date, c.subject, c.k].join("|").toLowerCase(), hash: c.detail, c: c };
  });
  sendMany_(processItems_("CHANGES", items).map(function (o) { return changeMsg_(o.it.c, o.kind, today); }));
}

function skindLabel_(s) {
  s = String(s || "").toLowerCase().trim();
  return /not possible|declin|reject|cannot|can't|^no$/.test(s) ? "Not possible" : /progress|working|wip|ongoing/.test(s) ? "In progress" : /done|complete|resolved|fixed|finish/.test(s) ? "Done" : /approv|accept|agreed|^ok$|^yes$/.test(s) ? "Approved" : "Noted";
}
function replyRows_() {
  if (CFG.REPLIES_GID === null || CFG.REPLIES_GID === undefined) return [];
  var t = readTable_(CFG.REPLIES_GID), h = t.head;
  var iC = find_(h, function (x) { return x.indexOf("code") > -1; }),
      iS = find_(h, function (x) { return x.indexOf("suggestion") > -1 || x === "title"; }),
      iT = find_(h, function (x) { return x.indexOf("status") > -1; }),
      iR = find_(h, function (x) { return x.indexOf("reply") > -1 || x.indexOf("response") > -1; }),
      iP = find_(h, function (x) { return x.indexOf("show") > -1 || x.indexOf("public") > -1 || x.indexOf("visible") > -1; });
  var out = [];
  t.rows.forEach(function (r) {
    var code = String(iC > -1 ? r[iC] : "").trim(), reply = String(iR > -1 ? r[iR] : "").trim();
    if (!code && !reply) return;
    var pv = String(iP > -1 ? r[iP] : "yes").trim().toLowerCase();
    if (/^(no|false|0|hide|private|n)$/.test(pv)) return;
    out.push({ code: code, text: String(iS > -1 ? r[iS] : "").trim(), status: skindLabel_(iT > -1 ? r[iT] : ""), reply: reply });
  });
  return out;
}
function diffReplies_() {
  if (!CFG.NOTIFY_REPLIES) return;
  var items = replyRows_().map(function (r) { return { key: r.code + "|" + r.text, hash: r.status + "|" + r.reply, r: r }; });
  var msgs = processItems_("REPLIES", items).map(function (o) {
    var r = o.it.r;
    return { title: "💬 The CR replied to a suggestion", body: (r.text ? r.text + "\n" : "") + r.status + (r.reply ? " — " + r.reply : "") };
  });
  sendMany_(msgs);
}
/* ---------------- Class reminders ---------------- */
function loadSent_() {
  var s = JSON.parse(prop_("SENT") || "{}"), today = nowParts_().date, out = {};
  Object.keys(s).forEach(function (k) { if (k.indexOf(today) === 0) out[k] = 1; });
  return out;
}
function saveSent_(s) { PropertiesService.getScriptProperties().setProperty("SENT", JSON.stringify(s)); }
function classReminders_() {
  var np = nowParts_(), list = TIMETABLE[np.day];
  if (!list || holidayOn_(np.date)) return;
  var changes = changeRows_().filter(function (c) { return c.date === np.date; }), sent = loadSent_(), dirty = false;
  list.forEach(function (c, i) {
    var start = toMin_(c[0]), ch = changeFor_(changes, np.date, c), room = CFG.ROOM;
    if (ch && ch.k === "c") return;
    if (ch && ch.k === "r" && ch.detail) room = ch.detail;
    if (ch && ch.k === "t") { var nt = parseTime_(ch.detail); if (nt >= 0) start = nt; }
    var left = start - np.min, key = np.date + "|rem|" + i + "|" + start;
    if (left >= 1 && left <= CFG.REMIND_BEFORE_MIN && !sent[key]) {
      var name = c[2] + (c[3] ? " (" + c[3] + ")" : "");
      if (sendPush_("⏰ " + name + " starts in " + left + " min", fmt12_(start) + " · Room " + room + (c[4] ? " · " + c[4] : ""))) { sent[key] = 1; dirty = true; }
    }
  });
  if (dirty) saveSent_(sent);
}
function morningSummary_() {
  if (!CFG.MORNING_SUMMARY_AT) return;
  var np = nowParts_(), list = TIMETABLE[np.day], at = toMin_(CFG.MORNING_SUMMARY_AT);
  if (!list || holidayOn_(np.date) || np.min < at || np.min > at + 45) return;
  var sent = loadSent_(), key = np.date + "|sum";
  if (sent[key]) return;
  var changes = changeRows_().filter(function (c) { return c.date === np.date; }), lines = [];
  list.forEach(function (c) {
    var ch = changeFor_(changes, np.date, c);
    if (ch && ch.k === "c") { lines.push("❌ " + c[2] + (c[3] ? " (" + c[3] + ")" : "") + " cancelled"); return; }
    var st = toMin_(c[0]);
    if (ch && ch.k === "t") { var nt = parseTime_(ch.detail); if (nt >= 0) st = nt; }
    lines.push(fmt12_(st) + " " + c[2] + (c[3] ? " (" + c[3] + ")" : "") + (ch && ch.k === "r" ? " → Room " + ch.detail : ""));
  });
  if (sendPush_("☀️ Today's classes (" + np.day + ")", lines.join("\n"))) { sent[key] = 1; saveSent_(sent); }
}

/* ---------------- Main function (runs every minute) ---------------- */
function tick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    [morningSummary_, classReminders_, diffNotices_, diffChanges_, diffReplies_].forEach(function (f) {
      try { f(); } catch (e) { Logger.log(f.name + ": " + e); }
    });
  } finally { lock.releaseLock(); }
}

/* ---------------- Run-once helpers ---------------- */
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("tick").timeBased().everyMinutes(1).create();
  resetState();
  tick();   // treats the current rows as "already known" (no pushes for them)
  Logger.log("✅ Setup complete. New notices and changes will now be pushed automatically.");
}
function resetState() {
  var P = PropertiesService.getScriptProperties();
  ["S_NOTICES", "P_NOTICES", "S_CHANGES", "P_CHANGES", "S_REPLIES", "P_REPLIES", "SENT"].forEach(function (k) { P.deleteProperty(k); });
}
function testPush() {
  var ok = sendPush_("✅ Test notification", "If you can read this, USP Timetable notifications are working.");
  Logger.log(ok ? "Sent. Check your phone." : "Not sent. See the error above in the log.");
}

/* ================ Admin panel ================ */
// Admin panel. Keep this in its own file. Code.gs (notifications) stays unchanged.
// Add ADMIN_PASSWORD in Project Settings > Script properties.
var DIARY_HEAD = ['Date','Subject','Topic covered','Last date','Teacher instructions'];

function diaryTab_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('Diary') || ss.insertSheet('Diary');
  if (!sh.getLastRow()) sh.appendRow(DIARY_HEAD);
  return sh;
}
function sheetByGid_(gid) {
  return SpreadsheetApp.getActive().getSheets().filter(function (s) { return s.getSheetId() === gid; })[0];
}
function safe_(v) { v = String(v || '').slice(0, 500); return /^[=+\-@\d]/.test(v) ? "'" + v : v; }
function text_(t) { return ContentService.createTextOutput(t); }
function csv_(rows) {
  return text_(rows.map(function (r) { return r.map(function (c) { return '"' + String(c).replace(/"/g, '""') + '"'; }).join(','); }).join('\n'));
}
// Adds one row, matching values to columns by header name
function addRow_(sh, columns) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x).trim().toLowerCase(); });
  var used = columns.map(function () { return false; });
  var row = head.map(function (h) {
    for (var i = 0; i < columns.length; i++) if (!used[i] && columns[i][0].test(h)) { used[i] = true; return safe_(columns[i][1]); }
    return '';
  });
  for (var i = 0; i < columns.length; i++) if (!used[i] && columns[i][1]) throw new Error('Missing column in "' + sh.getName() + '" tab: ' + columns[i][2]);
  sh.appendRow(row);
}

function doGet(e) {
  if (e && e.parameter.tab === 'changes') {
    var out = changeRows_().map(function (c) {
      var type = { c: 'Class cancelled', r: 'Room changed', t: 'Time changed', n: '' }[c.k];
      return [c.date, [type, c.subject].filter(String).join(' · '), c.detail, c.time];
    });
    return csv_([['Date', 'Type', 'Details', 'Time']].concat(out));
  }
  return csv_(diaryTab_().getDataRange().getDisplayValues());
}

function doPost(e) {
  var d = JSON.parse(e.postData.contents), cache = CacheService.getScriptCache(), fails = +cache.get('fails') || 0;
  if (d.type === 'ping') return ping_(d);
  var pass = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (fails >= 8) return text_('Too many wrong attempts. Wait 15 minutes.');
  if (!pass || d.pass !== pass) { cache.put('fails', String(fails + 1), 900); return text_('Wrong password'); }
  try {
    if (d.type === 'diary') addRow_(diaryTab_(), [
      [/^date|tareekh/, d.date, 'Date'], [/subject/, d.subject, 'Subject'], [/topic|parhaya/, d.topic, 'Topic covered'],
      [/^last date/, d.last, 'Last date'], [/instruction|hidayat/, d.tip, 'Teacher instructions']]);
    if (d.type === 'notice') addRow_(sheetByGid_(CFG.NOTICES_GID), [
      [/notice/, d.kind + ' · ' + d.name + ': ' + d.detail, 'Notice'],
      [/aakhri.*tareekh|^deadline$|^due( date)?$/, d.due, 'Aakhri tareekh']]);
    if (d.type === 'change') addRow_(sheetByGid_(CFG.CHANGES_GID), [
      [/tareekh|^date$/, d.date, 'Date'], [/subject/, d.subject, 'Subject'], [/kism|^type$/, d.kind, 'Type'],
      [/detail|note/, ckind_(d.kind) === 'n' ? d.kind + ': ' + d.detail : d.detail, 'Details'],
      [/^time$|^timing$|waqt/, d.time, 'Time']]);
    if (d.type === 'viewers') return text_(JSON.stringify(presence_()));
    return text_('OK');
  } catch (err) { return text_(String(err.message || err)); }
}

// Who is using the app (names are typed by students themselves)
function presence_() {
  var today = nowParts_().date, p = JSON.parse(prop_('PRESENCE') || '{}');
  return p.date === today ? p : { date: today, people: {} };
}
function ping_(d) {
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(5000)) return text_('busy');
  try {
    var p = presence_(), id = String(d.id || '').slice(0, 12);
    if (id && (p.people[id] || Object.keys(p.people).length < 150)) {
      p.people[id] = [String(d.name || '').slice(0, 20), Date.now()];
      PropertiesService.getScriptProperties().setProperty('PRESENCE', JSON.stringify(p));
    }
  } finally { lock.releaseLock(); }
  return text_('OK');
}
