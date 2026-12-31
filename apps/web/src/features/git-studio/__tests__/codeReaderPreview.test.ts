import { describe, expect, it } from 'vitest';
import {
  formatJsonForPreview,
  getReaderPreviewKind,
  isBinaryReaderPreviewKind,
  isParseableForCodeReader,
  parseDelimitedTable,
} from '../codeReaderPreview';

describe('codeReaderPreview', () => {
  it('detects all 8 preview kinds accurately', () => {
    expect(getReaderPreviewKind('README.md')).toBe('markdown');
    expect(getReaderPreviewKind('docs/guide.MDX')).toBe('markdown');
    expect(getReaderPreviewKind('index.html')).toBe('html');
    expect(getReaderPreviewKind('page.htm')).toBe('html');
    expect(getReaderPreviewKind('logo.svg')).toBe('svg');
    expect(getReaderPreviewKind('data.json')).toBe('json');
    expect(getReaderPreviewKind('events.jsonl')).toBe('json');
    expect(getReaderPreviewKind('metrics.csv')).toBe('csv');
    expect(getReaderPreviewKind('rows.tsv')).toBe('csv');
    expect(getReaderPreviewKind('photo.png')).toBe('image');
    expect(getReaderPreviewKind('scene.glb')).toBe('model3d');
    expect(getReaderPreviewKind('spec.pdf')).toBe('pdf');
    expect(getReaderPreviewKind('src/main.rs')).toBeNull();

    expect(isBinaryReaderPreviewKind('image')).toBe(true);
    expect(isBinaryReaderPreviewKind('model3d')).toBe(true);
    expect(isBinaryReaderPreviewKind('pdf')).toBe(true);
    expect(isBinaryReaderPreviewKind('markdown')).toBe(false);
    expect(isBinaryReaderPreviewKind('json')).toBe(false);
  });

  it('classifies parseable files vs unsupported binary archives/executables', () => {
    expect(isParseableForCodeReader('/tmp/notes.md')).toBe(true);
    expect(isParseableForCodeReader('/tmp/report.pdf')).toBe(true);
    expect(isParseableForCodeReader('/tmp/shot.webp')).toBe(true);
    expect(isParseableForCodeReader('/tmp/model.glb')).toBe(true);
    expect(isParseableForCodeReader('/repo/src/lib.rs')).toBe(true);
    expect(isParseableForCodeReader('/repo/Makefile')).toBe(true);
    expect(isParseableForCodeReader('/tmp/installer.dmg')).toBe(false);
    expect(isParseableForCodeReader('/tmp/archive.zip')).toBe(false);
    expect(isParseableForCodeReader('/tmp/app.exe')).toBe(false);
    expect(isParseableForCodeReader('/tmp/video.mp4')).toBe(false);
  });

  it('parses RFC-4180 CSV/TSV with quotes, commas, newlines, and truncation', () => {
    const csv = 'name,note,score\n"Alice, A.","said ""hi""\nline2",98\nBob,ok,87\nCarol,great,95\n';
    const parsed = parseDelimitedTable(csv, ',', 2);
    expect(parsed.headers).toEqual(['name', 'note', 'score']);
    expect(parsed.totalRows).toBe(3);
    expect(parsed.truncated).toBe(true);
    expect(parsed.rows).toEqual([
      ['Alice, A.', 'said "hi"\nline2', '98'],
      ['Bob', 'ok', '87'],
    ]);

    const tsv = 'colA\tcolB\n1\t2\n';
    expect(parseDelimitedTable(tsv, '\t')).toEqual({
      headers: ['colA', 'colB'],
      rows: [['1', '2']],
      totalRows: 1,
      truncated: false,
    });
  });

  it('pretty-prints valid JSON and JSONL and surfaces parse errors cleanly', () => {
    expect(formatJsonForPreview('{"a":1,"b":[2,3]}', 'x.json')).toEqual({
      formatted: '{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}',
      parseError: null,
    });
    const jsonl = formatJsonForPreview('{"id":1}\n{"id":2}\n', 'log.jsonl');
    expect(jsonl.parseError).toBeNull();
    expect(jsonl.formatted).toContain('"id": 2');

    const bad = formatJsonForPreview('{bad', 'broken.json');
    expect(bad.parseError).toBeTruthy();
    expect(bad.formatted).toBe('{bad');
  });
});
