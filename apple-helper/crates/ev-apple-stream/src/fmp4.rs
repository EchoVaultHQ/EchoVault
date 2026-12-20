//! Streaming fragmented-MP4 (ISO-BMFF) reader for Apple Music ALAC and AAC.
//!
//! Reads the init segment (`ftyp`/`moov`) and then `moof`+`mdat` pairs from any
//! [`std::io::Read`] without seeking. Every size read from the file is bounded:
//! malformed input yields [`crate::Error::Mp4`], never a panic or a huge allocation.

use std::io::Read;
use std::ops::Range;

use crate::{Error, Result};

/// Largest box loaded into memory (or skipped).
const MAX_BOX: u64 = 64 << 20;
/// Limit upfront allocation from an untrusted length. Larger boxes grow as read.
const MAX_BOX_PREALLOC: u64 = 2 << 20;
/// Most samples accepted in one fragment.
const MAX_SAMPLES: usize = 1 << 18;
/// Top-level boxes read while looking for `moov`.
const MAX_INIT_BOXES: usize = 64;
/// PIFF 1.1 SampleEncryptionBox user type.
const PIFF_SENC: [u8; 16] = [
    0xa2, 0x39, 0x4f, 0x52, 0x5a, 0x9b, 0x4f, 0x14, 0xa2, 0x44, 0x6c, 0x42, 0x7c, 0x64, 0x8d, 0xf4,
];

/// Track encryption defaults ('tenc').
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Tenc {
    pub crypt_blocks: u8,
    pub skip_blocks: u8,
    pub per_sample_iv_size: u8,
    pub constant_iv: Vec<u8>,
    pub kid: [u8; 16],
}

