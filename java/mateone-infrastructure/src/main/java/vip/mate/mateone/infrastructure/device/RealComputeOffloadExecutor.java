package vip.mate.mateone.infrastructure.device;

import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.ComputeOffloadExecutorPort;
import vip.mate.mateone.application.port.SecretVaultPort;
import vip.mate.mateone.domain.device.CloudComputer;
import vip.mate.mateone.domain.device.CloudComputerRepository;
import vip.mate.mateone.domain.device.SshHost;
import vip.mate.mateone.domain.device.SshHostRepository;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

/**
 * Real compute offload executor supporting SSH build hosts (argument-array ssh invocation
 * with hardened key handling) and HTTP-backed cloud sandboxes ({endpointUrl}/v1/exec).
 */
@Component
public class RealComputeOffloadExecutor implements ComputeOffloadExecutorPort {

    private static final int MAX_OUTPUT_BYTES = 16 * 1024;
    private static final long COMMAND_TIMEOUT_SECONDS = 60L;
    private static final Pattern SAFE_HOST = Pattern.compile("^[A-Za-z0-9._:\\-]+$");
    private static final Pattern SAFE_USER = Pattern.compile("^[A-Za-z0-9._\\-]+$");

    private final SshHostRepository sshHostRepository;
    private final CloudComputerRepository cloudComputerRepository;
    private final SecretVaultPort secretVault;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    private final ConcurrentHashMap<String, Process> activeProcesses = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CompletableFuture<HttpResponse<String>>> activeHttpRequests = new ConcurrentHashMap<>();
    private final Set<String> cancelledJobs = ConcurrentHashMap.newKeySet();

