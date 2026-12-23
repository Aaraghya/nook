fn main() {
    tauri_build::build();

    // Tauri links its Windows resources only to binaries. The offline updater
    // verifier is a Cargo example and also needs the Common Controls v6 manifest.
    if std::env::var_os("CARGO_CFG_WINDOWS").is_some() {
        let file = match std::env::var("CARGO_CFG_TARGET_ENV").as_deref() {
            Ok("msvc") => "resource.lib",
            _ => "libresource.a",
        };
        let resource = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join(file);
        println!("cargo:rustc-link-arg-examples={}", resource.display());
    }
}
