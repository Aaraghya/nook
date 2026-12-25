use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackMetadata {
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub artwork_url: Option<String>,
    pub duration_seconds: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrackUpdate {
    pub track: Option<TrackMetadata>,
    pub is_playing: bool,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressUpdate {
    pub position_seconds: Option<f64>,
    pub duration_seconds: Option<f64>,
    pub is_playing: bool,
    pub can_seek: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackSnapshot {
    pub track: Option<TrackMetadata>,
    pub is_playing: bool,
    pub position_seconds: Option<f64>,
    pub can_seek: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct Player {
    pub id: String,
    pub name: String,
    pub active: bool,
}

/// A readable name from an app ID such as `SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify`.
pub(super) fn player_name(id: &str) -> String {
    let (package, app) = id.rsplit_once('!').unwrap_or(("", id));
    let name = if app == "App" {
        let package = package.split('_').next().unwrap_or(package);
        package.rsplit('.').next().unwrap_or(package)
    } else {
        app
    };
    let name = name.rsplit(['\\', '/']).next().unwrap_or(name);
    let name = name.strip_suffix(".exe").unwrap_or(name);
    match name.to_ascii_lowercase().as_str() {
        "308046b0af4a39cb" | "firefox" => "Firefox".into(),
        "msedge" => "Microsoft Edge".into(),
        "chrome" => "Chrome".into(),
        "zunemusic" | "microsoft.zunemusic" => "Media Player".into(),
        _ => name.chars().take(40).collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::player_name;

    #[test]
    fn player_names_are_readable() {
        for (id, name) in [
            ("Spotify.exe", "Spotify"),
            ("SpotifyAB.SpotifyMusic_zpdnekdrzrea0!Spotify", "Spotify"),
            (
                "Microsoft.ZuneMusic_8wekyb3d8bbwe!Microsoft.ZuneMusic",
                "Media Player",
            ),
            ("AppleInc.AppleMusicWin_nzyj5cx40ttqa!App", "AppleMusicWin"),
            ("MSEdge", "Microsoft Edge"),
            ("308046B0AF4A39CB", "Firefox"),
        ] {
            assert_eq!(player_name(id), name);
        }
    }
}
