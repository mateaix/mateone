package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.device.DeviceApplicationService;
import vip.mate.mateone.domain.device.DeviceSyncKeyBundle;
import vip.mate.mateone.domain.identity.Device;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/devices")
public class DeviceController {

    public record RotateSyncKeyRequest(String publicKeyBase64, String algorithm) {
    }

    private final DeviceApplicationService deviceService;

    public DeviceController(DeviceApplicationService deviceService) {
        this.deviceService = deviceService;
    }

    @GetMapping
    public ApiResponse<List<Device>> listDevices() {
        return ApiResponse.ok(deviceService.listDevices(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<Device> registerDevice(@RequestBody DeviceApplicationService.RegisterDeviceCommand cmd) {
        return ApiResponse.ok(deviceService.registerDevice(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/{id}/heartbeat")
    public ApiResponse<Device> heartbeat(
            @PathVariable("id") String id,
            @RequestBody(required = false) DeviceApplicationService.HeartbeatCommand cmd
    ) {
        return ApiResponse.ok(deviceService.heartbeat(AuthContext.requireAccountId(), id, cmd));
    }

    @PostMapping("/{id}/pairing-token")
    public ApiResponse<Device> issuePairingToken(@PathVariable("id") String id) {
        return ApiResponse.ok(deviceService.issuePairingToken(AuthContext.requireAccountId(), id));
    }

    @PostMapping("/pair")
    public ApiResponse<Device> claimPairingToken(@RequestBody DeviceApplicationService.ClaimPairingCommand cmd) {
        AuthContext.requireAccountId();
        return ApiResponse.ok(deviceService.claimPairingToken(cmd));
    }

    @PutMapping("/{id}/permissions")
    public ApiResponse<Device> updatePermissions(
            @PathVariable("id") String id,
            @RequestBody DeviceApplicationService.UpdatePermissionsCommand cmd
    ) {
        return ApiResponse.ok(deviceService.updateRemotePermissions(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> revokeDevice(@PathVariable("id") String id) {
        deviceService.revokeDevice(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/sync-key")
    public ApiResponse<DeviceSyncKeyBundle> rotateSyncKey(
            @PathVariable("id") String id,
            @RequestBody RotateSyncKeyRequest req
    ) {
        return ApiResponse.ok(deviceService.rotateSyncKey(
                AuthContext.requireAccountId(),
                id,
                req != null ? req.publicKeyBase64() : null,
                req != null ? req.algorithm() : null
        ));
    }

    @GetMapping("/sync-keys")
    public ApiResponse<List<DeviceSyncKeyBundle>> listSyncKeys() {
        return ApiResponse.ok(deviceService.listAccountSyncKeys(AuthContext.requireAccountId()));
    }
}
