# MateOne README Visual Design System

Reproducible brand visual studio for all MateOne GitHub README artwork, technical schematics, Apple-style real product closeups, and the recorded product demo GIF.

## 1. Three Visual Directions Evaluated

| Direction | Palette & Material | Mood & Reference | Light/Dark GitHub Fit | Decision |
| --- | --- | --- | --- | --- |
| **A · Swiss Alabaster Gallery** | Warm stone `#F5F5F2`, matte ink `#111111`, ultra-thin `#E5E5E0` rules | Dieter Rams / Stripe editorial print catalog | Elegant on Light, feels like a bright white rectangle on GitHub Dark | Borrowed its **8px Swiss Grid** and editorial restraint |
| **B · Apple Keynote Obsidian** | Machined Space Black `#0A0A0C`, physical top-softbox falloff, `28px` continuous outer corners, `1px` titanium rim `rgba(255,255,255,0.13)` | Apple Keynote / Pro Display hardware showcase / Linear craft | Floats cleanly like a framed monolith on **GitHub Light**; melts seamlessly with subtle depth on **GitHub Dark** | **SELECTED** — highest brand recognition & dual-mode elegance |
| **C · Monolithic Architectural Blueprint** | Stark monochrome `#09090B` / `#FAFAFA`, coordinate crosshairs, schematic callouts | Teenage Engineering / Vercel technical spec sheet | Sharp developer look, slightly austere and cooler than a flagship launch | Borrowed its **clean orthogonal bus geometry** for the architecture diagram |

## 2. Unified Design Tokens (`tokens.py`)

- **Frame**: `1600×900` (16:9 Keynote cinema aspect), rendered at 2× crisp legibility (`device_scale_factor=2` or supersampled).
- **Geometry**: Outer corner radius `28px`, elevated hardware panel radius `16px`, inner chip radius `999px`, `8px` spatial grid.
- **Stage Lighting**: Physical softbox radial falloff from top center (`rgba(255,255,255,0.065)` → transparent at `62%`). No neon glows, no rainbow gradients, no particles, no decorative emojis.
- **Typography**:
  - Sans: `-apple-system, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans", "Apple SD Gothic Neo", "Helvetica Neue", sans-serif` (display tracking `-0.03em`).
  - Mono: `"SF Mono", "JetBrains Mono", Menlo, monospace`.
- **Neutral Ink**: `#F5F5F7` primary, `#A1A1A6` secondary, `#6E6E73` tertiary/eyebrow.
- **Semantic Accents** (hairlines, status dots, and active paths only):
  - Rust Local Execution: `#34D399`
  - Java Control Plane / Governance: `#3B82F6`
  - Human Gate / Active Focus: `#F59E0B`

## 3. Asset Inventory

1. **Hero Brand Cover** — `docs/public/readme/{lang}-cover.{png,svg}` (`en`, `zh-CN`, `ja`, `es`, `ko`).
2. **Multi-Agent Orchestration** — `docs/public/readme/{lang}-orchestration.{png,svg}` (`en`, `zh-CN`, `ja`, `es`, `ko`).
3. **Core Product Closeups** (real running MateOne UI, Apple macro framing) — `docs/public/readme/{lang}-{arena,team,diff,approval}.png`.
4. **Dual-Plane Architecture** — `docs/public/architecture{suffix}.{png,svg}` (`""`, `.zh-CN`, `.ja`, `.es`, `.ko`).
5. **Recorded Product Demo GIF** — `docs/public/readme/mateone-demo.gif` (`960×540`, ~24s, real live MateOne UI interactions).

## 4. Regeneration Pipeline

Ensure MateOne Web UI (`http://127.0.0.1:5173`) and local Rust services (`:8081`, `:8082`) are running, then execute:

```bash
PY=/opt/homebrew/opt/python@3.11/bin/python3.11
$PY docs/design-studio/capture_real_ui.py
$PY docs/design-studio/render_assets.py
$PY docs/design-studio/build_demo_gif.py
rm -rf docs/design-studio/.tmp_captures docs/design-studio/.tmp_video
```

All generated SVGs set `lang="{lang}"` on the root `<svg>` element and are validated by `python3 docs/check.py`.
