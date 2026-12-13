package vip.mate.mateone.domain.shared;

public enum ImChannelType {
    WECHAT("wechat"),
    FEISHU("feishu"),
    DINGTALK("dingtalk"),
    WECOM("wecom"),
    SLACK("slack"),
    TELEGRAM("telegram"),
    DISCORD("discord"),
    IMESSAGE("imessage");

    private final String wireValue;

    ImChannelType(String wireValue) {
        this.wireValue = wireValue;
    }

    public String wireValue() {
        return wireValue;
    }
}
