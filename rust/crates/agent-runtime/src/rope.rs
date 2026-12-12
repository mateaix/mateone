use memchr::memchr_iter;
use serde::{Deserialize, Serialize};

const CHUNK_TARGET_BYTES: usize = 2048;

/// Zed-inspired chunked text buffer with fast byte/line metrics and structured diff hunks.
#[derive(Debug, Clone, Default)]
pub struct RopeBuffer {
    chunks: Vec<String>,
    byte_len: usize,
    newline_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DiffLineKind {
    Context,
    Added,
    Removed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffLine {
    pub kind: DiffLineKind,
    pub old_line: Option<usize>,
    pub new_line: Option<usize>,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiffHunk {
    pub old_start: usize,
    pub old_count: usize,
    pub new_start: usize,
    pub new_count: usize,
    pub lines: Vec<DiffLine>,
}

impl RopeBuffer {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn from_str_text(text: &str) -> Self {
        if text.is_empty() {
            return Self::new();
        }
        let mut chunks = Vec::new();
        let mut start = 0;
        let bytes = text.as_bytes();
        while start < bytes.len() {
            let mut end = (start + CHUNK_TARGET_BYTES).min(bytes.len());
            while end < bytes.len() && !text.is_char_boundary(end) {
                end += 1;
            }
            chunks.push(text[start..end].to_string());
            start = end;
        }
        let newline_count = memchr_iter(b'\n', bytes).count();
        Self {
            chunks,
            byte_len: bytes.len(),
            newline_count,
        }
    }

    pub fn len_bytes(&self) -> usize {
        self.byte_len
    }

    pub fn is_empty(&self) -> bool {
        self.byte_len == 0
    }

    pub fn chunk_count(&self) -> usize {
        self.chunks.len()
    }

    pub fn line_count(&self) -> usize {
        if self.byte_len == 0 {
            0
        } else {
            self.newline_count + 1
        }
    }

    pub fn as_text(&self) -> String {
        let mut out = String::with_capacity(self.byte_len);
        for chunk in &self.chunks {
            out.push_str(chunk);
        }
        out
    }

    pub fn push_str(&mut self, extra: &str) {
        if extra.is_empty() {
            return;
        }
        self.newline_count += memchr_iter(b'\n', extra.as_bytes()).count();
        self.byte_len += extra.len();

        let mut remaining = extra;
        if let Some(last) = self.chunks.last_mut() {
            let avail = CHUNK_TARGET_BYTES.saturating_sub(last.len());
            if avail > 0 {
                let mut split = avail.min(remaining.len());
                while split > 0 && !remaining.is_char_boundary(split) {
                    split -= 1;
                }
                if split > 0 {
                    last.push_str(&remaining[..split]);
                    remaining = &remaining[split..];
                }
            }
        }

        while !remaining.is_empty() {
            let mut split = CHUNK_TARGET_BYTES.min(remaining.len());
            while split < remaining.len() && !remaining.is_char_boundary(split) {
                split += 1;
            }
            self.chunks.push(remaining[..split].to_string());
            remaining = &remaining[split..];
        }
    }

    pub fn replace_range(&mut self, start_byte: usize, end_byte: usize, replacement: &str) {
        let full = self.as_text();
        let clamped_start = start_byte.min(full.len());
        let clamped_end = end_byte.clamp(clamped_start, full.len());
        let mut next = String::with_capacity(
            full.len().saturating_sub(clamped_end - clamped_start) + replacement.len(),
        );
        next.push_str(&full[..clamped_start]);
        next.push_str(replacement);
        next.push_str(&full[clamped_end..]);
        *self = Self::from_str_text(&next);
    }

    pub fn lines_vec(&self) -> Vec<String> {
        let text = self.as_text();
        if text.is_empty() {
            return Vec::new();
        }
        text.lines().map(ToString::to_string).collect()
    }
}

/// Computes unified diff hunks between `before` and `after` using LCS dynamic programming
/// with `context_lines` surrounding each changed region.
pub fn compute_diff_hunks(before: &RopeBuffer, after: &RopeBuffer, context_lines: usize) -> Vec<DiffHunk> {
    let old_lines = before.lines_vec();
    let new_lines = after.lines_vec();
    let m = old_lines.len();
    let n = new_lines.len();

    let mut dp = vec![vec![0usize; n + 1]; m + 1];
    for i in (0..m).rev() {
        for j in (0..n).rev() {
            if old_lines[i] == new_lines[j] {
                dp[i][j] = dp[i + 1][j + 1] + 1;
            } else {
                dp[i][j] = dp[i + 1][j].max(dp[i][j + 1]);
            }
        }
    }

    let mut raw: Vec<DiffLine> = Vec::with_capacity(m + n);
    let (mut i, mut j) = (0usize, 0usize);
    while i < m && j < n {
        if old_lines[i] == new_lines[j] {
            raw.push(DiffLine {
                kind: DiffLineKind::Context,
                old_line: Some(i + 1),
                new_line: Some(j + 1),
                content: old_lines[i].clone(),
            });
            i += 1;
            j += 1;
        } else if dp[i + 1][j] >= dp[i][j + 1] {
            raw.push(DiffLine {
                kind: DiffLineKind::Removed,
                old_line: Some(i + 1),
                new_line: None,
                content: old_lines[i].clone(),
            });
            i += 1;
        } else {
            raw.push(DiffLine {
                kind: DiffLineKind::Added,
                old_line: None,
                new_line: Some(j + 1),
                content: new_lines[j].clone(),
            });
            j += 1;
        }
    }
    while i < m {
        raw.push(DiffLine {
            kind: DiffLineKind::Removed,
            old_line: Some(i + 1),
            new_line: None,
            content: old_lines[i].clone(),
        });
        i += 1;
    }
    while j < n {
        raw.push(DiffLine {
            kind: DiffLineKind::Added,
            old_line: None,
            new_line: Some(j + 1),
            content: new_lines[j].clone(),
        });
        j += 1;
    }

    // Group changed indices into hunks with context_lines padding
    let changed: Vec<usize> = raw
        .iter()
        .enumerate()
        .filter_map(|(idx, line)| (line.kind != DiffLineKind::Context).then_some(idx))
        .collect();
    if changed.is_empty() {
        return Vec::new();
    }

    let mut ranges: Vec<(usize, usize)> = Vec::new();
    for idx in changed {
        let start = idx.saturating_sub(context_lines);
        let end = (idx + context_lines + 1).min(raw.len());
        if let Some(last) = ranges.last_mut() {
            if start <= last.1 {
                last.1 = last.1.max(end);
                continue;
            }
        }
        ranges.push((start, end));
    }

    ranges
        .into_iter()
        .map(|(start, end)| {
            let slice = raw[start..end].to_vec();
            let old_start = slice.iter().find_map(|l| l.old_line).unwrap_or(1);
            let new_start = slice.iter().find_map(|l| l.new_line).unwrap_or(1);
            let old_count = slice.iter().filter(|l| l.old_line.is_some()).count();
            let new_count = slice.iter().filter(|l| l.new_line.is_some()).count();
            DiffHunk {
                old_start,
                old_count,
                new_start,
                new_count,
                lines: slice,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rope_chunks_replace_and_line_counts() {
        let mut rope = RopeBuffer::from_str_text(&"a\n".repeat(1500));
        assert!(rope.chunk_count() >= 2);
        assert_eq!(rope.line_count(), 1501);
        rope.replace_range(0, 2, "hello\n");
        assert!(rope.as_text().starts_with("hello\n"));
        assert_eq!(rope.line_count(), 1501);
    }

    #[test]
    fn diff_hunks_capture_add_remove_and_context() {
        let before = RopeBuffer::from_str_text("line1\nline2\nline3\nline4\nline5");
        let after = RopeBuffer::from_str_text("line1\nline2_mod\nline3\nline4\nline5\nline6");
        let hunks = compute_diff_hunks(&before, &after, 1);
        assert_eq!(hunks.len(), 2);
        assert_eq!(hunks[0].old_start, 1);
        assert!(hunks[0]
            .lines
            .iter()
            .any(|l| l.kind == DiffLineKind::Removed && l.content == "line2"));
        assert!(hunks[0]
            .lines
            .iter()
            .any(|l| l.kind == DiffLineKind::Added && l.content == "line2_mod"));
        assert!(hunks[1]
            .lines
            .iter()
            .any(|l| l.kind == DiffLineKind::Added && l.content == "line6"));
    }
}
