import { useCallback, useEffect, useState } from 'react';
import { Bot, FileUp, MessageSquare, Pencil, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useI18n } from '../../i18n';
import { SetupConciergeCard } from '../../components/SetupConciergeCard';
import type { SidebarBotSummary } from '../../components/UnifiedSidebar';
import {
  UiEmptyState,
  UiInput,
  UiModal,
  UiPageHeader,
  UiSelect,
  UiTextarea,
} from '../../components/ui';

interface BotProfile {
  id: string;
  name: string;
  rolePrompt: string | null;
  systemInstructions: string | null;
  defaultHarness: string;
  defaultModel: string | null;
  version: number;
  isCloud: boolean;
  updatedAt: number;
}

interface CompanionTemplate {
  id: string;
  nameZh: string;
  nameEn: string;
  harness: string;
  roleZh: string;
  roleEn: string;
  instructions: string;
}

const COMPANION_TEMPLATES: CompanionTemplate[] = [
  {
    id: 'arch',
    nameZh: '架构顾问',
    nameEn: 'Architecture Advisor',
    harness: 'claude-code',
    roleZh: '专注模块边界、重构演进与性能审计。',
    roleEn: 'Reviews module boundaries, refactors, and performance bottlenecks.',
    instructions: 'Always enforce clean layering, minimize duplication, and validate build/tests before proposing completion.',
  },
  {
    id: 'pr',
    nameZh: 'PR 审查守护者',
    nameEn: 'PR Guardian',
    harness: 'codex',
    roleZh: '逐行把关变更安全性、测试覆盖与发布规范。',
    roleEn: 'Audits diffs for regressions, missing tests, and release readiness.',
    instructions: 'Inspect git diffs carefully for edge cases, security issues, and missing test assertions.',
  },
  {
    id: 'analyst',
    nameZh: '研报与资料分析师',
    nameEn: 'Research Analyst',
    harness: 'pi',
    roleZh: '整理技术方案对比、结构化依据与行动结论。',
    roleEn: 'Synthesizes technical comparisons, trade-offs, and concise decision briefs.',
    instructions: 'Structure findings with clear comparison tables, trade-offs, and actionable recommendations.',
  },
  {
    id: 'proto',
    nameZh: '前端交互设计师',
    nameEn: 'UI Craft Companion',
    harness: 'claude-code',
    roleZh: '擅长现代极简组件化布局与细节像素对齐。',
    roleEn: 'Focuses on minimalist UI craft, component primitives, and accessible layout.',
    instructions: 'Use clean component primitives, semantic theme tokens, and verified contrast across light and dark modes.',
  },
];

const HARNESS_OPTIONS = [
  'codex',
  'claude-code',
  'kimi-code',
  'opencode',
  'gemini-cli',
  'qoder',
  'qwen-code',
  'cursor-agent',
  'codebuddy',
  'iflow',
  'trae',
  'pi',
  'agentscope',
];

