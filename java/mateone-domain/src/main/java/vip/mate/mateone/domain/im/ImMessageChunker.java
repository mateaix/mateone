package vip.mate.mateone.domain.im;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Pure domain message chunker respecting per-platform length caps while preserving newline boundaries.
 */
public final class ImMessageChunker {

    private ImMessageChunker() {
    }

    public static int defaultMaxCharsForPlatform(String platform) {
        if (platform == null) {
            return 4000;
        }
        return switch (platform.trim().toLowerCase(Locale.ROOT)) {
            case "discord" -> 2000;
            case "telegram" -> 4096;
            case "slack", "feishu", "dingtalk", "wecom", "wechat", "imessage" -> 4000;
            default -> 4000;
        };
    }

    public static List<String> chunk(String text, int maxChars) {
        if (text == null || text.isEmpty()) {
            return List.of("");
        }
        int cap = Math.max(16, maxChars);
        if (text.length() <= cap) {
            return List.of(text);
        }
        List<String> chunks = new ArrayList<>();
        int start = 0;
        while (start < text.length()) {
            int remaining = text.length() - start;
            if (remaining <= cap) {
                chunks.add(text.substring(start));
                break;
            }
            int hardEnd = start + cap;
            int splitAt = text.lastIndexOf('\n', hardEnd);
            if (splitAt <= start) {
                splitAt = text.lastIndexOf(' ', hardEnd);
            }
            if (splitAt <= start) {
                splitAt = hardEnd;
                chunks.add(text.substring(start, splitAt));
                start = splitAt;
            } else {
                chunks.add(text.substring(start, splitAt));
                start = splitAt + 1;
            }
        }
        return chunks;
    }
}
