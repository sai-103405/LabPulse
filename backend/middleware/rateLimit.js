// Minimal in-memory rate limiter for auth endpoints.
// Limits failed/successful requests per IP per window. Enough for a
// single-instance deployment; swap for a shared store (Redis) if scaled.
function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 10, message = "Too many attempts. Please try again later." } = {}) {
  const hits = new Map();

  return function rateLimiter(req, res, next) {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    const entry = hits.get(key);

    if (!entry || now - entry.start > windowMs) {
      hits.set(key, { start: now, count: 1 });
      return next();
    }

    entry.count += 1;
    if (entry.count > max) {
      res.setHeader("Retry-After", Math.ceil((entry.start + windowMs - now) / 1000));
      return res.status(429).json({ message });
    }
    next();
  };
}

module.exports = createRateLimiter;