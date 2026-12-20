"""Check local Markdown links and the structure of translated MateOne guides."""
from pathlib import Path
import re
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


def check():
    errors = []
    pages = [*ROOT.glob("README*.md"), *DOCS.glob("*.md")]
    reference = articles("en")
    features = {key: guide_features(path, "en") for key, path in reference.items()}
    for lang in LANGUAGES:
        translated = articles(lang)
        pages.extend(translated.values())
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
