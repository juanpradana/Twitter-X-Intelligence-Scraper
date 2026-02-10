# Twitter/X Intelligence Scraper

Automated cross-platform Twitter (X) scraper that collects tweets every hour based on configurable keywords. Uses GraphQL API interception for reliable data extraction.

## Features

- **GraphQL Interception** — Captures data from Twitter's `SearchTimeline` API (no fragile HTML scraping)
- **Persistent Sessions** — Uses Chrome's user data directory to maintain login state
- **Auto-Login Fallback** — Automatically logs in if session expires
- **Deduplication** — SQLite database ensures no duplicate tweets
- **Cross-Platform** — Works on Windows, Linux, and macOS
- **Stealth Mode** — Uses `playwright-extra` with stealth plugin to avoid detection
- **Scheduled Runs** — `node-cron` for interval-based execution
- **PM2 Ready** — Ecosystem config included for 24/7 operation

## Prerequisites

- **Node.js** >= 18 LTS
- **Google Chrome** installed on the system
- **PM2** (optional, for production): `npm install -g pm2`

## Setup

### 1. Install Dependencies

```bash
npm install
npx playwright install chromium
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your settings:

| Variable | Description |
|---|---|
| `SEARCH_KEYWORDS` | Comma-separated keywords to search |
| `SCRAPE_INTERVAL_MINUTES` | Minutes between scrape runs (default: 60) |
| `MAX_TWEETS_PER_RUN` | Max tweets to collect per keyword per run |
| `TWITTER_USERNAME` | Your Twitter/X username |
| `TWITTER_PASSWORD` | Your Twitter/X password |
| `TWITTER_EMAIL_AUTH` | Recovery email (for verification challenges) |
| `HEADLESS` | `true` for production, `false` for debugging |
| `AUTO_LOGIN` | Enable/disable automatic login |
| `CUSTOM_USER_DATA_PATH` | Custom Chrome profile path (leave empty for auto-detect) |
| `DB_PATH` | SQLite database file path |

### 3. First Run (Manual Login)

For the first run, use headless=false to handle any 2FA/email verification:

```bash
# Set HEADLESS=false in .env first
npm run dev
```

Log in manually in the browser window. After successful login, the session is saved in your Chrome profile.

### 4. Production Run

```bash
# Set HEADLESS=true in .env
npm start
```

### 5. Run with PM2 (24/7)

```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup  # Enable auto-start on boot
```

## Commands

| Command | Description |
|---|---|
| `npm start` | Start with cron scheduling |
| `npm run dev` | Single run then exit (for testing) |
| `npm run install-browser` | Install Playwright's Chromium |

## Output

- **SQLite Database** — `./data/tweets_database.sqlite` (all tweets, deduplicated)
- **JSON Files** — `./data/tweets_<timestamp>.json` (new tweets per run)
- **Logs** — `./logs/combined.log` and `./logs/error.log`

## Architecture

```
src/
├── index.js      # Entry point, cron scheduling, lifecycle management
├── config.js     # Environment config with cross-platform path detection
├── logger.js     # Winston logger (console + file transports)
├── database.js   # SQLite operations (init, insert, deduplicate)
├── browser.js    # Playwright launch, session management, auto-login
└── scraper.js    # GraphQL interception, search URL building, scrolling
```

## Troubleshooting

- **Empty results** — Your IP may be rate-limited. Increase `SCRAPE_INTERVAL_MINUTES` to 120.
- **Login stuck** — 2FA/email verification required. Run with `HEADLESS=false` once.
- **Database growing large** — Normal for popular keywords. Monitor disk space.
- **Browser crash** — The script auto-recovers on next cron cycle. Check `error.log`.
