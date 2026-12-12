package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.media.MediaApplicationService;
import vip.mate.mateone.domain.media.MediaBlob;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/media")
public class MediaController {

    private final MediaApplicationService mediaService;

    public MediaController(MediaApplicationService mediaService) {
        this.mediaService = mediaService;
    }

    @GetMapping("/blobs")
    public ApiResponse<List<MediaBlob>> listBlobs() {
        return ApiResponse.ok(mediaService.listBlobs(AuthContext.requireAccountId()));
    }

    @PostMapping("/blobs")
    public ApiResponse<MediaBlob> registerBlob(
            @RequestBody MediaApplicationService.RegisterBlobCommand cmd
    ) {
        return ApiResponse.ok(mediaService.registerBlob(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/blobs/{id}")
    public ApiResponse<MediaBlob> getBlob(@PathVariable("id") String id) {
        return ApiResponse.ok(mediaService.getBlob(AuthContext.requireAccountId(), id));
    }

    @DeleteMapping("/blobs/{id}")
    public ApiResponse<Void> deleteBlob(@PathVariable("id") String id) {
        mediaService.deleteBlob(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/invocations")
    public ApiResponse<MediaApplicationService.MediaInvocationReceipt> recordInvocation(
            @RequestBody MediaApplicationService.RecordInvocationCommand cmd
    ) {
        return ApiResponse.ok(mediaService.recordGenerationInvocation(AuthContext.requireAccountId(), cmd));
    }
}
