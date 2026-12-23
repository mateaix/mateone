"""Pure vector SVG generators for MateOne Keynote README visuals."""

from __future__ import annotations

from html import escape

from tokens import COLORS, COPY, FONT_MONO, FONT_SANS, HEIGHT, MATEONE_MARK_PATH, WIDTH


def _svg_defs(prefix: str) -> str:
    return f"""  <defs>
    <radialGradient id="{prefix}-softbox" cx="50%" cy="-8%" r="68%">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.085"/>
      <stop offset="52%" stop-color="#FFFFFF" stop-opacity="0.02"/>
      <stop offset="100%" stop-color="#0A0A0C" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="{prefix}-rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.22"/>
      <stop offset="35%" stop-color="#FFFFFF" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.05"/>
    </linearGradient>
    <linearGradient id="{prefix}-rust-top" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="{COLORS['rust']}" stop-opacity="0"/>
      <stop offset="50%" stop-color="{COLORS['rust']}" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="{COLORS['rust']}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="{prefix}-java-top" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="{COLORS['java']}" stop-opacity="0"/>
      <stop offset="50%" stop-color="{COLORS['java']}" stop-opacity="0.85"/>
      <stop offset="100%" stop-color="{COLORS['java']}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="{prefix}-gate-line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="{COLORS['rust']}" stop-opacity="0.7"/>
      <stop offset="100%" stop-color="{COLORS['gate']}" stop-opacity="0.9"/>
    </linearGradient>
    <linearGradient id="{prefix}-filament-l" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.38"/>
    </linearGradient>
    <linearGradient id="{prefix}-filament-r" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.08"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.38"/>
    </linearGradient>
    <clipPath id="{prefix}-outer-clip">
      <rect x="0.5" y="0.5" width="{WIDTH - 1}" height="{HEIGHT - 1}" rx="28"/>
    </clipPath>
    <filter id="{prefix}-shadow" x="-12%" y="-12%" width="124%" height="132%">
      <feDropShadow dx="0" dy="24" stdDeviation="28" flood-color="#000000" flood-opacity="0.55"/>
    </filter>
  </defs>"""


def _svg_stage(prefix: str, eyebrow: str, title: str, lang: str, body: str) -> str:
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" width="{WIDTH}" height="{HEIGHT}" lang="{escape(lang)}" role="img" aria-label="{escape(title)}">
{_svg_defs(prefix)}
  <g clip-path="url(#{prefix}-outer-clip)">
    <rect width="{WIDTH}" height="{HEIGHT}" fill="{COLORS['stage']}"/>
    <rect width="{WIDTH}" height="{HEIGHT}" fill="url(#{prefix}-softbox)"/>
    <line x1="80" y1="146" x2="{WIDTH - 80}" y2="146" stroke="#FFFFFF" stroke-opacity="0.055"/>
    <text x="80" y="72" fill="{COLORS['text_muted']}" font-family='{FONT_SANS}' font-size="14" font-weight="600" letter-spacing="2.6">{escape(eyebrow)}</text>
    <text x="80" y="120" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="38" font-weight="650" letter-spacing="-0.8">{escape(title)}</text>
    <g transform="translate({WIDTH - 116}, 46)">
      <rect width="36" height="36" rx="10" fill="#F5F5F2" stroke="#FFFFFF" stroke-opacity="0.22"/>
      <path fill="#111113" transform="translate(6.6, 4.4) scale(0.41) skewX(-10)" d="{MATEONE_MARK_PATH}"/>
    </g>
{body}
  </g>
  <rect x="0.75" y="0.75" width="{WIDTH - 1.5}" height="{HEIGHT - 1.5}" rx="28" fill="none" stroke="url(#{prefix}-rim)" stroke-width="1.5"/>
