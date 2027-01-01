package vip.mate.mateone.domain.identity;

import java.util.Optional;

public interface QrLoginHandoffRepository {
    QrLoginHandoff save(QrLoginHandoff handoff);

    Optional<QrLoginHandoff> findById(String id);

    Optional<QrLoginHandoff> findByScanTokenHash(String scanTokenHash);
}
