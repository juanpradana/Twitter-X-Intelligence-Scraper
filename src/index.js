const cron = require('node-cron');
const config = require('./config');
const logger = require('./logger');
const database = require('./database');
const { launchBrowser, ensureAuthenticated } = require('./browser');
const { runScrapeSession } = require('./scraper');

const isRunOnce = process.argv.includes('--run-once');

let browserContext = null;
let isRunning = false;

async function executeScrapeJob() {
  if (isRunning) {
    logger.warn('Previous scrape job still running, skipping this cycle');
    return;
  }

  isRunning = true;
  logger.info('=== Starting scrape job ===');

  try {
    // Launch browser if not already open
    if (!browserContext) {
      browserContext = await launchBrowser();
    }

    // Ensure we're authenticated
    const page = await ensureAuthenticated(browserContext);

    // Run the scrape session
    const newTweets = await runScrapeSession(page);
    logger.info(`=== Scrape job finished. ${newTweets.length} new tweets collected ===`);
  } catch (err) {
    logger.error(`Scrape job failed: ${err.message}`);
    logger.error(err.stack);

    // Close browser on error so it can be relaunched next cycle
    await closeBrowser();
  } finally {
    isRunning = false;
  }
}

async function closeBrowser() {
  if (browserContext) {
    try {
      await browserContext.close();
    } catch (err) {
      logger.error(`Error closing browser: ${err.message}`);
    }
    browserContext = null;
  }
}

async function shutdown(signal) {
  logger.info(`Received ${signal}. Shutting down gracefully...`);
  await closeBrowser();
  database.close();
  process.exit(0);
}

// Graceful shutdown handlers
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', async (err) => {
  logger.error(`Uncaught exception: ${err.message}`);
  logger.error(err.stack);
  await closeBrowser();
  database.close();
  process.exit(1);
});
process.on('unhandledRejection', async (reason) => {
  logger.error(`Unhandled rejection: ${reason}`);
  await closeBrowser();
  database.close();
  process.exit(1);
});

async function main() {
  logger.info('========================================');
  logger.info('  Twitter/X Intelligence Scraper v1.0');
  logger.info('========================================');
  logger.info(`Keywords: ${config.searchKeywords.join(', ')}`);
  logger.info(`Interval: every ${config.scrapeIntervalMinutes} minutes`);
  logger.info(`Max tweets per run: ${config.maxTweetsPerRun}`);
  logger.info(`Headless: ${config.headless}`);
  logger.info(`Auto-login: ${config.autoLogin}`);
  logger.info(`Database: ${config.dbPath}`);
  logger.info('----------------------------------------');

  if (config.searchKeywords.length === 0) {
    logger.error('No search keywords configured. Set SEARCH_KEYWORDS in .env');
    process.exit(1);
  }

  // Initialize database
  database.initialize();

  if (isRunOnce) {
    logger.info('Running in single-run mode (--run-once)');
    await executeScrapeJob();
    await closeBrowser();
    database.close();
    logger.info('Single run complete. Exiting.');
    process.exit(0);
  }

  // Run immediately on start
  await executeScrapeJob();

  // Schedule recurring runs
  const intervalMinutes = config.scrapeIntervalMinutes;
  const cronExpression = `*/${intervalMinutes} * * * *`;

  logger.info(`Scheduling next runs with cron: "${cronExpression}"`);

  cron.schedule(cronExpression, async () => {
    logger.info(`Cron triggered (every ${intervalMinutes} minutes)`);
    await executeScrapeJob();
  });

  logger.info('Scraper is running. Press Ctrl+C to stop.');
}

main().catch(async (err) => {
  logger.error(`Fatal error: ${err.message}`);
  logger.error(err.stack);
  await closeBrowser();
  database.close();
  process.exit(1);
});
