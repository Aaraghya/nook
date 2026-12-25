//! Windows' built-in text recognition. Runs on this PC; nothing is uploaded.
use windows::Graphics::Imaging::{BitmapAlphaMode, BitmapDecoder, BitmapPixelFormat};
use windows::Media::Ocr::OcrEngine;
use windows::Storage::Streams::{DataWriter, InMemoryRandomAccessStream};

pub fn read(png: &[u8]) -> Result<String, String> {
    let engine = OcrEngine::TryCreateFromUserProfileLanguages().map_err(|_| {
        "Windows has no text recognition for your language. Add it in Windows language settings."
    })?;
    let lines = recognize(&engine, png).map_err(|_| "Couldn’t read this image.".to_string())??;
    if lines.is_empty() {
        return Err("No text found in this image.".into());
    }
    Ok(lines.join("\n"))
}

fn recognize(engine: &OcrEngine, png: &[u8]) -> windows::core::Result<Result<Vec<String>, String>> {
    let stream = InMemoryRandomAccessStream::new()?;
    let writer = DataWriter::CreateDataWriter(&stream)?;
    writer.WriteBytes(png)?;
    writer.StoreAsync()?.join()?;
    writer.DetachStream()?;
    stream.Seek(0)?;
    let decoder = BitmapDecoder::CreateAsync(&stream)?.join()?;
    let limit = OcrEngine::MaxImageDimension()?;
    if decoder.PixelWidth()? > limit || decoder.PixelHeight()? > limit {
        return Ok(Err("This image is too large to read text from.".into()));
    }
    let bitmap = decoder
        .GetSoftwareBitmapConvertedAsync(BitmapPixelFormat::Bgra8, BitmapAlphaMode::Premultiplied)?
        .join()?;
    let mut lines = Vec::new();
    for line in engine.RecognizeAsync(&bitmap)?.join()?.Lines()? {
        lines.push(line.Text()?.to_string());
    }
    Ok(Ok(lines))
}
