// node scripts/render-folio.mjs | ffmpeg -f rawvideo -pixel_format rgb24 -video_size 960x960 -framerate 24 -i - -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart public/folio.mp4
import sharp from "sharp"
import { once } from "node:events"

const tau = 2 * Math.PI
const { sin, cos } = Math
function frame(time) {
  let svg = `<svg width="960" height="960" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <radialGradient id="light"><stop stop-color="#39317b"/><stop offset=".65" stop-color="#161338"/><stop offset="1" stop-color="#090914"/></radialGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2=".2">
      <stop stop-color="#7466ff"/><stop offset=".24" stop-color="#decaff"/><stop offset=".45" stop-color="#ae7aff"/>
      <stop offset=".68" stop-color="#5656ff"/><stop offset=".93" stop-color="#70eaff"/><stop offset="1" stop-color="#a1afff"/>
    </linearGradient>
  </defs><rect width="960" height="960" fill="url(#light)"/>`
  // Project four independently flexing bundles of translucent contour lines.
  for (let i = 0; i < 128; i++) {
    const z = i / 127 - .5
    const layer = Math.floor(i / 32) - 1.5
    const angle = .65 + z * (.86 + .68 * sin(time)) + .18 * cos(time)
    const rise = z * 268 + layer * (39 + 18 * cos(time))
    const points = []
    for (let j = 0; j < 112; j++) {
      const a = tau * j / 112
      const r = 284 / Math.pow(cos(a)**10 + sin(a)**10, .1)
      const x = r * cos(a + angle)
      const y = r * sin(a + angle)
      const wave = 41 * sin(2 * a + time + z * 3) + 15 * cos(3 * a - time)
      points.push(`${(480 + x).toFixed(1)},${(480 + y * .49 - rise + wave).toFixed(1)}`)
    }
    const rim = i % 32 === 31
    svg += `<polygon points="${points.join(" ")}" fill="#171342" fill-opacity=".035" stroke="url(#edge)" stroke-width="${rim ? 2.2 : 1.25}" stroke-opacity="${rim ? 1 : .54 + .28 * cos(time * 2 - 13 * z)}"/>`
  }
  return Buffer.from(svg + "</svg>")
}

for (let i = 0; i < 240; i++) {
  const render = sharp(frame(tau * i / 240))
  if (i === 0) await render.clone().webp({quality: 92}).toFile("public/folio.webp")
  if (process.argv.includes("--poster")) break
  if (!process.stdout.write(await render.removeAlpha().raw().toBuffer())) await once(process.stdout, "drain")
}
