package vip.mate.mateone.application.marketplace;

import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.domain.marketplace.SkillRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public class MarketplaceApplicationService {

    public record PublishSkillCommand(
            String slug,
            String name,
            String summary,
            String contentMarkdown,
            String tagsJson,
            String author
    ) {
    }

    private final SkillRepository skillRepository;

    public MarketplaceApplicationService(SkillRepository skillRepository) {
        this.skillRepository = skillRepository;
    }

    public SkillRecord publishSkill(String fallbackAuthor, PublishSkillCommand cmd) {
        if (cmd == null || cmd.slug() == null || cmd.slug().isBlank()
                || cmd.name() == null || cmd.name().isBlank()
                || cmd.contentMarkdown() == null || cmd.contentMarkdown().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "slug, name, and contentMarkdown are required");
        }
        String slug = cmd.slug().trim().toLowerCase();
        if (skillRepository.findBySlug(slug).isPresent()) {
            throw new DomainException(ErrorCode.CONFLICT, "Skill slug already exists: " + slug);
        }
        String author = (cmd.author() != null && !cmd.author().isBlank())
                ? cmd.author().trim()
                : (fallbackAuthor == null || fallbackAuthor.isBlank() ? "mateone" : fallbackAuthor);
        String summary = (cmd.summary() != null && !cmd.summary().isBlank())
                ? cmd.summary().trim()
                : cmd.name().trim();
        String tags = (cmd.tagsJson() == null || cmd.tagsJson().isBlank()) ? "[]" : cmd.tagsJson();
        SkillRecord record = new SkillRecord(
                UUID.randomUUID().toString(),
                slug,
                cmd.name().trim(),
                summary,
                cmd.contentMarkdown(),
                tags,
                author,
                0L,
                Instant.now().toEpochMilli()
        );
        return skillRepository.save(record);
    }

    public List<SkillRecord> listSkills(String query) {
        return (query == null || query.isBlank())
                ? skillRepository.listAll()
                : skillRepository.search(query);
    }

    public SkillRecord getSkillBySlug(String slug) {
        return skillRepository.findBySlug(slug)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + slug));
    }

    public SkillRecord installSkill(String idOrSlug) {
        SkillRecord existing = skillRepository.findById(idOrSlug)
                .or(() -> skillRepository.findBySlug(idOrSlug))
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + idOrSlug));
        return skillRepository.save(existing.withDownloads(existing.downloads() + 1L));
    }

    public void deleteSkill(String id) {
        SkillRecord existing = skillRepository.findById(id)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Skill not found: " + id));
        skillRepository.deleteById(existing.id());
    }
}
