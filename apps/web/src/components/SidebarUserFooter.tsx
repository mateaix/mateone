import { useEffect, useRef, useState } from 'react';
import { Activity, Cpu, LogIn, Settings } from 'lucide-react';
import { useI18n } from '../i18n';
import type { ExecutionMode } from '../lib/connection';
import type { NavSection } from '../lib/router';
import {
  openDeviceStatusModal,
  useDeviceStatusSummary,
} from '../features/devices/status/deviceStatusStore';

interface SidebarUserFooterProps {
  avatarInitial: string;
  displayName: string;
  connMode: ExecutionMode;
  profileDeviceCount: number;
  walletBalanceMicros: number | null;
  walletPlanTier: string;
  onNavigate: (section: NavSection) => void;
}

export function SidebarUserFooter({
  avatarInitial,
  displayName,
  connMode,
  profileDeviceCount,
  walletBalanceMicros,
  walletPlanTier,
  onNavigate,
}: SidebarUserFooterProps) {
  const { t } = useI18n();
  const summary = useDeviceStatusSummary();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const onlineCount = summary.onlinePeersCount;
  const hasActive = summary.activeTerminalCount > 0 || summary.activeControllers.length > 0;
  const dotColor = !summary.loading && !summary.runtimeOnline
    ? 'var(--mo-tone-danger-icon)'
    : hasActive
      ? 'var(--mo-tone-warning-icon)'
      : onlineCount > 0 || summary.gatewayRunning
        ? 'var(--mo-tone-success-icon)'
        : 'var(--mo-fg-muted)';

  const pillTooltip = hasActive
    ? summary.activeControllers.length > 0
      ? t('statusDevices.activeControlTooltip', { names: summary.activeControllers.join(', ') })
      : t('statusDevices.activeTerminalTooltip', { count: summary.activeTerminalCount })
    : !summary.loading && !summary.runtimeOnline
      ? t('statusDevices.pillTooltipOffline')
      : onlineCount > 0
        ? t('statusDevices.pillTooltipOnline', { count: onlineCount })
        : t('statusDevices.pillTooltipNone');

  const countBadgeStyle = !summary.loading && !summary.runtimeOnline
    ? { backgroundColor: 'var(--mo-tone-warning-bg)', color: 'var(--mo-tone-warning-fg)' }
    : hasActive
      ? { backgroundColor: 'var(--mo-tone-warning-bg)', color: 'var(--mo-tone-warning-fg)' }
      : onlineCount > 0
        ? { backgroundColor: 'var(--mo-tone-success-bg)', color: 'var(--mo-tone-success-fg)' }
        : { backgroundColor: 'var(--mo-pill-bg)', color: 'var(--mo-fg-muted)' };

  const deviceCountHint = Math.max(profileDeviceCount, summary.totalPeersCount);

  return (
    <div className="relative shrink-0 p-2.5" ref={menuRef}>
      {/* Upward User Popover Menu matching screenshot layout */}
      {menuOpen && (
        <div
          role="menu"
          data-testid="sidebar-user-menu"
          className="mo-popover-panel absolute bottom-full left-2.5 right-2.5 z-50 mb-1.5 rounded-2xl p-1.5 shadow-xl"
        >
          {connMode === 'local' && (
            <>
              <button
                type="button"
                role="menuitem"
                data-testid="sidebar-menu-sign-in"
                onClick={() => {
                  setMenuOpen(false);
                  onNavigate('settings');
                }}
                className="mo-hover flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition-colors"
                style={{ color: 'var(--mo-fg-primary)' }}
              >
                <LogIn className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
                <span className="truncate">{t('statusDevices.menuSignIn')}</span>
              </button>
              <div className="my-1 border-t" style={{ borderColor: 'var(--mo-border-default)' }} />
            </>
          )}
          <button
            type="button"
            role="menuitem"
            data-testid="sidebar-menu-device-status"
            onClick={() => {
              setMenuOpen(false);
              openDeviceStatusModal({ tab: 'this-device' });
            }}
            className="mo-hover flex h-9 w-full cursor-pointer items-center justify-between gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition-colors"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            <span className="flex min-w-0 items-center gap-2.5">
              <Activity className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
              <span className="truncate">{t('statusDevices.menuLabel')}</span>
            </span>
            <span
              className="inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums"
              style={countBadgeStyle}
            >
              {onlineCount}
            </span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-testid="sidebar-menu-settings"
            onClick={() => {
              setMenuOpen(false);
              onNavigate('settings');
            }}
            className="mo-hover mt-0.5 flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-xl px-2.5 text-left text-[13px] font-medium transition-colors"
            style={{ color: 'var(--mo-fg-primary)' }}
          >
            <Settings className="h-4 w-4 shrink-0" style={{ color: 'var(--mo-fg-secondary)' }} />
            <span className="truncate">{t('statusDevices.menuSettings')}</span>
          </button>
        </div>
      )}

      {/* Bottom User Card */}
      <div
        className="flex items-center justify-between gap-1.5 rounded-2xl border px-2 py-2 shadow-2xs"
        style={{
          backgroundColor: 'var(--mo-composer-bg)',
          borderColor: 'var(--mo-border-default)',
        }}
      >
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          aria-label={t('statusDevices.openMenuAria')}
          data-testid="sidebar-user-card-trigger"
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
            style={{
              backgroundColor: 'var(--mo-bg-elevated)',
              color: 'var(--mo-fg-primary)',
            }}
          >
            {avatarInitial}
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-xs font-medium" style={{ color: 'var(--mo-fg-primary)' }}>
              {displayName}
            </div>
            <div className="truncate text-[10px]" style={{ color: 'var(--mo-fg-muted)' }}>
              {connMode === 'local'
                ? t('sidebar.modeLocalOnly')
                : connMode === 'backend'
                  ? t('sidebar.modeRemoteBackend')
                  : t('sidebar.modeHybrid')}{' '}
              · {t('auth.deviceCount', { count: deviceCountHint })}
            </div>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          {walletBalanceMicros !== null && !(connMode === 'local' && walletBalanceMicros <= 0) && (
            <button
              type="button"
              onClick={() => onNavigate('models')}
              className="mo-hover inline-flex h-6 cursor-pointer items-center gap-1 rounded-full border px-1.5 text-[10px] font-medium tabular-nums"
              style={{
                borderColor: 'var(--mo-border-default)',
                backgroundColor: 'var(--mo-bg-surface)',
                color: 'var(--mo-fg-secondary)',
              }}
              title={t('sidebar.cloudCreditsTooltip', { tier: walletPlanTier.toUpperCase() })}
            >
              <span>${(walletBalanceMicros / 1_000_000).toFixed(2)}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="sidebar-device-status-pill"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen(false);
              openDeviceStatusModal({ tab: 'this-device' });
            }}
            className="mo-hover inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-full border px-2 text-[11px] font-medium tabular-nums"
            style={{
              borderColor: 'var(--mo-border-default)',
              backgroundColor: 'var(--mo-bg-surface)',
              color: 'var(--mo-fg-secondary)',
            }}
            title={pillTooltip}
            aria-label={pillTooltip}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${hasActive ? 'animate-pulse' : ''}`}
              style={{ backgroundColor: dotColor }}
              aria-hidden="true"
            />
            <span>{onlineCount}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('models')}
            className="mo-hover inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-lg"
            style={{ color: 'var(--mo-fg-muted)' }}
            title={t('nav.models')}
            aria-label={t('nav.models')}
          >
            <Cpu className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
