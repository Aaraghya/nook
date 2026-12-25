//! The PC's master volume. Windows doesn't link a media session to its audio
//! session, so a per-player volume would be a guess.
use windows::core::Result;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::{
    CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
};

fn endpoint() -> Result<IAudioEndpointVolume> {
    unsafe {
        // Fails harmlessly when this pool thread already uses COM.
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        devices
            .GetDefaultAudioEndpoint(eRender, eMultimedia)?
            .Activate(CLSCTX_ALL, None)
    }
}

/// 0 to 1. A muted PC reads as 0.
pub fn get() -> Result<f32> {
    let endpoint = endpoint()?;
    unsafe {
        if endpoint.GetMute()?.as_bool() {
            return Ok(0.0);
        }
        endpoint.GetMasterVolumeLevelScalar()
    }
}

pub fn set(level: f32) -> Result<()> {
    let endpoint = endpoint()?;
    unsafe {
        endpoint.SetMasterVolumeLevelScalar(level, std::ptr::null())?;
        endpoint.SetMute(level == 0.0, std::ptr::null())
    }
}
