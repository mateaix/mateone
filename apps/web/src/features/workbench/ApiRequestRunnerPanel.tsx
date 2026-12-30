import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Loader2,
  Play,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  WrapText,
  XCircle,
} from 'lucide-react';
import { computeSafeCodeFence } from '../git-studio/gitStudioContextHelpers';
import { JsonSyntaxHighlighter } from './JsonSyntaxHighlighter';
import {
  getApiStudioState,
  parseCurlCommand,
  parseOpenApiSpecToRequests,
  saveApiStudioState,
  sendApiRequest,
  type ApiAssertionSpec,
  type ApiEnvironment,
  type ApiHistoryEntry,
  type ApiSendResponse,
  type HttpMethod,
  type SavedApiRequest,
} from './workbenchApi';

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function statusColor(status: number): string {
  if (status >= 200 && status < 300) return 'text-emerald-600 dark:text-emerald-300 bg-emerald-500/12';
  if (status >= 300 && status < 400) return 'text-blue-600 dark:text-blue-300 bg-blue-500/12';
  return 'text-red-600 dark:text-red-300 bg-red-500/12';
}

export interface ApiRequestRunnerPanelProps {
  prefill?: { method: string; url: string; headers?: Record<string, string>; body?: string; nonce: number } | null;
  onAttachToChat?: (prompt: string) => void;
  fullHeight?: boolean;
  sidebarOpen?: boolean;
}

