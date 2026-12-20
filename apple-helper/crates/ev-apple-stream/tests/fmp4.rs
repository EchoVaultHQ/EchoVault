//! fMP4 reader tests on synthetic Apple-style CBCS ALAC and AAC streams.

use std::io::Read;

use aes::cipher::{BlockDecryptMut, BlockEncryptMut, KeyIvInit, generic_array::GenericArray};
use ev_apple_stream::cbcs::decrypt_fragment;
use ev_apple_stream::fmp4::{Fragment, Init, Reader};
use ev_apple_stream::{
    Error, SampleDecryptor,
    catalog::Song,
    hls::{AacVariant, AlacVariant, CbcsMedia},
    stream::{AudioStream, Download, Selected, Track},
};

const KEY: [u8; 16] = *b"0123456789abcdef";
const IV: [u8; 16] = *b"fedcba9876543210";
const KID: [u8; 16] = [7; 16];
const PIFF: [u8; 16] = [
    0xa2, 0x39, 0x4f, 0x52, 0x5a, 0x9b, 0x4f, 0x14, 0xa2, 0x44, 0x6c, 0x42, 0x7c, 0x64, 0x8d, 0xf4,
];

// ---------------------------------------------------------------- box writer

fn bx(typ: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut v = ((body.len() + 8) as u32).to_be_bytes().to_vec();
    v.extend_from_slice(typ);
    v.extend_from_slice(body);
    v
}

fn bx64(typ: &[u8; 4], body: &[u8]) -> Vec<u8> {
    let mut v = 1u32.to_be_bytes().to_vec();
    v.extend_from_slice(typ);
    v.extend_from_slice(&((body.len() + 16) as u64).to_be_bytes());
    v.extend_from_slice(body);
    v
}

fn full(typ: &[u8; 4], version: u8, flags: u32, body: &[u8]) -> Vec<u8> {
    let mut b = (u32::from(version) << 24 | flags).to_be_bytes().to_vec();
    b.extend_from_slice(body);
    bx(typ, &b)
}

fn cat(parts: &[&[u8]]) -> Vec<u8> {
    parts.concat()
}

fn be32(v: u32) -> [u8; 4] {
    v.to_be_bytes()
}

// ---------------------------------------------------------------- synthetic files

fn cookie(rate: u32, bits: u8, channels: u8) -> Vec<u8> {
    let mut c = Vec::new();
    c.extend_from_slice(&be32(4096)); // frameLength
    c.extend_from_slice(&[0, bits, 40, 10, 14, channels]);
    c.extend_from_slice(&255u16.to_be_bytes()); // maxRun
    c.extend_from_slice(&be32(0)); // maxFrameBytes
    c.extend_from_slice(&be32(0)); // avgBitRate
    c.extend_from_slice(&be32(rate));
    c
}

struct Enc {
    crypt: u8,
    skip: u8,
    per_sample_iv: u8,
    scheme: [u8; 4],
}

const APPLE: Enc = Enc {
    crypt: 0,
    skip: 0,
    per_sample_iv: 0,
    scheme: *b"cbcs",
};

/// Audio sample entry: 'enca' (+sinf) or 'alac', ISO layout, entry rate capped at 16 bits.
fn sample_entry(cookie: &[u8], enc: Option<&Enc>) -> Vec<u8> {
    let rate = u32::from_be_bytes(cookie[20..24].try_into().unwrap()).min(48000);
    let mut b = vec![0u8; 6];
    b.extend_from_slice(&1u16.to_be_bytes()); // data_reference_index
    b.extend_from_slice(&[0; 8]); // version, revision, vendor
    b.extend_from_slice(&2u16.to_be_bytes());
    b.extend_from_slice(&16u16.to_be_bytes());
    b.extend_from_slice(&[0; 4]);
    b.extend_from_slice(&be32(rate << 16));
    b.extend_from_slice(&full(b"alac", 0, 0, cookie));
    match enc {
        None => bx(b"alac", &b),
        Some(e) => {
            let mut t = vec![0, e.crypt << 4 | e.skip, 1, e.per_sample_iv];
            t.extend_from_slice(&KID);
            if e.per_sample_iv == 0 {
                t.push(16);
                t.extend_from_slice(&IV);
            }
            let sinf = bx(
                b"sinf",
                &cat(&[
                    &bx(b"frma", b"alac"),
                    &full(b"schm", 0, 0, &cat(&[&e.scheme, &be32(0x10000)])),
                    &bx(b"schi", &full(b"tenc", 1, 0, &t)),
                ]),
            );
            b.extend_from_slice(&sinf);
            bx(b"enca", &b)
        }
    }
}

fn init_with_entries(entries: &[Vec<u8>], track_id: u32, duration: u32) -> Vec<u8> {
    init_with_edits(entries, track_id, duration, None)
}

/// `elst` = a complete 'edts' box to put in the audio 'trak'.
fn init_with_edits(
    entries: &[Vec<u8>],
    track_id: u32,
    duration: u32,
    edts: Option<&[u8]>,
) -> Vec<u8> {
    let mut stsd = be32(entries.len() as u32).to_vec();
    for e in entries {
        stsd.extend_from_slice(e);
    }
    let mut tkhd = vec![0u8; 8];
    tkhd.extend_from_slice(&be32(track_id));
    tkhd.extend_from_slice(&[0; 68]);
    let mdhd = cat(&[&[0; 8], &be32(44100), &be32(duration), &[0x55, 0xc4, 0, 0]]);
    let hdlr = cat(&[&[0; 4], b"soun", &[0; 13]]);
    let stbl = bx(
        b"stbl",
        &cat(&[
            &full(b"stsd", 0, 0, &stsd),
            &full(b"stts", 0, 0, &be32(0)),
            &full(b"stsc", 0, 0, &be32(0)),
            &full(b"stsz", 0, 0, &[0; 8]),
            &full(b"stco", 0, 0, &be32(0)),
        ]),
    );
    let minf = bx(b"minf", &cat(&[&full(b"smhd", 0, 0, &[0; 4]), &stbl]));
    let mdia = bx(
        b"mdia",
        &cat(&[
            &full(b"mdhd", 0, 0, &mdhd),
            &full(b"hdlr", 0, 0, &hdlr),
            &minf,
        ]),
    );
    // A video track first: the reader must pick the audio one.
    let vtrak = bx(
        b"trak",
        &cat(&[
            &full(b"tkhd", 0, 0, &cat(&[&[0; 8], &be32(9), &[0; 68]])),
            &bx(
                b"mdia",
                &cat(&[
                    &full(
                        b"mdhd",
                        0,
                        0,
                        &cat(&[&[0; 8], &be32(90000), &be32(0), &[0; 4]]),
                    ),
                    &full(b"hdlr", 0, 0, &cat(&[&[0; 4], b"vide", &[0; 13]])),
                ]),
            ),
        ]),
    );
    let trak = bx(
        b"trak",
        &cat(&[&full(b"tkhd", 0, 7, &tkhd), edts.unwrap_or_default(), &mdia]),
    );
    let trex = full(
        b"trex",
        0,
        0,
        &cat(&[&be32(track_id), &be32(1), &be32(4096), &be32(0), &be32(0)]),
    );
    let moov = bx(
        b"moov",
        &cat(&[
            &full(b"mvhd", 0, 0, &[0; 96]),
            &vtrak,
            &trak,
            &bx(b"mvex", &trex),
        ]),
    );
    cat(&[
        &bx(b"ftyp", b"iso6\0\0\0\0iso6cmfc"),
        &full(b"pssh", 0, 0, &[0; 20]),
        &moov,
    ])
}

