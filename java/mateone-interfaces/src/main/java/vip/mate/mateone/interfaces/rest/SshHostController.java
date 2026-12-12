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
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/ssh-hosts")
public class SshHostController {

    private final DeviceApplicationService deviceService;

    public SshHostController(DeviceApplicationService deviceService) {
        this.deviceService = deviceService;
    }

    @GetMapping
    public ApiResponse<List<DeviceApplicationService.SshHostView>> listHosts() {
        return ApiResponse.ok(deviceService.listSshHosts(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<DeviceApplicationService.SshHostView> createHost(
            @RequestBody DeviceApplicationService.UpsertSshHostCommand cmd
    ) {
        return ApiResponse.ok(deviceService.createSshHost(AuthContext.requireAccountId(), cmd));
    }

    @PutMapping("/{id}")
    public ApiResponse<DeviceApplicationService.SshHostView> updateHost(
            @PathVariable("id") String id,
            @RequestBody DeviceApplicationService.UpsertSshHostCommand cmd
    ) {
        return ApiResponse.ok(deviceService.updateSshHost(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteHost(@PathVariable("id") String id) {
        deviceService.deleteSshHost(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/{id}/test")
    public ApiResponse<DeviceApplicationService.SshConnectionTestResult> testConnection(
            @PathVariable("id") String id
    ) {
        return ApiResponse.ok(deviceService.testSshConnection(AuthContext.requireAccountId(), id));
    }
}
