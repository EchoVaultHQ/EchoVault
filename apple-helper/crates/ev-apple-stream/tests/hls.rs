use ev_apple_stream::hls::{
    AacVariant, AlacVariant, AtmosVariant, CbcsMedia, Master, PREFETCH_KEY, Variant, key_adam_id,
};
use url::Url;

const MASTER_AUDIO: &str = include_str!("fixtures/master_audio.m3u8");
const MASTER_VIDEO: &str = include_str!("fixtures/master_video.m3u8");
const MASTER_ENHANCED: &str = include_str!("fixtures/master_enhanced.m3u8");
const MASTER_SPATIAL: &str = include_str!("fixtures/master_enhanced_spatial.m3u8");
const CBCS_ALAC: &str = include_str!("fixtures/media_cbcs_alac.m3u8");
const CBCS_MIXED: &str = include_str!("fixtures/media_cbcs_mixed_keys.m3u8");
const MEDIA_ENCRYPTED: &str = include_str!("fixtures/media_encrypted.m3u8");
const MEDIA_UNENCRYPTED: &str = include_str!("fixtures/media_unencrypted.m3u8");

fn url(s: &str) -> Url {
    Url::parse(s).unwrap()
}

fn base() -> Url {
    url("https://example.org/a/p.m3u8")
}

fn variant(url: &str, codecs: &str, audio_group: &str, bandwidth: u64) -> Variant {
    Variant {
        url: url.into(),
        codecs: codecs.into(),
        audio_group: audio_group.into(),
        bandwidth,
    }
}

fn media(keys: &[&str], durations: &[f64]) -> CbcsMedia {
    CbcsMedia {
        file_url: "https://example.org/f.mp4".into(),
        key_uris: keys.iter().map(|k| k.to_string()).collect(),
        durations: durations.to_vec(),
        ranges: vec![(0, 1); durations.len()],
        init_range: None,
    }
}

// ── Master ──────────────────────────────────────────────────────────────────

#[test]
fn alac_selection_by_format() {
    let base = url("https://example.org/master.m3u8");
    let m = Master::parse(
        &base,
        r#"#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="alac",AUDIO="audio-alac-stereo-96000-24"
mid.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1900000,CODECS="alac",AUDIO="audio-alac-stereo-192000-24"
high.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1500000,CODECS="alac",AUDIO="audio-alac-stereo-44100-24"
cd.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1200000,CODECS="alac",AUDIO="audio-alac-stereo-48000-24"
standard.m3u8
"#,
    )
    .unwrap();
    for (hi_res, file, rate) in [(true, "high", 192000), (false, "standard", 48000)] {
        let want = AlacVariant {
            url: format!("https://example.org/{file}.m3u8"),
            rate,
            bits: 24,
        };
        assert_eq!(m.select_alac(hi_res), Some(want), "hi_res={hi_res}");
    }
}

#[test]
fn alac_unknown_format() {
    let mut m = Master {
        variants: vec![variant("aac", "mp4a.40.2", "", 3)],
    };
    assert_eq!(m.select_alac(true), None);
    m.variants.push(variant("lossless", "alac", "", 1));
    assert_eq!(
        m.select_alac(true),
        Some(AlacVariant {
            url: "lossless".into(),
            rate: 0,
            bits: 0
        })
    );
    // A labelled variant always beats an unlabelled one.
    m.variants
        .push(variant("cd", "ALAC", "audio-alac-stereo-44100-16", 0));
    assert_eq!(m.select_alac(true).unwrap().url, "cd");
}

