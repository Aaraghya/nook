use super::{
    images::Format,
    pixels::{Pixels, MAX_DIB, MAX_PNG},
};
use std::{path::Path, sync::LazyLock};
use windows::core::{w, PWSTR};
use windows::Win32::{
    Foundation::{CloseHandle, GlobalFree, HANDLE, HGLOBAL, HWND},
    System::{
        DataExchange::{
            CloseClipboard, EmptyClipboard, GetClipboardData, GetClipboardOwner,
            IsClipboardFormatAvailable, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
        },
        Memory::{GlobalAlloc, GlobalLock, GlobalSize, GlobalUnlock, GMEM_MOVEABLE, GMEM_ZEROINIT},
        Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
    },
    UI::WindowsAndMessaging::GetWindowThreadProcessId,
};

const CF_DIB: u32 = 8;
const CF_DIBV5: u32 = 17;
static PNG: LazyLock<u32> = LazyLock::new(|| unsafe { RegisterClipboardFormatW(w!("PNG")) });
static EXCLUDE: LazyLock<u32> = LazyLock::new(|| unsafe {
    RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing"))
});
static ALLOW_HISTORY: LazyLock<u32> =
    LazyLock::new(|| unsafe { RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory")) });

fn available(format: u32) -> bool {
    format != 0 && unsafe { IsClipboardFormatAvailable(format) }.is_ok()
}

pub(super) fn read_bytes(format: u32, limit: usize) -> Option<Vec<u8>> {
    if !available(format) {
        return None;
    }
    let mem = HGLOBAL(unsafe { GetClipboardData(format) }.ok()?.0);
    block_bytes(mem, limit)
}

fn block_bytes(mem: HGLOBAL, limit: usize) -> Option<Vec<u8>> {
    unsafe {
        let len = GlobalSize(mem);
        if len == 0 || len > limit {
            return None;
        }
        let ptr = GlobalLock(mem);
        if ptr.is_null() {
            return None;
        }
        let data = std::slice::from_raw_parts(ptr.cast::<u8>(), len).to_vec();
        let _ = GlobalUnlock(mem);
        Some(data)
    }
}

fn should_capture(owner: u32, current: u32, excluded: bool, history_allowed: bool) -> bool {
    owner != current && !excluded && history_allowed
}

pub(super) fn capture_owner(current: u32) -> Option<u32> {
    let mut pid = 0;
    unsafe {
        if let Ok(hwnd) = GetClipboardOwner() {
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
        }
    }
    let allowed = !available(*ALLOW_HISTORY)
        || read_bytes(*ALLOW_HISTORY, 64).is_some_and(|b| b.starts_with(&1u32.to_le_bytes()));
    should_capture(pid, current, available(*EXCLUDE), allowed).then_some(pid)
}

// Called only while the monitor holds OpenClipboard. Windows synthesizes
// packed DIB data for native CF_BITMAP copies.
pub(super) fn read_image(pid: u32) -> Option<(Format, Vec<u8>, u32)> {
    if let Some(data) = read_bytes(*PNG, MAX_PNG) {
        if data.starts_with(b"\x89PNG\r\n\x1a\n") {
            return Some((Format::Png, data, pid));
        }
    }
    let dib = read_bytes(CF_DIBV5, MAX_DIB).or_else(|| read_bytes(CF_DIB, MAX_DIB))?;
    Some((Format::Dib, dib, pid))
}

// Resolve the application name without retaining its path.
pub(super) fn source(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_FORMAT(0),
            PWSTR(buf.as_mut_ptr()),
            &mut len,
        );
        let _ = CloseHandle(process);
        result.ok()?;
    }
    let path = String::from_utf16_lossy(&buf[..len as usize]);
    let stem = Path::new(&path).file_stem()?.to_str()?;
    Some(match stem.to_ascii_lowercase().as_str() {
        "snippingtool" | "screenclippinghost" | "screensketch" => "Snipping Tool".into(),
        "mspaint" => "Paint".into(),
        "msedge" => "Microsoft Edge".into(),
        "chrome" => "Chrome".into(),
        "firefox" => "Firefox".into(),
        _ => stem.chars().take(64).collect(),
    })
}

