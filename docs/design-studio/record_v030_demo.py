"""Record live MateOne v0.3.0 interactions and assemble studio MP4, WebP poster, and GIF.

Captures 5 real UI chapters from http://127.0.0.1:5173 (1280x720, zero mockups):
  01 Scenario Apps (3D jewel icons + Blender 3D Studio detail)
  02 Projects & Zero-Friction Git (Yuanmingyuan3D overview, versions, isolated copies)
  03 MCP Hub & Skills (aggregated tools + Blender MCP template + 3-mode setup modal)
  04 Live Preview & Git Diff (TodoPulse interactive HTML preview + line-by-line Diff)
  05 Blender 3D & WebGL (Yuanmingyuan sunset renders + live 3D GLB orbit & wireframe)

Usage:
  uv run --with playwright --with pillow python3 docs/design-studio/record_v030_demo.py
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import time
from html import escape
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

STUDIO_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(STUDIO_DIR))
from tokens import FONT_SANS, MATEONE_MARK_PATH  # noqa: E402

TMP_DIR = STUDIO_DIR / ".tmp_video_v030"
CLIPS_DIR = TMP_DIR / "clips"
OUT_DIR = STUDIO_DIR.parent / "public" / "readme"
OUT_MP4 = OUT_DIR / "mateone-demo.mp4"
OUT_POSTER = OUT_DIR / "mateone-demo-poster.webp"
OUT_GIF = OUT_DIR / "mateone-demo.gif"
CONTACT_SHEET = TMP_DIR / "v030_contact_sheet.png"

BASE_URL = "http://127.0.0.1:5173"
TODOPULSE_SESSION = "loc_c6b1f270ee8a4534acf94b214f9e834f"
YMY_SESSION = "loc_45ae470bf73f47f6bb8614d2112e5054"

W, H = 1280, 720
FPS = 24
GIF_W, GIF_H, GIF_FPS = 960, 540, 8


def run(cmd: list[str]) -> None:
    subprocess.run(cmd, check=True)


def get_duration(path: Path) -> float:
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
        capture_output=True,
        text=True,
        check=True,
    )
    return float(res.stdout.strip())


def render_slate(page, out_path: Path, eyebrow: str, title: str, sub: str) -> None:
    html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:{W}px;height:{H}px;overflow:hidden;background:#0A0A0C;font-family:{FONT_SANS};}}
.stage{{
  width:{W}px;height:{H}px;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:radial-gradient(64% 58% at 50% -8%, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.02) 48%, rgba(10,10,12,0) 72%), #0A0A0C;
  box-shadow:inset 0 0 0 1.5px rgba(255,255,255,0.13);
}}
.mark{{
  width:68px;height:68px;border-radius:19px;background:#F5F5F2;margin-bottom:26px;
  display:flex;align-items:center;justify-content:center;
  box-shadow:0 16px 36px rgba(0,0,0,0.52);
}}
.eye{{font-size:13px;font-weight:650;letter-spacing:3.2px;color:#8E8E93;margin-bottom:14px;}}
h1{{font-size:52px;font-weight:700;letter-spacing:-0.035em;color:#F5F5F7;margin-bottom:14px;text-align:center;max-width:1020px;line-height:1.12;}}
.sub{{font-size:21px;font-weight:400;color:#A1A1A6;letter-spacing:-0.01em;}}
</style></head><body><div class="stage">
  <div class="mark"><svg width="44" height="44" viewBox="0 0 64 64"><path fill="#111113" transform="translate(6 0) skewX(-10)" d="{MATEONE_MARK_PATH}"/></svg></div>
  <div class="eye">{escape(eyebrow)}</div>
  <h1>{escape(title)}</h1>
  <div class="sub">{escape(sub)}</div>
</div></body></html>"""
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(80)
    page.screenshot(path=str(out_path))


