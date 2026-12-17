package vip.mate.mateone.domain.shared;

import java.util.Collections;
import java.util.Map;

public class DomainException extends RuntimeException {

    private final ErrorCode errorCode;
    private final String i18nKey;
    private final Map<String, String> params;

    public DomainException(ErrorCode errorCode, String message) {
        this(errorCode, errorCode.messageKey(), Map.of(), message);
    }

    public DomainException(ErrorCode errorCode, String i18nKey, String message) {
        this(errorCode, i18nKey, Map.of(), message);
    }

    public DomainException(ErrorCode errorCode, String i18nKey, Map<String, String> params, String message) {
        super(message);
        this.errorCode = errorCode;
        this.i18nKey = i18nKey;
        this.params = params == null ? Map.of() : Collections.unmodifiableMap(params);
    }

    public ErrorCode errorCode() {
        return errorCode;
    }

    public String i18nKey() {
        return i18nKey;
    }

    public Map<String, String> params() {
        return params;
    }
}