/// The parsed init segment of the (single) audio track.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Init {
    pub track_id: u32,
    pub timescale: u32,
    /// Original format: `b"alac"` or `b"mp4a"` (from 'frma' when encrypted).
    pub codec: [u8; 4],
    /// What the decoder needs, exactly as Symphonia's isomp4 demuxer passes it
    /// as `extra_data`:
    /// - ALAC: the 'alac' box payload after its version/flags, the 24- or 48-byte
    ///   ALACSpecificConfig ("magic cookie").
    /// - AAC: the 'esds' DecoderSpecificInfo, an AudioSpecificConfig (Apple's
    ///   has 6 trailing bytes after the 2-byte AAC-LC config; decoders ignore them).
    pub codec_config: Vec<u8>,
    /// ALAC: from the cookie (the sample entry's 16.16 rate cannot hold > 65535).
    /// AAC: from the AudioSpecificConfig.
    pub sample_rate: u32,
    pub channels: u8,
    /// ALAC: from the cookie. AAC: 16 (the sample entry's nominal size).
    pub bits: u8,
    /// None = clear track.
    pub tenc: Option<Tenc>,
    /// 'trex' defaults.
    pub default_sample_description_index: u32,
    pub default_sample_duration: u32,
    pub default_sample_size: u32,
    /// 'mdhd' duration in timescale units (may be 0 in CMAF).
    pub duration: u64,
    /// Media time the edit list starts at ('elst' media_time of the first
    /// non-empty edit), in timescale units: AAC encoder delay ("priming"),
    /// 2112 samples on Apple Music. 0 without an edit list.
    pub priming: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sample {
    /// Byte range into [`Fragment::data`].
    pub range: Range<usize>,
    pub duration: u32,
    /// Per-sample IV, empty when the track uses a constant IV.
    pub iv: Vec<u8>,
    /// (clear, protected) byte counts; empty = whole sample protected.
    pub subsamples: Vec<(u16, u32)>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Fragment {
    pub sequence: u32,
    /// Decode time of the first sample in timescale units ('tfdt', else the
    /// running total of the previous fragments read by this reader).
    pub decode_time: u64,
    /// 1-based 'stsd' entry these samples use ('tfhd', else 'trex'). Apple
    /// Music has one entry per FairPlay key: 1 = the prefetch key, 2 = the
    /// track key, in the order the playlist lists them.
    pub sample_description_index: u32,
    /// The 'mdat' payload.
    pub data: Vec<u8>,
    pub samples: Vec<Sample>,
}

pub struct Reader<R: Read> {
    input: R,
    pos: u64,
    init: Init,
    next_decode_time: u64,
    moof_buf: Vec<u8>,
    /// Current fragment being streamed incrementally by [`next_batch`](Self::next_batch).
    current: Option<Fragment>,
    /// Index of the next unread sample in `current`.
    cursor: usize,
    /// True once the first playback batch has been delivered.
    streamed_first: bool,
}

pub(crate) struct BatchInfo {
    pub decode_time: u64,
    pub sample_description_index: u32,
    pub first_in_fragment: bool,
    pub samples: Range<usize>,
    pub data_base: usize,
}

fn bad(msg: impl Into<String>) -> Error {
    Error::Mp4(msg.into())
}

fn fourcc(t: [u8; 4]) -> String {
    t.iter()
        .map(|&b| if b.is_ascii_graphic() { b as char } else { '?' })
        .collect()
}

struct TopHeader {
    typ: [u8; 4],
    /// Absolute offset of the box start.
    start: u64,
    /// Body length after the header; None = extends to end of stream.
    body: Option<u64>,
}

impl<R: Read> Reader<R> {
    /// Reads ftyp/moov (skipping unknown boxes) and returns the parsed init.
    pub fn new(input: R) -> Result<(Self, Init)> {
        let reader = Self::new_reader(input)?;
        let init = reader.init.clone();
        Ok((reader, init))
    }

    pub(crate) fn new_reader(input: R) -> Result<Self> {
        let mut reader = Self::resume(input, Init::default(), 0);
        for _ in 0..MAX_INIT_BOXES {
            let Some(h) = reader.read_header()? else {
                return Err(bad("no moov box before end of stream"));
            };
            if &h.typ == b"moov" {
                let mut body = Vec::new();
                reader.read_box_into(h.typ, h.body, &mut body)?;
                reader.init = parse_moov(&body)?;
                return Ok(reader);
            }
            reader.skip_body(&h)?;
        }
        Err(bad(format!(
            "no moov box in the first {MAX_INIT_BOXES} boxes"
        )))
    }

    pub(crate) fn into_init(self) -> Init {
        self.init
    }

    /// Continue reading fragments from `input`, whose first byte is at absolute
    /// file offset `position` (e.g. a byte-range request for a later segment).
    /// Fragments without 'tfdt' get decode times counted from 0.
    pub fn resume(input: R, init: Init, position: u64) -> Self {
        Reader {
            input,
            pos: position,
            init,
            next_decode_time: 0,
            moof_buf: Vec::new(),
            current: None,
            cursor: 0,
            streamed_first: false,
        }
    }

    pub fn init(&self) -> &Init {
        &self.init
    }

    /// Bytes consumed so far (absolute file offset when created with [`Reader::resume`]).
    pub fn position(&self) -> u64 {
        self.pos
    }

    /// Next moof+mdat. Ok(None) at clean EOF. Skips styp/sidx/free/prft/emsg/uuid boxes between fragments.
    pub fn next_fragment(&mut self) -> Result<Option<Fragment>> {
        let mut data = Vec::new();
        let Some(mut frag) = self.read_fragment(false, &mut data)? else {
            return Ok(None);
        };
        frag.data = data;
        Ok(Some(frag))
    }

    pub(crate) fn current_samples(&self) -> &[Sample] {
        self.current.as_ref().map_or(&[], |f| f.samples.as_slice())
    }

    /// Playback only. Deliver the first sample at once for minimum start latency,
    /// then roughly 1/16 second at a time into `data_buf` (reusing its allocation)
    /// so a decoder can start before a multi-megabyte mdat arrives.
    pub(crate) fn next_batch(&mut self, data_buf: &mut Vec<u8>) -> Result<Option<BatchInfo>> {
        let first_in_fragment = self
            .current
            .as_ref()
            .is_none_or(|f| self.cursor >= f.samples.len());
        if first_in_fragment {
            self.current = None;
            self.cursor = 0;
            data_buf.clear();
            let Some(frag) = self.read_fragment(true, data_buf)? else {
                return Ok(None);
            };
            let whole = !data_buf.is_empty() || frag.samples.is_empty();
            let info = BatchInfo {
                decode_time: frag.decode_time,
                sample_description_index: frag.sample_description_index,
                first_in_fragment: true,
                samples: 0..frag.samples.len(),
                data_base: 0,
            };
            self.current = Some(frag);
            if whole {
                self.cursor = info.samples.end;
                self.streamed_first = true;
                return Ok(Some(info));
            }
        }
        let (decode_time, sample_description_index, start_idx, end_idx, data_base, len) = {
            let frag = self.current.as_mut().expect("current fragment loaded");
            let decode_time = frag.decode_time;
            let sdi = frag.sample_description_index;
            let start_idx = self.cursor;
            let data_base = frag.samples[start_idx].range.start;
            let mut end_idx = start_idx;
            let mut ticks = 0u64;
            let mut len = 0usize;
            while end_idx < frag.samples.len() {
                let sample = &frag.samples[end_idx];
                ticks += u64::from(sample.duration);
                len = sample.range.end - data_base;
                end_idx += 1;
                // Deliver the very first packet immediately; afterward batch ~1/16 s
                // (or 64 KiB when sample durations are omitted).
                if !self.streamed_first
                    || ticks * 16 >= u64::from(self.init.timescale)
                    || len >= 64 << 10
                {
                    break;
                }
            }
            frag.decode_time = frag.decode_time.saturating_add(ticks);
            (decode_time, sdi, start_idx, end_idx, data_base, len)
        };
        self.cursor = end_idx;
        self.streamed_first = true;
        self.read_box_into(*b"mdat", Some(len as u64), data_buf)?;
        Ok(Some(BatchInfo {
            decode_time,
            sample_description_index,
            first_in_fragment,
            samples: start_idx..end_idx,
            data_base,
        }))
    }

    fn read_fragment(
        &mut self,
        incremental: bool,
        data_buf: &mut Vec<u8>,
    ) -> Result<Option<Fragment>> {
        let mut moof_start: Option<u64> = None;
        loop {
            let Some(h) = self.read_header()? else {
                return match moof_start {
                    Some(_) => Err(bad("moof without mdat at end of stream")),
                    None => Ok(None),
                };
            };
            match &h.typ {
                b"moof" => {
                    if moof_start.is_some() {
                        return Err(bad("moof without mdat"));
                    }
                    let mut buf = std::mem::take(&mut self.moof_buf);
                    let res = self.read_box_into(h.typ, h.body, &mut buf);
                    self.moof_buf = buf;
                    res?;
                    moof_start = Some(h.start);
                }
                b"mdat" => {
                    let Some(moof_start) = moof_start.take() else {
                        return Err(bad(format!("mdat without a preceding moof at {}", h.start)));
                    };
                    let payload_start = self.pos;
                    let moof = std::mem::take(&mut self.moof_buf);
                    let result = match h.body {
                        Some(len) => self
                            .build_fragment(moof_start, &moof, payload_start, len)
                            .and_then(|frag| {
                                // Only stream tightly packed samples in file order. Other layouts
                                // need random access, e.g. multiple truns with reordered offsets.
                                if !incremental || !packed(&frag.samples, len) {
                                    self.read_box_into(h.typ, h.body, data_buf)?;
                                }
                                Ok(Some(frag))
                            }),
                        None => self
                            .read_box_into(h.typ, None, data_buf)
                            .and_then(|()| {
                                self.build_fragment(
                                    moof_start,
                                    &moof,
                                    payload_start,
                                    data_buf.len() as u64,
                                )
                            })
                            .map(Some),
                    };
                    self.moof_buf = moof;
                    return result;
                }
                other => {
                    const SKIP: &[[u8; 4]] = &[
                        *b"styp", *b"sidx", *b"free", *b"skip", *b"prft", *b"emsg", *b"uuid",
                        *b"ssix",
                    ];
                    if !SKIP.contains(other) {
                        log::debug!("fmp4: skipping '{}' box", fourcc(*other));
                    }
                    self.skip_body(&h)?;
                }
            }
        }
    }

    /// Fill `buf` as far as possible; returns bytes read (short only at EOF).
    fn fill(&mut self, buf: &mut [u8]) -> Result<usize> {
        let mut n = 0;
        while n < buf.len() {
            match self.input.read(&mut buf[n..]) {
                Ok(0) => break,
                Ok(k) => n += k,
                Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
                Err(e) => return Err(e.into()),
            }
        }
        self.pos += n as u64;
        Ok(n)
    }

    fn read_exact(&mut self, buf: &mut [u8]) -> Result<()> {
        if self.fill(buf)? != buf.len() {
            return Err(bad("truncated box header"));
        }
        Ok(())
    }

    fn read_header(&mut self) -> Result<Option<TopHeader>> {
        let start = self.pos;
        let mut h = [0u8; 8];
        match self.fill(&mut h)? {
            0 => return Ok(None),
            8 => {}
            _ => return Err(bad("truncated box header")),
        }
        let size = u32::from_be_bytes([h[0], h[1], h[2], h[3]]);
        let typ = [h[4], h[5], h[6], h[7]];
        let body = match size {
            0 => None,
            1 => {
                let mut l = [0u8; 8];
                self.read_exact(&mut l)?;
                let large = u64::from_be_bytes(l);
                Some(
                    large
                        .checked_sub(16)
                        .ok_or_else(|| bad("box largesize below header size"))?,
                )
            }
            2..=7 => {
                return Err(bad(format!(
                    "'{}' box size {size} below header size",
                    fourcc(typ)
                )));
            }
            s => Some(u64::from(s) - 8),
        };
        if body.is_some_and(|b| b > MAX_BOX) {
            return Err(bad(format!("'{}' box larger than 64 MiB", fourcc(typ))));
        }
        Ok(Some(TopHeader { typ, start, body }))
    }

    fn read_box_into(&mut self, typ: [u8; 4], body: Option<u64>, out: &mut Vec<u8>) -> Result<()> {
        out.clear();
        let prealloc = body.unwrap_or(0).min(MAX_BOX_PREALLOC) as usize;
        if out.capacity() < prealloc {
            out.reserve_exact(prealloc);
        }
        let n = (&mut self.input)
            .take(body.unwrap_or(MAX_BOX + 1))
            .read_to_end(out)? as u64;
        self.pos += n;
        check_box_len(typ, body, n)
    }

    fn skip_body(&mut self, h: &TopHeader) -> Result<()> {
        let n = std::io::copy(
            &mut (&mut self.input).take(h.body.unwrap_or(MAX_BOX + 1)),
            &mut std::io::sink(),
        )?;
        self.pos += n;
        check_box_len(h.typ, h.body, n)
    }

    fn build_fragment(
        &mut self,
        moof_start: u64,
        moof: &[u8],
        payload_start: u64,
        payload_len: u64,
    ) -> Result<Fragment> {
        let mut sequence = 0;
        let mut traf = None;
        for_each_child(moof, |typ, body| {
            match &typ {
                b"mfhd" => {
                    let mut c = Cur::new(body);
                    c.full_header()?;
                    sequence = c.u32()?;
                }
                b"traf" => {
                    let t = parse_traf(body)?;
                    if t.tfhd.track_id == self.init.track_id && traf.is_none() {
                        traf = Some(t);
                    }
                }
                _ => {}
            }
            Ok(())
        })?;
        let traf =
            traf.ok_or_else(|| bad(format!("moof has no traf for track {}", self.init.track_id)))?;
        let tfhd = &traf.tfhd;

        let base = tfhd.base_data_offset.unwrap_or(moof_start);
        let payload_end = payload_start
            .checked_add(payload_len)
            .ok_or_else(|| bad("mdat offset overflow"))?;
        let mut next = base;
        let sample_count = traf
            .truns()
            .try_fold(0usize, |count, trun| {
                count.checked_add(trun.count).filter(|&n| n <= MAX_SAMPLES)
            })
            .ok_or_else(|| bad("too many samples in fragment"))?;
        let mut samples = Vec::with_capacity(sample_count);
        for trun in traf.truns() {
            if let Some(off) = trun.data_offset {
                next = u64::try_from(i128::from(base) + i128::from(off))
                    .map_err(|_| bad("trun data offset before start of file"))?;
            }
            let default_size = tfhd
                .default_sample_size
                .unwrap_or(self.init.default_sample_size);
            let default_duration = tfhd
                .default_sample_duration
                .unwrap_or(self.init.default_sample_duration);
            let mut entries = Cur::new(trun.entries);
            for _ in 0..trun.count {
                let duration = if trun.flags & 0x100 != 0 {
                    entries.u32()?
                } else {
                    default_duration
                };
                let size = if trun.flags & 0x200 != 0 {
                    entries.u32()?
                } else {
                    default_size
                };
                entries.skip(trun.trailing_bytes)?;
                let end = next
                    .checked_add(u64::from(size))
                    .ok_or_else(|| bad("sample offset overflow"))?;
                if next < payload_start || end > payload_end {
                    return Err(bad(format!(
                        "sample {} (bytes {next}..{end}) outside mdat payload {payload_start}..{payload_end}",
                        samples.len()
                    )));
                }
                let rel = (next - payload_start) as usize;
                samples.push(Sample {
                    range: rel..rel + size as usize,
                    duration,
                    iv: Vec::new(),
                    subsamples: Vec::new(),
                });
                next = end;
            }
        }

        if let Some(tenc) = &self.init.tenc {
            attach_encryption(tenc, traf.senc, &mut samples)?;
        }

        let decode_time = traf.decode_time.unwrap_or(self.next_decode_time);
        let total: u64 = samples.iter().map(|s| u64::from(s.duration)).sum();
        self.next_decode_time = decode_time.saturating_add(total);
        let sample_description_index = tfhd
            .sample_description_index
            .unwrap_or(self.init.default_sample_description_index)
            .max(1);
        Ok(Fragment {
            sequence,
            decode_time,
            sample_description_index,
            data: Vec::new(),
            samples,
        })
    }
}

fn check_box_len(typ: [u8; 4], body: Option<u64>, n: u64) -> Result<()> {
    match body {
        Some(len) if n < len => Err(bad(format!("truncated '{}' box", fourcc(typ)))),
        None if n > MAX_BOX => Err(bad(format!("'{}' box larger than 64 MiB", fourcc(typ)))),
        _ => Ok(()),
    }
}

fn packed(samples: &[Sample], len: u64) -> bool {
    let mut next = 0;
    for sample in samples {
        if sample.range.start != next {
            return false;
        }
        next = sample.range.end;
    }
    next as u64 == len
}

/// Validate `senc` layout with zero allocations, then attach IVs/subsamples directly into `samples`.
fn attach_encryption(tenc: &Tenc, senc: Option<RawSenc<'_>>, samples: &mut [Sample]) -> Result<()> {
    let Some(raw) = senc else {
        // CMAF (ISO/IEC 23000-19 8.2.2.1) omits senc for constant-IV full-sample cbcs.
        if tenc.per_sample_iv_size != 0 || tenc.constant_iv.is_empty() {
            return Err(bad("no senc box in traf"));
        }
        return Ok(());
    };
    let has_subsamples = raw.flags & 0x2 != 0;
    let mut c = Cur::new(raw.body);
    let count = c.u32()?;
    let data = c.rest();
    let known = raw.iv_size.unwrap_or(tenc.per_sample_iv_size);
    let iv_size = if known != 0 {
        if !valid_senc(data, count, known, has_subsamples, false) {
            return Err(bad(format!(
                "malformed senc ({count} entries, {known}-byte IVs)"
            )));
        }
        known
    } else {
        // IV size unknown (constant-IV tenc): infer it like mp4ff does.
        [0u8, 8, 16]
            .into_iter()
            .find(|&iv| valid_senc(data, count, iv, has_subsamples, true))
            .ok_or_else(|| bad(format!("malformed senc ({count} entries)")))?
    };
    let n = samples.len();
    if has_subsamples && count != 0 && (count as usize) < n {
        return Err(bad(format!(
            "senc has {count} subsample entries for {n} samples"
        )));
    }
    if iv_size != 0 && (count as usize) < n {
        return Err(bad(format!("senc has {count} IVs for {n} samples")));
    }
    if iv_size == 0 && !has_subsamples {
        return Ok(());
    }
    let mut c = Cur::new(data);
    for sample in samples.iter_mut().take(count as usize) {
        if iv_size != 0 {
            sample.iv = c.bytes(usize::from(iv_size))?.to_vec();
        }
        if has_subsamples {
            let sub_count = c.u16()? as usize;
            sample.subsamples.reserve(sub_count);
            for _ in 0..sub_count {
                sample.subsamples.push((c.u16()?, c.u32()?));
            }
        }
    }
    Ok(())
}

fn valid_senc(data: &[u8], count: u32, iv_size: u8, has_subsamples: bool, exact: bool) -> bool {
    let min_entry = usize::from(iv_size) + usize::from(has_subsamples) * 2;
    if min_entry == 0 {
        return !exact || data.is_empty();
    }
    let Some(min_total) = (count as usize).checked_mul(min_entry) else {
        return false;
    };
    if min_total > data.len() {
        return false;
    }
    if !has_subsamples {
        return !exact || min_total == data.len();
    }
    let mut c = Cur::new(data);
    for _ in 0..count {
        if c.skip(usize::from(iv_size)).is_err() {
            return false;
        }
        let Ok(n) = c.u16() else {
            return false;
        };
        if c.skip(usize::from(n) * 6).is_err() {
            return false;
        }
    }
    !exact || c.remaining() == 0
}

// ---------------------------------------------------------------------------
// In-memory box parsing

struct Cur<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> Cur<'a> {
    fn new(buf: &'a [u8]) -> Self {
        Cur { buf, pos: 0 }
    }
    fn remaining(&self) -> usize {
        self.buf.len() - self.pos
    }
    fn bytes(&mut self, n: usize) -> Result<&'a [u8]> {
        if self.remaining() < n {
            return Err(bad("box body too short"));
        }
        let s = &self.buf[self.pos..self.pos + n];
        self.pos += n;
        Ok(s)
    }
    fn array<const N: usize>(&mut self) -> Result<[u8; N]> {
        let mut a = [0u8; N];
        a.copy_from_slice(self.bytes(N)?);
        Ok(a)
    }
    fn u8(&mut self) -> Result<u8> {
        Ok(self.array::<1>()?[0])
    }
    fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_be_bytes(self.array()?))
    }
    fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_be_bytes(self.array()?))
    }
    fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_be_bytes(self.array()?))
    }
    fn skip(&mut self, n: usize) -> Result<()> {
        self.bytes(n).map(|_| ())
    }
    /// (version, flags)
    fn full_header(&mut self) -> Result<(u8, u32)> {
        let v = self.u32()?;
        Ok(((v >> 24) as u8, v & 0x00ff_ffff))
    }
    fn rest(&mut self) -> &'a [u8] {
        let s = &self.buf[self.pos..];
        self.pos = self.buf.len();
        s
    }
}

