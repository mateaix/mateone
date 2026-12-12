package vip.mate.mateone.application.memory;

import vip.mate.mateone.domain.memory.HybridMemoryRanker;
import vip.mate.mateone.domain.memory.MemoryEntry;
import vip.mate.mateone.domain.memory.MemoryEntryRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

public class MemoryApplicationService {

    private static final Set<String> VALID_SCOPES = Set.of("user", "companion", "project", "session");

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

    private final MemoryEntryRepository memoryRepo;

    public MemoryApplicationService(MemoryEntryRepository memoryRepo) {
        this.memoryRepo = memoryRepo;
    }

    public MemoryEntry createMemory(String accountId, UpsertMemoryCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.content() == null || cmd.content().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "title and content are required");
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
            throw new DomainException(ErrorCode.BAD_REQUEST, "Search query is required");
        }
        List<MemoryEntry> candidates = memoryRepo.findByAccountId(accountId, scope, scopeId);
        return HybridMemoryRanker.rank(query.trim(), candidates, limit);
    }

    public MemoryEntry updateMemory(String accountId, String id, UpsertMemoryCommand cmd) {
        MemoryEntry existing = memoryRepo.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Memory entry not found"));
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
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Memory entry not found"));
        memoryRepo.deleteByIdAndAccountId(id, accountId);
    }

    protected static String normalizeScope(String raw) {
        if (raw == null || raw.isBlank()) {
            return "user";
        }
        String normalized = raw.trim().toLowerCase();
        if (!VALID_SCOPES.contains(normalized)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Invalid memory scope: " + raw);
        }
        return normalized;
    }
}
