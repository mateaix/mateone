package vip.mate.mateone.infrastructure.git;

import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Component;
import vip.mate.mateone.application.port.GitHostingPort;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.util.List;
import java.util.Map;

@Primary
@Component
public class CompositeGitHostingClient implements GitHostingPort {

    private final List<GitHostingPort> delegates;

    public CompositeGitHostingClient(GitHubRestClient github, GitLabRestClient gitlab) {
        this.delegates = List.of(github, gitlab);
    }

    @Override
    public boolean supports(String prUrl) {
        return delegates.stream().anyMatch(d -> d.supports(prUrl));
    }

    @Override
    public ParsedPrRef parsePrUrl(String prUrl) {
        return delegates.stream()
                .filter(d -> d.supports(prUrl))
                .findFirst()
                .orElseThrow(() -> new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.git.unsupported_pr_url",
                        Map.of("prUrl", String.valueOf(prUrl)),
                        "Unsupported PR/MR URL: " + prUrl))
                .parsePrUrl(prUrl);
    }

    @Override
    public PrSnapshot fetchPullRequest(String prUrl, String authToken) {
        return delegates.stream()
                .filter(d -> d.supports(prUrl))
                .findFirst()
                .orElseThrow(() -> new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.git.unsupported_pr_url",
                        Map.of("prUrl", String.valueOf(prUrl)),
                        "Unsupported PR/MR URL: " + prUrl))
                .fetchPullRequest(prUrl, authToken);
    }
}
