use super::{
    rich_text::{Formats, Snapshot},
    *,
};
use crate::storage::init_schema;

fn html(fragment: &str) -> Vec<u8> {
    let header = |start: usize, end: usize| {
        format!(
        "Version:1.0\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\nStartFragment:{start:010}\r\nEndFragment:{end:010}\r\nSourceURL:https://example.test/\r\n")
    };
    let prefix = "<html><body>é<!--StartFragment-->";
    let start = header(0, 0).len() + prefix.len();
    format!(
        "{}{prefix}{fragment}<!--EndFragment-->unselected</body></html>",
        header(start, start + fragment.len())
    )
    .into_bytes()
}

fn rich(plain: Option<&str>) -> Snapshot {
    Snapshot{plain:plain.map(String::from),formats:Formats{
        html:Some(html(r#"<a href="https://example.test/" style="color:red;font-family:Arial"><b>Hello</b> <i>café</i></a>"#)),
        rtf:Some(br"{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\colortbl;\red255\green0\blue0;}\f0\cf1\b Hello\b0  \i caf\'e9\i0}".to_vec()),
    }}
}

#[test]
fn formats_round_trip_but_only_text_is_serialized() {
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    let (text, formats) = rich(Some("Unicode preview")).resolve().unwrap();
    assert_eq!(text, "Unicode preview");
    let entry = store_text(&conn, &text, 1, &formats).unwrap().unwrap();
    let restored = load_entries(&conn).unwrap();
    assert_eq!(restored, vec![entry.clone()]);
    assert_eq!(Formats::load(&conn, &entry.id).unwrap(), formats);
    let json = serde_json::to_string(&restored).unwrap();
    assert!(!json.contains("example.test") && !json.contains("fonttbl"));
    assert!(json.contains("Unicode preview"));
    delete_stored_entry(&conn, &entry.id).unwrap();
    assert!(Formats::load(&conn, &entry.id).is_err());
}

#[test]
fn duplicate_plain_and_rich_copies_update_one_item_and_preserve_pins() {
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    let (text, formats) = rich(None).resolve().unwrap();
    assert_eq!(text, "Hello café");
    let entry = insert_entry(&conn, &text, 10).unwrap();
    assert!(store_text(&conn, &text, 11, &formats).unwrap().is_none());
    assert_eq!(Formats::load(&conn, &entry.id).unwrap(), formats);
    let changed = Formats {
        rtf: None,
        html: Some(html("<em>Hello café</em>")),
    };
    store_text(&conn, &text, 12, &changed).unwrap();
    assert_eq!(Formats::load(&conn, &entry.id).unwrap(), changed);
    store_text(&conn, &text, 13, &Formats::default()).unwrap();
    assert_eq!(Formats::load(&conn, &entry.id).unwrap(), Formats::default());
    set_entry_pinned(&conn, &entry.id, true).unwrap();
    store_text(&conn, &text, 14, &formats).unwrap();
    store_text(&conn, &text, 15, &Formats::default()).unwrap();
    let rows = load_entries(&conn).unwrap();
    assert_eq!(rows.len(), 1);
    assert!(rows[0].pinned);
    assert_eq!(Formats::load(&conn, &entry.id).unwrap(), formats);
    clear_stored_entries(&conn).unwrap();
    assert!(Formats::load(&conn, &entry.id).is_err());
}

#[test]
fn migrates_existing_plain_history_idempotently() {
    let conn = Connection::open_in_memory().unwrap();
    conn.execute_batch("CREATE TABLE clipboard_entries(id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, captured_at_ms INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0);
        INSERT INTO clipboard_entries VALUES(1,'before',10,1);").unwrap();
    init_schema(&conn).unwrap();
    init_schema(&conn).unwrap();
    let entry = load_entries(&conn).unwrap().pop().unwrap();
    assert!(entry.pinned);
    assert_eq!(entry.content, "before");
    assert_eq!(Formats::load(&conn, "1").unwrap(), Formats::default());
}

#[test]
fn html_fallback_respects_utf8_offsets_and_ignores_active_content() {
    let data = html(
        r#"<style>@import 'https://example.test';</style><script>alert(1)</script><img src="https://example.test"><b>🐦 &amp; tea</b><br>Line 2"#,
    );
    let snap = Snapshot {
        plain: None,
        formats: Formats {
            rtf: None,
            html: Some(data),
        },
    };
    assert_eq!(snap.resolve().unwrap().0, "🐦 & tea\nLine 2");
    let broken = Snapshot {
        plain: Some("keep me".into()),
        formats: Formats {
            html: Some(b"StartFragment:99999\nEndFragment:100000\n<html>".to_vec()),
            rtf: Some(b"broken".to_vec()),
        },
    };
    let (preview, formats) = broken.resolve().unwrap();
    assert_eq!(preview, "keep me");
    assert_eq!(formats, Formats::default());
}

#[test]
fn rtf_fallback_skips_metadata_and_extracts_field_results_and_unicode() {
    let mut snap = rich(None);
    snap.formats.html = None;
    assert_eq!(snap.resolve().unwrap().0, "Hello café");
    let input=br#"{\rtf1\ansi{\fonttbl{\f0 Calibri;}}{\*\generator hidden;}{\field{\*\fldinst HYPERLINK "https://example.test/"}{\fldrslt Click}}\par \uc1\u945?\tab \u-10179?\u-8704? \{x\}{\v hidden}{\pict 0123}}"#;
    assert_eq!(rtf::plain_text(input).unwrap(), "Click\nα\t😀 {x}");
    assert!(rtf::plain_text(br"{\rtf1 {\bin9999 abc}}").is_none());
    assert!(rtf::plain_text(&[b'{'; 200]).is_none());
}

// Manual smoke test: supply a known formatted fixture from another Windows
// process. Refuse to write unless the operator explicitly opts in and both
// registered formats and the exact expected plain text are present.
#[test]
#[ignore = "uses the Windows clipboard with a known test phrase"]
fn live_rich_clipboard() {
    use windows::core::w;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE,
    };
    assert_eq!(
        std::env::var("NOOK_TEST_CLIPBOARD").as_deref(),
        Ok("rich-fixture")
    );
    let seq = unsafe { GetClipboardSequenceNumber() };
    let (text, formats) = read_clipboard(false)
        .unwrap()
        .text
        .unwrap()
        .resolve()
        .unwrap();
    assert!(text == "Nook rich paste test");
    assert!(formats.rtf.is_some() && formats.html.is_some());
    let conn = Connection::open_in_memory().unwrap();
    init_schema(&conn).unwrap();
    let entry = store_text(&conn, &text, 1, &formats).unwrap().unwrap();
    let stored = Formats::load(&conn, &entry.id).unwrap();
    assert_eq!(stored, formats);
    let owner = unsafe {
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            w!("STATIC"),
            w!("NookClipTest"),
            WINDOW_STYLE::default(),
            0,
            0,
            0,
            0,
            Some(HWND_MESSAGE),
            None,
            None,
            None,
        )
    }
    .unwrap();
    assert_eq!(seq, unsafe { GetClipboardSequenceNumber() });
    stored.write(owner, &entry.content).unwrap();
    assert!(read_clipboard(false).unwrap().text.is_none());
    unsafe {
        OpenClipboard(Some(owner)).unwrap();
    }
    let result = Snapshot::read_open();
    unsafe {
        CloseClipboard().unwrap();
        DestroyWindow(owner).unwrap();
    }
    assert!(result.plain.as_deref() == Some(text.as_str()));
    assert!(result.formats == formats);
}