fn for_each_child<'a>(
    buf: &'a [u8],
    mut f: impl FnMut([u8; 4], &'a [u8]) -> Result<()>,
) -> Result<()> {
    let mut c = Cur::new(buf);
    while c.remaining() > 0 {
        if c.remaining() < 8 {
            return Err(bad("truncated child box header"));
        }
        let size = c.u32()?;
        let typ = c.array::<4>()?;
        let body_len = match size {
            0 => c.remaining(),
            1 => usize::try_from(
                c.u64()?
                    .checked_sub(16)
                    .ok_or_else(|| bad("child largesize below header size"))?,
            )
            .map_err(|_| bad("child box too large"))?,
            2..=7 => {
                return Err(bad(format!(
                    "'{}' box size {size} below header size",
                    fourcc(typ)
                )));
            }
            s => s as usize - 8,
        };
        if body_len > c.remaining() {
            return Err(bad(format!("'{}' box overruns its parent", fourcc(typ))));
        }
        f(typ, c.bytes(body_len)?)?;
    }
    Ok(())
}

fn find_children<const N: usize>(buf: &[u8], want: [[u8; 4]; N]) -> Result<[Option<&[u8]>; N]> {
    let mut found = [None; N];
    for_each_child(buf, |typ, body| {
        for (tag, slot) in want.iter().zip(&mut found) {
            if slot.is_none() && typ == *tag {
                *slot = Some(body);
            }
        }
        Ok(())
    })?;
    Ok(found)
}