#[test]
fn alac_ranking_ties() {
    let m = Master {
        variants: vec![
            variant("16", "alac", "audio-alac-stereo-48000-16", 9),
            variant("24-low", "alac", "audio-alac-stereo-48000-24", 1),
            variant("24-high", "alac", "audio-alac-stereo-48000-24", 2),
            variant("24-dup", "alac", "audio-alac-stereo-48000-24", 2),
            variant("96", "alac", "audio-alac-stereo-96000-16", 1),
            variant("atmos", "ec-3", "audio-atmos", 99),
        ],
    };
    // Depth beats bandwidth; equal bandwidth keeps the first.
    assert_eq!(
        m.select_alac(false),
        Some(AlacVariant {
            url: "24-high".into(),
            rate: 48000,
            bits: 24
        })
    );
    // Rate beats depth.
    assert_eq!(
        m.select_alac(true),
        Some(AlacVariant {
            url: "96".into(),
            rate: 96000,
            bits: 16
        })
    );
    // Nothing at or below the cap.
    let only_hi = Master {
        variants: vec![variant("hi", "alac", "audio-alac-stereo-96000-24", 1)],
    };
    assert_eq!(only_hi.select_alac(false), None);
    assert_eq!(Master { variants: vec![] }.select_alac(true), None);
}

#[test]
fn master_audio_fixture() {
    let m = Master::parse(
        &url("https://example.org/hls/master_audio.m3u8"),
        MASTER_AUDIO,
    )
    .unwrap();
    assert_eq!(
        m.variants,
        vec![
            variant(
                "https://example.org/hls/audio_320.m3u8",
                "mp4a.40.2",
                "",
                320000
            ),
            variant(
                "https://example.org/hls/audio_256.m3u8",
                "mp4a.40.2",
                "",
                256000
            ),
            variant(
                "https://example.org/hls/audio_alac.m3u8",
                "alac",
                "",
                900000
            ),
        ]
    );
    let alac = m.select_alac(true).unwrap();
    assert_eq!(
        (alac.url.as_str(), alac.rate, alac.bits),
        ("https://example.org/hls/audio_alac.m3u8", 0, 0)
    );
}

// ── AAC ─────────────────────────────────────────────────────────────────────

const APPLE_BASE: &str = "https://aod.itunes.apple.com/itunes-assets/x/P.m3u8";

#[test]
fn real_master_selects_aac_256_and_alac() {
    let m = Master::parse(&url(APPLE_BASE), MASTER_ENHANCED).unwrap();
    assert_eq!(m.variants.len(), 4);
    assert_eq!(
        m.select_aac(),
        Some(AacVariant {
            url: "https://aod.itunes.apple.com/itunes-assets/x/P1489501435_A1440766128_audio_en_gr256_mp4a-40-2.m3u8".into(),
            bitrate_kbps: 256,
        })
    );
    let alac = m.select_alac(false).unwrap();
    assert!(alac.url.ends_with("_gr1411_alac.m3u8"));
    assert_eq!((alac.rate, alac.bits), (44100, 16));
}

#[test]
fn real_spatial_master_skips_binaural_downmix_atmos_and_he() {
    let m = Master::parse(&url(APPLE_BASE), MASTER_SPATIAL).unwrap();
    assert_eq!(m.variants.len(), 12);
    let aac = m.select_aac().unwrap();
    assert!(
        aac.url
            .ends_with("P1249516815_A1739659142_audio_en_gr256_mp4a-40-2.m3u8"),
        "{}",
        aac.url
    );
    assert_eq!(aac.bitrate_kbps, 256);
    // Bandwidth alone would have picked the binaural rendition (270887 > 268436).
    let alac = m.select_alac(true).unwrap();
    assert_eq!((alac.rate, alac.bits), (44100, 24));

    // Without the plain 256 rendition, the plain 128 one wins over 256 binaural/downmix.
    let without_256: Vec<Variant> = m
        .variants
        .iter()
        .filter(|v| v.audio_group != "audio-stereo-256")
        .cloned()
        .collect();
    let aac = Master {
        variants: without_256,
    }
    .select_aac()
    .unwrap();
    assert!(aac.url.ends_with("_gr128_mp4a-40-2.m3u8"), "{}", aac.url);
    assert_eq!(aac.bitrate_kbps, 128);
}

