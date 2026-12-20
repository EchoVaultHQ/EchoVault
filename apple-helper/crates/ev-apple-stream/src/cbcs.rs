//! FairPlay CBCS ('cbcs' scheme, ISO/IEC 23001-7) sample decryption.

use crate::fmp4::{Fragment, Init, Tenc};
use crate::{Error, Result};

/// Opens FairPlay keys and decrypts sample data in place.
///
/// Select a key with `(adam_id, skd_uri)`, then decrypt byte runs. `decrypt`
/// receives a run whose length is a multiple of 16 and decrypts it as one AES-CBC
/// chain starting from the key's IV (Apple Music ALAC uses a constant IV and
/// full-subsample encryption, crypt=1/skip=0 or crypt=0/skip=0).
pub trait SampleDecryptor {
    /// Select the key for following [`decrypt`](Self::decrypt) calls.
    /// `adam_id` is "0" for the shared prefetch key
    /// `skd://itunes.apple.com/P000000000/s1/e1`, otherwise the track's catalog id.
    fn open_key(&mut self, adam_id: &str, key_uri: &str) -> Result<()>;
    /// Decrypt `data` in place. `data.len()` is a non-zero multiple of 16.
    /// Returns [`crate::Error::StaleKey`] when the key must be reopened.
    fn decrypt(&mut self, data: &mut [u8]) -> Result<()>;
    /// Optional non-blocking hint to warm `(adam_id, key_uri)` in the background
    /// so segment 1 decrypts without stalling after segment 0 finishes.
    fn warm_key(&self, _adam_id: &str, _key_uri: &str) {}
}

/// Decrypt one sample in place:
/// skip_blocks == 0 → each protected range is truncated to a multiple of 16 and decrypted in ONE call;
/// pattern (crypt/skip) → gather the crypt blocks of a range into one buffer, ONE call, scatter back.
/// Ranges shorter than 16 bytes (or the crypt block length) are left as is.
pub fn decrypt_sample(
    dec: &mut dyn SampleDecryptor,
    tenc: &Tenc,
    sample: &mut [u8],
    subsamples: &[(u16, u32)],
) -> Result<()> {
    decrypt_sample_buf(dec, tenc, sample, subsamples, &mut Vec::new())
}

#[inline]
fn for_each_protected(
    sample_start: usize,
    sample_len: usize,
    subsamples: &[(u16, u32)],
    mut f: impl FnMut(std::ops::Range<usize>) -> Result<()>,
) -> Result<()> {
    if subsamples.is_empty() {
        return f(sample_start..sample_start + sample_len);
    }
    let mut pos = 0usize;
    for (i, &(clear, protected)) in subsamples.iter().enumerate() {
        pos = pos.saturating_add(usize::from(clear));
        if protected == 0 {
            continue;
        }
        let end = pos
            .checked_add(protected as usize)
            .filter(|&end| end <= sample_len)
            .ok_or_else(|| {
                Error::Decrypt(format!(
                    "subsample {i} exceeds sample ({pos}+{protected} > {sample_len})"
                ))
            })?;
        f(sample_start + pos..sample_start + end)?;
        pos = end;
    }
    Ok(())
}

#[inline]
fn pattern_bytes(len: usize, crypt: usize, step: usize) -> usize {
    if len < crypt {
        0
    } else {
        ((len - crypt) / step + 1) * crypt
    }
}

#[inline]
fn gather_blocks(src: &[u8], dst: &mut [u8], crypt: usize, step: usize) {
    let mut p = 0;
    if crypt == 16 {
        for slot in dst.as_chunks_mut::<16>().0 {
            slot.copy_from_slice(&src[p..p + 16]);
            p += step;
        }
    } else {
        for slot in dst.chunks_exact_mut(crypt) {
            slot.copy_from_slice(&src[p..p + crypt]);
            p += step;
        }
    }
}

#[inline]
fn scatter_blocks(src: &[u8], dst: &mut [u8], crypt: usize, step: usize) {
    let mut p = 0;
    if crypt == 16 {
        for block in src.as_chunks::<16>().0 {
            dst[p..p + 16].copy_from_slice(block);
            p += step;
        }
    } else {
        for block in src.chunks_exact(crypt) {
            dst[p..p + crypt].copy_from_slice(block);
            p += step;
        }
    }
}

