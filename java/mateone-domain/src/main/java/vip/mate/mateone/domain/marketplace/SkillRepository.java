package vip.mate.mateone.domain.marketplace;

import java.util.List;
import java.util.Optional;

public interface SkillRepository {

    SkillRecord save(SkillRecord skill);

    Optional<SkillRecord> findById(String id);

    Optional<SkillRecord> findBySlug(String slug);

    List<SkillRecord> listAll();

    List<SkillRecord> search(String query);

    void deleteById(String id);
}
