//! Procedural record-sleeve PNG covers for [`crate::mock::MockCatalog::image`].
//!
//! Draws anti-aliased geometric compositions and crisp geometric-sans album titles into an RGB
//! buffer and wraps it in a spec-compliant stored-DEFLATE PNG with zero external dependencies.

const fn rgb(hex: u32) -> [u8; 3] {
    [(hex >> 16) as u8, (hex >> 8) as u8, hex as u8]
}

/// Curated studio palettes for mock albums and playlists: `(bg, accent, ink, secondary)`.
const SLEEVE_PALETTES: &[[u32; 4]] = &[
    [0x182438, 0xD9534F, 0xF2EFE9, 0x2D4A6E], // 0: Midnight Arcade
    [0xE6EAE4, 0x214235, 0x1C2B24, 0xC4A564], // 1: Glass Gardens
    [0x1D1F22, 0xC85A32, 0xE8DDCE, 0x4B545E], // 2: Low Orbit
    [0x2E1620, 0xC97B84, 0xF4EAE1, 0x6E2E41], // 3: Velvet Static
    [0xEDE6D8, 0xD18F3B, 0x22252A, 0xB5AA96], // 4: Paper Moons
    [0x1B2632, 0xDC8B3C, 0xF0E8DC, 0x8F3F2B], // 5: Afterglow Theory
    [0xF3F1EC, 0x2855A8, 0x1A1A1C, 0xD64234], // 6: Chromatic
    [0x243440, 0x9BB4C2, 0xEBF1F5, 0x466375], // 7: Northern Wires
    [0xD99B52, 0x6E2C1B, 0x241610, 0xB55C32], // 8: Heat Mirage
    [0x2B2C30, 0x4FA397, 0xECEAE4, 0x4A4C52], // 9: Soft Machines
    [0xB8283A, 0xF2A3AD, 0xFAF5F5, 0x821A28], // 10+: Editorial playlists
    [0x1E4E78, 0x89C4E8, 0xF2F6FA, 0x143452],
    [0x1F5642, 0x8EC7AD, 0xF2F7F4, 0x153B2D],
    [0x363842, 0xD49A6A, 0xF4F2EE, 0x24262E],
    [0xB85428, 0xF0C48C, 0xFAF4EC, 0x853A1A],
];

pub fn palette_hex(idx: usize) -> (String, String, String) {
    let [bg, accent, ink, _] = SLEEVE_PALETTES[idx % SLEEVE_PALETTES.len()];
    (
        format!("{bg:06x}"),
        format!("{accent:06x}"),
        format!("{ink:06x}"),
    )
}

