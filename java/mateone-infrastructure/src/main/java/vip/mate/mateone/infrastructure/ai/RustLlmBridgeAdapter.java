package vip.mate.mateone.infrastructure.ai;

import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import vip.mate.mateone.application.port.LlmBridgePort;
import vip.mate.mateone.infrastructure.config.MateOneProperties;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

@Component
public class RustLlmBridgeAdapter implements LlmBridgePort {

    private final RestClient restClient;
    private final HttpClient httpClient;
    private final ObjectMapper objectMapper;
    private final String bridgeBaseUrl;

    public RustLlmBridgeAdapter(MateOneProperties properties, ObjectMapper objectMapper) {
        this.bridgeBaseUrl = properties.getRust().getBridgeUrl();
        this.objectMapper = objectMapper;
        SimpleClientHttpRequestFactory rf = new SimpleClientHttpRequestFactory();
        rf.setConnectTimeout(Duration.ofMillis(1000));
        rf.setReadTimeout(Duration.ofMillis(3000));
        this.restClient = RestClient.builder()
                .baseUrl(this.bridgeBaseUrl)
                .requestFactory(rf)
                .build();
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
    }

    @Override
    public boolean isHealthy() {
        try {
            String body = restClient.get().uri("/health").retrieve().body(String.class);
            return body != null && body.contains("ok");
        } catch (Exception ignored) {
            return false;
        }
    }

    private volatile List<ProviderDescriptor> cachedFallbackCatalog;

