use std::collections::HashSet;
use std::path::{Path, PathBuf};

use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};

use super::probe::home_dir;
use super::types::CliImageAttachment;
use crate::file_browser::save_image_attachment;

const MAX_INLINE_IMAGE_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedCliImage {
    pub name: String,
    pub mime_type: String,
    pub local_path: Option<String>,
    pub data_url: Option<String>,
    pub raw_base64: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreparedCliImages {
    pub clean_prompt: String,
    pub images: Vec<ResolvedCliImage>,
}

fn unescape_xml_attr(value: &str) -> String {
    value
        .replace("&quot;", "\"")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

fn read_xml_attr(attrs: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let mut offset = 0;
    while let Some(rel) = attrs[offset..].find(&needle) {
        let start = offset + rel;
        let valid_boundary = start == 0
            || attrs.as_bytes()[start - 1].is_ascii_whitespace();
        let val_start = start + needle.len();
        if valid_boundary {
            if let Some(end_rel) = attrs[val_start..].find('"') {
                return Some(unescape_xml_attr(&attrs[val_start..val_start + end_rel]));
            }
            return None;
        }
        offset = val_start;
    }
    None
}

fn split_data_url(data_url: &str) -> Option<(String, String)> {
    let trimmed = data_url.trim();
    let rest = trimmed.strip_prefix("data:")?;
    let (meta, b64) = rest.split_once(',')?;
    let mime = meta.strip_suffix(";base64")?.trim();
    if !mime.starts_with("image/") || b64.trim().is_empty() {
        return None;
    }
    let clean_b64: String = b64.chars().filter(|c| !c.is_whitespace()).collect();
    Some((mime.to_ascii_lowercase(), clean_b64))
}

fn attachment_base_dir() -> PathBuf {
    home_dir()
        .map(|h| h.join(".mateone"))
        .unwrap_or_else(|| std::env::temp_dir().join("mateone"))
}

fn materialize_image_to_disk(name: &str, mime: &str, raw_base64: &str) -> Option<String> {
    let base_dir = attachment_base_dir();
    save_image_attachment(&base_dir, name, mime, raw_base64)
        .ok()
        .map(|saved| saved.path)
}

fn resolve_single_image(
    name: Option<String>,
    mime_type: Option<String>,
    path: Option<String>,
    data_url: Option<String>,
) -> Option<ResolvedCliImage> {
    let clean_path = path
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let existing_path = clean_path.as_ref().filter(|p| Path::new(p).is_file()).cloned();

    let clean_data_url = data_url
        .map(|s| s.trim().to_string())
        .filter(|s| s.starts_with("data:image/"));

    let (parsed_mime, raw_base64) = match clean_data_url.as_deref().and_then(split_data_url) {
        Some((m, b)) => (Some(m), Some(b)),
        None => (None, None),
    };

    let final_mime = mime_type
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| s.starts_with("image/"))
        .or(parsed_mime)
        .unwrap_or_else(|| "image/png".to_string());

    let final_name = name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .or_else(|| {
            clean_path
                .as_deref()
                .and_then(|p| Path::new(p).file_name())
                .map(|n| n.to_string_lossy().into_owned())
        })
        .unwrap_or_else(|| "image.png".to_string());

    let local_path = existing_path.or_else(|| {
        raw_base64
            .as_deref()
            .and_then(|b64| materialize_image_to_disk(&final_name, &final_mime, b64))
    });

    if local_path.is_none() && clean_data_url.is_none() {
        return None;
    }

    Some(ResolvedCliImage {
        name: final_name,
        mime_type: final_mime,
        local_path,
        data_url: clean_data_url,
        raw_base64,
    })
}

/// Extract inline `<attached-image ...>` tags from `prompt`, strip base64 payloads from the prompt,
/// merge with structured `extra_images`, and ensure data-url images exist on disk for local CLIs.
pub fn prepare_cli_prompt_and_images(
    prompt: &str,
    extra_images: &[CliImageAttachment],
) -> PreparedCliImages {
    let mut clean_buf = String::with_capacity(prompt.len());
    let mut images: Vec<ResolvedCliImage> = Vec::new();
    let mut seen_keys: HashSet<String> = HashSet::new();

    let mut push_unique = |img: ResolvedCliImage| {
        if let Some(ref p) = img.local_path {
            if !seen_keys.insert(format!("path:{p}")) {
                return;
            }
        }
        if let Some(ref url) = img.data_url {
            let sig: String = url.chars().take(160).collect();
            let key = format!("data:{}:{sig}", url.len());
            if !seen_keys.insert(key) {
                return;
            }
        }
        images.push(img);
    };

    let mut rest = prompt;
    while let Some(start) = rest.find("<attached-image") {
        clean_buf.push_str(&rest[..start]);
        let after_tag = &rest[start..];
        let Some(open_end) = after_tag.find('>') else {
            // Unclosed tag: drop tail to avoid leaking raw base64
            rest = "";
            break;
        };
        let attrs = &after_tag["<attached-image".len()..open_end];
        let name = read_xml_attr(attrs, "name");
        let mime = read_xml_attr(attrs, "mime");
        let path = read_xml_attr(attrs, "path");
        let data_url = read_xml_attr(attrs, "data-url");

        if let Some(resolved) = resolve_single_image(name, mime, path, data_url) {
            push_unique(resolved);
        }

        if let Some(close_rel) = after_tag[open_end + 1..].find("</attached-image>") {
            rest = &after_tag[open_end + 1 + close_rel + "</attached-image>".len()..];
        } else {
            rest = "";
            break;
        }
    }
    clean_buf.push_str(rest);

    for att in extra_images {
        if let Some(resolved) = resolve_single_image(
            att.name.clone(),
            att.mime_type.clone(),
            att.path.clone(),
            att.data_url.clone(),
        ) {
            push_unique(resolved);
        }
    }

    let mut clean_prompt = clean_buf.trim().to_string();
    if clean_prompt.is_empty() && !images.is_empty() {
        clean_prompt = "Please inspect the attached image(s).".to_string();
    }

    PreparedCliImages {
        clean_prompt,
        images,
    }
}

/// Append concise file path references to a prompt when a CLI cannot take binary image blocks directly.
pub fn append_image_path_hints(clean_prompt: &str, images: &[ResolvedCliImage]) -> String {
    let hints: Vec<String> = images
        .iter()
        .filter_map(|img| img.local_path.as_deref())
        .filter(|p| !clean_prompt.contains(p))
        .map(|p| format!("[Attached image file: {p}]"))
        .collect();
    if hints.is_empty() {
        clean_prompt.to_string()
    } else if clean_prompt.is_empty() {
        hints.join("\n")
    } else {
        format!("{clean_prompt}\n\n{}", hints.join("\n"))
    }
}

/// Load base64 image payload from memory or disk (capped at 4 MiB) for ACP `image` content blocks.
pub fn load_image_base64(img: &ResolvedCliImage) -> Option<String> {
    if let Some(ref b64) = img.raw_base64 {
        if !b64.is_empty() {
            return Some(b64.clone());
        }
    }
    let path = img.local_path.as_deref()?;
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_INLINE_IMAGE_BYTES {
        return None;
    }
    let bytes = std::fs::read(path).ok()?;
    Some(BASE64_STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    const TINY_PNG_B64: &str = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

    #[test]
    fn extracts_xml_image_strips_base64_and_materializes_file() {
        let data_url = format!("data:image/png;base64,{TINY_PNG_B64}");
        let prompt = format!(
            "<attached-image name=\"red.png\" mime=\"image/png\" data-url=\"{data_url}\">[attached image: red.png]</attached-image>\n\nWhat color is this?"
        );
        let prepared = prepare_cli_prompt_and_images(&prompt, &[]);
        assert_eq!(prepared.clean_prompt, "What color is this?");
        assert!(!prepared.clean_prompt.contains(TINY_PNG_B64));
        assert!(!prepared.clean_prompt.contains("<attached-image"));
        assert_eq!(prepared.images.len(), 1);
        let img = &prepared.images[0];
        assert_eq!(img.mime_type, "image/png");
        let path = img.local_path.as_deref().expect("materialized path");
        assert!(Path::new(path).is_file());
        assert_eq!(load_image_base64(img).as_deref(), Some(TINY_PNG_B64));
        let _ = std::fs::remove_file(path);
    }

    #[test]
    fn deduplicates_xml_and_structured_image_attachments() {
        let data_url = format!("data:image/png;base64,{TINY_PNG_B64}");
        let prompt = format!(
            "<attached-image name=\"dup.png\" mime=\"image/png\" data-url=\"{data_url}\">[attached image]</attached-image>\n\nHi"
        );
        let extra = vec![CliImageAttachment {
            name: Some("dup.png".to_string()),
            mime_type: Some("image/png".to_string()),
            path: None,
            data_url: Some(data_url),
        }];
        let prepared = prepare_cli_prompt_and_images(&prompt, &extra);
        assert_eq!(prepared.images.len(), 1);
        if let Some(p) = prepared.images[0].local_path.as_deref() {
            let _ = std::fs::remove_file(p);
        }
    }

    #[test]
    fn appends_path_hints_only_once() {
        let img = ResolvedCliImage {
            name: "a.png".into(),
            mime_type: "image/png".into(),
            local_path: Some("/tmp/a.png".into()),
            data_url: None,
            raw_base64: None,
        };
        let out = append_image_path_hints("Inspect", &[img.clone()]);
        assert_eq!(out, "Inspect\n\n[Attached image file: /tmp/a.png]");
        let out2 = append_image_path_hints(&out, &[img]);
        assert_eq!(out2, out);
    }
}
