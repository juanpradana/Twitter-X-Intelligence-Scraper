const { chromium } = require('playwright-extra');
const stealth = require('puppeteer-extra-plugin-stealth');
const config = require('./config');
const logger = require('./logger');

chromium.use(stealth());

function randomDelay(min = 100, max = 300) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

async function humanType(page, selector, text) {
  await page.click(selector);
  for (const char of text) {
    await page.keyboard.type(char, { delay: randomDelay(100, 300) });
  }
}

async function waitRandom(min = 3000, max = 10000) {
  const delay = Math.floor(Math.random() * (max - min + 1)) + min;
  await new Promise(resolve => setTimeout(resolve, delay));
}

async function launchBrowser() {
  logger.info(`Launching browser (headless: ${config.headless})`);
  logger.info(`User data path: ${config.userDataPath}`);

  const context = await chromium.launchPersistentContext(config.userDataPath, {
    headless: config.headless,
    channel: 'chrome',
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-blink-features=AutomationControlled',
      '--disable-infobars',
      '--window-size=1920,1080',
    ],
    viewport: { width: 1920, height: 1080 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ignoreDefaultArgs: ['--enable-automation'],
  });

  logger.info('Browser launched successfully');
  return context;
}

async function isLoggedIn(page) {
  try {
    await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(3000);

    const url = page.url();
    if (url.includes('/login') || url.includes('/i/flow/login')) {
      logger.info('Not logged in — redirected to login page');
      return false;
    }

    // Check for common logged-in indicators
    const hasNav = await page.locator('[data-testid="primaryColumn"]').count();
    if (hasNav > 0) {
      logger.info('Session is active — user is logged in');
      return true;
    }

    logger.info('Login status uncertain, assuming not logged in');
    return false;
  } catch (err) {
    logger.error(`Login check failed: ${err.message}`);
    return false;
  }
}

async function performLogin(page) {
  if (!config.autoLogin) {
    logger.warn('Auto-login is disabled. Please log in manually with HEADLESS=false');
    return false;
  }

  if (!config.twitterUsername || !config.twitterPassword) {
    logger.error('Twitter credentials not set in .env');
    return false;
  }

  try {
    logger.info('Starting auto-login flow...');

    await page.goto('https://x.com/i/flow/login', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitRandom(2000, 4000);

    // Step 1: Enter username
    logger.info('Entering username...');
    const usernameInput = page.locator('input[autocomplete="username"]');
    await usernameInput.waitFor({ state: 'visible', timeout: 15000 });
    await humanType(page, 'input[autocomplete="username"]', config.twitterUsername);
    await waitRandom(500, 1500);

    // Click Next
    const nextButtons = page.getByRole('button', { name: /next/i });
    await nextButtons.first().click();
    await waitRandom(2000, 4000);

    // Step 1.5: Check for email verification challenge
    const emailInput = page.locator('input[data-testid="ocfEnterTextTextInput"]');
    const emailVisible = await emailInput.isVisible().catch(() => false);
    if (emailVisible) {
      logger.info('Email verification challenge detected, entering email...');
      await humanType(page, 'input[data-testid="ocfEnterTextTextInput"]', config.twitterEmailAuth);
      await waitRandom(500, 1500);
      const confirmBtn = page.getByTestId('ocfEnterTextNextButton');
      await confirmBtn.click();
      await waitRandom(2000, 4000);
    }

    // Step 2: Enter password
    logger.info('Entering password...');
    const passwordInput = page.locator('input[name="password"]');
    await passwordInput.waitFor({ state: 'visible', timeout: 15000 });
    await humanType(page, 'input[name="password"]', config.twitterPassword);
    await waitRandom(500, 1500);

    // Click Login
    const loginBtn = page.getByTestId('LoginForm_Login_Button');
    await loginBtn.click();
    await waitRandom(3000, 6000);

    // Verify login success
    const currentUrl = page.url();
    if (currentUrl.includes('/home') || !currentUrl.includes('/login')) {
      logger.info('Login successful!');
      return true;
    }

    logger.warn(`Login may have failed. Current URL: ${currentUrl}`);
    return false;
  } catch (err) {
    logger.error(`Auto-login failed: ${err.message}`);
    return false;
  }
}

async function ensureAuthenticated(context) {
  const page = context.pages()[0] || await context.newPage();

  const loggedIn = await isLoggedIn(page);
  if (loggedIn) return page;

  const loginSuccess = await performLogin(page);
  if (!loginSuccess) {
    throw new Error('Authentication failed. Run with HEADLESS=false for manual login.');
  }

  return page;
}

module.exports = {
  launchBrowser,
  ensureAuthenticated,
  waitRandom,
  randomDelay,
};
