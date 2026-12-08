/**
 * LITTLE CHEF BY PISTA HOUSE — Visit Planner backend (Google Apps Script)
 *
 * What it does
 *  - Saves every booking request from www.littlechefs.in into a Google Sheet ("Visits")
 *  - Powers the team Visit Planner (planner.html), protected by a team PIN
 *  - Sends a branded confirmation email to the school when the team confirms a visit
 *  - Powers the school's confirmation page (confirmation.html) and "We confirm" button
 *  - Stores blog posts written in the planner (Blog tab) and shows them on the website
 *  - Tells the website which dates are open, so schools can only pick free days
 *    (booked days, blocked days/holidays and weekly closed days are greyed out)
 *  - Emails each school a reminder the day before its visit (run installReminders once)
 *
 * Setup (once) — full steps are in README.md
 *  1. Open your Google Sheet > Extensions > Apps Script. Paste this whole file. Save.
 *  2. Project Settings (gear icon) > Script Properties > Add:
 *        TEAM_PIN    = a PIN only your team knows (e.g. 6–8 digits)
 *        TEAM_EMAIL  = email that should get an alert for every new request (optional)
 *     Keep the PIN here only — never write it in the GitHub copy of this file.
 *  3. Run the function "setup" once (top toolbar) and allow the permissions.
 *  4. Deploy > New deployment > Web app > Execute as: Me > Who has access: Anyone > Deploy.
 *  5. Copy the Web app URL into assets/config.js (API_URL) on GitHub.
 *  After any change to this file: Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy.
 */

var SITE_URL = 'https://www.littlechefs.in';
var PROGRAM_NAME = 'Little Chef Factory Experience by Pista House';
var FACTORY_ADDRESS = 'Pista House Factory, Shamshabad, Sayyed Guda, Hyderabad, Telangana 501218';
// Google Maps link to the factory. Keep it the same as MAPS_URL in assets/config.js.
var MAPS_URL = 'https://www.google.com/maps/search/?api=1&query=Pista+House+Factory+Shamshabad+Hyderabad';
var PHONE = '+91 91333 08091';
var WHATSAPP = '919133308091';
var CONTACT_EMAIL = 'help@littlechefs.in';
// What every school group gets. Keep it the same as INCLUDED in assets/config.js.
var INCLUDED = ['Guided factory tour with the Little Chef team', 'Official Little Chef certificate for every student',
  'Little Chef Factory Passport', 'Special Pista House cookie box', 'Group photo memory', 'Refreshments and a complimentary meal'];
var SHEET_NAME = 'Visits';

// Booking calendar rules
var MAX_VISITS_PER_DAY = 1;     // confirmed school visits per day before the date shows as booked
var BOOKING_WINDOW_DAYS = 180;  // how far ahead schools can pick a date
var MIN_NOTICE_DAYS = 1;        // 1 = earliest date a school can pick is tomorrow
var DEFAULT_CLOSED_DAYS = '0';  // weekly closed days until the team changes them in the planner (0 = Sunday ... 6 = Saturday)
var BLOCK_SHEET = 'Blocked Dates';
var BLOCK_COLS = ['date', 'state', 'reason', 'updatedAt'];

var COLS = ['id', 'ref', 'status', 'source', 'submittedAt', 'bookingFor', 'schoolName', 'contactName',
  'mobile', 'email', 'children', 'staff', 'helpers', 'classes', 'city', 'preferredDate', 'alternateDate',
  'preferredTime', 'notes', 'visitDate', 'startTime', 'endTime', 'reportingTime', 'schoolNote',
  'internalNote', 'confirmedAt', 'emailSent', 'schoolAck', 'schoolAckAt', 'updatedAt', 'reminderSent'];

var EDITABLE = ['schoolName', 'contactName', 'mobile', 'email', 'children', 'staff', 'helpers',
  'classes', 'city', 'preferredDate', 'alternateDate', 'preferredTime', 'notes', 'visitDate', 'startTime',
  'endTime', 'reportingTime', 'schoolNote', 'internalNote'];

var STATUSES = ['Requested', 'Confirmed', 'Completed', 'Cancelled'];

// Actions anyone can call. Everything else needs a team sign-in.
var PUBLIC_ACTIONS = { submit: 1, ack: 1 };

var MAX_PIN_FAILS = 10;           // wrong PINs allowed before the planner locks...
var PIN_LOCK_SECONDS = 15 * 60;   // ...for this long (run unlockPlanner to clear it sooner)
var SESSION_SECONDS = 6 * 60 * 60; // a planner sign-in lasts 6 hours of inactivity at most
var MAX_REQUESTS_PER_HOUR = 30;   // website booking requests accepted per hour, across everyone

