package vip.mate.mateone.application.port;

import java.util.List;

public interface WorkspaceFilePort {

    record FileEntry(String relativePath, String name, boolean isDir, long sizeBytes) {
    }

    record FileReadResult(String relativePath, String content, long sizeBytes, boolean truncated) {
    }

    record FuzzyMatch(String relativePath, int score) {
    }

    record GitContextInfo(String repoRoot, String branch, String headCommit, boolean dirty, List<String> changedFiles) {
    }

    List<FileEntry> listTree(String root, int maxDepth, int maxEntries);

    FileReadResult readFile(String root, String relativePath, Integer maxBytes);

    List<FuzzyMatch> fuzzyFind(String root, String query, int limit);

    GitContextInfo gitContext(String repoDir);
}
