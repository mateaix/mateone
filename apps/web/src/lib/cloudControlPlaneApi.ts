import { apiRequest, getStoredToken } from './api';
import { shouldUseLocalWorkspaceStore } from './localWorkspaceStore';

export function isCloudBackendConnected(): boolean {
  return !shouldUseLocalWorkspaceStore() && Boolean(getStoredToken());
}

export function makeIdempotencyKey(prefix = 'ui'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}${Math.random().toString(16).slice(2, 14)}`;
  return `${prefix}-${rand.slice(0, 20)}`;
}

// ---------- Phase 1: Feature Flags & Client Releases ----------
export interface CloudFeatureFlagView {
  flagKey: string;
  enabled: boolean;
  rolloutPercent: number;
  targetRegion?: string | null;
  targetTenantIds?: string | null;
  minClientVersion?: string | null;
  payloadJson?: string | null;
  description?: string | null;
  updatedBy?: string | null;
  updatedAt: number;
}

export interface ClientReleaseView {
  id: string;
  version: string;
  channel: string;
  targetOs: string;
  targetArch: string;
  downloadUrl: string;
  signature: string;
  sha256?: string | null;
  releaseNotes?: string | null;
  minSupportedVersion?: string | null;
  mandatory: boolean;
  rolloutPercent: number;
  published: boolean;
  publishedAt: number;
  createdAt: number;
}

export const listFeatureFlags = () =>
  apiRequest<CloudFeatureFlagView[]>('/api/v1/admin/feature-flags');

export const upsertFeatureFlag = (
  flagKey: string,
  payload: {
    enabled: boolean;
    rolloutPercent: number;
    targetRegion?: string | null;
    targetTenantIds?: string | null;
    minClientVersion?: string | null;
    description?: string | null;
  },
) =>
  apiRequest<CloudFeatureFlagView>(
    `/api/v1/admin/feature-flags/${encodeURIComponent(flagKey.trim())}`,
    { method: 'PUT', body: JSON.stringify(payload) },
  );

export const deleteFeatureFlag = (flagKey: string) =>
  apiRequest<void>(`/api/v1/admin/feature-flags/${encodeURIComponent(flagKey)}`, {
    method: 'DELETE',
  });

export const listClientReleases = (channel?: string) =>
  apiRequest<ClientReleaseView[]>(
    channel ? `/api/v1/admin/releases?channel=${encodeURIComponent(channel)}` : '/api/v1/admin/releases',
  );

export const publishClientRelease = (payload: {
  id?: string;
  version: string;
  channel?: string;
  targetOs: string;
  targetArch: string;
  downloadUrl: string;
  signature: string;
  releaseNotes?: string;
  mandatory?: boolean;
  rolloutPercent?: number;
  published?: boolean;
}) =>
  apiRequest<ClientReleaseView>('/api/v1/admin/releases', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const deleteClientRelease = (id: string) =>
  apiRequest<void>(`/api/v1/admin/releases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

// ---------- Phase 2: Billing Commerce & Cloud Notifications ----------
export interface BillingCatalogView {
  topupOffers: Array<{ offerCode: string; label: string; amountUsdMicros: number; currency: string }>;
  subscriptionPlans: Array<{
    planCode: string;
    planTier: string;
    label: string;
    priceUsdMicros: number;
    monthlyGrantUsdMicros: number;
    billingCycle: string;
  }>;
  giftCardFaces: Array<{ faceCode: string; label: string }>;
}

export interface BillingOrderView {
  id: string;
  orderType: string;
  offerCode: string;
  amountUsdMicros: number;
  currency: string;
  status: string;
  paymentProvider: string;
  checkoutUrl?: string | null;
  createdAt: number;
}

export interface CloudNotificationView {
  id: string;
  category: string;
  title: string;
  body: string;
  readFlag: boolean;
  pushedCount: number;
  createdAt: number;
}

export const getBillingCatalog = () =>
  apiRequest<BillingCatalogView>('/api/v1/billing/catalog');

export const listBillingOrders = (limit = 20) =>
  apiRequest<BillingOrderView[]>(`/api/v1/billing/orders?limit=${limit}`);