fn require_box<'a>(slot: Option<&'a [u8]>, typ: &[u8; 4], parent: &str) -> Result<&'a [u8]> {
    slot.ok_or_else(|| bad(format!("{parent} has no '{}' box", fourcc(*typ))))
}

fn require_child<'a>(buf: &'a [u8], typ: &[u8; 4], parent: &str) -> Result<&'a [u8]> {
    require_box(find_children(buf, [*typ])?[0], typ, parent)
}

struct Track {
    track_id: u32,
    timescale: u32,
    duration: u64,
    priming: u64,
    entry: SampleEntry,
}

struct SampleEntry {
    codec: [u8; 4],
    config: Vec<u8>,
    /// The sample entry's own channel count.
    channels: u16,
    tenc: Option<Tenc>,
}

fn parse_moov(body: &[u8]) -> Result<Init> {
    let (mut track, mut mvex) = (None, None);
    for_each_child(body, |typ, body| {
        match &typ {
            b"trak" if track.is_none() => track = parse_trak(body)?,
            b"mvex" if mvex.is_none() => mvex = Some(body),
            _ => {}
        }
        Ok(())
    })?;
    let track = track.ok_or_else(|| bad("moov has no audio track"))?;

    let (
        mut default_sample_description_index,
        mut default_sample_duration,
        mut default_sample_size,
    ) = (1, 0, 0);
    if let Some(mvex) = mvex {
        let mut matched = false;
        for_each_child(mvex, |typ, body| {
            if !matched && &typ == b"trex" {
                let mut c = Cur::new(body);
                c.full_header()?;
                if c.u32()? == track.track_id {
                    default_sample_description_index = c.u32()?;
                    default_sample_duration = c.u32()?;
                    default_sample_size = c.u32()?;
                    matched = true;
                }
            }
            Ok(())
        })?;
    }

    let entry = track.entry;
    let (sample_rate, channels, bits) = if &entry.codec == b"alac" {
        alac_format(&entry.config)?
    } else if &entry.codec == b"ec-3" {
        ec3_format(&entry.config, track.timescale, entry.channels)?
    } else {
        aac_format(&entry.config, entry.channels)?
    };
    Ok(Init {
        track_id: track.track_id,
        timescale: track.timescale,
        codec: entry.codec,
        codec_config: entry.config,
        sample_rate,
        channels,
        bits,
        tenc: entry.tenc,
        default_sample_description_index,
        default_sample_duration,
        default_sample_size,
        duration: track.duration,
        priming: track.priming,
    })
}

