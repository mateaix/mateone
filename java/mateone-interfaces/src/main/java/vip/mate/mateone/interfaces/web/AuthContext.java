package vip.mate.mateone.interfaces.web;

public final class AuthContext {

    public record Principal(String accountId, String username, String role, boolean localSkip) {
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
