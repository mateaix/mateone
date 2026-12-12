package vip.mate.mateone.domain.marketplace;

import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.util.Set;
import java.util.regex.Pattern;

public final class GhostManifestValidator {

    private static final Pattern PLUGIN_ID_PATTERN = Pattern.compile("^[a-z0-9][a-z0-9-]{0,31}$");
    private static final Pattern WIN_RESERVED_PATTERN =
            Pattern.compile("^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\\..*)?$", Pattern.CASE_INSENSITIVE);
    private static final Set<String> VALID_TRANSPORTS = Set.of("stdio", "streamable_http", "sse");

    private GhostManifestValidator() {
    }

    public static void validatePlugin(String pluginId, String name, String version, int schemaVersion, String manifestJson) {
        if (schemaVersion != 3) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Ghost manifest schemaVersion must be 3");
        }
        if (pluginId == null || !PLUGIN_ID_PATTERN.matcher(pluginId).matches()
                || WIN_RESERVED_PATTERN.matcher(pluginId).matches()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Invalid Ghost pluginId: " + pluginId);
        }
        if (name == null || name.isBlank() || version == null || version.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Plugin name and version are required");
        }
        if (manifestJson == null || manifestJson.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "manifestJson is required");
        }
    }

    public static String normalizeAndValidateTransport(String transport) {
        if (transport == null || transport.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "MCP transport is required");
        }
        String norm = transport.trim().toLowerCase().replace('-', '_');
        if (!VALID_TRANSPORTS.contains(norm)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Unsupported MCP transport: " + transport);
        }
        return norm;
    }
}
