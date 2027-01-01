export function isStaleRunResponse(
  reqSeq: number,
  latestSeq: number,
  reqScheduleId: string,
  activeScheduleId: string | null,
): boolean {
  return reqSeq !== latestSeq || reqScheduleId !== activeScheduleId;
}