export function ApiRequestRunnerPanel({
  prefill,
  onAttachToChat,
  fullHeight = false,
  sidebarOpen = true,
}: ApiRequestRunnerPanelProps) {
  const [collections, setCollections] = useState<SavedApiRequest[]>([]);
  const [environments, setEnvironments] = useState<ApiEnvironment[]>([
    { id: 'dev', name: 'Dev', vars: { BASE_URL: 'http://127.0.0.1:8082' } },
    { id: 'staging', name: 'Staging', vars: { BASE_URL: 'https://staging.example.com' } },
    { id: 'prod', name: 'Prod', vars: { BASE_URL: 'https://api.example.com' } },
  ]);
  const [activeEnvId, setActiveEnvId] = useState('dev');
  const [history, setHistory] = useState<ApiHistoryEntry[]>([]);
  const [leftTab, setLeftTab] = useState<'collections' | 'env' | 'history'>('collections');

  const [reqName, setReqName] = useState('健康检查');
  const [method, setMethod] = useState<HttpMethod>('GET');
  const [url, setUrl] = useState('{{BASE_URL}}/health');
  const [headersText, setHeadersText] = useState('{\n  "Accept": "application/json"\n}');
  const [paramsText, setParamsText] = useState('{}');
  const [bodyText, setBodyText] = useState('');
  const [reqTab, setReqTab] = useState<'params' | 'headers' | 'body' | 'assertions'>('headers');
  const [assertions, setAssertions] = useState<ApiAssertionSpec[]>([
    { kind: 'status_equals', expected: 200 },
    { kind: 'max_latency_ms', expected: 2000 },
  ]);

  const [sending, setSending] = useState(false);
  const [response, setResponse] = useState<ApiSendResponse | null>(null);
  const [resTab, setResTab] = useState<'pretty' | 'raw' | 'headers' | 'assertions'>('pretty');
  const [selectedResText, setSelectedResText] = useState('');
  const [wrapResLines, setWrapResLines] = useState(false);
  const [copiedRes, setCopiedRes] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [envVarsText, setEnvVarsText] = useState('{\n  "BASE_URL": "http://127.0.0.1:8082"\n}');
  const [envVarsError, setEnvVarsError] = useState<string | null>(null);
  const [importMode, setImportMode] = useState<'curl' | 'openapi' | null>(null);
  const [importInput, setImportInput] = useState('');

  useEffect(() => {
    setSelectedResText('');
  }, [response, resTab]);

  useEffect(() => {
    getApiStudioState()
      .then((s) => {
        if (Array.isArray(s.collections)) setCollections(s.collections);
        if (Array.isArray(s.environments) && s.environments.length > 0) {
          setEnvironments(s.environments);
          const first = s.environments[0];
          if (first) {
            setActiveEnvId(first.id);
            setEnvVarsText(JSON.stringify(first.vars ?? {}, null, 2));
            setEnvVarsError(null);
          }
        }
        if (Array.isArray(s.history)) setHistory(s.history);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!prefill) return;
    setMethod((HTTP_METHODS.includes(prefill.method as HttpMethod) ? prefill.method : 'GET') as HttpMethod);
    setUrl(prefill.url);
    setHeadersText(JSON.stringify(prefill.headers ?? {}, null, 2));
    setBodyText(prefill.body ?? '');
    setNotice('已从 HAR 导入请求参数');
  }, [prefill]);

  const activeEnv = useMemo(
    () => environments.find((e) => e.id === activeEnvId) ?? environments[0],
    [environments, activeEnvId],
  );

  const persistState = async (
    nextCols = collections,
    nextEnvs = environments,
    nextHist = history,
  ) => {
    try {
      await saveApiStudioState({
        collections: nextCols,
        environments: nextEnvs,
        history: nextHist,
      });
    } catch {
      // ignore offline persist failure
    }
  };

  const handleSend = async () => {
    setSending(true);
    setError(null);
    setNotice(null);
    try {
      let headers: Record<string, string> = {};
      let queryParams: Record<string, string> = {};
      if (headersText.trim()) headers = JSON.parse(headersText) as Record<string, string>;
      if (paramsText.trim()) queryParams = JSON.parse(paramsText) as Record<string, string>;
      const res = await sendApiRequest({
        method,
        url,
        headers,
        queryParams,
        body: bodyText,
        envVars: activeEnv?.vars ?? {},
        assertions,
      });
      setResponse(res);
      setResTab(res.assertions.length > 0 && res.assertions.some((a) => !a.passed) ? 'assertions' : 'pretty');
      const latest = await getApiStudioState().catch(() => null);
      if (latest?.history) setHistory(latest.history);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };

  const handleSaveCollection = async () => {
    let headers: Record<string, string> = {};
    let queryParams: Record<string, string> = {};
    try {
      if (headersText.trim()) headers = JSON.parse(headersText) as Record<string, string>;
    } catch {
      setError('Headers 不是合法 JSON 对象');
      return;
    }
    try {
      if (paramsText.trim()) queryParams = JSON.parse(paramsText) as Record<string, string>;
    } catch {
      setError('Query Params 不是合法 JSON 对象');
      return;
    }
    const item: SavedApiRequest = {
      id: `api-${Date.now()}`,
      name: reqName.trim() || `${method} ${url}`,
      method,
      url,
      headers,
      queryParams,
      body: bodyText,
      assertions,
    };
    const nextCols = [item, ...collections];
    setCollections(nextCols);
    await persistState(nextCols, environments, history);
    setNotice(`已保存用例：${item.name}`);
  };

  const handleImportSubmit = async () => {
    setError(null);
    try {
      if (importMode === 'curl') {
        const parsed = await parseCurlCommand(importInput);
        setMethod((HTTP_METHODS.includes(parsed.method as HttpMethod) ? parsed.method : 'GET') as HttpMethod);
        setUrl(parsed.url);
        setHeadersText(JSON.stringify(parsed.headers, null, 2));
        setBodyText(parsed.body);
        if (parsed.body) setReqTab('body');
        setNotice('cURL 已解析并回填');
      } else if (importMode === 'openapi') {
        const imported = parseOpenApiSpecToRequests(importInput);
        const nextCols = [...imported, ...collections];
        setCollections(nextCols);
        await persistState(nextCols, environments, history);
        setLeftTab('collections');
        setNotice(`已从 OpenAPI 导入 ${imported.length} 个接口用例`);
      }
      setImportMode(null);
      setImportInput('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const prettyBody = useMemo(() => {
    if (!response) return '';
    if (!response.isJson) return response.body;
    try {
      return JSON.stringify(JSON.parse(response.body), null, 2);
    } catch {
      return response.body;
    }
  }, [response]);

  return (
    <div
      className={
        fullHeight
          ? 'flex h-full min-h-0 w-full flex-1 overflow-hidden'
          : 'grid grid-cols-1 gap-3 lg:grid-cols-12'
      }
    >
      {/* Left rail: Collections / Environments / History */}
      {(!fullHeight || sidebarOpen) && (
      <div
        className={
          fullHeight
            ? 'flex h-full min-h-0 w-[268px] shrink-0 flex-col border-r'
            : 'flex flex-col rounded-xl border lg:col-span-3'
        }
        style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
      >
        <div
          className="flex border-b text-[11px]"
          style={{ borderColor: 'var(--mo-border-default)' }}
        >
          {(
            [
              ['collections', `集合 (${collections.length})`],
              ['env', '环境'],
              ['history', `历史 (${history.length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setLeftTab(id)}
              className="flex-1 cursor-pointer border-b-2 px-2 py-2 font-medium"
              style={{
                borderColor: leftTab === id ? 'var(--mo-accent-primary)' : 'transparent',
                color: leftTab === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
              }}
            >
              {label}
            </button>
          ))}
        </div>

        <div
          className={
            fullHeight
              ? 'min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2 text-[11px]'
              : 'max-h-[540px] flex-1 space-y-1.5 overflow-y-auto p-2 text-[11px]'
          }
        >
          {leftTab === 'collections' &&
            (collections.length === 0 ? (
              <div className="py-6 text-center opacity-60">暂无保存用例，点击「保存用例」或导入 OpenAPI。</div>
            ) : (
              collections.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-1.5 rounded-lg border p-2 hover:bg-[var(--mo-bg-hover)]"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setReqName(c.name);
                      setMethod(c.method);
                      setUrl(c.url);
                      setHeadersText(JSON.stringify(c.headers ?? {}, null, 2));
                      setParamsText(JSON.stringify(c.queryParams ?? {}, null, 2));
                      setBodyText(c.body ?? '');
                      setAssertions(c.assertions ?? []);
                    }}
                    className="min-w-0 flex-1 cursor-pointer text-left"
                  >
                    <div className="truncate font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
                      <span className="mr-1 font-mono text-[10px] text-blue-500">{c.method}</span>
                      {c.name}
                    </div>
                    <div className="truncate font-mono text-[10px] opacity-60">{c.url}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const next = collections.filter((it) => it.id !== c.id);
                      setCollections(next);
                      void persistState(next, environments, history);
                    }}
                    className="cursor-pointer p-1 text-red-500 opacity-70 hover:opacity-100"
                    title="删除"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            ))}

          {leftTab === 'env' && (
            <div className="space-y-2">
              <select
                value={activeEnvId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setActiveEnvId(nextId);
                  const found = environments.find((env) => env.id === nextId);
                  setEnvVarsText(JSON.stringify(found?.vars ?? {}, null, 2));
                  setEnvVarsError(null);
                }}
                className="w-full rounded-lg border px-2 py-1.5 outline-none"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {environments.map((e) => (
                  <option key={e.id} value={e.id}>
                    当前环境：{e.name}
                  </option>
                ))}
              </select>
              {activeEnv && (
                <>
                  <textarea
                    rows={8}
                    value={envVarsText}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setEnvVarsText(raw);
                      try {
                        const parsed = JSON.parse(raw);
                        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                          setEnvVarsError('环境变量必须是 JSON 对象');
                          return;
                        }
                        setEnvVarsError(null);
                        const next = environments.map((env) =>
                          env.id === activeEnv.id
                            ? { ...env, vars: parsed as Record<string, string> }
                            : env,
                        );
                        setEnvironments(next);
                        void persistState(collections, next, history);
                      } catch {
                        setEnvVarsError('JSON 格式暂未闭合（合法后自动保存）');
                      }
                    }}
                    className="w-full rounded-lg border p-2 font-mono text-[11px] outline-none"
                    style={{
                      borderColor: envVarsError ? 'rgb(239 68 68 / 0.6)' : 'var(--mo-border-default)',
                      backgroundColor: 'var(--mo-bg-canvas)',
                      color: 'var(--mo-fg-primary)',
                    }}
                  />
                  {envVarsError && (
                    <div className="text-[10px] text-red-500">{envVarsError}</div>
                  )}
                </>
              )}
              <div className="text-[10px] opacity-70">在 URL / Header / Body 中使用 {'{{KEY}}'} 自动替换。</div>
            </div>
          )}

          {leftTab === 'history' &&
            (history.length === 0 ? (
              <div className="py-6 text-center opacity-60">暂无请求历史。</div>
            ) : (
              history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    setMethod((HTTP_METHODS.includes(h.method as HttpMethod) ? h.method : 'GET') as HttpMethod);
                    setUrl(h.url);
                  }}
                  className="block w-full cursor-pointer rounded-lg border p-2 text-left hover:bg-[var(--mo-bg-hover)]"
                  style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono font-semibold text-blue-500">{h.method}</span>
                    <span className={`rounded px-1 py-0.2 font-mono text-[10px] ${statusColor(h.status)}`}>
                      {h.status} · {h.elapsedMs}ms
                    </span>
                  </div>
                  <div className="truncate font-mono text-[10px] opacity-75">{h.url}</div>
                </button>
              ))
            ))}
        </div>
      </div>
      )}

      {/* Main composer + response */}
      <div
        className={
          fullHeight
            ? 'min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto p-3'
            : 'space-y-3 lg:col-span-9'
        }
      >
        {(error || notice) && (
          <div
            className={`rounded-lg border px-3 py-1.5 text-xs ${
              error
                ? 'border-red-500/30 bg-red-500/10 text-red-600 dark:text-red-300'
                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {error || notice}
          </div>
        )}

        {/* Toolbar */}
        <div
          className="space-y-2 rounded-xl border p-3"
          style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={reqName}
              onChange={(e) => setReqName(e.target.value)}
              placeholder="用例名称"
              className="w-44 rounded-lg border px-2.5 py-1 text-xs outline-none focus:border-[var(--mo-border-focus)]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <span
              className="rounded-md border px-2 py-1 font-mono text-[10.5px]"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
            >
              环境: {activeEnv?.name}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setImportMode(importMode === 'curl' ? null : 'curl')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Code2 className="h-3 w-3" /> 导入 cURL
              </button>
              <button
                type="button"
                onClick={() => setImportMode(importMode === 'openapi' ? null : 'openapi')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Upload className="h-3 w-3" /> 导入 OpenAPI
              </button>
              <button
                type="button"
                onClick={() => void handleSaveCollection()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
              >
                <Save className="h-3 w-3" /> 保存用例
              </button>
            </div>
          </div>

          {importMode && (
            <div className="space-y-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)' }}>
              <textarea
                rows={4}
                value={importInput}
                onChange={(e) => setImportInput(e.target.value)}
                placeholder={
                  importMode === 'curl'
                    ? "粘贴 curl -X POST 'https://...' -H 'Content-Type: application/json' -d '{...}'"
                    : '粘贴 OpenAPI 3.x JSON 文档...'
                }
                className="w-full rounded-md border p-2 font-mono text-[11px] outline-none"
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-surface)',
                  color: 'var(--mo-fg-primary)',
                }}
              />
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setImportMode(null)}
                  className="cursor-pointer rounded-md border px-2.5 py-1 text-[11px]"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportSubmit()}
                  className="cursor-pointer rounded-md px-2.5 py-1 text-[11px] font-medium text-white"
                  style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                >
                  解析导入
                </button>
              </div>
            </div>
          )}

          {/* Method + URL + Send */}
          <div className="flex gap-2">
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value as HttpMethod)}
              className="rounded-lg border px-2.5 py-2 font-mono text-xs font-semibold outline-none"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-primary)',
              }}
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey || !e.shiftKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="https://api.example.com/v1/users 或 {{BASE_URL}}/health"
              className="flex-1 rounded-lg border px-3 py-2 font-mono text-xs outline-none focus:border-[var(--mo-border-focus)]"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-canvas)',
                color: 'var(--mo-fg-primary)',
              }}
            />
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend()}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              style={{ backgroundColor: 'var(--mo-accent-primary)' }}
            >
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              发送
            </button>
          </div>

          {/* Request tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pt-1 text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
            <div className="flex gap-3">
              {(
                [
                  ['params', 'Params'],
                  ['headers', 'Headers'],
                  ['body', 'Body'],
                  ['assertions', `断言 (${assertions.length})`],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setReqTab(id)}
                  className="cursor-pointer border-b-2 pb-1.5 font-medium"
                  style={{
                    borderColor: reqTab === id ? 'var(--mo-accent-primary)' : 'transparent',
                    color: reqTab === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            {(reqTab === 'params' || reqTab === 'headers' || reqTab === 'body') && (
              <button
                type="button"
                data-testid="api-format-request-json"
                onClick={() => {
                  const raw =
                    reqTab === 'params'
                      ? paramsText
                      : reqTab === 'headers'
                        ? headersText
                        : bodyText;
                  if (!raw.trim()) return;
                  try {
                    const formatted = JSON.stringify(JSON.parse(raw), null, 2);
                    if (reqTab === 'params') setParamsText(formatted);
                    else if (reqTab === 'headers') setHeadersText(formatted);
                    else setBodyText(formatted);
                    setError(null);
                  } catch {
                    setError(`当前 ${reqTab.toUpperCase()} 不是合法 JSON，无法格式化`);
                  }
                }}
                className="mb-1 inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--mo-bg-hover)]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                title="一键美化当前 JSON"
              >
                <Code2 className="h-3 w-3" />
                <span>格式化 JSON</span>
              </button>
            )}
          </div>

          {reqTab === 'params' && (
            <textarea
              rows={4}
              value={paramsText}
              onChange={(e) => setParamsText(e.target.value)}
              className="w-full rounded-lg border p-2 font-mono text-[11px] outline-none"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
            />
          )}
          {reqTab === 'headers' && (
            <textarea
              rows={4}
              value={headersText}
              onChange={(e) => setHeadersText(e.target.value)}
              className="w-full rounded-lg border p-2 font-mono text-[11px] outline-none"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
            />
          )}
          {reqTab === 'body' && (
            <textarea
              rows={6}
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
              placeholder='{"query": "..."} 或 JSON 请求体'
              className="w-full rounded-lg border p-2 font-mono text-[11px] outline-none"
              style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
            />
          )}
          {reqTab === 'assertions' && (
            <div className="space-y-1.5 text-[11px]">
              {assertions.map((a, idx) => (
                <div key={idx} className="flex flex-wrap items-center gap-2">
                  <select
                    value={a.kind}
                    onChange={(e) => {
                      const next = [...assertions];
                      next[idx] = { ...a, kind: e.target.value as ApiAssertionSpec['kind'] };
                      setAssertions(next);
                    }}
                    className="rounded-md border px-2 py-1"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                  >
                    <option value="status_equals">状态码等于</option>
                    <option value="max_latency_ms">最大延迟 (ms)</option>
                    <option value="body_contains">响应包含文本</option>
                    <option value="json_path_equals">JSON 路径等于</option>
                  </select>
                  {a.kind === 'json_path_equals' && (
                    <input
                      value={a.target ?? ''}
                      onChange={(e) => {
                        const next = [...assertions];
                        next[idx] = { ...a, target: e.target.value };
                        setAssertions(next);
                      }}
                      placeholder="data.items.0.id"
                      className="w-40 rounded-md border px-2 py-1 font-mono"
                      style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                    />
                  )}
                  <input
                    value={String(a.expected ?? '')}
                    onChange={(e) => {
                      const next = [...assertions];
                      next[idx] = { ...a, expected: e.target.value };
                      setAssertions(next);
                    }}
                    placeholder="期望值"
                    className="w-36 rounded-md border px-2 py-1 font-mono"
                    style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-canvas)', color: 'var(--mo-fg-primary)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setAssertions(assertions.filter((_, i) => i !== idx))}
                    className="cursor-pointer text-red-500"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setAssertions([...assertions, { kind: 'body_contains', expected: '' }])}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 hover:bg-[var(--mo-bg-hover)]"
                style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
              >
                <Plus className="h-3 w-3" /> 添加断言
              </button>
            </div>
          )}
        </div>

        {/* Response pane */}
        {response && (
          <div
            className="space-y-2 rounded-xl border p-3 text-xs"
            style={{ borderColor: 'var(--mo-border-default)', backgroundColor: 'var(--mo-bg-surface)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md px-2 py-0.5 font-mono font-semibold ${statusColor(response.status)}`}>
                  {response.status} {response.statusText}
                </span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                  {response.elapsedMs} ms · {response.sizeBytes} B
                </span>
                {response.assertions.length > 0 && (
                  <span className="font-mono text-[11px]" style={{ color: 'var(--mo-fg-secondary)' }}>
                    断言 {response.assertions.filter((a) => a.passed).length}/{response.assertions.length} 通过
                  </span>
                )}
              </div>
              {onAttachToChat && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedResText.trim() && (
                    <button
                      type="button"
                      data-testid="api-response-selection-ai"
                      onClick={() => {
                        const snippet = selectedResText.trim().slice(0, 6000);
                        const fence = computeSafeCodeFence(snippet);
                        onAttachToChat(
                          `请分析以下接口响应中的选中片段：\n${method} ${url} -> HTTP ${response.status} (${response.elapsedMs}ms)\n\n${fence}json\n${snippet}\n${fence}`,
                        );
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-500"
                    >
                      <Sparkles className="h-3 w-3" /> AI 分析选中响应
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onAttachToChat(
                        `请针对以下 API 生成边界与异常测试用例（空值、越权、并发、超长）：\n${method} ${url}\n状态: ${response.status}\n响应片段:\n${prettyBody.slice(0, 1200)}`,
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2 py-1 text-[11px] hover:bg-[var(--mo-bg-hover)]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-primary)' }}
                  >
                    <Sparkles className="h-3 w-3" /> AI 生成边界测试
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onAttachToChat(
                        `请帮忙定位此接口返回问题并给出修复方案：\n${method} ${url} -> HTTP ${response.status} (${response.elapsedMs}ms)\n响应:\n${prettyBody.slice(0, 1500)}`,
                      )
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-white"
                    style={{ backgroundColor: 'var(--mo-accent-primary)' }}
                  >
                    <Sparkles className="h-3 w-3" /> 交给 AI 定位修复
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b text-[11px]" style={{ borderColor: 'var(--mo-border-default)' }}>
              <div className="flex gap-3">
                {(
                  [
                    ['pretty', '格式化'],
                    ['raw', 'Raw'],
                    ['headers', `Headers (${Object.keys(response.headers).length})`],
                    ['assertions', `断言结果 (${response.assertions.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setResTab(id)}
                    className="cursor-pointer border-b-2 pb-1.5 font-medium"
                    style={{
                      borderColor: resTab === id ? 'var(--mo-accent-primary)' : 'transparent',
                      color: resTab === id ? 'var(--mo-fg-primary)' : 'var(--mo-fg-muted)',
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {(resTab === 'pretty' || resTab === 'raw') && (
                <div className="mb-1 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWrapResLines((v) => !v)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] transition-colors ${
                      wrapResLines ? 'border-[var(--mo-accent-primary)]/50 bg-[var(--mo-accent-primary)]/10 text-[var(--mo-accent-primary)]' : 'hover:bg-[var(--mo-bg-hover)]'
                    }`}
                    style={
                      wrapResLines
                        ? undefined
                        : { borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }
                    }
                    title="切换自动换行"
                  >
                    <WrapText className="h-3 w-3" />
                    <span>换行</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const text = resTab === 'pretty' ? prettyBody : response.body;
                      void navigator.clipboard?.writeText(text).then(() => {
                        setCopiedRes(true);
                        window.setTimeout(() => setCopiedRes(false), 1500);
                      });
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] hover:bg-[var(--mo-bg-hover)]"
                    style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-muted)' }}
                    title="复制响应内容"
                  >
                    {copiedRes ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedRes ? '已复制' : '复制'}</span>
                  </button>
                </div>
              )}
            </div>

            {resTab === 'pretty' && response.isJson && (
              <JsonSyntaxHighlighter
                code={prettyBody}
                wrapLines={wrapResLines}
                onSelectionChange={setSelectedResText}
                className="max-h-[460px]"
              />
            )}

            {((resTab === 'pretty' && !response.isJson) || resTab === 'raw') && (
              <pre
                onMouseUp={() => {
                  const sel = window.getSelection()?.toString() ?? '';
                  setSelectedResText(sel);
                }}
                onKeyUp={() => {
                  const sel = window.getSelection()?.toString() ?? '';
                  setSelectedResText(sel);
                }}
                className={`max-h-[460px] overflow-auto rounded-lg border p-3 font-mono text-[11px] leading-[1.65] ${
                  wrapResLines ? 'whitespace-pre-wrap break-all' : 'whitespace-pre'
                }`}
                style={{
                  borderColor: 'var(--mo-border-default)',
                  backgroundColor: 'var(--mo-bg-canvas)',
                  color: 'var(--mo-fg-primary)',
                }}
              >
                {resTab === 'pretty' ? prettyBody : response.body}
              </pre>
            )}
            {resTab === 'headers' && (
              <div className="max-h-64 space-y-1 overflow-auto font-mono text-[11px]">
                {Object.entries(response.headers).map(([k, v]) => (
                  <div key={k} className="flex gap-2">
                    <span className="shrink-0 font-semibold text-blue-500">{k}:</span>
                    <span className="break-all" style={{ color: 'var(--mo-fg-secondary)' }}>{v}</span>
                  </div>
                ))}
              </div>
            )}
            {resTab === 'assertions' && (
              <div className="space-y-1.5">
                {response.assertions.map((a, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] ${
                      a.passed
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-300'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {a.passed ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                      {a.kind} {a.target ? `(${a.target})` : ''}
                    </span>
                    <span>
                      期望 {JSON.stringify(a.expected)} · 实际 {JSON.stringify(a.actual)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