/* ---------- entry points ---------- */

function setup() {
  getSheet_();
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TEAM_PIN')) {
    throw new Error('Add TEAM_PIN in Project Settings > Script Properties, then run setup again.');
  }
  // Touch MailApp so the email permission is requested during setup.
  MailApp.getRemainingDailyQuota();
  getBlogSheet_();
  getBlockSheet_();
  blogFolder_(); // asks for Google Drive permission (blog photos are stored in Drive)
  Logger.log('Setup complete. Now Deploy > New deployment > Web app.');
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === 'booking') return out_(publicView_(p.id));
    if (p.action === 'availability') return out_(availability_());
    if (p.action === 'posts') return out_({ ok: true, posts: blogAll_().filter(function (x) { return x.status === 'Published'; }).map(blogStrip_) });
    return out_({ ok: true, service: 'Little Chef API' });
  } catch (err) {
    return out_(fail_(err));
  }
}

function doPost(e) {
  var b;
  try {
    b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return out_({ ok: false, error: 'Bad request' });
  }
  if (!b || typeof b !== 'object') return out_({ ok: false, error: 'Bad request' });
  // Team sign-in is checked before taking the lock, so wrong-PIN delays never hold up school bookings.
  try {
    if (b.action === 'login') return out_(login_(b.pin));
    if (b.action === 'logout') { endSession_(b.token); return out_({ ok: true }); }
    if (!PUBLIC_ACTIONS[b.action]) auth_(b);
  } catch (err) {
    return out_(fail_(err));
  }
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    switch (b.action) {
      case 'submit': return out_(submit_(b.data || {}));
      case 'ack': return out_(ack_(b.id));
      case 'list': return out_({ ok: true, visits: readAll_().map(strip_), blocked: blockAll_().map(blockStrip_), closedDays: closedDays_() });
      case 'blockDates': return out_(setDates_(b.dates, 'Blocked', b.reason));
      case 'openDates': return out_(setDates_(b.dates, 'Open', b.reason));
      case 'closedDays': return out_(setClosedDays_(b.days));
      case 'save': return out_(save_(b.visit || {}, !!b.sendEmail));
      case 'status': return out_(setStatus_(b.id, b.status));
      case 'delete': return out_(del_(b.id));
      case 'remind': return out_(remindOne_(b.id));
      case 'blogList': return out_({ ok: true, posts: blogAll_().map(blogStrip_) });
      case 'blogSave': return out_(blogSave_(b.post || {}));
      case 'blogDelete': return out_(blogDelete_(b.id));
      case 'upload': return out_(upload_(b));
      default: return out_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    return out_(fail_(err));
  } finally {
    lock.releaseLock();
  }
}

/* ---------- actions ---------- */

function submit_(d) {
  if (d.company_site) return { ok: true, ref: 'LC-OK' }; // spam trap: bots fill this hidden field
  if (!underLimit_('submit', MAX_REQUESTS_PER_HOUR, 3600)) {
    return { ok: false, error: 'We are receiving a lot of requests right now. Please call or WhatsApp us on ' + PHONE + '.' };
  }
  var name = clean_(d.contactName, 80);
  var mobile = clean_(d.mobile, 20);
  // The factory-visit programme is for schools only: parent/family enquiries are not accepted.
  if (d.bookingFor && d.bookingFor !== 'School') return { ok: false, error: 'Little Chef factory visits are for school groups only.' };
  if (!clean_(d.schoolName, 160)) return { ok: false, error: 'Please add your school name.' };
  if (!name || mobile.replace(/\D/g, '').length < 8) return { ok: false, error: 'Please add a name and a valid mobile number.' };
  var now = now_();
  var o = { id: Utilities.getUuid(), ref: nextRef_(), status: 'Requested', source: 'Website', submittedAt: now, updatedAt: now, bookingFor: 'School' };
  ['schoolName', 'contactName', 'mobile', 'email', 'children', 'staff', 'classes', 'city',
    'preferredDate', 'alternateDate', 'preferredTime', 'notes'].forEach(function (k) {
    o[k] = clean_(d[k], k === 'notes' ? 1000 : 160);
  });
  var av = availability_();
  var closed = function (s) { return !!s && (av.unavailable.indexOf(s) > -1 || s < av.from || s > av.to || !parseDate_(s)); };
  if (!o.preferredDate) return { ok: false, error: 'Please pick a visit date.' };
  if (closed(o.preferredDate)) return { ok: false, code: 'DATE', error: 'Sorry, that date is no longer available. Please pick another open date.' };
  if (closed(o.alternateDate)) return { ok: false, code: 'DATE', error: 'Sorry, your second choice date is no longer available. Please pick another open date.' };
  write_(o);
  notifyTeam_('New Little Chef request ' + o.ref + ': ' + (o.schoolName || o.contactName),
    [['Reference', o.ref], ['School', o.schoolName], ['Contact', o.contactName],
      ['Mobile', o.mobile], ['Email', o.email], ['Children', o.children], ['Teachers / adults', o.staff],
      ['Classes / ages', o.classes], ['City', o.city], ['Preferred date', o.preferredDate + (o.alternateDate ? ' (or ' + o.alternateDate + ')' : '')],
      ['Time', o.preferredTime], ['Notes', o.notes]]);
  return { ok: true, ref: o.ref };
}