</svg>
"""


def build_cover_svg(lang: str) -> str:
    c = COPY[lang]
    left_agents = [("Claude Code", "#F59E0B", 458), ("Codex CLI", "#34D399", 568), ("Gemini CLI", "#3B82F6", 678)]
    right_agents = [("Kimi Code", "#E5E7EB", 458), ("Ollama", "#34D399", 568), ("Aider", "#A1A1A6", 678)]
    nodes = []
    for name, dot, y in left_agents:
        nodes.append(
            f'    <path d="M 310 {y} C 430 {y}, 445 588, 520 588" fill="none" stroke="url(#cv-filament-l)" stroke-width="1.4"/>'
            f'    <rect x="92" y="{y - 24}" width="218" height="48" rx="24" fill="#131316" stroke="#FFFFFF" stroke-opacity="0.11"/>'
            f'    <circle cx="122" cy="{y}" r="4.5" fill="{dot}"/>'
            f'    <text x="140" y="{y + 5.5}" fill="#E5E5EA" font-family=\'{FONT_SANS}\' font-size="16" font-weight="500">{escape(name)}</text>'
        )
    for name, dot, y in right_agents:
        nodes.append(
            f'    <path d="M 1290 {y} C 1170 {y}, 1155 588, 1080 588" fill="none" stroke="url(#cv-filament-r)" stroke-width="1.4"/>'
            f'    <rect x="1290" y="{y - 24}" width="218" height="48" rx="24" fill="#131316" stroke="#FFFFFF" stroke-opacity="0.11"/>'
            f'    <circle cx="1320" cy="{y}" r="4.5" fill="{dot}"/>'
            f'    <text x="1338" y="{y + 5.5}" fill="#E5E5EA" font-family=\'{FONT_SANS}\' font-size="16" font-weight="500">{escape(name)}</text>'
        )
    title_size = "68" if lang in ("en", "es") else "58"
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {WIDTH} {HEIGHT}" width="{WIDTH}" height="{HEIGHT}" lang="{escape(lang)}" role="img" aria-label="{escape(c['hero_alt'])}">
{_svg_defs('cv')}
  <g clip-path="url(#cv-outer-clip)">
    <rect width="{WIDTH}" height="{HEIGHT}" fill="{COLORS['stage']}"/>
    <rect width="{WIDTH}" height="{HEIGHT}" fill="url(#cv-softbox)"/>
    <g transform="translate(768, 86)">
      <rect width="64" height="64" rx="18" fill="#F5F5F2" stroke="#FFFFFF" stroke-opacity="0.28"/>
      <path fill="#111113" transform="translate(6, 0) skewX(-10)" d="{MATEONE_MARK_PATH}"/>
    </g>
    <text x="800" y="198" text-anchor="middle" fill="{COLORS['text_muted']}" font-family='{FONT_SANS}' font-size="14" font-weight="600" letter-spacing="3.2">{escape(c['hero_eyebrow'])}</text>
    <text x="800" y="284" text-anchor="middle" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="{title_size}" font-weight="700" letter-spacing="-1.8">{escape(c['hero_title'])}</text>
    <text x="800" y="336" text-anchor="middle" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="22" font-weight="400">{escape(c['hero_subtitle'])}</text>
{chr(10).join(nodes)}
    <g filter="url(#cv-shadow)">
      <rect x="520" y="408" width="560" height="390" rx="20" fill="#131316" stroke="url(#cv-rim)" stroke-width="1.4"/>
      <rect x="520" y="408" width="560" height="44" rx="20" fill="#1A1A1F"/>
      <rect x="520" y="432" width="560" height="20" fill="#1A1A1F"/>
      <line x1="520" y1="452" x2="1080" y2="452" stroke="#FFFFFF" stroke-opacity="0.08"/>
      <circle cx="546" cy="430" r="5" fill="#FF5F57" fill-opacity="0.8"/>
      <circle cx="564" cy="430" r="5" fill="#FEBC2E" fill-opacity="0.8"/>
      <circle cx="582" cy="430" r="5" fill="#28C840" fill-opacity="0.8"/>
      <rect x="544" y="476" width="124" height="296" rx="12" fill="#0E0E11" stroke="#FFFFFF" stroke-opacity="0.06"/>
      <rect x="560" y="498" width="88" height="10" rx="5" fill="#FFFFFF" fill-opacity="0.16"/>
      <rect x="560" y="524" width="68" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.08"/>
      <rect x="560" y="546" width="76" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.08"/>
      <rect x="560" y="568" width="58" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.06"/>
      <rect x="688" y="476" width="368" height="196" rx="12" fill="#18181D" stroke="#FFFFFF" stroke-opacity="0.08"/>
      <rect x="708" y="498" width="160" height="12" rx="6" fill="#FFFFFF" fill-opacity="0.22"/>
      <rect x="708" y="526" width="300" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.09"/>
      <rect x="708" y="546" width="268" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.07"/>
      <rect x="708" y="582" width="152" height="66" rx="10" fill="#10211B" stroke="{COLORS['rust']}" stroke-opacity="0.32"/>
      <rect x="876" y="582" width="156" height="66" rx="10" fill="#131B29" stroke="{COLORS['java']}" stroke-opacity="0.32"/>
      <rect x="688" y="694" width="368" height="78" rx="14" fill="#1D1D22" stroke="#FFFFFF" stroke-opacity="0.12"/>
      <circle cx="1028" cy="733" r="16" fill="#F5F5F7"/>
    </g>
  </g>
  <rect x="0.75" y="0.75" width="{WIDTH - 1.5}" height="{HEIGHT - 1.5}" rx="28" fill="none" stroke="url(#cv-rim)" stroke-width="1.5"/>
</svg>
"""