    public RealComputeOffloadExecutor(
            SshHostRepository sshHostRepository,
            CloudComputerRepository cloudComputerRepository,
            SecretVaultPort secretVault,
            ObjectMapper objectMapper
    ) {
        this.sshHostRepository = sshHostRepository;
        this.cloudComputerRepository = cloudComputerRepository;
        this.secretVault = secretVault;
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    @Override
    public boolean supportsAsyncExecution(ExecutionRequest request) {
        if (request == null || request.accountId() == null || request.accountId().isBlank()
                || request.targetId() == null || request.targetId().isBlank()) {
            return false;
        }
        if ("ssh_host".equalsIgnoreCase(request.targetType())) {
            return sshHostRepository.findByIdAndAccountId(request.targetId(), request.accountId()).isPresent();
        }
        if ("cloud_sandbox".equalsIgnoreCase(request.targetType())) {
            return cloudComputerRepository.findByIdAndAccountId(request.targetId(), request.accountId())
                    .map(CloudComputer::endpointUrl)
                    .map(RealComputeOffloadExecutor::isLiveSandboxEndpoint)
                    .orElse(false);
        }
        return false;
    }

    @Override
    public ExecutionOutcome execute(ExecutionRequest request) {
        if (cancelledJobs.remove(request.jobId())) {
            return new ExecutionOutcome("cancelled", 0, "[cancelled] Job cancelled before execution started.");
        }
        try {
            if ("ssh_host".equalsIgnoreCase(request.targetType())) {
                return executeSsh(request);
            }
            if ("cloud_sandbox".equalsIgnoreCase(request.targetType())) {
                return executeCloudSandbox(request);
            }
            return new ExecutionOutcome("failed", 100, "[error] Unsupported target type: " + request.targetType());
        } finally {
            cancelledJobs.remove(request.jobId());
            activeProcesses.remove(request.jobId());
            activeHttpRequests.remove(request.jobId());
        }
    }

    @Override
    public void cancel(String jobId) {
        if (jobId == null || jobId.isBlank()) {
            return;
        }
        cancelledJobs.add(jobId);
        Process process = activeProcesses.remove(jobId);
        if (process != null) {
            process.destroyForcibly();
        }
        CompletableFuture<HttpResponse<String>> future = activeHttpRequests.remove(jobId);
        if (future != null) {
            future.cancel(true);
        }
    }

    private ExecutionOutcome executeSsh(ExecutionRequest request) {
        SshHost host = sshHostRepository.findByIdAndAccountId(request.targetId(), request.accountId())
                .orElse(null);
        if (host == null) {
            return new ExecutionOutcome("failed", 100, "[error] SSH host not found: " + request.targetId());
        }
        String hostname = host.hostname() == null ? "" : host.hostname().trim();
        String username = host.username() == null || host.username().isBlank() ? "root" : host.username().trim();
        if (!SAFE_HOST.matcher(hostname).matches() || !SAFE_USER.matcher(username).matches()) {
            return new ExecutionOutcome("failed", 100, "[error] Invalid SSH hostname or username format.");
        }
        if (hostname.startsWith("-") || username.startsWith("-")) {
            return new ExecutionOutcome("failed", 100, "[error] SSH hostname or username must not start with '-'.");
        }

        Path tempKey = null;
        try {
            List<String> cmd = new ArrayList<>();
            cmd.add("ssh");
            cmd.add("-o");
            cmd.add("BatchMode=yes");
            cmd.add("-o");
            cmd.add("StrictHostKeyChecking=accept-new");
            cmd.add("-o");
            cmd.add("ConnectTimeout=8");
            cmd.add("-p");
            cmd.add(String.valueOf(host.port() > 0 && host.port() <= 65535 ? host.port() : 22));

            if ("key".equalsIgnoreCase(host.authMethod())
                    && host.credentialsEncrypted() != null && !host.credentialsEncrypted().isBlank()) {
                String plainKey = secretVault.decrypt(host.credentialsEncrypted());
                if (plainKey != null && plainKey.trim().startsWith("-----BEGIN")) {
                    tempKey = writeTempKeyFile(plainKey);
                    cmd.add("-i");
                    cmd.add(tempKey.toAbsolutePath().toString());
                }
            }

            cmd.add(username + "@" + hostname);
            cmd.add(request.commandOrPrompt());

            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.redirectErrorStream(true);
            Process process = pb.start();
            activeProcesses.put(request.jobId(), process);

            if (cancelledJobs.contains(request.jobId())) {
                process.destroyForcibly();
                return new ExecutionOutcome("cancelled", 0, "[cancelled] SSH session cancelled.");
            }

            ByteArrayOutputStream output = new ByteArrayOutputStream();
            Thread reader = new Thread(() -> drainBounded(process.getInputStream(), output), "ssh-out-" + request.jobId());
            reader.setDaemon(true);
            reader.start();

            boolean finished = process.waitFor(COMMAND_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                reader.join(500);
                return new ExecutionOutcome(
                        "failed",
                        100,
                        "[timeout] SSH execution exceeded " + COMMAND_TIMEOUT_SECONDS + "s.\n" + toPreview(output)
                );
            }
            reader.join(1000);
            String preview = toPreview(output);
            if (cancelledJobs.contains(request.jobId())) {
                return new ExecutionOutcome("cancelled", 0, "[cancelled] SSH session terminated.\n" + preview);
            }
            int exitCode = process.exitValue();
            if (exitCode == 0) {
                return new ExecutionOutcome(
                        "completed",
                        100,
                        "[ssh:" + username + "@" + hostname + "] exit 0\n" + preview
                );
            }
            return new ExecutionOutcome(
                    "failed",
                    100,
                    "[ssh:" + username + "@" + hostname + "] exit " + exitCode + "\n" + preview
            );
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new ExecutionOutcome("cancelled", 0, "[cancelled] SSH execution interrupted.");
        } catch (Exception ex) {
            if (cancelledJobs.contains(request.jobId())) {
                return new ExecutionOutcome("cancelled", 0, "[cancelled] SSH execution cancelled.");
            }
            return new ExecutionOutcome("failed", 100, "[error] SSH dispatch failed: " + ex.getMessage());
        } finally {
            if (tempKey != null) {
                try {
                    Files.deleteIfExists(tempKey);
                } catch (IOException ignored) {
                    // best effort cleanup
                }
            }
        }
    }

    private ExecutionOutcome executeCloudSandbox(ExecutionRequest request) {
        CloudComputer computer = cloudComputerRepository.findByIdAndAccountId(request.targetId(), request.accountId())
                .orElse(null);
        if (computer == null || !isLiveSandboxEndpoint(computer.endpointUrl())) {
            return new ExecutionOutcome("failed", 100, "[error] Cloud sandbox endpoint is unavailable.");
        }
        String base = computer.endpointUrl().trim().replaceAll("/+$", "");
        String targetUrl = base + "/v1/exec";
        try {
            String body = objectMapper.writeValueAsString(Map.of(
                    "jobId", request.jobId(),
                    "tenantId", request.tenantId(),
                    "command", request.commandOrPrompt()
            ));
            HttpRequest httpRequest = HttpRequest.newBuilder()
                    .uri(URI.create(targetUrl))
                    .timeout(Duration.ofSeconds(COMMAND_TIMEOUT_SECONDS))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();

            CompletableFuture<HttpResponse<String>> future =
                    httpClient.sendAsync(httpRequest, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            activeHttpRequests.put(request.jobId(), future);

            if (cancelledJobs.contains(request.jobId())) {
                future.cancel(true);
                return new ExecutionOutcome("cancelled", 0, "[cancelled] Sandbox job cancelled.");
            }

            HttpResponse<String> response = future.get(COMMAND_TIMEOUT_SECONDS + 5L, TimeUnit.SECONDS);
            String rawBody = response.body() == null ? "" : response.body();
            String preview = extractSandboxOutput(rawBody);
            int code = response.statusCode();
            if (code >= 200 && code < 300) {
                return new ExecutionOutcome(
                        "completed",
                        100,
                        "[sandbox:" + computer.name() + "] HTTP " + code + "\n" + preview
                );
            }
            return new ExecutionOutcome(
                    "failed",
                    100,
                    "[sandbox:" + computer.name() + "] HTTP " + code + "\n" + preview
            );
        } catch (java.util.concurrent.CancellationException | InterruptedException ex) {
            if (ex instanceof InterruptedException) {
                Thread.currentThread().interrupt();
            }
            return new ExecutionOutcome("cancelled", 0, "[cancelled] Cloud sandbox execution cancelled.");
        } catch (Exception ex) {
            if (cancelledJobs.contains(request.jobId())) {
                return new ExecutionOutcome("cancelled", 0, "[cancelled] Cloud sandbox execution cancelled.");
            }
            return new ExecutionOutcome("failed", 100, "[error] Cloud sandbox dispatch failed: " + ex.getMessage());
        }
    }

    private String extractSandboxOutput(String rawBody) {
        if (rawBody == null || rawBody.isBlank()) {
            return "";
        }
        String candidate = rawBody;
        try {
            JsonNode node = objectMapper.readTree(rawBody);
            if (node != null && node.isObject()) {
                if (node.has("stdout") && node.get("stdout").isString()) {
                    candidate = node.get("stdout").asString();
                } else if (node.has("output") && node.get("output").isString()) {
                    candidate = node.get("output").asString();
                }
            }
        } catch (Exception ignored) {
            // keep raw body
        }
        byte[] bytes = candidate.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_OUTPUT_BYTES) {
            return new String(bytes, 0, MAX_OUTPUT_BYTES, StandardCharsets.UTF_8);
        }
        return candidate;
    }

    private static boolean isLiveSandboxEndpoint(String endpointUrl) {
        if (endpointUrl == null || endpointUrl.isBlank()) {
            return false;
        }
        try {
            URI uri = URI.create(endpointUrl.trim());
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) {
                return false;
            }
            boolean http = "http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme);
            return http && !"cloud.mateone.dev".equalsIgnoreCase(host);
        } catch (Exception ex) {
            return false;
        }
    }

    private static Path writeTempKeyFile(String plainKey) throws IOException {
        Path temp;
        try {
            temp = Files.createTempFile(
                    "mateone-ssh-",
                    ".pem",
                    PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------"))
            );
        } catch (UnsupportedOperationException ex) {
            temp = Files.createTempFile("mateone-ssh-", ".pem");
        }
        Files.writeString(temp, plainKey.endsWith("\n") ? plainKey : plainKey + "\n", StandardCharsets.UTF_8);
        return temp;
    }

    private static void drainBounded(InputStream in, ByteArrayOutputStream out) {
        byte[] buf = new byte[1024];
        try {
            int n;
            while ((n = in.read(buf)) != -1) {
                int remaining = MAX_OUTPUT_BYTES - out.size();
                if (remaining > 0) {
                    out.write(buf, 0, Math.min(n, remaining));
                }
            }
        } catch (IOException ignored) {
            // stream closed on destroy
        }
    }

    private static String toPreview(ByteArrayOutputStream out) {
        return out.toString(StandardCharsets.UTF_8).trim();
    }
}
