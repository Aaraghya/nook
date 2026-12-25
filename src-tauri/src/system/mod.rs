use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::time::Duration;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, Manager, WebviewWindow, Window, WindowEvent, Wry,
};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt as _, ShortcutState};
use windows::core::w;
use windows::Win32::Foundation::{HWND, RECT};
use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
use windows::Win32::System::Threading::GetCurrentProcessId;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP,
    VIRTUAL_KEY, VK_CONTROL, VK_V,
};
use windows::Win32::UI::WindowsAndMessaging::{
    GetForegroundWindow, GetWindowThreadProcessId, IsWindow, SetForegroundWindow,
    SystemParametersInfoW, SPIF_UPDATEINIFILE, SPI_GETWORKAREA,
};

const MAIN_WINDOW: &str = "main";
const TASKBAR_MARGIN: i32 = 12;
/// Time the frontend gets to animate shut before the window hides.
const CLOSE_MS: u64 = 180;

static CLOSING: AtomicBool = AtomicBool::new(false);
/// The window in front when the shortcut opened Nook, where a paste goes.
static PASTE_TARGET: AtomicIsize = AtomicIsize::new(0);

struct CaptureToggle(MenuItem<Wry>);

pub(crate) fn show_capture_state(app: &AppHandle, paused: bool) {
    if let Some(item) = app.try_state::<CaptureToggle>() {
        let _ = item.0.set_text(if paused {
            "Capture paused - Resume"
        } else {
            "Pause clipboard capture"
        });
    }
    if let Some(tray) = app.tray_by_id("nook-tray") {
        let _ = tray.set_tooltip(Some(if paused {
            "Nook - Clipboard capture paused"
        } else {
            "Nook"
        }));
    }
}

struct AutostartToggle(CheckMenuItem<Wry>);

pub fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    build_tray(app.handle())?;
    show_capture_state(
        app.handle(),
        crate::clipboard::capture::capture_status(app.handle().clone()).paused,
    );
    ensure_watcher();
    if let Err(error) = register_shortcut(app.handle(), &crate::shortcut::load()) {
        // Usual when the watcher started Nook: it still holds the shortcut.
        eprintln!("global shortcut registration failed: {error}");
    }
    name_notifications();
    dock_main_window(app.handle());
    Ok(())
}

pub(crate) fn ensure_watcher() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let mut command = std::process::Command::new(&exe);
    command.arg("--watcher");
    #[cfg(not(debug_assertions))]
    {
        use std::process::Stdio;
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
    }
    match command.spawn() {
        Ok(child) => eprintln!("ensure_watcher: spawned watcher pid {}", child.id()),
        Err(error) => eprintln!("ensure_watcher: spawn failed: {error}"),
    }
    let command_line: Vec<u16> = format!("\"{}\" --watcher", exe.display())
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    unsafe {
        let result = RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"),
            w!("NookHotkeyWatcher"),
            REG_SZ.0,
            Some(command_line.as_ptr() as *const core::ffi::c_void),
            (command_line.len() * 2) as u32,
        );
        if result.is_err() {
            eprintln!("ensure_watcher: registry write failed");
        }
    }
}

fn dock_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    if let Some(position) = taskbar_anchor_position(&window) {
        let _ = window.set_position(position);
    }
    let _ = window.show();
}

fn taskbar_anchor_position(window: &WebviewWindow) -> Option<LogicalPosition<f64>> {
    let mut work_area = RECT::default();
    let result = unsafe {
        SystemParametersInfoW(
            SPI_GETWORKAREA,
            0,
            Some(&mut work_area as *mut RECT as *mut core::ffi::c_void),
            SPIF_UPDATEINIFILE,
        )
    };
    if result.is_err() {
        return None;
    }
    let scale = window.scale_factor().ok().unwrap_or(1.0);
    let size = window.outer_size().ok()?;
    let x = (work_area.right - size.width as i32 - TASKBAR_MARGIN).max(0) as f64 / scale;
    let y = (work_area.bottom - size.height as i32 - TASKBAR_MARGIN).max(0) as f64 / scale;
    Some(LogicalPosition::new(x, y))
}

pub fn handle_window_event(window: &Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        api.prevent_close();
        hide_main(window.app_handle(), false);
    }
}

fn is_ours(window: HWND) -> bool {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(window, Some(&mut pid)) };
    pid == unsafe { GetCurrentProcessId() }
}