def render_overlay(page, out_path: Path, eyebrow: str, caption: str, accent: str) -> None:
    html = f"""<!doctype html><html><head><meta charset="utf-8"><style>
*{{box-sizing:border-box;margin:0;padding:0;}}
html,body{{width:{W}px;height:{H}px;overflow:hidden;background:transparent;font-family:{FONT_SANS};}}
.wrap{{position:absolute;left:0;right:0;bottom:24px;display:flex;justify-content:center;}}
.pill{{
  min-width:540px;max-width:860px;padding:14px 28px 14px 20px;border-radius:18px;
  background:rgba(10,10,12,0.86);border:1px solid rgba(255,255,255,0.16);
  box-shadow:0 18px 42px rgba(0,0,0,0.48);
  display:flex;align-items:center;gap:16px;
}}
.bar{{width:4px;height:38px;border-radius:2px;background:{accent};flex-shrink:0;}}
.eye{{font-size:12px;font-weight:700;letter-spacing:2.2px;color:{accent};margin-bottom:3px;}}
.cap{{font-size:18px;font-weight:520;color:#F5F5F7;letter-spacing:-0.01em;}}
</style></head><body><div class="wrap"><div class="pill">
  <div class="bar"></div>
  <div><div class="eye">{escape(eyebrow)}</div><div class="cap">{escape(caption)}</div></div>
</div></div></body></html>"""
    page.set_content(html, wait_until="load")
    page.wait_for_timeout(80)
    page.screenshot(path=str(out_path), omit_background=True)


def init_context_prefs(page, workspace_root: str = "") -> None:
    ws_js = f"localStorage.setItem('mateone.workspace.root', {workspace_root!r});" if workspace_root else ""
    page.add_init_script(f"""
      try {{
        localStorage.setItem('mateone.locale', 'zh-CN');
        localStorage.setItem('mateone.localeUpdatedAt', String(Date.now()));
        localStorage.setItem('mateone.themeMode', 'light');
        localStorage.setItem('mateone.connection.v1', JSON.stringify({{
          mode: 'local',
          backendUrl: '',
          localBridgeUrl: 'http://127.0.0.1:8081',
          localRuntimeUrl: 'http://127.0.0.1:8082',
          localRelayUrl: 'http://127.0.0.1:8083',
          localMcpUrl: 'http://127.0.0.1:8084'
        }}));
        {ws_js}
      }} catch (e) {{}}
    """)


def smooth_scroll(page, delta_y: int, steps: int = 12, delay_ms: int = 55) -> None:
    step = delta_y / steps
    for _ in range(steps):
        page.mouse.wheel(0, step)
        page.wait_for_timeout(delay_ms)


def record_clip(browser, name: str, fn, workspace_root: str = "") -> tuple[Path, float]:
    sub_dir = CLIPS_DIR / name
    sub_dir.mkdir(parents=True, exist_ok=True)
    ctx = browser.new_context(
        viewport={"width": W, "height": H},
        device_scale_factor=1,
        locale="zh-CN",
        color_scheme="light",
        record_video_dir=str(sub_dir),
        record_video_size={"width": W, "height": H},
    )
    page = ctx.new_page()
    init_context_prefs(page, workspace_root=workspace_root)
    video = page.video
    t_start = time.monotonic()
    action_start_offset = fn(page, t_start)
    page.wait_for_timeout(200)
    ctx.close()
    raw_path = Path(video.path())
    out_path = CLIPS_DIR / f"{name}.webm"
    raw_path.replace(out_path)
    shutil.rmtree(sub_dir, ignore_errors=True)
    print(f"Recorded {name}: {out_path.name} (trim_start={action_start_offset:.2f}s, dur={get_duration(out_path):.2f}s)")
    return out_path, action_start_offset


def clip_01_apps(page, t0: float) -> float:
    page.goto(f"{BASE_URL}/apps?mode=local", wait_until="networkidle")
    page.wait_for_selector("text=Blender 3D 创作", timeout=20000)
    page.wait_for_timeout(700)
    start = time.monotonic() - t0
    page.wait_for_timeout(900)
    page.mouse.move(640, 420)
    smooth_scroll(page, 620, steps=14, delay_ms=60)
    page.wait_for_timeout(800)
    blender_card = page.locator("article, div").filter(has_text="Blender 3D 创作").filter(has=page.get_by_role("button", name="详情")).last
    detail_btn = blender_card.get_by_role("button", name="详情").first
    if detail_btn.count() > 0:
        detail_btn.click()
        page.wait_for_timeout(2100)
    else:
        page.wait_for_timeout(2100)
    return max(0.0, start)


def collapse_sidebar_if_open(page) -> None:
    btn = page.get_by_role("button", name="收起侧栏").first
    if btn.count() > 0 and btn.is_visible():
        btn.click()
        page.wait_for_timeout(200)


