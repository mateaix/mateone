import {
  readBrowserFallback,
  runtimeStoreFetch,
  withRuntimeOrBrowserFallback,
  writeBrowserFallback,
  type BrowserFallbackState,
} from './localWorkspaceTypes';
import type {
  BotGroup,
  BotGroupMember,
  BotGroupMessage,
  BotGroupPlanWithSteps,
} from '../features/bots/companionTypes';

export async function handleLocalBotGroupApiRequest(
  path: string,
  method: string,
  body: Record<string, unknown>,
  rawQuery?: string,
): Promise<{ handled: boolean; data?: unknown }> {
  if (path === '/api/v1/bot-groups' && method === 'GET') {
    const data = await withRuntimeOrBrowserFallback<BotGroup[]>(
      () => runtimeStoreFetch('/v1/local-store/bot-groups'),
      () => readBrowserFallback().botGroups ?? [],
    );
    return { handled: true, data };
  }

  if (path === '/api/v1/bot-groups' && method === 'POST') {
    const data = await withRuntimeOrBrowserFallback<BotGroup>(
      () =>
        runtimeStoreFetch('/v1/local-store/bot-groups', {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      () => {
        const db = readBrowserFallback() as BrowserFallbackState & { botGroups?: BotGroup[] };
        const now = Date.now();
        const grp: BotGroup = {
          id: `lgrp_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
          accountId: 'local',
          name: String(body.name || 'Companion Group').trim(),
          description: (body.description as string | undefined) || null,
          createdAt: now,
          updatedAt: now,
        };
        const groups = Array.isArray(db.botGroups) ? db.botGroups : [];
        db.botGroups = [grp, ...groups];
        writeBrowserFallback(db);
        return grp;
      },
    );
    return { handled: true, data };
  }

  const groupMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)$/);
  if (groupMatch && method === 'DELETE') {
    const gid = decodeURIComponent(groupMatch[1]);
    await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}`, {
          method: 'DELETE',
        }),
      () => {
        const db = readBrowserFallback();
        db.botGroups = (db.botGroups ?? []).filter((g) => g.id !== gid);
        db.botGroupMembers = (db.botGroupMembers ?? []).filter((m) => m.groupId !== gid);
        db.botGroupMessages = (db.botGroupMessages ?? []).filter((m) => m.groupId !== gid);
        db.botGroupPlans = (db.botGroupPlans ?? []).filter((p) => p.plan.groupId !== gid);
        writeBrowserFallback(db);
        return undefined;
      },
    );
    return { handled: true, data: undefined };
  }

  const membersMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)\/members$/);
  if (membersMatch) {
    const gid = decodeURIComponent(membersMatch[1]);
    if (method === 'GET') {
      const data = await withRuntimeOrBrowserFallback<BotGroupMember[]>(
        () => runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/members`),
        () => (readBrowserFallback().botGroupMembers ?? []).filter((m) => m.groupId === gid),
      );
      return { handled: true, data };
    }
    if (method === 'POST') {
      const data = await withRuntimeOrBrowserFallback<BotGroupMember>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/members`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const botId = String(body.botId || '').trim();
          const role = String(body.role || 'member').trim() || 'member';
          const member: BotGroupMember = { groupId: gid, botId, role, joinedAt: now };
          const list = db.botGroupMembers ?? [];
          db.botGroupMembers = [...list.filter((m) => !(m.groupId === gid && m.botId === botId)), member];
          writeBrowserFallback(db);
          return member;
        },
      );
      return { handled: true, data };
    }
  }

  const memberDeleteMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)\/members\/([^/]+)$/);
  if (memberDeleteMatch && method === 'DELETE') {
    const gid = decodeURIComponent(memberDeleteMatch[1]);
    const bid = decodeURIComponent(memberDeleteMatch[2]);
    await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(
          `/v1/local-store/bot-groups/${encodeURIComponent(gid)}/members/${encodeURIComponent(bid)}`,
          { method: 'DELETE' },
        ),
      () => {
        const db = readBrowserFallback();
        db.botGroupMembers = (db.botGroupMembers ?? []).filter(
          (m) => !(m.groupId === gid && m.botId === bid),
        );
        writeBrowserFallback(db);
        return undefined;
      },
    );
    return { handled: true, data: undefined };
  }

  const messagesMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)\/messages$/);
  if (messagesMatch) {
    const gid = decodeURIComponent(messagesMatch[1]);
    if (method === 'GET') {
      const qs = rawQuery ? `?${rawQuery}` : '';
      const params = new URLSearchParams(rawQuery ?? '');
      const filterThreadRoot = params.get('threadRootId');
      const data = await withRuntimeOrBrowserFallback<BotGroupMessage[]>(
        () => runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/messages${qs}`),
        () =>
          (readBrowserFallback().botGroupMessages ?? []).filter((m) => {
            if (m.groupId !== gid) return false;
            if (filterThreadRoot) return m.threadRootId === filterThreadRoot;
            return true;
          }),
      );
      return { handled: true, data };
    }
    if (method === 'POST') {
      const data = await withRuntimeOrBrowserFallback<BotGroupMessage>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/messages`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const msg: BotGroupMessage = {
            id: `lgmsg_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`,
            groupId: gid,
            threadRootId: (body.threadRootId as string | undefined) || null,
            senderType: String(body.senderType || 'user'),
            senderId: String(body.senderId || 'local'),
            contentText: String(body.contentText || ''),
            metadataJson: String(body.metadataJson || '{}'),
            createdAt: now,
          };
          db.botGroupMessages = [...(db.botGroupMessages ?? []), msg];
          writeBrowserFallback(db);
          return msg;
        },
      );
      return { handled: true, data };
    }
  }

  const plansMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)\/plans$/);
  if (plansMatch) {
    const gid = decodeURIComponent(plansMatch[1]);
    if (method === 'GET') {
      const data = await withRuntimeOrBrowserFallback<BotGroupPlanWithSteps[]>(
        () => runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/plans`),
        () => (readBrowserFallback().botGroupPlans ?? []).filter((p) => p.plan.groupId === gid),
      );
      return { handled: true, data };
    }
    if (method === 'POST') {
      const data = await withRuntimeOrBrowserFallback<BotGroupPlanWithSteps>(
        () =>
          runtimeStoreFetch(`/v1/local-store/bot-groups/${encodeURIComponent(gid)}/plans`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        () => {
          const db = readBrowserFallback();
          const now = Date.now();
          const planId = `lplan_${Math.random().toString(36).slice(2, 10)}${now.toString(36)}`;
          const rawSteps = Array.isArray(body.steps) ? body.steps : [];
          const planView: BotGroupPlanWithSteps = {
            plan: {
              id: planId,
              groupId: gid,
              title: String(body.title || 'Plan'),
              status: 'PENDING',
              createdAt: now,
              updatedAt: now,
            },
            steps: rawSteps.map((s, idx) => {
              const rec = s as { description?: string; assigneeBotId?: string };
              return {
                id: `lstep_${idx}_${now.toString(36)}`,
                planId,
                seq: idx + 1,
                description: String(rec.description || ''),
                assigneeBotId: rec.assigneeBotId || null,
                status: 'PENDING',
                updatedAt: now,
              };
            }),
          };
          db.botGroupPlans = [planView, ...(db.botGroupPlans ?? [])];
          writeBrowserFallback(db);
          return planView;
        },
      );
      return { handled: true, data };
    }
  }

  const stepMatch = path.match(/^\/api\/v1\/bot-groups\/([^/]+)\/plans\/([^/]+)\/steps\/([^/]+)$/);
  if (stepMatch && method === 'PUT') {
    const gid = decodeURIComponent(stepMatch[1]);
    const pid = decodeURIComponent(stepMatch[2]);
    const sid = decodeURIComponent(stepMatch[3]);
    const data = await withRuntimeOrBrowserFallback(
      () =>
        runtimeStoreFetch(
          `/v1/local-store/bot-groups/${encodeURIComponent(gid)}/plans/${encodeURIComponent(pid)}/steps/${encodeURIComponent(sid)}`,
          { method: 'PUT', body: JSON.stringify(body) },
        ),
      () => {
        const db = readBrowserFallback();
        const nextStatus = String(body.status || 'PENDING').toUpperCase();
        const now = Date.now();
        let updatedStep: unknown = null;
        db.botGroupPlans = (db.botGroupPlans ?? []).map((pv) => {
          if (pv.plan.id !== pid) return pv;
          const steps = pv.steps.map((st) => {
            if (st.id !== sid) return st;
            updatedStep = { ...st, status: nextStatus, updatedAt: now };
            return updatedStep as typeof st;
          });
          const allDone = steps.length > 0 && steps.every((s) => s.status === 'COMPLETED');
          const anyRunning = steps.some((s) => s.status === 'RUNNING');
          const status = allDone ? 'COMPLETED' : anyRunning ? 'RUNNING' : pv.plan.status;
          return { plan: { ...pv.plan, status, updatedAt: now }, steps };
        });
        writeBrowserFallback(db);
        return updatedStep;
      },
    );
    return { handled: true, data };
  }

  return { handled: false };
}
