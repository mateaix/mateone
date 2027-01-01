package vip.mate.mateone.interfaces.web;

public final class AuthContext {

    public record Principal(
            String accountId,
            String username,
            String role,
            boolean localSkip,
            String authMethod,
            String apiKeyId,
            String apiKeyTenantId,
            String apiKeyScopes,
            String scopedTenantId
    ) {
        public Principal(String accountId, String username, String role, boolean localSkip) {
            this(accountId, username, role, localSkip, "jwt", null, null, null, null);
        }

        public Principal(
                String accountId,
                String username,
                String role,
                boolean localSkip,
                String authMethod,
                String apiKeyId,
                String apiKeyTenantId,
                String apiKeyScopes
        ) {
            this(accountId, username, role, localSkip, authMethod, apiKeyId, apiKeyTenantId, apiKeyScopes, null);
        }

        public boolean isAdmin() {
            return "admin".equalsIgnoreCase(role);
        }

        public String effectiveTenantId(String headerTenantId) {
            if (apiKeyTenantId != null && !apiKeyTenantId.isBlank()) {
                return apiKeyTenantId.trim();
            }
            if (scopedTenantId != null && !scopedTenantId.isBlank()) {
                return scopedTenantId.trim();
            }
            if (headerTenantId != null && !headerTenantId.isBlank()) {
                return headerTenantId.trim();
            }
            return "org-default";
        }
    }

    private static final ThreadLocal<Principal> CURRENT = new ThreadLocal<>();

    private AuthContext() {
    }

    public static void set(Principal principal) {
        CURRENT.set(principal);
    }

    public static Principal get() {
        return CURRENT.get();
    }

    public static Principal require() {
        Principal p = CURRENT.get();
        if (p == null) {
            throw new IllegalStateException("No authenticated principal in context");
        }
        return p;
    }

    public static String requireAccountId() {
        return require().accountId();
    }

    public static void clear() {
        CURRENT.remove();
    }
}
