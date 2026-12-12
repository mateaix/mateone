package vip.mate.mateone.infrastructure.persistence.adapter;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.springframework.stereotype.Repository;
import vip.mate.mateone.domain.media.MediaBlob;
import vip.mate.mateone.domain.media.MediaBlobRepository;
import vip.mate.mateone.infrastructure.persistence.mapper.MediaBlobMapper;
import vip.mate.mateone.infrastructure.persistence.po.MediaBlobPO;

import java.util.List;
import java.util.Optional;

@Repository
public class MediaBlobRepositoryAdapter implements MediaBlobRepository {

    private final MediaBlobMapper mapper;

    public MediaBlobRepositoryAdapter(MediaBlobMapper mapper) {
        this.mapper = mapper;
    }

    @Override
    public MediaBlob save(MediaBlob blob) {
        MediaBlobPO po = toPO(blob);
        if (mapper.selectById(blob.id()) == null) {
            mapper.insert(po);
        } else {
            mapper.updateById(po);
        }
        return blob;
    }

    @Override
    public Optional<MediaBlob> findByIdAndAccountId(String id, String accountId) {
        MediaBlobPO po = mapper.selectOne(new LambdaQueryWrapper<MediaBlobPO>()
                .eq(MediaBlobPO::getId, id)
                .eq(MediaBlobPO::getAccountId, accountId));
        return Optional.ofNullable(po).map(MediaBlobRepositoryAdapter::toDomain);
    }

    @Override
    public List<MediaBlob> findByAccountId(String accountId) {
        return mapper.selectList(new LambdaQueryWrapper<MediaBlobPO>()
                        .eq(MediaBlobPO::getAccountId, accountId)
                        .orderByDesc(MediaBlobPO::getCreatedAt))
                .stream()
                .map(MediaBlobRepositoryAdapter::toDomain)
                .toList();
    }

    @Override
    public void deleteByIdAndAccountId(String id, String accountId) {
        mapper.delete(new LambdaQueryWrapper<MediaBlobPO>()
                .eq(MediaBlobPO::getId, id)
                .eq(MediaBlobPO::getAccountId, accountId));
    }

    private static MediaBlobPO toPO(MediaBlob b) {
        MediaBlobPO po = new MediaBlobPO();
        po.setId(b.id());
        po.setAccountId(b.accountId());
        po.setMimeType(b.mimeType());
        po.setByteSize(b.byteSize());
        po.setStoragePath(b.storagePath());
        po.setCreatedAt(b.createdAt());
        return po;
    }

    private static MediaBlob toDomain(MediaBlobPO po) {
        return new MediaBlob(
                po.getId(),
                po.getAccountId(),
                po.getMimeType(),
                po.getByteSize(),
                po.getStoragePath(),
                po.getCreatedAt()
        );
    }
}
