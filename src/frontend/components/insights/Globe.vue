<template>
  <div
    ref="host"
    class="globe"
    aria-hidden="true"
    @pointerenter="spin(false)"
    @pointerleave="onLeave"
    @pointerdown="down = { x: $event.clientX, y: $event.clientY }"
    @pointermove="onMove"
    @pointerup="onUp"
  >
    <p v-if="failed" class="failed">{{ t("insights.noGlobe") }}</p>
  </div>
</template>

<script setup>
// Countries are painted on a flat canvas and wrapped round a sphere, so a ray
// hit's texture coordinate is also the point to test against their outlines.
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import { useI18n } from "vue-i18n"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import map from "../../assets/globeMap.json"
// NASA imagery, public domain
import earthUrl from "../../assets/globe/earth.jpg"
import nightUrl from "../../assets/globe/night.jpg"
import { colorReader, mixed, strength, watchTheme } from "./canvas.js"
import { prefersReducedMotion } from "../../utils/motion.js"

const props = defineProps({
  counts: { type: Object, default: () => ({}) },
  playing: { type: String, default: null },
  view: { type: String, default: "mesh" }, // mesh | satellite
})
const emit = defineEmits(["select", "hover"])
const { t } = useI18n()

const NEAR = 1.6
const FAR = 5
const DISTANCE = 2.9

const host = ref(null)
const failed = ref(false)
let down = null
let hovered = null
let renderer, scene, camera, controls, frame, read, paint, paintCtx, texture
let front, back, earth, glow, marker
let shapes = []
let resizeObserver = null
let stopTheme = null
let turning = null // camera move towards the playing country

const spot = ([lon, lat], radius) =>
  new THREE.Vector3().setFromSphericalCoords(
    radius,
    THREE.MathUtils.degToRad(90 - lat),
    THREE.MathUtils.degToRad(lon + 90)
  )

function repaint() {
  if (!paintCtx) return
  const values = Object.values(props.counts)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const edge = read("var(--text-secondary)")
  const bright = read("var(--text-primary)")
  paintCtx.clearRect(0, 0, map.width, map.height)
  paintCtx.lineJoin = "round"
  for (const { code, path } of shapes) {
    const count = props.counts[code]
    if (code && (count || code === props.playing)) {
      paintCtx.fillStyle = code === props.playing ? bright : read(mixed(strength(count, min, max)))
      paintCtx.fill(path)
    }
    paintCtx.strokeStyle = code === hovered ? bright : edge
    paintCtx.lineWidth = code === hovered ? 3 : 1
    paintCtx.stroke(path)
  }
  texture.needsUpdate = true
  glow.material.color.setStyle(read("color-mix(in srgb, var(--accent) 100%, transparent)"), THREE.SRGBColorSpace)
}

function applyView() {
  if (!scene) return
  const satellite = props.view === "satellite"
  earth.visible = satellite
  glow.visible = back.visible = !satellite
}

// a pin standing over the country of the song now playing
function placeMarker() {
  if (!scene) return
  marker.clear()
  const country = map.countries.find((c) => c.code === props.playing)
  if (!country) return
  const color = new THREE.Color().setStyle(read("color-mix(in srgb, var(--text-primary) 100%, transparent)"), THREE.SRGBColorSpace)
  const tip = spot(country.at, 1.18)
  const stem = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([spot(country.at, 1), tip]),
    new THREE.LineBasicMaterial({ color })
  )
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.025, 16, 16), new THREE.MeshBasicMaterial({ color }))
  head.position.copy(tip)
  marker.add(stem, head)
  turning = { to: tip.clone().normalize(), from: camera.position.clone().normalize(), start: performance.now() }
  if (prefersReducedMotion()) turning.start = 0
}

function hit(event) {
  const rect = renderer.domElement.getBoundingClientRect()
  const pointer = new THREE.Vector2(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    1 - ((event.clientY - rect.top) / rect.height) * 2
  )
  const ray = new THREE.Raycaster()
  ray.setFromCamera(pointer, camera)
  const uv = ray.intersectObject(front)[0]?.uv
  if (!uv) return null
  return shapes.find((s) => s.code && paintCtx.isPointInPath(s.path, uv.x * map.width, (1 - uv.y) * map.height))?.code ?? null
}

function setHover(code, event) {
  if (code !== hovered) {
    hovered = code
    repaint()
  }
  emit("hover", code ? { code, x: event.clientX, y: event.clientY } : null)
}

