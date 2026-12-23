//! Offline smoke test using the same plugin and public key as Nook.
//! No downloads, app setup, installer execution, or restart.
use std::{env, fs, path::PathBuf};
use tauri_plugin_updater::UpdaterExt;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = PathBuf::from(env::args_os().nth(1).expect("missing draft directory"));
    let manifest: serde_json::Value = serde_json::from_slice(&fs::read(dir.join("latest.json"))?)?;
    let version = env!("CARGO_PKG_VERSION");
    assert_eq!(manifest["version"], version);
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)?;
    // A client already on this version should never offer it again.
    assert!(app.updater()?.restore_update(manifest.clone())?.is_none());
    for (platform, suffix) in [
        ("windows-x86_64", "-setup.exe"),
        ("windows-x86_64-msi", "_en-US.msi"),
    ] {
        let name = format!("Nook_{version}_x64{suffix}");
        let mut bytes = fs::read(dir.join(&name))?;
        // Exercise installation candidates for a previous client without
        // changing the running app's comparison policy or accepting a URL.
        let updater = app
            .updater_builder()
            .target(platform)
            .version_comparator(|_, _| true)
            .build()?;
        let update = updater.restore_update(manifest.clone())?.unwrap();
        assert_eq!(
            update.download_url.as_str(),
            format!("https://github.com/Aaraghya/nook/releases/download/v{version}/{name}")
        );
        assert_eq!(
            update.signature,
            fs::read_to_string(dir.join(format!("{name}.sig")))?.trim()
        );
        update.verify(&bytes)?;

        let mut wrong_version = manifest.clone();
        wrong_version["version"] = "999.999.999".into();
        let renamed = updater.restore_update(wrong_version)?.unwrap();
        assert!(matches!(
            renamed.verify(&bytes),
            Err(tauri_plugin_updater::Error::SignedVersionMismatch { .. })
        ));
        bytes[0] ^= 1;
        assert!(update.verify(&bytes).is_err());
        println!("{platform} verified. Modified bytes and false versions rejected.");
    }
    Ok(())
}
