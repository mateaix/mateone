package vip.mate.mateone.domain.security;

import java.util.concurrent.ConcurrentHashMap;

public class TokenBucketRateLimiter {

    private static final class Bucket {
        double tokens;
        long lastRefillNanos;

        Bucket(double tokens, long lastRefillNanos) {
            this.tokens = tokens;
            this.lastRefillNanos = lastRefillNanos;
        }
    }

    private final double capacity;
    private final double refillPerSecond;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    public TokenBucketRateLimiter(double capacity, double refillPerSecond) {
        this.capacity = Math.max(1.0, capacity);
        this.refillPerSecond = Math.max(0.1, refillPerSecond);
    }

    /**
     * @return remaining whole tokens (&gt;= 0) when allowed, or -1 when rate-limited
     */
    public long tryConsume(String key, long nowNanos) {
        Bucket bucket = buckets.computeIfAbsent(key, ignored -> new Bucket(capacity, nowNanos));
        synchronized (bucket) {
            if (nowNanos > bucket.lastRefillNanos) {
                double elapsedSec = (nowNanos - bucket.lastRefillNanos) / 1_000_000_000.0;
                bucket.tokens = Math.min(capacity, bucket.tokens + elapsedSec * refillPerSecond);
                bucket.lastRefillNanos = nowNanos;
            }
            if (bucket.tokens >= 1.0) {
                bucket.tokens -= 1.0;
                return (long) Math.floor(bucket.tokens);
            }
            return -1L;
        }
    }
}
