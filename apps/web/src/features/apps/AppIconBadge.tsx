import {
  Calculator,
  Clapperboard,
  Code2,
  Compass,
  FileText,
  KanbanSquare,
  Presentation,
  ShieldCheck,
  Table2,
  TrendingUp,
} from 'lucide-react';
import { resolveCompanionColorPreset } from '../bots/companionTypes';
import type { AppIconKey } from './appsCatalog';

const ICON_MAP: Record<AppIconKey, typeof Compass> = {
  clapperboard: Clapperboard,
  compass: Compass,
  kanban: KanbanSquare,
  code: Code2,
  shield: ShieldCheck,
  trending: TrendingUp,
  calculator: Calculator,
  fileText: FileText,
  table: Table2,
  presentation: Presentation,
};

export function AppIconBadge({
  icon,
  color,
  size = 'md',
}: {
  icon: AppIconKey;
  color: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const Icon = ICON_MAP[icon] ?? Compass;
  const preset = resolveCompanionColorPreset(color);
  const boxCls =
    size === 'sm'
      ? 'h-7 w-7 rounded-lg'
      : size === 'lg'
        ? 'h-12 w-12 rounded-2xl'
        : 'h-10 w-10 rounded-xl';
  const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-5 w-5' : 'h-[18px] w-[18px]';
  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center border ${boxCls}`}
      style={{
        backgroundColor: preset.bg,
        borderColor: `${preset.mid}40`,
        color: preset.mid,
      }}
      aria-hidden="true"
    >
      <Icon className={iconCls} strokeWidth={1.9} />
    </div>
  );
}
