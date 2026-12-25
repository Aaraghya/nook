//! Sample window identity on the existing clipboard poll. Only read a caption
//! for an image, never while browsing through unrelated windows.
use super::win32;
use std::time::{Duration, Instant};
use windows::Win32::{
    Foundation::HWND,
    System::Threading::GetCurrentProcessId,
    UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId},
};

const SNIP: &str = "Snipping Tool";

#[derive(Clone, Copy, PartialEq, Eq)]
struct Window(HWND, u32);

impl Window {
    fn caption(self) -> Option<String> {
        let mut buf = [0u16; 256];
        let mut pid = 0;
        unsafe {
            GetWindowThreadProcessId(self.0, Some(&mut pid));
            if pid != self.1 || pid == 0 || pid == GetCurrentProcessId() {
                return None;
            }
            let n = GetWindowTextW(self.0, &mut buf);
            (n > 0).then(|| String::from_utf16_lossy(&buf[..n as usize]))
        }
    }
}

#[derive(Default)]
pub(super) struct Focus {
    active: Option<Window>,
    snipping: bool,
    before_snip: Option<(Window, Instant)>,
}

impl Focus {
    pub fn observe(&mut self) {
        let now = Instant::now();
        if self
            .before_snip
            .is_some_and(|(_, at)| now.duration_since(at) >= Duration::from_secs(60))
        {
            self.before_snip = None;
        }
        let mut pid = 0;
        let hwnd = unsafe { GetForegroundWindow() };
        if hwnd.is_invalid() {
            return; // A focus transition may briefly have no foreground window.
        }
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        let window = Window(hwnd, pid);
        if self.active != Some(window) {
            self.transition(window, win32::source(pid).as_deref() == Some(SNIP), now);
        }
    }

    fn transition(&mut self, window: Window, snipping: bool, now: Instant) {
        if snipping && !self.snipping {
            self.before_snip = self.active.map(|w| (w, now));
        } else if !snipping && !self.snipping {
            self.before_snip = None;
        }
        self.active = Some(window);
        self.snipping = snipping;
    }

    pub fn label(&mut self, owner: u32) -> (Option<String>, Option<String>) {
        let app = win32::source(owner);
        let label = self.resolve(owner, app.clone(), Instant::now(), Window::caption);
        (label, app)
    }

    fn resolve(
        &mut self,
        owner: u32,
        app: Option<String>,
        now: Instant,
        caption: impl FnOnce(Window) -> Option<String>,
    ) -> Option<String> {
        let previous = self.before_snip.take();
        let candidate = if app.as_deref() == Some(SNIP) {
            // Allow for the overlay closing before the clipboard poll.
            previous
                .filter(|(_, at)| now.duration_since(*at) < Duration::from_secs(60))
                .map(|(w, _)| w)
        } else {
            self.active.filter(|w| owner != 0 && w.1 == owner)
        };
        candidate
            .and_then(caption)
            .and_then(|title| {
                let title = title.trim();
                let title = [
                    " - Google Chrome",
                    " - Microsoft Edge",
                    " — Mozilla Firefox",
                ]
                .iter()
                .find_map(|suffix| title.strip_suffix(suffix))
                .unwrap_or(title)
                .trim();
                (!title.is_empty() && title != SNIP).then(|| title.chars().take(120).collect())
            })
            .or(app)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn window(id: u32) -> Window {
        Window(HWND(id as usize as _), id)
    }

    #[test]
    fn direct_copy_reads_only_the_foreground_owner() {
        let mut focus = Focus::default();
        let now = Instant::now();
        focus.transition(window(1), false, now);
        assert_eq!(
            focus
                .resolve(1, Some("Chrome".into()), now, |_| Some(
                    "Pinterest - Google Chrome".into()
                ))
                .as_deref(),
            Some("Pinterest")
        );
        assert_eq!(
            focus
                .resolve(2, Some("Paint".into()), now, |_| panic!())
                .as_deref(),
            Some("Paint")
        );
    }

    #[test]
    fn snip_uses_previous_window_once_even_after_overlay_closes() {
        let mut focus = Focus::default();
        let now = Instant::now();
        focus.transition(window(1), false, now);
        focus.transition(window(2), true, now);
        focus.transition(window(3), true, now);
        focus.transition(window(4), false, now);
        assert_eq!(
            focus
                .resolve(2, Some(SNIP.into()), now, |w| {
                    assert!(w == window(1));
                    Some("ChatGPT".into())
                })
                .as_deref(),
            Some("ChatGPT")
        );
        assert_eq!(
            focus
                .resolve(2, Some(SNIP.into()), now, |_| panic!())
                .as_deref(),
            Some(SNIP)
        );
    }

    #[test]
    fn missing_blank_and_expired_titles_fall_back() {
        let mut focus = Focus::default();
        let now = Instant::now();
        focus.transition(window(1), false, now);
        for value in [None, Some("  ".into())] {
            assert_eq!(
                focus
                    .resolve(1, Some("Paint".into()), now, |_| value)
                    .as_deref(),
                Some("Paint")
            );
        }
        focus.transition(window(2), true, now);
        assert_eq!(
            focus
                .resolve(
                    2,
                    Some(SNIP.into()),
                    now + Duration::from_secs(61),
                    |_| panic!()
                )
                .as_deref(),
            Some(SNIP)
        );
    }
}