/// Renders a square record sleeve PNG (`side × side`, clamped to `64..=360`) for artwork slot `idx`.
pub fn render_cover_png(idx: usize, title: &str, artist: &str, requested_side: u32) -> Vec<u8> {
    let side = requested_side.clamp(64, 360) as usize;
    let mut canvas = Canvas::new(side);
    let [bg, accent, ink, sec] = SLEEVE_PALETTES[idx % SLEEVE_PALETTES.len()].map(rgb);
    canvas.fill(bg);

    match idx % 10 {
        0 => {
            canvas.fill_circle(0.72, 0.56, 0.44, sec, 1.0);
            canvas.fill_circle(0.72, 0.56, 0.28, accent, 1.0);
            canvas.fill_circle(0.72, 0.56, 0.11, bg, 1.0);
            canvas.stroke_circle(0.72, 0.56, 0.36, 0.005, ink, 0.35);
            canvas.fill_rect(0.08, 0.78, 0.34, 0.012, accent, 0.9);
        }
        1 => {
            canvas.fill_circle(0.36, 0.56, 0.29, accent, 0.92);
            canvas.fill_circle(0.64, 0.48, 0.25, sec, 0.78);
            canvas.stroke_circle(0.50, 0.52, 0.34, 0.004, ink, 0.28);
            canvas.fill_rect(0.08, 0.24, 0.84, 0.003, ink, 0.2);
        }
        2 => {
            canvas.stroke_circle(0.50, 0.56, 0.38, 0.003, ink, 0.22);
            canvas.stroke_circle(0.50, 0.56, 0.29, 0.003, ink, 0.30);
            canvas.fill_circle(0.50, 0.56, 0.20, accent, 1.0);
            canvas.fill_circle(0.58, 0.52, 0.18, bg, 0.96);
            canvas.fill_circle(0.24, 0.42, 0.025, ink, 0.85);
        }
        3 => {
            canvas.fill_diagonal(0.45, true, sec, 0.85);
            for k in 0..7 {
                let h = 0.16 + ((k * 3) % 5) as f32 * 0.055;
                canvas.fill_rect(0.10 + k as f32 * 0.055, 0.90 - h, 0.028, h, accent, 0.92);
            }
            canvas.fill_circle(0.76, 0.32, 0.12, ink, 0.16);
        }
        4 => {
            canvas.fill_rect(0.0, 0.66, 1.0, 0.34, ink, 0.92);
            canvas.fill_rect(0.0, 0.62, 1.0, 0.04, sec, 0.75);
            canvas.fill_circle(0.68, 0.42, 0.16, accent, 1.0);
            canvas.fill_circle(0.74, 0.39, 0.145, bg, 1.0);
        }
        5 => {
            for (y, h, c, a) in [
                (0.46, 0.10, sec, 0.85),
                (0.56, 0.10, accent, 0.92),
                (0.66, 0.08, ink, 0.18),
                (0.74, 0.26, rgb(0x111822), 0.9),
            ] {
                canvas.fill_rect(0.08, y, 0.84, h, c, a);
            }
            canvas.fill_circle(0.50, 0.46, 0.13, accent, 1.0);
        }
        6 => {
            canvas.fill_rect(0.08, 0.30, 0.40, 0.30, accent, 1.0);
            canvas.fill_rect(0.52, 0.30, 0.40, 0.30, sec, 1.0);
            canvas.fill_rect(0.08, 0.64, 0.84, 0.26, ink, 0.92);
            canvas.fill_circle(0.28, 0.45, 0.09, bg, 1.0);
            canvas.fill_circle(0.72, 0.45, 0.09, rgb(0xE3A92E), 1.0);
        }
        7 => {
            for k in 0..9 {
                let y = 0.34 + k as f32 * 0.062;
                let w = 0.004 + (k % 3) as f32 * 0.0025;
                canvas.stroke_segment(0.08, y + 0.06, 0.92, y - 0.06, w, accent, 0.72);
            }
            canvas.fill_circle(0.76, 0.72, 0.14, sec, 0.95);
            canvas.stroke_circle(0.76, 0.72, 0.18, 0.004, ink, 0.45);
        }
        8 => {
            canvas.fill_circle(0.74, 0.34, 0.12, rgb(0xF5EAD8), 0.95);
            canvas.fill_wave(0.54, 0.045, 5.2, 0.4, sec, 0.92);
            canvas.fill_wave(0.68, 0.040, 4.4, 2.1, accent, 0.96);
            canvas.fill_wave(0.82, 0.030, 6.0, 4.0, ink, 0.92);
        }
        _ => {
            for r in 0..6 {
                for c in 0..6 {
                    let hit = r == 2 && c == 4;
                    canvas.fill_circle(
                        0.22 + c as f32 * 0.112,
                        0.34 + r as f32 * 0.098,
                        if hit { 0.032 } else { 0.024 },
                        if hit { accent } else { sec },
                        if hit { 1.0 } else { 0.9 },
                    );
                }
            }
            canvas.fill_rect(0.08, 0.24, 0.84, 0.004, ink, 0.25);
        }
    }

    let title_y = 0.085;
    let title_h = if title.len() > 14 { 0.056 } else { 0.068 };
    canvas.draw_text(title, 0.08, title_y, title_h, 0.0085, ink, 0.96);
    canvas.draw_text(
        artist,
        0.08,
        title_y + title_h + 0.028,
        0.036,
        0.0055,
        ink,
        0.68,
    );
    canvas.add_grain(idx as u64);

    encode_png_rgb(&canvas.rgb, side as u32, side as u32)
}

struct Canvas {
    side: usize,
    rgb: Vec<u8>,
}

impl Canvas {
    fn new(side: usize) -> Self {
        Self {
            side,
            rgb: vec![0u8; side * side * 3],
        }
    }

    fn fill(&mut self, c: [u8; 3]) {
        for px in self.rgb.as_chunks_mut::<3>().0 {
            *px = c;
        }
    }