#[test]
fn real_spatial_master_selects_highest_atmos_variant() {
    let m = Master::parse(&url(APPLE_BASE), MASTER_SPATIAL).unwrap();
    let atmos = m.select_atmos().unwrap();
    assert!(
        atmos
            .url
            .ends_with("P1249516815_A1739659142_audio_en_gr2768_mp4a-A6.m3u8"),
        "{}",
        atmos.url
    );
    assert_eq!(atmos.bitrate_kbps, 768);

    // Without 768, the 448 kbps variant wins.
    let without_768: Vec<Variant> = m
        .variants
        .iter()
        .filter(|v| v.audio_group != "audio-atmos-2768")
        .cloned()
        .collect();
    let atmos = Master {
        variants: without_768,
    }
    .select_atmos()
    .unwrap();
    assert!(atmos.url.ends_with("_gr2448_mp4a-A6.m3u8"), "{}", atmos.url);
    assert_eq!(atmos.bitrate_kbps, 448);

    // Non-spatial master has no Atmos variant.
    let plain = Master::parse(&url(APPLE_BASE), MASTER_ENHANCED).unwrap();
    assert_eq!(plain.select_atmos(), None);
}

#[test]
fn atmos_selection_rules() {
    let pick = |variants: Vec<Variant>| Master { variants }.select_atmos();
    assert_eq!(
        pick(vec![
            variant("a", "ec-3", "audio-atmos-2448", 900_000),
            variant("b", "ec-3", "audio-atmos-2768", 760_000),
            variant("c", "EC-3", "AUDIO-ATMOS-2768", 771_000),
        ]),
        Some(AtmosVariant {
            url: "c".into(),
            bitrate_kbps: 768,
        })
    );
    // Labelled beats unlabelled; among unlabelled, bandwidth decides.
    assert_eq!(
        pick(vec![
            variant("u", "ec-3", "", 900_000),
            variant("l", "ec-3", "audio-atmos-2448", 450_000),
        ])
        .unwrap()
        .url,
        "l"
    );
    assert_eq!(
        pick(vec![
            variant("u1", "ec-3", "", 450_000),
            variant("u2", "ec-3", "", 770_000),
        ]),
        Some(AtmosVariant {
            url: "u2".into(),
            bitrate_kbps: 0,
        })
    );
    // Never: AAC, ALAC, AC-3, muxed video.
    assert_eq!(
        pick(vec![
            variant("aac", "mp4a.40.2", "audio-stereo-256", 270_000),
            variant("alac", "alac", "audio-alac-stereo-48000-24", 1_800_000),
            variant("ac3", "ac-3", "audio-ac3-384", 400_000),
            variant("vid", "avc1.640028,ec-3", "audio-atmos-2768", 5_000_000),
        ]),
        None
    );
}

#[test]
fn aac_selection_rules() {
    let pick = |variants: Vec<Variant>| Master { variants }.select_aac();
    // Highest labelled kbps, then bandwidth.
    assert_eq!(
        pick(vec![
            variant("a", "mp4a.40.2", "audio-stereo-128", 900_000),
            variant("b", "mp4a.40.2", "audio-stereo-256", 260_000),
            variant("c", "MP4A.40.2", "AUDIO-STEREO-256", 270_000),
        ]),
        Some(AacVariant {
            url: "c".into(),
            bitrate_kbps: 256
        })
    );
    // Unlabelled ranks below labelled; among unlabelled, bandwidth decides.
    assert_eq!(
        pick(vec![
            variant("x", "mp4a.40.2", "", 320_000),
            variant("y", "mp4a.40.2", "audio-stereo-64", 70_000),
        ])
        .unwrap()
        .url,
        "y"
    );
    assert_eq!(
        pick(vec![
            variant("x", "mp4a.40.2", "", 256_000),
            variant("z", "mp4a.40.2", "", 320_000),
        ]),
        Some(AacVariant {
            url: "z".into(),
            bitrate_kbps: 0
        })
    );
    // Never: HE-AAC, other groups, Atmos/AC-3, ALAC, muxed video.
    assert_eq!(
        pick(vec![
            variant("he", "mp4a.40.5", "audio-HE-stereo-64", 80_000),
            variant("he2", "mp4a.40.29", "", 80_000),
            variant("bin", "mp4a.40.2", "audio-stereo-256-binaural", 270_000),
            variant("dm", "mp4a.40.2", "audio-stereo-256-downmix", 270_000),
            variant("atmos", "ec-3", "audio-atmos-2768", 770_000),
            variant("ac3", "ac-3", "audio-ac3", 400_000),
            variant("alac", "alac", "audio-alac-stereo-44100-16", 800_000),
            variant(
                "video",
                "avc1.640028,mp4a.40.2",
                "audio-stereo-256",
                5_000_000
            ),
        ]),
        None
    );
}

