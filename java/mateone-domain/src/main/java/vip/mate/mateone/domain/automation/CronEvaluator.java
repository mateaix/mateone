package vip.mate.mateone.domain.automation;

import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.BitSet;
import java.util.Map;

/**
 * Pure 5-field UTC cron expression parser & next-run evaluator.
 * Format: {@code <minute 0-59> <hour 0-23> <dom 1-31> <month 1-12> <dow 0-6, 0=Sunday>}.
 */
public final class CronEvaluator {

    private final BitSet minutes;
    private final BitSet hours;
    private final BitSet daysOfMonth;
    private final BitSet months;
    private final BitSet daysOfWeek;
    private final boolean domWildcard;
    private final boolean dowWildcard;

    private CronEvaluator(
            BitSet minutes,
            BitSet hours,
            BitSet daysOfMonth,
            BitSet months,
            BitSet daysOfWeek,
            boolean domWildcard,
            boolean dowWildcard
    ) {
        this.minutes = minutes;
        this.hours = hours;
        this.daysOfMonth = daysOfMonth;
        this.months = months;
        this.daysOfWeek = daysOfWeek;
        this.domWildcard = domWildcard;
        this.dowWildcard = dowWildcard;
    }

    public static CronEvaluator parse(String expr) {
        if (expr == null || expr.isBlank()) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.automation.cron_blank",
                    "Cron expression must not be blank");
        }
        String[] parts = expr.trim().split("\\s+");
        if (parts.length != 5) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.automation.cron_field_count",
                    Map.of("expr", expr),
                    "Cron expression must have exactly 5 fields: " + expr);
        }
        BitSet min = parseField(parts[0], 0, 59, false);
        BitSet hr = parseField(parts[1], 0, 23, false);
        BitSet dom = parseField(parts[2], 1, 31, false);
        BitSet mon = parseField(parts[3], 1, 12, false);
        BitSet dow = parseField(parts[4], 0, 6, true);
        return new CronEvaluator(
                min, hr, dom, mon, dow,
                "*".equals(parts[2]),
                "*".equals(parts[4])
        );
    }

    public static boolean isValid(String expr) {
        try {
            parse(expr);
            return true;
        } catch (RuntimeException e) {
            return false;
        }
    }

    public static long nextRunEpochMillis(String cronExpr, long afterEpochMillis) {
        return parse(cronExpr).nextAfter(afterEpochMillis);
    }

    public static long nextRunEpochMillis(String cronExpr, long afterEpochMillis, String timezone) {
        ZoneId zone = resolveZone(timezone);
        return parse(cronExpr).nextAfter(afterEpochMillis, zone);
    }

    public static ZoneId resolveZone(String timezone) {
        if (timezone == null || timezone.isBlank()) {
            return ZoneOffset.UTC;
        }
        try {
            return ZoneId.of(timezone.trim());
        } catch (RuntimeException ignored) {
            return ZoneOffset.UTC;
        }
    }

    public long nextAfter(long afterEpochMillis) {
        return nextAfter(afterEpochMillis, ZoneOffset.UTC);
    }

    public long nextAfter(long afterEpochMillis, ZoneId zone) {
        ZonedDateTime cursor = ZonedDateTime.ofInstant(
                        Instant.ofEpochMilli(afterEpochMillis),
                        zone != null ? zone : ZoneOffset.UTC)
                .truncatedTo(ChronoUnit.MINUTES)
                .plusMinutes(1);
        // Bound scan to 366 days (~527,040 minutes) so impossible expressions (e.g. Feb 31) fail cleanly.
        for (int i = 0; i < 366 * 24 * 60; i++) {
            if (!months.get(cursor.getMonthValue())) {
                cursor = cursor.plusMonths(1).withDayOfMonth(1).withHour(0).withMinute(0);
                continue;
            }
            if (!matchesDay(cursor)) {
                cursor = cursor.plusDays(1).withHour(0).withMinute(0);
                continue;
            }
            if (!hours.get(cursor.getHour())) {
                cursor = cursor.plusHours(1).withMinute(0);
                continue;
            }
            if (!minutes.get(cursor.getMinute())) {
                cursor = cursor.plusMinutes(1);
                continue;
            }
            return cursor.toInstant().toEpochMilli();
        }
        throw new DomainException(
                ErrorCode.BAD_REQUEST,
                "error.automation.cron_no_upcoming",
                "No upcoming cron execution found within 366 days");
    }

    private boolean matchesDay(ZonedDateTime dt) {
        int dom = dt.getDayOfMonth();
        // java.time DayOfWeek: 1=Mon..7=Sun -> map Sunday (7) to 0
        int dow = dt.getDayOfWeek().getValue() % 7;
        if (domWildcard && dowWildcard) {
            return true;
        }
        if (domWildcard) {
            return daysOfWeek.get(dow);
        }
        if (dowWildcard) {
            return daysOfMonth.get(dom);
        }
        // Standard Vixie cron semantics when both DOM and DOW are restricted: OR
        return daysOfMonth.get(dom) || daysOfWeek.get(dow);
    }

    private static BitSet parseField(String token, int min, int max, boolean mapSevenToZero) {
        BitSet bits = new BitSet(max + 1);
        for (String segment : token.split(",")) {
            String trimmed = segment.trim();
            if (trimmed.isEmpty()) {
                throw new DomainException(
                        ErrorCode.BAD_REQUEST,
                        "error.automation.cron_empty_segment",
                        Map.of("token", String.valueOf(token)),
                        "Empty cron segment in: " + token);
            }
            int step = 1;
            String rangePart = trimmed;
            int slash = trimmed.indexOf('/');
            if (slash >= 0) {
                rangePart = trimmed.substring(0, slash);
                step = parseIntStrict(trimmed.substring(slash + 1), token);
                if (step <= 0) {
                    throw new DomainException(
                            ErrorCode.BAD_REQUEST,
                            "error.automation.cron_invalid_step",
                            Map.of("token", String.valueOf(token)),
                            "Invalid cron step in: " + token);
                }
            }
            int start;
            int end;
            if ("*".equals(rangePart)) {
                start = min;
                end = max;
            } else if (rangePart.contains("-")) {
                String[] bounds = rangePart.split("-", 2);
                start = normalizeValue(parseIntStrict(bounds[0], token), min, max, mapSevenToZero);
                end = normalizeValue(parseIntStrict(bounds[1], token), min, max, mapSevenToZero);
                if (start > end) {
                    throw new DomainException(
                            ErrorCode.BAD_REQUEST,
                            "error.automation.cron_invalid_range",
                            Map.of("token", String.valueOf(token)),
                            "Invalid cron range in: " + token);
                }
            } else {
                start = normalizeValue(parseIntStrict(rangePart, token), min, max, mapSevenToZero);
                end = (slash >= 0) ? max : start;
            }
            for (int v = start; v <= end; v += step) {
                bits.set(v);
            }
        }
        return bits;
    }

    private static int parseIntStrict(String s, String context) {
        try {
            return Integer.parseInt(s.trim());
        } catch (NumberFormatException e) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.automation.cron_invalid_int",
                    Map.of("context", String.valueOf(context)),
                    "Invalid integer in cron field: " + context);
        }
    }

    private static int normalizeValue(int v, int min, int max, boolean mapSevenToZero) {
        if (mapSevenToZero && v == 7) {
            return 0;
        }
        if (v < min || v > max) {
            throw new DomainException(
                    ErrorCode.BAD_REQUEST,
                    "error.automation.cron_out_of_range",
                    Map.of("value", String.valueOf(v)),
                    "Cron value out of range: " + v);
        }
        return v;
    }
}
