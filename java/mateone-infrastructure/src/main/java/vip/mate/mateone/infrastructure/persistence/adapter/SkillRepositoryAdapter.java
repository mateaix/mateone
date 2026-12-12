package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.marketplace.SkillRecord;
import vip.mate.mateone.domain.marketplace.SkillRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.SkillMapper;
import vip.mate.mateone.infrastructure.persistence.po.SkillPO;

import java.util.List;
import java.util.Optional;

@Repository
public class SkillRepositoryAdapter implements SkillRepository {

    private final SkillMapper mapper;

    public SkillRepositoryAdapter(SkillMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public SkillRecord save(SkillRecord skill) {
        SkillPO po = toPO(skill);
        if (mapper.selectById(skill.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return skill;
    }

    @Override
    public Optional<SkillRecord> findById(String id) {
        return Optional.ofNullable(mapper.selectById(id)).map(SkillRepositoryAdapter::toDomain);
    }

    @Override
    public Optional<SkillRecord> findBySlug(String slug) {
        SkillPO po = mapper.selectOne(new LambdaQueryWrapper<SkillPO>()
                .eq(SkillPO::getSlug, slug));
        return Optional.ofNullable(po).map(SkillRepositoryAdapter::toDomain);
    }

    @Override
    public List<SkillRecord> listAll() {
        return mapper.selectList(new LambdaQueryWrapper<SkillPO>()
                        .orderByDesc(SkillPO::getDownloads)
                        .orderByDesc(SkillPO::getCreatedAt))
                .stream()
                .map(SkillRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public List<SkillRecord> search(String query) {
        if (query == null || query.isBlank()) {
            return listAll();
        }
        String needle = query.trim().toLowerCase();
        return listAll().stream()
                .filter(s -> s.slug().toLowerCase().contains(needle)
                        || s.name().toLowerCase().contains(needle)
                        || s.summary().toLowerCase().contains(needle)
                        || (s.tagsJson() != null && s.tagsJson().toLowerCase().contains(needle)))
                .toList();
    }

    @Override
    public void deleteById(String id) {
        mapper.deleteById(id);
    }

    private static SkillPO toPO(SkillRecord skill) {
        SkillPO po = new SkillPO();
        po.setId(skill.id());
        po.setSlug(skill.slug());
        po.setName(skill.name());
        po.setSummary(skill.summary());
        po.setContentMarkdown(skill.contentMarkdown());
        po.setTagsJson(skill.tagsJson());
        po.setAuthor(skill.author());
        po.setDownloads(skill.downloads());
        po.setCreatedAt(skill.createdAt());
        return po;
    }

    private static SkillRecord toDomain(SkillPO po) {
        return new SkillRecord(
                po.getId(),
                po.getSlug(),
                po.getName(),
                po.getSummary(),
                po.getContentMarkdown(),
                po.getTagsJson(),
                po.getAuthor(),
                po.getDownloads(),
                po.getCreatedAt()
        );
    }
}
