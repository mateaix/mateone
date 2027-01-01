package vip.mate.mateone.domain.release;

import java.util.List;
import java.util.Optional;

public interface ClientReleaseRepository {
    ClientRelease save(ClientRelease release);

    Optional<ClientRelease> findById(String id);

    List<ClientRelease> findByChannel(String channel);

    List<ClientRelease> findPublishedByTarget(String channel, String targetOs, String targetArch);

    List<ClientRelease> findAll();

    void deleteById(String id);
}
