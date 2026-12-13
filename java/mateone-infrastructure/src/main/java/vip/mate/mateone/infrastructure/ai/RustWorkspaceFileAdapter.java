package vip.mate.mateone.infrastructure.ai;

import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.WorkspaceFilePort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

/**
 * Delegates workspace file browsing, fuzzy path matching, and Git context queries to
 * Rust `mateone-agent-runtime` (:8082), with a strictly confined local NIO fallback when offline.
 */
@Component
public class RustWorkspaceFileAdapter implements WorkspaceFilePort {

    private static final Set<String> IGNORED_DIRS = Set.of(".git", "node_modules", "target", "dist", "build");
    private static final int DEFAULT_MAX_READ_BYTES = 256 * 1024;

    private final RestClient restClient;
    private final HttpClient execHttpClient;
    private final ObjectMapper objectMapper;
    private final String runtimeBaseUrl;

    public RustWorkspaceFileAdapter(MateOneProperties properties, ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.runtimeBaseUrl = properties.getRust().getRuntimeUrl();
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofMillis(400));
        rf.setReadTimeout(Duration.ofMillis(1500));
        this.restClient = RestClient.builder()
                .baseUrl(this.runtimeBaseUrl)
                .requestFactory(rf)
                .build();
        this.execHttpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(2))
                .build();
    }

    @Override
    public List<FileEntry> listTree(String root, int maxDepth, int maxEntries) {
        Path canonicalRoot = requireRoot(root);
        try {
            String raw = restClient.post()
                    .uri("/v1/files/tree")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("root", canonicalRoot.toString(), "max_depth", maxDepth, "max_entries", maxEntries))
                    .retrieve()
                    .body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode arr = objectMapper.readTree(raw);
                if (arr.isArray()) {
                    List<FileEntry> out = new ArrayList<>();
                    for (JsonNode n : arr) {
                        out.add(new FileEntry(
                                n.path("relative_path").asText(),
                                n.path("name").asText(),
                                n.path("is_dir").asBoolean(false),
                                n.path("size_bytes").asLong(0)
                        ));
                    }
                    return out;
                }
            }
        } catch (Exception ignored) {
            // fallback to confined local walk
        }

        List<FileEntry> out = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(canonicalRoot, Math.max(1, maxDepth))) {
            walk.filter(p -> !p.equals(canonicalRoot))
                    .filter(p -> {
                        Path rel = canonicalRoot.relativize(p);
                        for (Path part : rel) {
                            if (IGNORED_DIRS.contains(part.toString())) return false;
                        }
                        return true;
                    })
                    .limit(Math.max(1, maxEntries))
                    .forEach(p -> {
                        boolean isDir = Files.isDirectory(p);
                        long size = 0L;
                        if (!isDir) {
                            try {
                                size = Files.size(p);
                            } catch (IOException ignored) {
                            }
                        }
                        out.add(new FileEntry(
                                canonicalRoot.relativize(p).toString().replace('\\', '/'),
                                p.getFileName().toString(),
                                isDir,
                                size
                        ));
                    });
        } catch (IOException ex) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "Failed to list workspace tree");
        }
        out.sort(Comparator.comparing(FileEntry::relativePath));
        return out;
    }

    @Override
    public FileReadResult readFile(String root, String relativePath, Integer maxBytes) {
        Path canonicalRoot = requireRoot(root);
        Path target = resolveConfined(canonicalRoot, relativePath);
        try {
            String raw = restClient.post()
                    .uri("/v1/files/read")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of(
                            "root", canonicalRoot.toString(),
                            "path", relativePath,
                            "max_bytes", maxBytes != null ? maxBytes : DEFAULT_MAX_READ_BYTES
                    ))
                    .retrieve()
                    .body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode n = objectMapper.readTree(raw);
                return new FileReadResult(
                        n.path("relative_path").asText(relativePath),
                        n.path("content").asText(""),
                        n.path("size_bytes").asLong(0),
                        n.path("truncated").asBoolean(false)
                );
            }
        } catch (Exception ignored) {
            // fallback to confined local read
        }

        try {
            byte[] all = Files.readAllBytes(target);
            for (int i = 0; i < Math.min(all.length, 8192); i++) {
                if (all[i] == 0) {
                    throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "Binary file cannot be read");
                }
            }
            int cap = maxBytes != null && maxBytes > 0 ? maxBytes : DEFAULT_MAX_READ_BYTES;
            boolean truncated = all.length > cap;
            int len = truncated ? cap : all.length;
            String text = new String(all, 0, len, StandardCharsets.UTF_8);
            return new FileReadResult(relativePath.replace('\\', '/'), text, all.length, truncated);
        } catch (DomainException ex) {
            throw ex;
        } catch (IOException ex) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "File not found");
        }
    }

    @Override
    public List<FuzzyMatch> fuzzyFind(String root, String query, int limit) {
        Path canonicalRoot = requireRoot(root);
        try {
            String raw = restClient.post()
                    .uri("/v1/files/fuzzy")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("root", canonicalRoot.toString(), "query", query, "limit", limit))
                    .retrieve()
                    .body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode arr = objectMapper.readTree(raw);
                if (arr.isArray()) {
                    List<FuzzyMatch> out = new ArrayList<>();
                    for (JsonNode n : arr) {
                        out.add(new FuzzyMatch(n.path("relative_path").asText(), n.path("score").asInt(0)));
                    }
                    return out;
                }
            }
        } catch (Exception ignored) {
            // fallback
        }
        String q = query == null ? "" : query.trim().toLowerCase();
        return listTree(root, 6, 500).stream()
                .filter(e -> !e.isDir() && (q.isEmpty() || e.relativePath().toLowerCase().contains(q)))
                .limit(Math.max(1, limit))
                .map(e -> new FuzzyMatch(e.relativePath(), 100))
                .toList();
    }

    @Override
    public GitContextInfo gitContext(String repoDir) {
        Path canonicalRoot = requireRoot(repoDir);
        try {
            String raw = restClient.post()
                    .uri("/v1/git/context")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("repo_dir", canonicalRoot.toString()))
                    .retrieve()
                    .body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode n = objectMapper.readTree(raw);
                List<String> files = new ArrayList<>();
                if (n.path("changed_files").isArray()) {
                    for (JsonNode f : n.get("changed_files")) {
                        files.add(f.asText());
                    }
                }
                return new GitContextInfo(
                        n.path("repo_root").asText(canonicalRoot.toString()),
                        n.path("branch").asText("main"),
                        n.path("head_commit").asText("HEAD"),
                        n.path("dirty").asBoolean(false),
                        files
                );
            }
        } catch (Exception ignored) {
            // fallback
        }
        return new GitContextInfo(canonicalRoot.toString(), "main", "local", false, List.of());
    }

    @Override
    public GitDiffResult gitDiff(String repoDir, boolean staged) {
        Path canonicalRoot = requireRoot(repoDir);
        try {
            String raw = restClient.post()
                    .uri("/v1/git/diff")
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(Map.of("repo_dir", canonicalRoot.toString(), "staged", staged))
                    .retrieve()
                    .body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode n = objectMapper.readTree(raw);
                String diff = n.has("diff_text")
                        ? n.path("diff_text").asText("")
                        : n.path("diff").asText(raw);
                return new GitDiffResult(canonicalRoot.toString(), staged, diff);
            }
        } catch (Exception ignored) {
            // fallback to local git diff
        }
        try {
            List<String> cmd = staged
                    ? List.of("git", "diff", "--cached")
                    : List.of("git", "diff");
            Process proc = new ProcessBuilder(cmd)
                    .directory(canonicalRoot.toFile())
                    .redirectErrorStream(true)
                    .start();
            boolean finished = proc.waitFor(5, TimeUnit.SECONDS);
            if (!finished) {
                proc.destroyForcibly();
                return new GitDiffResult(canonicalRoot.toString(), staged, "");
            }
            String out = new String(proc.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            return new GitDiffResult(canonicalRoot.toString(), staged, out);
        } catch (Exception ex) {
            return new GitDiffResult(canonicalRoot.toString(), staged, "");
        }
    }

    @Override
    public ShellExecResult execCommand(String root, String command, Integer timeoutSecs) {
        if (command == null || command.isBlank()) {
            return new ShellExecResult(2, "", "command must not be empty", 0L, true, "empty command");
        }
        Path canonicalRoot = requireRoot(root);
        int timeout = timeoutSecs == null ? 15 : Math.max(1, Math.min(30, timeoutSecs));
        try {
            String payload = objectMapper.writeValueAsString(Map.of(
                    "root", canonicalRoot.toString(),
                    "command", command,
                    "timeoutSecs", timeout
            ));
            HttpRequest req = HttpRequest.newBuilder()
                    .uri(URI.create(runtimeBaseUrl.replaceAll("/+$", "") + "/v1/workspace/exec"))
                    .timeout(Duration.ofSeconds(timeout + 5L))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = execHttpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 200 && resp.statusCode() < 300 && resp.body() != null) {
                JsonNode n = objectMapper.readTree(resp.body());
                return new ShellExecResult(
                        n.path("exitCode").asInt(0),
                        n.path("stdout").asText(""),
                        n.path("stderr").asText(""),
                        n.path("durationMs").asLong(0L),
                        n.path("blocked").asBoolean(false),
                        n.hasNonNull("blockedReason") ? n.get("blockedReason").asText() : null
                );
            }
        } catch (Exception ignored) {
            // fallback to guarded local execution if Rust daemon is offline
        }
        return execGuardedLocally(canonicalRoot, command.trim(), timeout);
    }

    private static ShellExecResult execGuardedLocally(Path canonicalRoot, String command, int timeoutSecs) {
        String lower = command.toLowerCase(Locale.ROOT);
        for (String pat : List.of("rm -rf /", "rm -rf ~", "mkfs", "dd if=", ":(){", "shutdown", "reboot", "halt", "> /dev/sd")) {
            if (lower.contains(pat)) {
                return new ShellExecResult(126, "", "Blocked potentially destructive pattern: " + pat,
                        0L, true, "Matched destructive command pattern: " + pat);
            }
        }
        long started = System.currentTimeMillis();
        try {
            boolean isWindows = System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
            ProcessBuilder pb = isWindows
                    ? new ProcessBuilder("cmd", "/C", command)
                    : new ProcessBuilder("/bin/sh", "-lc", command);
            pb.directory(canonicalRoot.toFile());
            Process proc = pb.start();
            boolean finished = proc.waitFor(timeoutSecs, TimeUnit.SECONDS);
            long elapsed = System.currentTimeMillis() - started;
            if (!finished) {
                proc.destroyForcibly();
                return new ShellExecResult(124, "", "Command timed out after " + timeoutSecs + "s", elapsed, false, null);
            }
            String stdout = new String(proc.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            String stderr = new String(proc.getErrorStream().readAllBytes(), StandardCharsets.UTF_8);
            return new ShellExecResult(proc.exitValue(), stdout, stderr, elapsed, false, null);
        } catch (Exception ex) {
            return new ShellExecResult(1, "", "Execution failed: " + ex.getMessage(),
                    System.currentTimeMillis() - started, false, null);
        }
    }

    private static Path requireRoot(String root) {
        if (root == null || root.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "Workspace root is required");
        }
        try {
            Path p = Path.of(root).toRealPath();
            if (!Files.isDirectory(p)) {
                throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "Workspace root must be a directory");
            }
            return p;
        } catch (IOException ex) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "Workspace root does not exist");
        }
    }

    private static Path resolveConfined(Path canonicalRoot, String relativePath) {
        if (relativePath == null || relativePath.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "File path is required");
        }
        Path rel = Path.of(relativePath);
        if (rel.isAbsolute() || relativePath.contains("..")) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.forbidden", "Path traversal rejected");
        }
        Path joined = canonicalRoot.resolve(rel).normalize();
        if (!joined.startsWith(canonicalRoot)) {
            throw new DomainException(ErrorCode.FORBIDDEN, "error.forbidden", "Path escapes workspace root");
        }
        if (!Files.exists(joined)) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "File not found");
        }
        try {
            Path realTarget = joined.toRealPath();
            if (!realTarget.startsWith(canonicalRoot)) {
                throw new DomainException(ErrorCode.FORBIDDEN, "error.forbidden", "Symlink escapes workspace root");
            }
            return realTarget;
        } catch (IOException ex) {
            throw new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "File not found");
        }
    }
}
