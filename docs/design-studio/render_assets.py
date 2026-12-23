"""Render Apple Keynote Obsidian README assets across all 5 languages.

Outputs:
- docs/public/readme/{lang}-cover.{png,svg}
- docs/public/readme/{lang}-orchestration.{png,svg}
- docs/public/readme/{lang}-{arena,team,diff,approval}.png
- docs/public/architecture{suffix}.{png,svg}
"""

from __future__ import annotations

import base64
import sys
from html import escape
from pathlib import Path

from playwright.sync_api import sync_playwright

from svg_templates import (
    build_architecture_svg,
    build_cover_svg,
    build_orchestration_svg,
)
from tokens import (
    COLORS,
    CONVERGING_AGENTS,
    COPY,
    FONT_SANS,
    HEIGHT,
    LANGUAGES,
    MATEONE_MARK_PATH,
    WIDTH,
    arch_suffix,
)

STUDIO_DIR = Path(__file__).resolve().parent
DOCS_PUBLIC = STUDIO_DIR.parent / "public"
README_OUT = DOCS_PUBLIC / "readme"
CAPTURE_DIR = STUDIO_DIR / ".tmp_captures"


def img_data_uri(path: Path) -> str:
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def build_hero_html(lang: str, screen_uri: str) -> str:
    c = COPY[lang]
    title_px = 68 if lang in ("en", "es") else 56
    left_pills = []
    right_pills = []
    for ag in CONVERGING_AGENTS:
        pill = (
            f'<div class="agent-pill">'
            f'<span class="dot" style="background:{ag["color"]}"></span>'
            f'<span>{escape(ag["label"])}</span>'
            f'</div>'
        )
        if ag["side"] == "left":
            left_pills.append(pill)
        else:
            right_pills.append(pill)

    return f"""<!doctype html>
<html lang="{escape(lang)}"><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: transparent; font-family: {FONT_SANS}; }}
.stage {{
  position: relative; width: {WIDTH}px; height: {HEIGHT}px;
  border-radius: 28px; overflow: hidden;
  background: radial-gradient(66% 58% at 50% -6%, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.02) 48%, rgba(10,10,12,0) 72%), {COLORS['stage']};
  box-shadow: inset 0 0 0 1.5px rgba(255,255,255,0.14);
}}
.top-header {{
  position: relative; z-index: 3; text-align: center; padding-top: 58px;
}}
.logo-mark {{
  width: 56px; height: 56px; margin: 0 auto 20px; border-radius: 16px;
  background: #F5F5F2; box-shadow: 0 12px 32px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(255,255,255,0.3);
  display: flex; align-items: center; justify-content: center;
}}
.eyebrow {{
  font-size: 13px; font-weight: 600; letter-spacing: 3.2px;
  color: {COLORS['text_muted']}; margin-bottom: 14px;
}}
h1 {{
  font-size: {title_px}px; font-weight: 700; letter-spacing: -0.032em;
  line-height: 1.08; color: {COLORS['text_primary']};
}}
.subtitle {{
  margin-top: 14px; font-size: 21px; font-weight: 400;
  color: {COLORS['text_secondary']}; letter-spacing: -0.01em;
}}
.showcase {{
  position: relative; margin-top: 44px; height: 510px;
  display: flex; align-items: flex-start; justify-content: center;
}}
.filaments {{
  position: absolute; inset: 0; pointer-events: none; z-index: 1;
}}
.agents-col {{
  position: absolute; top: 82px; z-index: 2; display: flex; flex-direction: column; gap: 36px;
}}
.agents-col.left {{ left: 72px; align-items: flex-end; }}
.agents-col.right {{ right: 72px; align-items: flex-start; }}
.agent-pill {{
  height: 46px; padding: 0 20px; border-radius: 999px;
  background: rgba(20,20,24,0.92); border: 1px solid rgba(255,255,255,0.11);
  display: inline-flex; align-items: center; gap: 11px;
  color: #E5E5EA; font-size: 15px; font-weight: 500;
  box-shadow: 0 10px 26px rgba(0,0,0,0.42);
}}
.dot {{ width: 7px; height: 7px; border-radius: 999px; }}
.device-frame {{
  position: relative; z-index: 3; width: 880px; height: 472px;
  border-radius: 18px; overflow: hidden; background: #131316;
  border: 1px solid rgba(255,255,255,0.18);
  box-shadow: 0 36px 80px rgba(0,0,0,0.72), 0 0 0 1px rgba(255,255,255,0.06);
  transform: perspective(1800px) rotateX(4.5deg);
  transform-origin: 50% 85%;
}}
.device-bar {{
  height: 28px; background: #1A1A1E; border-bottom: 1px solid rgba(255,255,255,0.08);
  display: flex; align-items: center; gap: 7px; padding: 0 14px;
}}
.tl {{ width: 9px; height: 9px; border-radius: 999px; opacity: 0.78; }}
.device-bar-title {{
  margin-left: auto; margin-right: auto; padding-right: 40px;
  font-size: 11px; font-weight: 500; color: rgba(255,255,255,0.42); letter-spacing: 0.4px;
}}
.device-screen {{
  width: 100%; height: 444px; overflow: hidden; position: relative;
}}
.device-screen img {{
  width: 100%; height: 100%; object-fit: cover; object-position: left top; display: block;
}}
.floor-fade {{
  position: absolute; left: 0; right: 0; bottom: 0; height: 84px; z-index: 4;
  background: linear-gradient(180deg, rgba(10,10,12,0) 0%, rgba(10,10,12,0.88) 100%);
  pointer-events: none;
}}
</style></head><body>
<div class="stage">
  <div class="top-header">
    <div class="logo-mark">
      <svg width="38" height="38" viewBox="0 0 64 64">
        <path fill="#111113" transform="translate(6 0) skewX(-10)" d="{MATEONE_MARK_PATH}"/>
      </svg>
    </div>
    <div class="eyebrow">{escape(c['hero_eyebrow'])}</div>
    <h1>{escape(c['hero_title'])}</h1>
    <div class="subtitle">{escape(c['hero_subtitle'])}</div>
  </div>
  <div class="showcase">
    <svg class="filaments" viewBox="0 0 1600 510" fill="none">
      <defs>
        <linearGradient id="fl" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFF" stop-opacity="0.12"/><stop offset="1" stop-color="#FFF" stop-opacity="0.52"/></linearGradient>
        <linearGradient id="fr" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#FFF" stop-opacity="0.12"/><stop offset="1" stop-color="#FFF" stop-opacity="0.52"/></linearGradient>
      </defs>
      <path d="M 264 105 C 322 105, 320 218, 368 218" stroke="url(#fl)" stroke-width="1.5"/>
      <path d="M 264 187 C 318 187, 320 218, 368 218" stroke="url(#fl)" stroke-width="1.5"/>
      <path d="M 264 269 C 322 269, 320 218, 368 218" stroke="url(#fl)" stroke-width="1.5"/>
      <path d="M 1336 105 C 1278 105, 1280 218, 1232 218" stroke="url(#fr)" stroke-width="1.5"/>
      <path d="M 1336 187 C 1282 187, 1280 218, 1232 218" stroke="url(#fr)" stroke-width="1.5"/>
      <path d="M 1336 269 C 1278 269, 1280 218, 1232 218" stroke="url(#fr)" stroke-width="1.5"/>
      <circle cx="368" cy="218" r="3.5" fill="rgba(255,255,255,0.68)"/>
      <circle cx="1232" cy="218" r="3.5" fill="rgba(255,255,255,0.68)"/>
    </svg>
    <div class="agents-col left">{''.join(left_pills)}</div>
    <div class="device-frame">
      <div class="device-bar">
        <span class="tl" style="background:#FF5F57"></span>
        <span class="tl" style="background:#FEBC2E"></span>
        <span class="tl" style="background:#28C840"></span>
        <span class="device-bar-title">MateOne</span>
      </div>
      <div class="device-screen"><img src="{screen_uri}" alt="MateOne"/></div>
    </div>
    <div class="agents-col right">{''.join(right_pills)}</div>
  </div>
  <div class="floor-fade"></div>
</div>
</body></html>"""


