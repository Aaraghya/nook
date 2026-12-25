use base64::{engine::general_purpose::STANDARD, Engine as _};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::pixels::Pixels;

#[cfg(test)]
#[path = "image_tests.rs"]
mod tests;

const MAX_ENTRIES: usize = 30;
const MAX_BYTES: usize = 64 * 1024 * 1024;

pub(super) enum Format {
    Png,
    Dib,
}

pub(super) struct Capture {
    fingerprint: [u8; 32],
    png: Vec<u8>,
    thumbnail: Vec<u8>,
    width: usize,
    height: usize,
}

impl Capture {
    // Do decoding, hashing and resizing outside both the clipboard and DB locks.
    pub fn prepare(format: Format, bytes: Vec<u8>) -> Option<Self> {
        let (pixels, png) = match format {
            Format::Png => (Pixels::from_png(&bytes)?, bytes),
            Format::Dib => {
                let pixels = Pixels::from_dib(&bytes)?;
                drop(bytes);
                let png = pixels.png()?;
                (pixels, png)
            }
        };
        let mut hash = Sha256::new();
        hash.update((pixels.width as u32).to_le_bytes());
        hash.update((pixels.height as u32).to_le_bytes());
        hash.update(&pixels.rgba);
        // Preserve distinctions below 8 bits when the original is 16-bit PNG.
        if png[24] == 16 {
            hash.update(&png);
        }
        Some(Self {
            fingerprint: hash.finalize().into(),
            width: pixels.width,
            height: pixels.height,
            thumbnail: pixels.thumbnail()?,
            png,
        })
    }

    pub fn save(
        &self,
        conn: &mut Connection,
        source: Option<&str>,
        app_name: Option<&str>,
        at: u64,
    ) -> rusqlite::Result<bool> {
        self.save_with_limits(conn, source, app_name, at, MAX_ENTRIES, MAX_BYTES)
    }

    fn save_with_limits(
        &self,
        conn: &mut Connection,
        source: Option<&str>,
        app_name: Option<&str>,
        at: u64,
        count: usize,
        bytes: usize,
    ) -> rusqlite::Result<bool> {
        let tx = conn.transaction()?;
        let at = at as i64;
        if tx.execute(
            "UPDATE clipboard_images SET captured_at_ms=?1, source=COALESCE(?2,source),
             app_name=CASE WHEN ?2 IS NULL THEN app_name ELSE ?3 END
             WHERE fingerprint=?4",
            params![at, source, app_name, &self.fingerprint[..]],
        )? != 0
        {
            tx.commit()?;
            return Ok(true);
        }
        let (mut n, mut size): (i64, i64) = tx.query_row(
            "SELECT count(*), COALESCE(sum(length(png)+length(thumbnail)),0) FROM clipboard_images",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )?;
        size += (self.png.len() + self.thumbnail.len()) as i64;
        while n >= count as i64 || size > bytes as i64 {
            let oldest: Option<(i64, i64)> = tx
                .query_row(
                    "SELECT id, length(png)+length(thumbnail) FROM clipboard_images
                 WHERE pinned=0 ORDER BY captured_at_ms,id LIMIT 1",
                    [],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?;
            // Roll back any evictions if pins leave too little room.
            let Some((id, cost)) = oldest else {
                return Ok(false);
            };
            tx.execute("DELETE FROM clipboard_images WHERE id=?1", [id])?;
            n -= 1;
            size -= cost;
        }
        tx.execute(
            "INSERT INTO clipboard_images (fingerprint,png,thumbnail,width,height,source,captured_at_ms,app_name)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
            params![&self.fingerprint[..], self.png, self.thumbnail, self.width as u32,
                    self.height as u32, source, at, app_name],
        )?;
        tx.commit()?;
        Ok(true)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageEntry {
    id: i64,
    width: u32,
    height: u32,
    source: Option<String>,
    app_name: Option<String>,
    captured_at_ms: i64,
    pinned: bool,
    thumbnail: String,
}

pub fn list(conn: &Connection) -> rusqlite::Result<Vec<ImageEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id,width,height,source,captured_at_ms,pinned,thumbnail,app_name FROM clipboard_images
         ORDER BY pinned DESC,captured_at_ms DESC,id DESC",
    )?;
    let entries = stmt.query_map([], |r| {
        Ok(ImageEntry {
            id: r.get(0)?,
            width: r.get(1)?,
            height: r.get(2)?,
            source: r.get(3)?,
            app_name: r.get(7)?,
            captured_at_ms: r.get(4)?,
            pinned: r.get(5)?,
            thumbnail: format!(
                "data:image/png;base64,{}",
                STANDARD.encode(r.get_ref(6)?.as_blob()?)
            ),
        })
    })?;
    entries.collect()
}

pub fn original(conn: &Connection, id: i64) -> rusqlite::Result<Vec<u8>> {
    conn.query_row("SELECT png FROM clipboard_images WHERE id=?1", [id], |r| {
        r.get(0)
    })
}

pub fn pin(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    if conn.execute(
        "UPDATE clipboard_images SET pinned=NOT pinned WHERE id=?1",
        [id],
    )? == 0
    {
        return Err(rusqlite::Error::QueryReturnedNoRows);
    }
    Ok(())
}

pub fn delete(conn: &Connection, id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM clipboard_images WHERE id=?1", [id])?;
    Ok(())
}

pub fn clear(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM clipboard_images", [])?;
    Ok(())
}