export function BotsView({
  onStartCompanionChat,
}: {
  onStartCompanionChat?: (bot: SidebarBotSummary) => void;
}) {
  const { locale } = useI18n();
  const isZh = locale === 'zh-CN';

  const [bots, setBots] = useState<BotProfile[]>([]);
  const [editingBot, setEditingBot] = useState<BotProfile | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const [name, setName] = useState('');
  const [rolePrompt, setRolePrompt] = useState('');
  const [systemInstructions, setSystemInstructions] = useState('');
  const [defaultHarness, setDefaultHarness] = useState('pi');
  const [defaultModel, setDefaultModel] = useState('');
  const [importMd, setImportMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await apiRequest<BotProfile[]>('/api/v1/bots');
      setBots(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load companion profiles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openCreateModal = (tpl?: CompanionTemplate) => {
    setEditingBot(null);
    setName(tpl ? (isZh ? tpl.nameZh : tpl.nameEn) : '');
    setRolePrompt(tpl ? (isZh ? tpl.roleZh : tpl.roleEn) : '');
    setSystemInstructions(tpl ? tpl.instructions : '');
    setDefaultHarness(tpl ? tpl.harness : 'claude-code');
    setDefaultModel('');
    setModalOpen(true);
  };

  const openEditModal = (bot: BotProfile) => {
    setEditingBot(bot);
    setName(bot.name);
    setRolePrompt(bot.rolePrompt ?? '');
    setSystemInstructions(bot.systemInstructions ?? '');
    setDefaultHarness(bot.defaultHarness || 'pi');
    setDefaultModel(bot.defaultModel ?? '');
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    const payload = {
      name: name.trim(),
      rolePrompt: rolePrompt.trim() || null,
      systemInstructions: systemInstructions.trim() || null,
      defaultHarness,
      defaultModel: defaultModel.trim() || null,
      isCloud: false,
    };
    if (editingBot) {
      await apiRequest<BotProfile>(`/api/v1/bots/${editingBot.id}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      await apiRequest<BotProfile>('/api/v1/bots', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }
    setModalOpen(false);
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  const handleDelete = async (id: string) => {
    await apiRequest<void>(`/api/v1/bots/${id}`, { method: 'DELETE' });
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  const handleImportMarkdown = async () => {
    if (!importMd.trim()) return;
    await apiRequest<BotProfile>('/api/v1/bots/import', {
      method: 'POST',
      body: JSON.stringify({ markdown: importMd }),
    });
    setImportMd('');
    setImportOpen(false);
    window.dispatchEvent(new Event('mateone:bots-updated'));
    await refresh();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <UiPageHeader
        icon={<Bot className="h-5 w-5 shrink-0" />}
        title={isZh ? '智能体伙伴' : 'Companions'}
        subtitle={
          isZh
            ? '打造你的专属 AI 搭档角色、系统提示词与默认模型绑定，在左侧栏即可一键唤起。'
            : 'Create reusable AI companion personas with custom instructions, harness, and model defaults.'
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="mo-hover inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium leading-none"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
            >
              <FileUp className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{isZh ? '导入 Markdown' : 'Import MD'}</span>
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mo-hover inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
                color: 'var(--mo-fg-secondary)',
              }}
              aria-label={isZh ? '刷新' : 'Refresh'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-medium leading-none transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--mo-send-bg)',
                color: 'var(--mo-send-fg)',
              }}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="leading-none">{isZh ? '创建伙伴' : 'New Companion'}</span>
            </button>
          </>
        }
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2 text-xs text-red-500">
          {error}
        </div>
      )}

      <SetupConciergeCard
        scope="companions"
        compact
        onCompleted={() => void refresh()}
        onStartCompanion={onStartCompanionChat}
      />

      {bots.length === 0 && !loading ? (
        <UiEmptyState
          icon={<Bot className="h-6 w-6" />}
          title={isZh ? '还没有专属智能体伙伴' : 'Create your first AI Companion'}
          description={
            isZh
              ? '为高频协作角色配置固定人设、默认引擎和专精指令。可从下方模板快速开始：'
              : 'Configure role prompts, harness bindings, and instructions for your recurring collaborators.'
          }
          action={
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isZh ? '创建伙伴' : 'New Companion'}</span>
            </button>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {COMPANION_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => openCreateModal(tpl)}
                className="mo-hover flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-left transition-colors"
                style={{
                  backgroundColor: 'var(--mo-composer-bg)',
                  borderColor: 'var(--mo-border-default)',
                }}
              >
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                  style={{ backgroundColor: 'var(--mo-bg-elevated)', color: 'var(--mo-fg-primary)' }}
                >
                  {(isZh ? tpl.nameZh : tpl.nameEn).slice(0, 1)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold">
                      {isZh ? tpl.nameZh : tpl.nameEn}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 font-mono text-[10px]"
                      style={{ backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-secondary)' }}
                    >
                      {tpl.harness}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-muted)' }}>
                    {isZh ? tpl.roleZh : tpl.roleEn}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </UiEmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {bots.map((bot) => (
            <div
              key={bot.id}
              className="flex flex-col justify-between gap-3 rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--mo-composer-bg)',
                borderColor: 'var(--mo-border-default)',
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--mo-bg-elevated)',
                        color: 'var(--mo-fg-primary)',
                      }}
                    >
                      {bot.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[13px] font-semibold">{bot.name}</span>
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10px]"
                          style={{
                            backgroundColor: 'var(--mo-pill-bg)',
                            color: 'var(--mo-fg-secondary)',
                          }}
                        >
                          v{bot.version}
                        </span>
                      </div>
                      <div className="truncate text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>
                        {bot.defaultHarness}
                        {bot.defaultModel ? ` · ${bot.defaultModel}` : ''}
                      </div>
                    </div>
                  </div>
                </div>

                {bot.rolePrompt && (
                  <p className="mt-3 line-clamp-2 text-xs leading-relaxed" style={{ color: 'var(--mo-fg-secondary)' }}>
                    {bot.rolePrompt}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-1.5 border-t pt-2.5" style={{ borderColor: 'var(--mo-border-default)' }}>
                {onStartCompanionChat && (
                  <button
                    type="button"
                    onClick={() => onStartCompanionChat(bot)}
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium"
                    style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>{isZh ? '对话' : 'Chat'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openEditModal(bot)}
                  className="mo-hover inline-flex h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium"
                  style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
                >
                  <Pencil className="h-3 w-3" />
                  <span>{isZh ? '编辑' : 'Edit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete(bot.id)}
                  className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-red-500 hover:bg-red-500/10"
                  aria-label={`Delete ${bot.name}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create / Edit Companion Modal */}
      <UiModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingBot
            ? `${isZh ? '编辑伙伴' : 'Edit'} ${editingBot.name} (v${editingBot.version})`
            : isZh
              ? '创建智能体伙伴'
              : 'Create Companion'
        }
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!name.trim()}
              onClick={() => void handleSave()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              <Save className="h-3.5 w-3.5" />
              <span>{editingBot ? (isZh ? '保存新版本' : 'Save New Version') : isZh ? '创建伙伴' : 'Create Companion'}</span>
            </button>
          </>
        }
      >
        <div className="space-y-3.5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '伙伴名称' : 'Companion Name'}
              </span>
              <UiInput
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isZh ? '例如：架构顾问' : 'Companion Name'}
              />
            </label>
            <label className="space-y-1">
              <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
                {isZh ? '默认引擎' : 'Default Harness'}
              </span>
              <UiSelect
                variant="field"
                ariaLabel="Default Harness"
                value={defaultHarness}
                onChange={setDefaultHarness}
                options={HARNESS_OPTIONS.map((h) => ({ value: h, label: h }))}
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '默认模型（可选）' : 'Default Model (optional)'}
            </span>
            <UiInput
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              placeholder="e.g. gpt-5.4 or claude-sonnet-4-6"
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '定位简介' : 'Role Summary'}
            </span>
            <UiInput
              value={rolePrompt}
              onChange={(e) => setRolePrompt(e.target.value)}
              placeholder={isZh ? '一句话描述擅长领域...' : 'Role Summary'}
            />
          </label>
          <label className="block space-y-1">
            <span className="font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
              {isZh ? '系统指令 (System Instructions)' : 'System Instructions'}
            </span>
            <UiTextarea
              rows={5}
              value={systemInstructions}
              onChange={(e) => setSystemInstructions(e.target.value)}
              placeholder="System Instructions..."
            />
          </label>
        </div>
      </UiModal>

      {/* Markdown Import Modal */}
      <UiModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title={isZh ? '从 Markdown 导入伙伴档案' : 'Import Companion from Markdown'}
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="mo-hover h-8 cursor-pointer rounded-full border px-3.5 text-xs font-medium"
              style={{ borderColor: 'var(--mo-border-default)', color: 'var(--mo-fg-secondary)' }}
            >
              {isZh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              disabled={!importMd.trim()}
              onClick={() => void handleImportMarkdown()}
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-medium disabled:opacity-45"
              style={{ backgroundColor: 'var(--mo-send-bg)', color: 'var(--mo-send-fg)' }}
            >
              {isZh ? '确认导入' : 'Import Companion'}
            </button>
          </>
        }
      >
        <UiTextarea
          rows={7}
          value={importMd}
          onChange={(e) => setImportMd(e.target.value)}
          placeholder={'---\nname: Release Guardian\nharness: claude-code\nmodel: claude-sonnet-4-6\n---\nEnforce changelog and test checks.'}
          className="font-mono"
        />
      </UiModal>
    </div>
  );
}