    @Override
    public List<ProviderDescriptor> listBuiltinProviders() {
        try {
            String raw = restClient.get().uri("/v1/catalog/providers").retrieve().body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode root = objectMapper.readTree(raw);
                JsonNode providers = root.get("providers");
                if (providers != null && providers.isArray() && !providers.isEmpty()) {
                    return parseProvidersArray(providers);
                }
            }
        } catch (Exception ignored) {
            // Rust bridge daemon offline: use bundled provider catalog resource
        }
        return fallbackProviders();
    }

    private List<ProviderDescriptor> parseProvidersArray(JsonNode providers) {
        List<ProviderDescriptor> out = new ArrayList<>();
        for (JsonNode p : providers) {
            List<ModelDescriptor> models = new ArrayList<>();
            JsonNode mArr = p.get("models");
            if (mArr != null && mArr.isArray()) {
                for (JsonNode m : mArr) {
                    JsonNode cap = m.get("capabilities");
                    List<String> efforts = new ArrayList<>();
                    if (cap != null && cap.has("effortLevels") && cap.get("effortLevels").isArray()) {
                        for (JsonNode ef : cap.get("effortLevels")) {
                            if (ef.isTextual()) {
                                efforts.add(ef.asText());
                            }
                        }
                    }
                    String defaultEffort = (cap != null && cap.hasNonNull("defaultEffort"))
                            ? cap.get("defaultEffort").asText()
                            : (efforts.contains("high") ? "high" : (efforts.isEmpty() ? null : efforts.get(efforts.size() - 1)));
                    models.add(new ModelDescriptor(
                            m.path("id").asText(),
                            m.path("displayName").asText(),
                            m.path("providerId").asText(),
                            m.path("vendor").asText(p.path("id").asText()),
                            m.path("modality").asText("chat"),
                            cap != null && cap.path("vision").asBoolean(false),
                            cap == null || cap.path("toolUse").asBoolean(true),
                            cap != null && cap.path("thinking").asBoolean(false),
                            efforts,
                            defaultEffort,
                            cap != null ? cap.path("contextWindow").asInt(128000) : 128000,
                            cap != null ? cap.path("maxOutputTokens").asInt(16384) : 16384,
                            cap != null ? cap.path("inputCostPerMtok").asDouble(0.0) : 0.0,
                            cap != null ? cap.path("outputCostPerMtok").asDouble(0.0) : 0.0
                    ));
                }
            }
            Map<String, String> runtimes = new LinkedHashMap<>();
            JsonNode rtNode = p.get("runtimes");
            if (rtNode != null && rtNode.isObject()) {
                for (var entry : rtNode.properties()) {
                    if (entry.getValue().isTextual()) {
                        runtimes.put(entry.getKey(), entry.getValue().asText());
                    }
                }
            }
            out.add(new ProviderDescriptor(
                    p.path("id").asText(),
                    p.path("name").asText(),
                    p.hasNonNull("nameEn") ? p.get("nameEn").asText() : p.path("name").asText(),
                    p.path("category").asText("gateway"),
                    p.path("wireProtocol").asText("openai-chat"),
                    p.path("defaultBaseUrl").asText(),
                    p.hasNonNull("docsUrl") ? p.get("docsUrl").asText() : null,
                    p.path("brandKind").asText(p.path("id").asText()),
                    p.path("isLocal").asBoolean(false),
                    p.path("supportsSharing").asBoolean(true),
                    p.path("supportsFastMode").asBoolean(false),
                    p.path("supportsSubscription").asBoolean(false),
                    runtimes,
                    models
            ));
        }
        return out;
    }

    @Override
    public LocalDiscoveryReport discoverLocalModels() {
        try {
            String raw = restClient.get().uri("/v1/discovery/local").retrieve().body(String.class);
            if (raw != null && !raw.isBlank()) {
                JsonNode root = objectMapper.readTree(raw);
                List<LocalEndpointStatus> endpoints = new ArrayList<>();
                JsonNode epArr = root.path("endpoints");
                if (epArr.isArray()) {
                    for (JsonNode ep : epArr) {
                        endpoints.add(new LocalEndpointStatus(
                                ep.path("runtime").asText(),
                                ep.path("baseUrl").asText(),
                                ep.path("reachable").asBoolean(false),
                                ep.path("modelCount").asInt(0)
                        ));
                    }
                }
                List<DiscoveredLocalModel> models = parseDiscoveredModels(root.path("models"));
                return new LocalDiscoveryReport(endpoints, models);
            }
        } catch (Exception ignored) {
            // Bridge offline or probe error: return empty local discovery report cleanly
        }
        return new LocalDiscoveryReport(List.of(), List.of());
    }

    @Override
    public ProbeProviderResult probeProviderModels(ProbeProviderRequest request) {
        if (request == null || request.baseUrl() == null || request.baseUrl().isBlank()) {
            return new ProbeProviderResult(false, "openai-chat", null, 0, false, List.of());
        }
        try {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("baseUrl", request.baseUrl().trim());
            if (request.apiKey() != null && !request.apiKey().isBlank()) {
                body.put("apiKey", request.apiKey().trim());
            }
            if (request.protocol() != null && !request.protocol().isBlank()) {
                body.put("protocol", request.protocol().trim());
            }
            HttpRequest httpReq = HttpRequest.newBuilder()
                    .uri(URI.create(bridgeBaseUrl.replaceAll("/+$", "") + "/v1/providers/probe"))
                    .timeout(Duration.ofSeconds(6))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body), StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                JsonNode root = objectMapper.readTree(resp.body());
                return new ProbeProviderResult(
                        root.path("reachable").asBoolean(false),
                        root.path("detectedProtocol").asText("openai-chat"),
                        root.hasNonNull("statusCode") ? root.get("statusCode").asInt() : null,
                        root.path("modelsCount").asInt(0),
                        root.path("isMagpie").asBoolean(false),
                        parseDiscoveredModels(root.path("models"))
                );
            }
        } catch (Exception ignored) {
            // Bridge offline or probe error
        }
        return new ProbeProviderResult(false, normalizeProtocol(request.protocol()), null, 0, false, List.of());
    }

    private static List<DiscoveredLocalModel> parseDiscoveredModels(JsonNode mArr) {
        List<DiscoveredLocalModel> models = new ArrayList<>();
        if (mArr != null && mArr.isArray()) {
            for (JsonNode m : mArr) {
                Long sizeBytes = m.hasNonNull("sizeBytes") ? m.get("sizeBytes").asLong() : null;
                String paramSize = m.hasNonNull("parameterSize") ? m.get("parameterSize").asText() : null;
                String ownedBy = m.hasNonNull("ownedBy") ? m.get("ownedBy").asText() : null;
                String magpieLabel = m.hasNonNull("magpieLabel") ? m.get("magpieLabel").asText() : null;
                Integer ctx = m.hasNonNull("contextWindow") ? m.get("contextWindow").asInt() : null;
                String discoveredName = m.hasNonNull("discoveredName") ? m.get("discoveredName").asText() : null;
                String supplierLabel = m.hasNonNull("supplierLabel") ? m.get("supplierLabel").asText() : null;
                Boolean opaqueModelId = m.hasNonNull("opaqueModelId") ? m.get("opaqueModelId").asBoolean() : null;
                Integer maxOutputTokens = m.hasNonNull("maxOutputTokens") ? m.get("maxOutputTokens").asInt() : null;
                Boolean supportsVision = m.hasNonNull("supportsVision") ? m.get("supportsVision").asBoolean() : null;
                Boolean supportsTools = m.hasNonNull("supportsTools") ? m.get("supportsTools").asBoolean() : null;
                Boolean supportsReasoning = m.hasNonNull("supportsReasoning") ? m.get("supportsReasoning").asBoolean() : null;
                List<String> supportedEfforts = null;
                if (m.has("supportedEfforts") && m.get("supportedEfforts").isArray()) {
                    supportedEfforts = new ArrayList<>();
                    for (JsonNode eff : m.get("supportedEfforts")) {
                        if (eff.isTextual() && !eff.asText().isBlank()) {
                            supportedEfforts.add(eff.asText());
                        }
                    }
                }
                String nativeProtocol = m.hasNonNull("nativeProtocol") ? m.get("nativeProtocol").asText() : null;
                Double inputCost = m.hasNonNull("inputCostPerMtok") ? m.get("inputCostPerMtok").asDouble() : null;
                Double outputCost = m.hasNonNull("outputCostPerMtok") ? m.get("outputCostPerMtok").asDouble() : null;
                Double cacheReadCost = m.hasNonNull("cacheReadCostPerMtok") ? m.get("cacheReadCostPerMtok").asDouble() : null;
                Double cacheWriteCost = m.hasNonNull("cacheWriteCostPerMtok") ? m.get("cacheWriteCostPerMtok").asDouble() : null;
                models.add(new DiscoveredLocalModel(
                        m.path("id").asText(),
                        m.path("displayName").asText(),
                        m.path("runtime").asText(),
                        m.path("baseUrl").asText(),
                        sizeBytes,
                        paramSize,
                        ownedBy,
                        magpieLabel,
                        ctx,
                        discoveredName,
                        supplierLabel,
                        opaqueModelId,
                        maxOutputTokens,
                        supportsVision,
                        supportsTools,
                        supportsReasoning,
                        supportedEfforts,
                        nativeProtocol,
                        inputCost,
                        outputCost,
                        cacheReadCost,
                        cacheWriteCost
                ));
            }
        }
        return models;
    }

    @Override
    public ChatCompletionResult completeChat(ChatCompletionRequest request) {
        return invokeBridgeChat(request, false, null);
    }

    @Override
    public ChatCompletionResult streamChat(ChatCompletionRequest request, Consumer<String> onDelta) {
        return invokeBridgeChat(request, true, onDelta);
    }

    private ChatCompletionResult invokeBridgeChat(
            ChatCompletionRequest request,
            boolean stream,
            Consumer<String> onDelta
    ) {
        if (request == null || request.baseUrl() == null || request.baseUrl().isBlank()) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge", "Missing upstream baseUrl");
        }
        String protocol = normalizeProtocol(request.protocol());
        String upstreamBase = normalizeUpstreamBase(request.baseUrl(), protocol);
        String model = (request.model() == null || request.model().isBlank()) ? "gpt-4.1" : request.model().trim();

        try {
            String path;
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", model);
            body.put("stream", stream);

            if ("anthropic".equals(protocol)) {
                path = "/v1/messages";
                body.put("max_tokens", 2048);
                body.put("messages", toRoleMessages(request.messages(), protocol));
            } else if ("openai-responses".equals(protocol)) {
                path = "/v1/responses";
                body.put("input", toRoleMessages(request.messages(), protocol));
            } else {
                path = "/v1/chat/completions";
                body.put("messages", toRoleMessages(request.messages(), protocol));
            }

            String payloadJson = objectMapper.writeValueAsString(body);
            HttpRequest bridgeReq = buildChatHttpRequest(
                    bridgeBaseUrl.replaceAll("/+$", "") + path,
                    protocol,
                    request.apiKey(),
                    payloadJson,
                    upstreamBase
            );

            try {
                return sendAndParseChat(bridgeReq, protocol, stream, onDelta);
            } catch (IOException bridgeConnEx) {
                // If Boot is deployed standalone without a local Rust bridge daemon, call upstream directly
                String directUrl = resolveDirectUpstreamUrl(request.baseUrl(), path);
                HttpRequest directReq = buildChatHttpRequest(
                        directUrl,
                        protocol,
                        request.apiKey(),
                        payloadJson,
                        null
                );
                return sendAndParseChat(directReq, protocol, stream, onDelta);
            }
        } catch (Exception ex) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                    ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName());
        }
    }

    private HttpRequest buildChatHttpRequest(
            String targetUrl,
            String protocol,
            String apiKey,
            String payloadJson,
            String upstreamHeaderBase
    ) {
        HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                .uri(URI.create(targetUrl))
                .timeout(Duration.ofSeconds(60))
                .header("Content-Type", "application/json");
        if (upstreamHeaderBase != null) {
            reqBuilder.header("x-mateone-upstream-url", upstreamHeaderBase);
            reqBuilder.header("x-mateone-target-protocol", protocol);
        }
        if (apiKey != null && !apiKey.isBlank()) {
            String key = apiKey.trim();
            if ("anthropic".equals(protocol)) {
                reqBuilder.header("x-api-key", key);
                reqBuilder.header("anthropic-version", "2023-06-01");
            } else {
                reqBuilder.header("Authorization", "Bearer " + key);
            }
        }
        return reqBuilder
                .POST(HttpRequest.BodyPublishers.ofString(payloadJson, StandardCharsets.UTF_8))
                .build();
    }

    private ChatCompletionResult sendAndParseChat(
            HttpRequest httpReq,
            String protocol,
            boolean stream,
            Consumer<String> onDelta
    ) throws Exception {
        if (!stream) {
            HttpResponse<String> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                        "Upstream HTTP " + resp.statusCode() + ": " + truncate(resp.body(), 240));
            }
            return parseNonStreamResponse(protocol, resp.body());
        }

        HttpResponse<InputStream> resp = httpClient.send(httpReq, HttpResponse.BodyHandlers.ofInputStream());
        if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
            String errText = new String(resp.body().readAllBytes(), StandardCharsets.UTF_8);
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge",
                    "Upstream HTTP " + resp.statusCode() + ": " + truncate(errText, 240));
        }
        return parseSseStream(protocol, resp.body(), onDelta);
    }

    private static String resolveDirectUpstreamUrl(String rawBaseUrl, String path) {
        String clean = rawBaseUrl.trim().replaceAll("/+$", "");
        if (clean.endsWith("/v1beta/openai") && path.startsWith("/v1/")) {
            return clean + path.substring(3);
        }
        if (clean.endsWith("/v1") && path.startsWith("/v1/")) {
            return clean.substring(0, clean.length() - 3) + path;
        }
        return clean + path;
    }

    private ChatCompletionResult parseNonStreamResponse(String protocol, String raw) {
        try {
            JsonNode root = objectMapper.readTree(raw);
            StringBuilder text = new StringBuilder();
            long inTok = 0L;
            long outTok = 0L;
            if ("anthropic".equals(protocol)) {
                for (JsonNode block : root.path("content")) {
                    if ("text".equals(block.path("type").asText())) {
                        text.append(block.path("text").asText(""));
                    }
                }
                inTok = root.path("usage").path("input_tokens").asLong(0L);
                outTok = root.path("usage").path("output_tokens").asLong(0L);
            } else if ("openai-responses".equals(protocol)) {
                text.append(root.path("output_text").asText(""));
                if (text.isEmpty()) {
                    for (JsonNode item : root.path("output")) {
                        for (JsonNode c : item.path("content")) {
                            text.append(c.path("text").asText(""));
                        }
                    }
                }
                inTok = root.path("usage").path("input_tokens").asLong(0L);
                outTok = root.path("usage").path("output_tokens").asLong(0L);
            } else {
                JsonNode choices = root.path("choices");
                if (choices.isArray() && !choices.isEmpty()) {
                    text.append(choices.get(0).path("message").path("content").asText(""));
                }
                inTok = root.path("usage").path("prompt_tokens").asLong(0L);
                outTok = root.path("usage").path("completion_tokens").asLong(0L);
            }
            String out = text.toString();
            if (out.isEmpty()) {
                return new ChatCompletionResult(false, "", inTok, outTok, "rust-llm-bridge", "Empty model response");
            }
            return new ChatCompletionResult(true, out, inTok, outTok, "rust-llm-bridge/" + protocol, null);
        } catch (Exception e) {
            return new ChatCompletionResult(false, "", 0L, 0L, "rust-llm-bridge", "Invalid upstream JSON");
        }
    }

    private ChatCompletionResult parseSseStream(
            String protocol,
            InputStream stream,
            Consumer<String> onDelta
    ) throws Exception {
        StringBuilder full = new StringBuilder();
        long inTok = 0L;
        long outTok = 0L;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            String line;
            String currentEvent = "message";
            StringBuilder dataBuf = new StringBuilder();
            while ((line = reader.readLine()) != null) {
                if (line.isEmpty()) {
                    if (!dataBuf.isEmpty()) {
                        String payload = dataBuf.toString().trim();
                        dataBuf.setLength(0);
                        if (!"[DONE]".equals(payload)) {
                            long[] usage = processSseEvent(protocol, currentEvent, payload, full, onDelta);
                            if (usage[0] > 0) inTok = usage[0];
                            if (usage[1] > 0) outTok = usage[1];
                        }
                    }
                    currentEvent = "message";
                    continue;
                }
                if (line.startsWith("event:")) {
                    currentEvent = line.substring(6).trim();
                } else if (line.startsWith("data:")) {
                    if (!dataBuf.isEmpty()) dataBuf.append('\n');
                    dataBuf.append(line.substring(5).trim());
                }
            }
            if (!dataBuf.isEmpty()) {
                String payload = dataBuf.toString().trim();
                if (!"[DONE]".equals(payload)) {
                    long[] usage = processSseEvent(protocol, currentEvent, payload, full, onDelta);
                    if (usage[0] > 0) inTok = usage[0];
                    if (usage[1] > 0) outTok = usage[1];
                }
            }
        }
        String resultText = full.toString();
        if (resultText.isEmpty()) {
            return new ChatCompletionResult(false, "", inTok, outTok, "rust-llm-bridge", "Stream finished with empty output");
        }
        if (outTok == 0L) {
            outTok = Math.max(1L, resultText.length() / 4L);
        }
        return new ChatCompletionResult(true, resultText, inTok, outTok, "rust-llm-bridge/" + protocol, null);
    }

    private long[] processSseEvent(
            String protocol,
            String eventName,
            String payload,
            StringBuilder full,
            Consumer<String> onDelta
    ) {
        long inTok = 0L;
        long outTok = 0L;
        try {
            JsonNode root = objectMapper.readTree(payload);
            String delta = "";
            if ("anthropic".equals(protocol)) {
                String type = root.path("type").asText(eventName);
                if ("content_block_delta".equals(type)) {
                    delta = root.path("delta").path("text").asText("");
                } else if ("message_delta".equals(type)) {
                    outTok = root.path("usage").path("output_tokens").asLong(0L);
                } else if ("message_start".equals(type)) {
                    inTok = root.path("message").path("usage").path("input_tokens").asLong(0L);
                }
            } else if ("openai-responses".equals(protocol)) {
                String type = root.path("type").asText(eventName);
                if ("response.output_text.delta".equals(type)) {
                    delta = root.path("delta").asText("");
                } else if ("response.completed".equals(type)) {
                    inTok = root.path("response").path("usage").path("input_tokens").asLong(0L);
                    outTok = root.path("response").path("usage").path("output_tokens").asLong(0L);
                }
            } else {
                JsonNode choices = root.path("choices");
                if (choices.isArray() && !choices.isEmpty()) {
                    delta = choices.get(0).path("delta").path("content").asText("");
                }
                if (root.has("usage")) {
                    inTok = root.path("usage").path("prompt_tokens").asLong(0L);
                    outTok = root.path("usage").path("completion_tokens").asLong(0L);
                }
            }
            if (!delta.isEmpty()) {
                full.append(delta);
                if (onDelta != null) {
                    onDelta.accept(delta);
                }
            }
        } catch (Exception ignored) {
            // Skip malformed SSE event frame
        }
        return new long[]{inTok, outTok};
    }

    private static String normalizeProtocol(String raw) {
        if (raw == null || raw.isBlank()) return "openai-chat";
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        if ("anthropic".equals(lower) || "openai-responses".equals(lower) || "openai-chat".equals(lower)) {
            return lower;
        }
        return "openai-chat";
    }

    private static String normalizeUpstreamBase(String baseUrl, String protocol) {
        String clean = baseUrl.trim().replaceAll("/+$", "");
        if (clean.endsWith("/v1")) {
            clean = clean.substring(0, clean.length() - 3);
        }
        return clean;
    }

    private static final Pattern ATTACHED_IMAGE_PATTERN =
            Pattern.compile("<attached-image\\b([^>]*)>[\\s\\S]*?</attached-image>\\s*", Pattern.CASE_INSENSITIVE);
    private static final Pattern DATA_URL_BASE64_PATTERN =
            Pattern.compile("^data:(image/[a-zA-Z0-9.+-]+);base64,(.+)$", Pattern.DOTALL);

    private record ParsedImageTag(String name, String mime, String path, String dataUrl) {}

    private static String unescapeXmlAttr(String value) {
        if (value == null) return "";
        return value
                .replace("&quot;", "\"")
                .replace("&lt;", "<")
                .replace("&gt;", ">")
                .replace("&amp;", "&");
    }

    private static String readXmlAttr(String attrs, String attrName) {
        Pattern p = Pattern.compile("(?:^|\\s)" + Pattern.quote(attrName) + "=\"([^\"]*)\"");
        Matcher m = p.matcher(attrs);
        return m.find() ? unescapeXmlAttr(m.group(1)) : null;
    }

    static String stripAttachedImageDataUrls(String raw) {
        if (raw == null || raw.isEmpty()) return "";
        Matcher m = ATTACHED_IMAGE_PATTERN.matcher(raw);
        StringBuilder sb = new StringBuilder();
        while (m.find()) {
            String attrs = m.group(1);
            String name = readXmlAttr(attrs, "name");
            String path = readXmlAttr(attrs, "path");
            String label = (name == null || name.isBlank()) ? "image" : name;
            String replacement = (path != null && !path.isBlank())
                    ? "[attached image: " + label + " (" + path + ")]\n"
                    : "[attached image: " + label + "]\n";
            m.appendReplacement(sb, Matcher.quoteReplacement(replacement));
        }
        m.appendTail(sb);
        return sb.toString().trim();
    }

    private static Object buildMultimodalContent(String raw, String protocol) {
        List<ParsedImageTag> images = new ArrayList<>();
        Matcher m = ATTACHED_IMAGE_PATTERN.matcher(raw);
        StringBuilder cleanedBuf = new StringBuilder();
        while (m.find()) {
            String attrs = m.group(1);
            String name = readXmlAttr(attrs, "name");
            String mime = readXmlAttr(attrs, "mime");
            String path = readXmlAttr(attrs, "path");
            String dataUrl = readXmlAttr(attrs, "data-url");
            if (dataUrl != null && dataUrl.startsWith("data:image/")) {
                images.add(new ParsedImageTag(
                        (name == null || name.isBlank()) ? "image" : name,
                        (mime == null || mime.isBlank()) ? "image/png" : mime,
                        path,
                        dataUrl
                ));
            }
            m.appendReplacement(cleanedBuf, "");
        }
        m.appendTail(cleanedBuf);
        if (images.isEmpty()) {
            String stripped = stripAttachedImageDataUrls(raw);
            if ("openai-responses".equals(protocol)) {
                return List.of(Map.of("type", "input_text", "text", stripped));
            }
            return stripped;
        }
        String text = cleanedBuf.toString().trim();
        if (text.isEmpty()) {
            text = "Please inspect the attached image(s).";
        }
        List<Map<String, Object>> parts = new ArrayList<>();
        if ("anthropic".equals(protocol)) {
            for (ParsedImageTag img : images) {
                Matcher dm = DATA_URL_BASE64_PATTERN.matcher(img.dataUrl());
                if (!dm.matches()) continue;
                String mediaType = dm.group(1);
                String base64Payload = dm.group(2);
                Map<String, Object> source = new LinkedHashMap<>();
                source.put("type", "base64");
                source.put("media_type", mediaType);
                source.put("data", base64Payload);
                Map<String, Object> block = new LinkedHashMap<>();
                block.put("type", "image");
                block.put("source", source);
                parts.add(block);
            }
            parts.add(Map.of("type", "text", "text", text));
        } else if ("openai-responses".equals(protocol)) {
            parts.add(Map.of("type", "input_text", "text", text));
            for (ParsedImageTag img : images) {
                parts.add(Map.of("type", "input_image", "image_url", img.dataUrl()));
            }
        } else {
            parts.add(Map.of("type", "text", "text", text));
            for (ParsedImageTag img : images) {
                parts.add(Map.of("type", "image_url", "image_url", Map.of("url", img.dataUrl())));
            }
        }
        return parts.isEmpty() ? text : parts;
    }

    static List<Map<String, Object>> toRoleMessages(List<ChatMessage> messages, String protocol) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (messages == null || messages.isEmpty()) {
            return out;
        }
        int lastUserIdx = -1;
        for (int i = messages.size() - 1; i >= 0; i--) {
            ChatMessage m = messages.get(i);
            String role = (m.role() == null || m.role().isBlank()) ? "user" : m.role().trim();
            if ("user".equalsIgnoreCase(role) && m.content() != null && !m.content().isBlank()) {
                lastUserIdx = i;
                break;
            }
        }
        boolean isResponses = "openai-responses".equals(protocol);
        for (int i = 0; i < messages.size(); i++) {
            ChatMessage m = messages.get(i);
            if (m.content() == null || m.content().isBlank()) continue;
            String role = (m.role() == null || m.role().isBlank()) ? "user" : m.role().trim();
            Object content;
            if (i == lastUserIdx) {
                content = buildMultimodalContent(m.content(), protocol);
            } else {
                String stripped = stripAttachedImageDataUrls(m.content());
                if (stripped.isBlank()) continue;
                if (isResponses) {
                    String partType = "assistant".equalsIgnoreCase(role) ? "output_text" : "input_text";
                    content = List.of(Map.of("type", partType, "text", stripped));
                } else {
                    content = stripped;
                }
            }
            if (content instanceof String s && s.isBlank()) continue;
            Map<String, Object> msg = new LinkedHashMap<>();
            if (isResponses) {
                msg.put("type", "message");
            }
            msg.put("role", role);
            msg.put("content", content);
            out.add(msg);
        }
        return out;
    }

    private static String truncate(String s, int max) {
        if (s == null) return "";
        return s.length() <= max ? s : s.substring(0, max) + "...";
    }

    private List<ProviderDescriptor> fallbackProviders() {
        if (cachedFallbackCatalog != null) {
            return cachedFallbackCatalog;
        }
        try (InputStream is = RustLlmBridgeAdapter.class.getResourceAsStream("/catalog/providers_catalog.json")) {
            if (is != null) {
                JsonNode arr = objectMapper.readTree(is);
                if (arr != null && arr.isArray()) {
                    List<ProviderDescriptor> loaded = parseProvidersArray(arr);
                    cachedFallbackCatalog = List.copyOf(loaded);
                    return cachedFallbackCatalog;
                }
            }
        } catch (Exception ignored) {
            // Fallback below if classpath resource unreadable
        }
        return List.of(
                new ProviderDescriptor("anthropic", "Anthropic", "anthropic", "https://api.anthropic.com", true, List.of()),
                new ProviderDescriptor("openai", "OpenAI", "openai-responses", "https://api.openai.com/v1", true, List.of()),
                new ProviderDescriptor("magpie", "Magpie", "openai-chat", "http://127.0.0.1:3425/v1", true, List.of()),
                new ProviderDescriptor("custom", "Custom BYOK Provider", "openai-chat", "https://api.example.com/v1", true, List.of())
        );
    }

    public String getBridgeBaseUrl() {
        return bridgeBaseUrl;
    }
}
