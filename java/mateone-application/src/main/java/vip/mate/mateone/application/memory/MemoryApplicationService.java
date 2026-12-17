package vip.mate.mateone.application.memory;

import vip.mate.mateone.domain.memory.HybridMemoryRanker;
import vip.mate.mateone.domain.memory.MemoryEdge;
import vip.mate.mateone.domain.memory.MemoryEdgeRepository;
import vip.mate.mateone.domain.memory.MemoryEntry;
import vip.mate.mateone.domain.memory.MemoryEntryRepository;
import vip.mate.mateone.domain.memory.TemporalDecayScorer;
import vip.mate.mateone.domain.session.SessionMessage;
import vip.mate.mateone.domain.session.SessionMessageRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

public class MemoryApplicationService {

    private static final Set<String> VALID_SCOPES = Set.of("user", "companion", "project", "session", "distilled");

    public record UpsertMemoryCommand(
            String scope,
            String scopeId,
            String title,
            String content,
            String tagsJson,
            Integer importance,
            String embeddingJson
    ) {
    }

    public record ImportMarkdownCommand(
            String scope,
            String scopeId,
            String markdown
    ) {
    }

    public record ConsolidationResult(
            int scanned,
            int mergedRemoved,
            int remaining
    ) {
    }

    public record CaptureLearningCommand(
            String sourceSessionId,
            String scope,
            String scopeId,
            String correction,
            String ruleSummary,
            Integer importance
    ) {
    }

    public record LinkMemoriesCommand(
            String sourceMemoryId,
            String targetMemoryId,
            String relation,
            Double weight
    ) {
    }

    public record MemoryGraphView(
            List<MemoryEntry> nodes,
            List<MemoryEdge> edges
    ) {
    }

    public record DistillSessionCommand(
            String sessionId,
            Integer maxInsights
    ) {
    }

    public record DistillationReceipt(
            int createdCount,
            int skippedDuplicates,
            List<MemoryEntry> memories
    ) {
    }

    private final MemoryEntryRepository memoryRepo;
    private final MemoryEdgeRepository edgeRepo;
    private final SessionMessageRepository messageRepo;

    public MemoryApplicationService(
            MemoryEntryRepository memoryRepo,
            MemoryEdgeRepository edgeRepo,
            SessionMessageRepository messageRepo
    ) {
        this.memoryRepo = memoryRepo;
        this.edgeRepo = edgeRepo;
        this.messageRepo = messageRepo;
    }

