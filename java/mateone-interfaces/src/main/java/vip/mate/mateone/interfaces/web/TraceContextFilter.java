package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.MDC;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
@Order(0)
public class TraceContextFilter extends OncePerRequestFilter {

    public static final String TRACEPARENT_HEADER = "traceparent";
    private static final Pattern TRACEPARENT_RE =
            Pattern.compile("^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$");

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String incoming = request.getHeader(TRACEPARENT_HEADER);
        String traceId;
        String spanId;
        String traceparent;

        Matcher m = incoming == null ? null : TRACEPARENT_RE.matcher(incoming.trim());
        if (m != null && m.matches()) {
            traceId = m.group(1);
            spanId = m.group(2);
            traceparent = incoming.trim();
        } else {
            traceId = UUID.randomUUID().toString().replace("-", "");
            spanId = UUID.randomUUID().toString().replace("-", "").substring(0, 16);
            traceparent = "00-" + traceId + "-" + spanId + "-01";
        }

        MDC.put("traceId", traceId);
        MDC.put("spanId", spanId);
        response.setHeader(TRACEPARENT_HEADER, traceparent);
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove("traceId");
            MDC.remove("spanId");
        }
    }
}
