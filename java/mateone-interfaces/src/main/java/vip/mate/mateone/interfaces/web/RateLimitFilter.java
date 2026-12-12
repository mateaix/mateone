package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import vip.mate.mateone.domain.security.TokenBucketRateLimiter;

import java.io.IOException;

@Component
@Order(20)
public class RateLimitFilter extends OncePerRequestFilter {

    private final TokenBucketRateLimiter limiter = new TokenBucketRateLimiter(1000.0, 200.0);

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        AuthContext.Principal principal = AuthContext.get();
        String key = principal == null ? null : principal.accountId();
        if (key == null || key.isBlank()) {
            key = request.getRemoteAddr() == null ? "anon" : request.getRemoteAddr();
        }
        long remaining = limiter.tryConsume(key, System.nanoTime());
        if (remaining < 0L) {
            response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
            response.getWriter().write("{\"code\":\"RATE_LIMITED\",\"message\":\"Rate limit exceeded\"}");
            return;
        }
        response.setHeader("X-RateLimit-Remaining", Long.toString(remaining));
        filterChain.doFilter(request, response);
    }
}