def build_orchestration_svg(lang: str) -> str:
    c = COPY[lang]
    lane_ys = [242, 412, 582]
    lane_colors = [COLORS["gate"], COLORS["rust"], COLORS["java"]]
    lanes_svg = []
    buses_svg = []
    for idx, ((role, agent, wt, desc), y, col) in enumerate(zip(c["orch_lanes"], lane_ys, lane_colors)):
        cy = y + 66
        offset_x = 0 if idx == 1 else (12 if idx == 0 else 24)
        lx = 472 + offset_x
        buses_svg.append(
            f'    <path d="M 362 478 C 416 478, 416 {cy}, {lx} {cy}" fill="none" stroke="#FFFFFF" stroke-opacity="0.18" stroke-width="1.6"/>'
            f'    <circle cx="{lx}" cy="{cy}" r="3.5" fill="{col}"/>'
            f'    <path d="M {lx + 420} {cy} C 974 {cy}, 974 478, 1028 478" fill="none" stroke="url(#or-gate-line)" stroke-opacity="0.55" stroke-width="1.6"/>'
        )
        lanes_svg.append(
            f'    <g filter="url(#or-shadow)">'
            f'      <rect x="{lx}" y="{y}" width="420" height="132" rx="16" fill="#131316" stroke="#FFFFFF" stroke-opacity="0.11" stroke-width="1.2"/>'
            f'      <rect x="{lx}" y="{y + 24}" width="3.5" height="84" rx="2" fill="{col}"/>'
            f'      <text x="{lx + 26}" y="{y + 38}" fill="{col}" font-family=\'{FONT_SANS}\' font-size="11.5" font-weight="650" letter-spacing="1.8">{escape(role)}</text>'
            f'      <rect x="{lx + 276}" y="{y + 20}" width="122" height="26" rx="13" fill="#1E1E24" stroke="#FFFFFF" stroke-opacity="0.08"/>'
            f'      <text x="{lx + 337}" y="{y + 37.5}" text-anchor="middle" fill="#D1D1D6" font-family=\'{FONT_SANS}\' font-size="12" font-weight="500">{escape(agent)}</text>'
            f'      <text x="{lx + 26}" y="{y + 76}" fill="{COLORS["text_primary"]}" font-family=\'{FONT_SANS}\' font-size="22" font-weight="600" letter-spacing="-0.3">{escape(desc)}</text>'
            f'      <text x="{lx + 26}" y="{y + 108}" fill="{COLORS["text_muted"]}" font-family=\'{FONT_MONO}\' font-size="13">{escape(wt)}</text>'
            f'      <circle cx="{lx + 386}" cy="{y + 103}" r="4.5" fill="{COLORS["rust"]}"/>'
            f'    </g>'
        )

    goal_font_size = "21.5" if len(c["orch_goal_main"]) > 18 else "25"
    body = f"""    <!-- Subtle Swiss guide dots -->
    <g fill="#FFFFFF" fill-opacity="0.045">
      <circle cx="104" cy="212" r="1.5"/><circle cx="472" cy="212" r="1.5"/><circle cx="1028" cy="212" r="1.5"/><circle cx="1312" cy="212" r="1.5"/>
      <circle cx="104" cy="762" r="1.5"/><circle cx="472" cy="762" r="1.5"/><circle cx="1028" cy="762" r="1.5"/><circle cx="1312" cy="762" r="1.5"/>
    </g>
{chr(10).join(buses_svg)}
    <!-- Goal Monolith -->
    <g filter="url(#or-shadow)">
      <rect x="76" y="388" width="286" height="180" rx="18" fill="#151519" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="1.3"/>
      <text x="104" y="426" fill="{COLORS['text_muted']}" font-family='{FONT_SANS}' font-size="11.5" font-weight="650" letter-spacing="2.2">{escape(c['orch_goal'])}</text>
      <text x="104" y="472" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="{goal_font_size}" font-weight="650" letter-spacing="-0.5">{escape(c['orch_goal_main'])}</text>
      <line x1="104" y1="502" x2="334" y2="502" stroke="#FFFFFF" stroke-opacity="0.08"/>
      <text x="104" y="534" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14">{escape(c['orch_goal_sub'])}</text>
    </g>
    <!-- Parallel Worktree Lanes -->
{chr(10).join(lanes_svg)}
    <!-- Human Gate -->
    <path d="M 1244 478 L 1300 478" fill="none" stroke="{COLORS['gate']}" stroke-opacity="0.72" stroke-width="1.8"/>
    <circle cx="1300" cy="478" r="3.5" fill="{COLORS['rust']}"/>
    <g filter="url(#or-shadow)">
      <rect x="1028" y="388" width="216" height="180" rx="18" fill="#191610" stroke="{COLORS['gate']}" stroke-opacity="0.48" stroke-width="1.4"/>
      <text x="1054" y="426" fill="{COLORS['gate']}" font-family='{FONT_SANS}' font-size="11.5" font-weight="650" letter-spacing="2.0">{escape(c['orch_gate_tag'])}</text>
      <text x="1054" y="474" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="24" font-weight="650" letter-spacing="-0.4">{escape(c['orch_gate_main'])}</text>
      <text x="1054" y="514" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14">{escape(c['orch_gate_sub'])}</text>
      <rect x="1054" y="534" width="64" height="10" rx="5" fill="{COLORS['gate']}" fill-opacity="0.28"/>
    </g>
    <!-- Verified Output -->
    <g filter="url(#or-shadow)">
      <rect x="1300" y="388" width="216" height="180" rx="18" fill="#101815" stroke="{COLORS['rust']}" stroke-opacity="0.45" stroke-width="1.4"/>
      <text x="1326" y="426" fill="{COLORS['rust']}" font-family='{FONT_SANS}' font-size="11.5" font-weight="650" letter-spacing="2.0">{escape(c['orch_out_tag'])}</text>
      <text x="1326" y="474" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="24" font-weight="650" letter-spacing="-0.4">{escape(c['orch_out_main'])}</text>
      <text x="1326" y="514" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14">{escape(c['orch_out_sub'])}</text>
      <circle cx="1334" cy="540" r="6" fill="{COLORS['rust']}"/>
      <rect x="1350" y="535" width="76" height="10" rx="5" fill="{COLORS['rust']}" fill-opacity="0.26"/>
    </g>
    <!-- Minimal timeline rail -->
    <line x1="88" y1="814" x2="1516" y2="814" stroke="#FFFFFF" stroke-opacity="0.06"/>
    <circle cx="222" cy="814" r="3" fill="#FFFFFF" fill-opacity="0.35"/>
    <circle cx="694" cy="814" r="3" fill="{COLORS['rust']}" fill-opacity="0.7"/>
    <circle cx="1136" cy="814" r="3" fill="{COLORS['gate']}" fill-opacity="0.8"/>
    <circle cx="1408" cy="814" r="3" fill="{COLORS['rust']}" fill-opacity="0.9"/>
"""
    return _svg_stage("or", c["orch_eyebrow"], c["orch_title"], lang, body)


