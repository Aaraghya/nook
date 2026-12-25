use crate::clipboard::images::{self, Capture, Format};
use crate::clipboard::pixels::Pixels;
use crate::storage::SCHEMA;
use rusqlite::Connection;

fn sample(seed: u8) -> Pixels {
    Pixels {
        width: 2,
        height: 2,
        rgba: vec![
            seed, 12, 5, 255, 100, 255, 200, 0, 13, 19, 27, 128, 35, 22, 178, 255,
        ],
    }
}

fn capture(seed: u8) -> Capture {
    Capture::prepare(Format::Png, sample(seed).png().unwrap()).unwrap()
}

fn database() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    db.execute_batch(SCHEMA).unwrap();
    db.execute_batch(SCHEMA).unwrap();
    db
}

#[test]
fn count_and_byte_caps_evict_oldest_unpinned_and_rollback_when_full() {
    let mut db = database();
    capture(1).save(&mut db, None, None, 1).unwrap();
    let first = images::list(&db).unwrap()[0].id;
    images::pin(&db, first).unwrap();
    capture(2).save(&mut db, None, None, 2).unwrap();
    assert!(capture(3)
        .save_with_limits(&mut db, None, None, 3, 2, 10000)
        .unwrap());
    let clips = images::list(&db).unwrap();
    assert_eq!(clips.len(), 2);
    assert_eq!(clips[0].id, first);
    assert_eq!(clips[1].captured_at_ms, 3);
    let budget = db
        .query_row(
            "SELECT sum(length(png)+length(thumbnail)) FROM clipboard_images",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap() as usize;
    assert!(!capture(4)
        .save_with_limits(&mut db, None, None, 4, 30, budget / 2)
        .unwrap());
    assert_eq!(images::list(&db).unwrap().len(), 2);
    assert!(capture(4)
        .save_with_limits(&mut db, None, None, 4, 30, budget + 20)
        .unwrap());
    let clips = images::list(&db).unwrap();
    assert_eq!(clips.len(), 2);
    assert_eq!(clips[1].captured_at_ms, 4);
    images::pin(&db, clips[1].id).unwrap();
    assert!(!capture(5)
        .save_with_limits(&mut db, None, None, 5, 2, 10000)
        .unwrap());
    assert!(images::list(&db).unwrap().iter().all(|c| c.pinned));
}

#[test]
fn png_and_dib_v5_preserve_orientation_color_and_alpha() {
    let original = sample(101);
    let dib = original.dib_v5();
    assert_eq!(&dib[124..128], &[27, 19, 13, 128]);
    let decoded = Pixels::from_dib(&dib).unwrap();
    assert_eq!(decoded.rgba, original.rgba);
    let png = decoded.png().unwrap();
    assert_eq!(Pixels::from_png(&png).unwrap().rgba, original.rgba);
}

#[test]
fn synthesized_v5_with_repeated_rgb_masks_preserves_all_pixels() {
    let original = sample(42);
    let mut dib = original.dib_v5();
    let masks = dib[40..52].to_vec();
    dib.splice(124..124, masks.clone());
    assert_eq!(Pixels::from_dib(&dib).unwrap().rgba, original.rgba);

    let mut normal = original.dib_v5();
    normal[124..136].copy_from_slice(&masks);
    let expected = Pixels::from_dib(&normal).unwrap();
    assert_eq!(&expected.rgba[8..12], &[255, 0, 0, 0]);
    assert_eq!(&expected.rgba[12..16], &[0, 255, 0, 0]);
}

#[test]
fn top_down_padded_24_bit_and_opaque_32_bit_windows_bitmaps() {
    let mut dib = vec![0; 40];
    dib[0] = 40;
    dib[4] = 1;
    dib[8..12].copy_from_slice(&(-2i32).to_le_bytes());
    dib[12] = 1;
    dib[14] = 24;
    dib.extend_from_slice(&[10, 20, 30, 0, 40, 50, 60, 0]);
    for bits in [24, 32] {
        dib[14] = bits;
        assert_eq!(
            Pixels::from_dib(&dib).unwrap().rgba,
            [30, 20, 10, 255, 60, 50, 40, 255]
        );
    }
}

#[test]
fn malformed_and_oversized_inputs_are_rejected_before_allocating_pixels() {
    let mut dib = sample(1).dib_v5();
    for len in 0..dib.len() {
        assert!(Pixels::from_dib(&dib[..len]).is_none());
    }
    for (offset, value) in [
        (4, 0u32),
        (8, i32::MIN as u32),
        (4, 16_385),
        (16, 1),
        (32, u32::MAX),
        (40, 123),
    ] {
        let mut invalid = dib.clone();
        invalid[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        assert!(Pixels::from_dib(&invalid).is_none());
    }
    dib[4..8].copy_from_slice(&4096u32.to_le_bytes());
    dib[8..12].copy_from_slice(&4096u32.to_le_bytes());
    assert!(Pixels::from_dib(&dib).is_none());
    let png = sample(0).png().unwrap();
    assert!(Pixels::from_png(&png[..png.len() / 2]).is_none());
    assert!(Pixels::from_png(&[0; 32]).is_none());
}

#[test]
fn thumbnail_is_small_and_preview_is_the_full_original() {
    let mut db = database();
    let pixels = Pixels {
        width: 512,
        height: 256,
        rgba: vec![255; 512 * 256 * 4],
    };
    let png = pixels.png().unwrap();
    Capture::prepare(Format::Png, png.clone())
        .unwrap()
        .save(&mut db, Some("Paint"), None, 1)
        .unwrap();
    let clip = images::list(&db).unwrap().pop().unwrap();
    assert_eq!((clip.width, clip.height), (512, 256));
    assert_eq!(clip.source.as_deref(), Some("Paint"));
    let encoded = clip
        .thumbnail
        .strip_prefix("data:image/png;base64,")
        .unwrap();
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .unwrap();
    let thumb = Pixels::from_png(&bytes).unwrap();
    assert_eq!((thumb.width, thumb.height), (144, 72));
    assert_eq!(images::original(&db, clip.id).unwrap(), png);
}

#[test]
fn dedup_pin_delete_and_clear_leave_text_independent() {
    let mut db = database();
    crate::clipboard::insert_entry(&db, "untouched", 10).unwrap();
    capture(7).save(&mut db, Some("Paint"), None, 1).unwrap();
    let first = images::list(&db).unwrap()[0].id;
    images::pin(&db, first).unwrap();
    Capture::prepare(Format::Dib, sample(7).dib_v5())
        .unwrap()
        .save(&mut db, None, None, 2)
        .unwrap();
    capture(8).save(&mut db, None, None, 3).unwrap();
    let clips = images::list(&db).unwrap();
    assert_eq!(clips.len(), 2);
    assert_eq!(clips[0].id, first);
    assert!(clips[0].pinned);
    assert_eq!(clips[0].source.as_deref(), Some("Paint"));
    images::pin(&db, first).unwrap();
    assert_eq!(images::list(&db).unwrap()[1].id, first);
    images::delete(&db, first).unwrap();
    assert!(images::original(&db, first).is_err());
    assert_eq!(images::list(&db).unwrap().len(), 1);
    images::clear(&db).unwrap();
    assert!(images::list(&db).unwrap().is_empty());
    assert_eq!(
        crate::clipboard::load_entries(&db).unwrap()[0].content,
        "untouched"
    );
}

#[test]
fn image_search_metadata_migrates_and_tracks_the_latest_copy() {
    let mut db = database();
    db.execute_batch("ALTER TABLE clipboard_images DROP COLUMN app_name")
        .unwrap();
    db.execute("INSERT INTO clipboard_images(fingerprint,png,thumbnail,width,height,source,captured_at_ms) VALUES (x'01',x'02',x'03',1,1,'Paint',1)", []).unwrap();
    crate::storage::init_schema(&db).unwrap();
    crate::storage::init_schema(&db).unwrap();
    let old = images::list(&db).unwrap().remove(0);
    assert_eq!(old.source.as_deref(), Some("Paint"));
    assert!(old.app_name.is_none());
    let image = capture(4);
    for (title, app) in [("Pinterest", "Chrome"), ("Board", "Firefox")] {
        image.save(&mut db, Some(title), Some(app), 2).unwrap();
        let rows = images::list(&db).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].source.as_deref(), Some(title));
        assert_eq!(rows[0].app_name.as_deref(), Some(app));
    }
}