fn apple_init() -> Vec<u8> {
    let e = sample_entry(&cookie(44100, 16, 2), Some(&APPLE));
    init_with_entries(&[e.clone(), e], 1, 441000)
}

/// One trun of a fragment.
struct TrunSpec {
    samples: Vec<Vec<u8>>,
    /// Per-sample durations in the trun; None = tfhd/trex default.
    durations: Option<Vec<u32>>,
}

#[derive(Clone, Copy, PartialEq)]
enum SencKind {
    None,
    Plain,
    Piff,
}

struct FragSpec {
    seq: u32,
    tfdt: Option<u64>,
    truns: Vec<TrunSpec>,
    /// Per sample (in order across truns); senc subsample flag set when Some.
    subsamples: Option<Vec<Vec<(u16, u32)>>>,
    senc: SencKind,
    /// tfhd default_sample_duration.
    tfhd_duration: Option<u32>,
    /// Use an explicit tfhd base_data_offset at this absolute moof offset.
    explicit_base: Option<u64>,
    /// Write the mdat with a 64-bit largesize header.
    large_mdat: bool,
}

impl FragSpec {
    fn simple(seq: u32, tfdt: Option<u64>, truns: Vec<TrunSpec>) -> Self {
        FragSpec {
            seq,
            tfdt,
            truns,
            subsamples: None,
            senc: SencKind::None,
            tfhd_duration: None,
            explicit_base: None,
            large_mdat: false,
        }
    }
}

fn moof(spec: &FragSpec, first_data: u64) -> Vec<u8> {
    let mut tfhd_flags = 0x20000;
    let mut tfhd = be32(1).to_vec();
    if let Some(moof_pos) = spec.explicit_base {
        tfhd_flags = 0x01;
        tfhd.extend_from_slice(&moof_pos.to_be_bytes());
    }
    tfhd_flags |= 0x02;
    tfhd.extend_from_slice(&be32(1));
    if let Some(d) = spec.tfhd_duration {
        tfhd_flags |= 0x08;
        tfhd.extend_from_slice(&be32(d));
    }
    tfhd_flags |= 0x20;
    tfhd.extend_from_slice(&be32(0));
    let mut traf = full(b"tfhd", 0, tfhd_flags, &tfhd);
    if let Some(t) = spec.tfdt {
        traf.extend_from_slice(&full(b"tfdt", 1, 0, &t.to_be_bytes()));
    }
    let mut offset = first_data;
    let mut n = 0;
    for t in &spec.truns {
        let mut flags = 0x001 | 0x200 | 0x004;
        if t.durations.is_some() {
            flags |= 0x100;
        }
        let mut b = cat(&[
            &be32(t.samples.len() as u32),
            &be32(offset as u32),
            &be32(0x0200_0000),
        ]);
        for (i, s) in t.samples.iter().enumerate() {
            if let Some(d) = &t.durations {
                b.extend_from_slice(&be32(d[i]));
            }
            b.extend_from_slice(&be32(s.len() as u32));
            offset += s.len() as u64;
            n += 1;
        }
        traf.extend_from_slice(&full(b"trun", 0, flags, &b));
    }
    if spec.senc != SencKind::None {
        let mut b = be32(n).to_vec();
        let mut flags = 0;
        if let Some(subs) = &spec.subsamples {
            flags = 2;
            for s in subs {
                b.extend_from_slice(&(s.len() as u16).to_be_bytes());
                for &(c, p) in s {
                    b.extend_from_slice(&c.to_be_bytes());
                    b.extend_from_slice(&be32(p));
                }
            }
        }
        traf.extend_from_slice(&full(b"saiz", 0, 0, &cat(&[&[0], &be32(n)])));
        traf.extend_from_slice(&full(b"saio", 0, 0, &cat(&[&be32(1), &be32(0)])));
        match spec.senc {
            SencKind::Plain => traf.extend_from_slice(&full(b"senc", 0, flags, &b)),
            _ => {
                let mut u = PIFF.to_vec();
                u.extend_from_slice(&(flags).to_be_bytes());
                u.extend_from_slice(&b);
                traf.extend_from_slice(&bx(b"uuid", &u));
            }
        }
        traf.extend_from_slice(&full(b"sbgp", 0, 0, &cat(&[b"seig", &be32(0)])));
    }
    bx(
        b"moof",
        &cat(&[&full(b"mfhd", 0, 0, &be32(spec.seq)), &bx(b"traf", &traf)]),
    )
}

/// moof+mdat bytes for a fragment whose moof starts at absolute offset `at`.
fn fragment(spec: &FragSpec, at: u64) -> Vec<u8> {
    let hdr = if spec.large_mdat { 16 } else { 8 };
    let len = moof(spec, 0).len() as u64;
    let rel = len + hdr;
    // default-base-is-moof: relative to the moof; explicit base: relative to that base.
    let first = match spec.explicit_base {
        Some(base) => at + rel - base,
        None => rel,
    };
    let m = moof(spec, first);
    let payload: Vec<u8> = spec.truns.iter().flat_map(|t| t.samples.concat()).collect();
    let mdat = if spec.large_mdat {
        bx64(b"mdat", &payload)
    } else {
        bx(b"mdat", &payload)
    };
    cat(&[&m, &mdat])
}

fn sample(seed: u8, len: usize) -> Vec<u8> {
    (0..len)
        .map(|i| seed.wrapping_mul(31).wrapping_add(i as u8 ^ 0x5a))
        .collect()
}

