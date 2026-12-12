package vip.mate.mateone.domain.shared;

public enum ErrorCode {
    OK(200, "OK", "error.ok"),
    BAD_REQUEST(400, "BAD_REQUEST", "error.bad_request"),
    UNAUTHORIZED(401, "UNAUTHORIZED", "auth.unauthorized"),
    FORBIDDEN(403, "FORBIDDEN", "error.forbidden"),
    NOT_FOUND(404, "NOT_FOUND", "error.not_found"),
    CONFLICT(409, "CONFLICT", "error.conflict"),
    RATE_LIMITED(429, "RATE_LIMITED", "error.rate_limited"),
    INTERNAL_ERROR(500, "INTERNAL_ERROR", "error.internal"),
    UPSTREAM_ERROR(502, "UPSTREAM_ERROR", "error.upstream");

    private final int httpStatus;
    private final String code;
    private final String messageKey;

    ErrorCode(int httpStatus, String code, String messageKey) {
        this.httpStatus = httpStatus;
        this.code = code;
        this.messageKey = messageKey;
    }

    public int httpStatus() {
        return httpStatus;
    }

    public String code() {
        return code;
    }

    public String messageKey() {
        return messageKey;
    }
}
