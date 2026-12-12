package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.session.SessionApplicationService;
import vip.mate.mateone.interfaces.web.ApiResponse;

@RestController
@RequestMapping("/api/v1/shares")
public class PublicShareController {

    private final SessionApplicationService sessionService;

    public PublicShareController(SessionApplicationService sessionService) {
        this.sessionService = sessionService;
    }

    @GetMapping("/{token}")
    public ApiResponse<SessionApplicationService.PublicShareView> resolve(@PathVariable("token") String token) {
        return ApiResponse.ok(sessionService.resolvePublicShare(token));
    }
}
