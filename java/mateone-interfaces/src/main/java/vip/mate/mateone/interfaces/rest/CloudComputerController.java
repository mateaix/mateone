package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.device.DeviceApplicationService;
import vip.mate.mateone.domain.device.CloudComputer;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/cloud-computers")
public class CloudComputerController {

    private final DeviceApplicationService deviceService;

    public CloudComputerController(DeviceApplicationService deviceService) {
        this.deviceService = deviceService;
    }

    @GetMapping
    public ApiResponse<List<CloudComputer>> list() {
        return ApiResponse.ok(deviceService.listCloudComputers(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<CloudComputer> provision(
            @RequestBody DeviceApplicationService.ProvisionCloudComputerCommand cmd
    ) {
        return ApiResponse.ok(deviceService.provisionCloudComputer(AuthContext.requireAccountId(), cmd));
    }

    @PostMapping("/{id}/start")
    public ApiResponse<CloudComputer> start(@PathVariable("id") String id) {
        return ApiResponse.ok(deviceService.setCloudComputerStatus(AuthContext.requireAccountId(), id, "running"));
    }

    @PostMapping("/{id}/stop")
    public ApiResponse<CloudComputer> stop(@PathVariable("id") String id) {
        return ApiResponse.ok(deviceService.setCloudComputerStatus(AuthContext.requireAccountId(), id, "stopped"));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> delete(@PathVariable("id") String id) {
        deviceService.deleteCloudComputer(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }
}
