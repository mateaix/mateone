package vip.mate.mateone.domain.shared;

public enum ThemeMode {
    SYSTEM("system"),
    LIGHT("light"),
    DARK("dark");

    private final String wireValue;

    ThemeMode(String wireValue) {
        this.wireValue = wireValue;
    }

    public String wireValue() {
        return wireValue;
    }

    public static ThemeMode fromWire(String raw) {
        if (raw == null) return DARK;
        return switch (raw.trim().toLowerCase()) {
            case "light" -> LIGHT;
            case "system" -> SYSTEM;
            default -> DARK;
        };
    }
}
