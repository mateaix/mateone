package vip.mate.mateone.interfaces.web;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.port.TokenIssuerPort;
import vip.mate.mateone.domain.identity.Account;
import vip.mate.mateone.domain.identity.AccountRepository;
import vip.mate.mateone.domain.identity.RbacGuard;
import vip.mate.mateone.domain.identity.ScopedApiKey;
import vip.mate.mateone.domain.identity.ScopedApiKeyRepository;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.domain.shared.I18nCatalog;
import vip.mate.mateone.domain.tenant.TenantRepository;

import java.io.IOException;
import java.time.Instant;
import java.util.List;
import java.util.Locale;

@Component
@Order(2)
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final String API_KEY_PREFIX = "mo_live_";

    private static final List<String> PUBLIC_PREFIXES = List.of(
            "/api/v1/health",
            "/api/v1/auth/register",
            "/api/v1/auth/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/local-skip",
            "/api/v1/auth/password-reset/request",
            "/api/v1/auth/password-reset/confirm",
            "/api/v1/auth/providers",
            "/api/v1/auth/discovery",
            "/api/v1/auth/sso/discovery",
            "/api/v1/auth/otp/",
            "/api/v1/updates/",
            "/api/v1/billing/webhooks/",
            "/api/v1/im/official/webhooks/",
            "/api/v1/sharing/invitations/",
            "/api/v1/artifacts/public/",
            "/api/v1/collab/relay/rooms/",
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
    private final ScopedApiKeyRepository scopedApiKeyRepository;
    private final TenantRepository tenantRepository;

    public JwtAuthFilter(
            TokenIssuerPort tokenIssuer,
            ObjectMapper objectMapper,
            AccountRepository accountRepository
    ) {
        this(tokenIssuer, objectMapper, accountRepository, null, null);
    }

    @Autowired
    public JwtAuthFilter(
            TokenIssuerPort tokenIssuer,
            ObjectMapper objectMapper,
            AccountRepository accountRepository,
            ScopedApiKeyRepository scopedApiKeyRepository,
            TenantRepository tenantRepository
    ) {
        this.tokenIssuer = tokenIssuer;
        this.objectMapper = objectMapper;
        this.accountRepository = accountRepository;
        this.scopedApiKeyRepository = scopedApiKeyRepository;
        this.tenantRepository = tenantRepository;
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
            String credential = extractCredential(request);
            if (credential != null && !credential.isBlank()) {
                if (credential.startsWith(API_KEY_PREFIX)) {
                    if (authenticateApiKey(request, response, credential)) {
                        filterChain.doFilter(request, response);
                    }
                    return;
                }
                var parsed = tokenIssuer.parseAndVerify(credential)
                        .filter(c -> "access".equals(c.tokenType()));
                if (parsed.isPresent()) {
                    var c = parsed.get();
                    Account account = accountRepository.findById(c.accountId()).orElse(null);
                    if (account != null) {
                        if (!"active".equalsIgnoreCase(account.status())) {
                            writeError(response, ErrorCode.FORBIDDEN, "error.auth.account_disabled");
                            return;
                        }
                        if (c.tokenVersion() != account.tokenVersion()) {
                            if (!isPublic(path)) {
                                writeError(response, ErrorCode.UNAUTHORIZED, ErrorCode.UNAUTHORIZED.messageKey());
                                return;
                            }
                        } else {
                            AuthContext.set(new AuthContext.Principal(
                                    account.id(),
                                    account.username(),
                                    account.role(),
                                    account.skipLoginLocal(),
                                    "jwt",
                                    null,
                                    null,
                                    null,
                                    c.scopedTenantId()
                            ));
                            filterChain.doFilter(request, response);
                            return;
                        }
                    }
                }
                if (!isPublic(path)) {
                    writeError(response, ErrorCode.UNAUTHORIZED, ErrorCode.UNAUTHORIZED.messageKey());
                    return;
                }
            }

            if (isPublic(path)) {
                filterChain.doFilter(request, response);
                return;
            }

            writeError(response, ErrorCode.UNAUTHORIZED, ErrorCode.UNAUTHORIZED.messageKey());
        } finally {
            AuthContext.clear();
        }
    }

    private boolean authenticateApiKey(
            HttpServletRequest request,
            HttpServletResponse response,
            String rawApiKey
    ) throws IOException {
        if (scopedApiKeyRepository == null || tenantRepository == null) {
            writeError(response, ErrorCode.UNAUTHORIZED, "error.auth.api_key_invalid");
            return false;
        }
        String keyHash = AuthApplicationService.sha256Hex(rawApiKey);
        ScopedApiKey key = scopedApiKeyRepository.findByKeyHash(keyHash).orElse(null);
        long now = Instant.now().toEpochMilli();
        if (key == null || key.revoked() || (key.expiresAt() != null && key.expiresAt() <= now)) {
            writeError(response, ErrorCode.UNAUTHORIZED, "error.auth.api_key_invalid");
            return false;
        }

        Account account = accountRepository.findById(key.accountId()).orElse(null);
        if (account == null) {
            writeError(response, ErrorCode.UNAUTHORIZED, "error.auth.api_key_invalid");
            return false;
        }
        if (!"active".equalsIgnoreCase(account.status())) {
            writeError(response, ErrorCode.FORBIDDEN, "error.auth.account_disabled");
            return false;
        }

        if (tenantRepository.findMember(key.tenantId(), key.accountId()).isEmpty()) {
            writeError(response, ErrorCode.FORBIDDEN, "error.tenant.not_a_member");
            return false;
        }

        String requestedTenant = firstNonBlank(request.getHeader("X-Tenant-Id"), request.getParameter("tenantId"));
        if (requestedTenant != null && !requestedTenant.equals(key.tenantId())) {
            writeError(response, ErrorCode.FORBIDDEN, "error.auth.api_key_scope_denied");
            return false;
        }

        String requiredScope = resolveRequiredScope(request.getRequestURI(), request.getMethod());
        if (requiredScope != null && !RbacGuard.checkScope(key.scopesJson(), requiredScope)) {
            writeError(response, ErrorCode.FORBIDDEN, "error.auth.api_key_scope_denied");
            return false;
        }

        AuthContext.set(new AuthContext.Principal(
                account.id(),
                account.username(),
                account.role(),
                account.skipLoginLocal(),
                "api_key",
                key.id(),
                key.tenantId(),
                key.scopesJson()
        ));
        return true;
    }

    private static String extractCredential(HttpServletRequest request) {
        String authHeader = request.getHeader("Authorization");
        if (authHeader != null && authHeader.startsWith("Bearer ")) {
            return authHeader.substring(7).trim();
        }
        String apiKeyHeader = request.getHeader("X-API-Key");
        if (apiKeyHeader != null && !apiKeyHeader.isBlank()) {
            return apiKeyHeader.trim();
        }
        return null;
    }

    private static String resolveRequiredScope(String uri, String method) {
        if (uri == null) {
            return null;
        }
        String verb = (method == null) ? "GET" : method.toUpperCase(Locale.ROOT);
        boolean isRead = "GET".equals(verb) || "HEAD".equals(verb);
        if (uri.startsWith("/v1/")) {
            if (uri.startsWith("/v1/models")) {
                return "models:read";
            }
            if (uri.startsWith("/v1/chat/completions")
                    || uri.startsWith("/v1/responses")
                    || uri.startsWith("/v1/messages")) {
                return "models:write";
            }
            return "models:" + (isRead ? "read" : "write");
        }
        if (!uri.startsWith("/api/v1/")) {
            return null;
        }
        String rest = uri.substring("/api/v1/".length());
        int slash = rest.indexOf('/');
        String seg = (slash >= 0 ? rest.substring(0, slash) : rest).toLowerCase(Locale.ROOT);
        String resource = switch (seg) {
            case "sessions", "subagents" -> "sessions";
            case "models", "client" -> "models";
            case "harness" -> "harness";
            case "billing" -> "billing";
            case "workflows" -> "workflows";
            case "enterprise" -> "enterprise";
            case "tenants" -> "tenants";
            case "devices", "ssh", "cloud-computers", "offload" -> "devices";
            case "marketplace", "skills", "plugins", "mcp", "ghost-cards" -> "marketplace";
            case "memory", "memories" -> "memory";
            case "bots", "bot-groups" -> "bots";
            case "orca" -> "orca";
            case "audit" -> "audit";
            case "workspace" -> "workspace";
            case "im" -> "im";
            case "schedules", "scheduler" -> "schedules";
            case "goals" -> "goals";
            case "prs", "pr" -> "pr";
            case "media", "voice" -> "media";
            case "events" -> "events";
            case "auth" -> "auth";
            default -> seg.isBlank() ? null : seg;
        };
        if (resource == null) {
            return null;
        }
        return resource + ":" + (isRead ? "read" : "write");
    }

    private static String firstNonBlank(String a, String b) {
        if (a != null && !a.isBlank()) return a.trim();
        if (b != null && !b.isBlank()) return b.trim();
        return null;
    }

    private static boolean isPublic(String path) {
        if (path != null) {
            if ("/api/v1/auth/qr/handoffs".equals(path)) {
                return true;
            }
            if (path.startsWith("/api/v1/auth/qr/handoffs/")
                    && (path.endsWith("/claim") || path.endsWith("/poll"))) {
                return true;
            }
        }
        for (String prefix : PUBLIC_PREFIXES) {
            if (path.startsWith(prefix)) {
                return true;
            }
        }
        return false;
    }

    private void writeError(HttpServletResponse response, ErrorCode code, String messageKey) throws IOException {
        response.setStatus(code.httpStatus());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setCharacterEncoding("UTF-8");
        String msg = I18nCatalog.translate(LocaleContext.get(), messageKey);
        objectMapper.writeValue(response.getWriter(), ApiResponse.fail(code, msg));
    }
}
