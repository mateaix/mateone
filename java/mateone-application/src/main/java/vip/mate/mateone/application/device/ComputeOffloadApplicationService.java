package vip.mate.mateone.application.device;

import java.util.List;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Manages heavy background compute offload jobs dispatched from local developer laptops
 * to corporate cloud sandboxes or SSH build hosts.
 */
public class ComputeOffloadApplicationService {

    private static final int MAX_JOBS = 50;

    public record OffloadJobRecord(
            String id,
            String title,
            String targetType,
            String targetId,
            String targetLabel,
            String commandOrPrompt,
            String status,
            int progressPct,
            String stdoutPreview,
            long createdAtMs,
            long updatedAtMs
    ) {
    }

    public record DispatchOffloadCommand(
            String title,
            String targetType,
            String targetId,
            String targetLabel,
            String commandOrPrompt
    ) {
    }

    private final Object lock = new Object();
    private final CopyOnWriteArrayList<OffloadJobRecord> jobs = new CopyOnWriteArrayList<>();

    public List<OffloadJobRecord> listJobs() {
        return List.copyOf(jobs);
    }

    public OffloadJobRecord dispatchJob(DispatchOffloadCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.commandOrPrompt() == null || cmd.commandOrPrompt().isBlank()) {
            throw new IllegalArgumentException("Offload job title and command/prompt are required.");
        }
        long now = System.currentTimeMillis();
        String id = "offload_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String title = truncate(cmd.title().trim(), 200);
        String commandOrPrompt = truncate(cmd.commandOrPrompt().trim(), 2000);
        String targetType = (cmd.targetType() != null && cmd.targetType().trim().toLowerCase(Locale.ROOT).contains("ssh"))
                ? "ssh_host"
                : "cloud_sandbox";
        String targetId = (cmd.targetId() == null || cmd.targetId().isBlank())
                ? (targetType.equals("ssh_host") ? "corp-build-ssh" : "managed-sandbox-8c32g")
                : truncate(cmd.targetId().trim(), 160);
        String targetLabel = (cmd.targetLabel() == null || cmd.targetLabel().isBlank())
                ? (targetType.equals("ssh_host") ? "Corporate Build Farm (SSH)" : "Managed Cloud Sandbox (8c/32g)")
                : truncate(cmd.targetLabel().trim(), 160);

        String preview = "[dispatch] Assigned to " + targetLabel
                + " (" + targetId + ")\n[running] Executing: " + commandOrPrompt;

        OffloadJobRecord record = new OffloadJobRecord(
                id,
                title,
                targetType,
                targetId,
                targetLabel,
                commandOrPrompt,
                "running",
                35,
                preview,
                now,
                now
        );
        synchronized (lock) {
            jobs.add(0, record);
            while (jobs.size() > MAX_JOBS) {
                jobs.remove(jobs.size() - 1);
            }
        }
        return record;
    }

    public OffloadJobRecord completeJob(String id) {
        return transitionJob(id, "completed", 100, "\n[done] Remote execution finished cleanly (exit 0).");
    }

    public OffloadJobRecord cancelJob(String id) {
        return transitionJob(id, "cancelled", 0, "\n[cancelled] Terminated remote session cleanly.");
    }

    public void resetJobs() {
        synchronized (lock) {
            jobs.clear();
        }
    }

    private OffloadJobRecord transitionJob(String id, String nextStatus, int nextProgress, String suffix) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Offload job id is required.");
        }
        long now = System.currentTimeMillis();
        synchronized (lock) {
            for (int i = 0; i < jobs.size(); i++) {
                OffloadJobRecord cur = jobs.get(i);
                if (!cur.id().equals(id)) {
                    continue;
                }
                if (!"running".equals(cur.status())) {
                    return cur;
                }
                OffloadJobRecord updated = new OffloadJobRecord(
                        cur.id(),
                        cur.title(),
                        cur.targetType(),
                        cur.targetId(),
                        cur.targetLabel(),
                        cur.commandOrPrompt(),
                        nextStatus,
                        nextProgress,
                        cur.stdoutPreview() + suffix,
                        cur.createdAtMs(),
                        now
                );
                jobs.set(i, updated);
                return updated;
            }
        }
        throw new NoSuchElementException("Offload job not found: " + id);
    }

    private static String truncate(String s, int maxLen) {
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }
}
