package vip.mate.mateone.domain.device;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record DeviceSyncKeyBundle(
        String deviceId,
        String algorithm,
        String publicKeyBase64,
        String fingerprint,
        int keyVersion,
        long rotatedAt
) {
    public static String sha256Fingerprint(String publicKeyBase64) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(publicKeyBase64.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder("sha256:");
            for (int i = 0; i < 8; i++) {
                sb.append(String.format("%02x", digest[i]));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 unavailable", ex);
        }
    }

    public String toDeviceInfoJson() {
        return "{\"syncKey\":{"
                + "\"deviceId\":\"" + escape(deviceId) + "\","
                + "\"algorithm\":\"" + escape(algorithm) + "\","
                + "\"publicKeyBase64\":\"" + escape(publicKeyBase64) + "\","
                + "\"fingerprint\":\"" + escape(fingerprint) + "\","
                + "\"keyVersion\":" + keyVersion + ","
                + "\"rotatedAt\":" + rotatedAt
                + "}}";
    }

    public static Optional<DeviceSyncKeyBundle> fromDeviceInfoJson(String deviceId, String json) {
        if (json == null || json.isBlank() || !json.contains("\"syncKey\"")) {
            return Optional.empty();
        }
        String pub = extractString(json, "publicKeyBase64");
        if (pub == null || pub.isBlank()) {
            return Optional.empty();
        }
        String alg = extractString(json, "algorithm");
        String fp = extractString(json, "fingerprint");
        int ver = extractInt(json, "keyVersion", 1);
        long rot = extractLong(json, "rotatedAt", 0L);
        return Optional.of(new DeviceSyncKeyBundle(
                deviceId,
                alg != null ? alg : "X25519",
                pub,
                fp != null ? fp : sha256Fingerprint(pub),
                ver,
                rot
        ));
    }

    private static String extractString(String json, String key) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json);
        return m.find() ? m.group(1) : null;
    }

    private static int extractInt(String json, String key, int fallback) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*([0-9]+)").matcher(json);
        return m.find() ? Integer.parseInt(m.group(1)) : fallback;
    }

    private static long extractLong(String json, String key, long fallback) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*([0-9]+)").matcher(json);
        return m.find() ? Long.parseLong(m.group(1)) : fallback;
    }

    private static String escape(String v) {
        return v == null ? "" : v.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
