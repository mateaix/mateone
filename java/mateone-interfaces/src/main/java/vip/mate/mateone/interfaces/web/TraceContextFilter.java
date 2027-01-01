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
    public static final String REQUEST_ID_HEADER = "X-Request-Id";
    private static final Pattern TRACEPARENT_RE =
            Pattern.compile("^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$");
    private static final Pattern REQUEST_ID_RE =
            Pattern.compile("^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$");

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

        String incomingReqId = request.getHeader(REQUEST_ID_HEADER);
        String requestId = (incomingReqId != null && REQUEST_ID_RE.matcher(incomingReqId.trim()).matches())
                ? incomingReqId.trim()
                : traceId;

        MDC.put("traceId", traceId);
        MDC.put("spanId", spanId);
        MDC.put("requestId", requestId);
        response.setHeader(TRACEPARENT_HEADER, traceparent);
        response.setHeader(REQUEST_ID_HEADER, requestId);
        try {
            filterChain.doFilter(request, response);
        } finally {
            MDC.remove("traceId");
            MDC.remove("spanId");
            MDC.remove("requestId");
        }
    }
}
