const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');
const database = require('./database');
const { waitRandom } = require('./browser');

function buildSearchUrl(keyword) {
  const now = new Date();
  const until = now.toISOString().split('T')[0];
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const query = `${keyword} until:${until} since:${since}`;
  const encoded = encodeURIComponent(query);
  return `https://x.com/search?q=${encoded}&f=live`;
}

function extractTweetsFromResponse(jsonData, keyword) {
  const tweets = [];

  try {
    const instructions =
      jsonData?.data?.search_by_raw_query?.search_timeline?.timeline?.instructions ||
      jsonData?.data?.search?.timeline_response?.timeline?.instructions ||
      [];

    for (const instruction of instructions) {
      const entries = instruction?.entries || [];
      for (const entry of entries) {
        const result =
          entry?.content?.itemContent?.tweet_results?.result ||
          entry?.content?.items?.[0]?.item?.itemContent?.tweet_results?.result ||
          null;

        if (!result) continue;

        // Handle tweet with tombstone or promoted content
        const tweetData = result?.tweet || result;
        const legacy = tweetData?.legacy;
        const core = tweetData?.core?.user_results?.result?.legacy;

        if (!legacy || !legacy.id_str) continue;

        const metrics = legacy;
        const views = tweetData?.views?.count;

        tweets.push({
          tweet_id: legacy.id_str,
          full_text: legacy.full_text || '',
          user_handle: core?.screen_name || '',
          user_name: core?.name || '',
          created_at: legacy.created_at || '',
          retweet_count: metrics.retweet_count || 0,
          favorite_count: metrics.favorite_count || 0,
          reply_count: metrics.reply_count || 0,
          quote_count: metrics.quote_count || 0,
          bookmark_count: metrics.bookmark_count || 0,
          views_count: parseInt(views, 10) || 0,
          keyword: keyword,
          scraped_at: new Date().toISOString(),
        });
      }
    }
  } catch (err) {
    logger.error(`Error extracting tweets from response: ${err.message}`);
  }

  return tweets;
}

async function randomScroll(page) {
  const scrollAmount = Math.floor(Math.random() * 800) + 400;
  await page.evaluate((amount) => {
    window.scrollBy(0, amount);
  }, scrollAmount);
  await waitRandom(3000, 10000);
}

async function scrapeKeyword(page, keyword) {
  const collectedTweets = [];
  let interceptedResponses = 0;

  const url = buildSearchUrl(keyword);
  logger.info(`Scraping keyword "${keyword}" — URL: ${url}`);

  // Set up GraphQL response interception
  const responseHandler = async (response) => {
    try {
      const reqUrl = response.url();
      if (!reqUrl.includes('SearchTimeline')) return;

      const status = response.status();
      if (status !== 200) {
        logger.warn(`SearchTimeline responded with status ${status}`);
        return;
      }

      const json = await response.json();
      const tweets = extractTweetsFromResponse(json, keyword);
      interceptedResponses++;

      if (tweets.length > 0) {
        logger.info(`Intercepted ${tweets.length} tweets from SearchTimeline response #${interceptedResponses}`);
        collectedTweets.push(...tweets);
      }
    } catch (err) {
      // Silently ignore non-JSON responses
    }
  };

  page.on('response', responseHandler);

  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitRandom(3000, 6000);

    // Check if we got an empty/error page
    const noResults = await page.locator('div[data-testid="empty_state_header_text"]').count();
    if (noResults > 0) {
      logger.info(`No results found for keyword "${keyword}"`);
      page.removeListener('response', responseHandler);
      return [];
    }

    // Scroll to load more tweets
    const maxScrolls = 10;
    let scrollCount = 0;

    while (collectedTweets.length < config.maxTweetsPerRun && scrollCount < maxScrolls) {
      await randomScroll(page);
      scrollCount++;
      logger.info(`Scroll ${scrollCount}/${maxScrolls} — collected ${collectedTweets.length} tweets so far`);

      // Check if we've reached the end of results
      const endOfResults = await page.locator('div[data-testid="empty_state_body_text"]').count();
      if (endOfResults > 0) {
        logger.info('Reached end of search results');
        break;
      }
    }

    // Wait a bit more for any pending responses
    await waitRandom(2000, 4000);

  } catch (err) {
    logger.error(`Error during scraping keyword "${keyword}": ${err.message}`);
  } finally {
    page.removeListener('response', responseHandler);
  }

  // Deduplicate within this batch by tweet_id
  const uniqueMap = new Map();
  for (const tweet of collectedTweets) {
    if (!uniqueMap.has(tweet.tweet_id)) {
      uniqueMap.set(tweet.tweet_id, tweet);
    }
  }

  const uniqueTweets = Array.from(uniqueMap.values()).slice(0, config.maxTweetsPerRun);
  logger.info(`Keyword "${keyword}": ${uniqueTweets.length} unique tweets collected (${interceptedResponses} API responses intercepted)`);

  return uniqueTweets;
}

async function runScrapeSession(page) {
  const allNewTweets = [];
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  for (const keyword of config.searchKeywords) {
    try {
      const tweets = await scrapeKeyword(page, keyword);

      if (tweets.length === 0) {
        logger.info(`No tweets found for keyword "${keyword}"`);
        continue;
      }

      // Filter out tweets already in database
      const newTweets = tweets.filter(t => !database.tweetExists(t.tweet_id));
      logger.info(`Keyword "${keyword}": ${newTweets.length} new tweets (${tweets.length - newTweets.length} duplicates skipped)`);

      if (newTweets.length > 0) {
        const inserted = database.insertTweetsBatch(newTweets);
        logger.info(`Inserted ${inserted} tweets into database`);
        allNewTweets.push(...newTweets);
      }

      // Wait between keywords to avoid rate limits
      if (config.searchKeywords.indexOf(keyword) < config.searchKeywords.length - 1) {
        logger.info('Waiting between keywords...');
        await waitRandom(5000, 15000);
      }
    } catch (err) {
      logger.error(`Failed to scrape keyword "${keyword}": ${err.message}`);
    }
  }

  // Save new tweets to JSON file
  if (allNewTweets.length > 0) {
    if (!fs.existsSync(config.dataDir)) {
      fs.mkdirSync(config.dataDir, { recursive: true });
    }

    const jsonPath = path.join(config.dataDir, `tweets_${timestamp}.json`);
    fs.writeFileSync(jsonPath, JSON.stringify(allNewTweets, null, 2), 'utf-8');
    logger.info(`Saved ${allNewTweets.length} new tweets to ${jsonPath}`);
  }

  const totalInDb = database.getTweetCount();
  logger.info(`Scrape session complete. New tweets: ${allNewTweets.length} | Total in DB: ${totalInDb}`);

  return allNewTweets;
}

module.exports = {
  runScrapeSession,
  buildSearchUrl,
  extractTweetsFromResponse,
};