const spin = (on) => controls && (controls.autoRotate = on && !prefersReducedMotion())
function onLeave() {
  if (!renderer) return
  down = null
  setHover(null)
  spin(true)
}
function onMove(event) {
  if (!renderer) return
  setHover(event.buttons ? null : hit(event), event)
}
function onUp(event) {
  if (!renderer || !down) return
  const clicked = Math.hypot(event.clientX - down.x, event.clientY - down.y) < 5
  down = null
  const code = clicked && hit(event)
  if (code) emit("select", code)
}

function dolly(factor) {
  if (!camera) return
  camera.position.setLength(THREE.MathUtils.clamp(camera.position.length() * factor, NEAR, FAR))
}
defineExpose({ zoomIn: () => dolly(0.85), zoomOut: () => dolly(1 / 0.85) })

function animate(now) {
  frame = requestAnimationFrame(animate)
  if (turning) {
    const p = turning.start ? Math.min(1, (now - turning.start) / 700) : 1
    const eased = 1 - Math.pow(1 - Math.max(0, p), 3)
    const direction = turning.from.clone().lerp(turning.to, eased).normalize()
    camera.position.copy(direction.multiplyScalar(camera.position.length()))
    if (p === 1) turning = null
  }
  controls.update()
  renderer.render(scene, camera)
}

function resize() {
  const { clientWidth: width, clientHeight: height } = host.value
  if (!width || !height) return
  renderer.setSize(width, height)
  camera.aspect = width / height
  camera.updateProjectionMatrix()
}

function build() {
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  host.value.appendChild(renderer.domElement)
  scene = new THREE.Scene()
  camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100)
  camera.position.copy(spot([10, 25], DISTANCE))

  paint = document.createElement("canvas")
  paint.width = map.width
  paint.height = map.height
  paintCtx = paint.getContext("2d")
  texture = new THREE.CanvasTexture(paint)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = renderer.capabilities.getMaxAnisotropy()
  shapes = map.countries.map((c) => ({ code: c.code, path: new Path2D(c.d) }))

  const loader = new THREE.TextureLoader()
  const load = (url) => {
    const image = loader.load(url)
    image.colorSpace = THREE.SRGBColorSpace
    return image
  }
  const sphere = new THREE.SphereGeometry(1, 96, 96)
  const shell = (side, opacity, radius) => {
    const mesh = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side, opacity }))
    mesh.scale.setScalar(radius)
    scene.add(mesh)
    return mesh
  }
  earth = new THREE.Mesh(
    sphere,
    new THREE.MeshLambertMaterial({ map: load(earthUrl), emissive: 0xffffff, emissiveMap: load(nightUrl), emissiveIntensity: 0.5 })
  )
  glow = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.07, depthWrite: false }))
  glow.scale.setScalar(0.995)
  scene.add(earth, glow)
  back = shell(THREE.BackSide, 0.18, 1.003)
  front = shell(THREE.FrontSide, 0.9, 1.003)
  marker = new THREE.Group()
  const sun = new THREE.DirectionalLight(0xffffff, 2.2)
  sun.position.set(3, 2, 4)
  scene.add(marker, sun, new THREE.AmbientLight(0xffffff, 0.8))
  // the light travels with the view, so no side of the world is left dark
  scene.add(camera)
  camera.add(sun)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.enablePan = false
  controls.minDistance = NEAR
  controls.maxDistance = FAR
  controls.rotateSpeed = 0.5
  controls.autoRotateSpeed = 0.5
  spin(true)
}

watch(() => props.counts, repaint)
watch(() => props.playing, () => {
  repaint()
  placeMarker()
})
watch(() => props.view, applyView)

onMounted(() => {
  if (!window.WebGLRenderingContext) return (failed.value = true)
  try {
    read = colorReader(host.value)
    build()
  } catch (err) {
    renderer = null
    failed.value = true
    window.api.warn?.(`insights :: globe unavailable: ${err?.message || err}`)
    return
  }
  repaint()
  applyView()
  placeMarker()
  resize()
  resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(host.value)
  stopTheme = watchTheme(repaint)
  frame = requestAnimationFrame(animate)
})

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  resizeObserver?.disconnect()
  stopTheme?.()
  controls?.dispose()
  scene?.traverse((object) => {
    object.geometry?.dispose()
    object.material?.map?.dispose()
    object.material?.emissiveMap?.dispose()
    object.material?.dispose()
  })
  renderer?.dispose()
  renderer?.forceContextLoss()
})
</script>

<style scoped>
.globe {
  width: 100%;
  height: 100%;
  overflow: hidden;
  cursor: grab;
}
.globe:active {
  cursor: grabbing;
}
.failed {
  display: grid;
  place-items: center;
  height: 100%;
  margin: 0;
  color: var(--text-secondary);
}
</style>
