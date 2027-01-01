package vip.mate.mateone.infrastructure.persistence.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.apache.ibatis.annotations.Mapper;
import vip.mate.mateone.infrastructure.persistence.po.DevicePushTokenPO;

@Mapper
public interface DevicePushTokenMapper extends BaseMapper<DevicePushTokenPO> {
}