/// (rate, channels, bits) from an ALACSpecificConfig: frameLength u32,
/// compatibleVersion, bitDepth, pb, mb, kb, numChannels, maxRun u16,
/// maxFrameBytes u32, avgBitRate u32, sampleRate u32.
fn alac_format(cookie: &[u8]) -> Result<(u32, u8, u8)> {
    let bits = cookie[5];
    let channels = cookie[9];
    let sample_rate = u32::from_be_bytes([cookie[20], cookie[21], cookie[22], cookie[23]]);
    if bits == 0 || bits > 32 || channels == 0 || channels > 8 || sample_rate == 0 {
        return Err(bad(format!(
            "invalid ALAC config ({bits} bits, {channels} channels, {sample_rate} Hz)"
        )));
    }
    Ok((sample_rate, channels, bits))
}

/// ISO/IEC 14496-3 Table 1.18 sampling frequencies.
const AAC_RATES: [u32; 13] = [
    96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

/// ETSI TS 102 366 Table 4.1 (`fscod`) sampling frequencies for E-AC-3.
const EC3_RATES: [u32; 3] = [48_000, 44_100, 32_000];
/// ETSI TS 102 366 Table 4.3 (`acmod`) full-bandwidth channel counts.
const EC3_ACMOD_CHANNELS: [u8; 8] = [2, 1, 2, 3, 3, 4, 4, 5];

/// Average E-AC-3 bitrate in kbps from a `dec3` (`EC3SpecificBox`) payload, if present.
pub fn ec3_bitrate_kbps(dec3: &[u8]) -> Option<u32> {
    if dec3.len() < 2 {
        return None;
    }
    let data_rate = u32::from(u16::from_be_bytes([dec3[0], dec3[1]]) >> 3);
    (data_rate != 0).then_some(data_rate)
}

/// (rate, channels, 16) from an E-AC-3 `dec3` box (ETSI TS 102 366 Annex F),
/// falling back to `timescale` and `entry_channels` when `dec3` is absent.
fn ec3_format(dec3: &[u8], timescale: u32, entry_channels: u16) -> Result<(u32, u8, u8)> {
    if dec3.len() < 5 {
        let channels = u8::try_from(entry_channels.max(2)).unwrap_or(2);
        if (32_000..=48_000).contains(&timescale) {
            return Ok((timescale, channels, 16));
        }
        return Err(bad("E-AC-3 sample entry lacks a valid dec3 box"));
    }
    let mut bits = Bits::new(dec3);
    let _data_rate = bits.take(13)?;
    let _num_ind_sub = bits.take(3)?;
    let fscod = bits.take(2)? as usize;
    let _bsid = bits.take(5)?;
    let _reserved = bits.take(1)?;
    let _asvc = bits.take(1)?;
    let _bsmod = bits.take(3)?;
    let acmod = bits.take(3)? as usize;
    let lfeon = bits.take(1)? as u8;
    let rate = EC3_RATES.get(fscod).copied().unwrap_or(timescale);
    let channels = EC3_ACMOD_CHANNELS[acmod] + lfeon;
    if !(32_000..=48_000).contains(&rate) || channels == 0 || channels > 8 {
        return Err(bad(format!(
            "invalid E-AC-3 dec3 config ({channels} channels, {rate} Hz)"
        )));
    }
    Ok((rate, channels, 16))
}

/// (rate, channels, 16) from an AAC-LC AudioSpecificConfig. Channel
/// configuration 0 (a program config element) or a reserved one falls back to
/// the sample entry. Only AAC-LC (object type 2) is accepted: it is the only
/// profile Symphonia decodes, and HE-AAC must not be played as LC.
fn aac_format(asc: &[u8], entry_channels: u16) -> Result<(u32, u8, u8)> {
    let mut bits = Bits::new(asc);
    let mut object_type = bits.take(5)?;
    if object_type == 31 {
        object_type = 32 + bits.take(6)?;
    }
    if object_type != 2 {
        return Err(Error::Unavailable(format!(
            "AAC object type {object_type} (only AAC-LC is supported)"
        )));
    }
    let rate = match bits.take(4)? {
        15 => bits.take(24)?,
        i => AAC_RATES.get(i as usize).copied().unwrap_or(0),
    };
    let channels = match bits.take(4)? {
        c @ 1..=6 => c as u16,
        7 => 8,
        _ => entry_channels,
    };
    if !(8000..=96000).contains(&rate) || channels == 0 || channels > 8 {
        return Err(bad(format!(
            "invalid AAC config ({channels} channels, {rate} Hz)"
        )));
    }
    Ok((rate, channels as u8, 16))
}

/// MSB-first bit reader over a short config.
struct Bits<'a> {
    buf: &'a [u8],
    bit: usize,
}

