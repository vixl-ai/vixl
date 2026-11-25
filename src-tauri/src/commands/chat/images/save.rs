use std::fs;
use std::path::{Path, PathBuf};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::AppHandle;

use super::super::paths::chat_dir_for;

/// Subdirectory of the chat directory that holds saved tool images.
pub(super) const IMAGES_DIR_NAME: &str = "images";

/// Media type allowlist with the extension used on disk.
pub(super) const IMAGE_MEDIA_TYPES: [(&str, &str); 4] = [
    ("image/png", "png"),
    ("image/jpeg", "jpeg"),
    ("image/webp", "webp"),
    ("image/gif", "gif"),
];

/// Matches the frontend normalizer budget of 5 MB of base64 characters.
pub(super) const MAX_BASE64_CHARS: usize = 5 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatImageSaveResult {
    pub id: String,
}

pub(super) fn images_dir(chat_dir: &Path) -> PathBuf {
    chat_dir.join(IMAGES_DIR_NAME)
}

pub(super) fn extension_for_media_type(media_type: &str) -> Result<&'static str, String> {
    IMAGE_MEDIA_TYPES
        .iter()
        .find(|(name, _)| *name == media_type)
        .map(|(_, extension)| *extension)
        .ok_or_else(|| format!("Unsupported image media type: {media_type}"))
}

/// Decode, hash, and write image bytes under `<chat_dir>/images/<sha256>.<ext>`.
/// Writing is skipped when the file already exists so repeated screenshots dedup.
/// Returns the image id used by `read_chat_image`.
pub(super) fn save_image_in_dir(
    chat_dir: &Path,
    media_type: &str,
    base64_data: &str,
) -> Result<String, String> {
    let extension = extension_for_media_type(media_type)?;
    if base64_data.len() > MAX_BASE64_CHARS {
        return Err(format!(
            "Image payload exceeds the {MAX_BASE64_CHARS} character limit"
        ));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data)
        .map_err(|error| format!("Invalid image base64 payload: {error}"))?;
    if bytes.is_empty() {
        return Err("Image payload is empty".to_string());
    }

    let digest = Sha256::digest(&bytes);
    let id = format!("{digest:x}.{extension}");
    let dir = images_dir(chat_dir);
    fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let path = dir.join(&id);
    if !path.exists() {
        fs::write(&path, &bytes).map_err(|error| error.to_string())?;
    }
    Ok(id)
}

#[tauri::command]
pub async fn save_chat_image(
    app: AppHandle,
    project_slug: String,
    chat_id: String,
    media_type: String,
    base64: String,
) -> Result<ChatImageSaveResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = chat_dir_for(&app, &project_slug, &chat_id)?;
        let id = save_image_in_dir(&dir, &media_type, &base64)?;
        Ok(ChatImageSaveResult { id })
    })
    .await
    .map_err(|error| error.to_string())?
}
