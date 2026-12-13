package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.port.WorkspaceFilePort;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/workspace")
public class WorkspaceController {

    public record TreeRequest(String root, Integer maxDepth, Integer maxEntries) {
    }

    public record ReadRequest(String root, String path, Integer maxBytes) {
    }

    public record FuzzyRequest(String root, String query, Integer limit) {
    }

    public record GitContextRequest(String repoDir) {
    }

    public record GitDiffRequest(String repoDir, Boolean staged) {
    }

    public record ExecRequest(String root, String command, Integer timeoutSecs) {
    }

    private final WorkspaceFilePort workspaceFiles;

    public WorkspaceController(WorkspaceFilePort workspaceFiles) {
        this.workspaceFiles = workspaceFiles;
    }

    @PostMapping("/files/tree")
    public ApiResponse<List<WorkspaceFilePort.FileEntry>> listTree(@RequestBody TreeRequest req) {
        AuthContext.requireAccountId();
        int depth = req.maxDepth() != null ? req.maxDepth() : 5;
        int entries = req.maxEntries() != null ? req.maxEntries() : 300;
        return ApiResponse.ok(workspaceFiles.listTree(req.root(), depth, entries));
    }

    @PostMapping("/files/read")
    public ApiResponse<WorkspaceFilePort.FileReadResult> readFile(@RequestBody ReadRequest req) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(workspaceFiles.readFile(req.root(), req.path(), req.maxBytes()));
    }

    @PostMapping("/files/fuzzy")
    public ApiResponse<List<WorkspaceFilePort.FuzzyMatch>> fuzzyFind(@RequestBody FuzzyRequest req) {
        AuthContext.requireAccountId();
        int limit = req.limit() != null ? req.limit() : 30;
        return ApiResponse.ok(workspaceFiles.fuzzyFind(req.root(), req.query(), limit));
    }

    @PostMapping("/git/context")
    public ApiResponse<WorkspaceFilePort.GitContextInfo> gitContext(@RequestBody GitContextRequest req) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(workspaceFiles.gitContext(req.repoDir()));
    }

    @PostMapping("/git/diff")
    public ApiResponse<WorkspaceFilePort.GitDiffResult> gitDiff(@RequestBody GitDiffRequest req) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(workspaceFiles.gitDiff(req.repoDir(), Boolean.TRUE.equals(req.staged())));
    }

    @PostMapping("/exec")
    public ApiResponse<WorkspaceFilePort.ShellExecResult> execCommand(@RequestBody ExecRequest req) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(workspaceFiles.execCommand(req.root(), req.command(), req.timeoutSecs()));
    }
}