fn read_all<R: Read>(r: R) -> ev_apple_stream::Result<(Init, Vec<Fragment>, u64)> {
    let (mut reader, init) = Reader::new(r)?;
    let mut frags = Vec::new();
    while let Some(f) = reader.next_fragment()? {
        frags.push(f);
    }
    Ok((init, frags, reader.position()))
}

/// Reader that hands out one byte per read call.
struct Trickle<'a>(&'a [u8]);

impl Read for Trickle<'_> {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if self.0.is_empty() || buf.is_empty() {
            return Ok(0);
        }
        buf[0] = self.0[0];
        self.0 = &self.0[1..];
        Ok(1)
    }
}

// ---------------------------------------------------------------- crypto helpers

/// Independent CBCS encryptor (ISO/IEC 23001-7 10.4): within each protected
/// range, 16-byte blocks follow the crypt/skip pattern, a partial crypt group
/// and the sub-block tail stay clear, and the CBC chain restarts per range.
fn encrypt_range(data: &mut [u8], crypt: usize, skip: usize) {
    let mut enc = cbc::Encryptor::<aes::Aes128>::new(&KEY.into(), &IV.into());
    let (c, s) = if skip == 0 { (1, 0) } else { (crypt, skip) };
    let blocks = data.len() / 16;
    for i in 0..blocks {
        let p = i % (c + s);
        let group_start = i - p;
        if p < c && (group_start + c) <= blocks {
            enc.encrypt_block_mut(GenericArray::from_mut_slice(&mut data[i * 16..i * 16 + 16]));
        }
    }
}

fn encrypt_sample(sample: &mut [u8], subs: &[(u16, u32)], crypt: usize, skip: usize) {
    if subs.is_empty() {
        return encrypt_range(sample, crypt, skip);
    }
    let mut pos = 0;
    for &(c, p) in subs {
        pos += c as usize;
        encrypt_range(&mut sample[pos..pos + p as usize], crypt, skip);
        pos += p as usize;
    }
}

#[derive(Default)]
struct Soft {
    calls: Vec<usize>,
    warmups: std::sync::Arc<std::sync::atomic::AtomicUsize>,
}

impl SampleDecryptor for Soft {
    fn warm_key(&self, _: &str, _: &str) {
        self.warmups
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    }

    fn open_key(&mut self, _adam_id: &str, _key_uri: &str) -> ev_apple_stream::Result<()> {
        Ok(())
    }
    fn decrypt(&mut self, data: &mut [u8]) -> ev_apple_stream::Result<()> {
        if data.is_empty() || !data.len().is_multiple_of(16) {
            return Err(Error::Decrypt(format!("bad run length {}", data.len())));
        }
        self.calls.push(data.len());
        let mut dec = cbc::Decryptor::<aes::Aes128>::new(&KEY.into(), &IV.into());
        for b in data.as_chunks_mut::<16>().0 {
            dec.decrypt_block_mut(GenericArray::from_mut_slice(b));
        }
        Ok(())
    }
}

// ---------------------------------------------------------------- AAC

/// Apple Music's AAC-LC 44.1 kHz stereo DecoderSpecificInfo: the 2-byte
/// AudioSpecificConfig followed by 6 stray bytes (a copy of an SLConfigDescriptor).
const APPLE_ASC: [u8; 8] = [0x12, 0x10, 0x06, 0x80, 0x80, 0x80, 0x01, 0x02];

/// MPEG-4 descriptor with Apple's 4-byte expandable size.
fn descr(tag: u8, body: &[u8]) -> Vec<u8> {
    let n = body.len();
    let mut d = vec![
        tag,
        0x80 | (n >> 21) as u8 & 0x7f,
        0x80 | (n >> 14) as u8 & 0x7f,
        0x80 | (n >> 7) as u8 & 0x7f,
        n as u8 & 0x7f,
    ];
    d.extend_from_slice(body);
    d
}

fn esds(object_type: u8, asc: &[u8]) -> Vec<u8> {
    let config = cat(&[
        &[object_type, 0x15, 0, 0, 0],
        &be32(351_000),
        &be32(252_360),
        &descr(5, asc),
    ]);
    let es = cat(&[&[0, 1, 0], &descr(4, &config), &descr(6, &[2])]);
    full(b"esds", 0, 0, &descr(3, &es))
}

/// 'mp4a' sample entry (or 'enca' with frma 'mp4a'), version 0, entry rate 44100.
fn aac_entry(esds: &[u8], enc: Option<&Enc>) -> Vec<u8> {
    let mut b = vec![0u8; 6];
    b.extend_from_slice(&1u16.to_be_bytes());
    b.extend_from_slice(&[0; 8]);
    b.extend_from_slice(&2u16.to_be_bytes());
    b.extend_from_slice(&16u16.to_be_bytes());
    b.extend_from_slice(&[0; 4]);
    b.extend_from_slice(&be32(44100 << 16));
    b.extend_from_slice(esds);
    match enc {
        None => bx(b"mp4a", &b),
        Some(e) => {
            let mut t = vec![0, e.crypt << 4 | e.skip, 1, e.per_sample_iv];
            t.extend_from_slice(&KID);
            if e.per_sample_iv == 0 {
                t.push(16);
                t.extend_from_slice(&IV);
            }
            b.extend_from_slice(&bx(
                b"sinf",
                &cat(&[
                    &bx(b"frma", b"mp4a"),
                    &full(b"schm", 0, 0, &cat(&[&e.scheme, &be32(0x10000)])),
                    &bx(b"schi", &full(b"tenc", 1, 0, &t)),
                ]),
            ));
            bx(b"enca", &b)
        }
    }
}

/// 'edts' with one 'elst' (version 0 or 1) of (segment_duration, media_time) edits.
fn edts(version: u8, edits: &[(u64, i64)]) -> Vec<u8> {
    let mut b = be32(edits.len() as u32).to_vec();
    for &(dur, time) in edits {
        if version == 1 {
            b.extend_from_slice(&dur.to_be_bytes());
            b.extend_from_slice(&time.to_be_bytes());
        } else {
            b.extend_from_slice(&be32(dur as u32));
            b.extend_from_slice(&(time as i32).to_be_bytes());
        }
        b.extend_from_slice(&be32(0x10000));
    }
    bx(b"edts", &full(b"elst", version, 0, &b))
}

fn apple_aac_init() -> Vec<u8> {
    let e = aac_entry(&esds(0x40, &APPLE_ASC), Some(&APPLE));
    init_with_edits(&[e.clone(), e], 1, 0, Some(&edts(0, &[(0, 2112)])))
}

