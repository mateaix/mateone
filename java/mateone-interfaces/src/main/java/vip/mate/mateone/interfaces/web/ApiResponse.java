package vip.mate.mateone.interfaces.web;

import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;

public record ApiResponse<T>(
        boolean success,
        String code,
        String message,
        T data,
        long timestamp
) {
    public static <T> ApiResponse<T> ok(T data) {
        return new ApiResponse<>(true, ErrorCode.OK.code(), "OK", data, Instant.now().toEpochMilli());
    }

    public static <T> ApiResponse<T> ok(T data, String message) {
        return new ApiResponse<>(true, ErrorCode.OK.code(), message, data, Instant.now().toEpochMilli());
    }

    public static <T> ApiResponse<T> fail(ErrorCode errorCode, String message) {
        return new ApiResponse<>(false, errorCode.code(), message, null, Instant.now().toEpochMilli());
    }
}
