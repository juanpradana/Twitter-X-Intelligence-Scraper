const path = require('path');
const os = require('os');
require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });

function getDefaultUserDataPath() {
  // Use a dedicated profile directory for the scraper to avoid conflicts
  // with the user's running Chrome instance (profile lock issue).
  return path.resolve(__dirname, '..', 'chrome-profile');
}

const config = {
  // Target & Schedule
  searchKeywords: (process.env.SEARCH_KEYWORDS || '').split(',').map(k => k.trim()).filter(Boolean),
  scrapeIntervalMinutes: parseInt(process.env.SCRAPE_INTERVAL_MINUTES, 10) || 60,
  maxTweetsPerRun: parseInt(process.env.MAX_TWEETS_PER_RUN, 10) || 50,

  // Credentials
  twitterUsername: process.env.TWITTER_USERNAME || '',
  twitterPassword: process.env.TWITTER_PASSWORD || '',
  twitterEmailAuth: process.env.TWITTER_EMAIL_AUTH || '',

  // Browser
  headless: process.env.HEADLESS !== 'false',
  autoLogin: process.env.AUTO_LOGIN !== 'false',
  userDataPath: process.env.CUSTOM_USER_DATA_PATH || getDefaultUserDataPath(),

  // Storage
  dbPath: path.resolve(process.env.DB_PATH || './data/tweets_database.sqlite'),
  dataDir: path.resolve('./data'),
  logsDir: path.resolve('./logs'),
};

module.exports = config;