# Macro crop geometry inside the 2880x1800 (2x Retina) real captured screenshots
# (left_pct, top_pct, width_pct, accent) — guarantees width_pct >= 100 + left_pct (zero right gap!)
CLOSEUP_CROPS: dict[str, tuple[float, float, float, str]] = {
    "arena": (21.6, 7.6, 122.4, COLORS["rust"]),
    "team": (21.8, 7.0, 122.8, COLORS["java"]),
    "diff": (22.0, 0.2, 123.0, COLORS["rust"]),
    "approval": (21.8, 7.0, 122.8, COLORS["gate"]),
}


def build_closeup_html(lang: str, scene: str, screen_uri: str) -> str:
    eyebrow, title, subtitle = COPY[lang]["closeups"][scene]
    left_pct, top_pct, width_pct, accent = CLOSEUP_CROPS[scene]
    return f"""<!doctype html>
<html lang="{escape(lang)}"><head><meta charset="utf-8"><style>
* {{ box-sizing: border-box; margin: 0; padding: 0; }}
html, body {{ width: {WIDTH}px; height: {HEIGHT}px; overflow: hidden; background: transparent; font-family: {FONT_SANS}; }}
.stage {{
  position: relative; width: {WIDTH}px; height: {HEIGHT}px;
  border-radius: 28px; overflow: hidden;
  background: radial-gradient(64% 58% at 50% -10%, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.015) 50%, rgba(10,10,12,0) 74%), {COLORS['stage']};
  box-shadow: inset 0 0 0 1.5px rgba(255,255,255,0.14);
}}
.header {{
  padding: 50px 80px 0; display: flex; align-items: flex-end; justify-content: space-between;
}}
.eyebrow {{
  font-size: 13px; font-weight: 650; letter-spacing: 2.6px; color: {accent}; margin-bottom: 10px;
}}
h2 {{
  font-size: 38px; font-weight: 650; letter-spacing: -0.025em; color: {COLORS['text_primary']}; line-height: 1.12;
}}
.sub {{
  margin-top: 8px; font-size: 18px; color: {COLORS['text_secondary']}; font-weight: 400;
}}
.mark {{
  width: 36px; height: 36px; border-radius: 10px; background: #F5F5F2;
  display: flex; align-items: center; justify-content: center; flex-shrink: 0; margin-bottom: 6px;
}}
.frame-wrap {{
  position: relative; margin: 34px 80px 0; height: 670px;
  border-radius: 18px; overflow: hidden; background: #141416;
  border: 1px solid rgba(255,255,255,0.16);
  box-shadow: 0 34px 70px rgba(0,0,0,0.68), 0 0 0 1px rgba(255,255,255,0.05);
}}
.frame-top {{
  height: 30px; background: #1B1B1F; border-bottom: 1px solid rgba(255,255,255,0.08);
  display: flex; align-items: center; gap: 7px; padding: 0 14px;
}}
.tl {{ width: 9px; height: 9px; border-radius: 999px; opacity: 0.78; }}
.viewport {{
  position: relative; width: 100%; height: 640px; overflow: hidden;
}}
.viewport img {{
  position: absolute; left: -{left_pct}%; top: -{top_pct}%;
  width: {width_pct}%; height: auto; display: block;
}}
.bottom-vignette {{
  position: absolute; left: 0; right: 0; bottom: 0; height: 60px; pointer-events: none;
  background: linear-gradient(180deg, rgba(10,10,12,0) 0%, rgba(10,10,12,0.72) 100%);
}}
</style></head><body>
<div class="stage">
  <div class="header">
    <div>
      <div class="eyebrow">{escape(eyebrow)}</div>
      <h2>{escape(title)}</h2>
      <div class="sub">{escape(subtitle)}</div>
    </div>
    <div class="mark">
      <svg width="24" height="24" viewBox="0 0 64 64">
        <path fill="#111113" transform="translate(6 0) skewX(-10)" d="{MATEONE_MARK_PATH}"/>
      </svg>
    </div>
  </div>
  <div class="frame-wrap">
    <div class="frame-top">
      <span class="tl" style="background:#FF5F57"></span>
      <span class="tl" style="background:#FEBC2E"></span>
      <span class="tl" style="background:#28C840"></span>
    </div>
    <div class="viewport"><img src="{screen_uri}" alt="{escape(scene)}"/></div>
    <div class="bottom-vignette"></div>
  </div>
</div>
</body></html>"""


