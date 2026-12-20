"""Check local Markdown links and the structure of translated MateOne guides."""
from pathlib import Path
import re
from xml.etree import ElementTree
from urllib.parse import unquote, urlsplit

DOCS = Path(__file__).resolve().parent
ROOT = DOCS.parent
LANGUAGES = ("en", "zh-CN", "ja", "es", "ko")


def articles(lang):
    folder = DOCS / "content" / lang
    return {p.relative_to(folder): p for p in folder.rglob("*.md")}


def headings(path):
    return re.findall(r"^## (.+)$", path.read_text(encoding="utf-8"), re.M)


def guide_features(path, lang):
    text = path.read_text(encoding="utf-8")
    screenshots = re.findall(r"!\[.*?\]\(\.\./\.\./\.\./public/screens/([^)]+)\)", text)
    return {
        "localized screenshots": [name.removeprefix(lang + "-") for name in screenshots],
        "linked topics": set(re.findall(r"\]\(([^)#\s:]+\.md)(?:#[^)]*)?\)", text)),
        "slash commands": set(re.findall(r"`(/[a-z]+)`", text)),
        "command and configuration examples": re.findall(
            r"^```(bash|powershell|json)\n(.*?)^```", text, re.M | re.S
        ),
    }


def anchors(path):
    for heading in re.findall(r"^#{1,6} (.+)$", path.read_text(encoding="utf-8"), re.M):
        yield re.sub(r"[^\w -]", "", heading.lower()).replace(" ", "-")


def check_screenshot_frames(errors):
    # Translated text can change dialog height. A different width often means
    # a full workspace was captured instead of the intended panel.
    widths = {}
    for image in (DOCS / "public/screens").glob("*.webp"):
        with image.open("rb") as stream:
            header = stream.read(25)
        if header[8:12] != b"WEBP" or header[12:16] != b"VP8L" or header[20:21] != b"\x2f":
            errors.append(f"{image.name}: expected a lossless WebP screenshot")
            continue
        scene = re.sub(r"^(?:en|zh-CN|ja|es|ko)-", "", image.name)
        width = 1 + (int.from_bytes(header[21:25], "little") & 0x3FFF)
        if widths.setdefault(scene, width) != width:
            errors.append(f"{image.name}: inconsistent capture width for {scene}")


def check_media(lang, translated, errors):
    public = DOCS / "public"
    suffix = "" if lang == "en" else "." + lang
    readme = (ROOT / f"README{suffix}.md").read_text(encoding="utf-8")
    guides = "\n".join(path.read_text(encoding="utf-8") for path in translated.values())
    for name, source in (
        (f"readme/{lang}-cover", readme),
        (f"architecture{suffix}", readme),
        (f"architecture{suffix}", guides),
        (f"diagrams/{lang}-desktop", guides),
        (f"diagrams/desktop-build{suffix}", guides),
    ):
        if any(f"public/{name}.{ext})" not in source for ext in ("svg", "png")):
            errors.append(f"{lang}: missing localized diagram pair {name}")
            continue
        vector = public / f"{name}.svg"
        if vector.exists() and ElementTree.parse(vector).getroot().get("lang") != lang:
            errors.append(f"{name}: incorrect SVG language")

    for scene in ("arena", "diff", "approval"):
        if f"readme/{lang}-{scene}.png)](docs/public/screens/{lang}-{scene}.webp)" not in readme:
            errors.append(f"{lang}: incorrect README preview or full image for {scene}")

    linked = set(re.findall(r"public/screens/([^/)]+)\)", guides))
    assets = {p.name for p in (public / "screens").glob(f"{lang}-*")}
    for name in linked ^ assets:
        errors.append(f"{lang}: unreferenced or missing screenshot {name}")


def check():
    errors = []
    check_screenshot_frames(errors)
    pages = [*ROOT.glob("README*.md"), *DOCS.glob("*.md")]
    reference = articles("en")
    features = {key: guide_features(path, "en") for key, path in reference.items()}
    for lang in LANGUAGES:
        translated = articles(lang)
        pages.extend(translated.values())
        check_media(lang, translated, errors)
        for key in reference.keys() ^ translated.keys():
            errors.append(f"{lang}: article mismatch {key}")
        for key in reference.keys() & translated.keys():
            for field, value in guide_features(translated[key], lang).items():
                if value != features[key][field]:
                    errors.append(f"{lang}: {field} differ in {key}")
            if len(headings(reference[key])) != len(headings(translated[key])):
                errors.append(f"{lang}: section count mismatch {key}")

    for page in pages:
        fenced = False
        for number, line in enumerate(page.read_text(encoding="utf-8").splitlines(), 1):
            if line.lstrip().startswith("```"):
                fenced = not fenced
            if fenced:
                continue
            for href in re.findall(r"\]\(([^)\s]+)\)", line):
                url = urlsplit(href)
                if url.scheme or url.netloc:
                    continue
                target = page.parent / unquote(url.path) if url.path else page
                if not target.exists() or (
                    url.fragment and target.suffix == ".md"
                    and unquote(url.fragment) not in anchors(target)
                ):
                    errors.append(f"{page.relative_to(ROOT)}:{number}: {href}")
        if fenced:
            errors.append(f"{page.relative_to(ROOT)}: unclosed code block")
    if errors:
        raise SystemExit("\n".join(errors))
    print(f"Checked {len(pages)} Markdown files across {len(LANGUAGES)} languages.")


if __name__ == "__main__":
    check()