fn send_paste() {
    let key = |key: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: key,
                dwFlags: flags,
                ..Default::default()
            },
        },
    };
    let down = KEYBD_EVENT_FLAGS(0);
    let inputs = [
        key(VK_CONTROL, down),
        key(VK_V, down),
        key(VK_V, KEYEVENTF_KEYUP),
        key(VK_CONTROL, KEYEVENTF_KEYUP),
    ];
    unsafe { SendInput(&inputs, std::mem::size_of::<INPUT>() as i32) };
}

/// Lets the frontend animate shut, then hides, unless it was reopened
/// meanwhile. With `paste`, also returns to the previous app and presses Ctrl+V.
pub fn hide_main(app: &AppHandle, paste: bool) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    if CLOSING.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = window.emit("window:open", false);
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(CLOSE_MS));
        if !CLOSING.swap(false, Ordering::SeqCst) {
            return;
        }
        let target = HWND(PASTE_TARGET.load(Ordering::SeqCst) as _);
        // Windows only lets the app in front hand focus over, so do it before
        // hiding. Without a target it picks the next window itself.
        if paste && unsafe { IsWindow(Some(target)) }.as_bool() {
            let _ = unsafe { SetForegroundWindow(target) };
        }
        let _ = window.hide();
        if paste {
            std::thread::sleep(Duration::from_millis(60));
            let front = unsafe { GetForegroundWindow() };
            if !front.is_invalid() && !is_ours(front) {
                send_paste();
            }
        }
    });
}

pub fn show_main(app: &AppHandle) {
    CLOSING.store(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit("window:open", true);
    }
}

/// Toggle from the keyboard, so the app in front is where a paste should go.
pub fn toggle_from_shortcut(app: &AppHandle) {
    let front = unsafe { GetForegroundWindow() };
    if !front.is_invalid() && !is_ours(front) {
        PASTE_TARGET.store(front.0 as isize, Ordering::SeqCst);
    }
    toggle_main(app);
}

fn toggle_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let visible =
            window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);
        if visible && !CLOSING.load(Ordering::SeqCst) {
            hide_main(app, false);
        } else {
            show_main(app);
        }
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle = MenuItem::with_id(app, "toggle", "Open Nook", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "Launch at Startup",
        true,
        app.autolaunch().is_enabled().unwrap_or(false),
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let capture = MenuItem::with_id(
        app,
        "capture",
        "Pause clipboard capture",
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&toggle, &capture, &autostart, &separator, &quit])?;

    app.manage(CaptureToggle(capture));
    app.manage(AutostartToggle(autostart));

    let mut builder = TrayIconBuilder::with_id("nook-tray")
        .tooltip("Nook")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => show_main(app),
            "capture" => crate::clipboard::capture::toggle_from_system(app),
            "autostart" => toggle_autostart(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                // The taskbar is in front now, which is no place to paste.
                PASTE_TARGET.store(0, Ordering::SeqCst);
                toggle_main(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

pub fn register_shortcut(
    app: &AppHandle,
    shortcut: &str,
) -> Result<(), tauri_plugin_global_shortcut::Error> {
    app.global_shortcut()
        .on_shortcut(shortcut, |app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                toggle_from_shortcut(app);
            }
        })
}

/// Windows drops notifications from an unregistered app ID. The installer
/// registers it, but the portable build has to do it itself.
fn name_notifications() {
    let name: Vec<u16> = "Nook\0".encode_utf16().collect();
    let result = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            w!("Software\\Classes\\AppUserModelId\\com.pocket.desktop"),
            w!("DisplayName"),
            REG_SZ.0,
            Some(name.as_ptr() as *const core::ffi::c_void),
            (name.len() * 2) as u32,
        )
    };
    if result.is_err() {
        eprintln!("notification name registration failed");
    }
}

fn toggle_autostart(app: &AppHandle) {
    let manager = app.autolaunch();
    let enabled = manager.is_enabled().unwrap_or(false);
    let result = if enabled {
        manager.disable()
    } else {
        manager.enable()
    };
    if let Err(error) = result {
        eprintln!("autostart toggle failed: {error}");
    }
    if let Some(item) = app.try_state::<AutostartToggle>() {
        let _ = item.0.set_checked(manager.is_enabled().unwrap_or(false));
    }
}
