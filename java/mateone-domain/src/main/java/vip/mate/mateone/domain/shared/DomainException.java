package vip.mate.mateone.domain.shared;

public class DomainException extends RuntimeException {

    private final ErrorCode errorCode;
    private final String i18nKey;

    public DomainException(ErrorCode errorCode, String message) {
        super(message);
        this.errorCode = errorCode;
        this.i18nKey = errorCode.messageKey();
    }

    public DomainException(ErrorCode errorCode, String i18nKey, String message) {
        super(message);
        this.errorCode = errorCode;
        this.i18nKey = i18nKey;
    }

    public ErrorCode errorCode() {
        return errorCode;
    }

    public String i18nKey() {
        return i18nKey;
    }
}