#[test]
fn aac_from_fixtures_without_groups() {
    let m = Master::parse(
        &url("https://example.org/hls/master_audio.m3u8"),
        MASTER_AUDIO,
    )
    .unwrap();
    assert_eq!(
        m.select_aac(),
        Some(AacVariant {
            url: "https://example.org/hls/audio_320.m3u8".into(),
            bitrate_kbps: 0
        })
    );
    assert_eq!(
        Master::parse(&base(), MASTER_VIDEO).unwrap().select_aac(),
        None
    );
    // A bare media playlist says nothing about its codec.
    let media = Master::parse(&base(), MEDIA_UNENCRYPTED).unwrap();
    assert_eq!(media.select_aac(), None);
}

#[test]
fn master_video_fixture_keeps_quoted_commas() {
    let m = Master::parse(&base(), MASTER_VIDEO).unwrap();
    assert_eq!(
        m.variants,
        vec![
            variant(
                "https://example.org/a/video_1920x1080.m3u8",
                "avc1.640028,mp4a.40.2",
                "audio-stereo-256",
                5000000
            ),
            variant(
                "https://example.org/a/video_1280x720.m3u8",
                "avc1.64001f,mp4a.40.2",
                "audio-stereo-256",
                3000000
            ),
        ]
    );
    assert_eq!(m.select_alac(true), None);
}

#[test]
fn media_playlist_becomes_single_variant() {
    let base = url("https://example.org/hls/media_unencrypted.m3u8?x=1");
    let m = Master::parse(&base, MEDIA_UNENCRYPTED).unwrap();
    assert_eq!(m.variants, vec![variant(base.as_str(), "", "", 0)]);
    assert_eq!(
        m.select_alac(false),
        Some(AlacVariant {
            url: base.to_string(),
            rate: 0,
            bits: 0
        })
    );
    assert_eq!(Master::parse(&base, CBCS_ALAC).unwrap().variants.len(), 1);
}

#[test]
fn master_errors() {
    for bad in [
        "",
        "not a playlist",
        "#EXT-X-STREAM-INF:BANDWIDTH=1\nv.m3u8\n", // no #EXTM3U
        "#EXTM3U\n",                               // neither kind
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=x\nv.m3u8\n", // bad number
        "#EXTM3U\n#EXT-X-STREAM-INF:CODECS=\"alac\n v.m3u8\n", // unterminated quote
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\n", // no URI
        "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nv\n#EXTINF:1,\ns\n", // mixed
    ] {
        assert!(Master::parse(&base(), bad).is_err(), "{bad:?}");
    }
}

#[test]
fn crlf_bom_and_comments() {
    let text = "\u{feff}# leading comment\r\n#EXTM3U\r\n#EXT-X-VERSION:7\r\n\r\n#EXT-X-STREAM-INF:BANDWIDTH=7,CODECS=\"alac\",AUDIO=\"audio-alac-stereo-44100-16\"\r\n  v.m3u8  \r\n";
    let m = Master::parse(&base(), text).unwrap();
    assert_eq!(
        m.variants,
        vec![variant(
            "https://example.org/a/v.m3u8",
            "alac",
            "audio-alac-stereo-44100-16",
            7
        )]
    );
}

