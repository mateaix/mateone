package vip.mate.mateone.application.bot;

import vip.mate.mateone.domain.bot.BotProfile;
import vip.mate.mateone.domain.bot.BotProfileRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

public class BotApplicationService {

    public record UpsertBotCommand(
            String name,
            String avatarJson,
            String rolePrompt,
            String systemInstructions,
            String defaultHarness,
            String defaultModel,
            String skillsJson,
            String toolsJson,
            Boolean isCloud
    ) {
    }

    private final BotProfileRepository botRepo;

    public BotApplicationService(BotProfileRepository botRepo) {
        this.botRepo = botRepo;
    }

    public BotProfile createBot(String accountId, UpsertBotCommand cmd) {
        if (cmd == null || cmd.name() == null || cmd.name().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot.name_required", "Bot name is required");
        }
        long now = Instant.now().toEpochMilli();
        String id = "bot_" + UUID.randomUUID().toString().replace("-", "").substring(0, 14);
        String harness = (cmd.defaultHarness() == null || cmd.defaultHarness().isBlank())
                ? "pi"
                : cmd.defaultHarness().trim();
        BotProfile profile = new BotProfile(
                id,
                accountId,
                cmd.name().trim(),
                defaultString(cmd.avatarJson(), "{}"),
                normalizeOptional(cmd.rolePrompt()),
                normalizeOptional(cmd.systemInstructions()),
                harness,
                normalizeOptional(cmd.defaultModel()),
                defaultString(cmd.skillsJson(), "[]"),
                defaultString(cmd.toolsJson(), "[]"),
                1,
                Boolean.TRUE.equals(cmd.isCloud()),
                now,
                now
        );
        return botRepo.save(profile);
    }

    public List<BotProfile> listBots(String accountId) {
        return botRepo.findByAccountId(accountId);
    }

    public BotProfile getBot(String accountId, String botId) {
        return botRepo.findByIdAndAccountId(botId, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "error.bot.not_found", Map.of("botId", botId), "Bot profile not found"));
    }

    public BotProfile updateBot(String accountId, String botId, UpsertBotCommand cmd) {
        BotProfile existing = getBot(accountId, botId);
        long now = Instant.now().toEpochMilli();
        BotProfile updated = new BotProfile(
                existing.id(),
                accountId,
                cmd != null && cmd.name() != null && !cmd.name().isBlank() ? cmd.name().trim() : existing.name(),
                cmd != null && cmd.avatarJson() != null ? cmd.avatarJson() : existing.avatarJson(),
                cmd != null && cmd.rolePrompt() != null ? normalizeOptional(cmd.rolePrompt()) : existing.rolePrompt(),
                cmd != null && cmd.systemInstructions() != null ? normalizeOptional(cmd.systemInstructions()) : existing.systemInstructions(),
                cmd != null && cmd.defaultHarness() != null && !cmd.defaultHarness().isBlank()
                        ? cmd.defaultHarness().trim()
                        : existing.defaultHarness(),
                cmd != null && cmd.defaultModel() != null ? normalizeOptional(cmd.defaultModel()) : existing.defaultModel(),
                cmd != null && cmd.skillsJson() != null ? cmd.skillsJson() : existing.skillsJson(),
                cmd != null && cmd.toolsJson() != null ? cmd.toolsJson() : existing.toolsJson(),
                existing.version() + 1,
                cmd != null && cmd.isCloud() != null ? cmd.isCloud() : existing.isCloud(),
                existing.createdAt(),
                now
        );
        return botRepo.save(updated);
    }

    public void deleteBot(String accountId, String botId) {
        botRepo.deleteByIdAndAccountId(botId, accountId);
    }

    public BotProfile importBotMarkdown(String accountId, String markdown) {
        if (markdown == null || markdown.isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "error.bot.markdown_required", "Markdown content is required");
        }
        String name = null;
        String harness = "pi";
        String model = null;
        String rolePrompt = null;
        String body = markdown.trim();

        if (body.startsWith("---")) {
            int endIdx = body.indexOf("\n---", 3);
            if (endIdx > 0) {
                String fm = body.substring(3, endIdx).trim();
                body = body.substring(endIdx + 4).trim();
                for (String line : fm.split("\\R")) {
                    int colon = line.indexOf(':');
                    if (colon <= 0) continue;
                    String key = line.substring(0, colon).trim().toLowerCase();
                    String val = line.substring(colon + 1).trim();
                    if (val.startsWith("\"") && val.endsWith("\"") && val.length() >= 2) {
                        val = val.substring(1, val.length() - 1);
                    }
                    switch (key) {
                        case "name", "title" -> name = val;
                        case "harness", "defaultharness", "default_harness" -> harness = val;
                        case "model", "defaultmodel", "default_model" -> model = val;
                        case "role", "roleprompt", "role_prompt", "description" -> rolePrompt = val;
                        default -> {
                        }
                    }
                }
            }
        }

        if (name == null || name.isBlank()) {
            for (String line : body.split("\\R")) {
                String trimmed = line.trim();
                if (trimmed.startsWith("# ")) {
                    name = trimmed.substring(2).trim();
                    break;
                }
            }
        }
        if (name == null || name.isBlank()) {
            name = "Imported Companion";
        }

        return createBot(accountId, new UpsertBotCommand(
                name,
                "{}",
                rolePrompt,
                body,
                harness,
                model,
                "[]",
                "[]",
                false
        ));
    }

    private static String normalizeOptional(String val) {
        return (val == null || val.isBlank()) ? null : val.trim();
    }

    private static String defaultString(String val, String fallback) {
        return (val == null || val.isBlank()) ? fallback : val;
    }
}
