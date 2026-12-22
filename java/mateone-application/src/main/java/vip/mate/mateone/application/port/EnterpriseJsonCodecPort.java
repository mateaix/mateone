package vip.mate.mateone.application.port;

import java.util.List;

/**
 * Pure application port for JSON encoding/decoding of enterprise governance policies
 * and shared memory tag lists without leaking Jackson into mateone-application.
 */
public interface EnterpriseJsonCodecPort {

    String writeObject(Object value);

    <T> T readObject(String json, Class<T> type);

    String writeStringList(List<String> values);

    List<String> readStringList(String json);
}
