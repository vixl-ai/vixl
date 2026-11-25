use std::fs;

use base64::Engine;

use super::copy::copy_images_between_dirs;
use super::read::{parse_image_id, read_image_in_dir};
use super::save::{extension_for_media_type, images_dir, save_image_in_dir, MAX_BASE64_CHARS};

const PNG_BYTES: &[u8] = b"\x89PNG\r\n\x1a\nnot-a-real-png";

fn encode(bytes: &[u8]) -> String {
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn temp_chat_dir() -> tempfile::TempDir {
    tempfile::TempDir::new().expect("chat dir")
}

fn stored_files(chat_dir: &std::path::Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(images_dir(chat_dir))
        .expect("images dir")
        .map(|entry| {
            entry
                .expect("entry")
                .file_name()
                .to_string_lossy()
                .into_owned()
        })
        .collect();
    names.sort();
    names
}

#[test]
fn media_type_allowlist_maps_four_types() {
    assert_eq!(extension_for_media_type("image/png").expect("png"), "png");
    assert_eq!(
        extension_for_media_type("image/jpeg").expect("jpeg"),
        "jpeg"
    );
    assert_eq!(
        extension_for_media_type("image/webp").expect("webp"),
        "webp"
    );
    assert_eq!(extension_for_media_type("image/gif").expect("gif"), "gif");
}

#[test]
fn save_and_read_round_trip() {
    let chat = temp_chat_dir();
    let id = save_image_in_dir(chat.path(), "image/png", &encode(PNG_BYTES)).expect("save");
    assert_eq!(id.len(), 64 + ".png".len());
    assert!(id.ends_with(".png"));
    assert_eq!(
        fs::read(images_dir(chat.path()).join(&id)).expect("stored bytes"),
        PNG_BYTES
    );

    let loaded = read_image_in_dir(chat.path(), &id).expect("read");
    assert_eq!(loaded.media_type, "image/png");
    assert_eq!(loaded.base64, encode(PNG_BYTES));
}

#[test]
fn identical_bytes_dedup_to_one_file() {
    let chat = temp_chat_dir();
    let payload = encode(PNG_BYTES);
    let first = save_image_in_dir(chat.path(), "image/png", &payload).expect("first");
    let second = save_image_in_dir(chat.path(), "image/png", &payload).expect("second");
    assert_eq!(first, second);
    assert_eq!(stored_files(chat.path()), vec![first.clone()]);

    let third = save_image_in_dir(chat.path(), "image/png", &encode(b"other")).expect("third");
    assert_ne!(third, first);
    assert_eq!(stored_files(chat.path()).len(), 2);
}

#[test]
fn unsupported_media_type_is_rejected() {
    let chat = temp_chat_dir();
    let error =
        save_image_in_dir(chat.path(), "image/svg+xml", &encode(b"<svg/>")).expect_err("svg");
    assert!(error.contains("Unsupported image media type"));
    assert!(!images_dir(chat.path()).exists());
}

#[test]
fn oversize_payload_is_rejected() {
    let chat = temp_chat_dir();
    let payload = "A".repeat(MAX_BASE64_CHARS + 1);
    let error = save_image_in_dir(chat.path(), "image/png", &payload).expect_err("oversize");
    assert!(error.contains("character limit"));
    assert!(!images_dir(chat.path()).exists());
}

#[test]
fn read_reports_missing_image() {
    let chat = temp_chat_dir();
    let id = format!("{}.png", "a".repeat(64));
    let error = read_image_in_dir(chat.path(), &id).expect_err("missing image");
    assert!(error.contains("Chat image not found"));
}

#[test]
fn image_id_rejects_traversal_and_bad_shapes() {
    let chat = temp_chat_dir();
    let hash = "b".repeat(64);
    assert!(parse_image_id(&format!("{hash}.png")).is_ok());

    let rejects = [
        format!("../{hash}.png"),
        "../../etc/passwd".to_string(),
        format!("{hash}/x.png"),
        format!("{hash}.png/../../x"),
        format!("{hash}..png"),
        "..png".to_string(),
        "x.png".to_string(),
        String::new(),
        hash.to_string(),
        hash.to_uppercase() + ".png",
        "B".repeat(64) + ".png",
        "a".repeat(63) + ".png",
        "a".repeat(65) + ".png",
        format!("{hash}.svg"),
        format!("{hash}.PNG"),
        format!("{hash}.tar.png"),
        format!("{hash}.png "),
        format!("{hash}. .png"),
        format!("/{hash}.png"),
    ];
    for id in rejects {
        assert!(parse_image_id(&id).is_err(), "expected rejection for {id}");
        assert!(read_image_in_dir(chat.path(), &id).is_err());
    }
}

#[test]
fn copy_images_between_dirs_copies_files() {
    let source = temp_chat_dir();
    let dest = temp_chat_dir();
    let id = save_image_in_dir(source.path(), "image/webp", &encode(PNG_BYTES)).expect("save");
    copy_images_between_dirs(source.path(), dest.path()).expect("copy");
    assert_eq!(
        fs::read(images_dir(dest.path()).join(&id)).expect("copied bytes"),
        PNG_BYTES
    );
    let loaded = read_image_in_dir(dest.path(), &id).expect("read copy");
    assert_eq!(loaded.media_type, "image/webp");
}

#[test]
fn copy_images_between_dirs_no_ops_without_source_images() {
    let source = temp_chat_dir();
    let dest = temp_chat_dir();
    copy_images_between_dirs(source.path(), dest.path()).expect("no-op copy");
    assert!(!images_dir(source.path()).exists());
    assert!(!images_dir(dest.path()).exists());
}
