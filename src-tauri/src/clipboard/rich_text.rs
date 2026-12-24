//! Clipboard payloads never enter the webview. Keep the original registered
//! formats byte-for-byte, including CF_HTML's UTF-8 byte offsets. Only derive
//! a preview when the producer didn't supply usable Unicode text.
use super::{
    win32::{self, Block},
    MAX_ENTRY_CHARS,
};
use rusqlite::Connection;
use std::{cell::RefCell, sync::LazyLock};
use windows::core::w;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW,
};

const UNICODE: u32 = 13;
const MAX_BYTES: usize = 512 * 1024;
static HTML: LazyLock<u32> =
    LazyLock::new(|| unsafe { RegisterClipboardFormatW(w!("HTML Format")) });
static RTF: LazyLock<u32> =
    LazyLock::new(|| unsafe { RegisterClipboardFormatW(w!("Rich Text Format")) });

#[derive(Default, PartialEq, Debug)]
pub(crate) struct Formats {
    pub html: Option<Vec<u8>>,
    pub rtf: Option<Vec<u8>>,
}

pub(super) struct Snapshot {
    pub plain: Option<String>,
    pub formats: Formats,
}

fn payload(format: u32) -> Option<Vec<u8>> {
    // GlobalSize includes allocator padding after the terminator.
    let mut data = win32::read_bytes(format, MAX_BYTES + 64)?;
    while data.last() == Some(&0) {
        data.pop();
    }
    (!data.is_empty() && data.len() <= MAX_BYTES).then_some(data)
}

impl Snapshot {
    pub fn read_open() -> Self {
        let plain = win32::read_bytes(UNICODE, MAX_ENTRY_CHARS * 4 + 64).map(|bytes| {
            let units = bytes
                .chunks_exact(2)
                .map(|v| u16::from_le_bytes([v[0], v[1]]))
                .take_while(|v| *v != 0);
            char::decode_utf16(units)
                .map(|c| c.unwrap_or(char::REPLACEMENT_CHARACTER))
                .collect()
        });
        Self {
            plain,
            formats: Formats {
                html: payload(*HTML),
                rtf: payload(*RTF),
            },
        }
    }

    pub fn resolve(mut self) -> Option<(String, Formats)> {
        let html = self.formats.html.as_deref().and_then(html_fragment);
        let plain = self.plain.filter(|s| !s.trim().is_empty());
        let mut content = plain.or_else(|| html.map(html_text).filter(|s| !s.is_empty()));
        if html.is_none() {
            self.formats.html = None;
        }
        self.formats.rtf = self
            .formats
            .rtf
            .filter(|v| v.starts_with(b"{\\rtf") && v.trim_ascii_end().ends_with(b"}"));
        if content.is_none() {
            content = self.formats.rtf.as_deref().and_then(super::rtf::plain_text);
        }
        let content = content?;
        if content.trim().is_empty() || content.chars().count() > MAX_ENTRY_CHARS {
            return None;
        }
        Some((content, self.formats))
    }
}

impl Formats {
    pub fn load(db: &Connection, id: &str) -> rusqlite::Result<Self> {
        db.query_row(
            "SELECT html,rtf FROM clipboard_entries WHERE id=?1",
            [id],
            |row| {
                Ok(Self {
                    html: row.get(0)?,
                    rtf: row.get(1)?,
                })
            },
        )
    }

    pub fn write(self, owner: HWND, text: &str) -> Result<(), String> {
        let mut blocks = Vec::with_capacity(3);
        for (format, bytes) in [(*HTML, self.html), (*RTF, self.rtf)] {
            if let Some(mut data) = bytes.filter(|_| format != 0) {
                data.push(0);
                blocks.push((format, Block::new(&data).map_err(|e| e.to_string())?));
            }
        }
        let plain: Vec<u8> = text
            .encode_utf16()
            .chain([0])
            .flat_map(u16::to_le_bytes)
            .collect();
        let fallback = Block::new(&plain).map_err(|e| e.to_string())?;
        // Allocate before emptying. Offer richer formats first, but always
        // attempt CF_UNICODETEXT even if one optional format is rejected.
        unsafe { OpenClipboard(Some(owner)) }.map_err(|_| "Clipboard is busy. Try again.")?;
        let result = unsafe { EmptyClipboard() }.and_then(|_| {
            for (id, block) in blocks {
                let _ = block.publish(id);
            }
            fallback.publish(UNICODE)
        });
        let close = unsafe { CloseClipboard() };
        result.and(close).map_err(|e| e.to_string())
    }
}

fn html_fragment(data: &[u8]) -> Option<&str> {
    let raw = std::str::from_utf8(data).ok()?;
    if raw.contains('\0') {
        return None;
    }
    if raw.trim_start().starts_with('<') {
        return Some(raw);
    }
    // Only search the header. Offsets count bytes, even for non-ASCII text.
    let header = raw.split_once('<')?.0;
    let offset = |name: &str| {
        header
            .lines()
            .find_map(|line| line.strip_prefix(name))?
            .trim()
            .parse::<usize>()
            .ok()
    };
    match (offset("StartFragment:"), offset("EndFragment:")) {
        (Some(start), Some(end)) if start >= header.len() && start < end => raw.get(start..end),
        (None, None) => raw
            .split_once("<!--StartFragment-->")?
            .1
            .split_once("<!--EndFragment-->")
            .map(|(text, _)| text),
        _ => None,
    }
}

fn html_text(fragment: &str) -> String {
    use html5ever::tokenizer::{
        BufferQueue, StartTag, Token, TokenSink, TokenSinkResult, Tokenizer,
    };
    #[derive(Default)]
    struct Text {
        output: String,
        skip: Option<html5ever::LocalName>,
    }
    struct Sink(RefCell<Text>);
    impl TokenSink for Sink {
        type Handle = ();
        fn process_token(&self, token: Token, _: u64) -> TokenSinkResult<()> {
            let mut sink = self.0.borrow_mut();
            match token {
                Token::TagToken(tag) => {
                    if let Some(name) = &sink.skip {
                        if tag.kind != StartTag && tag.name == *name {
                            sink.skip = None;
                        }
                    } else {
                        match tag.name.as_ref() {
                            "script" | "style" | "template" | "head" | "iframe" | "object"
                            | "svg"
                                if tag.kind == StartTag =>
                            {
                                sink.skip = Some(tag.name)
                            }
                            "br" | "div" | "p" | "li" | "tr" | "h1" | "h2" | "h3"
                            | "blockquote" => {
                                if !sink.output.ends_with('\n') {
                                    sink.output.push('\n');
                                }
                            }
                            "td" | "th" if tag.kind != StartTag => sink.output.push('\t'),
                            _ => {}
                        }
                    }
                }
                Token::CharacterTokens(s) if sink.skip.is_none() => sink.output.push_str(&s),
                _ => {}
            }
            TokenSinkResult::Continue
        }
    }
    let input = BufferQueue::default();
    input.push_back(fragment.into());
    let tokens = Tokenizer::new(Sink(RefCell::new(Text::default())), Default::default());
    let _ = tokens.feed(&input);
    tokens.end();
    tokens.sink.0.into_inner().output.trim().to_owned()
}
