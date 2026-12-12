package vip.mate.mateone.application.device;

import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.domain.identity.DeviceRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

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

    public record ClaimPairingCommand(String pairingToken, String deviceName, String platform) {
    }

    private final DeviceRepository deviceRepo;

    public DeviceApplicationService(DeviceRepository deviceRepo) {
        this.deviceRepo = deviceRepo;
    }

    public List<Device> listDevices(String accountId) {
        return deviceRepo.findByAccountId(accountId);
    }

    public Device registerDevice(String accountId, RegisterDeviceCommand cmd) {
        if (cmd == null || cmd.deviceName() == null || cmd.deviceName().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "deviceName is required");
        }
        long now = Instant.now().toEpochMilli();
        Device device = new Device(
                "dev_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12),
                accountId,
                cmd.deviceName().trim(),
                cmd.platform() != null && !cmd.platform().isBlank() ? cmd.platform().trim() : "macos",
                cmd.appVersion() != null && !cmd.appVersion().isBlank() ? cmd.appVersion().trim() : "0.1.0",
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
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bad_request", "pairingToken is required");
        }
        Device host = deviceRepo.findByPairingToken(cmd.pairingToken().trim())
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "Invalid pairing token"));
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
                name, plat, "0.1.0", "{}", false, false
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

    protected Device requireOwnedDevice(String accountId, String deviceId) {
        return deviceRepo.findByIdAndAccountId(deviceId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.not_found", "Device not found"));
    }
}