def render_svg_to_png(page, svg_text: str, out_png: Path) -> None:
    html = (
        f'<!doctype html><html><head><meta charset="utf-8"><style>'
        f'*{{margin:0;padding:0;}}html,body{{width:{WIDTH}px;height:{HEIGHT}px;background:transparent;overflow:hidden;}}'
        f'svg{{display:block;width:{WIDTH}px;height:{HEIGHT}px;}}'
        f'</style></head><body>{svg_text}</body></html>'
    )
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(80)
    page.screenshot(path=str(out_png), omit_background=True)


def render_html_to_png(page, html: str, out_png: Path) -> None:
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(120)
    page.screenshot(path=str(out_png), omit_background=True)


def main() -> None:
    README_OUT.mkdir(parents=True, exist_ok=True)
    args = set(sys.argv[1:])
    langs = [l for l in LANGUAGES if l in args] or list(LANGUAGES)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel="chrome")
        page = browser.new_page(viewport={"width": WIDTH, "height": HEIGHT}, device_scale_factor=1)

        for lang in langs:
            cap_dir = CAPTURE_DIR / lang

            # 1. Hero Cover SVG + PNG (real UI inside 2.5D frame)
            cover_svg = build_cover_svg(lang)
            (README_OUT / f"{lang}-cover.svg").write_text(cover_svg, encoding="utf-8")
            hero_src = cap_dir / "hero_workspace.png"
            if hero_src.exists():
                render_html_to_png(
                    page,
                    build_hero_html(lang, img_data_uri(hero_src)),
                    README_OUT / f"{lang}-cover.png",
                )
            else:
                render_svg_to_png(page, cover_svg, README_OUT / f"{lang}-cover.png")

            # 2. Multi-Agent Orchestration SVG + PNG
            orch_svg = build_orchestration_svg(lang)
            (README_OUT / f"{lang}-orchestration.svg").write_text(orch_svg, encoding="utf-8")
            render_svg_to_png(page, orch_svg, README_OUT / f"{lang}-orchestration.png")

            # 3. Dual-Plane Architecture SVG + PNG
            suffix = arch_suffix(lang)
            arch_svg = build_architecture_svg(lang)
            (DOCS_PUBLIC / f"architecture{suffix}.svg").write_text(arch_svg, encoding="utf-8")
            render_svg_to_png(page, arch_svg, DOCS_PUBLIC / f"architecture{suffix}.png")

            # 4. Four Apple Macro Product Closeups from REAL UI captures
            for scene in ("arena", "team", "diff", "approval"):
                src = cap_dir / f"{scene}.png"
                if not src.exists():
                    print(f"[{lang}] Missing capture {src}, skipping {scene}", file=sys.stderr)
                    continue
                render_html_to_png(
                    page,
                    build_closeup_html(lang, scene, img_data_uri(src)),
                    README_OUT / f"{lang}-{scene}.png",
                )

            print(f"Rendered full Keynote asset suite for {lang}")

        browser.close()


if __name__ == "__main__":
    main()
