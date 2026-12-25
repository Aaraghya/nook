//! The global shortcut, shared by the app and the hotkey watcher. The watcher
//! is a separate process without the database, so the value lives in a file.
use std::path::PathBuf;

pub const DEFAULT: &str = "Ctrl+Shift+N";

const ALT: u32 = 1;
const CTRL: u32 = 2;
const SHIFT: u32 = 4;

/// Win32 modifier flags and virtual key code. Requires Ctrl or Alt, so a
/// shortcut can never swallow ordinary typing.
pub fn parse(text: &str) -> Option<(u32, u32)> {
    let (modifiers, key) = text.rsplit_once('+')?;
    let mut flags = 0;
    for name in modifiers.split('+') {
        let flag = match name {
            "Ctrl" => CTRL,
            "Alt" => ALT,
            "Shift" => SHIFT,
            _ => return None,
        };
        if flags & flag != 0 {
            return None;
        }
        flags |= flag;
    }
    if flags & (CTRL | ALT) == 0 {
        return None;
    }
    let code = match key.as_bytes() {
        [c @ (b'A'..=b'Z' | b'0'..=b'9')] => *c as u32,
        [b'F', b'1'..=b'9', ..] => match key[1..].parse::<u32>() {
            Ok(n @ 1..=12) => 0x70 + n - 1,
            _ => return None,
        },
        _ => return None,
    };
    Some((flags, code))
}

fn path() -> Option<PathBuf> {
    // Must match the bundle identifier in tauri.conf.json.
    Some(PathBuf::from(std::env::var_os("APPDATA")?).join("com.pocket.desktop/shortcut.txt"))
}

pub fn load() -> String {
    path()
        .and_then(|path| std::fs::read_to_string(path).ok())
        .map(|text| text.trim().to_owned())
        .filter(|text| parse(text).is_some())
        .unwrap_or_else(|| DEFAULT.to_owned())
}

pub fn save(text: &str) -> Result<(), String> {
    let path = path().ok_or("App data folder unavailable.")?;
    std::fs::write(path, text).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::parse;

    #[test]
    fn accepts_real_shortcuts_and_rejects_typing_keys() {
        assert_eq!(parse("Ctrl+Shift+N"), Some((6, 0x4E)));
        assert_eq!(parse("Alt+F12"), Some((1, 0x7B)));
        assert_eq!(parse("Ctrl+1"), Some((2, 0x31)));
        for bad in [
            "N",
            "Shift+N",
            "Ctrl+",
            "Ctrl+Ctrl+N",
            "Ctrl+F13",
            "Ctrl+n",
            "Ctrl+é",
            "",
        ] {
            assert_eq!(parse(bad), None, "{bad}");
        }
    }
}