// ── CBCS media ──────────────────────────────────────────────────────────────

#[test]
fn cbcs_alac_fixture() {
    let m = CbcsMedia::parse(
        &url("https://example.org/hls/media_cbcs_alac.m3u8"),
        CBCS_ALAC,
    )
    .unwrap();
    assert_eq!(m.file_url, "https://example.org/hls/track_m.mp4");
    assert_eq!(
        m.key_uris,
        [
            PREFETCH_KEY,
            "skd://itunes.apple.com/p1238037727/c6",
            "",
            ""
        ]
    );
    assert_eq!(m.durations, [14.951836735; 4]);
    assert_eq!(
        m.ranges,
        [
            (3872, 2432024),
            (2435896, 2341580),
            (4777476, 2298792),
            (7076268, 2297048)
        ]
    );
    assert_eq!(m.init_range, Some((0, 3872)));
    // Contiguous: each segment starts where the previous ended, right after the init.
    assert!(m.ranges.windows(2).all(|w| w[0].0 + w[0].1 == w[1].0));
    assert_eq!(m.duration_ms(), 59807);
    assert_eq!(m.key_for(0), Some(PREFETCH_KEY));
    for i in 1..6 {
        assert_eq!(
            m.key_for(i),
            Some("skd://itunes.apple.com/p1238037727/c6"),
            "segment {i}"
        );
    }
}

#[test]
fn cbcs_mixed_keys_keep_only_streamingkeydelivery() {
    let m = CbcsMedia::parse(&base(), CBCS_MIXED).unwrap();
    assert_eq!(
        m.key_uris,
        [PREFETCH_KEY, "skd://itunes.apple.com/p1238037727/c6"]
    );
    let only_identity = "#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"https://play.itunes.apple.com/identityKeyRequest/abc\",KEYFORMAT=\"identity\",IV=0xdeadbeef\n#EXTINF:6.0,\n#EXT-X-BYTERANGE:10@0\nseg0.mp4\n";
    let m = CbcsMedia::parse(&base(), only_identity).unwrap();
    assert_eq!(m.key_uris, [""]);
    assert_eq!(m.key_for(0), None);
}

#[test]
fn implicit_byte_range_offsets() {
    let text = "#EXTM3U\n#EXT-X-MAP:URI=\"f.mp4\",BYTERANGE=\"50@0\"\n#EXTINF:1,\n#EXT-X-BYTERANGE:100@50\nf.mp4\n#EXTINF:1,\n#EXT-X-BYTERANGE:200\nf.mp4\n#EXTINF:2.5,\n#EXT-X-BYTERANGE:7@1000\nf.mp4\n#EXTINF:1,\n#EXT-X-BYTERANGE:3\nf.mp4\n#EXT-X-ENDLIST\n";
    let m = CbcsMedia::parse(&base(), text).unwrap();
    assert_eq!(m.ranges, [(50, 100), (150, 200), (1000, 7), (1007, 3)]);
    assert_eq!(m.init_range, Some((0, 50)));
    assert_eq!(m.duration_ms(), 5500);
}

#[test]
fn init_range_only_for_same_file() {
    let other = "#EXTM3U\n#EXT-X-MAP:URI=\"init.mp4\",BYTERANGE=\"50@0\"\n#EXTINF:1,\n#EXT-X-BYTERANGE:100@50\nf.mp4\n";
    assert_eq!(CbcsMedia::parse(&base(), other).unwrap().init_range, None);
    let no_range =
        "#EXTM3U\n#EXT-X-MAP:URI=\"f.mp4\"\n#EXTINF:1,\n#EXT-X-BYTERANGE:100@50\nf.mp4\n";
    assert_eq!(
        CbcsMedia::parse(&base(), no_range).unwrap().init_range,
        None
    );
}

