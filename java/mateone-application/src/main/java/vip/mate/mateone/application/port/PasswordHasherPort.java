package vip.mate.mateone.application.port;

public interface PasswordHasherPort {
    String hash(String rawPassword);
    boolean verify(String rawPassword, String storedHash);
}
