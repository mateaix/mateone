package vip.mate.mateone.interfaces.rest;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.infrastructure.config.MateOneProperties;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;
import vip.mate.mateone.interfaces.web.LocaleContext;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record RegisterRequest(String username, String email, String password, String displayName, String region) {
    }

    public record LoginRequest(String username, String password) {
    }

    public record RefreshRequest(String refreshToken) {
    }

    public record LocalSkipRequest(String deviceName, String platform) {
    }

    private final AuthApplicationService authService;
    private final MateOneProperties properties;

    public AuthController(AuthApplicationService authService) {
        this(authService, new MateOneProperties());
    }

    @Autowired
    public AuthController(AuthApplicationService authService, MateOneProperties properties) {
        this.authService = authService;
        this.properties = properties != null ? properties : new MateOneProperties();
    }

    @PostMapping("/register")
    public ApiResponse<AuthApplicationService.AuthTokensResult> register(@RequestBody RegisterRequest req) {
        return ApiResponse.ok(authService.register(new AuthApplicationService.RegisterCommand(
                req.username(),
                req.email(),
                req.password(),
                req.displayName(),
                req.region(),
                LocaleContext.get().code()
        )));
    }

    @PostMapping("/login")
    public ApiResponse<AuthApplicationService.AuthTokensResult> login(@RequestBody LoginRequest req) {
        return ApiResponse.ok(authService.login(new AuthApplicationService.LoginCommand(
                req.username(),
                req.password()
        )));
    }

    @PostMapping("/refresh")
    public ApiResponse<AuthApplicationService.AuthTokensResult> refresh(@RequestBody RefreshRequest req) {
        return ApiResponse.ok(authService.refresh(req.refreshToken()));
    }

    @PostMapping("/local-skip")
    public ApiResponse<AuthApplicationService.AuthTokensResult> localSkip(
            @RequestBody(required = false) LocalSkipRequest req
    ) {
        if (properties.getSecurity() != null && !properties.getSecurity().isLocalSkipEnabled()) {
            throw new DomainException(
                    ErrorCode.FORBIDDEN,
                    ErrorCode.FORBIDDEN.messageKey(),
                    "Local skip login is disabled on this server"
            );
        }
        String deviceName = req != null ? req.deviceName() : null;
        String platform = req != null ? req.platform() : null;
        return ApiResponse.ok(authService.localSkip(new AuthApplicationService.LocalSkipCommand(
                deviceName, platform, LocaleContext.get().code()
        )));
    }

    @GetMapping("/me")
    public ApiResponse<AuthApplicationService.AccountProfile> me() {
        return ApiResponse.ok(authService.getProfile(AuthContext.requireAccountId()));
    }
}
