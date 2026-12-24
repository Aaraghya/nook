//! Bounded conversion between Windows packed bitmaps and lossless PNG.
use std::io::Cursor;

pub(super) const MAX_PNG: usize = 16 * 1024 * 1024;
const MAX_PIXELS: usize = 12_000_000;
pub(super) const MAX_DIB: usize = MAX_PIXELS * 4 + 64 * 1024;
const MAX_SIDE: usize = 16_384;
const MASKS: [u32; 4] = [0xff0000, 0xff00, 0xff, 0xff000000];

pub(super) struct Pixels {
    pub width: usize,
    pub height: usize,
    pub rgba: Vec<u8>,
}

fn valid(w: usize, h: usize) -> bool {
    (1..=MAX_SIDE).contains(&w) && (1..=MAX_SIDE).contains(&h) && w * h <= MAX_PIXELS
}

impl Pixels {
    pub fn from_png(data: &[u8]) -> Option<Self> {
        if data.len() > MAX_PNG {
            return None;
        }
        let mut decoder = png::Decoder::new(Cursor::new(data));
        decoder.set_limits(png::Limits { bytes: MAX_DIB });
        decoder.set_ignore_text_chunk(true);
        decoder.set_ignore_iccp_chunk(true);
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        let info = decoder.read_header_info().ok()?;
        let (width, height) = (info.width as usize, info.height as usize);
        if !valid(width, height) {
            return None;
        }
        let mut reader = decoder.read_info().ok()?;
        if reader.info().animation_control.is_some() {
            return None;
        }
        let size = reader.output_buffer_size()?;
        if size > width * height * 4 {
            return None;
        }
        let mut buf = vec![0; size];
        let frame = reader.next_frame(&mut buf).ok()?;
        reader.finish().ok()?;
        let rgba = match frame.color_type {
            png::ColorType::Rgba => buf,
            png::ColorType::Rgb => buf
                .chunks_exact(3)
                .flat_map(|p| [p[0], p[1], p[2], 255])
                .collect(),
            png::ColorType::Grayscale => buf.into_iter().flat_map(|v| [v, v, v, 255]).collect(),
            png::ColorType::GrayscaleAlpha => buf
                .chunks_exact(2)
                .flat_map(|p| [p[0], p[0], p[0], p[1]])
                .collect(),
            _ => return None,
        };
        (rgba.len() == width * height * 4).then_some(Self {
            width,
            height,
            rgba,
        })
    }

    pub fn png(&self) -> Option<Vec<u8>> {
        let mut bytes = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut bytes, self.width as u32, self.height as u32);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            encoder.set_compression(png::Compression::Fast);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(&self.rgba).ok()?;
            writer.finish().ok()?;
        }
        (bytes.len() <= MAX_PNG).then_some(bytes)
    }

    pub fn thumbnail(&self) -> Option<Vec<u8>> {
        let longest = self.width.max(self.height).max(144);
        let width = (self.width * 144 / longest).max(1);
        let height = (self.height * 144 / longest).max(1);
        let mut rgba = Vec::with_capacity(width * height * 4);
        for y in 0..height {
            let row = (2 * y + 1) * self.height / (2 * height);
            for x in 0..width {
                let col = (2 * x + 1) * self.width / (2 * width);
                let i = (row * self.width + col) * 4;
                rgba.extend_from_slice(&self.rgba[i..i + 4]);
            }
        }
        Self {
            width,
            height,
            rgba,
        }
        .png()
    }

    pub fn from_dib(data: &[u8]) -> Option<Self> {
        if data.len() > MAX_DIB {
            return None;
        }
        let field = |at: usize| Some(u32::from_le_bytes(data.get(at..at + 4)?.try_into().ok()?));
        let header = field(0)? as usize;
        if !matches!(header, 40 | 52 | 56 | 108 | 124) || header > data.len() {
            return None;
        }
        let width = field(4)? as usize;
        let signed_height = field(8)? as i32;
        let height = signed_height.unsigned_abs() as usize;
        let planes_bits = field(12)?;
        let bits = planes_bits >> 16;
        let compression = field(16)?;
        if !valid(width, height)
            || planes_bits & 0xffff != 1
            || !matches!(bits, 24 | 32)
            || !matches!(compression, 0 | 3)
        {
            return None;
        }
        let mut offset = header;
        if compression == 3 {
            for (i, mask) in MASKS[..3].iter().enumerate() {
                if field(40 + i * 4)? != *mask {
                    return None;
                }
            }
            if header == 40 {
                offset += 12;
            }
        }
        let alpha = bits == 32 && header >= 56 && field(52)? == MASKS[3];
        // A packed V5 bitmap may include an embedded or linked color profile.
        // Never follow a linked filename or mistake profile bytes for pixels.
        if header == 124 && field(116)? != 0 {
            return None;
        }
        offset = offset.checked_add((field(32)? as usize).checked_mul(4)?)?;
        let bpp = bits as usize / 8;
        let stride = (width * bpp + 3) & !3;
        // When synthesizing DIBV5 from a 40-byte BI_BITFIELDS DIB, Windows
        // can retain the original three masks after the expanded V5 header.
        // Require both the exact extra length and matching masks so real
        // red/green/blue pixels in a normal bitmap are never skipped.
        if header == 124
            && compression == 3
            && offset == header
            && data.len() == header + 12 + stride * height
            && data[header..header + 12] == data[40..52]
        {
            offset += 12;
        }
        let rows = data.get(offset..)?.get(..stride * height)?;
        let mut rgba = Vec::with_capacity(width * height * 4);
        for y in 0..height {
            let row = if signed_height < 0 { y } else { height - 1 - y };
            let start = row * stride;
            for px in rows[start..start + width * bpp].chunks_exact(bpp) {
                rgba.extend_from_slice(&[px[2], px[1], px[0], if alpha { px[3] } else { 255 }]);
            }
        }
        Some(Self {
            width,
            height,
            rgba,
        })
    }

    // CF_DIBV5, bottom-up BGRA with explicit alpha and sRGB masks.
    pub fn dib_v5(&self) -> Vec<u8> {
        let mut data = Vec::with_capacity(124 + self.rgba.len());
        data.resize(124, 0);
        for (offset, value) in [
            (0, 124u32),
            (4, self.width as u32),
            (8, self.height as u32),
            (12, 32 << 16 | 1),
            (16, 3),
            (20, self.rgba.len() as u32),
            (40, MASKS[0]),
            (44, MASKS[1]),
            (48, MASKS[2]),
            (52, MASKS[3]),
            (56, 0x73524742),
            (108, 4),
        ] {
            data[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        }
        for row in self.rgba.chunks_exact(self.width * 4).rev() {
            for p in row.chunks_exact(4) {
                data.extend_from_slice(&[p[2], p[1], p[0], p[3]]);
            }
        }
        data
    }
}
