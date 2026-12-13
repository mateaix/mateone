#!/usr/bin/env python3
"""
Synchronize Cindy's official provider presets and model catalogs into
MateOne's Rust and Java embedded catalog JSON files.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CINDY_CATALOG_DIR = Path("/Users/mate/Codes/Open-Source/ai/cindy/packages/model-providers/catalog")
RUST_OUT = ROOT / "rust/crates/llm-bridge/catalog/cindy_providers.json"
JAVA_OUT = ROOT / "java/mateone-infrastructure/src/main/resources/catalog/cindy_providers.json"


def norm_wire_protocol(raw: str | None) -> str:
    if not raw:
        return "openai-chat"
    v = raw.strip().lower()
    if "anthropic" in v:
        return "anthropic"
    if "responses" in v:
        return "openai-responses"
    if "google" in v or "gemini" in v:
        return "google-genai"
    return "openai-chat"


def infer_vendor(model_id: str, fallback_provider: str) -> str:
    low = model_id.lower()
    if low.startswith("gpt-") or low.startswith("o1") or low.startswith("o3") or low.startswith("o4") or "codex" in low or low.startswith("openai/") or low == "chat-latest":
        return "OPENAI"
    if low.startswith("claude") or "anthropic/" in low:
        return "ANTHROPIC"
    if low.startswith("gemini") or "nano banana" in low or low.startswith("deep-research") or "google/" in low:
        return "GOOGLE"
    if "deepseek" in low:
        return "DEEPSEEK"
    if "qwen" in low or "qwq" in low:
        return "QWEN"
    if "glm" in low or "z-ai/" in low:
        return "GLM"
    if "kimi" in low or "moonshot" in low:
        return "KIMI"
    if "minimax" in low:
        return "MINIMAX"
    if "grok" in low or "x-ai/" in low:
        return "XAI"
    if "llama" in low or "meta-llama/" in low:
        return "META"
    if "mistral" in low or "codestral" in low or "devstral" in low or "pixtral" in low:
        return "MISTRAL"
    if "doubao" in low or "ark-" in low:
        return "VOLCENGINE"
    if "mimo" in low:
        return "XIAOMI"
    if "step" in low:
        return "STEPFUN"
    if "hunyuan" in low:
        return "TENCENT"
    if "nova" in low or "titan" in low:
        return "AMAZON"
    clean = fallback_provider.upper().replace("-", "_")
    return clean.split("_")[0] if clean else "OTHER"


def infer_modality(model_id: str, name: str, raw: dict[str, Any]) -> str:
    modalities = raw.get("modalities") or {}
    outputs = [str(o).lower() for o in (modalities.get("output") or [])]
    inputs = [str(i).lower() for i in (modalities.get("input") or [])]
    low = f"{model_id} {name}".lower()
    if "image" in outputs or "imagen" in low or "-image" in low or "dall-e" in low or "nano banana" in low:
        return "image"
    if "audio" in outputs or "tts" in low or "whisper" in low or "transcribe" in low or "realtime" in low or "speech" in low:
        return "audio"
    if "embedding" in low or "embed" in low:
        return "embedding"
    if "video" in outputs or "sora" in low or "veo" in low:
        return "video"
    if "image" in inputs:
        return "chat"
    return "chat"


def infer_brand(provider_id: str, name: str) -> str:
    low = f"{provider_id} {name}".lower()
    for token, brand in [
        ("magpie", "magpie"),
        ("openai-codex", "openai"),
        ("openai", "openai"),
        ("anthropic", "anthropic"),
        ("claude", "anthropic"),
        ("google", "google"),
        ("gemini", "google"),
        ("deepseek", "deepseek"),
        ("zhipu", "zhipu"),
        ("zai", "zai"),
        ("glm", "zhipu"),
        ("moonshot", "moonshot"),
        ("kimi", "moonshot"),
        ("aliyun", "alibaba"),
        ("qwen", "alibaba"),
        ("minimax", "minimax"),
        ("xai", "xai"),
        ("grok", "xai"),
        ("openrouter", "openrouter"),
        ("ollama", "ollama"),
        ("lmstudio", "lmstudio"),
        ("lm-studio", "lmstudio"),
        ("llamacpp", "llamacpp"),
        ("llama-cpp", "llamacpp"),
        ("vllm", "vllm"),
        ("litellm", "litellm"),
        ("xiaomi", "xiaomimimo"),
        ("volcengine", "volcengine"),
        ("siliconflow", "siliconflow"),
        ("tencent", "tencentcloud"),
        ("mistral", "mistral"),
        ("groq", "groq"),
        ("bedrock", "bedrock"),
        ("azure", "azure"),
        ("cloudflare", "cloudflare"),
        ("vercel", "vercel"),
        ("github-copilot", "githubcopilot"),
        ("huggingface", "huggingface"),
        ("nvidia", "nvidia"),
        ("together", "together"),
        ("fireworks", "fireworks"),
        ("cerebras", "cerebras"),
        ("baseten", "baseten"),
        ("stepfun", "stepfun"),
        ("longcat", "longcat"),
        ("iflytek", "iflytek-maas"),
        ("sub2api", "sub2api"),
        ("openhubs", "openhubs"),
        ("agnes", "agnes"),
        ("hinoki", "hinoki"),
        ("opencode", "opencode"),
        ("open-design", "open-design"),
        ("command-code", "command-code"),
        ("tokenrhythm", "tokenrhythm"),
        ("ant-ling", "antgroup"),
    ]:
        if token in low:
            return brand
    return "custom"


def normalize_catalog_model(m: dict[str, Any], provider_id: str, default_wire: str) -> dict[str, Any]:
    mid = str(m.get("id") or "").strip()
    display = str(m.get("name") or m.get("displayName") or mid).strip() or mid
    efforts = m.get("efforts") or m.get("reasoningEfforts") or []
    default_effort = m.get("defaultEffort") or m.get("reasoningDefaultEffort")
    eo = m.get("engineOverrides") or {}
    for eng in ("pi", "codex", "claude-code"):
        ov = eo.get(eng) or {}
        if not efforts and ov.get("reasoningEfforts"):
            efforts = ov.get("reasoningEfforts")
        if not default_effort and ov.get("reasoningDefaultEffort"):
            default_effort = ov.get("reasoningDefaultEffort")

    thinking = bool(m.get("reasoning") or efforts or any((eo.get(e) or {}).get("reasoning") for e in eo))
    if thinking and not efforts:
        efforts = ["low", "medium", "high"]
    if not default_effort and efforts:
        default_effort = "high" if "high" in efforts else efforts[-1]

    cost = m.get("cost") or {}
    in_cost = float(cost.get("input", m.get("inputCostPerMtok", 0.0)) or 0.0)
    out_cost = float(cost.get("output", m.get("outputCostPerMtok", 0.0)) or 0.0)
    ctx = int(m.get("contextWindow") or 128_000)
    max_out = int(m.get("maxOutput") or m.get("maxOutputTokens") or 16_384)
    vision = bool(
        m.get("supportsImageInput")
        or ("image" in ((m.get("modalities") or {}).get("input") or []))
    )
    pi_api = ((m.get("execution") or {}).get("pi") or {}).get("api")
    wire = norm_wire_protocol(pi_api) if pi_api else default_wire

    return {
        "id": mid,
        "displayName": display,
        "providerId": provider_id,
        "vendor": infer_vendor(mid, provider_id),
        "modality": infer_modality(mid, display, m),
        "capabilities": {
            "vision": vision,
            "toolUse": True,
            "thinking": thinking,
            "effortLevels": list(efforts),
            "defaultEffort": default_effort,
            "contextWindow": ctx,
            "maxOutputTokens": max_out,
            "inputCostPerMtok": in_cost,
            "outputCostPerMtok": out_cost,
            "wireProtocol": wire,
        },
    }


def main() -> None:
    providers_raw = json.loads((CINDY_CATALOG_DIR / "providers.json").read_text())
    models_raw = json.loads((CINDY_CATALOG_DIR / "provider-models.json").read_text())
    pm_map: dict[str, Any] = models_raw.get("providers", {})

    def models_for_key(key: str, target_pid: str, default_wire: str) -> list[dict[str, Any]]:
        entry = pm_map.get(key)
        if not entry:
            return []
        raw_list = entry if isinstance(entry, list) else entry.get("models", [])
        return [normalize_catalog_model(m, target_pid, default_wire) for m in raw_list if m.get("id")]

    def merge_models(primary: list[dict[str, Any]], extra: list[dict[str, Any]]) -> list[dict[str, Any]]:
        seen = {m["id"].lower() for m in primary}
        merged = list(primary)
        for m in extra:
            if m["id"].lower() not in seen:
                seen.add(m["id"].lower())
                merged.append(m)
        return merged

    entries: dict[str, dict[str, Any]] = {}

    # 1. Core official providers from provider-models.json
    core_defs = [
        ("openai", "OpenAI", "OpenAI", "official", "openai-responses", "https://api.openai.com/v1", "https://platform.openai.com/docs", "global", True, True),
        ("openai-codex", "ChatGPT / Codex Subscription", "ChatGPT / Codex", "official", "openai-responses", "https://chatgpt.com/backend-api/codex", "https://chatgpt.com", "global", True, True),
        ("anthropic", "Anthropic", "Anthropic", "official", "anthropic", "https://api.anthropic.com", "https://docs.anthropic.com", "global", True, True),
        ("google", "Google Gemini", "Google Gemini", "official", "google-genai", "https://generativelanguage.googleapis.com/v1beta", "https://ai.google.dev/gemini-api/docs", "global", False, True),
        ("deepseek", "DeepSeek", "DeepSeek", "official", "openai-chat", "https://api.deepseek.com/v1", "https://api-docs.deepseek.com", "cn", False, False),
        ("xai", "xAI Grok", "xAI Grok", "official", "openai-responses", "https://api.x.ai/v1", "https://docs.x.ai", "global", False, False),
        ("openrouter", "OpenRouter", "OpenRouter", "gateway", "openai-chat", "https://openrouter.ai/api/v1", "https://openrouter.ai/docs", "global", False, False),
    ]

    for pid, name, name_en, cat, wire, base_url, docs, region, fast, sub in core_defs:
        ms = models_for_key(pid, pid, wire)
        if pid == "openai":
            # Include latest GPT-6.x / 5.x models shown in Cindy's OpenAI + Codex unified view
            codex_ms = models_for_key("openai-codex", "openai", wire)
            ms = merge_models(codex_ms, ms)
        entries[pid] = {
            "id": pid,
            "name": name,
            "nameEn": name_en,
            "category": cat,
            "wireProtocol": wire,
            "defaultBaseUrl": base_url,
            "docsUrl": docs,
            "regionHint": region,
            "brandKind": infer_brand(pid, name),
            "isLocal": False,
            "supportsSharing": True,
            "supportsFastMode": fast,
            "supportsSubscription": sub,
            "runtimes": {},
            "models": ms,
        }

    # 2. All 43 presets from providers.json (including Magpie, China plans, local routers)
    preset_pm_alias = {
        "zhipu-glm-cn": "zai",
        "zhipu-glm-global": "zai",
        "zhipu-coding-plan-cn": "zai-coding-cn",
        "zai-coding-plan-global": "zai-coding-cn",
        "moonshot-kimi-cn": "moonshotai-cn",
        "moonshot-kimi-global": "moonshotai",
        "moonshot-kimi-code": "kimi-coding",
        "minimax-cn": "minimax-cn",
        "minimax-global": "minimax",
        "google-gemini-api": "google",
        "xiaomi-mimo-api-cn": "xiaomi",
        "xiaomi-mimo-token-plan-cn": "xiaomi-token-plan-cn",
        "aliyun-bailian-coding": "qwen-token-plan-cn",
        "aliyun-bailian-token-plan-cn": "qwen-token-plan-cn",
        "aliyun-bailian-token-plan-team-cn": "qwen-token-plan",
        "opencode": "opencode",
        "opencode-go": "opencode-go",
        "openrouter": "openrouter",
        "vercel-ai-gateway": "vercel-ai-gateway",
        "deepseek": "deepseek",
    }

    local_preset_ids = {"magpie", "ollama", "lmstudio", "llamacpp", "vllm"}

    for pr in providers_raw.get("presets", []):
        pid = pr["id"]
        runtimes_raw = pr.get("runtimes") or {}
        runtime_urls: dict[str, str] = {}
        first_base = pr.get("baseUrl") or ""
        first_wire = norm_wire_protocol(pr.get("wireProtocol") or pr.get("api"))
        for eng, cfg in runtimes_raw.items():
            if isinstance(cfg, dict) and cfg.get("baseUrl"):
                runtime_urls[eng] = cfg["baseUrl"]
                if not first_base:
                    first_base = cfg["baseUrl"]
                    first_wire = norm_wire_protocol(cfg.get("wireProtocol"))
        if pid == "magpie":
            first_base = "http://127.0.0.1:3425/v1"
            first_wire = "openai-chat"
        elif pid == "lmstudio" and not first_base:
            first_base = "http://127.0.0.1:1234/v1"
        elif pid == "llamacpp" and not first_base:
            first_base = "http://127.0.0.1:8088/v1"
        elif pid == "vllm" and not first_base:
            first_base = "http://127.0.0.1:8000/v1"
        elif pid == "litellm" and not first_base:
            first_base = "http://127.0.0.1:4000/v1"

        preset_models = [
            normalize_catalog_model(m, pid, first_wire)
            for m in (pr.get("models") or [])
            if m.get("id")
        ]
        if pid in preset_pm_alias:
            preset_models = merge_models(preset_models, models_for_key(preset_pm_alias[pid], pid, first_wire))

        if pid in entries:
            entries[pid]["models"] = merge_models(preset_models, entries[pid]["models"])
            if runtime_urls:
                entries[pid]["runtimes"] = runtime_urls
            if pr.get("docsUrl"):
                entries[pid]["docsUrl"] = pr["docsUrl"]
            continue

        is_local = pid in local_preset_ids or ("127.0.0.1" in first_base)
        region = pr.get("regionHint") or ("cn" if "-cn" in pid else "global")
        cat = "local" if is_local else ("cn" if region == "cn" else "gateway")
        entries[pid] = {
            "id": pid,
            "name": pr.get("name") or pid,
            "nameEn": pr.get("nameEn") or pr.get("name") or pid,
            "category": cat,
            "wireProtocol": first_wire,
            "defaultBaseUrl": first_base or "https://api.example.com/v1",
            "docsUrl": pr.get("docsUrl"),
            "regionHint": region,
            "brandKind": infer_brand(pid, pr.get("name") or pid),
            "isLocal": is_local,
            "supportsSharing": True,
            "supportsFastMode": False,
            "supportsSubscription": "plan" in pid or "coding" in pid,
            "runtimes": runtime_urls,
            "models": preset_models,
        }

    # 3. Remaining providers from provider-models.json (Bedrock, Azure, Copilot, Groq, Mistral, etc.)
    extra_pm_meta = {
        "amazon-bedrock": ("Amazon Bedrock", "gateway", "openai-chat", "https://bedrock-runtime.us-east-1.amazonaws.com"),
        "azure-openai-responses": ("Microsoft Azure OpenAI", "gateway", "openai-responses", "https://{resource}.openai.azure.com/openai/v1"),
        "github-copilot": ("GitHub Copilot", "official", "openai-chat", "https://api.githubcopilot.com"),
        "google-vertex": ("Google Vertex AI", "gateway", "google-genai", "https://us-central1-aiplatform.googleapis.com"),
        "groq": ("Groq", "official", "openai-chat", "https://api.groq.com/openai/v1"),
        "mistral": ("Mistral AI", "official", "openai-chat", "https://api.mistral.ai/v1"),
        "cerebras": ("Cerebras", "official", "openai-chat", "https://api.cerebras.ai/v1"),
        "fireworks": ("Fireworks AI", "official", "openai-chat", "https://api.fireworks.ai/inference/v1"),
        "together": ("Together AI", "official", "openai-chat", "https://api.together.xyz/v1"),
        "nvidia": ("NVIDIA NIM", "official", "openai-chat", "https://integrate.api.nvidia.com/v1"),
        "huggingface": ("Hugging Face", "gateway", "openai-chat", "https://router.huggingface.co/v1"),
        "cloudflare-workers-ai": ("Cloudflare Workers AI", "gateway", "openai-chat", "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1"),
        "cloudflare-ai-gateway": ("Cloudflare AI Gateway", "gateway", "openai-chat", "https://gateway.ai.cloudflare.com/v1"),
        "baseten": ("Baseten", "gateway", "openai-chat", "https://inference.baseten.co/v1"),
        "ant-ling": ("Ant Ling (百灵)", "cn", "openai-chat", "https://api.ling.alipay.com/v1"),
    }
    for pid, (label, cat, wire, base_url) in extra_pm_meta.items():
        if pid in entries:
            continue
        ms = models_for_key(pid, pid, wire)
        entries[pid] = {
            "id": pid,
            "name": label,
            "nameEn": label,
            "category": cat,
            "wireProtocol": wire,
            "defaultBaseUrl": base_url,
            "docsUrl": None,
            "regionHint": "cn" if cat == "cn" else "global",
            "brandKind": infer_brand(pid, label),
            "isLocal": False,
            "supportsSharing": True,
            "supportsFastMode": False,
            "supportsSubscription": pid == "github-copilot",
            "runtimes": {},
            "models": ms,
        }

    # 4. Standard Ollama local + custom fallback presets so existing ids always work
    if "ollama" not in entries:
        entries["ollama"] = {
            "id": "ollama",
            "name": "Ollama (Local)",
            "nameEn": "Ollama (Local)",
            "category": "local",
            "wireProtocol": "openai-chat",
            "defaultBaseUrl": "http://127.0.0.1:11434/v1",
            "docsUrl": "https://ollama.com",
            "regionHint": "global",
            "brandKind": "ollama",
            "isLocal": True,
            "supportsSharing": True,
            "supportsFastMode": False,
            "supportsSubscription": False,
            "runtimes": {},
            "models": [
                {
                    "id": "qwen3-coder:32b",
                    "displayName": "Qwen3 Coder 32B",
                    "providerId": "ollama",
                    "vendor": "QWEN",
                    "modality": "chat",
                    "capabilities": {
                        "vision": False,
                        "toolUse": True,
                        "thinking": True,
                        "effortLevels": ["low", "medium", "high"],
                        "defaultEffort": "medium",
                        "contextWindow": 131072,
                        "maxOutputTokens": 16384,
                        "inputCostPerMtok": 0.0,
                        "outputCostPerMtok": 0.0,
                        "wireProtocol": "openai-chat",
                    },
                }
            ],
        }

    if "custom" not in entries:
        entries["custom"] = {
            "id": "custom",
            "name": "Custom BYOK Provider",
            "nameEn": "Custom Provider",
            "category": "custom",
            "wireProtocol": "openai-chat",
            "defaultBaseUrl": "https://api.example.com/v1",
            "docsUrl": None,
            "regionHint": "global",
            "brandKind": "custom",
            "isLocal": False,
            "supportsSharing": True,
            "supportsFastMode": False,
            "supportsSubscription": False,
            "runtimes": {},
            "models": [],
        }

    # Curated ordering (matching Cindy rail + categorized gallery)
    priority = [
        "openai",
        "anthropic",
        "magpie",
        "google",
        "google-gemini-api",
        "deepseek",
        "xai",
        "openai-codex",
        "openrouter",
        "ollama",
        "zhipu-glm-cn",
        "zhipu-coding-plan-cn",
        "moonshot-kimi-cn",
        "moonshot-kimi-code",
        "aliyun-bailian-coding",
        "aliyun-bailian-token-plan-cn",
        "aliyun-bailian-token-plan-team-cn",
        "minimax-cn",
        "volcengine-api",
        "volcengine-agent-plan",
        "siliconflow-cn",
        "tencentcloud-coding-plan",
        "xiaomi-mimo-api-cn",
        "xiaomi-mimo-token-plan-cn",
        "lmstudio",
        "llamacpp",
        "vllm",
        "litellm",
    ]
    ordered: list[dict[str, Any]] = []
    seen_pids: set[str] = set()
    for pid in priority:
        if pid in entries:
            ordered.append(entries[pid])
            seen_pids.add(pid)
    for pid, obj in entries.items():
        if pid not in seen_pids:
            ordered.append(obj)

    payload = json.dumps(ordered, ensure_ascii=False, separators=(",", ":"))
    for target in (RUST_OUT, JAVA_OUT):
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(payload)

    total_models = sum(len(p["models"]) for p in ordered)
    print(f"Synced {len(ordered)} providers and {total_models} models -> {RUST_OUT} & {JAVA_OUT}")


if __name__ == "__main__":
    main()
