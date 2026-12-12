package vip.mate.mateone.domain.automation;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Pure concurrency slot manager capping global and per-schedule simultaneous runs.
 */
public final class ConcurrencySlotManager {

    private final int maxConcurrent;
    private final Map<String, String> activeRuns = new ConcurrentHashMap<>();

    public ConcurrencySlotManager(int maxConcurrent) {
        this.maxConcurrent = Math.max(1, maxConcurrent);
    }

    public synchronized boolean tryAcquire(String scheduleId, String runId) {
        if (scheduleId == null || scheduleId.isBlank() || runId == null || runId.isBlank()) {
            return false;
        }
        if (activeRuns.containsKey(runId)) {
            return true;
        }
        if (activeRuns.size() >= maxConcurrent) {
            return false;
        }
        activeRuns.put(runId, scheduleId);
        return true;
    }

    public void release(String runId) {
        if (runId != null) {
            activeRuns.remove(runId);
        }
    }

    public int activeCount() {
        return activeRuns.size();
    }

    public int activeCountForSchedule(String scheduleId) {
        if (scheduleId == null) {
            return 0;
        }
        int count = 0;
        for (String sid : activeRuns.values()) {
            if (scheduleId.equals(sid)) {
                count++;
            }
        }
        return count;
    }
}
