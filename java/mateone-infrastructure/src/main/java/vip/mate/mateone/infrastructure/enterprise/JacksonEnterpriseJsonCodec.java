package vip.mate.mateone.infrastructure.enterprise;

import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.EnterpriseJsonCodecPort;

import java.util.ArrayList;
import java.util.List;

@Component
public class JacksonEnterpriseJsonCodec implements EnterpriseJsonCodecPort {

    private final ObjectMapper objectMapper;

    public JacksonEnterpriseJsonCodec(ObjectMapper objectMapper) {
        this.objectMapper = objectMapper;
    }

    @Override
    public String writeObject(Object value) {
        return objectMapper.writeValueAsString(value);
    }

    @Override
    public <T> T readObject(String json, Class<T> type) {
        if (json == null || json.isBlank()) {
            return null;
        }
        return objectMapper.readValue(json, type);
    }

    @Override
    public String writeStringList(List<String> values) {
        return objectMapper.writeValueAsString(values == null ? List.of() : values);
    }

    @Override
    public List<String> readStringList(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        String[] arr = objectMapper.readValue(json, String[].class);
        if (arr == null || arr.length == 0) {
            return List.of();
        }
        List<String> out = new ArrayList<>(arr.length);
        for (String item : arr) {
            if (item != null && !item.isBlank()) {
                out.add(item);
            }
        }
        return out;
    }
}