function save_(v, sendEmail) {
  var all = readAll_();
  var o = v.id ? find_(all, v.id) : null;
  if (v.id && !o) return { ok: false, error: 'Visit not found. Refresh the planner.' };
  var now = now_();
  if (!o) o = { id: Utilities.getUuid(), ref: nextRef_(), source: 'Team', submittedAt: now, status: 'Requested', bookingFor: 'School' };
  EDITABLE.forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = clean_(v[k], /note/i.test(k) ? 1000 : 160);
  });
  if (v.status && STATUSES.indexOf(v.status) > -1) o.status = v.status;
  if (o.status === 'Confirmed' && !o.confirmedAt) o.confirmedAt = now;
  o.updatedAt = now;
  var emailed = false, emailError = '';
  if (sendEmail && o.status === 'Confirmed') {
    if (!o.email) emailError = 'No email address for this school.';
    else {
      try { sendConfirmation_(o); o.emailSent = now; emailed = true; }
      catch (err) { emailError = String(err.message || err); }
    }
  }
  write_(o);
  availabilityChanged_();
  return { ok: true, visit: strip_(o), link: link_(o), emailed: emailed, emailError: emailError };
}

function setStatus_(id, status) {
  if (STATUSES.indexOf(status) < 0) return { ok: false, error: 'Unknown status' };
  var o = find_(readAll_(), id);
  if (!o) return { ok: false, error: 'Visit not found' };
  o.status = status;
  if (status === 'Confirmed' && !o.confirmedAt) o.confirmedAt = now_();
  o.updatedAt = now_();
  write_(o);
  availabilityChanged_();
  return { ok: true, visit: strip_(o) };
}

function del_(id) {
  var o = find_(readAll_(), id);
  if (!o) return { ok: false, error: 'Visit not found' };
  getSheet_().deleteRow(o._row);
  availabilityChanged_();
  return { ok: true };
}

function ack_(id) {
  var o = find_(readAll_(), id);
  if (!o || o.status !== 'Confirmed') return { ok: false, error: 'This booking is not open for confirmation.' };
  if (!o.schoolAck) {
    o.schoolAck = 'Yes';
    o.schoolAckAt = now_();
    o.updatedAt = o.schoolAckAt;
    write_(o);
    notifyTeam_('School confirmed: ' + (o.schoolName || o.contactName) + ' — ' + o.visitDate,
      [['Reference', o.ref], ['School', o.schoolName], ['Visit date', o.visitDate], ['Confirmed by school at', o.schoolAckAt]]);
  }
  return { ok: true, booking: publicFields_(o) };
}

function publicView_(id) {
  var o = find_(readAll_(), id);
  if (!o) return { ok: false, error: 'Booking not found' };
  return { ok: true, booking: publicFields_(o) };
}


/* ---------- booking calendar: open, booked and blocked dates ---------- */

// Public: the dates schools cannot pick. Only dates are shared, never school names or reasons.
function availability_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('availability');
  if (hit) return JSON.parse(hit);
  var tz = 'Asia/Kolkata';
  var start = new Date(); start.setDate(start.getDate() + MIN_NOTICE_DAYS);
  var end = new Date(); end.setDate(end.getDate() + BOOKING_WINDOW_DAYS);
  var from = Utilities.formatDate(start, tz, 'yyyy-MM-dd'), to = Utilities.formatDate(end, tz, 'yyyy-MM-dd');
  var closed = closedDays_();
  var state = {};
  blockAll_().forEach(function (r) { state[r.date] = r.state; });
  var count = {};
  readAll_().forEach(function (v) {
    if (v.status !== 'Confirmed' && v.status !== 'Completed') return;
    var d = v.visitDate || v.preferredDate;
    if (d) count[d] = (count[d] || 0) + 1;
  });
  var out = [];
  var d = parseDate_(from), last = parseDate_(to);
  while (d && d <= last) {
    var iso = Utilities.formatDate(d, tz, 'yyyy-MM-dd');
    var off = state[iso] === 'Blocked' || (closed.indexOf(d.getDay()) > -1 && state[iso] !== 'Open') || (count[iso] || 0) >= MAX_VISITS_PER_DAY;
    if (off) out.push(iso);
    d.setDate(d.getDate() + 1);
  }
  var res = { ok: true, from: from, to: to, closedDays: closed, unavailable: out };
  try { cache.put('availability', JSON.stringify(res), 300); } catch (err) { /* too big to cache: fine */ }
  return res;
}