def build_architecture_svg(lang: str) -> str:
    c = COPY[lang]
    rust_rows = []
    for i, (code, name, desc) in enumerate(c["arch_rust_rows"]):
        y = 432 + i * 74
        rust_rows.append(
            f'      <rect x="112" y="{y}" width="600" height="58" rx="12" fill="#18181D" stroke="#FFFFFF" stroke-opacity="0.065"/>'
            f'      <text x="136" y="{y + 35}" fill="{COLORS["rust"]}" font-family=\'{FONT_MONO}\' font-size="15" font-weight="600">{escape(code)}</text>'
            f'      <text x="206" y="{y + 35}" fill="{COLORS["text_primary"]}" font-family=\'{FONT_MONO}\' font-size="16" font-weight="600">{escape(name)}</text>'
            f'      <text x="690" y="{y + 35}" text-anchor="end" fill="{COLORS["text_secondary"]}" font-family=\'{FONT_SANS}\' font-size="15">{escape(desc)}</text>'
        )

    java_rows = []
    for i, (code, name, desc) in enumerate(c["arch_java_rows"]):
        y = 432 + i * 74
        java_rows.append(
            f'      <rect x="888" y="{y}" width="600" height="58" rx="12" fill="#18181D" stroke="#FFFFFF" stroke-opacity="0.065"/>'
            f'      <text x="912" y="{y + 35}" fill="{COLORS["java"]}" font-family=\'{FONT_MONO}\' font-size="14" font-weight="600">{escape(code)}</text>'
            f'      <text x="984" y="{y + 35}" fill="{COLORS["text_primary"]}" font-family=\'{FONT_SANS}\' font-size="16" font-weight="600">{escape(name)}</text>'
            f'      <text x="1466" y="{y + 35}" text-anchor="end" fill="{COLORS["text_secondary"]}" font-family=\'{FONT_SANS}\' font-size="15">{escape(desc)}</text>'
        )

    body = f"""    <!-- Top Unified Client Ingress Bar -->
    <g filter="url(#ar-shadow)">
      <rect x="80" y="176" width="1440" height="86" rx="16" fill="#141418" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1.2"/>
      <text x="114" y="214" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="22" font-weight="650">{escape(c['arch_top_title'])}</text>
      <text x="114" y="241" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14.5">{escape(c['arch_top_sub'])}</text>
      <rect x="1084" y="198" width="404" height="42" rx="21" fill="#1D1D23" stroke="#FFFFFF" stroke-opacity="0.09"/>
      <text x="1286" y="224" text-anchor="middle" fill="#D1D1D6" font-family='{FONT_SANS}' font-size="14" font-weight="500">{escape(c['arch_top_ingress'])}</text>
    </g>

    <!-- Downward clean orthogonal buses -->
    <path d="M 412 262 L 412 324" fill="none" stroke="{COLORS['rust']}" stroke-opacity="0.72" stroke-width="1.8"/>
    <circle cx="412" cy="324" r="3.5" fill="{COLORS['rust']}"/>
    <text x="428" y="300" fill="{COLORS['rust']}" font-family='{FONT_SANS}' font-size="13" font-weight="500">{escape(c['arch_bus_local'])}</text>

    <path d="M 1188 262 L 1188 324" fill="none" stroke="{COLORS['java']}" stroke-opacity="0.72" stroke-width="1.8"/>
    <circle cx="1188" cy="324" r="3.5" fill="{COLORS['java']}"/>
    <text x="1204" y="300" fill="{COLORS['java']}" font-family='{FONT_SANS}' font-size="13" font-weight="500">{escape(c['arch_bus_remote'])}</text>

    <!-- Clear Vertical Architectural Boundary -->
    <line x1="800" y1="292" x2="800" y2="836" stroke="#FFFFFF" stroke-opacity="0.16" stroke-dasharray="5 7"/>
    <rect x="752" y="306" width="96" height="24" rx="12" fill="{COLORS['stage']}" stroke="#FFFFFF" stroke-opacity="0.14"/>
    <text x="800" y="322" text-anchor="middle" fill="{COLORS['text_muted']}" font-family='{FONT_SANS}' font-size="10.5" font-weight="650" letter-spacing="1.6">{escape(c['arch_boundary'])}</text>

    <!-- Optional horizontal bridge -->
    <path d="M 744 574 L 856 574" fill="none" stroke="{COLORS['gate']}" stroke-opacity="0.65" stroke-width="1.6" stroke-dasharray="5 5"/>
    <circle cx="744" cy="574" r="3" fill="{COLORS['gate']}"/>
    <circle cx="856" cy="574" r="3" fill="{COLORS['gate']}"/>
    <rect x="728" y="544" width="144" height="22" rx="11" fill="{COLORS['stage']}"/>
    <text x="800" y="559" text-anchor="middle" fill="{COLORS['gate']}" font-family='{FONT_SANS}' font-size="11.5" font-weight="550">{escape(c['arch_bus_opt'])}</text>

    <!-- Left Plane: Rust Local Execution -->
    <g filter="url(#ar-shadow)">
      <rect x="80" y="328" width="664" height="492" rx="20" fill="#111312" stroke="{COLORS['rust']}" stroke-opacity="0.30" stroke-width="1.3"/>
      <line x1="120" y1="328.8" x2="704" y2="328.8" stroke="url(#ar-rust-top)" stroke-width="2"/>
      <rect x="112" y="352" width="194" height="26" rx="13" fill="{COLORS['rust_dim']}" stroke="{COLORS['rust_border']}"/>
      <text x="209" y="369" text-anchor="middle" fill="{COLORS['rust']}" font-family='{FONT_SANS}' font-size="11" font-weight="650" letter-spacing="1.2">{escape(c['arch_solo_pill'])}</text>
      <text x="112" y="408" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="25" font-weight="650" letter-spacing="-0.4">{escape(c['arch_rust_title'])}</text>
      <text x="712" y="406" text-anchor="end" fill="{COLORS['text_muted']}" font-family='{FONT_MONO}' font-size="13">{escape(c['arch_rust_meta'])}</text>
{chr(10).join(rust_rows)}
      <line x1="112" y1="744" x2="712" y2="744" stroke="#FFFFFF" stroke-opacity="0.07"/>
      <text x="412" y="786" text-anchor="middle" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14.5" font-weight="500">{escape(c['arch_rust_foot'])}</text>
    </g>

    <!-- Right Plane: Java Control Plane (Optional) -->
    <g filter="url(#ar-shadow)">
      <rect x="856" y="328" width="664" height="492" rx="20" fill="#111216" stroke="{COLORS['java']}" stroke-opacity="0.30" stroke-width="1.3"/>
      <line x1="896" y1="328.8" x2="1480" y2="328.8" stroke="url(#ar-java-top)" stroke-width="2"/>
      <rect x="888" y="352" width="184" height="26" rx="13" fill="{COLORS['java_dim']}" stroke="{COLORS['java_border']}"/>
      <text x="980" y="369" text-anchor="middle" fill="{COLORS['java']}" font-family='{FONT_SANS}' font-size="11" font-weight="650" letter-spacing="1.2">{escape(c['arch_team_pill'])}</text>
      <text x="888" y="408" fill="{COLORS['text_primary']}" font-family='{FONT_SANS}' font-size="25" font-weight="650" letter-spacing="-0.4">{escape(c['arch_java_title'])}</text>
      <text x="1488" y="406" text-anchor="end" fill="{COLORS['text_muted']}" font-family='{FONT_MONO}' font-size="13">{escape(c['arch_java_meta'])}</text>
{chr(10).join(java_rows)}
      <line x1="888" y1="744" x2="1488" y2="744" stroke="#FFFFFF" stroke-opacity="0.07"/>
      <text x="1188" y="786" text-anchor="middle" fill="{COLORS['text_secondary']}" font-family='{FONT_SANS}' font-size="14.5" font-weight="500">{escape(c['arch_java_foot'])}</text>
    </g>
"""
    return _svg_stage("ar", c["arch_eyebrow"], c["arch_title"], lang, body)