def clip_02_projects(page, t0: float) -> float:
    page.goto(f"{BASE_URL}/projects?mode=local", wait_until="networkidle")
    page.wait_for_selector("text=Yuanmingyuan3D", timeout=20000)
    page.wait_for_timeout(600)
    start = time.monotonic() - t0
    ymy_btn = page.get_by_text("Yuanmingyuan3D").first
    if ymy_btn.count() > 0:
        ymy_btn.click()
    page.wait_for_timeout(1600)
    ver_tab = page.get_by_role("button", name="版本历史").first
    if ver_tab.count() > 0:
        ver_tab.click()
        page.wait_for_timeout(2200)
    return max(0.0, start)


def clip_03_mcp(page, t0: float) -> float:
    page.goto(f"{BASE_URL}/skills?tab=mcp&mode=local", wait_until="networkidle")
    page.wait_for_selector("text=MCP", timeout=20000)
    mcp_tab = page.locator("button").filter(has_text="MCP 工具").first
    if mcp_tab.count() > 0:
        mcp_tab.click()
        page.wait_for_timeout(700)
    page.wait_for_timeout(300)
    start = time.monotonic() - t0
    page.wait_for_timeout(1400)
    page.mouse.move(700, 420)
    smooth_scroll(page, 420, steps=12, delay_ms=50)
    page.wait_for_timeout(1200)
    add_btn = page.locator("button").filter(has_text="接入").first
    if add_btn.count() == 0:
        add_btn = page.locator("button").filter(has_text="添加").first
    if add_btn.count() == 0:
        add_btn = page.locator("button").filter(has_text="新建").first
    if add_btn.count() > 0:
        add_btn.click()
        page.wait_for_timeout(1300)
    else:
        page.wait_for_timeout(1300)
    return max(0.0, start)


def clip_04_code_diff(page, t0: float) -> float:
    page.goto(f"{BASE_URL}/chat?session={TODOPULSE_SESSION}&mode=local", wait_until="networkidle")
    page.wait_for_selector("[data-testid='local-file-link-chip']", timeout=20000)
    collapse_sidebar_if_open(page)
    chip = page.locator("[data-testid='local-file-link-chip']").filter(has_text="index.html").first
    if chip.count() > 0:
        chip.scroll_into_view_if_needed()
        chip.click()
    page.wait_for_timeout(1100)
    start = time.monotonic() - t0
    page.wait_for_timeout(2000)
    diff_btn = page.get_by_role("button", name="查看改动").last
    if diff_btn.count() > 0:
        diff_btn.scroll_into_view_if_needed()
        diff_btn.click()
        page.wait_for_timeout(2600)
    else:
        page.wait_for_timeout(2600)
    return max(0.0, start)


def clip_05_blender_3d(page, t0: float) -> float:
    page.goto(f"{BASE_URL}/chat?session={YMY_SESSION}&mode=local", wait_until="networkidle")
    page.wait_for_selector("[data-testid='local-file-link-chip']", timeout=20000)
    collapse_sidebar_if_open(page)
    hero_chip = page.locator("[data-testid='local-file-link-chip']").filter(has_text="大水法特写").first
    if hero_chip.count() > 0:
        hero_chip.scroll_into_view_if_needed()
        hero_chip.click()
    try:
        page.wait_for_selector("[data-testid='inspector-image-preview']", timeout=10000)
    except Exception:
        pass
    page.wait_for_timeout(900)
    start = time.monotonic() - t0
    page.wait_for_timeout(1900)

    fuhai_chip = page.locator("[data-testid='local-file-link-chip']").filter(has_text="福海蓬岛瑶台").first
    if fuhai_chip.count() > 0:
        fuhai_chip.click()
    page.wait_for_timeout(2000)

    glb_chip = page.locator("[data-testid='local-file-link-chip']").filter(has_text="WebGL 交互模型").first
    if glb_chip.count() == 0:
        glb_chip = page.locator("[data-testid='local-file-link-chip']").filter(has_text="GLB").first
    if glb_chip.count() > 0:
        glb_chip.click()
    try:
        page.wait_for_selector("[data-testid='inspector-3d-canvas'] canvas", timeout=20000)
    except Exception:
        pass
    page.wait_for_timeout(2000)

    canvas = page.locator("[data-testid='inspector-3d-canvas']").first
    if canvas.count() > 0:
        box = canvas.bounding_box()
        if box:
            cx = box["x"] + box["width"] * 0.5
            cy = box["y"] + box["height"] * 0.55
            page.mouse.move(cx, cy)
            page.mouse.down()
            for i in range(14):
                page.mouse.move(cx + (i - 3) * 10, cy - i * 2)
                page.wait_for_timeout(40)
            page.mouse.up()
            page.wait_for_timeout(800)
    return max(0.0, start)


