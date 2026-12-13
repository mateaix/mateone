export interface Tenant {
  id: string;
  slug: string;
  name: string;
  plan: string;
  status: string;
}

export interface WorkspaceMember {
  id: string;
  tenantId: string;
  accountId: string;
  role: string;
}

export interface ApiKeyView {
  id: string;
  name: string;
  keyPrefix: string;
  scopesJson: string;
  revoked: boolean;
}

export interface AuditLog {
  id: string;
  action: string;
  resourceType: string;
  outcome: string;
  entryHash: string;
  createdAt: number;
}

export interface AuditVerificationResult {
  tenantId: string;
  entryCount: number;
  chainValid: boolean;
}

export interface MemoryNode {
  id: string;
  title: string;
  scope: string;
}

export interface MemoryEdge {
  id: string;
  sourceMemoryId: string;
  targetMemoryId: string;
  relation: string;
  weight: number;
}

export const SCOPE_PRESETS = [
  '["sessions:*","workflows:read"]',
  '["sessions:*","models:use","memory:read"]',
  '["*"]',
] as const;
