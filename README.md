# Task 3: Data Import and Front-Desk Day Sheet

This project imports the 42-row desk register sample, cleans dates into `YYYY-MM-DD` format, and converts venue names into `VN`, `RAU`, and `PL`. It also reads different time, court, phone, cancellation, and weekly-repeat styles, then saves each clean booking slot in SQLite. Rows or slots that cannot be imported are written to `output/unread-rows.csv` with reasons such as `BAD_DATE`, `BAD_TIME`, `UNKNOWN_PITCH`, `NEEDS_PHONE`, `CANCELLED`, `DUPLICATE`, and `CONFLICT`. From the sample, 24 rows produced 37 clean bookings, and the unread list contains 22 entries. Running the import again gives the same result and does not create duplicate bookings because each pitch, date, and start hour can be stored only once. The day-sheet page lets the front desk choose a place and date, then shows that day's bookings sorted by time with only the last four phone digits.

## How to start

Run the import:

```powershell
node src/import.js

```

Start the day sheet:

    node src/server.js

Open http://localhost:3000 in a browser.

## Files

- `src/import.js` - reads and cleans the CSV, saves bookings in SQLite, and writes the unread list
- `src/server.js` - serves the day-sheet page and bookings API
- `public/index.html` - front-desk day-sheet page
- `data/register-sample.csv` - 42-row register sample
- `output/unread-rows.csv` - rows and slots that could not be imported, with reasons
- `docs/day-sheet-VN-2026-12-19.png` - screenshot of the VN day sheet for 2026-12-19

## Day sheet screenshot

![VN day sheet for 2026-12-19](docs/day-sheet-VN-2026-12-19.png)
