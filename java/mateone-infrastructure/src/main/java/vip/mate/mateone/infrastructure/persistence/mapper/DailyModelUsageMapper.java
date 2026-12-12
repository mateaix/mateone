package vip.mate.mateone.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import vip.mate.mateone.infrastructure.persistence.po.DailyModelUsagePO;

@Mapper
public interface DailyModelUsageMapper extends BaseMapper<DailyModelUsagePO> {
}
