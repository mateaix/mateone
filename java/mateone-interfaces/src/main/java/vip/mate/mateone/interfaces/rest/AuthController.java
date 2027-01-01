package vip.mate.mateone.interfaces.rest;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.auth.AuthApplicationService;
import vip.mate.mateone.application.auth.CloudAuthApplicationService;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;
import vip.mate.mateone.infrastructure.config.MateOneProperties;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;
import vip.mate.mateone.interfaces.web.LocaleContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record RegisterRequest(String username, String email, String password, String displayName, String region) {
    }

    public record LoginRequest(String username, String email, String identifier, String password) {
        public LoginRequest(String username, String password) {
            this(username, null, null, password);
        }
    }

    public record RefreshRequest(String refreshToken) {
    }

    public record LogoutRequest(String refreshToken, Boolean allSessions) {
    }

    public record ChangePasswordRequest(String currentPassword, String newPassword) {
    }

    public record PasswordResetRequestBody(String identifier, String email, String username) {
        String resolvedIdentifier() {
            if (identifier != null && !identifier.isBlank()) return identifier;
            if (email != null && !email.isBlank()) return email;
            return username;
        }
    }

    public record ConfirmPasswordResetRequest(String resetToken, String newPassword) {
    }

    public record UpdateProfileRequest(String displayName, String email, String region) {
    }

    public record LocalSkipRequest(String deviceName, String platform) {
    }

    public record DiscoveryRequest(String email) {
    }

    public record SsoDiscoveryRequest(String org, String domain) {
        String resolvedKey() {
            if (org != null && !org.isBlank()) return org;
            return domain;
        }
    }

    public record OtpRequestBody(String channel, String target, String email, String phone, String purpose) {
        String resolvedChannel() {
            if (channel != null && !channel.isBlank()) return channel;
            if (phone != null && !phone.isBlank()) return "phone";
            return "email";
        }

        String resolvedTarget() {
            if (target != null && !target.isBlank()) return target;
            if (phone != null && !phone.isBlank()) return phone;
            return email;
        }
    }

    public record OtpVerifyBody(String channel, String target, String email, String phone, String code, String purpose, String displayName) {
        String resolvedChannel() {
            if (channel != null && !channel.isBlank()) return channel;
            if (phone != null && !phone.isBlank()) return "phone";
            return "email";
        }

        String resolvedTarget() {
            if (target != null && !target.isBlank()) return target;
            if (phone != null && !phone.isBlank()) return phone;
            return email;
        }
    }

    public record QrDecisionBody(Boolean approve) {
    }

    public record QrPollBody(String pollSecret) {
    }

    public record ExchangeMembershipBody(String tenantId) {
    }

    private final AuthApplicationService authService;
    private final MateOneProperties properties;
    private final CloudAuthApplicationService cloudAuthService;

    public AuthController(AuthApplicationService authService) {
        this(authService, new MateOneProperties(), null);
    }

    public AuthController(AuthApplicationService authService, MateOneProperties properties) {
        this(authService, properties, null);
    }

    @Autowired
    public AuthController(
            AuthApplicationService authService,
            MateOneProperties properties,
            @Autowired(required = false) CloudAuthApplicationService cloudAuthService
    ) {
        this.authService = authService;
        this.properties = properties != null ? properties : new MateOneProperties();
        this.cloudAuthService = cloudAuthService;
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
                req.email(),
                req.identifier(),
                req.password()
        )));
    }

    @PostMapping("/refresh")
    public ApiResponse<AuthApplicationService.AuthTokensResult> refresh(@RequestBody RefreshRequest req) {
        return ApiResponse.ok(authService.refresh(req.refreshToken()));
    }

    @PostMapping("/logout")
    public ApiResponse<Void> logout(@RequestBody(required = false) LogoutRequest req) {
        authService.logout(
                AuthContext.requireAccountId(),
                new AuthApplicationService.LogoutCommand(
                        req != null ? req.refreshToken() : null,
                        req != null && Boolean.TRUE.equals(req.allSessions())
                )
        );
        return ApiResponse.ok(null);
    }

    @PostMapping("/logout-all")
    public ApiResponse<Void> logoutAll() {
        authService.logoutAll(AuthContext.requireAccountId());
        return ApiResponse.ok(null);
    }

    @PostMapping("/change-password")
    public ApiResponse<AuthApplicationService.AuthTokensResult> changePassword(
            @RequestBody ChangePasswordRequest req
    ) {
        return ApiResponse.ok(authService.changePassword(
                AuthContext.requireAccountId(),
                new AuthApplicationService.ChangePasswordCommand(
                        req != null ? req.currentPassword() : null,
                        req != null ? req.newPassword() : null
                )
        ));
    }

    @PostMapping("/password-reset/request")
    public ApiResponse<AuthApplicationService.PasswordResetRequestResult> requestPasswordReset(
            @RequestBody PasswordResetRequestBody req
    ) {
        return ApiResponse.ok(authService.requestPasswordReset(req != null ? req.resolvedIdentifier() : null));
    }

    @PostMapping("/password-reset/confirm")
    public ApiResponse<Void> confirmPasswordReset(@RequestBody ConfirmPasswordResetRequest req) {
        authService.confirmPasswordReset(new AuthApplicationService.ConfirmPasswordResetCommand(
                req != null ? req.resetToken() : null,
                req != null ? req.newPassword() : null
        ));
        return ApiResponse.ok(null);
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

    @PatchMapping("/me")
    public ApiResponse<AuthApplicationService.AccountProfile> updateMe(
            @RequestBody UpdateProfileRequest req
    ) {
        return ApiResponse.ok(authService.updateProfile(
                AuthContext.requireAccountId(),
                new AuthApplicationService.UpdateProfileCommand(
                        req != null ? req.displayName() : null,
                        req != null ? req.email() : null,
                        req != null ? req.region() : null
                )
        ));
    }

    @GetMapping("/providers")
    public ApiResponse<CloudAuthApplicationService.AuthProvidersView> getProviders() {
        return ApiResponse.ok(requireCloudAuth().getProviders());
    }

    @PostMapping("/discovery")
    public ApiResponse<CloudAuthApplicationService.LoginDiscoveryView> discover(
            @RequestBody DiscoveryRequest req
    ) {
        return ApiResponse.ok(requireCloudAuth().discoverByEmail(req != null ? req.email() : null));
    }

    @PostMapping("/sso/discovery")
    public ApiResponse<CloudAuthApplicationService.SsoOrgDiscoveryView> discoverSso(
            @RequestBody SsoDiscoveryRequest req
    ) {
        return ApiResponse.ok(requireCloudAuth().discoverSsoOrg(req != null ? req.resolvedKey() : null));
    }

    @GetMapping("/sso/connections")
    public ApiResponse<List<CloudAuthApplicationService.SsoConnectionView>> listSsoConnections() {
        requireAdmin();
        return ApiResponse.ok(requireCloudAuth().listSsoConnections());
    }

    @PostMapping("/sso/connections")
    public ApiResponse<CloudAuthApplicationService.SsoConnectionView> upsertSsoConnection(
            @RequestBody CloudAuthApplicationService.UpsertSsoConnectionCommand cmd
    ) {
        AuthContext.Principal admin = requireAdmin();
        return ApiResponse.ok(requireCloudAuth().upsertSsoConnection(admin.accountId(), cmd));
    }

    @DeleteMapping("/sso/connections/{id}")
    public ApiResponse<Void> deleteSsoConnection(@PathVariable("id") String id) {
        AuthContext.Principal admin = requireAdmin();
        requireCloudAuth().deleteSsoConnection(admin.accountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/otp/request")
    public ApiResponse<CloudAuthApplicationService.OtpRequestResult> requestOtp(
            @RequestBody OtpRequestBody req
    ) {
        if (req == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, ErrorCode.BAD_REQUEST.messageKey(), "OTP request body is required");
        }
        return ApiResponse.ok(requireCloudAuth().requestOtp(
                req.resolvedChannel(), req.resolvedTarget(), req.purpose()
        ));
    }

    @PostMapping("/otp/verify")
    public ApiResponse<AuthApplicationService.AuthTokensResult> verifyOtp(
            @RequestBody OtpVerifyBody req
    ) {
        if (req == null) {
            throw new DomainException(ErrorCode.BAD_REQUEST, ErrorCode.BAD_REQUEST.messageKey(), "OTP verify body is required");
        }
        return ApiResponse.ok(requireCloudAuth().verifyOtpAndLogin(
                new CloudAuthApplicationService.VerifyOtpCommand(
                        req.resolvedChannel(),
                        req.resolvedTarget(),
                        req.code(),
                        req.purpose(),
                        req.displayName(),
                        LocaleContext.get().code()
                )
        ));
    }

    @PostMapping("/qr/handoffs")
    public ApiResponse<CloudAuthApplicationService.QrHandoffCreatedView> createQrHandoff() {
        AuthContext.Principal principal = AuthContext.get();
        return ApiResponse.ok(requireCloudAuth().createQrHandoff(principal != null ? principal.accountId() : null));
    }

    @PostMapping("/qr/handoffs/{id}/claim")
    public ApiResponse<CloudAuthApplicationService.QrHandoffStateView> claimQrHandoff(
            @PathVariable("id") String id,
            @RequestBody CloudAuthApplicationService.ClaimQrHandoffCommand cmd
    ) {
        return ApiResponse.ok(requireCloudAuth().claimQrHandoff(id, cmd));
    }

    @GetMapping("/qr/handoffs/{id}/state")
    public ApiResponse<CloudAuthApplicationService.QrHandoffStateView> qrHandoffState(
            @PathVariable("id") String id
    ) {
        return ApiResponse.ok(requireCloudAuth().getQrHandoffState(id, AuthContext.requireAccountId()));
    }

    @PostMapping("/qr/handoffs/{id}/decision")
    public ApiResponse<CloudAuthApplicationService.QrHandoffStateView> decideQrHandoff(
            @PathVariable("id") String id,
            @RequestBody QrDecisionBody req
    ) {
        boolean approve = req != null && Boolean.TRUE.equals(req.approve());
        return ApiResponse.ok(requireCloudAuth().decideQrHandoff(id, AuthContext.requireAccountId(), approve));
    }

    @PostMapping("/qr/handoffs/{id}/poll")
    public ApiResponse<CloudAuthApplicationService.QrHandoffPollView> pollQrHandoff(
            @PathVariable("id") String id,
            @RequestBody QrPollBody req
    ) {
        return ApiResponse.ok(requireCloudAuth().pollQrHandoff(id, req != null ? req.pollSecret() : null));
    }

    @GetMapping("/memberships")
    public ApiResponse<List<CloudAuthApplicationService.AccountMembershipView>> listMemberships(
            @RequestHeader(value = "X-Tenant-Id", required = false) String tenantHeader
    ) {
        AuthContext.Principal principal = AuthContext.require();
        return ApiResponse.ok(requireCloudAuth().listMemberships(
                principal.accountId(), principal.effectiveTenantId(tenantHeader)
        ));
    }

    @PostMapping("/memberships/exchange")
    public ApiResponse<AuthApplicationService.AuthTokensResult> exchangeMembership(
            @RequestBody ExchangeMembershipBody req
    ) {
        return ApiResponse.ok(requireCloudAuth().exchangeMembershipToken(
                AuthContext.requireAccountId(), req != null ? req.tenantId() : null
        ));
    }

    private CloudAuthApplicationService requireCloudAuth() {
        if (cloudAuthService == null) {
            throw new DomainException(ErrorCode.INTERNAL_ERROR, ErrorCode.INTERNAL_ERROR.messageKey(), "Cloud auth service unavailable");
        }
        return cloudAuthService;
    }

    private static AuthContext.Principal requireAdmin() {
        AuthContext.Principal principal = AuthContext.require();
        if (!principal.isAdmin()) {
            throw new DomainException(ErrorCode.FORBIDDEN, ErrorCode.FORBIDDEN.messageKey(), "Admin role required");
        }
        return principal;
    }
}
