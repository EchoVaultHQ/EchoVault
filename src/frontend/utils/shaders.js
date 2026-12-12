// Fragment shaders for ui/ShaderBackground.vue. GLSL ES 1.00 so they run on
// WebGL1 as well. Output is premultiplied alpha so the canvas composites over
// whatever surface sits behind it. Kept deliberately soft: the canvas renders
// at low resolution and is scaled up, like the reference "replay" backgrounds.

export const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

const COMMON = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_color;
uniform float u_intensity;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec2(17.0, 9.0);
    a *= 0.5;
  }
  return v;
}
// premultiplied output with a hint of dither to avoid banding on dark surfaces
vec4 emit(vec3 col, float a) {
  a = clamp(a, 0.0, 1.0);
  float d = (hash(gl_FragCoord.xy + u_time) - 0.5) / 255.0;
  return vec4(col * a + d * a, a);
}
`

// Slow domain-warped noise clouds.
const CLOUDS = `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float asp = u_res.x / u_res.y;
  vec2 p = vec2(uv.x * asp, uv.y) * 1.7;
  float t = u_time * 0.05;
  vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
  float f = fbm(p + 2.0 * q + t * 0.5);
  float a = smoothstep(0.28, 0.9, f) * u_intensity;
  vec3 col = u_color * (0.55 + 0.7 * f);
  gl_FragColor = emit(col, a);
}
`

// Soft rippling rings that drift outward from a wandering centre.
const RINGS = `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float asp = u_res.x / u_res.y;
  vec2 c = vec2(0.5 + 0.08 * sin(u_time * 0.07), 0.55 + 0.06 * cos(u_time * 0.05));
  vec2 p = (uv - c) * vec2(asp, 1.0);
  float warp = fbm(p * 3.0 + u_time * 0.04) * 0.12;
  float d = length(p) + warp;
  float w = 0.5 + 0.5 * sin(d * 13.0 - u_time * 0.35);
  float ring = smoothstep(0.55, 1.0, w);
  float fall = exp(-d * 1.5);
  float a = (ring * 0.85 + 0.12) * fall * u_intensity;
  gl_FragColor = emit(u_color * (0.7 + 0.5 * ring), a);
}
`

// Horizontal curtains of light that sway slowly.
const AURORA = `
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float asp = u_res.x / u_res.y;
  float t = u_time * 0.04;
  float x = uv.x * asp;
  float sway = fbm(vec2(x * 1.1, t)) - 0.5;
  float band1 = 1.0 - abs(uv.y - (0.62 + sway * 0.5)) * 2.6;
  float band2 = 1.0 - abs(uv.y - (0.40 + (fbm(vec2(x * 0.9 + 7.0, t * 1.3)) - 0.5) * 0.5)) * 3.4;
  float a = (smoothstep(0.0, 1.0, band1) * 0.9 + smoothstep(0.0, 1.0, band2) * 0.6);
  a *= 0.55 + 0.45 * fbm(vec2(x * 2.0, uv.y * 2.0 - t * 2.0));
  gl_FragColor = emit(u_color * (0.6 + 0.6 * a), a * u_intensity);
}
`

export const FRAGMENTS = {
  clouds: COMMON + CLOUDS,
  rings: COMMON + RINGS,
  aurora: COMMON + AURORA,
}

export const VARIANTS = Object.keys(FRAGMENTS)
