package vip.mate.mateone.domain.publishing;

import java.util.List;
import java.util.Optional;

public interface CloudPublishingRepository {

    CloudPublishedArtifact saveArtifact(CloudPublishedArtifact artifact);

    Optional<CloudPublishedArtifact> findArtifactById(String id);

    Optional<CloudPublishedArtifact> findArtifactBySlug(String slug);

    List<CloudPublishedArtifact> findArtifactsByOwner(String ownerAccountId);

    CloudArtifactRevision saveRevision(CloudArtifactRevision revision);

    List<CloudArtifactRevision> findRevisionsByArtifactId(String artifactId);

    Optional<CloudArtifactRevision> findRevision(String artifactId, int revisionNumber);

    CollabRelaySession saveRelaySession(CollabRelaySession session);

    Optional<CollabRelaySession> findRelaySessionById(String id);

    Optional<CollabRelaySession> findRelaySessionByRoomId(String roomId);

    List<CollabRelaySession> findRelaySessionsByOwner(String ownerAccountId);
}
