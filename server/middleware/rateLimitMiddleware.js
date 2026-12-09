/**
 * KiranaWala — Sliding-Window IP Rate Limiter
 *
 * Protects authentication and checkout routes against brute-force and bot abuse.
 * Uses a sliding-window timestamp log per client IP and bypasses during test suites.
 */

const rateLimitMap = new Map();

// Periodic cleanup every 10 minutes to prevent memory leak
const CLEANUP_INTERVAL = 10 * 60 * 1000;
let cleanupTimer = null;

function ensureCleanup(defaultWindowMs) {
  if (!cleanupTimer) {
    cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of rateLimitMap.entries()) {
        const active = entry.timestamps.filter((ts) => now - ts < entry.windowMs);
        if (active.length === 0) {
          rateLimitMap.delete(key);
        } else {
          entry.timestamps = active;
        }
      }
    }, CLEANUP_INTERVAL);
    if (cleanupTimer.unref) cleanupTimer.unref();
  }
}

function authRateLimiter(options = {}) {
  const windowMs = options.windowMs || 15 * 60 * 1000; // 15 minutes
  const maxAttempts = options.max || 30; // 30 attempts per 15 min sliding window
  const keyPrefix = options.keyPrefix || "auth";
  const limitMessage =
    options.message || "Too many login attempts. Please try again after 15 minutes.";

  ensureCleanup(windowMs);

  return (req, res, next) => {
    if (process.env.NODE_ENV === "test") {
      return next();
    }

    const clientIp =
      req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req.socket.remoteAddress ||
      "unknown-ip";

    const key = `${keyPrefix}:${clientIp}`;
    const now = Date.now();
    const windowStart = now - windowMs;

    const entry = rateLimitMap.get(key) || { timestamps: [], windowMs };
    entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);
    entry.timestamps.push(now);
    entry.windowMs = windowMs;
    rateLimitMap.set(key, entry);

    const oldestTs = entry.timestamps[0] || now;
    res.setHeader("X-RateLimit-Limit", maxAttempts);
    res.setHeader("X-RateLimit-Remaining", Math.max(0, maxAttempts - entry.timestamps.length));
    res.setHeader("X-RateLimit-Reset", Math.ceil((oldestTs + windowMs) / 1000));

    if (entry.timestamps.length > maxAttempts) {
      console.warn(`[SECURITY] Rate limit exceeded (${keyPrefix}) for IP: ${clientIp}`);
      return res.status(429).json({
        success: false,
        message: limitMessage,
      });
    }

    next();
  };
}

module.exports = {
  authRateLimiter,
};
