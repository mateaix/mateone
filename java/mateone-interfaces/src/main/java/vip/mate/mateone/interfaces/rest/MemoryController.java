package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.memory.MemoryApplicationService;
import vip.mate.mateone.domain.memory.HybridMemoryRanker;
import vip.mate.mateone.domain.memory.MemoryEdge;
import vip.mate.mateone.domain.memory.MemoryEntry;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/memory")
public class MemoryController {

    private final MemoryApplicationService memoryService;

    public MemoryController(MemoryApplicationService memoryService) {
        this.memoryService = memoryService;
    }

    @GetMapping
    public ApiResponse<List<MemoryEntry>> listMemories(
            @RequestParam(value = "scope", required = false) String scope,
            @RequestParam(value = "scopeId", required = false) String scopeId
    ) {
        return ApiResponse.ok(memoryService.listMemories(AuthContext.requireAccountId(), scope, scopeId));
    }

    @GetMapping("/search")
    public ApiResponse<List<HybridMemoryRanker.ScoredMemory>> searchMemories(
            @RequestParam("q") String query,
            @RequestParam(value = "scope", required = false) String scope,
            @RequestParam(value = "scopeId", required = false) String scopeId,
            @RequestParam(value = "limit", defaultValue = "10") int limit
    ) {
        return ApiResponse.ok(memoryService.searchMemories(
                AuthContext.requireAccountId(), query, scope, scopeId, limit
        ));
    }

    @PostMapping
    public ApiResponse<MemoryEntry> createMemory(@RequestBody MemoryApplicationService.UpsertMemoryCommand cmd) {
        return ApiResponse.ok(memoryService.createMemory(AuthContext.requireAccountId(), cmd));
    }

    @PutMapping("/{id}")
    public ApiResponse<MemoryEntry> updateMemory(
            @PathVariable("id") String id,
            @RequestBody MemoryApplicationService.UpsertMemoryCommand cmd
    ) {
        return ApiResponse.ok(memoryService.updateMemory(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteMemory(@PathVariable("id") String id) {
        memoryService.deleteMemory(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @GetMapping("/export")
    public ApiResponse<String> exportMarkdown(
            @RequestParam(value = "scope", required = false) String scope
    ) {
        return ApiResponse.ok(memoryService.exportMarkdown(AuthContext.requireAccountId(), scope));
    }

    @PostMapping("/import")
    public ApiResponse<List<MemoryEntry>> importMarkdown(
            @RequestBody MemoryApplicationService.ImportMarkdownCommand cmd
    ) {
        return ApiResponse.ok(memoryService.importMarkdown(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/consolidate")
    public ApiResponse<MemoryApplicationService.ConsolidationResult> consolidateMemories(
            @RequestParam(value = "scope", required = false) String scope,
            @RequestParam(value = "scopeId", required = false) String scopeId
    ) {
        return ApiResponse.ok(memoryService.consolidateMemories(AuthContext.requireAccountId(), scope, scopeId));
    }

    @PostMapping("/learn")
    public ApiResponse<MemoryEntry> captureLearning(
            @RequestBody MemoryApplicationService.CaptureLearningCommand cmd
    ) {
        return ApiResponse.ok(memoryService.captureLearning(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/edges")
    public ApiResponse<MemoryEdge> linkMemories(
            @RequestBody MemoryApplicationService.LinkMemoriesCommand cmd
    ) {
        return ApiResponse.ok(memoryService.linkMemories(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/graph")
    public ApiResponse<MemoryApplicationService.MemoryGraphView> listGraph() {
        return ApiResponse.ok(memoryService.listGraph(AuthContext.requireAccountId()));
    }

    @GetMapping("/graph-search")
    public ApiResponse<List<HybridMemoryRanker.ScoredMemory>> graphSearch(
            @RequestParam("q") String query,
            @RequestParam(value = "halfLifeDays", defaultValue = "30.0") double halfLifeDays,
            @RequestParam(value = "limit", defaultValue = "10") int limit
    ) {
        return ApiResponse.ok(memoryService.graphSearch(
                AuthContext.requireAccountId(), query, halfLifeDays, limit
        ));
    }

    @PostMapping("/distill")
    public ApiResponse<MemoryApplicationService.DistillationReceipt> distillFromSession(
            @RequestBody MemoryApplicationService.DistillSessionCommand cmd
    ) {
        return ApiResponse.ok(memoryService.distillFromSession(AuthContext.requireAccountId(), cmd));
    }
}
