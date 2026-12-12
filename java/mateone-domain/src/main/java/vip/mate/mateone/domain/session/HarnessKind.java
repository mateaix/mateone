package vip.mate.mateone.domain.session;

public enum HarnessKind {
    CLAUDE_CODE("claude-code"),
    CODEX("codex"),
    PI("pi"),
    ACP("acp"),
    AGENTSCOPE("agentscope"),
    NATIVE("native");

    private final String wireValue;

    HarnessKind(String wireValue) {
        this.wireValue = wireValue;
    }

    public String wireValue() {
        return wireValue;
    }
}
