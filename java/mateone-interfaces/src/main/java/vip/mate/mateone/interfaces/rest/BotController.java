package vip.mate.mateone.interfaces.rest;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import vip.mate.mateone.application.bot.BotApplicationService;
import vip.mate.mateone.domain.bot.BotProfile;
import vip.mate.mateone.interfaces.web.ApiResponse;
import vip.mate.mateone.interfaces.web.AuthContext;

import java.util.List;

@RestController
@RequestMapping("/api/v1/bots")
public class BotController {

    public record ImportMarkdownRequest(String markdown) {
    }

    private final BotApplicationService botService;

    public BotController(BotApplicationService botService) {
        this.botService = botService;
    }

    @GetMapping
    public ApiResponse<List<BotProfile>> listBots() {
        return ApiResponse.ok(botService.listBots(AuthContext.requireAccountId()));
    }

    @PostMapping
    public ApiResponse<BotProfile> createBot(@RequestBody BotApplicationService.UpsertBotCommand cmd) {
        return ApiResponse.ok(botService.createBot(AuthContext.requireAccountId(), cmd));
    }

    @GetMapping("/{id}")
    public ApiResponse<BotProfile> getBot(@PathVariable("id") String id) {
        return ApiResponse.ok(botService.getBot(AuthContext.requireAccountId(), id));
    }

    @PutMapping("/{id}")
    public ApiResponse<BotProfile> updateBot(
            @PathVariable("id") String id,
            @RequestBody BotApplicationService.UpsertBotCommand cmd
    ) {
        return ApiResponse.ok(botService.updateBot(AuthContext.requireAccountId(), id, cmd));
    }

    @DeleteMapping("/{id}")
    public ApiResponse<Void> deleteBot(@PathVariable("id") String id) {
        botService.deleteBot(AuthContext.requireAccountId(), id);
        return ApiResponse.ok(null);
    }

    @PostMapping("/import")
    public ApiResponse<BotProfile> importMarkdown(@RequestBody ImportMarkdownRequest req) {
        String md = req != null ? req.markdown() : null;
        return ApiResponse.ok(botService.importBotMarkdown(AuthContext.requireAccountId(), md));
    }
}
