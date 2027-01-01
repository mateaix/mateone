import { useCallback, useEffect, useState } from 'react';
import { Bell, Bug, CheckCheck, RefreshCw, Send } from 'lucide-react';
import {
  isCloudBackendConnected,
  listCloudNotifications,
  listMyDiagnosticReports,
  markAllNotificationsRead,
  sendCloudNotification,
  submitDiagnosticReport,
  type CloudNotificationView,
  type DiagnosticReportView,
} from '../../lib/cloudControlPlaneApi';
import { UiButton, UiInput, UiSelect } from '../../components/ui';

export function SettingsCloudInboxAndFeedbackSection() {
  const [notifications, setNotifications] = useState<CloudNotificationView[]>([]);
  const [reports, setReports] = useState<DiagnosticReportView[]>([]);
  const [category, setCategory] = useState<'bug' | 'feature' | 'crash' | 'billing' | 'performance'>('bug');
  const [severity, setSeverity] = useState<'low' | 'medium' | 'high' | 'critical'>('medium');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const connected = isCloudBackendConnected();

  const loadAll = useCallback(async () => {
    if (!connected) return;
    setBusy(true);
    try {
      const [n, r] = await Promise.all([listCloudNotifications(10), listMyDiagnosticReports(10)]);
      setNotifications(n);
      setReports(r);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Failed to load cloud inbox/feedback');
    } finally {
      setBusy(false);
    }
  }, [connected]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!connected) {
    return null;
  }

  const handleTestNotify = async () => {
    setBusy(true);
    try {
      await sendCloudNotification({
        category: 'system',
        title: 'MateOne Cloud 测试通知',
        body: '来自桌面端设置页的实时云端通知链路验证。',
      });
      setNotice('已发送测试云端通知');
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Notification send failed');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitReport = async () => {
    if (!title.trim() || !description.trim()) return;
    setBusy(true);
    try {
      const rep = await submitDiagnosticReport({
        category,
        severity,
        appVersion: '0.3.4-SNAPSHOT',
        platform: 'macos',
        title: title.trim(),
        description: description.trim(),
      });
      setTitle('');
      setDescription('');
      setNotice(`已提交诊断工单 ${rep.id} (${rep.status})`);
      await loadAll();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : 'Report submit failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      data-testid="settings-cloud-inbox-feedback"
      className="space-y-4 rounded-2xl border p-5"
      style={{
        backgroundColor: 'var(--mo-composer-bg)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4" style={{ color: 'var(--mo-accent-primary)' }} />
          <h2 className="text-sm font-semibold" style={{ color: 'var(--mo-fg-primary)' }}>
            云端通知收件箱与诊断反馈
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void handleTestNotify()}>
            <Send className="h-3 w-3" />
            <span>发送测试通知</span>
          </UiButton>
          <UiButton
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void markAllNotificationsRead().then(loadAll)}
          >
            <CheckCheck className="h-3 w-3" />
            <span>全部已读</span>
          </UiButton>
          <UiButton variant="secondary" size="sm" disabled={busy} onClick={() => void loadAll()}>
            <RefreshCw className={`h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
          </UiButton>
        </div>
      </div>

      {notice && (
        <div
          className="rounded-lg border px-3 py-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--mo-bg-surface)',
            borderColor: 'var(--mo-border-default)',
            color: 'var(--mo-fg-secondary)',
          }}
        >
          {notice}
        </div>
      )}

      {notifications.length > 0 && (
        <div className="space-y-1.5">
          {notifications.slice(0, 5).map((n) => (
            <div
              key={n.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--mo-bg-surface)',
                borderColor: 'var(--mo-border-default)',
                opacity: n.readFlag ? 0.72 : 1,
              }}
            >
              <div className="min-w-0">
                <span className="font-medium" style={{ color: 'var(--mo-fg-primary)' }}>{n.title}</span>
                <span className="ml-2 text-[11px]" style={{ color: 'var(--mo-fg-muted)' }}>{n.body}</span>
              </div>
              <span className="rounded px-1.5 py-0.5 font-mono text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
                {n.category}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--mo-border-default)' }}>
        <div className="flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--mo-fg-secondary)' }}>
          <Bug className="h-3.5 w-3.5" />
          <span>提交问题反馈 / 诊断工单</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-[130px_110px_1fr]">
          <UiSelect
            value={category}
            onChange={(v) => setCategory(v as 'bug' | 'feature' | 'crash' | 'billing' | 'performance')}
            options={[
              { value: 'bug', label: 'bug' },
              { value: 'feature', label: 'feature' },
              { value: 'crash', label: 'crash' },
              { value: 'billing', label: 'billing' },
              { value: 'performance', label: 'performance' },
            ]}
          />
          <UiSelect
            value={severity}
            onChange={(v) => setSeverity(v as 'low' | 'medium' | 'high' | 'critical')}
            options={[
              { value: 'low', label: 'low' },
              { value: 'medium', label: 'medium' },
              { value: 'high', label: 'high' },
              { value: 'critical', label: 'critical' },
            ]}
          />
          <UiInput value={title} onChange={(e) => setTitle(e.target.value)} placeholder="问题标题" className="text-xs" />
        </div>
        <div className="flex gap-2">
          <UiInput value={description} onChange={(e) => setDescription(e.target.value)} placeholder="简要描述复现步骤或诊断信息..." className="text-xs" />
          <UiButton variant="primary" size="sm" disabled={!title.trim() || !description.trim() || busy} onClick={() => void handleSubmitReport()}>
            提交
          </UiButton>
        </div>
        {reports.slice(0, 4).map((r) => (
          <div
            key={r.id}
            className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[11px]"
            style={{ backgroundColor: 'var(--mo-bg-surface)', borderColor: 'var(--mo-border-default)' }}
          >
            <span className="truncate" style={{ color: 'var(--mo-fg-primary)' }}>
              [{r.category}/{r.severity}] {r.title}
            </span>
            <span className="rounded px-1.5 py-0.5 font-mono text-[10px]" style={{ backgroundColor: 'var(--mo-pill-bg)' }}>
              {r.status}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