impl<'a> Bits<'a> {
    fn new(buf: &'a [u8]) -> Self {
        Bits { buf, bit: 0 }
    }
    fn take(&mut self, n: usize) -> Result<u32> {
        let mut v = 0u32;
        for _ in 0..n {
            let byte = self
                .buf
                .get(self.bit / 8)
                .ok_or_else(|| bad("AudioSpecificConfig too short"))?;
            v = v << 1 | u32::from(byte >> (7 - self.bit % 8) & 1);
            self.bit += 1;
        }
        Ok(v)
    }
}

/// None for non-audio tracks.
fn parse_trak(body: &[u8]) -> Result<Option<Track>> {
    let [tkhd, edts, mdia] = find_children(body, [*b"tkhd", *b"edts", *b"mdia"])?;
    let [hdlr, mdhd, minf] = find_children(
        require_box(mdia, b"mdia", "trak")?,
        [*b"hdlr", *b"mdhd", *b"minf"],
    )?;
    if let Some(hdlr) = hdlr {
        let mut c = Cur::new(hdlr);
        c.full_header()?;
        c.skip(4)?;
        if &c.array::<4>()? != b"soun" {
            return Ok(None);
        }
    }

    let mut c = Cur::new(require_box(tkhd, b"tkhd", "trak")?);
    let (v, _) = c.full_header()?;
    c.skip(if v == 1 { 16 } else { 8 })?;
    let track_id = c.u32()?;

    let mut c = Cur::new(require_box(mdhd, b"mdhd", "mdia")?);
    let (v, _) = c.full_header()?;
    let (timescale, duration) = if v == 1 {
        c.skip(16)?;
        (c.u32()?, c.u64()?)
    } else {
        c.skip(8)?;
        let (ts, d) = (c.u32()?, c.u32()?);
        // All ones = unknown duration.
        (ts, if d == u32::MAX { 0 } else { u64::from(d) })
    };
    if timescale == 0 {
        return Err(bad("mdhd timescale is 0"));
    }
    let priming = match edts.map(|e| find_children(e, [*b"elst"])).transpose()? {
        Some([Some(elst)]) => parse_elst(elst)?,
        _ => 0,
    };

    let stbl = require_child(require_box(minf, b"minf", "mdia")?, b"stbl", "minf")?;
    let entry = parse_stsd(require_child(stbl, b"stsd", "stbl")?)?;
    Ok(Some(Track {
        track_id,
        timescale,
        duration,
        priming,
        entry,
    }))
}

/// media_time of the first non-empty edit (empty edits, media_time -1, only
/// delay presentation). 0 when every edit is empty.
fn parse_elst(body: &[u8]) -> Result<u64> {
    let mut c = Cur::new(body);
    let (version, _) = c.full_header()?;
    let count = c.u32()?;
    for _ in 0..count {
        let media_time = if version == 1 {
            c.skip(8)?;
            c.u64()? as i64
        } else {
            c.skip(4)?;
            i64::from(c.u32()? as i32)
        };
        c.skip(4)?; // media_rate
        if media_time >= 0 {
            return Ok(media_time as u64);
        }
    }
    Ok(0)
}

fn parse_stsd(body: &[u8]) -> Result<SampleEntry> {
    let mut c = Cur::new(body);
    c.full_header()?;
    let _count = c.u32()?;
    let mut first: Option<SampleEntry> = None;
    let mut tenc = None;
    for_each_child(c.rest(), |typ, body| {
        let e = parse_audio_entry(typ, body)?;
        // Apple ships two entries (one per key); the last encrypted entry's
        // tenc wins and the codec config comes from the first.
        if e.tenc.is_some() {
            tenc.clone_from(&e.tenc);
        }
        match &first {
            Some(f) if f.codec != e.codec => return Err(bad("stsd entries have different codecs")),
            Some(_) => {}
            None => first = Some(e),
        }
        Ok(())
    })?;
    let mut entry = first.ok_or_else(|| bad("stsd has no sample entry"))?;
    entry.tenc = tenc;
    Ok(entry)
}