fn aac_init(asc: &[u8]) -> ev_apple_stream::Result<Init> {
    let file = init_with_entries(&[aac_entry(&esds(0x40, asc), None)], 1, 0);
    Reader::new(&file[..]).map(|(_, init)| init)
}

#[test]
fn parses_apple_encrypted_aac_init() {
    let (_, init) = Reader::new(&apple_aac_init()[..]).unwrap();
    assert_eq!(&init.codec, b"mp4a");
    assert_eq!(init.codec_config, APPLE_ASC);
    assert_eq!((init.sample_rate, init.channels, init.bits), (44100, 2, 16));
    assert_eq!((init.timescale, init.priming), (44100, 2112));
    let tenc = init.tenc.unwrap();
    assert_eq!(
        (tenc.crypt_blocks, tenc.skip_blocks, tenc.per_sample_iv_size),
        (0, 0, 0)
    );
    assert_eq!(tenc.constant_iv, IV);
}

#[test]
fn aac_format_comes_from_the_audio_specific_config() {
    // 48 kHz stereo (index 3), 22.05 kHz mono (index 7).
    let init = aac_init(&[0x11, 0x90]).unwrap();
    assert_eq!((init.sample_rate, init.channels, init.bits), (48000, 2, 16));
    assert!(init.tenc.is_none() && init.priming == 0);
    let init = aac_init(&[0x13, 0x88]).unwrap();
    assert_eq!((init.sample_rate, init.channels), (22050, 1));
    // Explicit 24-bit rate (index 15): 32000 Hz, stereo.
    let init = aac_init(&[0x17, 0x80, 0x3e, 0x80, 0x10]).unwrap();
    assert_eq!((init.sample_rate, init.channels), (32000, 2));
    // Channel configuration 0 (PCE) falls back to the sample entry's 2.
    let init = aac_init(&[0x12, 0x00]).unwrap();
    assert_eq!(init.channels, 2);
    // 7 = 7.1.
    assert_eq!(aac_init(&[0x12, 0x38]).unwrap().channels, 8);
    // ffmpeg's ASC with an explicit "no SBR" sync extension.
    let init = aac_init(&[0x12, 0x10, 0x56, 0xe5, 0x00]).unwrap();
    assert_eq!(init.codec_config, [0x12, 0x10, 0x56, 0xe5, 0x00]);
}

#[test]
fn non_lc_aac_and_other_codecs_are_unavailable() {
    for (asc, what) in [
        (&[0x2b, 0x92, 0x08, 0x00][..], "HE-AAC (SBR, object type 5)"),
        (
            &[0xeb, 0x8a, 0x08, 0x00][..],
            "HE-AAC v2 (PS, object type 29)",
        ),
        (&[0x0a, 0x10][..], "AAC Main"),
        (&[0xf8, 0x02, 0x10][..], "escaped object type 32+"),
    ] {
        assert!(
            matches!(aac_init(asc), Err(Error::Unavailable(_))),
            "{what}"
        );
    }
    // MP3 in MP4 (objectTypeIndication 0x6b).
    let file = init_with_entries(&[aac_entry(&esds(0x6b, &[0x12, 0x10]), None)], 1, 0);
    assert!(matches!(Reader::new(&file[..]), Err(Error::Unavailable(_))));
    // An AC-3 sample entry.
    let mut ac3 = aac_entry(&[], None);
    ac3[4..8].copy_from_slice(b"ac-3");
    let file = init_with_entries(&[ac3], 1, 0);
    assert!(matches!(Reader::new(&file[..]), Err(Error::Unavailable(_))));
}

#[test]
fn malformed_aac_configs_are_mp4_errors() {
    for (asc, what) in [
        (&[0x12][..], "1-byte ASC"),
        (&[0x17, 0x80][..], "explicit rate cut short"),
        (&[0x16, 0x90][..], "reserved rate index 13"),
        (&[0x17, 0x80, 0x00, 0x00, 0x10][..], "explicit rate 0"),
    ] {
        assert!(matches!(aac_init(asc), Err(Error::Mp4(_))), "{what}");
    }
    // A reserved channel configuration (15) falls back to the sample entry.
    assert_eq!(aac_init(&[0x12, 0x78]).unwrap().channels, 2);
    // mp4a without esds; esds cut inside a descriptor; a 5-byte size field.
    let file = init_with_entries(&[aac_entry(&[], None)], 1, 0);
    assert!(matches!(Reader::new(&file[..]), Err(Error::Mp4(_))));
    let good = esds(0x40, &APPLE_ASC);
    for cut in 12..good.len() {
        let mut e = good[..cut].to_vec();
        e[..4].copy_from_slice(&be32(cut as u32));
        let file = init_with_entries(&[aac_entry(&e, None)], 1, 0);
        assert!(
            matches!(Reader::new(&file[..]), Err(Error::Mp4(_))),
            "esds cut at {cut}"
        );
    }
    let long = full(b"esds", 0, 0, &[3, 0x80, 0x80, 0x80, 0x80, 0x01, 0]);
    let file = init_with_entries(&[aac_entry(&long, None)], 1, 0);
    assert!(matches!(Reader::new(&file[..]), Err(Error::Mp4(_))));
}

#[test]
fn esds_optional_fields_and_extra_descriptors_are_skipped() {
    // ES_Descriptor with streamDependence, URL and OCR flags set.
    let config = cat(&[
        &[0x40, 0x15, 0, 0, 0],
        &be32(0),
        &be32(0),
        &descr(5, &[0x11, 0x90]),
    ]);
    let es = cat(&[
        &[0, 1, 0xe0, 0, 7, 3],
        b"abc",
        &[0, 9],
        &descr(4, &config),
        &descr(6, &[2]),
    ]);
    // An unrelated descriptor before the ES_Descriptor.
    let esds = full(
        b"esds",
        0,
        0,
        &cat(&[&descr(0x0e, &[1, 2]), &descr(3, &es)]),
    );
    let file = init_with_entries(&[aac_entry(&esds, None)], 1, 0);
    let (_, init) = Reader::new(&file[..]).unwrap();
    assert_eq!(init.codec_config, [0x11, 0x90]);
    assert_eq!(init.sample_rate, 48000);
}

