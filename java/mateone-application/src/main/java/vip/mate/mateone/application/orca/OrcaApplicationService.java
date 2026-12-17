package vip.mate.mateone.application.orca;

import vip.mate.mateone.application.port.OrcaTopologyCodecPort;
import vip.mate.mateone.domain.orca.OrcaRepository;
import vip.mate.mateone.domain.orca.OrcaSavedTeam;
import vip.mate.mateone.domain.orca.OrcaTeam;
import vip.mate.mateone.domain.orca.OrcaWorker;
import vip.mate.mateone.domain.orca.ReviewStartReceipt;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class OrcaApplicationService {

    public record CreateTeamCommand(
            String sessionId,
            String title,
            String leadHarness
    ) {
    }

    public record AddWorkerCommand(
            String name,
            String role,
            String harnessKind,
            String modelId,
            String worktreePath,
            String hostDeviceId
    ) {
    }

    public record SubmitReportCommand(
            String status,
            String reportText
    ) {
    }

    public record RecordReviewReceiptCommand(
            String sessionId,
            String reviewerWorkerId,
            String status
    ) {
    }

    public record CreateSavedTeamCommand(
            String name,
            String topologyJson
    ) {
    }

    public record LaunchSavedTeamCommand(
            String sessionId,
            String titleOverride
    ) {
    }

    public record OrcaWorkerView(
            String id,
            String teamId,
            String name,
            String role,
            String harnessKind,
            String modelId,
            String worktreePath,
            String hostDeviceId,
            String status,
            Long attentionAckAt,
            String lastReportText,
            boolean needsAttention,
            long createdAt,
            long updatedAt
    ) {
        public static OrcaWorkerView from(OrcaWorker w) {
            return new OrcaWorkerView(
                    w.id(), w.teamId(), w.name(), w.role(), w.harnessKind(), w.modelId(),
                    w.worktreePath(), w.hostDeviceId(), w.status(), w.attentionAckAt(),
                    w.lastReportText(), w.needsAttention(), w.createdAt(), w.updatedAt()
            );
        }
    }

    public record OrcaTeamDetailView(
            OrcaTeam team,
            List<OrcaWorkerView> workers
    ) {
    }

    private final OrcaRepository orcaRepo;
    private final OrcaTopologyCodecPort topologyCodec;

    public OrcaApplicationService(OrcaRepository orcaRepo, OrcaTopologyCodecPort topologyCodec) {
        this.orcaRepo = orcaRepo;
        this.topologyCodec = topologyCodec;
    }

    public OrcaTeam createTeam(String accountId, CreateTeamCommand cmd) {
        if (cmd == null || cmd.title() == null || cmd.title().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.team_title_required",
                    "Team title is required");
        }
        String sessionId = (cmd.sessionId() == null || cmd.sessionId().isBlank())
                ? "sess_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12)
                : cmd.sessionId().trim();
        String leadHarness = (cmd.leadHarness() == null || cmd.leadHarness().isBlank())
                ? "claude-code"
                : cmd.leadHarness().trim();
        long now = Instant.now().toEpochMilli();
        OrcaTeam team = new OrcaTeam(
                "team_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                sessionId,
                accountId,
                cmd.title().trim(),
                leadHarness,
                "active",
                now,
                now
        );
        return orcaRepo.saveTeam(team);
    }

    public List<OrcaTeam> listTeams(String accountId, String sessionId) {
        return orcaRepo.findTeamsByAccountId(accountId, sessionId);
    }

    public OrcaTeamDetailView getTeamWithWorkers(String accountId, String teamId) {
        OrcaTeam team = requireTeamOwned(accountId, teamId);
        List<OrcaWorkerView> workers = orcaRepo.findWorkersByTeamId(team.id()).stream()
                .map(OrcaWorkerView::from)
                .toList();
        return new OrcaTeamDetailView(team, workers);
    }

    public OrcaTeam updateTeamStatus(String accountId, String teamId, String status) {
        if (status == null || status.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.team_status_required",
                    "Team status is required");
        }
        OrcaTeam team = requireTeamOwned(accountId, teamId);
        long now = Instant.now().toEpochMilli();
        return orcaRepo.saveTeam(new OrcaTeam(
                team.id(), team.sessionId(), team.accountId(), team.title(),
                team.leadHarness(), status.trim(), team.createdAt(), now
        ));
    }

    public OrcaWorkerView addWorker(String accountId, String teamId, AddWorkerCommand cmd) {
        requireTeamOwned(accountId, teamId);
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.worker_name_required",
                    "Worker name is required");
        }
        long now = Instant.now().toEpochMilli();
        String role = (cmd.role() == null || cmd.role().isBlank()) ? "implementer" : cmd.role().trim();
        String harness = (cmd.harnessKind() == null || cmd.harnessKind().isBlank()) ? "codex" : cmd.harnessKind().trim();
        OrcaWorker worker = new OrcaWorker(
                "wrk_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                teamId,
                cmd.name().trim(),
                role,
                harness,
                cmd.modelId(),
                cmd.worktreePath(),
                cmd.hostDeviceId(),
                "waiting",
                null,
                null,
                now,
                now
        );
        return OrcaWorkerView.from(orcaRepo.saveWorker(worker));
    }

    public OrcaWorkerView submitWorkerReport(String accountId, String teamId, String workerId, SubmitReportCommand cmd) {
        requireTeamOwned(accountId, teamId);
        OrcaWorker worker = orcaRepo.findWorkerByIdAndTeamId(workerId, teamId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.orca.worker_not_found",
                        "Worker not found"));
        String status = (cmd != null && cmd.status() != null && !cmd.status().isBlank())
                ? cmd.status().trim()
                : "done";
        String reportText = cmd != null ? cmd.reportText() : null;
        long nextUpdatedAt = Math.max(Instant.now().toEpochMilli(), worker.updatedAt() + 1L);
        OrcaWorker updated = new OrcaWorker(
                worker.id(), worker.teamId(), worker.name(), worker.role(),
                worker.harnessKind(), worker.modelId(), worker.worktreePath(), worker.hostDeviceId(),
                status, worker.attentionAckAt(), reportText, worker.createdAt(), nextUpdatedAt
        );
        return OrcaWorkerView.from(orcaRepo.saveWorker(updated));
    }

    public OrcaWorkerView acknowledgeWorkerAttention(String accountId, String teamId, String workerId) {
        requireTeamOwned(accountId, teamId);
        OrcaWorker worker = orcaRepo.findWorkerByIdAndTeamId(workerId, teamId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.orca.worker_not_found",
                        "Worker not found"));
        long ackAt = Math.max(Instant.now().toEpochMilli(), worker.updatedAt());
        OrcaWorker updated = new OrcaWorker(
                worker.id(), worker.teamId(), worker.name(), worker.role(),
                worker.harnessKind(), worker.modelId(), worker.worktreePath(), worker.hostDeviceId(),
                worker.status(), ackAt, worker.lastReportText(), worker.createdAt(), worker.updatedAt()
        );
        return OrcaWorkerView.from(orcaRepo.saveWorker(updated));
    }

    public ReviewStartReceipt recordReviewStartReceipt(RecordReviewReceiptCommand cmd) {
        if (cmd == null || cmd.sessionId() == null || cmd.sessionId().isBlank()
                || cmd.reviewerWorkerId() == null || cmd.reviewerWorkerId().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.review_fields_required",
                    "sessionId and reviewerWorkerId are required");
        }
        String status = (cmd.status() == null || cmd.status().isBlank()) ? "started" : cmd.status().trim();
        ReviewStartReceipt receipt = new ReviewStartReceipt(
                "rcpt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                cmd.sessionId().trim(),
                cmd.reviewerWorkerId().trim(),
                status,
                Instant.now().toEpochMilli()
        );
        return orcaRepo.saveReviewStartReceipt(receipt);
    }

    public List<ReviewStartReceipt> listReviewStartReceipts(String sessionId) {
        if (sessionId == null || sessionId.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.session_query_required",
                    "sessionId query param is required");
        }
        return orcaRepo.findReviewStartReceiptsBySessionId(sessionId.trim());
    }

    public List<OrcaSavedTeam> listSavedTeams(String accountId) {
        return orcaRepo.findSavedTeamsByAccountId(accountId);
    }

    public OrcaSavedTeam createSavedTeam(String accountId, CreateSavedTeamCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.saved_team_name_required",
                    "Saved team name is required");
        }
        OrcaTopologyCodecPort.TopologySpec parsed = topologyCodec.parseTopology(cmd.topologyJson());
        if (parsed.workers() == null || parsed.workers().isEmpty()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.orca.topology_worker_required",
                    "Saved team topology must define at least one worker");
        }
        OrcaSavedTeam savedTeam = new OrcaSavedTeam(
                "preset_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                accountId,
                cmd.name().trim(),
                cmd.topologyJson().trim(),
                Instant.now().toEpochMilli()
        );
        return orcaRepo.saveSavedTeam(savedTeam);
    }

    public OrcaTeamDetailView launchSavedTeam(String accountId, String savedTeamId, LaunchSavedTeamCommand cmd) {
        OrcaSavedTeam savedTeam = orcaRepo.findSavedTeamByIdAndAccountId(savedTeamId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.orca.preset_not_found",
                        "Saved team preset not found"));
        OrcaTopologyCodecPort.TopologySpec spec = topologyCodec.parseTopology(savedTeam.topologyJson());
        String sessionId = cmd != null ? cmd.sessionId() : null;
        String title = (cmd != null && cmd.titleOverride() != null && !cmd.titleOverride().isBlank())
                ? cmd.titleOverride().trim()
                : savedTeam.name();
        OrcaTeam team = createTeam(accountId, new CreateTeamCommand(sessionId, title, spec.leadHarness()));
        List<OrcaWorkerView> workers = spec.workers().stream()
                .map(w -> addWorker(accountId, team.id(), new AddWorkerCommand(
                        w.name(), w.role(), w.harnessKind(), w.modelId(), w.worktreePath(), w.hostDeviceId()
                )))
                .toList();
        return new OrcaTeamDetailView(team, workers);
    }

    public void deleteSavedTeam(String accountId, String savedTeamId) {
        orcaRepo.findSavedTeamByIdAndAccountId(savedTeamId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.orca.preset_not_found",
                        "Saved team preset not found"));
        orcaRepo.deleteSavedTeamByIdAndAccountId(savedTeamId, accountId);
    }

    private OrcaTeam requireTeamOwned(String accountId, String teamId) {
        return orcaRepo.findTeamByIdAndAccountId(teamId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.orca.team_not_found",
                        "Orca team not found"));
    }
}
