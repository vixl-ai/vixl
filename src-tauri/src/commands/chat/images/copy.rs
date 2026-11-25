use std::fs;
use std::path::Path;

use tauri::AppHandle;

use super::super::paths::chat_dir_for;
use super::save::IMAGES_DIR_NAME;

/// Copy the `images` directory from one chat dir to another.
/// No-op when the source chat has no images directory.
pub(super) fn copy_images_between_dirs(
    source_chat_dir: &Path,
    dest_chat_dir: &Path,
) -> Result<(), String> {
    let source = source_chat_dir.join(IMAGES_DIR_NAME);
    if !source.is_dir() {
        return Ok(());
    }
    let dest = dest_chat_dir.join(IMAGES_DIR_NAME);
    fs::create_dir_all(&dest).map_err(|error| error.to_string())?;
    for entry in fs::read_dir(&source).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        let from = entry.path();
        if !from.is_file() {
            continue;
        }
        let to = dest.join(entry.file_name());
        if to.is_file() {
            continue;
        }
        fs::copy(&from, &to).map_err(|error| error.to_string())?;
    }
    Ok(())
}

/// Copy chat images from one chat dir to another (used by fork).
pub fn copy_chat_images(
    app: &AppHandle,
    project_slug: &str,
    source_chat_id: &str,
    dest_chat_id: &str,
) -> Result<(), String> {
    let source = chat_dir_for(app, project_slug, source_chat_id)?;
    if !source.join(IMAGES_DIR_NAME).is_dir() {
        return Ok(());
    }
    let dest = chat_dir_for(app, project_slug, dest_chat_id)?;
    copy_images_between_dirs(&source, &dest)
}
