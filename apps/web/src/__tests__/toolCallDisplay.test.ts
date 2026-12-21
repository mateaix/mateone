import { describe, expect, it } from 'vitest';
import {
  formatToolCallDisplay,
  formatToolInputForModal,
  unwrapShellCommand,
} from '../features/workspace/toolCallDisplay';
import { classifyToolCategory } from '../features/workspace/workGroupSummary';

describe('unwrapShellCommand', () => {
  it('strips /bin/zsh -lc and outer single or double quotes', () => {
    expect(unwrapShellCommand("/bin/zsh -lc 'head -20 Cargo.toml'")).toBe('head -20 Cargo.toml');
    expect(
      unwrapShellCommand('/bin/zsh -lc "which tokei cloc scc; git ls-files \'*.rs\' | wc -l"'),
    ).toBe("which tokei cloc scc; git ls-files '*.rs' | wc -l");
  });

  it('strips /bin/bash -c and collapses multiline whitespace', () => {
    expect(unwrapShellCommand('/bin/bash -c "echo a\n  echo b"')).toBe('echo a echo b');
  });
});

describe('classifyToolCategory for shell wrappers', () => {
  it('classifies shell commands with read/open words inside script as command', () => {
    expect(
      classifyToolCategory(
        "/bin/zsh -lc \"python3 - <<'PY' p.read_bytes().splitlines() open('a') PY\"",
      ),
    ).toBe('command');
    expect(classifyToolCategory("/bin/zsh -lc 'head -20 Cargo.toml'")).toBe('command');
  });
});

describe('formatToolCallDisplay', () => {
  it('removes shell wrapper and raw metadata JSON from command rows', () => {
    const res = formatToolCallDisplay({
      name: "/bin/zsh -lc 'head -20 Cargo.toml'",
      input:
        '{"aggregatedOutput":null,"command":"/bin/zsh -lc \'head -20 Cargo.toml\'","commandActions":[{"command":"head -20 Cargo.toml","type":"unknown"}]}',
      output: '[package]\nname = "deskdive"\nversion = "0.4.1"',
    });
    expect(res.category).toBe('command');
    expect(res.isCommand).toBe(true);
    expect(res.primary).toBe('head -20 Cargo.toml');
    expect(res.primary).not.toContain('/bin/zsh');
    expect(res.primary).not.toContain('aggregatedOutput');
    expect(res.outputSummary).toBe('[package] name = "deskdive" version = "0.4.1"');
  });

  it('extracts command cleanly even from truncated metadata JSON previews', () => {
    const truncated =
      '{"aggregatedOutput":null,"command":"/bin/zsh -lc \\"git ls-files \'*.rs\' | wc -l\\"","commandActions":[{"command":"git ls-files';
    const res = formatToolCallDisplay({
      name: 'shell',
      input: truncated,
      output: '230',
    });
    expect(res.isCommand).toBe(true);
    expect(res.primary).toBe("git ls-files '*.rs' | wc -l");
    expect(res.outputSummary).toBe('230');
  });

  it('extracts file paths and search queries cleanly for structured tools', () => {
    expect(
      formatToolCallDisplay({
        name: 'read_file',
        input: '{"file_path":"src/main.rs","limit":100}',
      }).primary,
    ).toBe('read_file src/main.rs');
    expect(
      formatToolCallDisplay({
        name: 'grep_search',
        input: '{"pattern":"fn main"}',
      }).primary,
    ).toBe('grep_search fn main');
  });

  it('preserves multi-line error details for failed tool calls', () => {
    const res = formatToolCallDisplay({
      name: "/bin/zsh -lc 'cargo test'",
      output: 'error[E0425]: cannot find value\n  --> src/lib.rs:12:5\n\n\nprocess exited 101',
    });
    expect(res.errorDetail).toContain('error[E0425]: cannot find value');
    expect(res.errorDetail).toContain('--> src/lib.rs:12:5');
    expect(res.errorDetail).toContain('process exited 101');
  });
});

describe('formatToolInputForModal', () => {
  it('unwraps shell metadata blobs to clean command + optional cwd', () => {
    const formatted = formatToolInputForModal(
      "/bin/zsh -lc 'git status'",
      '{"aggregatedOutput":null,"command":"/bin/zsh -lc \'git status\'","cwd":"/repo"}',
    );
    expect(formatted.isJson).toBe(false);
    expect(formatted.text).toBe('git status\ncwd: /repo');
  });

  it('keeps regular structured JSON pretty-printed', () => {
    const formatted = formatToolInputForModal('read_file', '{"path":"Cargo.toml","start":1}');
    expect(formatted.isJson).toBe(true);
    expect(formatted.text).toContain('"path": "Cargo.toml"');
  });
});
