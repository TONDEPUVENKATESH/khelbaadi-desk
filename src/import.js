const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "..");
const csvPath = path.join(root, "data", "register-sample.csv");
const dbPath = path.join(root, "data", "bookings.db");
const unreadPath = path.join(root, "output", "unread-rows.csv");

// Small CSV reader that understands quoted commas.
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], next = text[i + 1];
    if (quoted && ch === '"' && next === '"') { cell += '"'; i++; }
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === ",") { row.push(cell); cell = ""; }
    else if (!quoted && (ch === "\n" || ch === "\r")) {
      if (ch === "\r" && next === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const headers = rows.shift().map((h) => h.trim());
  return rows.filter((r) => r.some((c) => c.trim())).map((r) =>
    Object.fromEntries(headers.map((h, i) => [h, (r[i] || "").trim()]))
  );
}

const months = { jan:1, january:1, feb:2, february:2, mar:3, march:3, apr:4, april:4,
  may:5, jun:6, june:6, jul:7, july:7, aug:8, august:8, sep:9, sept:9, september:9,
  oct:10, october:10, nov:11, november:11, dec:12, december:12 };

function makeDate(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

function parseDate(value) {
  const s = value.trim().toLowerCase();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return makeDate(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2}|\d{4})$/);
  if (m) return makeDate(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
  m = s.match(/^(\d{1,2})[\s-]+([a-z]+)(?:[\s-]+(\d{2}|\d{4}))?$/);
  if (!m) {
    m = s.match(/^([a-z]+)\s+(\d{1,2})(?:,?\s+(\d{2}|\d{4}))?$/);
    if (m) m = [m[0], m[2], m[1], m[3]];
  }
  if (!m || !months[m[2]]) return null;
  const month = months[m[2]];
  let year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
  if (!year) year = month === 12 ? 2026 : month === 1 ? 2027 : null;
  return year ? makeDate(year, month, +m[1]) : null;
}

function parseTime(value) {
  const s = value.trim().toLowerCase().replace(/\bnoon\b/g, "pm")
    .replace(/\bto\b/g, "-").replace(/[–—]/g, "-");
  const parts = s.split("-").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 1 || parts.length > 2) return null;
  const read = (p) => {
    const m = p.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
    if (!m || (m[2] && m[2] !== "00")) return null;
    return { hour: +m[1], suffix: m[3] || null };
  };
  const a = read(parts[0]);
  const b = parts[1] ? read(parts[1]) : null;
  if (!a || (parts[1] && !b)) return null;
  const convert = (hour, suffix, isEnd) => {
    if (!suffix) return hour;
    if (hour < 1 || hour > 12) return null;
    if (suffix === "am") return hour === 12 ? (isEnd ? 24 : 0) : hour;
    return hour === 12 ? 12 : hour + 12;
  };
  let start, end;
  if (!b) {
    start = convert(a.hour, a.suffix, false);
    end = start === null ? null : start + 1;
  } else if (a.suffix && b.suffix) {
    start = convert(a.hour, a.suffix, false);
    end = convert(b.hour, b.suffix, true);
  } else if (b.suffix) {
    end = convert(b.hour, b.suffix, true);
    start = convert(a.hour, b.suffix, false);
    if (start !== null && end !== null && start >= end) {
      start = convert(a.hour, b.suffix === "am" ? "pm" : "am", false);
    }
  } else if (a.suffix) {
    start = convert(a.hour, a.suffix, false);
    end = convert(b.hour, a.suffix, true);
  } else {
    start = a.hour; end = b.hour;
  }
  if (start === null || end === null || start < 0 || end > 24 || end <= start || end - start > 3) return null;
  return { start, end };
}

const cleanKey = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
function parsePitch(venueValue, courtValue) {
  const venueKey = cleanKey(venueValue), court = cleanKey(courtValue);
  const venue = ["vn", "vijaynagar"].includes(venueKey) ? "VN"
    : venueKey === "rau" ? "RAU"
    : ["pl", "palasia"].includes(venueKey) ? "PL" : null;
  if (!venue) return null;
  const map = {
    VN: { box1:"VN-C1", b1:"VN-C1", c1:"VN-C1", cricket1:"VN-C1", cricketbox1:"VN-C1",
          box2:"VN-C2", b2:"VN-C2", c2:"VN-C2", cricket2:"VN-C2", cricketbox2:"VN-C2" },
    RAU: { cricket:"RAU-C1", box:"RAU-C1", c1:"RAU-C1", cricketbox:"RAU-C1", boxcricket:"RAU-C1",
           football:"RAU-F1", fb:"RAU-F1", futsal:"RAU-F1", "5s":"RAU-F1", "5aside":"RAU-F1", f1:"RAU-F1" },
    PL: { "":"PL-F1", rooftop:"PL-F1", terrace:"PL-F1", football:"PL-F1", f1:"PL-F1", fb:"PL-F1" }
  };
  const pitch = map[venue][court];
  return pitch ? { venue, pitch } : null;
}

