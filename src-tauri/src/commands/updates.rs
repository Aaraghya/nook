use serde::Serialize;
use std::{sync::Mutex, time::Duration};
use tauri::{ipc::Channel, utils::platform::bundle_type, AppHandle, State};
use tauri_plugin_updater::{Error, Update, UpdaterExt};

// Keep the verified source and signature on the native side. The webview can
// accept an offer by version, but cannot supply an installer or an endpoint.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Offer {
    version: String,
    portable: bool,
}

#[derive(Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub enum Progress {
    Downloading { received: u64, total: Option<u64> },
    Verifying,
    Installing,
}

fn valid_asset(version: &str, url: &str, msi: bool) -> bool {
    let suffix = if msi { "_en-US.msi" } else { "-setup.exe" };
    url == format!(
        "https://github.com/Aaraghya/nook/releases/download/v{version}/Nook_{version}_x64{suffix}"
    )
}

#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<Offer>, &'static str> {
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(20))
        .configure_client(|client| client.https_only(true))
        .version_comparator(|current, remote| {
            remote.version.pre.is_empty() && remote.version > current
        })
        .build()
        .map_err(|_| "Update configuration is unavailable.")?;
    let update = updater
        .check()
        .await
        .map_err(|_| "Couldn’t check GitHub for updates. Check your connection and try again.")?;
    let mut slot = pending.0.lock().map_err(|_| "Please reopen Nook.")?;
    *slot = None;
    let Some(mut update) = update else {
        return Ok(None);
    };
    let bundle = bundle_type();
    let msi = matches!(bundle, Some(tauri::utils::config::BundleType::Msi));
    if !valid_asset(&update.version, update.download_url.as_str(), msi)
        || update.signature.trim().is_empty()
    {
        return Err("Unexpected update source or missing signature. Nothing was installed.");
    }
    update.timeout = Some(Duration::from_secs(180));
    let offer = Offer {
        version: update.version.clone(),
        portable: bundle.is_none(),
    };
    *slot = Some(update);
    Ok(Some(offer))
}

#[tauri::command]
pub async fn install_update(
    pending: State<'_, PendingUpdate>,
    version: String,
    progress: Channel<Progress>,
) -> Result<(), &'static str> {
    // Consume the exact offer once. Never hold the lock across a download.
    let update = pending
        .0
        .lock()
        .map_err(|_| "Please reopen Nook.")?
        .take()
        .filter(|update| update.version == version)
        .ok_or("This update is no longer available. Check again.")?;
    let mut received = 0;
    let mut reported = 0;
    let bytes = update
        .download(
            |chunk, total| {
                received += chunk as u64;
                if received - reported >= 64 * 1024 || Some(received) == total {
                    let _ = progress.send(Progress::Downloading { received, total });
                    reported = received;
                }
            },
            || {
                let _ = progress.send(Progress::Verifying);
            },
        )
        .await
        .map_err(|e| match e {
            Error::Minisign(_)
            | Error::Base64(_)
            | Error::SignatureUtf8(_)
            | Error::SignedVersionMismatch { .. }
            | Error::MissingSignedVersion => "Update verification failed. Nothing was installed.",
            _ => "Download failed. Check your connection and try again.",
        })?;

    // The Windows installer takes over and relaunches Nook on success.
    let _ = progress.send(Progress::Installing);
    crate::watcher::stop_for_update();
    update.install(bytes).map_err(|_| {
        crate::system::ensure_watcher();
        "Couldn’t start the installer. Please reopen Nook and try again."
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_correct_github_release_and_installer_are_accepted() {
        let exe =
            "https://github.com/Aaraghya/nook/releases/download/v0.5.0/Nook_0.5.0_x64-setup.exe";
        assert!(valid_asset("0.5.0", exe, false));
        assert!(valid_asset(
            "0.5.0",
            &exe.replace("-setup.exe", "_en-US.msi"),
            true
        ));
        assert!(!valid_asset("0.5.0", exe, true));
        assert!(!valid_asset("0.6.0", exe, false));
        for bad in [
            "http:",
            "https://other.example/",
            "https://github.com/other/",
        ] {
            assert!(!valid_asset("0.5.0", &exe.replace("https:", bad), false));
        }
    }
}
