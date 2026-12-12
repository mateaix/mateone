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
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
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
    private final ObjectMapper objectMapper;

    public RustWorkspaceFileAdapter(MateOneProperties properties, ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofMillis(400));
        rf.setReadTimeout(Duration.ofMillis(1500));
        this.restClient = RestClient.builder()
                .baseUrl(properties.getRust().getRuntimeUrl())
                .requestFactory(rf)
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
