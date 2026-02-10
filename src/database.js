const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const logger = require('./logger');

let db = null;

function initialize() {
  const dbDir = path.dirname(config.dbPath);
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  db = new Database(config.dbPath);
  db.pragma('journal_mode = WAL');

  db.exec(`
    CREATE TABLE IF NOT EXISTS tweets (
      tweet_id TEXT PRIMARY KEY,
      full_text TEXT NOT NULL,
      user_handle TEXT,
      user_name TEXT,
      created_at TEXT,
      retweet_count INTEGER DEFAULT 0,
      favorite_count INTEGER DEFAULT 0,
      reply_count INTEGER DEFAULT 0,
      quote_count INTEGER DEFAULT 0,
      bookmark_count INTEGER DEFAULT 0,
      views_count INTEGER DEFAULT 0,
      keyword TEXT,
      scraped_at TEXT NOT NULL
    )
  `);

  logger.info(`Database initialized at ${config.dbPath}`);
  return db;
}

function tweetExists(tweetId) {
  if (!db) initialize();
  const row = db.prepare('SELECT 1 FROM tweets WHERE tweet_id = ?').get(tweetId);
  return !!row;
}

function insertTweet(tweet) {
  if (!db) initialize();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO tweets (tweet_id, full_text, user_handle, user_name, created_at,
      retweet_count, favorite_count, reply_count, quote_count, bookmark_count, views_count,
      keyword, scraped_at)
    VALUES (@tweet_id, @full_text, @user_handle, @user_name, @created_at,
      @retweet_count, @favorite_count, @reply_count, @quote_count, @bookmark_count, @views_count,
      @keyword, @scraped_at)
  `);
  const result = stmt.run(tweet);
  return result.changes > 0;
}

function insertTweetsBatch(tweets) {
  if (!db) initialize();
  const insertStmt = db.prepare(`
    INSERT OR IGNORE INTO tweets (tweet_id, full_text, user_handle, user_name, created_at,
      retweet_count, favorite_count, reply_count, quote_count, bookmark_count, views_count,
      keyword, scraped_at)
    VALUES (@tweet_id, @full_text, @user_handle, @user_name, @created_at,
      @retweet_count, @favorite_count, @reply_count, @quote_count, @bookmark_count, @views_count,
      @keyword, @scraped_at)
  `);

  let inserted = 0;
  const transaction = db.transaction((items) => {
    for (const tweet of items) {
      const result = insertStmt.run(tweet);
      if (result.changes > 0) inserted++;
    }
  });

  transaction(tweets);
  return inserted;
}

function getTweetCount() {
  if (!db) initialize();
  const row = db.prepare('SELECT COUNT(*) as count FROM tweets').get();
  return row.count;
}

function close() {
  if (db) {
    db.close();
    db = null;
    logger.info('Database connection closed');
  }
}

module.exports = {
  initialize,
  tweetExists,
  insertTweet,
  insertTweetsBatch,
  getTweetCount,
  close,
};