fn unsupported_codec(codec: [u8; 4]) -> Error {
    Error::Unavailable(format!(
        "codec '{}' (only ALAC, AAC, and E-AC-3 are supported)",
        fourcc(codec)
    ))
}

fn parse_audio_entry(typ: [u8; 4], body: &[u8]) -> Result<SampleEntry> {
    if !matches!(&typ, b"enca" | b"alac" | b"mp4a" | b"ec-3") {
        return Err(unsupported_codec(typ));
    }
    let mut c = Cur::new(body);
    c.skip(8)?; // reserved, data_reference_index
    let version = c.u16()?;
    c.skip(6)?; // revision, vendor
    let channels = c.u16()?;
    c.skip(10)?; // sample size, pre_defined, reserved, rate
    match version {
        0 => {}
        1 => c.skip(16)?,
        2 => c.skip(36)?,
        v => return Err(bad(format!("unknown audio sample entry version {v}"))),
    }
    let [sinf_box, alac_box, esds_box, dec3_box] =
        find_children(c.rest(), [*b"sinf", *b"alac", *b"esds", *b"dec3"])?;

    let (mut codec, mut tenc) = (typ, None);
    if &typ == b"enca" {
        let [frma, schm, schi] = find_children(
            require_box(sinf_box, b"sinf", "enca")?,
            [*b"frma", *b"schm", *b"schi"],
        )?;
        codec = Cur::new(require_box(frma, b"frma", "sinf")?).array()?;
        let mut s = Cur::new(require_box(schm, b"schm", "sinf")?);
        s.full_header()?;
        let scheme = s.array::<4>()?;
        if &scheme != b"cbcs" {
            return Err(Error::Unavailable(format!(
                "encryption scheme '{}'",
                fourcc(scheme)
            )));
        }
        tenc = parse_tenc(require_child(
            require_box(schi, b"schi", "sinf")?,
            b"tenc",
            "schi",
        )?)?;
    }
    let config = match &codec {
        b"alac" => {
            let mut a = Cur::new(require_box(alac_box, b"alac", "ALAC sample entry")?);
            a.full_header()?;
            let cookie = a.rest();
            if cookie.len() != 24 && cookie.len() != 48 {
                return Err(bad(format!(
                    "ALAC magic cookie is {} bytes (want 24 or 48)",
                    cookie.len()
                )));
            }
            cookie.to_vec()
        }
        b"mp4a" => parse_esds(require_box(esds_box, b"esds", "AAC sample entry")?)?,
        b"ec-3" => dec3_box.map(<[u8]>::to_vec).unwrap_or_default(),
        _ => return Err(unsupported_codec(codec)),
    };
    Ok(SampleEntry {
        codec,
        config,
        channels,
        tenc,
    })
}

/// ISO/IEC 14496-1 descriptor tags inside 'esds'.
const ES_DESCRIPTOR: u8 = 0x03;
const DECODER_CONFIG: u8 = 0x04;
const DECODER_SPECIFIC_INFO: u8 = 0x05;
/// objectTypeIndication for ISO/IEC 14496-3 (MPEG-4) audio.
const MPEG4_AUDIO: u8 = 0x40;

/// 'esds' → the DecoderSpecificInfo bytes (the AudioSpecificConfig).
fn parse_esds(body: &[u8]) -> Result<Vec<u8>> {
    let mut c = Cur::new(body);
    c.full_header()?;
    let mut es = Cur::new(descriptor(&mut c, ES_DESCRIPTOR)?);
    es.skip(2)?; // ES_ID
    let flags = es.u8()?;
    if flags & 0x80 != 0 {
        es.skip(2)?; // dependsOn_ES_ID
    }
    if flags & 0x40 != 0 {
        let len = es.u8()?;
        es.skip(usize::from(len))?; // URL
    }
    if flags & 0x20 != 0 {
        es.skip(2)?; // OCR_ES_Id
    }
    let mut dc = Cur::new(descriptor(&mut es, DECODER_CONFIG)?);
    let object_type = dc.u8()?;
    if object_type != MPEG4_AUDIO {
        return Err(Error::Unavailable(format!(
            "esds object type 0x{object_type:02x} (only MPEG-4 audio is supported)"
        )));
    }
    dc.skip(12)?; // streamType, bufferSizeDB, maxBitrate, avgBitrate
    let asc = descriptor(&mut dc, DECODER_SPECIFIC_INFO)?;
    if asc.len() < 2 {
        return Err(bad("AudioSpecificConfig shorter than 2 bytes"));
    }
    Ok(asc.to_vec())
}

/// Reads one descriptor (tag, 1–4 byte expandable size, body) at the cursor,
/// skipping descriptors with other tags. Errors if none with `want` remains.
fn descriptor<'a>(c: &mut Cur<'a>, want: u8) -> Result<&'a [u8]> {
    while c.remaining() > 0 {
        let tag = c.u8()?;
        let mut len = 0usize;
        for i in 0..4 {
            let b = c.u8()?;
            len = len << 7 | usize::from(b & 0x7f);
            if b & 0x80 == 0 {
                break;
            }
            if i == 3 {
                return Err(bad("esds descriptor size longer than 4 bytes"));
            }
        }
        let body = c.bytes(len)?;
        if tag == want {
            return Ok(body);
        }
    }
    Err(bad(format!("esds has no descriptor with tag {want}")))
}

