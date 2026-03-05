/**
 * Minimal Node.js usage example for gemini_tracker_core.js
 *
 * Run:
 *   node example.js
 *
 * This example simulates requests; swap `fakeApiCall()` with your real Gemini call.
 * If you want to call Gemini from Node, you can use the official SDK `@google/genai`.
 */

'use strict';

require('dotenv').config();
const { UsageTracker, parseRetryAfter, explainRateLimit } = require('./gemini_tracker_core');

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fakeApiCall(i) {
  // Simulate a 429 every 3 calls.
  if (i % 3 === 0) {
    const err = new Error('429 RESOURCE_EXHAUSTED: requests per minute exceeded; retry after 5s');
    throw err;
  }
  return { text: `ok-${i}` };
}

async function main() {
  const tracker = new UsageTracker({ modelName: MODEL });

  for (let i = 1; i <= 7; i++) {
    tracker.recordAttempt();
    try {
      const res = await fakeApiCall(i);
      tracker.recordSuccess();
      console.log('Response:', res.text);
    } catch (e) {
      const msg = String(e);
      if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
        const retry = parseRetryAfter(e);
        tracker.recordRateLimit(explainRateLimit(e), retry);
        console.log('Rate limited. Countdown starts now.');
      } else {
        console.error('Error:', e);
      }
    }

    console.log(tracker.formatStats({ ascii: true }));
    console.log();
    await sleep(300);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