function availabilityChanged_() { CacheService.getScriptCache().remove('availability'); }

function closedDays_() {
  var v = PropertiesService.getScriptProperties().getProperty('CLOSED_WEEKDAYS');
  if (v === null) v = DEFAULT_CLOSED_DAYS;
  return String(v).split(',').filter(function (x) { return /^[0-6]$/.test(x); }).map(Number);
}

function setClosedDays_(days) {
  var list = (Array.isArray(days) ? days : []).map(String).filter(function (x) { return /^[0-6]$/.test(x); });
  PropertiesService.getScriptProperties().setProperty('CLOSED_WEEKDAYS', list.join(','));
  availabilityChanged_();
  return { ok: true, closedDays: closedDays_() };
}

function getBlockSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(BLOCK_SHEET);
  if (!sh) {
    sh = ss.insertSheet(BLOCK_SHEET);
    sh.getRange(1, 1, 1, BLOCK_COLS.length).setValues([BLOCK_COLS]).setFontWeight('bold').setBackground('#F2C7C0');
    sh.setFrozenRows(1);
  }
  return sh;
}

function blockAll_() {
  var sh = getBlockSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, BLOCK_COLS.length).getDisplayValues();
  var out = [];
  vals.forEach(function (r, i) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r[0])) return;
    var o = { _row: i + 2 };
    BLOCK_COLS.forEach(function (c, j) { o[c] = r[j]; });
    if (o.state !== 'Open') o.state = 'Blocked';
    out.push(o);
  });
  return out;
}

function blockStrip_(o) { return { date: o.date, state: o.state, reason: o.reason }; }

// Team: block dates (holidays, maintenance) or open dates (e.g. a Sunday that is normally closed).
// Opening a blocked date simply removes the block.
function setDates_(dates, state, reason) {
  var list = (Array.isArray(dates) ? dates : [dates]).map(String).filter(function (x) { return !!parseDate_(x); });
  if (!list.length) return { ok: false, error: 'Pick at least one date.' };
  if (list.length > 400) return { ok: false, error: 'Please block at most 400 days at a time.' };
  var sh = getBlockSheet_();
  var rows = blockAll_();
  var byDate = {};
  rows.forEach(function (r) { byDate[r.date] = r; });
  var closed = closedDays_();
  // Delete existing rows for these dates (bottom-up so row numbers stay valid), then add new ones.
  rows.filter(function (r) { return list.indexOf(r.date) > -1; })
    .sort(function (a, b) { return b._row - a._row; })
    .forEach(function (r) { sh.deleteRow(r._row); });
  var now = now_(), add = [];
  list.forEach(function (iso) {
    var weeklyClosed = closed.indexOf(parseDate_(iso).getDay()) > -1;
    if (state === 'Blocked') add.push([iso, 'Blocked', clean_(reason, 120), now]);
    else if (weeklyClosed) add.push([iso, 'Open', clean_(reason, 120), now]); // override the weekly closed day
  });
  if (add.length) {
    var start = sh.getLastRow() + 1;
    sh.getRange(start, 1, add.length, BLOCK_COLS.length).setNumberFormat('@').setValues(add);
  }
  availabilityChanged_();
  return { ok: true, blocked: blockAll_().map(blockStrip_), closedDays: closed };
}


/* ---------- blog ---------- */

var BLOG_SHEET = 'Blog';
var BLOG_COLS = ['id', 'slug', 'status', 'date', 'title', 'category', 'author', 'cover', 'excerpt', 'body', 'updatedAt'];

function getBlogSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(BLOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(BLOG_SHEET);
    sh.getRange(1, 1, 1, BLOG_COLS.length).setValues([BLOG_COLS]).setFontWeight('bold').setBackground('#C2F9FF');
    sh.setFrozenRows(1);
  }
  return sh;
}