def make_segment_from_image(img_path: Path, out_mp4: Path, dur: float) -> None:
    run([
        "ffmpeg", "-y", "-loop", "1", "-t", f"{dur:.2f}", "-i", str(img_path),
        "-vf", f"scale={W}:{H}:flags=lanczos,fps={FPS},format=yuv420p",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ])


def make_segment_from_video(
    src_webm: Path,
    overlay_path: Path,
    out_mp4: Path,
    trim_start: float,
    target_dur: float,
) -> None:
    raw_dur = get_duration(src_webm)
    usable = max(0.5, raw_dur - trim_start)
    # Time-fit smoothly so the whole chapter stays lively without cutting mid-action or stalling
    speed = max(0.75, min(2.2, usable / target_dur))
    pad = max(0.0, target_dur - (usable / speed))
    vf = (
        f"[0:v]trim=start={trim_start:.2f},setpts=(PTS-STARTPTS)/{speed:.4f},"
        f"scale={W}:{H}:flags=lanczos,fps={FPS},"
        f"tpad=stop_mode=clone:stop_duration={pad:.2f},"
        f"trim=duration={target_dur:.2f},setpts=PTS-STARTPTS,format=rgba[bg];"
        f"[bg][1:v]overlay=0:0,format=yuv420p"
    )
    run([
        "ffmpeg", "-y", "-i", str(src_webm), "-i", str(overlay_path),
        "-filter_complex", vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p",
        str(out_mp4),
    ])