#[test]
fn edit_list_priming() {
    let entry = aac_entry(&esds(0x40, &[0x12, 0x10]), None);
    let priming = |edts: &[u8]| {
        let file = init_with_edits(std::slice::from_ref(&entry), 1, 0, Some(edts));
        Reader::new(&file[..]).map(|(_, init)| init.priming)
    };
    assert_eq!(priming(&edts(0, &[(0, 2112)])).unwrap(), 2112);
    // An empty edit (a presentation delay) first, then the real one.
    assert_eq!(priming(&edts(1, &[(500, -1), (0, 1024)])).unwrap(), 1024);
    assert_eq!(priming(&edts(0, &[(500, -1)])).unwrap(), 0);
    assert_eq!(priming(&edts(0, &[])).unwrap(), 0);
    // An 'edts' without 'elst' is ignored; a short elst is an error.
    assert_eq!(priming(&bx(b"edts", &[])).unwrap(), 0);
    let short = bx(b"edts", &full(b"elst", 0, 0, &be32(2)));
    assert!(matches!(priming(&short), Err(Error::Mp4(_))));
}

/// Apple's AAC senc: one subsample per sample, (0 clear, whole sample protected).
#[test]
fn apple_aac_fragment_decrypts_with_clear_tails() {
    let mut file = apple_aac_init();
    let lens = [23usize, 108, 433, 16, 15, 371];
    let plain: Vec<Vec<u8>> = lens
        .iter()
        .enumerate()
        .map(|(i, &n)| sample(i as u8 + 40, n))
        .collect();
    let subs: Vec<Vec<(u16, u32)>> = lens.iter().map(|&n| vec![(0, n as u32)]).collect();
    let mut enc = plain.clone();
    for (s, sub) in enc.iter_mut().zip(&subs) {
        encrypt_sample(s, sub, 0, 0);
    }
    let mut spec = FragSpec::simple(
        1,
        Some(0),
        vec![TrunSpec {
            samples: enc.clone(),
            durations: None,
        }],
    );
    spec.subsamples = Some(subs);
    spec.senc = SencKind::Plain;
    spec.tfhd_duration = Some(1024);
    let at = file.len() as u64;
    file.extend_from_slice(&fragment(&spec, at));

    let (init, mut frags, _) = read_all(&file[..]).unwrap();
    assert_eq!(frags.len(), 1);
    let f = &mut frags[0];
    assert!(f.samples.iter().all(|s| s.duration == 1024));
    let mut soft = Soft::default();
    decrypt_fragment(&mut soft, &init, f).unwrap();
    for (s, want) in f.samples.iter().zip(&plain) {
        assert_eq!(&f.data[s.range.clone()], &want[..]);
    }
    // One CBC run per sample of 16 bytes or more, the partial tail left clear.
    assert_eq!(soft.calls, [16, 96, 432, 16, 368]);
}

// ---------------------------------------------------------------- tests

#[test]
fn parses_encrypted_init() {
    let (_, init) = Reader::new(&apple_init()[..]).unwrap();
    assert_eq!(init.track_id, 1);
    assert_eq!(init.timescale, 44100);
    assert_eq!(init.duration, 441000);
    assert_eq!(&init.codec, b"alac");
    assert_eq!(init.codec_config, cookie(44100, 16, 2));
    assert_eq!((init.sample_rate, init.bits, init.channels), (44100, 16, 2));
    assert_eq!(
        (init.default_sample_duration, init.default_sample_size),
        (4096, 0)
    );
    let tenc = init.tenc.unwrap();
    assert_eq!(
        (tenc.crypt_blocks, tenc.skip_blocks, tenc.per_sample_iv_size),
        (0, 0, 0)
    );
    assert_eq!(tenc.constant_iv, IV);
    assert_eq!(tenc.kid, KID);
}

#[test]
fn hires_rate_comes_from_cookie() {
    let c = cookie(192000, 24, 2);
    let file = init_with_entries(&[sample_entry(&c, None)], 3, 0);
    let (_, init) = Reader::new(&file[..]).unwrap();
    assert_eq!(
        (init.sample_rate, init.bits, init.channels),
        (192000, 24, 2)
    );
    assert_eq!(init.track_id, 3);
    assert!(init.tenc.is_none());
}

/// The cookie must be what Symphonia's isomp4 demuxer passes as ALAC
/// extra_data: the 'alac' FullBox payload after version/flags. Take the real
/// sample entry from Symphonia-tested fixtures and wrap it in an fMP4 init.
#[test]
fn cookie_matches_symphonia_extra_data_on_real_files() {
    for (name, rate, bits) in [("44100-16.m4a", 44100, 16), ("192000-24.m4a", 192000, 24)] {
        let path = format!(
            "{}/../ev-apple-audio/tests/fixtures/{name}",
            env!("CARGO_MANIFEST_DIR")
        );
        let file = std::fs::read(&path).unwrap();
        // stsd FullBox body: version/flags, entry_count, then the 'alac' sample entry.
        let stsd = file.windows(4).position(|w| w == b"stsd").unwrap() - 4;
        let entry_start = stsd + 16;
        let entry_len =
            u32::from_be_bytes(file[entry_start..entry_start + 4].try_into().unwrap()) as usize;
        let entry = &file[entry_start..entry_start + entry_len];
        assert_eq!(&entry[4..8], b"alac");
        // The magic cookie box nested at the end of the entry.
        let inner = entry[8..].windows(4).position(|w| w == b"alac").unwrap() + 8 - 4;
        let inner_len = u32::from_be_bytes(entry[inner..inner + 4].try_into().unwrap()) as usize;
        let symphonia_extra_data = &entry[inner + 12..inner + inner_len];

        let (_, init) = Reader::new(&init_with_entries(&[entry.to_vec()], 1, 0)[..]).unwrap();
        assert_eq!(init.codec_config, symphonia_extra_data, "{name}");
        assert_eq!(init.codec_config.len(), 24);
        assert_eq!(
            (init.sample_rate, init.bits, init.channels),
            (rate, bits, 2),
            "{name}"
        );
    }
}

/// (file, plaintext samples, subsamples per sample)
type Stream = (Vec<u8>, Vec<Vec<u8>>, Vec<Vec<(u16, u32)>>);