    public MemoryEntry createMemory(String accountId, UpsertMemoryCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.content() == null || cmd.content().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.title_content_required", "title and content are required");
        }
        String scope = normalizeScope(cmd.scope());
        int importance = cmd.importance() != null ? Math.max(1, Math.min(10, cmd.importance())) : 5;
        String tags = (cmd.tagsJson() == null || cmd.tagsJson().isBlank()) ? "[]" : cmd.tagsJson().trim();
        String combined = cmd.title().trim() + " " + cmd.content().trim() + " " + tags;
        String embedding = (cmd.embeddingJson() == null || cmd.embeddingJson().isBlank())
                ? HybridMemoryRanker.encodeEmbeddingJson(HybridMemoryRanker.embedLocal(combined))
                : cmd.embeddingJson().trim();
        long now = Instant.now().toEpochMilli();
        MemoryEntry entry = new MemoryEntry(
                "mem_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                accountId,
                scope,
                cmd.scopeId() != null && !cmd.scopeId().isBlank() ? cmd.scopeId().trim() : null,
                cmd.title().trim(),
                cmd.content().trim(),
                tags,
                importance,
                embedding,
                now,
                now
        );
        return memoryRepo.save(entry);
    }

    public List<MemoryEntry> listMemories(String accountId, String scope, String scopeId) {
        return memoryRepo.findByAccountId(accountId, scope, scopeId);
    }

    public List<HybridMemoryRanker.ScoredMemory> searchMemories(
            String accountId,
            String query,
            String scope,
            String scopeId,
            int limit
    ) {
        if (query == null || query.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.query_required", "Search query is required");
        }
        List<MemoryEntry> candidates = memoryRepo.findByAccountId(accountId, scope, scopeId);
        return HybridMemoryRanker.rank(query.trim(), candidates, limit);
    }

    public MemoryEntry updateMemory(String accountId, String id, UpsertMemoryCommand cmd) {
        MemoryEntry existing = memoryRepo.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.memory.not_found", Map.of("memoryId", id), "Memory entry not found"));
        String scope = (cmd != null && cmd.scope() != null && !cmd.scope().isBlank())
                ? normalizeScope(cmd.scope())
                : existing.scope();
        String scopeId = (cmd != null && cmd.scopeId() != null) ? cmd.scopeId() : existing.scopeId();
        String title = (cmd != null && cmd.title() != null && !cmd.title().isBlank())
                ? cmd.title().trim()
                : existing.title();
        String content = (cmd != null && cmd.content() != null && !cmd.content().isBlank())
                ? cmd.content().trim()
                : existing.content();
        String tags = (cmd != null && cmd.tagsJson() != null) ? cmd.tagsJson() : existing.tagsJson();
        int importance = (cmd != null && cmd.importance() != null)
                ? Math.max(1, Math.min(10, cmd.importance()))
                : existing.importance();
        String embedding = (cmd != null && cmd.embeddingJson() != null)
                ? cmd.embeddingJson()
                : existing.embeddingJson();
        long now = Instant.now().toEpochMilli();
        return memoryRepo.save(new MemoryEntry(
                existing.id(), accountId, scope, scopeId, title, content, tags,
                importance, embedding, existing.createdAt(), now
        ));
    }

    public void deleteMemory(String accountId, String id) {
        memoryRepo.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.memory.not_found", Map.of("memoryId", id), "Memory entry not found"));
        memoryRepo.deleteByIdAndAccountId(id, accountId);
    }

    public String exportMarkdown(String accountId, String scope) {
        List<MemoryEntry> entries = memoryRepo.findByAccountId(accountId, scope, null);
        StringBuilder sb = new StringBuilder("# MateOne Memory Export\n\n");
        for (MemoryEntry e : entries) {
            sb.append("## [").append(e.scope()).append("] ").append(e.title()).append('\n');
            sb.append("importance: ").append(e.importance()).append('\n');
            sb.append("tags: ").append(e.tagsJson() == null ? "[]" : e.tagsJson()).append("\n\n");
            sb.append(e.content()).append("\n\n");
        }
        return sb.toString();
    }

    public List<MemoryEntry> importMarkdown(String accountId, ImportMarkdownCommand cmd) {
        if (cmd == null || cmd.markdown() == null || cmd.markdown().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.markdown_required", "markdown content is required");
        }
        String defaultScope = normalizeScope(cmd.scope());
        String[] blocks = cmd.markdown().split("(?m)^##\\s+");
        List<MemoryEntry> imported = new ArrayList<>();
        for (String block : blocks) {
            String trimmed = block.trim();
            if (trimmed.isEmpty() || trimmed.startsWith("# ")) {
                continue;
            }
            int nl = trimmed.indexOf('\n');
            String headerLine = (nl >= 0 ? trimmed.substring(0, nl) : trimmed).trim();
            String rest = nl >= 0 ? trimmed.substring(nl + 1) : "";

            String scope = defaultScope;
            String title = headerLine;
            if (headerLine.startsWith("[") && headerLine.contains("]")) {
                int close = headerLine.indexOf(']');
                String parsedScope = headerLine.substring(1, close).trim().toLowerCase(Locale.ROOT);
                if (VALID_SCOPES.contains(parsedScope)) {
                    scope = parsedScope;
                }
                title = headerLine.substring(close + 1).trim();
            }

            int importance = 5;
            String tagsJson = "[]";
            StringBuilder body = new StringBuilder();
            boolean readingBody = false;
            for (String line : rest.split("\r?\n")) {
                if (!readingBody && line.startsWith("importance:")) {
                    try {
                        importance = Integer.parseInt(line.substring("importance:".length()).trim());
                    } catch (NumberFormatException ignored) {
                    }
                } else if (!readingBody && line.startsWith("tags:")) {
                    String rawTags = line.substring("tags:".length()).trim();
                    if (!rawTags.isEmpty()) {
                        tagsJson = rawTags;
                    }
                } else if (!readingBody && line.isBlank()) {
                    readingBody = true;
                } else {
                    readingBody = true;
                    if (body.length() > 0) {
                        body.append('\n');
                    }
                    body.append(line);
                }
            }
            String content = body.toString().trim();
            if (!title.isBlank() && !content.isBlank()) {
                imported.add(createMemory(accountId, new UpsertMemoryCommand(
                        scope, cmd.scopeId(), title, content, tagsJson, importance, null
                )));
            }
        }
        return imported;
    }

    public ConsolidationResult consolidateMemories(String accountId, String scope, String scopeId) {
        List<MemoryEntry> entries = memoryRepo.findByAccountId(accountId, scope, scopeId);
        int scanned = entries.size();
        if (scanned <= 1) {
            return new ConsolidationResult(scanned, 0, scanned);
        }
        Set<String> removedIds = new HashSet<>();
        long now = Instant.now().toEpochMilli();
        for (int i = 0; i < entries.size(); i++) {
            MemoryEntry primary = entries.get(i);
            if (removedIds.contains(primary.id())) {
                continue;
            }
            int maxImportance = primary.importance();
            double[] vecA = vectorFor(primary);
            for (int j = i + 1; j < entries.size(); j++) {
                MemoryEntry candidate = entries.get(j);
                if (removedIds.contains(candidate.id())) {
                    continue;
                }
                boolean sameText = normalizeKey(primary).equals(normalizeKey(candidate));
                double sim = HybridMemoryRanker.cosineSimilarity(vecA, vectorFor(candidate));
                if (sameText || sim >= 0.92) {
                    removedIds.add(candidate.id());
                    memoryRepo.deleteByIdAndAccountId(candidate.id(), accountId);
                    maxImportance = Math.min(10, Math.max(maxImportance, candidate.importance()) + 1);
                }
            }
            if (maxImportance != primary.importance()) {
                memoryRepo.save(new MemoryEntry(
                        primary.id(), primary.accountId(), primary.scope(), primary.scopeId(),
                        primary.title(), primary.content(), primary.tagsJson(),
                        maxImportance, primary.embeddingJson(), primary.createdAt(), now
                ));
            }
        }
        int removed = removedIds.size();
        return new ConsolidationResult(scanned, removed, scanned - removed);
    }

    public MemoryEntry captureLearning(String accountId, CaptureLearningCommand cmd) {
        if (cmd == null || cmd.ruleSummary() == null || cmd.ruleSummary().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.rule_summary_required", "ruleSummary is required");
        }
        String scope = normalizeScope(cmd.scope());
        String scopeId = (cmd.scopeId() != null && !cmd.scopeId().isBlank())
                ? cmd.scopeId().trim()
                : cmd.sourceSessionId();
        int importance = cmd.importance() != null ? Math.max(1, Math.min(10, cmd.importance())) : 8;
        String content = cmd.ruleSummary().trim();
        if (cmd.correction() != null && !cmd.correction().isBlank()) {
            content += "\n\nCorrection: " + cmd.correction().trim();
        }
        MemoryEntry saved = createMemory(accountId, new UpsertMemoryCommand(
                scope,
                scopeId,
                cmd.ruleSummary().trim(),
                content,
                "[\"learn\",\"self-improvement\"]",
                importance,
                null
        ));
        consolidateMemories(accountId, scope, scopeId);
        return memoryRepo.findByIdAndAccountId(saved.id(), accountId)
                .orElse(saved);
    }

    public MemoryEdge linkMemories(String accountId, LinkMemoriesCommand cmd) {
        if (cmd == null || cmd.sourceMemoryId() == null || cmd.sourceMemoryId().isBlank()
                || cmd.targetMemoryId() == null || cmd.targetMemoryId().isBlank()
                || cmd.relation() == null || cmd.relation().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.edge_fields_required", "sourceMemoryId, targetMemoryId, and relation are required");
        }
        String srcId = cmd.sourceMemoryId().trim();
        String tgtId = cmd.targetMemoryId().trim();
        memoryRepo.findByIdAndAccountId(srcId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.memory.source_not_found", Map.of("memoryId", srcId), "Source memory not found: " + srcId));
        memoryRepo.findByIdAndAccountId(tgtId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.memory.target_not_found", Map.of("memoryId", tgtId), "Target memory not found: " + tgtId));
        double weight = cmd.weight() == null ? 1.0 : Math.max(0.05, Math.min(5.0, cmd.weight()));
        return edgeRepo.save(new MemoryEdge(
                "edge_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                accountId,
                srcId,
                tgtId,
                cmd.relation().trim().toUpperCase(Locale.ROOT),
                weight,
                Instant.now().toEpochMilli()
        ));
    }

    public MemoryGraphView listGraph(String accountId) {
        return new MemoryGraphView(
                memoryRepo.findByAccountId(accountId, "all", null),
                edgeRepo.findByAccountId(accountId)
        );
    }

    public List<HybridMemoryRanker.ScoredMemory> graphSearch(
            String accountId,
            String query,
            double halfLifeDays,
            int limit
    ) {
        List<HybridMemoryRanker.ScoredMemory> base = searchMemories(accountId, query, "all", null, 50);
        if (base.isEmpty()) {
            return List.of();
        }
        List<MemoryEdge> edges = edgeRepo.findByAccountId(accountId);
        Map<String, Double> baseScoreById = new HashMap<>();
        for (HybridMemoryRanker.ScoredMemory sm : base) {
            baseScoreById.put(sm.entry().id(), sm.score());
        }
        Map<String, Double> neighborBoost = new HashMap<>();
        String topId = base.get(0).entry().id();
        for (MemoryEdge edge : edges) {
            if (edge.sourceMemoryId().equals(topId)) {
                neighborBoost.merge(edge.targetMemoryId(), 0.25 * edge.weight(), Double::sum);
            } else if (edge.targetMemoryId().equals(topId)) {
                neighborBoost.merge(edge.sourceMemoryId(), 0.25 * edge.weight(), Double::sum);
            }
        }
        long nowMs = Instant.now().toEpochMilli();
        int cap = Math.max(1, limit);
        return base.stream()
                .map(sm -> new HybridMemoryRanker.ScoredMemory(
                        sm.entry(),
                        TemporalDecayScorer.combinedScore(
                                sm.score(),
                                sm.entry().updatedAt(),
                                nowMs,
                                halfLifeDays,
                                neighborBoost.getOrDefault(sm.entry().id(), 0.0)
                        )
                ))
                .sorted(Comparator.comparingDouble(HybridMemoryRanker.ScoredMemory::score).reversed())
                .limit(cap)
                .toList();
    }

    public DistillationReceipt distillFromSession(String accountId, DistillSessionCommand cmd) {
        if (cmd == null || cmd.sessionId() == null || cmd.sessionId().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.session_id_required", "sessionId is required");
        }
        String sessionId = cmd.sessionId().trim();
        int maxInsights = cmd.maxInsights() == null ? 5 : Math.max(1, Math.min(20, cmd.maxInsights()));
        List<SessionMessage> messages = messageRepo.findBySessionId(sessionId);

        Set<String> existingKeys = new HashSet<>();
        for (MemoryEntry e : memoryRepo.findByAccountId(accountId, "distilled", sessionId)) {
            existingKeys.add(normalizeKey(e));
        }

        List<String> signalKeywords = List.of(
                "always", "never", "rule", "decision", "fix", "avoid", "must", "prefer", "use ", "pattern"
        );
        List<SessionMessage> candidates = messages.stream()
                .filter(m -> m.contentText() != null && m.contentText().trim().length() >= 18)
                .filter(m -> {
                    String lower = m.contentText().toLowerCase(Locale.ROOT);
                    return signalKeywords.stream().anyMatch(lower::contains)
                            || "assistant".equalsIgnoreCase(m.role());
                })
                .toList();

        List<MemoryEntry> created = new ArrayList<>();
        int skipped = 0;
        MemoryEntry previous = null;

        for (SessionMessage msg : candidates) {
            if (created.size() >= maxInsights) {
                break;
            }
            String text = msg.contentText().trim();
            String title = text.length() <= 64 ? text : text.substring(0, 61) + "...";
            String candidateKey = (title + "|" + text)
                    .toLowerCase(Locale.ROOT)
                    .replaceAll("\\s+", " ")
                    .trim();
            if (!existingKeys.add(candidateKey)) {
                skipped++;
                continue;
            }
            MemoryEntry saved = createMemory(accountId, new UpsertMemoryCommand(
                    "distilled",
                    sessionId,
                    title,
                    text,
                    "[\"distilled\",\"" + sessionId + "\"]",
                    7,
                    null
            ));
            if (previous != null) {
                edgeRepo.save(new MemoryEdge(
                        "edge_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14),
                        accountId,
                        previous.id(),
                        saved.id(),
                        "FOLLOWS",
                        1.0,
                        Instant.now().toEpochMilli()
                ));
            }
            previous = saved;
            created.add(saved);
        }

        return new DistillationReceipt(created.size(), skipped, created);
    }

    private static double[] vectorFor(MemoryEntry e) {
        double[] parsed = HybridMemoryRanker.parseEmbeddingJson(e.embeddingJson());
        if (parsed != null && parsed.length == HybridMemoryRanker.DIMS) {
            return parsed;
        }
        return HybridMemoryRanker.embedLocal(e.title() + " " + e.content() + " " + e.tagsJson());
    }

    private static String normalizeKey(MemoryEntry e) {
        return ((e.title() == null ? "" : e.title()) + "|" + (e.content() == null ? "" : e.content()))
                .toLowerCase(Locale.ROOT)
                .replaceAll("\\s+", " ")
                .trim();
    }

    protected static String normalizeScope(String raw) {
        if (raw == null || raw.isBlank()) {
            return "user";
        }
        String normalized = raw.trim().toLowerCase();
        if (!VALID_SCOPES.contains(normalized)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.memory.invalid_scope", Map.of("scope", raw), "Invalid memory scope: " + raw);
        }
        return normalized;
    }
}
