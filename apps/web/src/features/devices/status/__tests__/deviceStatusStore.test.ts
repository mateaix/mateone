import { describe, expect, it, beforeEach } from 'vitest';
import type { SshHostAsset } from '../../../ssh/sshTypes';
import type { PairedPeerView } from '../../remoteAccessApi';
import {
  buildUnifiedDeviceItems,
  closeDeviceStatusModal,
  diffNewPeerArrivals,
  filterUnifiedDeviceItems,
  groupUnifiedDeviceItems,
  openDeviceStatusModal,
  selectDeviceStatusTab,
  setDeviceStatusPane,
} from '../deviceStatusStore';

describe('deviceStatusStore pure aggregation, priority grouping & arrivals', () => {
  const samplePeers: PairedPeerView[] = [
    {
      peerId: 'p-online',
      deviceName: 'iPhone 16 Pro',
      platform: 'iOS',
      remoteIp: '192.168.1.42',
      transport: 'lan',
      createdAtMs: 1_700_000_000_000,
      lastSeenAtMs: 1_700_000_100_000,
      online: true,
      revoked: false,
      sshKeyInstalled: false,
      activity: 'idle',
    },
    {
      peerId: 'p-active',
      deviceName: 'MBP Controller',
      platform: 'macOS',
      remoteIp: '192.168.1.45',
      transport: 'lan',
      createdAtMs: 1_700_000_000_000,
      lastSeenAtMs: 1_700_000_105_000,
      online: true,
      revoked: false,
      sshKeyInstalled: false,
      activity: 'executing',
    },
    {
      peerId: 'p-offline',
      deviceName: 'Office Mac mini',
      platform: 'macOS',
      remoteIp: '100.64.0.9',
      transport: 'relay',
      createdAtMs: 1_700_000_000_000,
      lastSeenAtMs: 1_700_000_050_000,
      online: false,
      revoked: false,
      sshKeyInstalled: true,
    },
    {
      peerId: 'p-revoked',
      deviceName: 'Old Tablet',
      platform: 'Android',
      remoteIp: '192.168.1.99',
      transport: 'lan',
      createdAtMs: 1_700_000_000_000,
      lastSeenAtMs: 1_700_000_010_000,
      online: true,
      revoked: true,
      sshKeyInstalled: false,
    },
  ];

  const sampleSsh: SshHostAsset[] = [
    {
      id: 'ssh-1',
      name: 'prod-web-01',
      group: 'production',
      tags: ['web'],
      hostname: '10.0.0.10',
      port: 22,
      username: 'deploy',
      authMethod: 'private-key',
      hasPasswordSecret: false,
      hasPrivateKeySecret: false,
      hasPassphraseSecret: false,
      portForwards: [],
      keepaliveSecs: 30,
      connectTimeoutSecs: 10,
      strictHostKey: true,
      envVars: {},
      notes: '',
      status: 'connected',
      createdAtMs: 1,
      updatedAtMs: 1,
    },
  ];

  beforeEach(() => {
    closeDeviceStatusModal();
  });

  it('deduplicates peers and excludes self account device', () => {
    const items = buildUnifiedDeviceItems({
      peers: [...samplePeers, samplePeers[0]],
      accountDevices: [
        {
          id: 'dev_self',
          deviceName: 'Home-Mac',
          platform: 'macos',
          appVersion: '0.3.4-SNAPSHOT',
          remoteControlEnabled: true,
          remoteDesktopEnabled: true,
          online: true,
          effectiveOnline: true,
        },
        {
          id: 'dev_other',
          deviceName: 'Workstation-Linux',
          platform: 'linux',
          appVersion: '0.3.4-SNAPSHOT',
          remoteControlEnabled: true,
          remoteDesktopEnabled: false,
          online: true,
          effectiveOnline: false,
        },
      ],
      selfDeviceId: 'dev_self',
      selfDeviceName: 'Home-Mac',
      sshHosts: sampleSsh,
      androidDevices: [{ serial: 'EMULATOR-5554', state: 'device', model: 'Pixel 9' }],
      clouds: [{ id: 'c-1', name: 'Cloud Box', region: 'ap-east', spec: '4C8G', status: 'running', endpointUrl: null }],
    });

    expect(items.find((i) => i.key === 'account:dev_self')).toBeUndefined();
    const otherAcc = items.find((i) => i.key === 'account:dev_other');
    expect(otherAcc?.online).toBe(false);
    expect(items.find((i) => i.key === 'peer:p-revoked')?.online).toBe(false);
    expect(items.find((i) => i.key === 'peer:p-active')?.active).toBe(true);
  });

  it('groups items by priority: attention -> active -> online -> infra -> offline', () => {
    const items = buildUnifiedDeviceItems({
      peers: samplePeers,
      sshHosts: sampleSsh,
      androidDevices: [{ serial: 'EMU-1', state: 'unauthorized', model: 'Phone X' }],
      clouds: [{ id: 'c-1', name: 'Dev Cloud', region: 'us-west', spec: '2C4G', status: 'stopped', endpointUrl: null }],
    });

    const grouped = groupUnifiedDeviceItems(items);
    expect(grouped.attention.map((i) => i.key)).toEqual(['peer:p-revoked', 'android:EMU-1']);
    expect(grouped.active.map((i) => i.key)).toEqual(['peer:p-active']);
    expect(grouped.online.map((i) => i.key)).toEqual(['peer:p-online']);
    expect(grouped.sshHosts.map((i) => i.key)).toEqual(['ssh:ssh-1']);
    expect(grouped.clouds.map((i) => i.key)).toEqual(['cloud:c-1']);
    expect(grouped.offline.map((i) => i.key)).toEqual(['peer:p-offline']);
  });

  it('filters case-insensitively across name, subtitle, and badge', () => {
    const items = buildUnifiedDeviceItems({ peers: samplePeers, sshHosts: sampleSsh });
    expect(filterUnifiedDeviceItems(items, 'iphone').map((i) => i.key)).toEqual(['peer:p-online']);
    expect(filterUnifiedDeviceItems(items, '10.0.0.10').map((i) => i.key)).toEqual(['ssh:ssh-1']);
    expect(filterUnifiedDeviceItems(items, 'executing').map((i) => i.key)).toEqual(['peer:p-active']);
    expect(filterUnifiedDeviceItems(items, 'revoked').map((i) => i.key)).toEqual(['peer:p-revoked']);
  });

  it('detects only newly arrived non-revoked online peers', () => {
    const seen = new Set<string>(['p-online']);
    const arrivals = diffNewPeerArrivals(samplePeers, seen);
    expect(arrivals.map((p) => p.peerId)).toEqual(['p-active']);
  });

  it('handles modal state transitions without throwing', () => {
    expect(() => {
      openDeviceStatusModal({ tab: 'this-device' });
      selectDeviceStatusTab('network');
      setDeviceStatusPane('list');
      selectDeviceStatusTab('device', 'peer:p-online');
      closeDeviceStatusModal();
    }).not.toThrow();
  });
});
