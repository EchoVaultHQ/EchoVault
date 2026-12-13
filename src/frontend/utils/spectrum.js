// Small, dependency-free spectrum analysis for the Enhance results panel.
// Computes a long-term average spectrum (dB) so an MP3's lowpass shelf and the
// reconstructed FLAC's extended top end can be compared at a glance.

const FFT_SIZE = 2048

export function fft(re, im) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k
        const b = a + len / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

/**
 * Average magnitude spectrum in dB (relative to full scale) over up to
 * `maxFrames` evenly spaced frames. Returns `points` bins from 0 to Nyquist.
 */
export function averageSpectrum(samples, sampleRate, { points = 96, maxFrames = 48 } = {}) {
  const frames = Math.max(0, Math.floor((samples.length - FFT_SIZE) / (FFT_SIZE / 2)) + 1)
  if (frames <= 0) return { db: new Array(points).fill(-120), sampleRate }
  const hop = Math.max(1, Math.floor(frames / maxFrames))
  const half = FFT_SIZE / 2
  const acc = new Float64Array(half)
  const window = new Float64Array(FFT_SIZE)
  for (let i = 0; i < FFT_SIZE; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1))
  const re = new Float64Array(FFT_SIZE)
  const im = new Float64Array(FFT_SIZE)
  let used = 0
  for (let f = 0; f < frames; f += hop) {
    const start = f * half
    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = (samples[start + i] || 0) * window[i]
      im[i] = 0
    }
    fft(re, im)
    for (let k = 0; k < half; k++) acc[k] += Math.hypot(re[k], im[k])
    used++
  }
  const db = new Array(points)
  const per = half / points
  for (let p = 0; p < points; p++) {
    let sum = 0
    let count = 0
    for (let k = Math.floor(p * per); k < Math.floor((p + 1) * per) && k < half; k++) {
      sum += acc[k] / used
      count++
    }
    const mag = count ? sum / count : 0
    // FFT_SIZE / 4 normalises a full-scale sine to ~0 dBFS under a Hann window
    db[p] = Math.max(-120, 20 * Math.log10(mag / (FFT_SIZE / 4) + 1e-9))
  }
  return { db, sampleRate }
}

/** Highest frequency (Hz) whose level is within `floorDb` of the spectrum's peak. */
export function rolloffHz({ db, sampleRate }, floorDb = 60) {
  if (!db?.length) return 0
  const peak = Math.max(...db)
  let last = 0
  for (let i = 0; i < db.length; i++) if (db[i] >= peak - floorDb) last = i
  return Math.round(((last + 1) / db.length) * (sampleRate / 2))
}

/** Decode a file's bytes and return its average spectrum (mono mix, middle 30 s). */
export async function analyseFile(bytes, AudioCtx = globalThis.AudioContext) {
  const ctx = new AudioCtx()
  try {
    const copy = bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes.slice(0)
    const buf = await ctx.decodeAudioData(copy)
    const len = buf.length
    const span = Math.min(len, Math.floor(buf.sampleRate * 30))
    const from = Math.max(0, Math.floor((len - span) / 2))
    const mono = new Float32Array(span)
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const ch = buf.getChannelData(c)
      for (let i = 0; i < span; i++) mono[i] += ch[from + i] / buf.numberOfChannels
    }
    return averageSpectrum(mono, buf.sampleRate)
  } finally {
    ctx.close?.()
  }
}