// Windows takes ownership only on successful SetClipboardData.
pub(super) struct Block {
    handle: HGLOBAL,
}
impl Drop for Block {
    fn drop(&mut self) {
        unsafe {
            let _ = GlobalFree(Some(self.handle));
        }
    }
}
impl Block {
    pub(super) fn new(data: &[u8]) -> windows::core::Result<Self> {
        unsafe {
            let block = Self {
                handle: GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, data.len())?,
            };
            let ptr = GlobalLock(block.handle);
            if ptr.is_null() {
                return Err(windows::core::Error::from_thread());
            }
            std::ptr::copy_nonoverlapping(data.as_ptr(), ptr.cast::<u8>(), data.len());
            let _ = GlobalUnlock(block.handle);
            Ok(block)
        }
    }
    pub(super) fn publish(self, format: u32) -> windows::core::Result<()> {
        unsafe {
            SetClipboardData(format, Some(HANDLE(self.handle.0)))?;
        }
        std::mem::forget(self);
        Ok(())
    }
}

pub fn write(owner: HWND, png: Vec<u8>) -> Result<(), String> {
    let pixels = Pixels::from_png(&png).ok_or("This image could not be read.")?;
    let original = Block::new(&png).map_err(|e| e.to_string())?;
    drop(png);
    let dib = pixels.dib_v5();
    drop(pixels);
    let bitmap = Block::new(&dib).map_err(|e| e.to_string())?;
    drop(dib);
    // Prepare both formats before replacing anything. The Nook window owns
    // this copy so the monitor skips it, even if the clip is then deleted.
    unsafe { OpenClipboard(Some(owner)) }.map_err(|_| "Clipboard is busy. Try again.")?;
    let result = unsafe { EmptyClipboard() }.and_then(|_| {
        if *PNG != 0 {
            original.publish(*PNG)?;
        }
        bitmap.publish(CF_DIBV5)
    });
    let closed = unsafe { CloseClipboard() };
    result
        .and(closed)
        .map_err(|_| "Could not copy this image.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::System::Threading::GetCurrentProcessId;

    fn read_open_for(pid: u32) -> Option<(Format, Vec<u8>, u32)> {
        read_image(capture_owner(pid)?)
    }

    #[test]
    fn windows_memory_blocks_preserve_pixels_and_enforce_read_limits() {
        let pixels = Pixels {
            width: 2,
            height: 1,
            rgba: vec![255, 1, 2, 255, 4, 5, 6, 128],
        };
        let png = pixels.png().unwrap();
        let original = Block::new(&png).unwrap();
        assert!(block_bytes(original.handle, png.len() - 1).is_none());
        let stored = block_bytes(original.handle, MAX_PNG).unwrap();
        assert!(stored.starts_with(&png));
        assert_eq!(Pixels::from_png(&stored).unwrap().rgba, pixels.rgba);
        let bitmap = Block::new(&pixels.dib_v5()).unwrap();
        let packed = block_bytes(bitmap.handle, MAX_DIB).unwrap();
        assert_eq!(Pixels::from_dib(&packed).unwrap().rgba, pixels.rgba);
        assert!(source(unsafe { GetCurrentProcessId() }).is_some());
    }

    // An external Windows application must first copy the exact 2x2 RGB
    // fixture. Never replace unrelated clipboard data on an ordinary run.
    #[test]
    #[ignore = "requires an explicit live Windows clipboard fixture"]
    fn live_image_clipboard() {
        use super::super::{images, read_clipboard};
        use windows::Win32::System::DataExchange::GetClipboardSequenceNumber;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE,
        };
        assert_eq!(
            std::env::var("NOOK_TEST_CLIPBOARD").as_deref(),
            Ok("image-fixture")
        );
        let sequence = unsafe { GetClipboardSequenceNumber() };
        let (format, bytes, _) = read_clipboard(true).unwrap().image.unwrap();
        let capture = images::Capture::prepare(format, bytes).unwrap();
        let mut db = rusqlite::Connection::open_in_memory().unwrap();
        crate::storage::init_schema(&db).unwrap();
        assert!(capture.save(&mut db, None, None, 1).unwrap());
        let png = images::original(&db, 1).unwrap();
        let pixels = Pixels::from_png(&png).unwrap();
        assert!((pixels.width, pixels.height) == (2, 2));
        assert!(
            pixels.rgba == [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]
        );
        unsafe {
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!("NookImageTest"),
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
            .unwrap();
            assert_eq!(sequence, GetClipboardSequenceNumber());
            write(hwnd, png.clone()).unwrap();
            assert!(read_clipboard(true).unwrap().image.is_none());
            OpenClipboard(Some(hwnd)).unwrap();
            let original = read_bytes(*PNG, MAX_PNG);
            let dib = read_bytes(CF_DIBV5, MAX_DIB);
            CloseClipboard().unwrap();
            DestroyWindow(hwnd).unwrap();
            assert!(original.unwrap().starts_with(&png));
            assert_eq!(Pixels::from_dib(&dib.unwrap()).unwrap().rgba, pixels.rgba);
        }
    }

    // Run this test alone in a fresh test process. A new noninteractive
    // window station owns its own clipboard. Never fall back to the user's.
    #[test]
    #[ignore = "requires a fresh Windows test process and a private window station"]
    fn private_windows_clipboard() {
        use std::ptr::null;
        use windows::Win32::UI::WindowsAndMessaging::{
            CreateWindowExW, DestroyWindow, HWND_MESSAGE, WINDOW_EX_STYLE, WINDOW_STYLE,
        };
        #[link(name = "user32")]
        extern "system" {
            fn CreateWindowStationW(
                name: *const u16,
                flags: u32,
                access: u32,
                attributes: *const (),
            ) -> isize;
            fn SetProcessWindowStation(station: isize) -> i32;
            fn CreateDesktopW(
                name: *const u16,
                device: *const u16,
                mode: *const (),
                flags: u32,
                access: u32,
                attributes: *const (),
            ) -> isize;
            fn SetThreadDesktop(desktop: isize) -> i32;
        }
        unsafe {
            let name: Vec<u16> = format!("NookClipboardTest-{}\0", std::process::id())
                .encode_utf16()
                .collect();
            let station = CreateWindowStationW(name.as_ptr(), 1, 0x37f, null()); // CWF_CREATE_ONLY
            assert_ne!(station, 0, "{}", std::io::Error::last_os_error());
            assert_ne!(SetProcessWindowStation(station), 0);
            let desktop = CreateDesktopW(w!("NookTest").as_ptr(), null(), null(), 0, 0x1ff, null());
            assert_ne!(desktop, 0);
            assert_ne!(SetThreadDesktop(desktop), 0);
            let hwnd = CreateWindowExW(
                WINDOW_EX_STYLE::default(),
                w!("STATIC"),
                w!("NookTest"),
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
            .unwrap();
            let pixels = Pixels {
                width: 2,
                height: 1,
                rgba: vec![255, 1, 2, 255, 4, 5, 6, 128],
            };
            let png = pixels.png().unwrap();
            write(hwnd, png.clone()).unwrap();
            OpenClipboard(Some(hwnd)).unwrap();
            assert!(read_open_for(GetCurrentProcessId()).is_none());
            let (format, bytes, pid) = read_open_for(0).unwrap();
            assert!(matches!(format, Format::Png));
            assert!(bytes.starts_with(&png));
            assert_eq!(pid, GetCurrentProcessId());
            assert!(source(pid).is_some());
            assert_eq!(
                Pixels::from_dib(&read_bytes(CF_DIBV5, MAX_DIB).unwrap())
                    .unwrap()
                    .rgba,
                pixels.rgba
            );
            assert!(available(CF_DIB));
            EmptyClipboard().unwrap();
            Block::new(&pixels.dib_v5())
                .unwrap()
                .publish(CF_DIBV5)
                .unwrap();
            let (format, bytes, _) = read_open_for(0).unwrap();
            assert!(matches!(format, Format::Dib));
            assert_eq!(Pixels::from_dib(&bytes).unwrap().rgba, pixels.rgba);
            Block::new(&0u32.to_le_bytes())
                .unwrap()
                .publish(*ALLOW_HISTORY)
                .unwrap();
            assert!(read_open_for(0).is_none());
            CloseClipboard().unwrap();
            DestroyWindow(hwnd).unwrap();
        }
    }
    #[test]
    fn own_copies_and_private_images_are_skipped() {
        assert!(should_capture(7, 8, false, true));
        assert!(should_capture(0, 8, false, true));
        assert!(!should_capture(8, 8, false, true));
        assert!(!should_capture(7, 8, true, true));
        assert!(!should_capture(7, 8, false, false));
    }
}
