package vip.mate.mateone.application.device;

import vip.mate.mateone.application.tenant.EnterpriseTenantAccessGuard;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository;
import vip.mate.mateone.domain.enterprise.EnterpriseStateRepository.StoredOffloadJob;

import java.util.List;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Manages heavy background compute offload jobs dispatched from local developer laptops
 * to corporate cloud sandboxes or SSH build hosts.
 * Persists per-tenant state to Flyway V6 tables when backed by {@link EnterpriseStateRepository}.
 */
public class ComputeOffloadApplicationService {

    private static final String DEFAULT_TENANT_ID = EnterpriseTenantAccessGuard.DEFAULT_TENANT_ID;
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
    private final EnterpriseStateRepository repository;
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<OffloadJobRecord>> jobsByTenant = new ConcurrentHashMap<>();

    public ComputeOffloadApplicationService() {
        this(null);
    }

    public ComputeOffloadApplicationService(EnterpriseStateRepository repository) {
        this.repository = repository;
    }

    public List<OffloadJobRecord> listJobs() {
        return listJobs(DEFAULT_TENANT_ID);
    }

    public List<OffloadJobRecord> listJobs(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        if (repository != null) {
            return repository.findOffloadJobs(tenantId).stream()
                    .map(j -> new OffloadJobRecord(
                            j.id(), j.title(), j.targetType(), j.targetId(), j.targetLabel(),
                            j.commandOrPrompt(), j.status(), j.progressPct(), j.stdoutPreview(),
                            j.createdAt(), j.updatedAt()
                    ))
                    .toList();
        }
        return List.copyOf(jobsFor(tenantId));
    }

    public OffloadJobRecord dispatchJob(DispatchOffloadCommand cmd) {
        return dispatchJob(DEFAULT_TENANT_ID, cmd);
    }

    public OffloadJobRecord dispatchJob(String rawTenantId, DispatchOffloadCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()
                || cmd.commandOrPrompt() == null || cmd.commandOrPrompt().isBlank()) {
            throw new IllegalArgumentException("Offload job title and command/prompt are required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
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
                id, title, targetType, targetId, targetLabel, commandOrPrompt,
                "running", 35, preview, now, now
        );
        synchronized (lock) {
            if (repository != null) {
                repository.upsertOffloadJob(toStoredJob(tenantId, record));
            } else {
                CopyOnWriteArrayList<OffloadJobRecord> jobs = jobsFor(tenantId);
                jobs.add(0, record);
                while (jobs.size() > MAX_JOBS) {
                    jobs.remove(jobs.size() - 1);
                }
            }
        }
        return record;
    }

    public OffloadJobRecord completeJob(String id) {
        return completeJob(DEFAULT_TENANT_ID, id);
    }

    public OffloadJobRecord completeJob(String rawTenantId, String id) {
        return transitionJob(rawTenantId, id, "completed", 100, "\n[done] Remote execution finished cleanly (exit 0).");
    }

    public OffloadJobRecord cancelJob(String id) {
        return cancelJob(DEFAULT_TENANT_ID, id);
    }

    public OffloadJobRecord cancelJob(String rawTenantId, String id) {
        return transitionJob(rawTenantId, id, "cancelled", 0, "\n[cancelled] Terminated remote session cleanly.");
    }

    public void resetJobs() {
        resetJobs(DEFAULT_TENANT_ID);
    }

    public void resetJobs(String rawTenantId) {
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        synchronized (lock) {
            if (repository != null) {
                repository.deleteOffloadJobs(tenantId);
            } else {
                jobsFor(tenantId).clear();
            }
        }
    }

    private OffloadJobRecord transitionJob(
            String rawTenantId,
            String id,
            String nextStatus,
            int nextProgress,
            String suffix
    ) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Offload job id is required.");
        }
        String tenantId = EnterpriseTenantAccessGuard.normalizeTenantId(rawTenantId);
        long now = System.currentTimeMillis();
        synchronized (lock) {
            List<OffloadJobRecord> list = listJobs(tenantId);
            for (int i = 0; i < list.size(); i++) {
                OffloadJobRecord cur = list.get(i);
                if (!cur.id().equals(id)) {
                    continue;
                }
                if (!"running".equals(cur.status())) {
                    return cur;
                }
                OffloadJobRecord updated = new OffloadJobRecord(
                        cur.id(), cur.title(), cur.targetType(), cur.targetId(),
                        cur.targetLabel(), cur.commandOrPrompt(), nextStatus, nextProgress,
                        cur.stdoutPreview() + suffix, cur.createdAtMs(), now
                );
                if (repository != null) {
                    repository.upsertOffloadJob(toStoredJob(tenantId, updated));
                } else {
                    jobsFor(tenantId).set(i, updated);
                }
                return updated;
            }
        }
        throw new NoSuchElementException("Offload job not found: " + id);
    }

    private CopyOnWriteArrayList<OffloadJobRecord> jobsFor(String tenantId) {
        return jobsByTenant.computeIfAbsent(tenantId, k -> new CopyOnWriteArrayList<>());
    }

    private static StoredOffloadJob toStoredJob(String tenantId, OffloadJobRecord j) {
        return new StoredOffloadJob(
                j.id(), tenantId, j.title(), j.targetType(), j.targetId(), j.targetLabel(),
                j.commandOrPrompt(), j.status(), j.progressPct(), j.stdoutPreview(),
                j.createdAtMs(), j.updatedAtMs()
        );
    }

    private static String truncate(String s, int maxLen) {
        return s.length() > maxLen ? s.substring(0, maxLen) : s;
    }
}