#[test]
fn cbcs_errors() {
    let seg = |r: &str, uri: &str| format!("#EXTINF:1,\n#EXT-X-BYTERANGE:{r}\n{uri}\n");
    let cases = [
        MEDIA_ENCRYPTED.to_string(),                                  // not byte-ranged
        MASTER_AUDIO.to_string(),                                     // master
        "#EXTM3U\n#EXT-X-ENDLIST\n".into(),                           // no segments
        format!("{}{}", "#EXTM3U\n", seg("100", "f.mp4")),            // first range without offset
        format!("#EXTM3U\n{}{}", seg("10@0", "f.mp4"), seg("10@10", "g.mp4")), // two files
        format!("#EXTM3U\n{}", seg("0@0", "f.mp4")),                  // empty range
        format!("#EXTM3U\n{}", seg("18446744073709551615@1", "f.mp4")), // overflow
        format!("#EXTM3U\n{}", seg("1@x", "f.mp4")),
        "#EXTM3U\n#EXT-X-BYTERANGE:1@0\nf.mp4\n".into(),              // no EXTINF
        "#EXTM3U\n#EXTINF:abc,\n#EXT-X-BYTERANGE:1@0\nf.mp4\n".into(),
        "#EXTINF:1,\n#EXT-X-BYTERANGE:1@0\nf.mp4\n".into(),           // no #EXTM3U
        "#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI=\"skd://x,KEYFORMAT=\"com.apple.streamingkeydelivery\"\n#EXTINF:1,\n#EXT-X-BYTERANGE:1@0\nf.mp4\n".into(),
        "#EXTM3U\n#EXT-X-MAP:BYTERANGE=\"1@0\"\n#EXTINF:1,\n#EXT-X-BYTERANGE:1@0\nf.mp4\n".into(),
    ];
    for bad in cases {
        assert!(CbcsMedia::parse(&base(), &bad).is_err(), "{bad:?}");
    }
}

// ── Keys and seeking ────────────────────────────────────────────────────────

#[test]
fn keys_follow_hls_rules_and_sample_descriptions() {
    // Hotel California (635770202): the track key starts on segment 2, not 1.
    let m = media(&[PREFETCH_KEY, "", "skd://real", "", ""], &[1.0; 5]);
    assert_eq!(m.keys(), [PREFETCH_KEY, "skd://real"]);
    assert_eq!(m.key_for(0), Some(PREFETCH_KEY));
    assert_eq!(m.key_for(1), Some(PREFETCH_KEY));
    assert_eq!(m.key_for(2), Some("skd://real"));
    assert_eq!(m.key_for(4), Some("skd://real"));
    assert_eq!(m.key_for_description(1), Some(PREFETCH_KEY));
    assert_eq!(m.key_for_description(2), Some("skd://real"));
    assert_eq!(m.key_for_description(0), None);
    assert_eq!(m.key_for_description(3), None);

    // A repeated tag is the same key, not a new sample description.
    let m = media(&[PREFETCH_KEY, "skd://real", "", "skd://real"], &[1.0; 4]);
    assert_eq!(m.keys(), [PREFETCH_KEY, "skd://real"]);
    assert_eq!(m.key_for(3), Some("skd://real"));

    assert_eq!(media(&["skd://only"], &[1.0]).keys(), ["skd://only"]);
    assert!(media(&[], &[]).keys().is_empty());
    assert_eq!(media(&[], &[]).key_for(0), None);
}