function blogAll_() {
  var sh = getBlogSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, BLOG_COLS.length).getDisplayValues();
  var out = [];
  vals.forEach(function (r, i) {
    if (!r[0]) return;
    var o = { _row: i + 2 };
    BLOG_COLS.forEach(function (c, j) { o[c] = r[j]; });
    out.push(o);
  });
  return out;
}

function blogStrip_(o) {
  var c = {};
  BLOG_COLS.forEach(function (k) { c[k] = o[k] == null ? '' : o[k]; });
  return c;
}

function slugify_(t) {
  return String(t || 'post').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'post';
}

function blogSave_(p) {
  var all = blogAll_();
  var o = null;
  if (p.id) { for (var i = 0; i < all.length; i++) if (all[i].id === p.id) o = all[i]; }
  if (p.id && !o) return { ok: false, error: 'Post not found. Refresh the planner.' };
  if (!clean_(p.title, 160)) return { ok: false, error: 'Please add a title.' };
  if (!o) o = { id: Utilities.getUuid() };
  ['title', 'category', 'author', 'cover', 'excerpt', 'date'].forEach(function (k) { if (k in p) o[k] = clean_(p[k], k === 'excerpt' ? 400 : 300); });
  if ('body' in p) o.body = String(p.body || '').slice(0, 45000);
  if (o.cover && !/^(https:\/\/|assets\/)/.test(o.cover)) o.cover = ''; // only web (https) or site images
  o.status = p.status === 'Published' ? 'Published' : 'Draft';
  if (!o.date) o.date = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd');
  if (!o.slug) {
    var base = slugify_(o.title), slug = base, n = 2;
    var taken = function (s) { return all.some(function (x) { return x.slug === s && x.id !== o.id; }); };
    while (taken(slug)) slug = base + '-' + (n++);
    o.slug = slug;
  }
  o.updatedAt = now_();
  var sh = getBlogSheet_();
  var row = o._row || sh.getLastRow() + 1;
  var vals = BLOG_COLS.map(function (c) { var v = o[c] == null ? '' : String(o[c]); return /^[=+\-@]/.test(v) ? "'" + v : v; });
  sh.getRange(row, 1, 1, BLOG_COLS.length).setNumberFormat('@').setValues([vals]);
  o._row = row;
  return { ok: true, post: blogStrip_(o) };
}

function blogDelete_(id) {
  var all = blogAll_();
  for (var i = 0; i < all.length; i++) if (all[i].id === id) { getBlogSheet_().deleteRow(all[i]._row); return { ok: true }; }
  return { ok: false, error: 'Post not found' };
}

