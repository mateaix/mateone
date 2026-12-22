import { describe, expect, it } from 'vitest';
import {
  findFirstEnabledOptionIndex,
  findLastEnabledOptionIndex,
  type UiSelectOption,
} from '../components/ui/Select';
import { isScheduleEffectivelyActive } from '../features/scheduler/schedulerCronHumanizer';

describe('Review Round 3: UiSelect enabled focus bounds & scheduler active predicate', () => {
  it('finds first and last enabled option indices accurately', () => {
    const leadingAndTrailingDisabled: UiSelectOption[] = [
      { value: 'a', label: 'A', disabled: true },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C', disabled: true },
      { value: 'd', label: 'D' },
      { value: 'e', label: 'E', disabled: true },
    ];
    expect(findFirstEnabledOptionIndex(leadingAndTrailingDisabled)).toBe(1);
    expect(findLastEnabledOptionIndex(leadingAndTrailingDisabled)).toBe(3);

    const allDisabled: UiSelectOption[] = [
      { value: 'x', label: 'X', disabled: true },
      { value: 'y', label: 'Y', disabled: true },
    ];
    expect(findFirstEnabledOptionIndex(allDisabled)).toBe(0);
    expect(findLastEnabledOptionIndex(allDisabled)).toBe(0);

    expect(findFirstEnabledOptionIndex([])).toBe(0);
    expect(findLastEnabledOptionIndex([])).toBe(0);
  });

  it('excludes completed one-shot schedules from effectively active count', () => {
    const now = Date.UTC(2026, 11, 22, 3, 0, 0);

    // Completed one-shot wrapped to next year
    expect(
      isScheduleEffectivelyActive(
        {
          cronExpr: '38 4 21 12 *',
          status: 'active',
          lastRunAt: now - 60_000,
          lastRunStatus: 'succeeded',
          nextRunAt: now + 364 * 86_400_000,
        },
        now,
      ),
    ).toBe(false);

    // Upcoming one-shot not run yet
    expect(
      isScheduleEffectivelyActive(
        {
          cronExpr: '38 4 21 12 *',
          status: 'active',
          lastRunAt: null,
          lastRunStatus: null,
          nextRunAt: now + 120_000,
        },
        now,
      ),
    ).toBe(true);

    // Recurring active schedule
    expect(
      isScheduleEffectivelyActive(
        {
          cronExpr: '0 9 * * *',
          status: 'active',
          lastRunAt: now - 3600_000,
          lastRunStatus: 'succeeded',
          nextRunAt: now + 82_800_000,
        },
        now,
      ),
    ).toBe(true);

    // Paused recurring schedule
    expect(
      isScheduleEffectivelyActive(
        {
          cronExpr: '0 9 * * *',
          status: 'paused',
          lastRunAt: now - 3600_000,
          lastRunStatus: 'succeeded',
          nextRunAt: null,
        },
        now,
      ),
    ).toBe(false);
  });
});
