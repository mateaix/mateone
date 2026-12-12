package vip.mate.mateone.domain.memory;

import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Pure domain hybrid vector cosine + keyword FTS ranker (Cindy sqliteVec / embedding-client parity).
 */
public final class HybridMemoryRanker {

    public static final int DIMS = 64;

    public record ScoredMemory(
            MemoryEntry entry,
            double score
    ) {
    }

    private HybridMemoryRanker() {
    }

    public static double[] embedLocal(String text) {
        double[] vec = new double[DIMS];
        if (text == null || text.isBlank()) {
            return vec;
        }
        String norm = text.toLowerCase(Locale.ROOT).trim();
        for (String token : norm.split("[^a-z0-9\\u4e00-\\u9fff]+")) {
            if (token.isEmpty()) {
                continue;
            }
            int bucket = Math.floorMod(token.hashCode(), DIMS);
            vec[bucket] += 2.0;
            if (token.length() >= 3) {
                for (int i = 0; i <= token.length() - 3; i++) {
                    String tri = token.substring(i, i + 3);
                    vec[Math.floorMod(tri.hashCode(), DIMS)] += 1.0;
                }
            }
        }
        double normSq = 0.0;
        for (double v : vec) {
            normSq += v * v;
        }
        if (normSq > 0.0) {
            double inv = 1.0 / Math.sqrt(normSq);
            for (int i = 0; i < DIMS; i++) {
                vec[i] *= inv;
            }
        }
        return vec;
    }

    public static String encodeEmbeddingJson(double[] vec) {
        if (vec == null || vec.length == 0) {
            return "[]";
        }
        StringBuilder sb = new StringBuilder("[");
        for (int i = 0; i < vec.length; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append(String.format(Locale.ROOT, "%.5f", vec[i]));
        }
        sb.append(']');
        return sb.toString();
    }

    public static double[] parseEmbeddingJson(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        String trimmed = json.trim();
        if (!trimmed.startsWith("[") || !trimmed.endsWith("]")) {
            return null;
        }
        String inner = trimmed.substring(1, trimmed.length() - 1).trim();
        if (inner.isEmpty()) {
            return null;
        }
        String[] parts = inner.split(",");
        double[] vec = new double[parts.length];
        try {
            for (int i = 0; i < parts.length; i++) {
                vec[i] = Double.parseDouble(parts[i].trim());
            }
            return vec;
        } catch (NumberFormatException e) {
            return null;
        }
    }

    public static double cosineSimilarity(double[] a, double[] b) {
        if (a == null || b == null || a.length == 0 || a.length != b.length) {
            return 0.0;
        }
        double dot = 0.0;
        double na = 0.0;
        double nb = 0.0;
        for (int i = 0; i < a.length; i++) {
            dot += a[i] * b[i];
            na += a[i] * a[i];
            nb += b[i] * b[i];
        }
        if (na <= 0.0 || nb <= 0.0) {
            return 0.0;
        }
        return dot / (Math.sqrt(na) * Math.sqrt(nb));
    }

    public static double keywordOverlapScore(String query, String candidate) {
        Set<String> qTokens = tokenize(query);
        if (qTokens.isEmpty() || candidate == null || candidate.isBlank()) {
            return 0.0;
        }
        String candLower = candidate.toLowerCase(Locale.ROOT);
        int matched = 0;
        for (String qt : qTokens) {
            if (candLower.contains(qt)) {
                matched++;
            }
        }
        return (double) matched / qTokens.size();
    }

    public static double score(String query, MemoryEntry entry) {
        String combined = (entry.title() == null ? "" : entry.title()) + " "
                + (entry.content() == null ? "" : entry.content()) + " "
                + (entry.tagsJson() == null ? "" : entry.tagsJson());
        double[] qVec = embedLocal(query);
        double[] entryVec = parseEmbeddingJson(entry.embeddingJson());
        if (entryVec == null || entryVec.length != DIMS) {
            entryVec = embedLocal(combined);
        }
        double vecSim = cosineSimilarity(qVec, entryVec);
        double kwScore = keywordOverlapScore(query, combined);
        return (0.6 * vecSim) + (0.4 * kwScore) + (0.01 * entry.importance());
    }

    public static List<ScoredMemory> rank(String query, List<MemoryEntry> entries, int limit) {
        if (entries == null || entries.isEmpty()) {
            return List.of();
        }
        int max = Math.max(1, limit);
        return entries.stream()
                .map(e -> new ScoredMemory(e, score(query, e)))
                .sorted(Comparator.comparingDouble(ScoredMemory::score).reversed())
                .limit(max)
                .toList();
    }

    private static Set<String> tokenize(String text) {
        Set<String> set = new HashSet<>();
        if (text == null) {
            return set;
        }
        for (String t : text.toLowerCase(Locale.ROOT).split("[^a-z0-9\\u4e00-\\u9fff]+")) {
            if (!t.isEmpty()) {
                set.add(t);
            }
        }
        return set;
    }
}
