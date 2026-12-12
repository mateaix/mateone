package vip.mate.mateone.application.media;

import vip.mate.mateone.domain.media.MediaBlob;
import vip.mate.mateone.domain.media.MediaBlobRepository;
import vip.mate.mateone.domain.shared.DomainException;
import vip.mate.mateone.domain.shared.ErrorCode;

import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

public class MediaApplicationService {

    public record RegisterBlobCommand(
            String mimeType,
            String base64Data,
            Long byteSize,
            String storagePath
    ) {
    }

    public record RecordInvocationCommand(
            String mediaKind,
            String model,
            String prompt,
            String outputMimeType,
            Long byteSize
    ) {
    }

    public record MediaInvocationReceipt(
            String invocationId,
            String mediaKind,
            String model,
            String mediaRefUri,
            MediaBlob blob,
            long createdAt
    ) {
    }

    private static final List<String> ALLOWED_MIME_PREFIXES = List.of(
            "image/", "video/", "audio/", "application/pdf", "text/"
    );

    private final MediaBlobRepository blobRepository;

    public MediaApplicationService(MediaBlobRepository blobRepository) {
        this.blobRepository = blobRepository;
    }

    public MediaBlob registerBlob(String accountId, RegisterBlobCommand cmd) {
        if (cmd == null || cmd.mimeType() == null || cmd.mimeType().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "mimeType is required");
        }
        String mime = validateMimeType(cmd.mimeType());
        long byteSize = cmd.byteSize() == null ? 0L : Math.max(0L, cmd.byteSize());
        if (cmd.base64Data() != null && !cmd.base64Data().isBlank()) {
            byte[] decoded;
            try {
                decoded = Base64.getDecoder().decode(cmd.base64Data().trim());
            } catch (IllegalArgumentException ex) {
                throw new DomainException(ErrorCode.BAD_REQUEST, "Invalid base64Data");
            }
            if (byteSize == 0L) {
                byteSize = decoded.length;
            }
        }
        String id = UUID.randomUUID().toString();
        String storagePath = (cmd.storagePath() != null && !cmd.storagePath().isBlank())
                ? cmd.storagePath().trim()
                : "media/" + accountId + "/" + id;
        return blobRepository.save(new MediaBlob(
                id,
                accountId,
                mime,
                byteSize,
                storagePath,
                Instant.now().toEpochMilli()
        ));
    }

    public List<MediaBlob> listBlobs(String accountId) {
        return blobRepository.findByAccountId(accountId);
    }

    public MediaBlob getBlob(String accountId, String id) {
        return blobRepository.findByIdAndAccountId(id, accountId)
                .orElseThrow(() -> new DomainException(ErrorCode.NOT_FOUND, "Media blob not found: " + id));
    }

    public void deleteBlob(String accountId, String id) {
        MediaBlob existing = getBlob(accountId, id);
        blobRepository.deleteByIdAndAccountId(existing.id(), accountId);
    }

    public MediaInvocationReceipt recordGenerationInvocation(String accountId, RecordInvocationCommand cmd) {
        if (cmd == null || cmd.mediaKind() == null || cmd.mediaKind().isBlank()
                || cmd.prompt() == null || cmd.prompt().isBlank()) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "mediaKind and prompt are required");
        }
        String kind = cmd.mediaKind().trim().toLowerCase(Locale.ROOT);
        String defaultMime = switch (kind) {
            case "image" -> "image/png";
            case "video" -> "video/mp4";
            case "audio" -> "audio/mpeg";
            case "doc", "pdf" -> "application/pdf";
            default -> "application/octet-stream";
        };
        String mime = (cmd.outputMimeType() != null && !cmd.outputMimeType().isBlank())
                ? validateMimeType(cmd.outputMimeType())
                : defaultMime;
        if ("application/octet-stream".equals(mime)) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Unsupported mediaKind: " + kind);
        }
        long size = cmd.byteSize() == null || cmd.byteSize() <= 0L ? 4096L : cmd.byteSize();
        String id = UUID.randomUUID().toString();
        MediaBlob blob = blobRepository.save(new MediaBlob(
                id,
                accountId,
                mime,
                size,
                "generated/" + kind + "/" + id,
                Instant.now().toEpochMilli()
        ));
        return new MediaInvocationReceipt(
                "inv_" + id,
                kind,
                (cmd.model() == null || cmd.model().isBlank()) ? "nano-banana-pro" : cmd.model().trim(),
                "mateone://media/" + blob.id(),
                blob,
                blob.createdAt()
        );
    }

    private static String validateMimeType(String rawMime) {
        String mime = rawMime.trim().toLowerCase(Locale.ROOT);
        boolean allowed = ALLOWED_MIME_PREFIXES.stream().anyMatch(mime::startsWith);
        if (!allowed) {
            throw new DomainException(ErrorCode.BAD_REQUEST, "Forbidden media MIME type: " + mime);
        }
        return mime;
    }
}
