package vip.mate.mateone.interfaces;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication(scanBasePackages = "vip.mate.mateone")
@MapperScan("vip.mate.mateone.infrastructure.persistence.mapper")
@ConfigurationPropertiesScan(basePackages = "vip.mate.mateone")
public class MateOneApplication {
    public static void main(String[] args) {
        SpringApplication.run(MateOneApplication.class, args);
    }
}