#[test]
fn effective_key_per_segment() {
    let m = media(
        &[PREFETCH_KEY, "skd://real", "", "", "skd://next", ""],
        &[1.0; 6],
    );
    let want = [
        PREFETCH_KEY,
        "skd://real",
        "skd://real",
        "skd://real",
        "skd://next",
        "skd://next",
    ];
    for (i, w) in want.iter().enumerate() {
        assert_eq!(m.key_for(i), Some(*w), "segment {i}");
    }
    assert_eq!(m.key_for(99), Some("skd://next"));
    assert_eq!(media(&[], &[]).key_for(3), None);
    assert_eq!(media(&["", "skd://k"], &[1.0; 2]).key_for(0), None);
    assert_eq!(
        media(&["", "skd://k"], &[1.0; 2]).key_for(5),
        Some("skd://k")
    );
}

#[test]
fn prefetch_key_uses_adam_id_zero() {
    assert_eq!(key_adam_id("1440833098", PREFETCH_KEY), "0");
    assert_eq!(key_adam_id("1440833098", &PREFETCH_KEY.to_uppercase()), "0");
    assert_eq!(
        key_adam_id("1440833098", "skd://itunes.apple.com/p1238037727/c6"),
        "1440833098"
    );
    assert_eq!(key_adam_id("1440833098", ""), "1440833098");
}

#[test]
fn segment_for_seconds() {
    let m = media(&["", "", ""], &[10.0, 10.0, 10.0]);
    for (secs, want) in [
        (0.0, (0, 0.0)),
        (9.99, (0, 0.0)),
        (10.0, (1, 10.0)),
        (25.0, (2, 20.0)),
        (30.0, (2, 20.0)),
        (999.0, (2, 20.0)),
        (-5.0, (0, 0.0)),
        (f64::NAN, (0, 0.0)),
        (f64::INFINITY, (2, 20.0)),
    ] {
        assert_eq!(m.segment_for(secs), want, "{secs}");
    }
    assert_eq!(media(&[], &[]).segment_for(5.0), (0, 0.0));
    assert_eq!(media(&[], &[]).duration_ms(), 0);
}

// ── Robustness: malformed input is an error, never a panic ──────────────────

#[test]
fn truncated_and_mutated_playlists_never_panic() {
    let fixtures = [
        MASTER_AUDIO,
        MASTER_VIDEO,
        CBCS_ALAC,
        CBCS_MIXED,
        MEDIA_ENCRYPTED,
        MEDIA_UNENCRYPTED,
    ];
    let base = base();
    let mut seed = 0x9e37_79b9_7f4a_7c15_u64;
    let mut next = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    const ALPHABET: &[u8] = b"#:,=\"@\n\r-0123456789.xX \xff";
    for text in fixtures {
        for cut in 0..=text.len() {
            let s = String::from_utf8_lossy(&text.as_bytes()[..cut]);
            let _ = Master::parse(&base, &s);
            let _ = CbcsMedia::parse(&base, &s);
        }
        for _ in 0..2000 {
            let mut bytes = text.as_bytes().to_vec();
            for _ in 0..1 + next() % 8 {
                let at = (next() as usize) % bytes.len();
                match next() % 3 {
                    0 => bytes[at] = ALPHABET[(next() as usize) % ALPHABET.len()],
                    1 => {
                        bytes.remove(at);
                    }
                    _ => bytes.insert(at, ALPHABET[(next() as usize) % ALPHABET.len()]),
                }
            }
            let s = String::from_utf8_lossy(&bytes);
            if let Ok(m) = CbcsMedia::parse(&base, &s) {
                let _ = (
                    m.keys(),
                    m.key_for(usize::MAX),
                    m.key_for_description(u32::MAX),
                    m.segment_for(1e9),
                    m.duration_ms(),
                );
                assert!(
                    m.ranges
                        .iter()
                        .all(|(o, l)| o.checked_add(*l).is_some() && *l > 0)
                );
                assert_eq!(m.ranges.len(), m.key_uris.len());
                assert_eq!(m.ranges.len(), m.durations.len());
            }
            if let Ok(m) = Master::parse(&base, &s) {
                let _ = (
                    m.select_alac(true),
                    m.select_alac(false),
                    m.select_aac(),
                    m.select_atmos(),
                );
            }
        }
    }
}
