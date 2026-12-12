package vip.mate.mateone.domain.identity;

import java.util.Locale;

public final class RbacGuard {

    private RbacGuard() {
    }

    public static boolean checkPermission(String roleName, WorkspaceRole.Permission permission) {
        try {
            return WorkspaceRole.parse(roleName).allows(permission);
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    public static boolean checkScope(String scopesJson, String requiredScope) {
        if (requiredScope == null || requiredScope.isBlank()) {
            return true;
        }
        if (scopesJson == null || scopesJson.isBlank()) {
            return false;
        }
        String needle = requiredScope.trim().toLowerCase(Locale.ROOT);
        String cleaned = scopesJson.replace("[", "")
                .replace("]", "")
                .replace("\"", "")
                .toLowerCase(Locale.ROOT);
        for (String token : cleaned.split(",")) {
            String t = token.trim();
            if ("*".equals(t) || "admin".equals(t) || t.equals(needle)) {
                return true;
            }
            if (t.endsWith(":*") && needle.startsWith(t.substring(0, t.length() - 1))) {
                return true;
            }
        }
        return false;
    }
}
