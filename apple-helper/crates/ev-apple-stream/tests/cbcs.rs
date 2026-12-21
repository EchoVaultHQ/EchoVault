//! CBCS sample decryption against an independent AES-128-CBC encryptor.

use aes::cipher::{BlockDecryptMut, BlockEncryptMut, KeyIvInit, generic_array::GenericArray};
use ev_apple_stream::cbcs::{decrypt_fragment, decrypt_sample};
use ev_apple_stream::fmp4::{Fragment, Init, Sample, Tenc};
use ev_apple_stream::{Error, SampleDecryptor};

const KEY: [u8; 16] = *b"0123456789abcdef";
const IV: [u8; 16] = *b"fedcba9876543210";

fn tenc(crypt: u8, skip: u8) -> Tenc {
    Tenc {
        crypt_blocks: crypt,
        skip_blocks: skip,
        per_sample_iv_size: 0,
        constant_iv: IV.to_vec(),
        kid: [0; 16],
    }
}

fn bytes(seed: u8, len: usize) -> Vec<u8> {
    (0..len)
        .map(|i| (i as u8).wrapping_mul(7).wrapping_add(seed) ^ 0xa5)
        .collect()
}

/// ISO/IEC 23001-7 cbcs: per protected range, blocks follow crypt:skip, a
/// partial crypt group and the sub-block tail stay clear, chain restarts per range.
fn encrypt_range(data: &mut [u8], crypt: usize, skip: usize) {
    let mut enc = cbc::Encryptor::<aes::Aes128>::new(&KEY.into(), &IV.into());
    let (c, s) = if skip == 0 { (1, 0) } else { (crypt, skip) };
    let blocks = data.len() / 16;
    for i in 0..blocks {
        let p = i % (c + s);
        if p < c && i - p + c <= blocks {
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
    /// Return StaleKey on this call index.
    stale_at: Option<usize>,
}

impl SampleDecryptor for Soft {
    fn open_key(&mut self, _adam_id: &str, _key_uri: &str) -> ev_apple_stream::Result<()> {
        Ok(())
    }
    fn decrypt(&mut self, data: &mut [u8]) -> ev_apple_stream::Result<()> {
        if data.is_empty() || !data.len().is_multiple_of(16) {
            return Err(Error::Decrypt(format!("bad run length {}", data.len())));
        }
        let stale = self.stale_at == Some(self.calls.len());
        self.calls.push(data.len());
        let mut dec = cbc::Decryptor::<aes::Aes128>::new(&KEY.into(), &IV.into());
        for b in data.as_chunks_mut::<16>().0 {
            dec.decrypt_block_mut(GenericArray::from_mut_slice(b));
        }
        if stale { Err(Error::StaleKey) } else { Ok(()) }
    }
}

fn roundtrip(crypt: u8, skip: u8, len: usize, subs: &[(u16, u32)]) -> Vec<usize> {
    let plain = bytes(len as u8, len);
    let mut data = plain.clone();
    encrypt_sample(&mut data, subs, usize::from(crypt), usize::from(skip));
    let mut dec = Soft::default();
    decrypt_sample(&mut dec, &tenc(crypt, skip), &mut data, subs).unwrap();
    assert_eq!(
        data, plain,
        "crypt {crypt} skip {skip} len {len} subs {subs:?}"
    );
    dec.calls
}

#[test]
fn full_subsample_mode_one_call_per_range() {
    for (crypt, skip) in [(0, 0), (1, 0)] {
        assert_eq!(roundtrip(crypt, skip, 4096, &[]), [4096]);
        assert_eq!(roundtrip(crypt, skip, 1000, &[]), [992]);
        assert_eq!(roundtrip(crypt, skip, 1000, &[(7, 993)]), [992]);
        assert_eq!(
            roundtrip(crypt, skip, 200, &[(3, 40), (10, 100), (0, 47)]),
            [32, 96, 32]
        );
    }
}

#[test]
fn pattern_1_9_gathers_crypt_blocks_into_one_call() {
    // 1 crypt block in every 10: lengths around the pattern boundaries.
    for (len, blocks) in [
        (16, 1),
        (159, 1),
        (160, 1),
        (161, 1),
        (175, 1),
        (176, 2),
        (1000, 7),
    ] {
        assert_eq!(roundtrip(1, 9, len, &[]), [16 * blocks], "len {len}");
    }
    assert_eq!(
        roundtrip(1, 9, 900, &[(12, 300), (0, 0), (8, 500)]),
        [32, 64]
    );
    // A partial crypt group at the end stays clear.
    assert_eq!(roundtrip(2, 3, 16 * 7, &[]), [64]);
    assert_eq!(roundtrip(2, 3, 16 * 6, &[]), [32]);
}

#[test]
fn short_ranges_and_tails_are_left_untouched() {
    for (crypt, skip) in [(0, 0), (1, 9)] {
        let plain = bytes(1, 15);
        let mut data = plain.clone();
        let mut dec = Soft::default();
        decrypt_sample(&mut dec, &tenc(crypt, skip), &mut data, &[]).unwrap();
        assert_eq!(data, plain);
        assert!(dec.calls.is_empty());
    }
    // 40 protected bytes: 32 decrypted, the 8-byte tail is cleartext as sent.
    let plain = bytes(2, 45);
    let mut data = plain.clone();
    encrypt_sample(&mut data, &[(5, 40)], 0, 0);
    assert_eq!(data[37..], plain[37..]);
    let mut dec = Soft::default();
    decrypt_sample(&mut dec, &tenc(0, 0), &mut data, &[(5, 40)]).unwrap();
    assert_eq!(data, plain);
    assert_eq!(dec.calls, [32]);
}

#[test]
fn subsample_past_sample_end_is_an_error() {
    let mut data = bytes(3, 64);
    let mut dec = Soft::default();
    let err = decrypt_sample(&mut dec, &tenc(0, 0), &mut data, &[(10, 40), (10, 5)]).unwrap_err();
    assert!(matches!(err, Error::Decrypt(_)), "{err:?}");
    let err =
        decrypt_sample(&mut dec, &tenc(0, 0), &mut data, &[(u16::MAX, u32::MAX)]).unwrap_err();
    assert!(matches!(err, Error::Decrypt(_)), "{err:?}");
    // Zero-length protected ranges are skipped even past the end.
    decrypt_sample(&mut dec, &tenc(0, 0), &mut data, &[(64, 0), (100, 0)]).unwrap();
}

fn init(tenc: Option<Tenc>) -> Init {
    Init {
        track_id: 1,
        timescale: 44100,
        codec: *b"alac",
        codec_config: vec![0; 24],
        sample_rate: 44100,
        channels: 2,
        bits: 16,
        tenc,
        default_sample_description_index: 1,
        default_sample_duration: 4096,
        default_sample_size: 0,
        duration: 0,
        priming: 0,
    }
}

/// Three samples with subsamples, encrypted; returns (fragment, plaintext).
fn fragment() -> (Fragment, Vec<u8>) {
    let lens = [100usize, 37, 300];
    let subs = [vec![(4u16, 96u32)], vec![], vec![(2, 50), (2, 246)]];
    let mut data = Vec::new();
    let mut samples = Vec::new();
    for (i, (&len, s)) in lens.iter().zip(&subs).enumerate() {
        let start = data.len();
        data.extend(bytes(i as u8 + 10, len));
        samples.push(Sample {
            range: start..start + len,
            duration: 4096,
            iv: Vec::new(),
            subsamples: s.clone(),
        });
    }
    let plain = data.clone();
    for s in &samples {
        encrypt_sample(&mut data[s.range.clone()], &s.subsamples, 0, 0);
    }
    (
        Fragment {
            sequence: 1,
            decode_time: 0,
            sample_description_index: 1,
            data,
            samples,
        },
        plain,
    )
}

#[test]
fn decrypt_fragment_decrypts_every_sample() {
    let (mut frag, plain) = fragment();
    assert_ne!(frag.data, plain);
    let mut dec = Soft::default();
    decrypt_fragment(&mut dec, &init(Some(tenc(0, 0))), &mut frag).unwrap();
    assert_eq!(frag.data, plain);
    assert_eq!(dec.calls, [96, 32, 48, 240]);
}

#[test]
fn clear_track_is_a_no_op() {
    let (mut frag, _) = fragment();
    let before = frag.data.clone();
    let mut dec = Soft::default();
    decrypt_fragment(&mut dec, &init(None), &mut frag).unwrap();
    assert_eq!(frag.data, before);
    assert!(dec.calls.is_empty());
}

#[test]
fn stale_key_restores_ciphertext_for_retry() {
    let (mut frag, plain) = fragment();
    let cipher = frag.data.clone();
    let init = init(Some(tenc(0, 0)));
    let mut dec = Soft {
        stale_at: Some(2),
        ..Soft::default()
    };
    let err = decrypt_fragment(&mut dec, &init, &mut frag).unwrap_err();
    assert!(matches!(err, Error::StaleKey), "{err:?}");
    assert_eq!(frag.data, cipher);
    decrypt_fragment(&mut Soft::default(), &init, &mut frag).unwrap();
    assert_eq!(frag.data, plain);
}

#[test]
fn malformed_fragment_is_an_error_and_untouched() {
    let init = init(Some(tenc(0, 0)));
    // Sample range past the data.
    let (mut frag, _) = fragment();
    let cipher = frag.data.clone();
    frag.samples[2].range.end += 1;
    assert!(matches!(
        decrypt_fragment(&mut Soft::default(), &init, &mut frag),
        Err(Error::Decrypt(_))
    ));
    assert_eq!(frag.data, cipher);
    // Subsample larger than its sample (the first sample decrypts before the error).
    let (mut frag, _) = fragment();
    frag.samples[2].subsamples = vec![(2, 50), (2, 247)];
    assert!(matches!(
        decrypt_fragment(&mut Soft::default(), &init, &mut frag),
        Err(Error::Decrypt(_))
    ));
    assert_eq!(frag.data, cipher);
}
