import { useState } from 'react';
import { Bell, BellRing, Volume2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import { UiButton } from '../../components/ui';
import {
  dispatchDesktopAlert,
  getNotificationPermission,
  readNotificationPreferences,
  requestNotificationPermission,
  writeNotificationPreferences,
  type NotificationPermissionState,
  type NotificationPreferences,
} from '../../lib/notifications';

export function SettingsNotificationsSection() {
  const { t } = useI18n();
  const [prefs, setPrefs] = useState<NotificationPreferences>(() =>
    readNotificationPreferences(),
  );
  const [permission, setPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermission(),
  );
  const [testNotice, setTestNotice] = useState<string | null>(null);

  const updatePref = <K extends keyof NotificationPreferences>(
    key: K,
    value: NotificationPreferences[K],
  ) => {
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    writeNotificationPreferences(next);
  };

  const handleRequestPermission = async () => {
    const next = await requestNotificationPermission();
    setPermission(next);
  };

  const handleSendTest = () => {
    const delivered = dispatchDesktopAlert({
      kind: 'test',
      title: t('notifications.testTitle'),
      body: t('notifications.testBody'),
    });
    setTestNotice(
      delivered ? t('settings.notifications.testSent') : t('settings.notifications.testChimeOnly'),
    );
    window.setTimeout(() => setTestNotice(null), 3000);
  };

  const permissionLabel =
    permission === 'granted'
      ? t('settings.notifications.permGranted')
      : permission === 'denied'
        ? t('settings.notifications.permDenied')
        : permission === 'unsupported'
          ? t('settings.notifications.permUnsupported')
          : t('settings.notifications.permDefault');

  return (
    <section
      data-testid="settings-notifications-section"
      className="space-y-4 rounded-xl border p-5"
      style={{
        backgroundColor: 'var(--mo-bg-surface)',
        borderColor: 'var(--mo-border-default)',
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4" style={{ color: 'var(--mo-fg-secondary)' }} />
          <div>
            <h2 className="text-sm font-medium">{t('settings.notifications.title')}</h2>
            <p className="text-xs" style={{ color: 'var(--mo-fg-muted)' }}>
              {t('settings.notifications.desc')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className="rounded-full border px-2 py-0.5 text-[11px]"
            style={{
              borderColor: 'var(--mo-border-default)',
              color: permission === 'granted' ? '#22c55e' : 'var(--mo-fg-muted)',
            }}
          >
            {permissionLabel}
          </span>
          {permission === 'default' && (
            <UiButton variant="secondary" size="sm" onClick={() => void handleRequestPermission()}>
              <BellRing className="h-3.5 w-3.5" />
              <span>{t('settings.notifications.requestBtn')}</span>
            </UiButton>
          )}
          <UiButton
            variant="secondary"
            size="sm"
            data-testid="settings-notifications-test-btn"
            onClick={handleSendTest}
          >
            <Volume2 className="h-3.5 w-3.5" />
            <span>{t('settings.notifications.testBtn')}</span>
          </UiButton>
        </div>
      </div>

      {testNotice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-500">
          {testNotice}
        </div>
      )}

      <div className="grid gap-2.5 text-xs sm:grid-cols-2">
        {(
          [
            ['enabled', t('settings.notifications.enabled')],
            ['onSessionComplete', t('settings.notifications.onComplete')],
            ['onPermissionNeeded', t('settings.notifications.onPermission')],
            ['onTurnError', t('settings.notifications.onError')],
            ['onlyWhenBackgrounded', t('settings.notifications.onlyBackground')],
            ['soundEnabled', t('settings.notifications.soundEnabled')],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-canvas)',
            }}
          >
            <input
              type="checkbox"
              checked={prefs[key]}
              onChange={(e) => updatePref(key, e.target.checked)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </section>
  );
}
