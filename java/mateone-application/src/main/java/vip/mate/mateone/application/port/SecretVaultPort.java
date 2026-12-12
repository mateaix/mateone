package vip.mate.mateone.application.port;

public interface SecretVaultPort {
    String encrypt(String plaintext);
    String decrypt(String ciphertext);
    String mask(String plaintextOrMasked);
}
