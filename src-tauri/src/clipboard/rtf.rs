//! Conservative plain-text fallback for RTF-only copies. Never render RTF,
//! resolve fields, or instantiate embedded objects. Copy-back uses the original.
#[derive(Clone, Copy)]
struct Group {
    skip: bool,
    hidden: bool,
    fallback: usize,
}

// RTF's default ANSI encoding. Unicode escapes are UTF-16 code units.
fn ansi(byte: u8) -> u16 {
    const SPECIAL: &[u16; 32] = &[
        0x20ac, 0xfffd, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160,
        0x2039, 0x152, 0xfffd, 0x17d, 0xfffd, 0xfffd, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022,
        0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0xfffd, 0x17e, 0x178,
    ];
    match byte {
        0x80..=0x9f => SPECIAL[usize::from(byte - 0x80)],
        _ => byte.into(),
    }
}

pub(super) fn plain_text(data: &[u8]) -> Option<String> {
    let mut state = Group {
        skip: false,
        hidden: false,
        fallback: 1,
    };
    let mut stack = Vec::new();
    let mut out = Vec::new();
    let mut ignore = 0;
    let mut i = 0;
    while i < data.len() {
        let b = data[i];
        i += 1;
        let unit = match b {
            b'{' => {
                if stack.len() >= 128 {
                    return None;
                }
                stack.push(state);
                ignore = 0;
                continue;
            }
            b'}' => {
                state = stack.pop()?;
                ignore = 0;
                if stack.is_empty() {
                    break;
                }
                continue;
            }
            b'\r' | b'\n' => continue,
            b'\\' => {
                let symbol = *data.get(i)?;
                i += 1;
                match symbol {
                    b'*' => {
                        state.skip = true;
                        continue;
                    }
                    b'\\' | b'{' | b'}' => symbol.into(),
                    b'~' => 0xa0,
                    b'\'' => {
                        let hex = std::str::from_utf8(data.get(i..i + 2)?).ok()?;
                        i += 2;
                        ansi(u8::from_str_radix(hex, 16).ok()?)
                    }
                    b'a'..=b'z' | b'A'..=b'Z' => {
                        let start = i - 1;
                        while data.get(i).is_some_and(u8::is_ascii_alphabetic) {
                            i += 1;
                        }
                        let word = &data[start..i];
                        let number = i;
                        if data.get(i) == Some(&b'-') {
                            i += 1;
                        }
                        while data.get(i).is_some_and(u8::is_ascii_digit) {
                            i += 1;
                        }
                        let arg = if number < i {
                            Some(
                                std::str::from_utf8(&data[number..i])
                                    .ok()?
                                    .parse::<i32>()
                                    .ok()?,
                            )
                        } else {
                            None
                        };
                        if data.get(i) == Some(&b' ') {
                            i += 1;
                        }
                        match word {
                            b"fonttbl" | b"colortbl" | b"stylesheet" | b"info" | b"pict"
                            | b"object" | b"fldinst" | b"filetbl" | b"listtable" | b"header"
                            | b"footer" | b"generator" | b"datastore" | b"themedata"
                            | b"xmlnstbl" => {
                                state.skip = true;
                                continue;
                            }
                            b"bin" => {
                                i = i.checked_add(usize::try_from(arg?).ok()?)?;
                                continue;
                            }
                            b"v" => {
                                state.hidden = arg != Some(0);
                                continue;
                            }
                            b"uc" => {
                                state.fallback = usize::try_from(arg?).ok()?;
                                continue;
                            }
                            b"u" => {
                                if !state.skip && !state.hidden {
                                    out.push(arg? as u16);
                                }
                                ignore = state.fallback;
                                continue;
                            }
                            b"par" | b"line" | b"row" => 10,
                            b"tab" | b"cell" => 9,
                            b"emdash" => 0x2014,
                            b"endash" => 0x2013,
                            b"bullet" => 0x2022,
                            b"lquote" => 0x2018,
                            b"rquote" => 0x2019,
                            b"ldblquote" => 0x201c,
                            b"rdblquote" => 0x201d,
                            _ => continue,
                        }
                    }
                    _ => continue,
                }
            }
            0 => return None,
            _ => ansi(b),
        };
        if ignore > 0 {
            ignore -= 1;
        } else if !state.skip && !state.hidden {
            out.push(unit);
        }
    }
    if !stack.is_empty() {
        return None;
    }
    Some(String::from_utf16_lossy(&out).trim().to_string())
}