function blogFolder_() {
  var name = 'Little Chef Blog Images';
  var it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

function upload_(b) {
  var mime = String(b.mime || '');
  if (!/^image\/(jpeg|png|webp)$/.test(mime)) return { ok: false, error: 'Please upload a JPG, PNG or WebP image.' };
  var data = String(b.data || '');
  if (data.length > 6 * 1024 * 1024) return { ok: false, error: 'Image is too large (max 4 MB).' };
  var bytes = Utilities.base64Decode(data);
  if (bytes.length > 4 * 1024 * 1024) return { ok: false, error: 'Image is too large (max 4 MB).' };
  var file = blogFolder_().createFile(Utilities.newBlob(bytes, mime, clean_(b.name, 80) || 'blog-image'));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  return { ok: true, url: 'https://lh3.googleusercontent.com/d/' + file.getId() };
}

/* ---------- email ---------- */

// The invitation sent to the school once the team confirms a visit.
function sendConfirmation_(o) {
  var html = schoolEmail_(o, 'invite');
  var opts = { to: o.email, subject: 'Invitation: ' + PROGRAM_NAME + ' on ' + dateShort_(o.visitDate) + ' — ' + (o.schoolName || o.contactName),
    htmlBody: html, name: 'Little Chef by Pista House' };
  var team = PropertiesService.getScriptProperties().getProperty('TEAM_EMAIL');
  if (team) opts.replyTo = team;
  MailApp.sendEmail(opts);
}

function sendReminder_(o) {
  var opts = { to: o.email, subject: 'Reminder: ' + PROGRAM_NAME + ' ' + whenWord_(o.visitDate) + ' — ' + (o.schoolName || o.contactName),
    htmlBody: schoolEmail_(o, 'reminder'), name: 'Little Chef by Pista House' };
  var team = PropertiesService.getScriptProperties().getProperty('TEAM_EMAIL');
  if (team) opts.replyTo = team;
  MailApp.sendEmail(opts);
}

// Invitation and reminder emails share one layout: programme, school, date & time, group size,
// what's included, factory location (Google Maps) and who to contact.
function schoolEmail_(o, kind) {
  var who = o.schoolName || o.contactName;
  var group = [n_(o.children) ? n_(o.children) + ' students' : '', n_(o.staff) ? n_(o.staff) + ' teachers' : '']
    .filter(String).join(' + ');
  var rows = [
    ['Programme', PROGRAM_NAME],
    ['School', who],
    ['Date', dateLong_(o.visitDate)],
    ['Time', range_(o.startTime, o.endTime)],
    ['Group size', group],
    ['Classes', o.classes]
  ].filter(function (r) { return r[1]; });
  var table = rows.map(function (r) {
    return '<tr><td style="padding:8px 12px;color:#3D56A6;font-weight:700;white-space:nowrap;vertical-align:top">' + esc_(r[0]) +
      '</td><td style="padding:8px 12px;color:#1336A3;font-weight:700">' + esc_(r[1]) + '</td></tr>';
  }).join('');
  var included = '<ul style="margin:6px 0 0;padding-left:20px">' + INCLUDED.map(function (x) { return '<li style="margin:3px 0">' + esc_(x) + '</li>'; }).join('') + '</ul>';
  var btn = function (href, label, bg, fg) {
    return '<a href="' + href + '" style="display:inline-block;background:' + bg + ';color:' + fg + ';text-decoration:none;font-weight:800;padding:12px 22px;border-radius:999px;margin:0 6px 8px 0">' + label + '</a>';
  };
  var link = link_(o);
  var invite = kind === 'invite';
  return '<div style="background:#C2F9FF;padding:24px;font-family:Arial,Helvetica,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#FFF5E1;border:3px solid #1336A3;border-radius:22px;overflow:hidden">' +
    '<div style="background:#1336A3;color:#fff;padding:20px 24px"><div style="font-size:13px;color:#E2FF88;font-weight:700">LITTLE CHEF BY PISTA HOUSE</div>' +
    '<div style="font-size:24px;font-weight:800;margin-top:4px">' + (invite ? 'You’re invited to the factory! &#127850;' : 'See you ' + esc_(whenWord_(o.visitDate)) + '! &#127850;') + '</div></div>' +
    '<div style="padding:22px 24px;color:#1336A3;font-size:15px;line-height:1.55">' +
    '<p style="margin:0 0 14px">Dear ' + esc_(o.contactName || 'Coordinator') + ',</p>' +
    (invite
      ? '<p style="margin:0 0 16px">We are delighted to invite <b>' + esc_(who) + '</b> to the <b>' + esc_(PROGRAM_NAME) + '</b>. Your visit is confirmed with these details:</p>'
      : '<p style="margin:0 0 16px">This is a friendly reminder that <b>' + esc_(who) + '</b> is visiting us ' + esc_(whenWord_(o.visitDate)) + ' for the <b>' + esc_(PROGRAM_NAME) + '</b>.</p>') +
    '<table style="width:100%;border-collapse:collapse;background:#fff;border-radius:14px">' + table + '</table>' +
    '<p style="margin:18px 0 0"><b>What’s included for every student</b></p>' + included +
    '<p style="margin:18px 0 4px"><b>Factory location</b><br>' + esc_(FACTORY_ADDRESS) + '</p>' +
    '<p style="margin:8px 0 0">' + btn(MAPS_URL, '&#128205; Open in Google Maps', '#E2FF88', '#1336A3') + '</p>' +
    '<p style="margin:2px 0 0;font-size:13px;color:#3D56A6">Please share this map link with your bus driver.</p>' +
    (o.schoolNote ? '<p style="margin:16px 0 0;padding:12px 14px;background:#E2FF88;border-radius:12px"><b>Note from our team:</b> ' + esc_(o.schoolNote) + '</p>' : '') +
    (invite && !o.schoolAck ? '<p style="margin:20px 0 8px">Please tap below to view your booking and confirm your attendance:</p>' : '<p style="margin:20px 0 8px">Your booking details:</p>') +
    '<p style="margin:0 0 10px">' + btn(link, invite && !o.schoolAck ? 'View &amp; confirm booking' : 'View booking', '#1336A3', '#fff') + '</p>' +
    '<p style="margin:10px 0 0"><b>Contact</b><br>Call or WhatsApp <a href="tel:+' + WHATSAPP + '" style="color:#1336A3;font-weight:800">' + PHONE + '</a><br>' +
    'Email <a href="mailto:' + CONTACT_EMAIL + '" style="color:#1336A3;font-weight:800">' + CONTACT_EMAIL + '</a></p>' +
    '<p style="margin:18px 0 0">Bake &bull; Learn &bull; Smile<br><b>Team Little Chef by Pista House</b></p>' +
    '</div></div></div>';
}

/* ---------- reminders ---------- */

// Emails a reminder to every confirmed school visiting tomorrow. Runs each morning once
// installReminders has been run (Apps Script editor > choose installReminders > Run).
function sendReminders() {
  var tz = 'Asia/Kolkata';
  var t = new Date(); t.setDate(t.getDate() + 1);
  var tomorrow = Utilities.formatDate(t, tz, 'yyyy-MM-dd');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    readAll_().forEach(function (o) {
      if (o.status !== 'Confirmed' || o.visitDate !== tomorrow || !o.email || o.reminderSent) return;
      try {
        sendReminder_(o);
        o.reminderSent = now_();
        write_(o);
      } catch (err) { console.error('Reminder failed for ' + o.ref + ': ' + err); }
    });
  } finally { lock.releaseLock(); }
}

