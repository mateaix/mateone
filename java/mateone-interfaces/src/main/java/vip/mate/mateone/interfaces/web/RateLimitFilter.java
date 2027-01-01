package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import vip.mate.mateone.domain.security.TokenBucketRateLimiter;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.io.IOException;
import java.util.Set;

@Component
@Order(20)
public class RateLimitFilter extends OncePerRequestFilter {

    private static final Set<String> AUTH_LIMITED_PATHS = Set.of(
            "/api/v1/auth/login",
            "/api/v1/auth/register",
            "/api/v1/auth/refresh",
            "/api/v1/auth/password-reset/request",
            "/api/v1/auth/password-reset/confirm",
            "/api/v1/auth/discovery",
            "/api/v1/auth/sso/discovery",
            "/api/v1/auth/otp/request",
            "/api/v1/auth/otp/verify",
            "/api/v1/auth/qr/handoffs"
    );

    private final TokenBucketRateLimiter limiter = new TokenBucketRateLimiter(1000.0, 200.0);
    private final TokenBucketRateLimiter authLimiter;
    private final long authRetryAfterSeconds;

    public RateLimitFilter() {
        this(new MateOneProperties());
    }

    @Autowired
    public RateLimitFilter(MateOneProperties properties) {
        double capacity = properties != null && properties.getSecurity() != null
                ? properties.getSecurity().getAuthRateLimitCapacity()
                : 20.0;
        double refill = properties != null && properties.getSecurity() != null
                ? properties.getSecurity().getAuthRateLimitRefillPerSecond()
                : 0.5;
        this.authLimiter = new TokenBucketRateLimiter(capacity, refill);
        this.authRetryAfterSeconds = Math.max(1L, (long) Math.ceil(1.0 / Math.max(0.01, refill)));
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI();
        String clientIp = request.getRemoteAddr() == null ? "anon" : request.getRemoteAddr();
        long nowNanos = System.nanoTime();

        if (isAuthLimitedPath(path)) {
            long authRemaining = authLimiter.tryConsume("auth:" + clientIp, nowNanos);
            if (authRemaining < 0L) {
                writeRateLimited(response, authRetryAfterSeconds);
                return;
            }
            response.setHeader("X-Auth-RateLimit-Remaining", Long.toString(authRemaining));
        }

        AuthContext.Principal principal = AuthContext.get();
        String key = principal == null ? null : principal.accountId();
        if (key == null || key.isBlank()) {
            key = clientIp;
        }
        long remaining = limiter.tryConsume(key, nowNanos);
        if (remaining < 0L) {
            writeRateLimited(response, 1L);
            return;
        }
        response.setHeader("X-RateLimit-Remaining", Long.toString(remaining));
        filterChain.doFilter(request, response);
    }

    private static boolean isAuthLimitedPath(String path) {
        if (path == null) {
            return false;
        }
        if (AUTH_LIMITED_PATHS.contains(path)) {
            return true;
        }
        return path.startsWith("/api/v1/auth/qr/handoffs/")
                && (path.endsWith("/claim") || path.endsWith("/poll"));
    }

    private static void writeRateLimited(HttpServletResponse response, long retryAfterSeconds) throws IOException {
        long retry = Math.max(1L, retryAfterSeconds);
        response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
        response.setHeader("Retry-After", Long.toString(retry));
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        response.getWriter().write("{\"success\":false,\"code\":\"RATE_LIMITED\",\"message\":\"Rate limit exceeded\",\"retryAfterSeconds\":" + retry + "}");
    }
}