def build_contact_sheet(mp4_path: Path, out_path: Path) -> None:
    total = get_duration(mp4_path)
    tw, th = 426, 240
    sheet = Image.new("RGB", (tw * 3, th * 3), (8, 8, 10))
    for i in range(9):
        t = (i + 0.5) * (total / 9.0)
        fp = TMP_DIR / f"_cs_{i}.png"
        run(["ffmpeg", "-y", "-ss", f"{t:.2f}", "-i", str(mp4_path), "-frames:v", "1", "-update", "1", str(fp)])
        im = Image.open(fp).resize((tw, th), Image.Resampling.LANCZOS)
        sheet.paste(im, ((i % 3) * tw, (i // 3) * th))
        fp.unlink(missing_ok=True)
    sheet.save(out_path)
    print(f"Contact sheet: {out_path} (total={total:.2f}s)")


def main() -> None:
    shutil.rmtree(TMP_DIR, ignore_errors=True)
    CLIPS_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    intro_png = TMP_DIR / "slate_intro.png"
    outro_png = TMP_DIR / "slate_outro.png"
    overlays = [
        (TMP_DIR / "ov_01.png", "01  ·  SCENARIO APPS", "11 built-in 3D apps unifying Skills, MCP & workflows", "#10B981"),
        (TMP_DIR / "ov_02.png", "02  ·  PROJECTS & GIT", "Managed folders, auto snapshots & isolated worktrees", "#3B82F6"),
        (TMP_DIR / "ov_03.png", "03  ·  MCP HUB & SKILLS", "One-click MCP setup, local import & CLI auto-injection", "#8B5CF6"),
        (TMP_DIR / "ov_04.png", "04  ·  PREVIEW & GIT DIFF", "Interactive web preview & turn-scoped diff beside chat", "#10B981"),
        (TMP_DIR / "ov_05.png", "05  ·  BLENDER 3D & WEBGL", "Yuanmingyuan sunset renders & live 3D GLB orbit", "#F59E0B"),
    ]

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=True,
            channel="chrome",
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-unsafe-swiftshader",
                "--ignore-gpu-blocklist",
            ],
        )

        # Slates & subtitle overlays
        slate_page = browser.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        render_slate(
            slate_page,
            intro_png,
            "MATEONE  ·  OPEN SOURCE  ·  V0.3.0",
            "Apps, Projects & Multi-Agent Workspace.",
            "Real desktop capture — zero mockups.",
        )
        render_slate(
            slate_page,
            outro_png,
            "RUST + REACT  ·  APACHE 2.0",
            "One workspace. Any CLI. Real deliverables.",
            "github.com/mateaix/mateone",
        )
        for path, eye, cap, acc in overlays:
            render_overlay(slate_page, path, eye, cap, acc)
        slate_page.close()

        # Capture 5 real clips
        c1, s1 = record_clip(browser, "01_apps", clip_01_apps)
        c2, s2 = record_clip(browser, "02_projects", clip_02_projects, "/Users/mate/MateOneProjects/Yuanmingyuan3D")
        c3, s3 = record_clip(browser, "03_mcp", clip_03_mcp)
        c4, s4 = record_clip(browser, "04_code_diff", clip_04_code_diff, "/Users/mate/MateOneProjects/TodoPulse")
        c5, s5 = record_clip(browser, "05_blender_3d", clip_05_blender_3d, "/Users/mate/MateOneProjects/Yuanmingyuan3D")
        browser.close()

    # Exact durations so chapters land at 2.2, 7.6, 12.6, 17.6, 23.0 (xfade=0.4s)
    durs = [2.6, 5.8, 5.4, 5.4, 5.8, 7.6, 2.4]
    segs = [TMP_DIR / f"seg_0{i}.mp4" for i in range(7)]
    make_segment_from_image(intro_png, segs[0], durs[0])
    make_segment_from_video(c1, overlays[0][0], segs[1], s1, durs[1])
    make_segment_from_video(c2, overlays[1][0], segs[2], s2, durs[2])
    make_segment_from_video(c3, overlays[2][0], segs[3], s3, durs[3])
    make_segment_from_video(c4, overlays[3][0], segs[4], s4, durs[4])
    make_segment_from_video(c5, overlays[4][0], segs[5], s5, durs[5])
    make_segment_from_image(outro_png, segs[6], durs[6])

    xd = 0.4
    offset = 0.0
    fc_parts = []
    prev = "[0:v]"
    for i in range(1, len(segs)):
        offset += durs[i - 1] - xd
        out_label = f"[v{i}]" if i < len(segs) - 1 else "[vout]"
        fc_parts.append(f"{prev}[{i}:v]xfade=transition=fade:duration={xd}:offset={offset:.2f}{out_label}")
        prev = out_label
        print(f"Chapter {i} starts at {offset:.2f}s")

    master_mp4 = TMP_DIR / "master.mp4"
    cmd = ["ffmpeg", "-y"]
    for s in segs:
        cmd.extend(["-i", str(s)])
    cmd.extend([
        "-filter_complex", ";".join(fc_parts),
        "-map", "[vout]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(master_mp4),
    ])
    run(cmd)

    # Final web MP4 (compact, faststart)
    run([
        "ffmpeg", "-y", "-i", str(master_mp4),
        "-c:v", "libx264", "-preset", "slow", "-crf", "25", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", "-an",
        str(OUT_MP4),
    ])

    # Crisp WebP poster (<= 45 KB) from the Yuanmingyuan Dashuifa golden-sunset hero view
    poster_png = TMP_DIR / "poster.png"
    run(["ffmpeg", "-y", "-ss", "24.2", "-i", str(OUT_MP4), "-frames:v", "1", "-update", "1", str(poster_png)])
    im = Image.open(poster_png).resize((960, 540), Image.Resampling.LANCZOS)
    im.save(OUT_POSTER, "WEBP", quality=62, method=6)

    # Compact GIF for READMEs
    palette = TMP_DIR / "palette.png"
    run([
        "ffmpeg", "-y", "-i", str(master_mp4),
        "-vf", f"fps={GIF_FPS},scale={GIF_W}:{GIF_H}:flags=lanczos,palettegen=max_colors=128:stats_mode=diff",
        str(palette),
    ])
    run([
        "ffmpeg", "-y", "-i", str(master_mp4), "-i", str(palette),
        "-lavfi", f"fps={GIF_FPS},scale={GIF_W}:{GIF_H}:flags=lanczos[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle",
        "-loop", "0",
        str(OUT_GIF),
    ])

    build_contact_sheet(OUT_MP4, CONTACT_SHEET)
    print(f"MP4:    {OUT_MP4} ({OUT_MP4.stat().st_size / (1024 * 1024):.2f} MB, {get_duration(OUT_MP4):.2f}s)")
    print(f"Poster: {OUT_POSTER} ({OUT_POSTER.stat().st_size / 1024:.1f} KB)")
    print(f"GIF:    {OUT_GIF} ({OUT_GIF.stat().st_size / (1024 * 1024):.2f} MB)")


if __name__ == "__main__":
    main()
