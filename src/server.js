const http = require("http");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "..");
const dbPath = path.join(root, "data", "bookings.db");
const pagePath = path.join(root, "public", "index.html");

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/") {
    fs.readFile(pagePath, (error, page) => {
      if (error) {
        res.writeHead(500, { "Content-Type": "text/plain" });
        res.end("Day sheet page not found");
        return;
      }
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(page);
    });
    return;
  }

  if (url.pathname === "/api/bookings") {
    const venue = url.searchParams.get("venue");
    const date = url.searchParams.get("date");

    if (!["VN", "RAU", "PL"].includes(venue) || !/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
      sendJson(res, 400, { error: "Choose a valid place and date" });
      return;
    }

    const db = new DatabaseSync(dbPath, { readOnly: true });
    const bookings = db.prepare(`
      SELECT row_no, date, start_hour, end_hour, venue, pitch, customer, phone, paid
      FROM bookings
      WHERE venue = ? AND date = ?
      ORDER BY start_hour, pitch
    `).all(venue, date);
    db.close();

    sendJson(res, 200, {
      venue,
      date,
      bookings: bookings.map((booking) => ({
        rowNo: booking.row_no,
        date: booking.date,
        start: `${String(booking.start_hour).padStart(2, "0")}:00`,
        end: `${String(booking.end_hour).padStart(2, "0")}:00`,
        venue: booking.venue,
        pitch: booking.pitch,
        customer: booking.customer,
        phoneLast4: booking.phone.slice(-4),
        paid: booking.paid || ""
      }))
    });
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("Not found");
});

server.listen(3000, () => {
  console.log("Day sheet: http://localhost:3000");
});