/// None when the track is marked unprotected.
fn parse_tenc(body: &[u8]) -> Result<Option<Tenc>> {
    let mut c = Cur::new(body);
    let (version, _) = c.full_header()?;
    c.skip(1)?;
    let pattern = c.u8()?;
    let (crypt_blocks, skip_blocks) = if version == 0 {
        (0, 0)
    } else {
        (pattern >> 4, pattern & 0x0f)
    };
    let is_protected = c.u8()?;
    let per_sample_iv_size = c.u8()?;
    let kid = c.array::<16>()?;
    if !matches!(per_sample_iv_size, 0 | 8 | 16) {
        return Err(bad(format!("tenc per-sample IV size {per_sample_iv_size}")));
    }
    if is_protected == 0 {
        return Ok(None);
    }
    let mut constant_iv = Vec::new();
    if per_sample_iv_size == 0 {
        let n = c.u8()? as usize;
        constant_iv = c.bytes(n)?.to_vec();
    }
    Ok(Some(Tenc {
        crypt_blocks,
        skip_blocks,
        per_sample_iv_size,
        constant_iv,
        kid,
    }))
}

#[derive(Default)]
struct Tfhd {
    track_id: u32,
    base_data_offset: Option<u64>,
    sample_description_index: Option<u32>,
    default_sample_duration: Option<u32>,
    default_sample_size: Option<u32>,
}

struct Trun<'a> {
    data_offset: Option<i32>,
    count: usize,
    flags: u32,
    /// Sample flags and composition time offset, neither needed by this reader.
    trailing_bytes: usize,
    entries: &'a [u8],
}

#[derive(Clone, Copy)]
struct RawSenc<'a> {
    flags: u32,
    /// Overridden IV size (PIFF flag 0x1).
    iv_size: Option<u8>,
    /// From sample_count on.
    body: &'a [u8],
}

struct Traf<'a> {
    tfhd: Tfhd,
    decode_time: Option<u64>,
    /// Inline slot for the common single-trun fragment; extra truns spill to `extra_truns`.
    first_trun: Option<Trun<'a>>,
    extra_truns: Vec<Trun<'a>>,
    senc: Option<RawSenc<'a>>,
}

impl<'a> Traf<'a> {
    fn truns(&self) -> impl Iterator<Item = &Trun<'a>> {
        self.first_trun.iter().chain(&self.extra_truns)
    }
}

fn parse_traf(body: &[u8]) -> Result<Traf<'_>> {
    let (mut tfhd, mut decode_time, mut first_trun, mut extra_truns, mut senc) =
        (None, None, None, Vec::new(), None);
    for_each_child(body, |typ, body| {
        match &typ {
            b"tfhd" if tfhd.is_none() => tfhd = Some(parse_tfhd(body)?),
            b"tfdt" => {
                let mut c = Cur::new(body);
                let (v, _) = c.full_header()?;
                decode_time = Some(if v == 1 {
                    c.u64()?
                } else {
                    u64::from(c.u32()?)
                });
            }
            b"trun" => {
                let trun = parse_trun(body)?;
                if first_trun.is_none() {
                    first_trun = Some(trun);
                } else {
                    extra_truns.push(trun);
                }
            }
            b"senc" if senc.is_none() => {
                let mut c = Cur::new(body);
                let (_, flags) = c.full_header()?;
                senc = Some(RawSenc {
                    flags,
                    iv_size: None,
                    body: c.rest(),
                });
            }
            b"uuid" if senc.is_none() && body.starts_with(&PIFF_SENC) => {
                let mut c = Cur::new(&body[16..]);
                let (_, flags) = c.full_header()?;
                let mut iv_size = None;
                if flags & 1 != 0 {
                    c.skip(3)?; // AlgorithmID
                    iv_size = Some(c.u8()?);
                    c.skip(16)?; // KID
                }
                senc = Some(RawSenc {
                    flags,
                    iv_size,
                    body: c.rest(),
                });
            }
            _ => {}
        }
        Ok(())
    })?;
    let tfhd = tfhd.ok_or_else(|| bad("traf has no 'tfhd' box"))?;
    Ok(Traf {
        tfhd,
        decode_time,
        first_trun,
        extra_truns,
        senc,
    })
}

fn parse_tfhd(body: &[u8]) -> Result<Tfhd> {
    let mut c = Cur::new(body);
    let (_, flags) = c.full_header()?;
    let track_id = c.u32()?;
    let base_data_offset = if flags & 0x01 != 0 {
        Some(c.u64()?)
    } else {
        None
    };
    let mut opt = |bit| -> Result<Option<u32>> {
        if flags & bit != 0 {
            Ok(Some(c.u32()?))
        } else {
            Ok(None)
        }
    };
    let sample_description_index = opt(0x02)?;
    let default_sample_duration = opt(0x08)?;
    let default_sample_size = opt(0x10)?;
    if flags & 0x20 != 0 {
        c.skip(4)?; // default_sample_flags
    }
    // 0x20000 default-base-is-moof and the no-base case both resolve to the moof
    // start for the (single) traf we read.
    Ok(Tfhd {
        track_id,
        base_data_offset,
        sample_description_index,
        default_sample_duration,
        default_sample_size,
    })
}

fn parse_trun(body: &[u8]) -> Result<Trun<'_>> {
    let mut c = Cur::new(body);
    let (_, flags) = c.full_header()?;
    let count = c.u32()? as usize;
    let data_offset = if flags & 0x001 != 0 {
        Some(c.u32()? as i32)
    } else {
        None
    };
    if flags & 0x004 != 0 {
        c.skip(4)?; // first_sample_flags
    }
    let per_sample = 4 * (flags & 0xf00).count_ones() as usize;
    let fits = if per_sample == 0 {
        count <= MAX_SAMPLES
    } else {
        count
            .checked_mul(per_sample)
            .is_some_and(|n| n <= c.remaining())
    };
    if !fits {
        return Err(bad(format!(
            "trun sample count {count} does not fit the box"
        )));
    }
    Ok(Trun {
        data_offset,
        count,
        flags,
        trailing_bytes: 4 * (flags & 0xc00).count_ones() as usize,
        entries: c.rest(),
    })
}
