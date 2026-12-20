import type {
  BotGroup,
  BotGroupMember,
  BotGroupMessage,
  BotGroupPlanWithSteps,
  NormalizedBotProfile,
} from './companionTypes';

export function formatGroupMinutesMarkdown(params: {
  group: BotGroup;
  members: BotGroupMember[];
  botMap: Map<string, NormalizedBotProfile>;
  rootMessages: BotGroupMessage[];
  repliesByRootId: Record<string, BotGroupMessage[]>;
  plans: BotGroupPlanWithSteps[];
  userLabel?: string;
}): string {
  const {
    group,
    members,
    botMap,
    rootMessages,
    repliesByRootId,
    plans,
    userLabel = 'User',
  } = params;

  const lines: string[] = [];
  lines.push(`# ${group.name}`);
  if (group.description) {
    lines.push('');
    lines.push(`> ${group.description}`);
  }
  lines.push('');
  lines.push(`- Exported: ${new Date().toISOString()}`);
  const participantNames = members
    .map((m) => botMap.get(m.botId)?.name ?? m.botId)
    .join(', ');
  lines.push(`- Participants: ${participantNames || '—'}`);
  lines.push(`- Messages: ${rootMessages.length}`);
  lines.push('');

  if (rootMessages.length > 0) {
    lines.push('## Discussion Timeline');
    lines.push('');
    for (const msg of rootMessages) {
      const author =
        msg.senderType === 'user'
          ? userLabel
          : (botMap.get(msg.senderId)?.name ?? msg.senderId);
      const time = new Date(msg.createdAt).toLocaleString();
      lines.push(`### ${author} · ${time}`);
      lines.push('');
      lines.push(msg.contentText.trim());
      const replies = repliesByRootId[msg.id] ?? [];
      if (replies.length > 0) {
        lines.push('');
        for (const r of replies) {
          const rAuthor =
            r.senderType === 'user'
              ? userLabel
              : (botMap.get(r.senderId)?.name ?? r.senderId);
          const snippet = r.contentText.trim().replace(/\n/g, '\n  > ');
          lines.push(`> **${rAuthor}**: ${snippet}`);
        }
      }
      lines.push('');
    }
  }

  if (plans.length > 0) {
    lines.push('## Action Plans');
    lines.push('');
    for (const { plan, steps } of plans) {
      lines.push(`### ${plan.title} (${plan.status})`);
      lines.push('');
      for (const st of steps) {
        const assignee = st.assigneeBotId
          ? (botMap.get(st.assigneeBotId)?.name ?? st.assigneeBotId)
          : 'Auto';
        const mark = st.status === 'COMPLETED' ? 'x' : ' ';
        lines.push(`- [${mark}] ${st.seq}. ${st.description} — *${assignee}* (\`${st.status}\`)`);
      }
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function slugifyGroupFilename(name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `mateone-group-${clean || 'minutes'}.md`;
}
