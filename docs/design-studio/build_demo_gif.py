"""Assemble recorded real MateOne video clips into a 22-26s Keynote demo GIF.

Uses Playwright Chromium HTML/CSS for slates and transparent frosted obsidian
subtitle overlays (crisp SF Pro, exact alpha blending, real MateOne squircle mark),
then stitches and encodes via ffmpeg two-pass palette quantization.
"""

from __future__ import annotations

import subprocess
from html import escape
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

from tokens import FONT_SANS, MATEONE_MARK_PATH

STUDIO_DIR = Path(__file__).resolve().parent
VIDEO_DIR = STUDIO_DIR / ".tmp_video"
OUT_GIF = STUDIO_DIR.parent / "public" / "readme" / "mateone-demo.gif"
CONTACT_SHEET = VIDEO_DIR / "demo_contact_sheet.png"

W, H = 960, 540
FPS = 10


def render_slate(page, out_path: Path, eyebrow: str, title: str, sub: str) -> None:
    html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:{W}px;height:{H}px;overflow:hidden;background:#0A0A0C;font-family:{FONT_SANS};}}
.stage{{
  width:{W}px;height:{H}px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:radial-gradient(64% 58% at 50% -8%, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.02) 48%, rgba(10,10,12,0) 72%), #0A0A0C;
  box-shadow:inset 0 0 0 1.5px rgba(255,255,255,0.13);
  border-radius:18px;
}}
.mark{{
  width:52px;height:52px;border-radius:15px;background:#F5F5F2;margin-bottom:20px;
  display:flex;align-items:center;justify-content:center;
  box-shadow:0 12px 28px rgba(0,0,0,0.5);
}}
.eye{{font-size:11px;font-weight:600;letter-spacing:2.8px;color:#6E6E73;margin-bottom:12px;}}
h1{{font-size:44px;font-weight:700;letter-spacing:-0.03em;color:#F5F5F7;margin-bottom:12px;}}
.sub{{font-size:18px;font-weight:400;color:#A1A1A6;letter-spacing:-0.01em;}}
</style></head><body><div class="stage">
  <div class="mark"><svg width="34" height="34" viewBox="0 0 64 64"><path fill="#111113" transform="translate(6 0) skewX(-10)" d="{MATEONE_MARK_PATH}"/></svg></div>
  <div class="eye">{escape(eyebrow)}</div>
  <h1>{escape(title)}</h1>
  <div class="sub">{escape(sub)}</div>
</div></body></html>"""
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(60)
    page.screenshot(path=str(out_path))


def render_overlay(page, out_path: Path, eyebrow: str, caption: str, accent: str) -> None:
    html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:{W}px;height:{H}px;overflow:hidden;background:transparent;font-family:{FONT_SANS};}}
.wrap{{position:absolute;left:0;right:0;bottom:20px;display:flex;justify-content:center;}}
.pill{{
  min-width:460px;max-width:740px;padding:12px 24px 12px 18px;border-radius:16px;
  background:rgba(10,10,12,0.88);border:1px solid rgba(255,255,255,0.14);
  box-shadow:0 16px 38px rgba(0,0,0,0.55);
  display:flex;align-items:center;gap:14px;
}}
.bar{{width:3.5px;height:34px;border-radius:2px;background:{accent};flex-shrink:0;}}
.eye{{font-size:10.5px;font-weight:650;letter-spacing:2.0px;color:{accent};margin-bottom:3px;}}
.cap{{font-size:15.5px;font-weight:500;color:#F5F5F7;letter-spacing:-0.01em;}}
</style></head><body><div class="wrap"><div class="pill">
  <div class="bar"></div>
  <div><div class="eye">{escape(eyebrow)}</div><div class="cap">{escape(caption)}</div></div>
</div></div></body></html>"""
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(60)
    page.screenshot(path=str(out_path), omit_background=True)


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def get_duration(path: Path) -> float:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, check=True,
    )
    return float(res.stdout.strip())


def make_segment_from_image(img_path: Path, out_mp4: Path, dur: float) -> None:
    run([
        "ffmpeg", "-y", "-loop", "1", "-t", f"{dur:.2f}", "-i", str(img_path),
        "-vf", f"scale={W}:{H}:flags=lanczos,fps={FPS},format=yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ])


def make_segment_from_video(
    src_mp4: Path, overlay_path: Path, out_mp4: Path, target_dur: float
) -> None:
    actual = get_duration(src_mp4)
    # Slow gently via setpts only if clip is slightly shorter than target_dur so zero black tails appear
    pad = max(0.0, target_dur - actual)
    vf = (
        f"[0:v]scale={W}:{H}:flags=lanczos,fps={FPS},"
        f"tpad=stop_mode=clone:stop_duration={pad:.2f},"
        f"trim=duration={target_dur:.2f},setpts=PTS-STARTPTS,format=rgba[bg];"
        f"[bg][1:v]overlay=0:0,format=yuv420p"
    )
    run([
        "ffmpeg", "-y", "-i", str(src_mp4), "-i", str(overlay_path),
        "-filter_complex", vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ])


def build_contact_sheet(mp4_path: Path, out_path: Path) -> None:
    total = get_duration(mp4_path)
    tw, th = 480, 270
    sheet = Image.new("RGB", (tw * 3, th * 3), (8, 8, 10))
    for i in range(9):
        t = (i + 0.5) * (total / 9.0)
        frame_path = VIDEO_DIR / f"_cs_{i}.png"
        run(["ffmpeg", "-y", "-ss", f"{t:.2f}", "-i", str(mp4_path), "-frames:v", "1", "-update", "1", str(frame_path)])
        im = Image.open(frame_path).resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(im, ((i % 3) * tw, (i // 3) * th))
        frame_path.unlink(missing_ok=True)
    sheet.save(out_path)
    print(f"Wrote contact sheet -> {out_path} (total duration: {total:.2f}s)")


def main() -> None:
    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    OUT_GIF.parent.mkdir(parents=True, exist_ok=True)

    intro_png = VIDEO_DIR / "slate_intro.png"
    outro_png = VIDEO_DIR / "slate_outro.png"
    ov1 = VIDEO_DIR / "ov_arena.png"
    ov2 = VIDEO_DIR / "ov_team.png"
    ov3 = VIDEO_DIR / "ov_diff.png"
    ov4 = VIDEO_DIR / "ov_wf.png"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel="chrome")
        page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        render_slate(page, intro_png, "MATEONE  ·  OPEN SOURCE  ·  V0.2.0", "Many agents. One workspace.", "Real desktop capture — zero mockups.")
        render_slate(page, outro_png, "RUST + JAVA  ·  APACHE 2.0", "Many agents. One workspace.", "github.com/mateaix/mateone")
        render_overlay(page, ov1, "01  ·  ARENA", "Compare two models or CLIs side by side", "#34D399")
        render_overlay(page, ov2, "02  ·  AGENT TEAM", "Parallel specialists in isolated Git worktrees", "#3B82F6")
        render_overlay(page, ov3, "03  ·  GIT DIFF REVIEW", "Inspect every line right beside the conversation", "#34D399")
        render_overlay(page, ov4, "04  ·  WORKFLOW GATE", "Human approval before anything ships", "#F59E0B")
        browser.close()

    segs = [VIDEO_DIR / f"seg_0{i}.mp4" for i in range(6)]
    durs = [2.2, 5.8, 5.0, 5.4, 4.4, 2.4]
    make_segment_from_image(intro_png, segs[0], durs[0])
    make_segment_from_video(VIDEO_DIR / "01_arena.mp4", ov1, segs[1], durs[1])
    make_segment_from_video(VIDEO_DIR / "02_team.mp4", ov2, segs[2], durs[2])
    make_segment_from_video(VIDEO_DIR / "03_diff.mp4", ov3, segs[3], durs[3])
    make_segment_from_video(VIDEO_DIR / "04_workflow.mp4", ov4, segs[4], durs[4])
    make_segment_from_image(outro_png, segs[5], durs[5])

    # Smooth 0.4s xfade transitions → ~23.2s total (squarely inside 20-30s)
    xd = 0.4
    offset = 0.0
    fc_parts = []
    prev = "[0:v]"
    for i in range(1, len(segs)):
        offset += durs[i - 1] - xd
        out_label = f"[v{i}]" if i < len(segs) - 1 else "[vout]"
        fc_parts.append(f"{prev}[{i}:v]xfade=transition=fade:duration={xd}:offset={offset:.2f}{out_label}")
        prev = out_label

    joined_mp4 = VIDEO_DIR / "demo_master.mp4"
    cmd = ["ffmpeg", "-y"]
    for s in segs:
        cmd.extend(["-i", str(s)])
    cmd.extend([
        "-filter_complex", ";".join(fc_parts),
        "-map", "[vout]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
        str(joined_mp4),
    ])
    run(cmd)

    palette = VIDEO_DIR / "palette.png"
    run([
        "ffmpeg", "-y", "-i", str(joined_mp4),
        "-vf", f"fps={FPS},scale={W}:{H}:flags=lanczos,palettegen=max_colors=192:stats_mode=diff",
        str(palette),
    ])
    run([
        "ffmpeg", "-y", "-i", str(joined_mp4), "-i", str(palette),
        "-lavfi", f"fps={FPS},scale={W}:{H}:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle",
        "-loop", "0",
        str(OUT_GIF),
    ])

    build_contact_sheet(joined_mp4, CONTACT_SHEET)
    size_mb = OUT_GIF.stat().st_size / (1024 * 1024)
    print(f"Wrote GIF -> {OUT_GIF} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