fn apple_stream() -> Stream {
    let mut file = apple_init();
    let mut plain = Vec::new();
    let mut all_subs = Vec::new();
    for (f, (seq, tfdt)) in [(1u32, Some(0u64)), (2, None)].into_iter().enumerate() {
        let mut truns = Vec::new();
        let mut subs = Vec::new();
        for t in 0..3 {
            let mut samples = Vec::new();
            for s in 0..(2 + t) {
                let len = 40 + 37 * s + 101 * t + 13 * f;
                samples.push(sample((f * 50 + t * 10 + s) as u8, len));
                // Clear ALAC frame header, then protected data with a non-16 tail.
                subs.push(vec![(5, (len - 5) as u32)]);
            }
            truns.push(TrunSpec {
                samples,
                durations: (t == 1).then(|| vec![1000, 2000, 3000]),
            });
        }
        // A whole-sample-protected entry and a two-range entry.
        subs[0] = vec![];
        subs[1] = vec![(2, 16), (3, subs[1][0].1 - 21)];
        let mut spec = FragSpec::simple(seq, tfdt, truns);
        spec.senc = if f == 0 {
            SencKind::Plain
        } else {
            SencKind::Piff
        };
        spec.subsamples = Some(subs.clone());
        for t in &spec.truns {
            plain.extend(t.samples.iter().cloned());
        }
        all_subs.extend(subs);
        file.extend_from_slice(&bx(b"styp", b"msdh\0\0\0\0msdhmsix"));
        file.extend_from_slice(&full(b"prft", 1, 0, &[0; 16]));
        // Encrypt each sample in place inside the built fragment.
        let at = file.len() as u64;
        let mut frag = fragment(&spec, at);
        let payload_at = frag.len()
            - spec
                .truns
                .iter()
                .map(|t| t.samples.concat().len())
                .sum::<usize>();
        let mut p = payload_at;
        let base = all_subs.len() - spec.subsamples.as_ref().unwrap().len();
        for (i, s) in spec.truns.iter().flat_map(|t| &t.samples).enumerate() {
            encrypt_sample(&mut frag[p..p + s.len()], &all_subs[base + i], 0, 0);
            p += s.len();
        }
        file.extend_from_slice(&frag);
    }
    file.extend_from_slice(&bx(b"free", &[0; 3]));
    (file, plain, all_subs)
}

#[test]
fn two_fragments_many_truns_decrypt_to_plaintext() {
    let (file, plain, subs) = apple_stream();
    let (init, mut frags, pos) = read_all(&file[..]).unwrap();
    assert_eq!(pos, file.len() as u64);
    assert_eq!(frags.len(), 2);
    assert_eq!(frags.iter().map(|f| f.sequence).collect::<Vec<_>>(), [1, 2]);

    // trun 0: trex default 4096 x2; trun 1: explicit 1000/2000/3000; trun 2: 4096 x4.
    let durations: Vec<u32> = frags[0].samples.iter().map(|s| s.duration).collect();
    assert_eq!(
        durations,
        [4096, 4096, 1000, 2000, 3000, 4096, 4096, 4096, 4096]
    );
    assert_eq!(frags[0].decode_time, 0);
    // No tfdt in fragment 2: continues from fragment 1.
    assert_eq!(
        frags[1].decode_time,
        u64::from(durations.iter().sum::<u32>())
    );

    // Ranges tile the mdat payload in order.
    for f in &frags {
        let mut next = 0;
        for s in &f.samples {
            assert_eq!(s.range.start, next);
            next = s.range.end;
            assert!(s.iv.is_empty());
        }
        assert_eq!(next, f.data.len());
    }
    let got_subs: Vec<_> = frags
        .iter()
        .flat_map(|f| f.samples.iter().map(|s| s.subsamples.clone()))
        .collect();
    assert_eq!(got_subs, subs);

    let mut dec = Soft::default();
    for f in &mut frags {
        decrypt_fragment(&mut dec, &init, f).unwrap();
    }
    let got: Vec<Vec<u8>> = frags
        .iter()
        .flat_map(|f| f.samples.iter().map(|s| f.data[s.range.clone()].to_vec()))
        .collect();
    assert_eq!(got, plain);
    // One decrypt call per protected range of at least 16 bytes, truncated to 16.
    let expect: Vec<usize> = subs
        .iter()
        .zip(&plain)
        .flat_map(|(ss, p)| {
            if ss.is_empty() {
                vec![p.len() & !15]
            } else {
                ss.iter().map(|&(_, n)| n as usize & !15).collect()
            }
        })
        .filter(|&n| n > 0)
        .collect();
    assert_eq!(dec.calls, expect);
}

#[test]
fn one_byte_reads_give_identical_result() {
    let (file, _, _) = apple_stream();
    let whole = read_all(&file[..]).unwrap();
    let trickled = read_all(Trickle(&file)).unwrap();
    assert_eq!(whole.1.len(), 2);
    assert_eq!(whole, trickled);
}

#[test]
fn explicit_base_offset_and_largesize_mdat() {
    let mut file = init_with_entries(&[sample_entry(&cookie(48000, 24, 2), None)], 1, 0);
    let at = file.len() as u64;
    let mut spec = FragSpec::simple(
        7,
        Some(1 << 40),
        vec![
            TrunSpec {
                samples: vec![sample(1, 20), sample(2, 30)],
                durations: None,
            },
            TrunSpec {
                samples: vec![sample(3, 7)],
                durations: None,
            },
        ],
    );
    // Absolute base at the start of the file.
    spec.explicit_base = Some(0);
    spec.large_mdat = true;
    spec.tfhd_duration = Some(1152);
    file.extend_from_slice(&fragment(&spec, at));
    let (init, frags, _) = read_all(&file[..]).unwrap();
    assert!(init.tenc.is_none());
    let f = &frags[0];
    assert_eq!(f.decode_time, 1 << 40);
    assert_eq!(f.samples.len(), 3);
    assert!(f.samples.iter().all(|s| s.duration == 1152));
    assert_eq!(&f.data[f.samples[2].range.clone()], &sample(3, 7)[..]);
}

#[test]
fn resume_reads_fragments_mid_file() {
    let (file, _, _) = apple_stream();
    let (init, frags, _) = read_all(&file[..]).unwrap();
    // Start right at the second fragment's styp box.
    let (mut reader, _) = Reader::new(&file[..]).unwrap();
    reader.next_fragment().unwrap().unwrap();
    let at = reader.position();
    let mut resumed = Reader::resume(&file[at as usize..], init, at);
    let second = resumed.next_fragment().unwrap().unwrap();
    assert_eq!(second.samples, frags[1].samples);
    assert_eq!(second.data, frags[1].data);
    assert!(resumed.next_fragment().unwrap().is_none());
}

#[test]
fn constant_iv_without_senc_is_full_sample() {
    let mut file = apple_init();
    let at = file.len() as u64;
    let mut s = sample(9, 50);
    let plain = s.clone();
    encrypt_range(&mut s, 0, 0);
    let spec = FragSpec::simple(
        1,
        Some(0),
        vec![TrunSpec {
            samples: vec![s],
            durations: None,
        }],
    );
    file.extend_from_slice(&fragment(&spec, at));
    let (init, mut frags, _) = read_all(&file[..]).unwrap();
    assert!(frags[0].samples[0].subsamples.is_empty());
    let mut dec = Soft::default();
    decrypt_fragment(&mut dec, &init, &mut frags[0]).unwrap();
    assert_eq!(frags[0].data, plain);
    assert_eq!(dec.calls, [48]);
}

