use std::fs;
use std::path::Path;

use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::super::paths::chat_dir_for;
use super::save::{images_dir, IMAGE_MEDIA_TYPES};

const ID_HASH_CHARS: usize = 64;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatImageReadResult {
    pub base64: String,
    pub media_type: String,
}

fn is_lowercase_hex(value: &str) -> bool {
    !value.is_empty()
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

fn media_type_for_extension(extension: &str) -> Option<&'static str> {
    IMAGE_MEDIA_TYPES
        .iter()
        .find(|(_, stored)| *stored == extension)
        .map(|(media_type, _)| *media_type)
}

/// Validate a stored image id and return the file name plus its media type.
/// The id has to be exactly 64 lowercase hex characters, one dot, and an
/// allowlisted extension, so it can never leave the images directory.
pub(super) fn parse_image_id(id: &str) -> Result<(String, &'static str), String> {
    let (hash, extension) = id
        .split_once('.')
        .ok_or_else(|| "Image id must be <sha256>.<extension>".to_string())?;
    if extension.contains('.') {
        return Err("Image id must contain exactly one dot".to_string());
    }
    if hash.len() != ID_HASH_CHARS || !is_lowercase_hex(hash) {
        return Err("Image id must start with 64 lowercase hex characters".to_string());
    }
    let media_type = media_type_for_extension(extension)
        .ok_or_else(|| format!("Unsupported image extension: {extension}"))?;
    Ok((format!("{hash}.{extension}"), media_type))
}

/// Read a stored image back as base64 plus its media type.
pub(super) fn read_image_in_dir(chat_dir: &Path, id: &str) -> Result<ChatImageReadResult, String> {
    let (file_name, media_type) = parse_image_id(id)?;
    let path = images_dir(chat_dir).join(file_name);
    if !path.is_file() {
        return Err(format!("Chat image not found: {id}"));
    }
    let bytes =
        fs::read(&path).map_err(|error| format!("Failed to read chat image {id}: {error}"))?;
    Ok(ChatImageReadResult {
        base64: base64::engine::general_purpose::STANDARD.encode(&bytes),
        media_type: media_type.to_string(),
    })
}

#[tauri::command]
pub async fn read_chat_image(
    app: AppHandle,
    project_slug: String,
    chat_id: String,
    id: String,
) -> Result<ChatImageReadResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = chat_dir_for(&app, &project_slug, &chat_id)?;
        read_image_in_dir(&dir, &id)
    })
    .await
    .map_err(|error| error.to_string())?
}