export const createTopupOrder = (offerCode: string, paymentProvider = 'stripe') =>
  apiRequest<BillingOrderView>('/api/v1/billing/orders/topup', {
    method: 'POST',
    headers: { 'Idempotency-Key': makeIdempotencyKey('topup') },
    body: JSON.stringify({ offerCode, paymentProvider }),
  });

export const createSubscriptionOrder = (planCode: string, paymentProvider = 'stripe') =>
  apiRequest<BillingOrderView>('/api/v1/billing/subscriptions', {
    method: 'POST',
    headers: { 'Idempotency-Key': makeIdempotencyKey('sub') },
    body: JSON.stringify({ planCode, paymentProvider }),
  });

export const cancelBillingOrder = (orderId: string) =>
  apiRequest<BillingOrderView>(`/api/v1/billing/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
  });

export const createTaxInvoice = (payload: {
  orderId: string;
  invoiceType: string;
  title: string;
  taxId?: string;
}) =>
  apiRequest<{ id: string; status: string }>('/api/v1/billing/tax-invoices', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const createRefundRequest = (orderId: string, reason: string) =>
  apiRequest<{ id: string; status: string }>('/api/v1/billing/refund-requests', {
    method: 'POST',
    body: JSON.stringify({ orderId, reason }),
  });

export const previewGiftCard = (code: string) =>
  apiRequest<{ codeMasked: string; amountUsdMicros: number; status: string }>(
    '/api/v1/billing/gift-cards/preview',
    { method: 'POST', body: JSON.stringify({ code }) },
  );

export const redeemGiftCard = (code: string) =>
  apiRequest<{ creditedUsdMicros: number; balanceAfterMicros: number }>(
    '/api/v1/billing/gift-cards/redeem',
    { method: 'POST', body: JSON.stringify({ code }) },
  );

export const issueGiftCardAdmin = (payload: {
  faceCode: string;
  amountUsdMicros: number;
  senderName?: string;
  message?: string;
  expiresInDays?: number;
}) =>
  apiRequest<{ id: string; code: string; amountUsdMicros: number }>(
    '/api/v1/billing/admin/gift-cards',
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const listCloudNotifications = (limit = 20) =>
  apiRequest<CloudNotificationView[]>(`/api/v1/notifications?limit=${limit}`);

export const sendCloudNotification = (payload: {
  category: string;
  title: string;
  body: string;
}) =>
  apiRequest<CloudNotificationView>('/api/v1/notifications/send', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const markAllNotificationsRead = () =>
  apiRequest<number>('/api/v1/notifications/read-all', { method: 'POST' });

// ---------- Phase 3: Three-Way Sharing, Bot Device Binding & Official IM Routing ----------
export interface ShareGrantView {
  id: string;
  grantType: string;
  resourceId: string;
  resourceName?: string | null;
  invitePreview?: string | null;
  granteeAccountId?: string | null;
  guestAllowed: boolean;
  permissions: string[];
  quotaLimitUsdMicros: number;
  quotaUsedUsdMicros: number;
  maxUses: number;
  usedCount: number;
  status: string;
  expiresAt?: number | null;
  createdAt: number;
}

export interface BotDeviceBindingView {
  botId: string;
  ownerAccountId: string;
  deviceId: string;
  migrationEpoch: number;
  previousDeviceId?: string | null;
  status: string;
  updatedAt: number;
}

export interface ImIdentityLinkView {
  id: string;
  platform: string;
  externalUserId: string;
  externalDisplayName?: string | null;
  preferredDeviceId?: string | null;
  enabled: boolean;
  updatedAt: number;
}

export interface ImChatPolicyView {
  id: string;
  platform: string;
  externalChatId: string;
  chatType: string;
  triggerMode: string;
  allowedSenderIds?: string | null;
  allowLegacyMembers: boolean;
  topicModeEnabled: boolean;
  botId?: string | null;
  enabled: boolean;
  updatedAt: number;
}

export interface ImCloudDispatchView {
  id: string;
  platform: string;
  externalChatId: string;
  externalMessageId: string;
  externalSenderId: string;
  targetDeviceId?: string | null;
  deviceCommandId?: string | null;
  dispatchType: string;
  status: string;
  promptPreview?: string | null;
  detail?: string | null;
  createdAt: number;
}

export const createShareGrant = (payload: {
  grantType: 'device_share' | 'provider_share' | 'shared_task';
  resourceId: string;
  resourceName?: string;
  permissions: string[];
  guestAllowed: boolean;
  quotaLimitUsdMicros?: number;
  maxUses?: number;
}) =>
  apiRequest<{ grant: ShareGrantView; inviteToken: string; joinUrl: string }>(
    '/api/v1/sharing/grants',
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const listOwnedShareGrants = () =>
  apiRequest<ShareGrantView[]>('/api/v1/sharing/grants/owned');

export const listReceivedShareGrants = () =>
  apiRequest<ShareGrantView[]>('/api/v1/sharing/grants/received');

export const revokeShareGrant = (id: string) =>
  apiRequest<ShareGrantView>(`/api/v1/sharing/grants/${encodeURIComponent(id)}/revoke`, {
    method: 'POST',
  });

export const listBotDeviceBindings = () =>
  apiRequest<BotDeviceBindingView[]>('/api/v1/bots/device-bindings');

export const bindBotDevice = (
  botId: string,
  payload: { deviceId: string; migrationEpoch?: number },
) =>
  apiRequest<{ binding: BotDeviceBindingView; staleIgnored: boolean }>(
    `/api/v1/bots/${encodeURIComponent(botId)}/device-binding`,
    { method: 'PUT', body: JSON.stringify(payload) },
  );

export const linkOfficialImIdentity = (payload: {
  platform: string;
  externalUserId: string;
  externalDisplayName?: string;
  preferredDeviceId?: string;
}) =>
  apiRequest<ImIdentityLinkView>('/api/v1/im/identity-links', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listOfficialImIdentities = () =>
  apiRequest<ImIdentityLinkView[]>('/api/v1/im/identity-links');

export const unlinkOfficialImIdentity = (id: string) =>
  apiRequest<void>(`/api/v1/im/identity-links/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const upsertOfficialImChatPolicy = (payload: {
  platform: string;
  externalChatId: string;
  chatType: 'group' | 'dm';
  triggerMode: 'mention' | 'all' | 'owner_only';
  allowedSenderIds?: string;
  allowLegacyMembers: boolean;
  topicModeEnabled: boolean;
}) =>
  apiRequest<ImChatPolicyView>('/api/v1/im/chat-policies', {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

export const listOfficialImChatPolicies = () =>
  apiRequest<ImChatPolicyView[]>('/api/v1/im/chat-policies');

export const deleteOfficialImChatPolicy = (id: string) =>
  apiRequest<void>(`/api/v1/im/chat-policies/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });

export const listOfficialImDispatches = (limit = 20) =>
  apiRequest<ImCloudDispatchView[]>(`/api/v1/im/dispatches?limit=${limit}`);

// ---------- Phase 4: Cloud Artifacts, E2EE Relay, Feedback, Telemetry & Tool Metering ----------
export interface CloudArtifactView {
  id: string;
  slug: string;
  title: string;
  summary?: string | null;
  contentType: string;
  visibility: string;
  passcodeProtected: boolean;
  currentRevision: number;
  viewCount: number;
  status: string;
  updatedAt: number;
}

export interface CloudArtifactRevisionView {
  id: string;
  artifactId: string;
  revisionNumber: number;
  changelog?: string | null;
  createdAt: number;
}

export interface CollabRelaySessionView {
  id: string;
  deviceId: string;
  roomId: string;
  relayEndpoint: string;
  e2eeKeyFingerprint: string;
  allowGuests: boolean;
  maxPeers: number;
  activePeers: number;
  status: string;
  expiresAt: number;
  updatedAt: number;
}

export interface DiagnosticReportView {
  id: string;
  category: string;
  severity: string;
  appVersion?: string | null;
  platform?: string | null;
  title: string;
  description: string;
  status: string;
  resolutionNote?: string | null;
  createdAt: number;
}

export interface TelemetrySummaryView {
  tenantId: string;
  lookbackHours: number;
  totalEvents: number;
  errorCount: number;
  errorRate: number;
  avgLatencyMs: number;
  eventBreakdown: Record<string, number>;
  versionBreakdown: Record<string, number>;
}

export interface CloudToolUsageSummaryView {
  walletBalanceUsdMicros: number;
  tools: Array<{
    toolName: string;
    freeDailyUnits: number;
    unitCostUsdMicros: number;
    usedUnitsToday: number;
    totalUnits: number;
    totalBilledUsdMicros: number;
  }>;
}

export const publishCloudArtifact = (payload: {
  slug?: string;
  title: string;
  summary?: string;
  contentType?: string;
  visibility: 'public' | 'unlisted' | 'tenant' | 'private';
  passcode?: string;
  contentBody: string;
  changelog?: string;
}) =>
  apiRequest<{ artifact: CloudArtifactView; publicUrl: string }>('/api/v1/artifacts', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listOwnedCloudArtifacts = () =>
  apiRequest<CloudArtifactView[]>('/api/v1/artifacts');

export const listCloudArtifactRevisions = (id: string) =>
  apiRequest<CloudArtifactRevisionView[]>(`/api/v1/artifacts/${encodeURIComponent(id)}/revisions`);

export const rollbackCloudArtifact = (id: string, revisionNumber: number) =>
  apiRequest<CloudArtifactView>(`/api/v1/artifacts/${encodeURIComponent(id)}/rollback`, {
    method: 'POST',
    body: JSON.stringify({ revisionNumber }),
  });

export const unpublishCloudArtifact = (id: string) =>
  apiRequest<CloudArtifactView>(`/api/v1/artifacts/${encodeURIComponent(id)}/unpublish`, {
    method: 'POST',
  });

export const openCollabRelaySession = (payload: {
  deviceId: string;
  e2eeKeyFingerprint: string;
  allowGuests: boolean;
  maxPeers?: number;
}) =>
  apiRequest<{ session: CollabRelaySessionView; ephemeralToken: string; role: string }>(
    '/api/v1/collab/relay/sessions',
    { method: 'POST', body: JSON.stringify(payload) },
  );

export const listCollabRelaySessions = () =>
  apiRequest<CollabRelaySessionView[]>('/api/v1/collab/relay/sessions');

export const closeCollabRelaySession = (id: string) =>
  apiRequest<CollabRelaySessionView>(`/api/v1/collab/relay/sessions/${encodeURIComponent(id)}/close`, {
    method: 'POST',
  });

export const submitDiagnosticReport = (payload: {
  category: 'bug' | 'feature' | 'crash' | 'billing' | 'performance';
  severity: 'low' | 'medium' | 'high' | 'critical';
  appVersion?: string;
  platform?: string;
  title: string;
  description: string;
}) =>
  apiRequest<DiagnosticReportView>('/api/v1/feedback/reports', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

export const listMyDiagnosticReports = (limit = 20) =>
  apiRequest<DiagnosticReportView[]>(`/api/v1/feedback/reports?limit=${limit}`);

export const triageDiagnosticReport = (id: string, status: string, resolutionNote?: string) =>
  apiRequest<DiagnosticReportView>(`/api/v1/feedback/reports/${encodeURIComponent(id)}/triage`, {
    method: 'POST',
    body: JSON.stringify({ status, resolutionNote }),
  });

export const getTelemetrySummary = (lookbackHours = 24) =>
  apiRequest<TelemetrySummaryView>(`/api/v1/telemetry/summary?lookbackHours=${lookbackHours}`);

export const getCloudToolUsage = () =>
  apiRequest<CloudToolUsageSummaryView>('/api/v1/cloud-tools/usage');

export const meterCloudTool = (toolName: string, units = 1) =>
  apiRequest<{
    usageLog: { id: string; billableCostUsdMicros: number; freeTierUsed: boolean };
    deduplicated: boolean;
    remainingFreeUnitsToday: number;
    walletBalanceUsdMicros: number;
  }>('/api/v1/cloud-tools/meter', {
    method: 'POST',
    headers: { 'Idempotency-Key': makeIdempotencyKey(`tool-${toolName}`) },
    body: JSON.stringify({ toolName, units }),
  });
