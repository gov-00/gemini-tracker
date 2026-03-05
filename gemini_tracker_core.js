/**
 * Gemini API Usage Tracker - Reusable core module (Node.js).
 *
 * Import this module into any Node.js project to track Gemini API usage:
 * - Calls this minute (RPM) and daily calls (RPD)
 * - Rate limit error count and explanation
 * - Countdown to retry when rate limited
 * - Optional model name for display
 *
 * No external dependencies.
 */

'use strict';

// Pacific offset for daily reset (Gemini RPD resets at midnight PT).
// Fixed UTC-8 (PST); no tzdata required.
const PACIFIC_OFFSET_HOURS = -8;
const PACIFIC_OFFSET_MS = PACIFIC_OFFSET_HOURS * 60 * 60 * 1000;

function _pacificMidnightUtcMs(nowUtcMs = Date.now()) {
  // Shift "now" into Pacific time, then use UTC getters to avoid local tz.
  const shifted = new Date(nowUtcMs + PACIFIC_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  const pacificMidnightShiftedMs = Date.UTC(y, m, d, 0, 0, 0, 0);
  // Convert back to real UTC ms.
  return pacificMidnightShiftedMs - PACIFIC_OFFSET_MS;
}

function _nextPacificMidnightLabel(nowUtcMs = Date.now()) {
  const shifted = new Date(nowUtcMs + PACIFIC_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  const tomorrowShiftedMs = Date.UTC(y, m, d + 1, 0, 0, 0, 0);
  const yyyy = String(new Date(tomorrowShiftedMs).getUTCFullYear()).padStart(4, '0');
  const mm = String(new Date(tomorrowShiftedMs).getUTCMonth() + 1).padStart(2, '0');
  const dd = String(new Date(tomorrowShiftedMs).getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} 00:00 PT`;
}

class UsageTracker {
  /**
   * @param {object} [opts]
   * @param {string|null} [opts.modelName]
   */
  constructor(opts = {}) {
    this.modelName = opts.modelName ?? null;
    /** @type {number[]} */
    this.callTimestamps = [];
    /** @type {number[]} */
    this.dailyTimestamps = [];
    this.rateLimitCount = 0;
    /** @type {number|null} */
    this.lastRateLimitAt = null;
    this.lastRateLimitMsg = '';
    /** @type {number|null} */
    this.retryAfterSeconds = null;
  }

  /** Record an API attempt (success or failure) for RPM/daily counts. */
  recordAttempt() {
    const now = Date.now();
    this.callTimestamps.push(now);
    this.dailyTimestamps.push(now);
    this._pruneOld();
  }

  /** Hook for successful responses (currently just prunes). */
  recordSuccess() {
    this._pruneOld();
  }

  /**
   * @param {string} [msg]
   * @param {number|null} [retryAfter]
   */
  recordRateLimit(msg = '', retryAfter = null) {
    const now = Date.now();
    this.rateLimitCount += 1;
    this.lastRateLimitAt = now;
    this.lastRateLimitMsg = msg || 'Resource exhausted (quota exceeded)';
    this.retryAfterSeconds = retryAfter != null ? retryAfter : 60;
    this._pruneOld();
  }

  _pruneOld() {
    const now = Date.now();
    // Keep only last 60s for RPM.
    const cutoff = now - 60_000;
    if (this.callTimestamps.length) {
      // Drop from front; timestamps are appended in order.
      let i = 0;
      while (i < this.callTimestamps.length && this.callTimestamps[i] < cutoff) i++;
      if (i > 0) this.callTimestamps = this.callTimestamps.slice(i);
    }

    // Keep only today's calls (Pacific midnight boundary).
    const todayStartUtcMs = _pacificMidnightUtcMs(now);
    if (this.dailyTimestamps.length) {
      let j = 0;
      while (j < this.dailyTimestamps.length && this.dailyTimestamps[j] < todayStartUtcMs) j++;
      if (j > 0) this.dailyTimestamps = this.dailyTimestamps.slice(j);
    }
  }

  callsThisMinute() {
    this._pruneOld();
    return this.callTimestamps.length;
  }

  dailyCalls() {
    this._pruneOld();
    return this.dailyTimestamps.length;
  }

  secondsUntilReset() {
    if (this.lastRateLimitAt == null || this.retryAfterSeconds == null) return null;
    const elapsedSec = Math.floor((Date.now() - this.lastRateLimitAt) / 1000);
    const remaining = this.retryAfterSeconds - elapsedSec;
    return remaining > 0 ? remaining : null;
  }

  nextDailyResetIso() {
    return _nextPacificMidnightLabel(Date.now());
  }

  /**
   * @param {object} [opts]
   * @param {number} [opts.width]
   * @param {boolean} [opts.ascii]
   */
  formatStats(opts = {}) {
    const width = opts.width ?? 70;
    const ascii = opts.ascii ?? false;
    this._pruneOld();

    const rpm = this.callsThisMinute();
    const daily = this.dailyCalls();
    const rl = this.rateLimitCount;
    const model = this.modelName || '(unknown)';

    const box = ascii
      ? { tl: '+', tr: '+', bl: '+', br: '+', h: '-', v: '|', lm: '+', rm: '+', tm: '+', bm: '+' }
      : { tl: '╭', tr: '╮', bl: '╰', br: '╯', h: '─', v: '│', lm: '├', rm: '┤', tm: '┬', bm: '┴' };

    const top = box.tl + box.h.repeat(width - 2) + box.tr;
    const mid = box.lm + box.h.repeat(width - 2) + box.rm;
    const bottom = box.bl + box.h.repeat(width - 2) + box.br;

    const padLine = (s) => box.v + s + ' '.repeat(Math.max(0, width - 2 - s.length)) + box.v;

    const lines = [
      top,
      padLine('  GEMINI USAGE TRACKER'),
      mid,
      padLine(`  Model: ${model}`),
      padLine(`  Calls this minute: ${String(rpm).padStart(4, ' ')}    Daily: ${String(daily).padStart(5, ' ')}    Rate limit errors: ${String(rl).padStart(3, ' ')}`),
      mid,
    ];

    const countdown = this.secondsUntilReset();
    if (countdown != null && countdown > 0) {
      lines.push(padLine(`  Countdown to retry: ${countdown}s`));
    } else {
      const resetStr = this.nextDailyResetIso();
      lines.push(padLine(`  Daily resets at: ${resetStr}`));
    }

    if (this.lastRateLimitMsg) {
      lines.push(padLine('  Last 429:'));
      const chunkSize = width - 6;
      for (let i = 0; i < this.lastRateLimitMsg.length; i += chunkSize) {
        const chunk = this.lastRateLimitMsg.slice(i, i + chunkSize);
        lines.push(padLine(`  ${chunk}`));
      }
    }

    lines.push(bottom);
    return lines.join('\n');
  }
}

function parseRetryAfter(err) {
  const msg = String(err).toLowerCase();
  let m = msg.match(/retry[_\s]?(?:after|in)[_\s]*(\d+)\s*(?:s|sec|second)/);
  if (m) return Number(m[1]);
  m = msg.match(/(\d+)\s*s(?:ec(?:ond)?s?)?\s*(?:until|before)/);
  if (m) return Number(m[1]);
  return null;
}

function explainRateLimit(err) {
  const msg = String(err);
  const msgLower = msg.toLowerCase();
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msgLower.includes('resource exhausted')) {
    const parts = ['Rate limit hit (429 RESOURCE_EXHAUSTED).'];
    if (msgLower.includes('per minute') || msgLower.includes('rpm')) {
      parts.push('You exceeded requests per minute (RPM). Wait ~60s and retry.');
    } else if (msgLower.includes('per day') || msgLower.includes('rpd')) {
      parts.push('You exceeded requests per day (RPD). Resets at midnight Pacific.');
    } else if (msgLower.includes('token') || msgLower.includes('tpm')) {
      parts.push('You exceeded tokens per minute (TPM). Wait ~60s and retry.');
    } else {
      parts.push('Wait before sending more requests.');
    }
    return parts.join(' ');
  }
  return msg;
}

module.exports = {
  UsageTracker,
  parseRetryAfter,
  explainRateLimit,
  PACIFIC_OFFSET_HOURS,
};