// Run once from the editor: sends reminder emails every day between 9 and 10 AM.
function installReminders() {
  ScriptApp.getProjectTriggers().forEach(function (tr) {
    if (tr.getHandlerFunction() === 'sendReminders') ScriptApp.deleteTrigger(tr);
  });
  ScriptApp.newTrigger('sendReminders').timeBased().everyDays(1).atHour(9).inTimezone('Asia/Kolkata').create();
  Logger.log('Daily reminder emails are on (9 AM).');
}

// Team: send the reminder email for one visit now (from the planner).
function remindOne_(id) {
  var o = find_(readAll_(), id);
  if (!o) return { ok: false, error: 'Visit not found' };
  if (o.status !== 'Confirmed') return { ok: false, error: 'Only confirmed visits get reminders.' };
  if (!o.email) return { ok: false, error: 'No email address for this school. Send the reminder on WhatsApp.' };
  sendReminder_(o);
  o.reminderSent = now_();
  write_(o);
  return { ok: true, visit: strip_(o) };
}

function notifyTeam_(subject, rows) {
  var team = PropertiesService.getScriptProperties().getProperty('TEAM_EMAIL');
  if (!team) return;
  var body = rows.filter(function (r) { return r[1]; }).map(function (r) {
    return '<tr><td style="padding:4px 10px;color:#555">' + esc_(r[0]) + '</td><td style="padding:4px 10px"><b>' + esc_(r[1]) + '</b></td></tr>';
  }).join('');
  try {
    MailApp.sendEmail({ to: team, subject: subject, name: 'Little Chef Website',
      htmlBody: '<table style="font-family:Arial;font-size:14px">' + body + '</table><p><a href="' + SITE_URL + '/planner.html">Open the Visit Planner</a></p>' });
  } catch (err) { /* never block a booking because of email */ }
}

/* ---------- sheet helpers ---------- */

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME, 0);
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold').setBackground('#E2FF88');
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < COLS.length) {
    sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold'); // adds new columns (e.g. reminderSent)
  }
  return sh;
}

function readAll_() {
  var sh = getSheet_();
  var last = sh.getLastRow();
  if (last < 2) return [];
  var vals = sh.getRange(2, 1, last - 1, COLS.length).getDisplayValues();
  var out = [];
  vals.forEach(function (r, i) {
    if (!r[0]) return;
    var o = { _row: i + 2 };
    COLS.forEach(function (c, j) { o[c] = r[j]; });
    out.push(o);
  });
  return out;
}

function write_(o) {
  var sh = getSheet_();
  var row = o._row || sh.getLastRow() + 1;
  var vals = COLS.map(function (c) {
    var v = o[c] == null ? '' : String(o[c]);
    return /^[=+\-@]/.test(v) ? "'" + v : v;
  });
  sh.getRange(row, 1, 1, COLS.length).setNumberFormat('@').setValues([vals]);
  o._row = row;
}

function find_(all, id) {
  if (!id) return null;
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
  return null;
}

function strip_(o) {
  var c = {};
  COLS.forEach(function (k) { c[k] = o[k] == null ? '' : o[k]; });
  return c;
}

function publicFields_(o) {
  return {
    ref: o.ref, status: o.status, bookingFor: o.bookingFor, schoolName: o.schoolName,
    contactName: String(o.contactName || '').split(' ')[0], visitDate: o.visitDate || o.preferredDate,
    startTime: o.startTime, endTime: o.endTime, students: o.children, teachers: o.staff,
    classes: o.classes, schoolNote: o.schoolNote, schoolAck: o.schoolAck, schoolAckAt: o.schoolAckAt
  };
}

/* ---------- team sign-in ---------- */

