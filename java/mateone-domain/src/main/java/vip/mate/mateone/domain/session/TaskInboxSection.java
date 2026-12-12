package vip.mate.mateone.domain.session;

public enum TaskInboxSection {
    INBOX("inbox"),
    WORKING("working"),
    SNOOZED("snoozed"),
    ARCHIVED("archived");

    private final String wireValue;

    TaskInboxSection(String wireValue) {
        this.wireValue = wireValue;
    }

    public String wireValue() {
        return wireValue;
    }
}
