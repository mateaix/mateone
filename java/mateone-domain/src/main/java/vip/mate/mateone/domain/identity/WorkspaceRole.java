package vip.mate.mateone.domain.identity;

import java.util.Locale;
import java.util.Set;

public enum WorkspaceRole {
    OWNER(100, Set.of(Permission.TENANT_ADMIN, Permission.MEMBER_MANAGE, Permission.WORKFLOW_WRITE, Permission.SESSION_RUN, Permission.AUDIT_READ, Permission.READ_ONLY)),
    ADMIN(80, Set.of(Permission.MEMBER_MANAGE, Permission.WORKFLOW_WRITE, Permission.SESSION_RUN, Permission.AUDIT_READ, Permission.READ_ONLY)),
    MEMBER(50, Set.of(Permission.WORKFLOW_WRITE, Permission.SESSION_RUN, Permission.READ_ONLY)),
    BOT(40, Set.of(Permission.SESSION_RUN, Permission.READ_ONLY)),
    VIEWER(10, Set.of(Permission.READ_ONLY));

    public enum Permission {
        TENANT_ADMIN,
        MEMBER_MANAGE,
        WORKFLOW_WRITE,
        SESSION_RUN,
        AUDIT_READ,
        READ_ONLY
    }

    private final int rank;
    private final Set<Permission> permissions;

    WorkspaceRole(int rank, Set<Permission> permissions) {
        this.rank = rank;
        this.permissions = permissions;
    }

    public int rank() {
        return rank;
    }

    public boolean allows(Permission permission) {
        return permissions.contains(permission);
    }

    public static WorkspaceRole parse(String raw) {
        if (raw == null || raw.isBlank()) {
            return VIEWER;
        }
        return WorkspaceRole.valueOf(raw.trim().toUpperCase(Locale.ROOT));
    }
}