// Accepts a session token from login_ (preferred) or the team PIN itself (older planner pages).
function auth_(b) {
  if (b.token && sessionValid_(b.token)) return;
  if (b.token && !b.pin) {
    var e = new Error('Your planner session has ended. Please enter the team PIN again.'); e.code = 'AUTH'; throw e;
  }
  checkPin_(b.pin);
}

function checkPin_(pin) {
  var real = PropertiesService.getScriptProperties().getProperty('TEAM_PIN');
  if (!real) { var e1 = new Error('TEAM_PIN is not set in Script Properties.'); e1.code = 'SETUP'; throw e1; }
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('pinFails') || 0);
  if (fails >= MAX_PIN_FAILS) {
    var e3 = new Error('Too many wrong PINs. The planner is locked for 15 minutes. Please try again later.'); e3.code = 'LOCKED'; throw e3;
  }
  if (!sameText_(String(pin || ''), String(real))) {
    cache.put('pinFails', String(fails + 1), PIN_LOCK_SECONDS);
    Utilities.sleep(1000);
    var e2 = new Error('Wrong PIN'); e2.code = 'AUTH'; throw e2;
  }
  cache.remove('pinFails');
}

function login_(pin) {
  checkPin_(pin);
  var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
  CacheService.getScriptCache().put('session:' + token, '1', SESSION_SECONDS);
  return { ok: true, token: token };
}

function sessionValid_(token) {
  token = String(token || '');
  if (!/^[0-9a-f]{64}$/.test(token)) return false;
  var cache = CacheService.getScriptCache();
  if (!cache.get('session:' + token)) return false;
  cache.put('session:' + token, '1', SESSION_SECONDS); // keep an active session alive
  return true;
}

function endSession_(token) {
  token = String(token || '');
  if (/^[0-9a-f]{64}$/.test(token)) CacheService.getScriptCache().remove('session:' + token);
}

// Run this from the Apps Script editor to unlock the planner after too many wrong PINs.
function unlockPlanner() {
  CacheService.getScriptCache().remove('pinFails');
  Logger.log('Planner unlocked.');
}

// Compares two strings in constant time, so response timing does not reveal the PIN.
function sameText_(a, b) {
  var x = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, a, Utilities.Charset.UTF_8);
  var y = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b, Utilities.Charset.UTF_8);
  var diff = 0;
  for (var i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// Counts calls per time window; returns false once the window's limit is used up.
function underLimit_(key, max, seconds) {
  var cache = CacheService.getScriptCache();
  var bucket = 'rate:' + key + ':' + Math.floor(Date.now() / (seconds * 1000));
  var n = Number(cache.get(bucket) || 0) + 1;
  cache.put(bucket, String(n), seconds + 60);
  return n <= max;
}

// Errors we raise on purpose (with a code) are shown as they are; anything unexpected
// is logged for the owner and returned as a plain message, so internals are never exposed.
function fail_(err) {
  if (err && err.code) return { ok: false, error: String(err.message), code: err.code };
  console.error(err && err.stack ? err.stack : err);
  return { ok: false, error: 'Something went wrong. Please try again.' };
}

function nextRef_() {
  var p = PropertiesService.getScriptProperties();
  var n = Number(p.getProperty('SEQ') || 0) + 1;
  p.setProperty('SEQ', String(n));
  return 'LC-' + Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyMM') + '-' + ('000' + n).slice(-3);
}

function link_(o) { return SITE_URL + '/confirmation.html?id=' + encodeURIComponent(o.id); }
function now_() { return Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm'); }
function clean_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max || 200); }
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

function parseDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : null;
}
function dateLong_(s) { var d = parseDate_(s); return d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'EEEE, d MMMM yyyy') : s; }
function dateShort_(s) { var d = parseDate_(s); return d ? Utilities.formatDate(d, Session.getScriptTimeZone(), 'd MMM yyyy') : s; }
function time12_(t) {
  var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  if (!m) return t || '';
  var h = Number(m[1]), ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return h + ':' + m[2] + ' ' + ap;
}
function n_(v) { var x = parseInt(v, 10); return isNaN(x) ? 0 : x; }
// "tomorrow", "today" or "on Monday, 3 March 2027"
function whenWord_(s) {
  var tz = 'Asia/Kolkata', today = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var t = new Date(); t.setDate(t.getDate() + 1);
  if (s === today) return 'today';
  if (s === Utilities.formatDate(t, tz, 'yyyy-MM-dd')) return 'tomorrow';
  return 'on ' + dateLong_(s);
}
function range_(a, b) { return a ? time12_(a) + (b ? ' to ' + time12_(b) : '') : ''; }