fn expect_mp4_err(file: &[u8], what: &str) {
    match read_all(file) {
        Err(Error::Mp4(_) | Error::Unavailable(_)) => {}
        other => panic!("{what}: expected an mp4 error, got {other:?}"),
    }
}

#[test]
fn per_sample_iv_requires_senc() {
    let enc = Enc {
        crypt: 1,
        skip: 9,
        per_sample_iv: 16,
        scheme: *b"cbcs",
    };
    let mut file = init_with_entries(&[sample_entry(&cookie(44100, 16, 2), Some(&enc))], 1, 0);
    let at = file.len() as u64;
    let spec = FragSpec::simple(
        1,
        Some(0),
        vec![TrunSpec {
            samples: vec![sample(1, 64)],
            durations: None,
        }],
    );
    file.extend_from_slice(&fragment(&spec, at));
    expect_mp4_err(&file, "per-sample IV without senc");
}

#[test]
fn senc_count_mismatch_is_an_error() {
    let mut file = apple_init();
    let at = file.len() as u64;
    let mut spec = FragSpec::simple(
        1,
        Some(0),
        vec![TrunSpec {
            samples: vec![sample(1, 64), sample(2, 64), sample(3, 64)],
            durations: None,
        }],
    );
    spec.senc = SencKind::Plain;
    spec.subsamples = Some(vec![vec![(5, 59)], vec![(5, 59)]]);
    // The senc writer uses the sample count from the truns; patch it to 2.
    let mut frag = fragment(&spec, at);
    let senc = frag.windows(4).position(|w| w == b"senc").unwrap();
    frag[senc + 8..senc + 12].copy_from_slice(&be32(2));
    file.extend_from_slice(&frag);
    expect_mp4_err(&file, "senc with 2 entries for 3 samples");
}

#[test]
fn trun_past_mdat_is_an_error() {
    let mut file = apple_init();
    let at = file.len() as u64;
    let mut spec = FragSpec::simple(
        1,
        Some(0),
        vec![TrunSpec {
            samples: vec![sample(1, 64)],
            durations: None,
        }],
    );
    spec.senc = SencKind::Plain;
    let mut frag = fragment(&spec, at);
    // Grow the trun sample size by one byte.
    let trun = frag.windows(4).position(|w| w == b"trun").unwrap();
    let size_at = trun + 4 + 4 + 4 + 4 + 4;
    frag[size_at..size_at + 4].copy_from_slice(&be32(65));
    file.extend_from_slice(&frag);
    expect_mp4_err(&file, "sample past mdat");

    // And a data offset pointing before the mdat payload.
    let mut file = apple_init();
    let mut frag = fragment(&spec, at);
    frag[trun + 12..trun + 16].copy_from_slice(&be32(4));
    file.extend_from_slice(&frag);
    expect_mp4_err(&file, "sample inside moof");
}

#[test]
fn unsupported_scheme_and_oversized_boxes() {
    let cenc = Enc {
        crypt: 0,
        skip: 0,
        per_sample_iv: 8,
        scheme: *b"cenc",
    };
    let file = init_with_entries(&[sample_entry(&cookie(44100, 16, 2), Some(&cenc))], 1, 0);
    expect_mp4_err(&file, "cenc scheme");

    let mut huge = 0x0400_0009u32.to_be_bytes().to_vec(); // 64 MiB + 1
    huge.extend_from_slice(b"moov");
    expect_mp4_err(&huge, "box over 64 MiB");
    let mut huge = 1u32.to_be_bytes().to_vec();
    huge.extend_from_slice(b"free");
    huge.extend_from_slice(&u64::MAX.to_be_bytes());
    expect_mp4_err(&huge, "largesize over 64 MiB");
    expect_mp4_err(&cat(&[&be32(4), b"ftyp"]), "size below header");
    expect_mp4_err(&[], "empty stream");

    // mdat with no moof, and moof with no mdat.
    let mut file = apple_init();
    file.extend_from_slice(&bx(b"mdat", &[1, 2, 3]));
    expect_mp4_err(&file, "mdat without moof");
    let mut file = apple_init();
    let at = file.len() as u64;
    let frag = fragment(&FragSpec::simple(1, Some(0), vec![]), at);
    let moof_len = u32::from_be_bytes(frag[..4].try_into().unwrap()) as usize;
    file.extend_from_slice(&frag[..moof_len]);
    expect_mp4_err(&file, "moof without mdat");
}

#[test]
fn every_truncation_errors_without_panicking() {
    let (file, _, _) = apple_stream();
    let (_, frags, _) = read_all(&file[..]).unwrap();
    for cut in 0..file.len() {
        match read_all(&file[..cut]) {
            // Cutting exactly between top-level boxes after a fragment is a clean EOF.
            Ok((_, got, _)) => assert!(got.len() <= frags.len() && got[..] == frags[..got.len()]),
            Err(Error::Mp4(_)) => {}
            Err(e) => panic!("cut {cut}: unexpected error {e}"),
        }
    }
}

#[test]
fn corrupted_bytes_never_panic() {
    let (file, _, _) = apple_stream();
    let init = Reader::new(&file[..]).unwrap().1;
    let mut seed = 0x2545_f491_4f6c_dd1du64;
    for _ in 0..4000 {
        let mut f = file.clone();
        for _ in 0..3 {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            let i = (seed as usize) % f.len();
            f[i] = (seed >> 32) as u8;
        }
        if let Ok((_, mut frags, _)) = read_all(&f[..]) {
            for fr in &mut frags {
                let _ = decrypt_fragment(&mut Soft::default(), &init, fr);
            }
        }
    }
}

fn test_track(file_url: String) -> Track {
    Track {
        song: Song {
            id: "1".into(),
            name: String::new(),
            album: String::new(),
            artist: String::new(),
            duration_ms: 14952,
            enhanced_hls: None,
            audio_traits: vec![],
        },
        variant: Selected::Alac(AlacVariant {
            url: String::new(),
            rate: 44100,
            bits: 16,
        }),
        aac: None,
        media: Some(CbcsMedia {
            file_url,
            key_uris: vec!["test-key".into()],
            durations: vec![14.952],
            ranges: vec![],
            init_range: None,
        }),
    }
}

