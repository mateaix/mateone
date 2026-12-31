import { describe, expect, it } from 'vitest';
import { resolveWorkspacePaneMode } from '../EmptySessionDetailView';

describe('resolveWorkspacePaneMode', () => {
  it('returns welcome when no session is selected and nothing is active', () => {
    expect(
      resolveWorkspacePaneMode({
        selectedId: null,
        loadedSessionId: null,
        persistedMessageCount: 0,
        hasActiveTurnOrCard: false,
        loading: false,
        loadError: null,
      }),
    ).toBe('welcome');
  });

  it('returns loading-session while selectedId is loading or mismatched with loaded detail', () => {
    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_1',
        loadedSessionId: null,
        persistedMessageCount: 0,
        hasActiveTurnOrCard: false,
        loading: true,
        loadError: null,
      }),
    ).toBe('loading-session');

    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_2',
        loadedSessionId: 'loc_qa_1',
        persistedMessageCount: 0,
        hasActiveTurnOrCard: false,
        loading: false,
        loadError: null,
      }),
    ).toBe('loading-session');
  });

  it('returns session-error when loading the selected session failed', () => {
    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_1',
        loadedSessionId: null,
        persistedMessageCount: 0,
        hasActiveTurnOrCard: false,
        loading: false,
        loadError: 'Network error',
      }),
    ).toBe('session-error');
  });

  it('returns empty-session when selected session loaded with 0 messages', () => {
    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_1',
        loadedSessionId: 'loc_qa_1',
        persistedMessageCount: 0,
        hasActiveTurnOrCard: false,
        loading: false,
        loadError: null,
      }),
    ).toBe('empty-session');
  });

  it('returns stream when messages exist or an active turn/card is present', () => {
    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_1',
        loadedSessionId: 'loc_qa_1',
        persistedMessageCount: 3,
        hasActiveTurnOrCard: false,
        loading: false,
        loadError: null,
      }),
    ).toBe('stream');

    expect(
      resolveWorkspacePaneMode({
        selectedId: 'loc_qa_1',
        loadedSessionId: 'loc_qa_1',
        persistedMessageCount: 0,
        hasActiveTurnOrCard: true,
        loading: false,
        loadError: null,
      }),
    ).toBe('stream');

    expect(
      resolveWorkspacePaneMode({
        selectedId: null,
        loadedSessionId: null,
        persistedMessageCount: 0,
        hasActiveTurnOrCard: true,
        loading: false,
        loadError: null,
      }),
    ).toBe('stream');
  });
});