pub(crate) fn decrypt_sample_buf(
    dec: &mut dyn SampleDecryptor,
    tenc: &Tenc,
    sample: &mut [u8],
    subsamples: &[(u16, u32)],
    buffer: &mut Vec<u8>,
) -> Result<()> {
    let (crypt, skip) = (
        usize::from(tenc.crypt_blocks) * 16,
        usize::from(tenc.skip_blocks) * 16,
    );
    for_each_protected(0, sample.len(), subsamples, |range| {
        let data = &mut sample[range];
        if skip == 0 {
            let n = data.len() & !0xf;
            return if n == 0 {
                Ok(())
            } else {
                dec.decrypt(&mut data[..n])
            };
        }
        let step = crypt + skip;
        let bytes = if crypt == 0 {
            0
        } else {
            pattern_bytes(data.len(), crypt, step)
        };
        if bytes == 0 {
            return Ok(());
        }
        if buffer.len() < bytes {
            buffer.resize(bytes, 0);
        }
        let buf = &mut buffer[..bytes];
        gather_blocks(data, buf, crypt, step);
        dec.decrypt(buf)?;
        scatter_blocks(buf, data, crypt, step);
        Ok(())
    })
}

/// Decrypt every sample of a fragment in place (bounds-checked; malformed subsample → Err).
/// Clear tracks are left untouched. On error `frag.data` is restored to the
/// original ciphertext, so the caller can reopen the key (e.g. after
/// [`Error::StaleKey`]) and decrypt the same fragment again.
pub fn decrypt_fragment(
    dec: &mut dyn SampleDecryptor,
    init: &Init,
    frag: &mut Fragment,
) -> Result<()> {
    let Some(tenc) = &init.tenc else {
        return Ok(());
    };
    if frag.samples.is_empty() {
        return Ok(());
    }
    let len = frag.data.len();
    for (i, s) in frag.samples.iter().enumerate() {
        if s.range.start > s.range.end || s.range.end > len {
            return Err(Error::Decrypt(format!(
                "sample {i} ({}..{}) outside fragment data ({len} bytes)",
                s.range.start, s.range.end
            )));
        }
        for_each_protected(0, s.range.len(), &s.subsamples, |_| Ok(()))?;
    }
    let (crypt, skip) = (
        usize::from(tenc.crypt_blocks) * 16,
        usize::from(tenc.skip_blocks) * 16,
    );
    if skip > 0 {
        return decrypt_fragment_pattern(dec, frag, crypt, skip);
    }
    let backup = frag.data.clone();
    let result = frag.samples.iter().try_for_each(|s| {
        for_each_protected(s.range.start, s.range.len(), &s.subsamples, |r| {
            let n = r.len() & !0xf;
            if n == 0 {
                Ok(())
            } else {
                dec.decrypt(&mut frag.data[r.start..r.start + n])
            }
        })
    });
    if result.is_err() {
        frag.data = backup;
    }
    result
}

#[inline]
fn for_each_pattern_span(
    samples: &[crate::fmp4::Sample],
    crypt: usize,
    step: usize,
    mut f: impl FnMut(usize, usize) -> Result<()>,
) -> Result<()> {
    for s in samples {
        for_each_protected(s.range.start, s.range.len(), &s.subsamples, |r| {
            let bytes = pattern_bytes(r.len(), crypt, step);
            if bytes != 0 {
                f(r.start, bytes)?;
            }
            Ok(())
        })?;
    }
    Ok(())
}

/// Pattern decryption gathers only the encrypted blocks into one staging buffer,
/// decrypts them without touching `frag.data`, and scatters back only on success.
fn decrypt_fragment_pattern(
    dec: &mut dyn SampleDecryptor,
    frag: &mut Fragment,
    crypt: usize,
    skip: usize,
) -> Result<()> {
    if crypt == 0 {
        return Ok(());
    }
    let step = crypt + skip;
    let mut total = 0;
    let _ = for_each_pattern_span(&frag.samples, crypt, step, |_, bytes| {
        total += bytes;
        Ok(())
    });
    if total == 0 {
        return Ok(());
    }
    let mut gathered = vec![0u8; total];
    let mut off = 0;
    for_each_pattern_span(&frag.samples, crypt, step, |start, bytes| {
        let dst = &mut gathered[off..off + bytes];
        gather_blocks(&frag.data[start..], dst, crypt, step);
        dec.decrypt(dst)?;
        off += bytes;
        Ok(())
    })?;
    off = 0;
    let _ = for_each_pattern_span(&frag.samples, crypt, step, |start, bytes| {
        scatter_blocks(
            &gathered[off..off + bytes],
            &mut frag.data[start..],
            crypt,
            step,
        );
        off += bytes;
        Ok(())
    });
    Ok(())
}