#[test]
fn playback_reaches_prefill_packets_before_the_rest_of_the_fragment_arrives() {
    use std::{
        io::Write,
        net::TcpListener,
        sync::mpsc,
        thread,
        time::{Duration, Instant},
    };

    // Two 4096-frame packets cover the output's 125 ms prefill at 44.1 kHz.
    let plain: Vec<_> = (0..161).map(|i| sample(i, 15_000)).collect();
    let mut samples = plain.clone();
    for packet in &mut samples {
        encrypt_sample(packet, &[], 0, 0);
    }
    let mut file = apple_init();
    let spec = FragSpec::simple(
        1,
        None,
        vec![TrunSpec {
            samples,
            durations: None,
        }],
    );
    file.extend(fragment(&spec, file.len() as u64));
    let split = file.len() - (plain.len() - 2) * 15_000;
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let mut track = test_track(format!("http://{}/song", listener.local_addr().unwrap()));
    track.media.as_mut().unwrap().key_uris =
        vec![ev_apple_stream::hls::PREFETCH_KEY.into(), "test-key".into()];
    let (release, gate) = mpsc::channel();
    let server = thread::spawn(move || {
        let (mut socket, _) = listener.accept().unwrap();
        let mut request = Vec::new();
        while !request.ends_with(b"\r\n\r\n") {
            let mut byte = [0];
            socket.read_exact(&mut byte).unwrap();
            request.push(byte[0]);
        }
        write!(
            socket,
            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n\r\n",
            file.len()
        )
        .unwrap();
        socket.write_all(&file[..split]).unwrap();
        let early = gate.recv_timeout(Duration::from_secs(1)).is_ok();
        socket.write_all(&file[split..]).unwrap();
        early
    });
    let start = Instant::now();
    let decryptor = Soft::default();
    let warmups = decryptor.warmups.clone();
    let agent = ureq::Agent::new_with_defaults();
    // Keep synthetic packets out of the user's disk cache.
    let body = Download::start(
        agent.clone(),
        track.media.as_ref().unwrap().file_url.clone(),
        0,
    )
    .unwrap();
    let mut stream = AudioStream::open_with(&agent, &track, decryptor, 0.0, Some(body)).unwrap();
    for (i, expected) in plain.iter().enumerate() {
        assert_eq!(stream.next_packet().unwrap().as_ref(), Some(expected));
        if i == 1 {
            assert_eq!(warmups.load(std::sync::atomic::Ordering::Relaxed), 0);
            eprintln!(
                "two packets after {:?}, prefix {split} bytes",
                start.elapsed()
            );
            let _ = release.send(());
        }
    }
    assert_eq!(stream.next_packet().unwrap(), None);
    assert_eq!(warmups.load(std::sync::atomic::Ordering::Relaxed), 1);
    assert!(server.join().unwrap(), "decoder waited for the entire mdat");
}

#[test]
fn aac_seek_keeps_preroll_across_batches_and_detects_a_truncated_tail() {
    let mut file = apple_aac_init();
    let mut samples: Vec<_> = (0..12).map(|i| sample(i, 100)).collect();
    for packet in &mut samples {
        encrypt_sample(packet, &[], 0, 0);
    }
    for (i, run) in samples.chunks(6).enumerate() {
        let mut spec = FragSpec::simple(
            i as u32 + 1,
            None,
            vec![TrunSpec {
                samples: run.to_vec(),
                durations: None,
            }],
        );
        spec.tfhd_duration = Some(1024);
        file.extend(fragment(&spec, file.len() as u64));
    }
    file.pop();
    let temp = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(temp.path(), file).unwrap();
    let mut track = test_track(url::Url::from_file_path(temp.path()).unwrap().into());
    track.variant = Selected::Aac(AacVariant {
        url: String::new(),
        bitrate_kbps: 256,
    });
    // 2112 priming + 1024 skipped = 3136, 64 frames into the second batch.
    let mut stream = AudioStream::open(
        &ev_apple_stream::agent(),
        &track,
        Soft::default(),
        1024.0 / 44100.0,
    )
    .unwrap();
    for i in 2..9 {
        assert_eq!(stream.next_packet().unwrap(), Some(sample(i, 100)));
        assert_eq!(stream.discard_frames(), 1024 + 64);
    }
    assert!(matches!(stream.next_packet(), Err(Error::Mp4(_))));
}

/// Synthetic encrypted E-AC-3 ('enca' with frma='ec-3' and 7-byte Apple Atmos 'dec3').
fn apple_ec3_init() -> Vec<u8> {
    // 768 kbps (0x300 << 3 = 0x1800), num_ind_sub=0, fscod=0 (48kHz), bsid=16, acmod=7 (5ch),
    // lfeon=1 (6ch total), num_dep_sub=0, plus 2-byte Atmos JOC extension (flag=1, complexity=16).
    let dec3 = [0x18u8, 0x00, 0x20, 0x0f, 0x00, 0x01, 0x10];
    let mut b = vec![0u8; 6];
    b.extend_from_slice(&1u16.to_be_bytes());
    b.extend_from_slice(&[0; 8]);
    // Apple sets channels=2 in the sample entry; real channel count comes from dec3.
    b.extend_from_slice(&2u16.to_be_bytes());
    b.extend_from_slice(&16u16.to_be_bytes());
    b.extend_from_slice(&[0; 4]);
    b.extend_from_slice(&be32(48000 << 16));
    b.extend_from_slice(&bx(b"dec3", &dec3));
    let mut t = vec![0, 0, 1, 0];
    t.extend_from_slice(&KID);
    t.push(16);
    t.extend_from_slice(&IV);
    let sinf = bx(
        b"sinf",
        &cat(&[
            &bx(b"frma", b"ec-3"),
            &full(b"schm", 0, 0, &cat(&[b"cbcs", &be32(0x10000)])),
            &bx(b"schi", &full(b"tenc", 1, 0, &t)),
        ]),
    );
    b.extend_from_slice(&sinf);
    let entry = bx(b"enca", &b);
    init_with_entries(&[entry.clone(), entry], 1, 48000 * 10)
}

#[test]
fn parses_encrypted_ec3_dec3_and_bitrate() {
    let init_bytes = apple_ec3_init();
    let (_, init) = Reader::new(init_bytes.as_slice()).unwrap();
    assert_eq!(&init.codec, b"ec-3");
    assert_eq!(init.sample_rate, 48_000);
    assert_eq!(init.channels, 6);
    assert_eq!(init.bits, 16);
    assert!(init.tenc.is_some());
    assert_eq!(init.codec_config.len(), 7);
    assert_eq!(
        ev_apple_stream::fmp4::ec3_bitrate_kbps(&init.codec_config),
        Some(768)
    );
    assert_eq!(ev_apple_stream::fmp4::ec3_bitrate_kbps(&[]), None);
}