function parsePhone(value) {
  let s = value.replace(/[\s-]/g, "");
  if (s.startsWith("+91")) s = s.slice(3);
  else if (/^91\d{10}$/.test(s)) s = s.slice(2);
  else if (/^0\d{10}$/.test(s)) s = s.slice(1);
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}

function repeatDates(row, firstDate) {
  if (!/\b(every|weekly)\b/i.test(row.notes)) return [firstDate];
  const m = row.notes.match(/\b(?:every|weekly)\b(.+?)\btill\b(.+)$/i);
  if (!m) return null;
  const till = parseDate(m[2].trim());
  if (!till) return null;
  const names = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const days = new Set();
  for (const token of m[1].toLowerCase().split(/[^a-z]+/).filter(Boolean)) {
    if (token === "and") continue;
    const day = names.findIndex((name) => token.length >= 3 && name.startsWith(token));
    if (day < 0) return null;
    days.add(day);
  }
  if (!days.size) return null;
  const dates = [];
  for (let d = new Date(firstDate + "T00:00:00Z"); d <= new Date(till + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1)) {
    if (days.has(d.getUTCDay())) dates.push(d.toISOString().slice(0, 10));
  }
  return dates.length ? dates : null;
}

const rows = parseCsv(fs.readFileSync(csvPath, "utf8"))
  .sort((a, b) => a.entered_at.localeCompare(b.entered_at) || (+a.row_no - +b.row_no));

const db = new DatabaseSync(dbPath);
db.exec(`CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  row_no INTEGER NOT NULL,
  date TEXT NOT NULL,
  start_hour INTEGER NOT NULL,
  end_hour INTEGER NOT NULL,
  venue TEXT NOT NULL,
  pitch TEXT NOT NULL,
  customer TEXT NOT NULL,
  phone TEXT NOT NULL,
  paid TEXT,
  UNIQUE(pitch, date, start_hour)
)`);
const findSlot = db.prepare("SELECT * FROM bookings WHERE pitch = ? AND date = ? AND start_hour = ?");
const insert = db.prepare(`INSERT INTO bookings
  (row_no, date, start_hour, end_hour, venue, pitch, customer, phone, paid)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);

const unread = [];
const cleanRows = new Set();
let cleanBookings = 0;
const addUnread = (row, reason, date = "", slot = "") =>
  unread.push({ row_no: row.row_no, reason, date, slot, venue: row.venue, time: row.time, court: row.court, customer: row.customer });

for (const row of rows) {
  if (/\b(cancel\w*|cxl)\b|shifted to/i.test(row.notes)) { addUnread(row, "CANCELLED"); continue; }
  const date = parseDate(row.date);
  const dates = date ? repeatDates(row, date) : null;
  if (!dates) { addUnread(row, "BAD_DATE"); continue; }
  const time = parseTime(row.time);
  if (!time) { addUnread(row, "BAD_TIME"); continue; }
  const place = parsePitch(row.venue, row.court);
  if (!place) { addUnread(row, "UNKNOWN_PITCH"); continue; }
  const phone = parsePhone(row.phone);
  if (!phone) { addUnread(row, "NEEDS_PHONE"); continue; }

  for (const bookingDate of dates) {
    for (let hour = time.start; hour < time.end; hour++) {
      const slot = `${place.pitch} ${bookingDate} ${String(hour).padStart(2, "0")}:00`;
      if (bookingDate < "2026-12-15") { addUnread(row, "PAST_DATE", bookingDate, slot); continue; }
      const existing = findSlot.get(place.pitch, bookingDate, hour);
      if (!existing) {
        insert.run(+row.row_no, bookingDate, hour, hour + 1, place.venue, place.pitch,
          row.customer || "(no name)", phone, row.paid);
        cleanBookings++; cleanRows.add(row.row_no);
      } else if (existing.row_no === +row.row_no) {
        cleanBookings++; cleanRows.add(row.row_no);
      } else {
        addUnread(row, existing.phone === phone ? "DUPLICATE" : "CONFLICT", bookingDate, slot);
      }
    }
  }
}

const escapeCsv = (v) => `"${String(v).replace(/"/g, '""')}"`;
unread.sort((a, b) => +a.row_no - +b.row_no);
fs.mkdirSync(path.dirname(unreadPath), { recursive: true });
fs.writeFileSync(unreadPath,
  "row_no,reason,date,slot,venue,time,court,customer\n" +
  unread.map((u) => [u.row_no, u.reason, u.date, u.slot, u.venue, u.time, u.court, u.customer].map(escapeCsv).join(",")).join("\n") + "\n");

const totalInDb = db.prepare("SELECT COUNT(*) AS count FROM bookings").get().count;
console.log(`Rows read: ${rows.length}`);
console.log(`Clean rows: ${cleanRows.size}`);
console.log(`Clean bookings: ${cleanBookings}`);
console.log(`Unread entries: ${unread.length}`);
console.log(`Bookings in SQLite: ${totalInDb}`);
console.log("Unread list: output/unread-rows.csv");
db.close();