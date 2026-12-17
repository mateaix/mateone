package vip.mate.mateone.infrastructure.git;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.GitHostingPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class GitLabRestClient implements GitHostingPort {

    private static final Pattern GITLAB_MR_URL =
            Pattern.compile("^https?://([^/]+)/(.+?)/-/merge_requests/(\\d+)(?:[/?#].*)?$");

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public GitLabRestClient(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    @Override
    public boolean supports(String prUrl) {
        if (prUrl == null) {
            return false;
        }
        return GITLAB_MR_URL.matcher(prUrl.trim()).matches();
    }

    @Override
    public ParsedPrRef parsePrUrl(String prUrl) {
        if (prUrl == null || prUrl.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.git.gitlab_url_required",
                    "GitLab MR URL is required");
        }
        Matcher m = GITLAB_MR_URL.matcher(prUrl.trim());
        if (!m.matches()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.git.gitlab_url_invalid",
                    Map.of("prUrl", String.valueOf(prUrl)),
                    "Invalid GitLab MR URL: " + prUrl);
        }
        String host = m.group(1);
        String projectPath = m.group(2);
        long iid = Long.parseLong(m.group(3));
        String normalized = "https://" + host + "/" + projectPath + "/-/merge_requests/" + iid;
        return new ParsedPrRef("gitlab", host, projectPath, iid, normalized);
    }

    @Override
    public PrSnapshot fetchPullRequest(String prUrl, String authToken) {
        ParsedPrRef ref = parsePrUrl(prUrl);
        String encodedProject = URLEncoder.encode(ref.repoSlug(), StandardCharsets.UTF_8);
        String apiBase = "https://" + ref.host() + "/api/v4/projects/" + encodedProject
                + "/merge_requests/" + ref.prNumber();
        JsonNode mrJson = getJson(apiBase, authToken);
        JsonNode pipelinesJson = getJson(apiBase + "/pipelines", authToken);
        JsonNode discussionsJson = getJson(apiBase + "/discussions", authToken);
        return mapMergeRequestJson(ref, mrJson, pipelinesJson, discussionsJson);
    }

    public PrSnapshot mapMergeRequestJson(
            ParsedPrRef ref,
            JsonNode mrJson,
            JsonNode pipelinesJson,
            JsonNode discussionsJson
    ) {
        String title = mrJson.path("title").asText("");
        String rawState = mrJson.path("state").asText("opened").toLowerCase();
        String state = "opened".equals(rawState) ? "open" : rawState;

        Boolean mergeable = resolveMergeable(mrJson);
        List<String> failingChecks = new ArrayList<>();
        String ciStatus = aggregatePipelineStatus(mrJson, pipelinesJson, failingChecks);
        int unresolvedComments = countUnresolvedDiscussions(discussionsJson);

        return new PrSnapshot(
                "gitlab",
                ref.repoSlug(),
                ref.prNumber(),
                ref.normalizedUrl(),
                title,
                state,
                ciStatus,
                mergeable,
                unresolvedComments,
                failingChecks
        );
    }

    private static Boolean resolveMergeable(JsonNode mrJson) {
        if (mrJson.hasNonNull("has_conflicts") && mrJson.get("has_conflicts").asBoolean(false)) {
            return Boolean.FALSE;
        }
        String detailed = mrJson.path("detailed_merge_status").asText("");
        if ("conflict".equalsIgnoreCase(detailed)) {
            return Boolean.FALSE;
        }
        if ("mergeable".equalsIgnoreCase(detailed)) {
            return Boolean.TRUE;
        }
        String mergeStatus = mrJson.path("merge_status").asText("");
        if ("cannot_be_merged".equalsIgnoreCase(mergeStatus)) {
            return Boolean.FALSE;
        }
        if ("can_be_merged".equalsIgnoreCase(mergeStatus)) {
            return Boolean.TRUE;
        }
        return null;
    }

    private static String aggregatePipelineStatus(
            JsonNode mrJson,
            JsonNode pipelinesJson,
            List<String> failingChecksOut
    ) {
        if (pipelinesJson != null && pipelinesJson.isArray() && !pipelinesJson.isEmpty()) {
            JsonNode latest = pipelinesJson.get(0);
            String status = latest.path("status").asText("unknown").toLowerCase();
            return mapPipelineStatus(status, "pipeline#" + latest.path("id").asText("latest"), failingChecksOut);
        }
        if (mrJson.has("head_pipeline") && mrJson.get("head_pipeline").isObject()) {
            JsonNode hp = mrJson.get("head_pipeline");
            String status = hp.path("status").asText("unknown").toLowerCase();
            return mapPipelineStatus(status, "head_pipeline#" + hp.path("id").asText(""), failingChecksOut);
        }
        return "unknown";
    }

    private static String mapPipelineStatus(String status, String label, List<String> failingChecksOut) {
        return switch (status) {
            case "success" -> "success";
            case "failed", "canceled" -> {
                if (failingChecksOut != null) {
                    failingChecksOut.add(label);
                }
                yield "failure";
            }
            case "running", "pending", "created", "waiting_for_resource", "preparing" -> "pending";
            default -> "unknown";
        };
    }

    private static int countUnresolvedDiscussions(JsonNode discussionsJson) {
        if (discussionsJson == null || !discussionsJson.isArray()) {
            return 0;
        }
        int unresolved = 0;
        for (JsonNode discussion : discussionsJson) {
            JsonNode notes = discussion.get("notes");
            if (notes != null && notes.isArray()) {
                for (JsonNode note : notes) {
                    if (note.path("resolvable").asBoolean(false) && !note.path("resolved").asBoolean(false)) {
                        unresolved++;
                        break;
                    }
                }
            }
        }
        return unresolved;
    }

    private JsonNode getJson(String url, String authToken) {
        try {
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofSeconds(15))
                    .header("Accept", "application/json")
                    .GET();
            if (authToken != null && !authToken.isBlank()) {
                req.header("PRIVATE-TOKEN", authToken.trim());
            }
            HttpResponse<String> resp = httpClient.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                throw new DomainException(
                        ErrorCode.UPSTREAM_ERROR,
                        "error.git.gitlab_api_http",
                        Map.of("status", String.valueOf(resp.statusCode())),
                        "GitLab API HTTP " + resp.statusCode());
            }
            return objectMapper.readTree(resp.body());
        } catch (DomainException e) {
            throw e;
        } catch (Exception e) {
            throw new DomainException(
                    ErrorCode.UPSTREAM_ERROR,
                    "error.git.gitlab_call_failed",
                    Map.of("detail", String.valueOf(e.getMessage())),
                    "GitLab REST call failed: " + e.getMessage());
        }
    }
}
