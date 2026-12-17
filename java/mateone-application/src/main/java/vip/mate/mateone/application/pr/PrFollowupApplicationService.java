package vip.mate.mateone.application.pr;

import vip.mate.mateone.application.port.GitHostingPort;
import vip.mate.mateone.domain.orca.OrcaRepository;
import vip.mate.mateone.domain.orca.ReviewStartReceipt;
import vip.mate.mateone.domain.pr.AutoReviewProjection;
import vip.mate.mateone.domain.pr.GithubObservation;
import vip.mate.mateone.domain.pr.PrActionEvaluator;
import vip.mate.mateone.domain.pr.PrFollowupRepository;
import vip.mate.mateone.domain.pr.SessionPrRef;
import vip.mate.mateone.domain.session.AgentSession;
import vip.mate.mateone.domain.session.AgentSessionRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public class PrFollowupApplicationService {

    public record AttachPrCommand(
            String sessionId,
            String prUrl,
            String provider,
            String repoSlug,
            Long prNumber,
            String state,
            String ciStatus,
            Boolean mergeable
    ) {
    }

    public record UpdatePrStatusCommand(
            String state,
            String ciStatus,
            Boolean mergeable
    ) {
    }

    public record RecordObservationCommand(
            String observationType,
            String payloadJson
    ) {
    }

    public record PrDetailView(
            SessionPrRef pr,
            List<GithubObservation> observations,
            AutoReviewProjection autoReview
    ) {
    }

    public record PrActionEvaluationView(
            SessionPrRef pr,
            PrActionEvaluator.PrActionPlan plan,
            int unresolvedObservations
    ) {
    }

    public record StartAutoReviewCommand(
            String reviewerWorkerId
    ) {
    }

    public record CompleteAutoReviewCommand(
            String verdict,
            String summary
    ) {
    }

    public record AutoReviewStartView(
            ReviewStartReceipt receipt,
            AutoReviewProjection projection
    ) {
    }

    public record AutoReviewCompleteView(
            AutoReviewProjection projection,
            GithubObservation recordedObservation
    ) {
    }

    private final PrFollowupRepository prRepo;
    private final AgentSessionRepository sessionRepo;
    private final OrcaRepository orcaRepo;
    private final GitHostingPort gitHosting;

    public PrFollowupApplicationService(
            PrFollowupRepository prRepo,
            AgentSessionRepository sessionRepo,
            OrcaRepository orcaRepo,
            GitHostingPort gitHosting
    ) {
        this.prRepo = prRepo;
        this.sessionRepo = sessionRepo;
        this.orcaRepo = orcaRepo;
        this.gitHosting = gitHosting;
    }

    public SessionPrRef attachPr(String accountId, AttachPrCommand cmd) {
        if (cmd == null || cmd.sessionId() == null || cmd.sessionId().isBlank()
                || cmd.prUrl() == null || cmd.prUrl().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.pr.fields_required",
                    "sessionId and prUrl are required");
        }
        String sessionId = cmd.sessionId().trim();
        sessionRepo.findByIdAndAccountId(sessionId, accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.session.not_found",
                        Map.of("sessionId", sessionId),
                        "Session not found"));

        String provider;
        String repoSlug;
        long prNumber;
        String normalizedUrl;
        String rawUrl = cmd.prUrl().trim();

        if (gitHosting != null && gitHosting.supports(rawUrl)) {
            GitHostingPort.ParsedPrRef parsed = gitHosting.parsePrUrl(rawUrl);
            provider = parsed.provider();
            repoSlug = parsed.repoSlug();
            prNumber = parsed.prNumber();
            normalizedUrl = parsed.normalizedUrl();
        } else {
            if (cmd.repoSlug() == null || cmd.repoSlug().isBlank() || cmd.prNumber() == null) {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.pr.unsupported_url_fields",
                        "Unsupported PR URL requires provider, repoSlug, and prNumber");
            }
            provider = (cmd.provider() == null || cmd.provider().isBlank()) ? "github" : cmd.provider().trim();
            repoSlug = cmd.repoSlug().trim();
            prNumber = cmd.prNumber();
            normalizedUrl = rawUrl;
        }

        String state = (cmd.state() == null || cmd.state().isBlank()) ? "open" : cmd.state().trim().toLowerCase();
        String ciStatus = (cmd.ciStatus() == null || cmd.ciStatus().isBlank()) ? "unknown" : cmd.ciStatus().trim().toLowerCase();

        SessionPrRef ref = new SessionPrRef(
                "pr_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                sessionId,
                provider,
                repoSlug,
                prNumber,
                normalizedUrl,
                state,
                ciStatus,
                cmd.mergeable(),
                Instant.now().toEpochMilli()
        );
        return prRepo.savePrRef(ref);
    }

    public List<SessionPrRef> listPrs(String accountId, String sessionId) {
        if (sessionId != null && !sessionId.isBlank()) {
            sessionRepo.findByIdAndAccountId(sessionId.trim(), accountId)
                    .orElseThrow(() -> new DomainException(
                            ErrorCode.NOT_FOUND,
                            "error.session.not_found",
                            Map.of("sessionId", sessionId.trim()),
                            "Session not found"));
            return prRepo.findPrRefsBySessionId(sessionId.trim());
        }
        List<String> sessionIds = sessionRepo.findByAccountId(accountId).stream()
                .map(AgentSession::id)
                .toList();
        return prRepo.findPrRefsBySessionIds(sessionIds);
    }

    public PrDetailView getPrDetails(String accountId, String prRefId) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        List<GithubObservation> observations = prRepo.findObservationsByPrRefId(ref.id());
        AutoReviewProjection autoReview = prRepo.findAutoReviewProjectionByPrRefId(ref.id()).orElse(null);
        return new PrDetailView(ref, observations, autoReview);
    }

    public SessionPrRef updatePrStatus(String accountId, String prRefId, UpdatePrStatusCommand cmd) {
        SessionPrRef current = requireOwnedPrRef(accountId, prRefId);
        String nextState = (cmd != null && cmd.state() != null && !cmd.state().isBlank())
                ? cmd.state().trim().toLowerCase()
                : current.state();
        String nextCi = (cmd != null && cmd.ciStatus() != null && !cmd.ciStatus().isBlank())
                ? cmd.ciStatus().trim().toLowerCase()
                : current.ciStatus();
        Boolean nextMergeable = (cmd != null && cmd.mergeable() != null)
                ? cmd.mergeable()
                : current.mergeable();

        SessionPrRef updated = new SessionPrRef(
                current.id(), current.sessionId(), current.provider(), current.repoSlug(),
                current.prNumber(), current.prUrl(), nextState, nextCi, nextMergeable,
                Instant.now().toEpochMilli()
        );
        return prRepo.savePrRef(updated);
    }

    public SessionPrRef syncPrFromHost(String accountId, String prRefId, String authToken) {
        SessionPrRef current = requireOwnedPrRef(accountId, prRefId);
        if (gitHosting == null || !gitHosting.supports(current.prUrl())) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.pr.sync_unsupported",
                    "PR host does not support live sync");
        }
        GitHostingPort.PrSnapshot snap = gitHosting.fetchPullRequest(current.prUrl(), authToken);
        String nextState = (snap.state() != null && !snap.state().isBlank())
                ? snap.state().trim().toLowerCase()
                : current.state();
        String nextCi = (snap.ciStatus() != null && !snap.ciStatus().isBlank())
                ? snap.ciStatus().trim().toLowerCase()
                : current.ciStatus();
        SessionPrRef updated = new SessionPrRef(
                current.id(), current.sessionId(), current.provider(), current.repoSlug(),
                current.prNumber(), current.prUrl(), nextState, nextCi, snap.mergeable(),
                Instant.now().toEpochMilli()
        );
        return prRepo.savePrRef(updated);
    }

    public GithubObservation recordObservation(String accountId, String prRefId, RecordObservationCommand cmd) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        if (cmd == null || cmd.observationType() == null || cmd.observationType().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.pr.observation_type_required",
                    "observationType is required");
        }
        String payload = (cmd.payloadJson() == null || cmd.payloadJson().isBlank()) ? "{}" : cmd.payloadJson().trim();
        GithubObservation obs = new GithubObservation(
                "obs_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                ref.id(),
                cmd.observationType().trim(),
                payload,
                false,
                Instant.now().toEpochMilli()
        );
        return prRepo.saveObservation(obs);
    }

    public GithubObservation resolveObservation(String accountId, String prRefId, String obsId) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        GithubObservation obs = prRepo.findObservationByIdAndPrRefId(obsId, ref.id())
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.pr.observation_not_found",
                        "Observation not found"));
        return prRepo.saveObservation(new GithubObservation(
                obs.id(), obs.prRefId(), obs.observationType(), obs.payloadJson(), true, obs.createdAt()
        ));
    }

    public PrActionEvaluationView evaluatePrActions(String accountId, String prRefId) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        List<GithubObservation> observations = prRepo.findObservationsByPrRefId(ref.id());
        PrActionEvaluator.PrActionPlan plan = PrActionEvaluator.evaluate(ref, observations);
        int unresolved = (int) observations.stream().filter(o -> !o.resolved()).count();
        return new PrActionEvaluationView(ref, plan, unresolved);
    }

    public AutoReviewProjection upsertAutoReviewProjection(
            String accountId,
            String prRefId,
            String status,
            String summary
    ) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        AutoReviewProjection existing = prRepo.findAutoReviewProjectionByPrRefId(ref.id()).orElse(null);
        String id = existing != null
                ? existing.id()
                : "ar_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        AutoReviewProjection projection = new AutoReviewProjection(
                id,
                ref.sessionId(),
                ref.id(),
                status,
                summary,
                Instant.now().toEpochMilli()
        );
        return prRepo.saveAutoReviewProjection(projection);
    }

    public AutoReviewStartView startAutoReview(
            String accountId,
            String prRefId,
            StartAutoReviewCommand cmd
    ) {
        SessionPrRef ref = requireOwnedPrRef(accountId, prRefId);
        String workerId = (cmd != null && cmd.reviewerWorkerId() != null && !cmd.reviewerWorkerId().isBlank())
                ? cmd.reviewerWorkerId().trim()
                : "reviewer_default";
        long now = Instant.now().toEpochMilli();
        ReviewStartReceipt receipt = orcaRepo.saveReviewStartReceipt(new ReviewStartReceipt(
                "rcpt_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16),
                ref.sessionId(),
                workerId,
                "started",
                now
        ));
        AutoReviewProjection projection = upsertAutoReviewProjection(
                accountId, ref.id(), "in_progress", null
        );
        return new AutoReviewStartView(receipt, projection);
    }

    public AutoReviewCompleteView completeAutoReview(
            String accountId,
            String prRefId,
            CompleteAutoReviewCommand cmd
    ) {
        if (cmd == null || cmd.verdict() == null || cmd.verdict().isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.pr.verdict_required",
                    "verdict is required");
        }
        String verdict = cmd.verdict().trim().toLowerCase();
        AutoReviewProjection projection = upsertAutoReviewProjection(
                accountId, prRefId, verdict, cmd.summary()
        );
        GithubObservation recorded = null;
        if ("changes_requested".equals(verdict)) {
            String safeSummary = cmd.summary() == null ? "" : cmd.summary().replace("\"", "'");
            recorded = recordObservation(
                    accountId,
                    prRefId,
                    new RecordObservationCommand("review_comment", "{\"summary\":\"" + safeSummary + "\"}")
            );
        }
        return new AutoReviewCompleteView(projection, recorded);
    }

    protected SessionPrRef requireOwnedPrRef(String accountId, String prRefId) {
        SessionPrRef ref = prRepo.findPrRefById(prRefId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.pr.not_found",
                        "PR reference not found"));
        sessionRepo.findByIdAndAccountId(ref.sessionId(), accountId)
                .orElseThrow(() -> new DomainException(
                        ErrorCode.NOT_FOUND,
                        "error.pr.not_found",
                        "PR reference not found"));
        return ref;
    }
}
