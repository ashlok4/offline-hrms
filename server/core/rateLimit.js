/** In-memory sliding-window limiter counting FAILED attempts per key. */
export function createFailureLimiter({ max, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  const prune = (key) => {
    const t = now();
    const arr = (hits.get(key) || []).filter((x) => t - x < windowMs);
    if (arr.length) hits.set(key, arr); else hits.delete(key);
    return arr;
  };
  return {
    /** returns 0 if allowed, else seconds until retry */
    check(key) {
      const arr = prune(key);
      if (arr.length < max) return 0;
      return Math.max(1, Math.ceil((arr[0] + windowMs - now()) / 1000));
    },
    fail(key) {
      const arr = prune(key);
      arr.push(now());
      hits.set(key, arr);
      if (hits.size > 10000) hits.delete(hits.keys().next().value);
    },
    reset(key) { hits.delete(key); },
  };
}
