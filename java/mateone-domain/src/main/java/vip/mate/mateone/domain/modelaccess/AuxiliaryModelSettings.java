package vip.mate.mateone.domain.modelaccess;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public record AuxiliaryModelSettings(
        String titleModel,
        String compactionModel,
        String memoryModel,
        String utilityModel,
        String region,
        double contextCompactThresholdPct
) {
    public static AuxiliaryModelSettings defaults(String region) {
        String r = (region == null || region.isBlank()) ? "global" : region.trim();
        return new AuxiliaryModelSettings(
                "claude-haiku-4-5-20251001",
                "claude-haiku-4-5-20251001",
                "gpt-4.1-mini",
                "claude-haiku-4-5-20251001",
                r,
                80.0
        );
    }

    public String toJson() {
        return "{"
                + "\"titleModel\":\"" + escape(titleModel) + "\","
                + "\"compactionModel\":\"" + escape(compactionModel) + "\","
                + "\"memoryModel\":\"" + escape(memoryModel) + "\","
                + "\"utilityModel\":\"" + escape(utilityModel) + "\","
                + "\"region\":\"" + escape(region) + "\","
                + "\"contextCompactThresholdPct\":" + contextCompactThresholdPct
                + "}";
    }

    public static AuxiliaryModelSettings fromJson(String json, String fallbackRegion) {
        AuxiliaryModelSettings d = defaults(fallbackRegion);
        if (json == null || json.isBlank()) {
            return d;
        }
        String title = extractString(json, "titleModel", d.titleModel());
        String compaction = extractString(json, "compactionModel", d.compactionModel());
        String memory = extractString(json, "memoryModel", d.memoryModel());
        String utility = extractString(json, "utilityModel", d.utilityModel());
        String reg = extractString(json, "region", d.region());
        double threshold = extractDouble(json, "contextCompactThresholdPct", d.contextCompactThresholdPct());
        return new AuxiliaryModelSettings(title, compaction, memory, utility, reg, threshold);
    }

    private static String extractString(String json, String key, String fallback) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*\"([^\"]*)\"").matcher(json);
        return m.find() && !m.group(1).isBlank() ? m.group(1) : fallback;
    }

    private static double extractDouble(String json, String key, double fallback) {
        Matcher m = Pattern.compile("\"" + key + "\"\\s*:\\s*([0-9]+(?:\\.[0-9]+)?)").matcher(json);
        if (m.find()) {
            try {
                return Double.parseDouble(m.group(1));
            } catch (NumberFormatException ignored) {
                return fallback;
            }
        }
        return fallback;
    }

    private static String escape(String v) {
        if (v == null) return "";
        return v.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
