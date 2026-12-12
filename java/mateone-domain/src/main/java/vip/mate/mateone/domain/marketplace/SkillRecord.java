package vip.mate.mateone.domain.marketplace;

public record SkillRecord(
        String id,
        String slug,
        String name,
        String summary,
        String contentMarkdown,
        String tagsJson,
        String author,
        long downloads,
        long createdAt
) {
    public SkillRecord withDownloads(long updatedDownloads) {
        return new SkillRecord(
                id,
                slug,
                name,
                summary,
                contentMarkdown,
                tagsJson,
                author,
                updatedDownloads,
                createdAt
        );
    }
}
