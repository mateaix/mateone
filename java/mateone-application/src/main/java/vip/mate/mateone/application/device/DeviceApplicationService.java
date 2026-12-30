package vip.mate.mateone.application.device;

import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.device.CloudComputer;
import vip.mate.mateone.domain.device.CloudComputerRepository;
import vip.mate.mateone.domain.device.DeviceSyncKeyBundle;
import vip.mate.mateone.domain.device.SshHost;
import vip.mate.mateone.domain.device.SshHostRepository;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.net.InetSocketAddress;
import java.net.Socket;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class DeviceApplicationService {

    public record RegisterDeviceCommand(
            String deviceName,
            String platform,
            String appVersion,
            String deviceInfoJson,
            Boolean remoteControlEnabled,
            Boolean remoteDesktopEnabled
    ) {
    }

    public record HeartbeatCommand(Boolean busy, Boolean online) {
    }

    public record UpdatePermissionsCommand(Boolean remoteControlEnabled, Boolean remoteDesktopEnabled) {
    }

    public record UpdateDeviceCommand(
            String deviceName,
            String appVersion,
            String deviceInfoJson,
            Boolean remoteControlEnabled,
            Boolean remoteDesktopEnabled
    ) {
    }

    public record DeviceStatusView(
            String id,
            String deviceName,
            String platform,
            String appVersion,
            boolean remoteControlEnabled,
            boolean remoteDesktopEnabled,
            boolean online,
            boolean effectiveOnline,
            boolean busy,
            long lastSeenAt,
            long staleSeconds
    ) {
    }

    public record DeviceFleetSummary(
            int totalCount,
            int onlineCount,
            int busyCount,
            List<DeviceStatusView> devices
    ) {
    }

    public record ClaimPairingCommand(String pairingToken, String deviceName, String platform) {
    }

    public record UpsertSshHostCommand(
            String alias,
            String hostname,
            Integer port,
            String username,
            String authMethod,
            String credentials
    ) {
    }

    public record SshHostView(
            String id,
            String alias,
            String hostname,
            int port,
            String username,
            String authMethod,
            String credentialsMasked,
            String status,
            Long lastConnectedAt,
            long createdAt
    ) {
    }

    public record SshConnectionTestResult(
            String id,
            boolean reachable,
            long latencyMs,
            String status,
            String detail
    ) {
    }

    public record ProvisionCloudComputerCommand(
            String name,
            String region,
            String spec,
            String endpointUrl
    ) {
    }

    private final DeviceRepository deviceRepo;
    private final SshHostRepository sshHostRepo;
    private final CloudComputerRepository cloudRepo;
    private final SecretVaultPort secretVault;

    public DeviceApplicationService(
            DeviceRepository deviceRepo,
            SshHostRepository sshHostRepo,
            CloudComputerRepository cloudRepo,
            SecretVaultPort secretVault
    ) {
        this.deviceRepo = deviceRepo;
        this.sshHostRepo = sshHostRepo;
        this.cloudRepo = cloudRepo;
        this.secretVault = secretVault;
    }

    public List<Device> listDevices(String accountId) {
        return deviceRepo.findByAccountId(accountId);
    }

    public DeviceFleetSummary getDeviceFleetSummary(String accountId) {
        long now = Instant.now().toEpochMilli();
        long freshnessWindowMs = 300_000L; // 5 minutes
        List<Device> devices = deviceRepo.findByAccountId(accountId);
        List<DeviceStatusView> views = new java.util.ArrayList<>(devices.size());
        int onlineCount = 0;
        int busyCount = 0;
        for (Device d : devices) {
            long ageMs = Math.max(0L, now - d.lastSeenAt());
            boolean effectiveOnline = d.online() && ageMs <= freshnessWindowMs;
            boolean effectiveBusy = effectiveOnline && d.busy();
            if (effectiveOnline) onlineCount++;
            if (effectiveBusy) busyCount++;
            views.add(new DeviceStatusView(
                    d.id(), d.deviceName(), d.platform(), d.appVersion(),
                    d.remoteControlEnabled(), d.remoteDesktopEnabled(),
                    d.online(), effectiveOnline, d.busy(), d.lastSeenAt(), ageMs / 1000L
            ));
        }
        return new DeviceFleetSummary(devices.size(), onlineCount, busyCount, views);
    }

    public Device updateDevice(String accountId, String deviceId, UpdateDeviceCommand cmd) {
        Device d = requireOwnedDevice(accountId, deviceId);
        if (cmd == null) return d;
        String nextName = (cmd.deviceName() != null && !cmd.deviceName().isBlank())
                ? cmd.deviceName().trim() : d.deviceName();
        String nextVer = (cmd.appVersion() != null && !cmd.appVersion().isBlank())
                ? cmd.appVersion().trim() : d.appVersion();
        String nextInfo = (cmd.deviceInfoJson() != null && !cmd.deviceInfoJson().isBlank())
                ? cmd.deviceInfoJson() : d.deviceInfoJson();
        boolean rc = cmd.remoteControlEnabled() != null ? cmd.remoteControlEnabled() : d.remoteControlEnabled();
        boolean rd = cmd.remoteDesktopEnabled() != null ? cmd.remoteDesktopEnabled() : d.remoteDesktopEnabled();
        Device updated = new Device(
                d.id(), d.accountId(), nextName, d.platform(), nextVer,
                nextInfo, rc, rd, d.online(), d.busy(),
                Instant.now().toEpochMilli(), d.pairingToken(), d.createdAt()
        );
        return deviceRepo.save(updated);
    }

    public Device disconnectDevice(String accountId, String deviceId) {
        Device d = requireOwnedDevice(accountId, deviceId);
        Device updated = new Device(
                d.id(), d.accountId(), d.deviceName(), d.platform(), d.appVersion(),
                d.deviceInfoJson(), d.remoteControlEnabled(), d.remoteDesktopEnabled(),
                false, false, Instant.now().toEpochMilli(), d.pairingToken(), d.createdAt()
        );
        return deviceRepo.save(updated);
    }

    public Device registerDevice(String accountId, RegisterDeviceCommand cmd) {
        if (cmd == null || cmd.deviceName() == null || cmd.deviceName().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.device.name_required", "deviceName is required");
        }
        long now = Instant.now().toEpochMilli();
        Device device = new Device(
                "dev_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                accountId,
                cmd.deviceName().trim(),
                cmd.platform() != null && !cmd.platform().isBlank() ? cmd.platform().trim() : "macos",
                cmd.appVersion() != null && !cmd.appVersion().isBlank() ? cmd.appVersion().trim() : "0.3.4-SNAPSHOT",
                cmd.deviceInfoJson() != null && !cmd.deviceInfoJson().isBlank() ? cmd.deviceInfoJson() : "{}",
                Boolean.TRUE.equals(cmd.remoteControlEnabled()),
                Boolean.TRUE.equals(cmd.remoteDesktopEnabled()),
                true,
                false,
                now,
                null,
                now
        );
        return deviceRepo.save(device);
    }

    public Device heartbeat(String accountId, String deviceId, HeartbeatCommand cmd) {
        Device d = requireOwnedDevice(accountId, deviceId);
        long now = Instant.now().toEpochMilli();
        Device updated = new Device(
                d.id(), d.accountId(), d.deviceName(), d.platform(), d.appVersion(),
                d.deviceInfoJson(), d.remoteControlEnabled(), d.remoteDesktopEnabled(),
                cmd != null && cmd.online() != null ? cmd.online() : true,
                cmd != null && cmd.busy() != null ? cmd.busy() : d.busy(),
                now, d.pairingToken(), d.createdAt()
        );
        return deviceRepo.save(updated);
    }

    public Device issuePairingToken(String accountId, String deviceId) {
        Device d = requireOwnedDevice(accountId, deviceId);
        String token = "pair_" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);
        Device updated = new Device(
                d.id(), d.accountId(), d.deviceName(), d.platform(), d.appVersion(),
                d.deviceInfoJson(), d.remoteControlEnabled(), d.remoteDesktopEnabled(),
                d.online(), d.busy(), Instant.now().toEpochMilli(), token, d.createdAt()
        );
        return deviceRepo.save(updated);
    }

    public Device claimPairingToken(ClaimPairingCommand cmd) {
        if (cmd == null || cmd.pairingToken() == null || cmd.pairingToken().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.device.pairing_token_required", "pairingToken is required");
        }
        Device host = deviceRepo.findByPairingToken(cmd.pairingToken().trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.device.invalid_pairing_token", "Invalid pairing token"));
        // Clear host token after single-use pairing claim
        long now = Instant.now().toEpochMilli();
        deviceRepo.save(new Device(
                host.id(), host.accountId(), host.deviceName(), host.platform(), host.appVersion(),
                host.deviceInfoJson(), host.remoteControlEnabled(), host.remoteDesktopEnabled(),
                host.online(), host.busy(), now, null, host.createdAt()
        ));
        String name = (cmd.deviceName() == null || cmd.deviceName().isBlank()) ? "Paired Device" : cmd.deviceName().trim();
        String plat = (cmd.platform() == null || cmd.platform().isBlank()) ? "ios" : cmd.platform().trim();
        return registerDevice(host.accountId(), new RegisterDeviceCommand(
                name, plat, "0.3.4-SNAPSHOT", "{}", false, false
        ));
    }

    public Device updateRemotePermissions(String accountId, String deviceId, UpdatePermissionsCommand cmd) {
        Device d = requireOwnedDevice(accountId, deviceId);
        boolean rc = cmd != null && cmd.remoteControlEnabled() != null
                ? cmd.remoteControlEnabled() : d.remoteControlEnabled();
        boolean rd = cmd != null && cmd.remoteDesktopEnabled() != null
                ? cmd.remoteDesktopEnabled() : d.remoteDesktopEnabled();
        Device updated = new Device(
                d.id(), d.accountId(), d.deviceName(), d.platform(), d.appVersion(),
                d.deviceInfoJson(), rc, rd, d.online(), d.busy(),
                Instant.now().toEpochMilli(), d.pairingToken(), d.createdAt()
        );
        return deviceRepo.save(updated);
    }

    public void revokeDevice(String accountId, String deviceId) {
        deviceRepo.deleteByIdAndAccountId(deviceId, accountId);
    }

    public List<SshHostView> listSshHosts(String accountId) {
        return sshHostRepo.findByAccountId(accountId).stream()
                .map(this::toSshHostView)
                .toList();
    }

    public SshHostView createSshHost(String accountId, UpsertSshHostCommand cmd) {
        if (cmd == null || cmd.alias() == null || cmd.alias().isBlank()
                || cmd.hostname() == null || cmd.hostname().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.device.ssh_fields_required", "alias and hostname are required");
        }
        long now = Instant.now().toEpochMilli();
        String encrypted = (cmd.credentials() != null && !cmd.credentials().isBlank())
                ? secretVault.encrypt(cmd.credentials())
                : "";
        int port = (cmd.port() != null && cmd.port() > 0 && cmd.port() <= 65535) ? cmd.port() : 22;
        String user = (cmd.username() == null || cmd.username().isBlank()) ? "root" : cmd.username().trim();
        String auth = (cmd.authMethod() == null || cmd.authMethod().isBlank()) ? "key" : cmd.authMethod().trim();

        SshHost host = new SshHost(
                "ssh_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                accountId,
                cmd.alias().trim(),
                cmd.hostname().trim(),
                port,
                user,
                auth,
                encrypted,
                "configured",
                null,
                now
        );
        return toSshHostView(sshHostRepo.save(host));
    }

    public SshHostView updateSshHost(String accountId, String hostId, UpsertSshHostCommand cmd) {
        SshHost existing = sshHostRepo.findByIdAndAccountId(hostId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.device.ssh_not_found", "SSH host not found"));
        String encrypted = (cmd != null && cmd.credentials() != null && !cmd.credentials().isBlank())
                ? secretVault.encrypt(cmd.credentials())
                : existing.credentialsEncrypted();
        SshHost updated = new SshHost(
                existing.id(),
                accountId,
                cmd != null && cmd.alias() != null && !cmd.alias().isBlank() ? cmd.alias().trim() : existing.alias(),
                cmd != null && cmd.hostname() != null && !cmd.hostname().isBlank() ? cmd.hostname().trim() : existing.hostname(),
                cmd != null && cmd.port() != null && cmd.port() > 0 && cmd.port() <= 65535 ? cmd.port() : existing.port(),
                cmd != null && cmd.username() != null && !cmd.username().isBlank() ? cmd.username().trim() : existing.username(),
                cmd != null && cmd.authMethod() != null && !cmd.authMethod().isBlank() ? cmd.authMethod().trim() : existing.authMethod(),
                encrypted,
                existing.status(),
                existing.lastConnectedAt(),
                existing.createdAt()
        );
        return toSshHostView(sshHostRepo.save(updated));
    }

    public void deleteSshHost(String accountId, String hostId) {
        sshHostRepo.deleteByIdAndAccountId(hostId, accountId);
    }

    public SshConnectionTestResult testSshConnection(String accountId, String hostId) {
        SshHost host = sshHostRepo.findByIdAndAccountId(hostId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.device.ssh_not_found", "SSH host not found"));
        long start = System.currentTimeMillis();
        boolean reachable;
        String detail;
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host.hostname(), host.port()), 350);
            reachable = true;
            detail = "tcp_reachable";
        } catch (Exception ex) {
            reachable = false;
            detail = ex.getClass().getSimpleName();
        }
        long latency = Math.max(1L, System.currentTimeMillis() - start);
        String nextStatus = reachable ? "connected" : "unreachable";
        Long lastConn = reachable ? Long.valueOf(Instant.now().toEpochMilli()) : host.lastConnectedAt();
        sshHostRepo.save(new SshHost(
                host.id(), host.accountId(), host.alias(), host.hostname(),
                host.port(), host.username(), host.authMethod(), host.credentialsEncrypted(),
                nextStatus, lastConn, host.createdAt()
        ));
        return new SshConnectionTestResult(host.id(), reachable, latency, nextStatus, detail);
    }

    private SshHostView toSshHostView(SshHost h) {
        String plain = (h.credentialsEncrypted() == null || h.credentialsEncrypted().isEmpty())
                ? ""
                : secretVault.decrypt(h.credentialsEncrypted());
        return new SshHostView(
                h.id(), h.alias(), h.hostname(), h.port(), h.username(), h.authMethod(),
                secretVault.mask(plain), h.status(), h.lastConnectedAt(), h.createdAt()
        );
    }

    public List<CloudComputer> listCloudComputers(String accountId) {
        return cloudRepo.findByAccountId(accountId);
    }

    public CloudComputer provisionCloudComputer(String accountId, ProvisionCloudComputerCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.device.cloud_name_required", "Cloud computer name is required");
        }
        String id = "cc_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String region = (cmd.region() == null || cmd.region().isBlank()) ? "global" : cmd.region().trim();
        String spec = (cmd.spec() == null || cmd.spec().isBlank()) ? "8c-32g-nvme" : cmd.spec().trim();
        String endpoint = (cmd.endpointUrl() == null || cmd.endpointUrl().isBlank())
                ? "https://cloud.mateone.dev/instances/" + id
                : cmd.endpointUrl().trim();
        CloudComputer cc = new CloudComputer(
                id, accountId, cmd.name().trim(), region, spec, "stopped", endpoint,
                Instant.now().toEpochMilli()
        );
        return cloudRepo.save(cc);
    }

    public CloudComputer setCloudComputerStatus(String accountId, String computerId, String nextStatus) {
        CloudComputer existing = cloudRepo.findByIdAndAccountId(computerId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.device.cloud_not_found", "Cloud computer not found"));
        CloudComputer updated = new CloudComputer(
                existing.id(), existing.accountId(), existing.name(), existing.region(),
                existing.spec(), nextStatus, existing.endpointUrl(), existing.createdAt()
        );
        return cloudRepo.save(updated);
    }

    public void deleteCloudComputer(String accountId, String computerId) {
        cloudRepo.deleteByIdAndAccountId(computerId, accountId);
    }

    public DeviceSyncKeyBundle rotateSyncKey(String accountId, String deviceId, String publicKeyBase64, String algorithm) {
        if (publicKeyBase64 == null || publicKeyBase64.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.device.public_key_required", "publicKeyBase64 is required");
        }
        Device d = requireOwnedDevice(accountId, deviceId);
        int nextVersion = DeviceSyncKeyBundle.fromDeviceInfoJson(d.id(), d.deviceInfoJson())
                .map(prev -> prev.keyVersion() + 1)
                .orElse(1);
        long now = Instant.now().toEpochMilli();
        String alg = (algorithm == null || algorithm.isBlank()) ? "X25519" : algorithm.trim();
        DeviceSyncKeyBundle bundle = new DeviceSyncKeyBundle(
                d.id(),
                alg,
                publicKeyBase64.trim(),
                DeviceSyncKeyBundle.sha256Fingerprint(publicKeyBase64.trim()),
                nextVersion,
                now
        );
        deviceRepo.save(new Device(
                d.id(), d.accountId(), d.deviceName(), d.platform(), d.appVersion(),
                bundle.toDeviceInfoJson(), d.remoteControlEnabled(), d.remoteDesktopEnabled(),
                d.online(), d.busy(), now, d.pairingToken(), d.createdAt()
        ));
        return bundle;
    }

    public List<DeviceSyncKeyBundle> listAccountSyncKeys(String accountId) {
        return deviceRepo.findByAccountId(accountId).stream()
                .map(d -> DeviceSyncKeyBundle.fromDeviceInfoJson(d.id(), d.deviceInfoJson()))
                .flatMap(java.util.Optional::stream)
                .toList();
    }

    protected Device requireOwnedDevice(String accountId, String deviceId) {
        return deviceRepo.findByIdAndAccountId(deviceId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.device.not_found", "Device not found"));
    }
}
