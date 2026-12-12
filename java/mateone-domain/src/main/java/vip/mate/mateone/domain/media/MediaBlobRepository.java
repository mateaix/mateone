package vip.mate.mateone.domain.media;

import java.util.List;
import java.util.Optional;

public interface MediaBlobRepository {

    MediaBlob save(MediaBlob blob);

    Optional<MediaBlob> findByIdAndAccountId(String id, String accountId);

    List<MediaBlob> findByAccountId(String accountId);

    void deleteByIdAndAccountId(String id, String accountId);
}
