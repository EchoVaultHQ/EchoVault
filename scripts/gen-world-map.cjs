// Regenerates src/frontend/assets/worldMap.json from Natural Earth (public domain).
// Run from an empty folder outside the repo:
//   npm i world-atlas@2 topojson-client@3 topojson-simplify@3 d3-geo@3 i18n-iso-countries@7
//   cp <repo>/scripts/gen-world-map.cjs . && node gen-world-map.cjs
const fs = require("fs")
const { feature } = require("topojson-client")
const iso = require("i18n-iso-countries")
;(async () => {
  const d3 = await import("d3-geo")
  const simp = require("topojson-simplify")
  let topo = simp.presimplify(require("world-atlas/countries-50m.json"))
  topo = simp.simplify(topo, simp.quantile(topo, Number(process.env.Q || 0.6)))
  const fc = feature(topo, topo.objects.countries)
  const features = fc.features.filter((f) => f.id !== "010") // no Antarctica
  const W = 1000
  const projection = d3.geoNaturalEarth1().fitWidth(W, { type: "FeatureCollection", features })
  const path = d3.geoPath(projection).digits(1)
  const H = Math.ceil(path.bounds({ type: "FeatureCollection", features })[1][1])
  const extra = { Kosovo: "XK" }
  const byCode = new Map()
  const land = []
  for (const f of features) {
    const code = (f.id && iso.numericToAlpha2(f.id)) || extra[f.properties.name]
    const d = path(f)
    if (!d) continue
    if (!code) { land.push(d); continue }
    // frame and label the largest landmass, so far-flung territories don't drag the zoom
    const parts = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.map((c) => ({ type: "Polygon", coordinates: c })) : [f.geometry]
    const main = parts.sort((a, b) => d3.geoArea(b) - d3.geoArea(a))[0]
    const [[x0, y0], [x1, y1]] = path.bounds(main)
    const [cx, cy] = path.centroid(main)
    const r = (n) => Math.round(n * 10) / 10
    const prev = byCode.get(code)
    if (prev) { prev.d += d; continue }
    byCode.set(code, { code, d, box: [r(x0), r(y0), r(x1 - x0), r(y1 - y0)], at: [r(cx), r(cy)] })
  }
  const out = { width: W, height: H, land: land.join(""), countries: [...byCode.values()] }
  fs.writeFileSync("worldMap.json", JSON.stringify(out))
  console.log(W, H, out.countries.length, land.length, fs.statSync("worldMap.json").size)

  // The 3D globe wraps a flat (equirectangular) painting round a sphere.
  const [GW, GH] = [2048, 1024]
  const flat = d3.geoPath(d3.geoEquirectangular().scale(GW / (2 * Math.PI)).translate([GW / 2, GH / 2])).digits(1)
  const shapes = new Map()
  for (const f of features) {
    const code = (f.id && iso.numericToAlpha2(f.id)) || extra[f.properties.name]
    const d = flat(f)
    if (!d) continue
    const parts = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates.map((c) => ({ type: "Polygon", coordinates: c })) : [f.geometry]
    const main = parts.sort((a, b) => d3.geoArea(b) - d3.geoArea(a))[0]
    const key = code || ""
    if (shapes.has(key)) shapes.get(key).d += d
    else shapes.set(key, { code: key, d, at: d3.geoCentroid(main).map((n) => Math.round(n * 10) / 10) })
  }
  fs.writeFileSync("globeMap.json", JSON.stringify({ width: GW, height: GH, countries: [...shapes.values()] }))
})()
