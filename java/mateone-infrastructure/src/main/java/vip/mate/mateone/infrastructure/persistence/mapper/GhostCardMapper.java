package vip.mate.mateone.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import vip.mate.mateone.infrastructure.persistence.po.GhostCardPO;

@Mapper
public interface GhostCardMapper extends BaseMapper<GhostCardPO> {
}