    #[inline]
    fn blend_px(&mut self, x: usize, y: usize, c: [u8; 3], a: f32) {
        if a <= 0.001 || x >= self.side || y >= self.side {
            return;
        }
        let i = (y * self.side + x) * 3;
        if a >= 0.999 {
            self.rgb[i..i + 3].copy_from_slice(&c);
            return;
        }
        let inv = 1.0 - a;
        self.rgb[i] = (self.rgb[i] as f32 * inv + c[0] as f32 * a).round() as u8;
        self.rgb[i + 1] = (self.rgb[i + 1] as f32 * inv + c[1] as f32 * a).round() as u8;
        self.rgb[i + 2] = (self.rgb[i + 2] as f32 * inv + c[2] as f32 * a).round() as u8;
    }

    fn fill_rect(&mut self, x: f32, y: f32, w: f32, h: f32, c: [u8; 3], alpha: f32) {
        let s = self.side as f32;
        let (rx0, ry0, rx1, ry1) = (x * s, y * s, (x + w) * s, (y + h) * s);
        let x0 = (rx0.floor() as isize - 1).max(0) as usize;
        let y0 = (ry0.floor() as isize - 1).max(0) as usize;
        let x1 = (rx1.ceil() as usize + 1).min(self.side);
        let y1 = (ry1.ceil() as usize + 1).min(self.side);
        for py in y0..y1 {
            let cy = py as f32 + 0.5;
            let dy = (ry0 - cy).max(cy - ry1);
            if dy >= 0.5 {
                continue;
            }
            for px in x0..x1 {
                let cx = px as f32 + 0.5;
                let dx = (rx0 - cx).max(cx - rx1);
                let cov = (0.5 - dx.max(dy)).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, c, alpha * cov);
                }
            }
        }
    }

    fn fill_circle(&mut self, cx: f32, cy: f32, r: f32, c: [u8; 3], alpha: f32) {
        let s = self.side as f32;
        let (pxc, pyc, pr) = (cx * s, cy * s, r * s);
        let r_out = pr + 0.5;
        let r_in = (pr - 0.5).max(0.0);
        let (r_out_sq, r_in_sq) = (r_out * r_out, r_in * r_in);
        let x0 = ((pxc - r_out).floor() as isize).max(0) as usize;
        let y0 = ((pyc - r_out).floor() as isize).max(0) as usize;
        let x1 = ((pxc + r_out).ceil() as usize + 1).min(self.side);
        let y1 = ((pyc + r_out).ceil() as usize + 1).min(self.side);
        for py in y0..y1 {
            let dy = py as f32 + 0.5 - pyc;
            let dy2 = dy * dy;
            for px in x0..x1 {
                let dx = px as f32 + 0.5 - pxc;
                let d2 = dx * dx + dy2;
                if d2 >= r_out_sq {
                    continue;
                }
                let cov = if d2 <= r_in_sq {
                    1.0
                } else {
                    (0.5 - (d2.sqrt() - pr)).clamp(0.0, 1.0)
                };
                self.blend_px(px, py, c, alpha * cov);
            }
        }
    }

    fn stroke_circle(&mut self, cx: f32, cy: f32, r: f32, width: f32, c: [u8; 3], alpha: f32) {
        let s = self.side as f32;
        let (pxc, pyc, pr, hw) = (cx * s, cy * s, r * s, (width * s * 0.5).max(0.6));
        let outer = pr + hw + 0.5;
        let inner = (pr - hw - 0.5).max(0.0);
        let (outer_sq, inner_sq) = (outer * outer, inner * inner);
        let x0 = ((pxc - outer).floor() as isize).max(0) as usize;
        let y0 = ((pyc - outer).floor() as isize).max(0) as usize;
        let x1 = ((pxc + outer).ceil() as usize + 1).min(self.side);
        let y1 = ((pyc + outer).ceil() as usize + 1).min(self.side);
        for py in y0..y1 {
            let dy = py as f32 + 0.5 - pyc;
            let dy2 = dy * dy;
            for px in x0..x1 {
                let dx = px as f32 + 0.5 - pxc;
                let d2 = dx * dx + dy2;
                if d2 >= outer_sq || d2 <= inner_sq {
                    continue;
                }
                let cov = (0.5 - ((d2.sqrt() - pr).abs() - hw)).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, c, alpha * cov);
                }
            }
        }
    }

    fn fill_diagonal(&mut self, offset: f32, below: bool, c: [u8; 3], alpha: f32) {
        let s = self.side as f32;
        for py in 0..self.side {
            let ny = (py as f32 + 0.5) / s;
            for px in 0..self.side {
                let nx = (px as f32 + 0.5) / s;
                let d = (ny - (nx * 0.72 + offset)) * s;
                let cov = (0.5 - if below { -d } else { d }).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, c, alpha * cov);
                }
            }
        }
    }

    fn fill_wave(&mut self, y_base: f32, amp: f32, freq: f32, phase: f32, c: [u8; 3], alpha: f32) {
        let s = self.side as f32;
        let y0 = (((y_base - amp) * s).floor() as isize - 2).max(0) as usize;
        let wave_ys: Vec<f32> = (0..self.side)
            .map(|px| y_base + amp * (((px as f32 + 0.5) / s) * freq + phase).sin())
            .collect();
        for py in y0..self.side {
            let ny = (py as f32 + 0.5) / s;
            for (px, &wave_y) in wave_ys.iter().enumerate() {
                let cov = (0.5 - (wave_y - ny) * s).clamp(0.0, 1.0);
                if cov > 0.0 {
                    self.blend_px(px, py, c, alpha * cov);
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn stroke_segment(
        &mut self,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        width: f32,
        c: [u8; 3],
        alpha: f32,
    ) {
        let s = self.side as f32;
        let (ax, ay, bx, by) = (x0 * s, y0 * s, x1 * s, y1 * s);
        let hw = (width * s * 0.5).max(0.65);
        let pad = hw + 0.5;
        let pad_sq = pad * pad;
        let inner = (hw - 0.5).max(0.0);
        let inner_sq = inner * inner;
        let min_x = (ax.min(bx) - pad).floor().max(0.0) as usize;
        let min_y = (ay.min(by) - pad).floor().max(0.0) as usize;
        let max_x = ((ax.max(bx) + pad).ceil() as usize + 1).min(self.side);
        let max_y = ((ay.max(by) + pad).ceil() as usize + 1).min(self.side);
        let (abx, aby) = (bx - ax, by - ay);
        let inv_ab2 = 1.0 / (abx * abx + aby * aby).max(1e-6);
        for py in min_y..max_y {
            let p_y = py as f32 + 0.5;
            for px in min_x..max_x {
                let p_x = px as f32 + 0.5;
                let t = (((p_x - ax) * abx + (p_y - ay) * aby) * inv_ab2).clamp(0.0, 1.0);
                let dx = p_x - (ax + abx * t);
                let dy = p_y - (ay + aby * t);
                let d2 = dx * dx + dy * dy;
                if d2 >= pad_sq {
                    continue;
                }
                let cov = if d2 <= inner_sq {
                    1.0
                } else {
                    (0.5 - (d2.sqrt() - hw)).clamp(0.0, 1.0)
                };
                self.blend_px(px, py, c, alpha * cov);
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn draw_text(
        &mut self,
        text: &str,
        x: f32,
        y: f32,
        height: f32,
        stroke: f32,
        c: [u8; 3],
        alpha: f32,
    ) {
        let gw = height * 0.62;
        let advance = height * 0.76;
        let mut cursor = x;
        for raw in text.chars() {
            if cursor + gw > 0.92 {
                break;
            }
            let ch = raw.to_ascii_uppercase();
            if ch == ' ' {
                cursor += advance * 0.55;
                continue;
            }
            for &[x0, y0, x1, y1] in glyph_strokes(ch) {
                self.stroke_segment(
                    cursor + (x0 as f32 * 0.01) * gw,
                    y + (y0 as f32 * 0.01) * height,
                    cursor + (x1 as f32 * 0.01) * gw,
                    y + (y1 as f32 * 0.01) * height,
                    stroke,
                    c,
                    alpha,
                );
            }
            cursor += if matches!(ch, 'I' | '1' | '\'' | '.') {
                advance * 0.55
            } else {
                advance
            };
        }
    }

    fn add_grain(&mut self, seed_in: u64) {
        let mut seed = seed_in.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ 0xA076_1D64_78BD_642F;
        for px in self.rgb.as_chunks_mut::<3>().0 {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            let delta = ((seed >> 56) as i16 % 7) - 3;
            for ch in px.iter_mut() {
                *ch = (*ch as i16 + delta).clamp(0, 255) as u8;
            }
        }
    }
}

/// Minimal geometric-sans stroke table in hundredths of glyph box `[0, 100] × [0, 100]`.
#[rustfmt::skip]
fn glyph_strokes(ch: char) -> &'static [[u8; 4]] {
    match ch {
        'A' => &[[0,100,50,0],[50,0,100,100],[18,66,82,66]],
        'B' => &[[0,0,0,100],[0,0,72,0],[72,0,90,14],[90,14,90,34],[90,34,72,48],[0,48,78,48],[78,48,96,64],[96,64,96,84],[96,84,78,100],[78,100,0,100]],
        'C' => &[[92,18,72,0],[72,0,30,0],[30,0,6,24],[6,24,6,76],[6,76,30,100],[30,100,72,100],[72,100,92,82]],
        'D' => &[[0,0,0,100],[0,0,62,0],[62,0,94,28],[94,28,94,72],[94,72,62,100],[62,100,0,100]],
        'E' => &[[0,0,0,100],[0,0,88,0],[0,48,72,48],[0,100,90,100]],
        'F' => &[[0,0,0,100],[0,0,88,0],[0,48,70,48]],
        'G' => &[[92,18,72,0],[72,0,30,0],[30,0,6,24],[6,24,6,76],[6,76,30,100],[30,100,76,100],[76,100,94,78],[94,78,94,54],[94,54,56,54]],
        'H' => &[[0,0,0,100],[94,0,94,100],[0,48,94,48]],
        'I' => &[[28,0,28,100]],
        'J' => &[[84,0,84,76],[84,76,62,100],[62,100,26,100],[26,100,8,80]],
        'K' => &[[0,0,0,100],[92,0,6,54],[34,38,94,100]],
        'L' => &[[0,0,0,100],[0,100,86,100]],
        'M' => &[[0,100,0,0],[0,0,50,60],[50,60,100,0],[100,0,100,100]],
        'N' => &[[0,100,0,0],[0,0,92,100],[92,100,92,0]],
        'O' | '0' => &[[30,0,70,0],[70,0,94,24],[94,24,94,76],[94,76,70,100],[70,100,30,100],[30,100,6,76],[6,76,6,24],[6,24,30,0]],
        'P' => &[[0,0,0,100],[0,0,72,0],[72,0,94,16],[94,16,94,38],[94,38,72,54],[72,54,0,54]],
        'Q' => &[[30,0,70,0],[70,0,94,24],[94,24,94,76],[94,76,70,100],[70,100,30,100],[30,100,6,76],[6,76,6,24],[6,24,30,0],[62,74,100,104]],
        'R' => &[[0,0,0,100],[0,0,72,0],[72,0,94,16],[94,16,94,38],[94,38,72,54],[72,54,0,54],[56,54,94,100]],
        'S' => &[[88,16,70,0],[70,0,26,0],[26,0,8,18],[8,18,14,38],[14,38,84,60],[84,60,92,82],[92,82,72,100],[72,100,26,100],[26,100,6,82]],
        'T' => &[[0,0,100,0],[50,0,50,100]],
        'U' => &[[6,0,6,74],[6,74,30,100],[30,100,70,100],[70,100,94,74],[94,74,94,0]],
        'V' => &[[0,0,50,100],[50,100,100,0]],
        'W' => &[[0,0,22,100],[22,100,50,40],[50,40,78,100],[78,100,100,0]],
        'X' => &[[4,0,96,100],[96,0,4,100]],
        'Y' => &[[0,0,50,50],[100,0,50,50],[50,50,50,100]],
        'Z' => &[[4,0,96,0],[96,0,4,100],[4,100,96,100]],
        '&' => &[[92,96,16,24],[16,24,24,4],[24,4,56,4],[56,4,64,24],[64,24,10,70],[10,70,18,96],[18,96,58,96],[58,96,92,58]],
        '-' => &[[15,50,85,50]],
        '.' => &[[24,92,30,98]],
        '\'' => &[[28,0,24,24]],
        '1' => &[[12,20,42,0],[42,0,42,100]],
        '2' => &[[8,20,30,0],[30,0,72,0],[72,0,92,22],[92,22,8,100],[8,100,94,100]],
        _ => &[],
    }
}

/// Encodes an RGB8 buffer into a valid PNG using stored (uncompressed) zlib/DEFLATE blocks
/// written directly into the output buffer in a single allocation.
fn encode_png_rgb(rgb: &[u8], width: u32, height: u32) -> Vec<u8> {
    let row_len = width as usize * 3;
    let stride = row_len + 1;
    let h = height as usize;
    let rows_per_block = (65535 / stride).max(1);
    let block_count = h.div_ceil(rows_per_block);
    let zlib_len = 2 + h * stride + block_count * 5 + 4;

    let mut out = Vec::with_capacity(8 + 25 + 12 + zlib_len + 12);
    out.extend_from_slice(b"\x89PNG\r\n\x1a\n");

    let mut ihdr = [0u8; 13];
    ihdr[0..4].copy_from_slice(&width.to_be_bytes());
    ihdr[4..8].copy_from_slice(&height.to_be_bytes());
    ihdr[8] = 8;
    ihdr[9] = 2;
    write_chunk(&mut out, b"IHDR", &ihdr);

    let idat_len_pos = out.len();
    out.extend_from_slice(&(zlib_len as u32).to_be_bytes());
    let idat_crc_start = out.len();
    out.extend_from_slice(b"IDAT");
    out.extend_from_slice(&[0x78, 0x01]);

    let mut adler = Adler32::new();
    let mut y = 0;
    while y < h {
        let y_end = (y + rows_per_block).min(h);
        let block_len = ((y_end - y) * stride) as u16;
        out.push(u8::from(y_end == h));
        out.extend_from_slice(&block_len.to_le_bytes());
        out.extend_from_slice(&(!block_len).to_le_bytes());
        for row_idx in y..y_end {
            out.push(0);
            let row = &rgb[row_idx * row_len..(row_idx + 1) * row_len];
            out.extend_from_slice(row);
            adler.update_byte(0);
            adler.update(row);
        }
        y = y_end;
    }
    out.extend_from_slice(&adler.finish().to_be_bytes());

    let actual_zlib_len = (out.len() - idat_crc_start - 4) as u32;
    out[idat_len_pos..idat_len_pos + 4].copy_from_slice(&actual_zlib_len.to_be_bytes());
    let crc = !crc32_update(0xFFFF_FFFF, &out[idat_crc_start..]);
    out.extend_from_slice(&crc.to_be_bytes());
    write_chunk(&mut out, b"IEND", &[]);
    out
}

fn write_chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32_update(crc32_update(0xFFFF_FFFF, kind), data);
    out.extend_from_slice(&(!crc).to_be_bytes());
}

const CRC32_TABLE: [u32; 256] = {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut bit = 0;
        while bit < 8 {
            c = if c & 1 != 0 {
                (c >> 1) ^ 0xEDB8_8320
            } else {
                c >> 1
            };
            bit += 1;
        }
        table[i] = c;
        i += 1;
    }
    table
};

fn crc32_update(mut crc: u32, bytes: &[u8]) -> u32 {
    for &b in bytes {
        crc = CRC32_TABLE[((crc ^ b as u32) & 0xFF) as usize] ^ (crc >> 8);
    }
    crc
}

struct Adler32 {
    s1: u32,
    s2: u32,
}

impl Adler32 {
    const MOD: u32 = 65521;
    const NMAX: usize = 5552;

    fn new() -> Self {
        Self { s1: 1, s2: 0 }
    }

    #[inline]
    fn update_byte(&mut self, b: u8) {
        self.s1 += b as u32;
        if self.s1 >= Self::MOD {
            self.s1 -= Self::MOD;
        }
        self.s2 += self.s1;
        if self.s2 >= Self::MOD {
            self.s2 -= Self::MOD;
        }
    }

    fn update(&mut self, bytes: &[u8]) {
        for chunk in bytes.chunks(Self::NMAX) {
            for &b in chunk {
                self.s1 += b as u32;
                self.s2 += self.s1;
            }
            self.s1 %= Self::MOD;
            self.s2 %= Self::MOD;
        }
    }

    fn finish(self) -> u32 {
        (self.s2 << 16) | self.s1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checksums_match_standard_vectors() {
        let crc = !crc32_update(0xFFFF_FFFF, b"123456789");
        assert_eq!(crc, 0xCBF4_3926);

        let mut adler = Adler32::new();
        adler.update(b"Wikipedia");
        assert_eq!(adler.finish(), 0x11E6_0398);
    }
}
