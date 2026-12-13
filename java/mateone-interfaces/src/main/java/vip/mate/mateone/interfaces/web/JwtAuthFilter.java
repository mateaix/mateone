package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.I18nCatalog;

import java.io.IOException;
import java.util.List;

@Component
@Order(2)
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final List<String> PUBLIC_PREFIXES = List.of(
            "/api/v1/health",
            "/api/v1/auth/register",
            "/api/v1/auth/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/local-skip",
            "/api/v1/i18n/",
            "/api/v1/appearance/themes",
            "/api/v1/shares/",
            "/api/v1/webhooks/",
            "/swagger-ui",
            "/v3/api-docs",
            "/actuator/health",
            "/actuator/info",
            "/actuator/metrics"
    );

    private final TokenIssuerPort tokenIssuer;
    private final ObjectMapper objectMapper;
    private final AccountRepository accountRepository;

    public JwtAuthFilter(
            TokenIssuerPort tokenIssuer,
            ObjectMapper objectMapper,
            AccountRepository accountRepository
    ) {
        this.tokenIssuer = tokenIssuer;
        this.objectMapper = objectMapper;
        this.accountRepository = accountRepository;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        try {
            if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
                filterChain.doFilter(request, response);
                return;
            }
            String path = request.getRequestURI();
            String authHeader = request.getHeader("Authorization");
            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                String token = authHeader.substring(7).trim();
                var parsed = tokenIssuer.parseAndVerify(token)
                        .filter(c -> "access".equals(c.tokenType()))
                        .filter(c -> accountRepository.findById(c.accountId()).isPresent());
                if (parsed.isPresent()) {
                    var c = parsed.get();
                    AuthContext.set(new AuthContext.Principal(c.accountId(), c.username(), c.role(), c.localSkip()));
                    filterChain.doFilter(request, response);
                    return;
                }
                if (!isPublic(path)) {
                    writeUnauthorized(response);
                    return;
                }
            }

            if (isPublic(path)) {
                filterChain.doFilter(request, response);
                return;
            }

            writeUnauthorized(response);
        } finally {
            AuthContext.clear();
        }
    }

    private static boolean isPublic(String path) {
        for (String prefix : PUBLIC_PREFIXES) {
            if (path.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    private void writeUnauthorized(HttpServletResponse response) throws IOException {
        response.setStatus(HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        String msg = I18nCatalog.translate(LocaleContext.get(), ErrorCode.UNAUTHORIZED.messageKey());
        objectMapper.writeValue(response.getWriter(), ApiResponse.fail(ErrorCode.UNAUTHORIZED, msg));
    }
}
