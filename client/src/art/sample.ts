import { Doc, newLayer } from '../../../shared/art/doc.ts'
import { h } from '../dom.ts'
import { type Art, freshArt } from './shelf.ts'
import smiley from './smiley.webp'

/** The first picture in an empty gallery: a face somebody drew in Acari Paint. The ink is on a layer of its own, so it can be painted on. */
export async function smile(): Promise<{ art: Art; doc: Doc }> {
  const im = new Image()
  im.src = smiley
  await im.decode()
  const w = im.naturalWidth, H = im.naturalHeight, c = h('canvas', { width: w, height: H }), x = c.getContext('2d')!, doc = new Doc(w, H)
  x.drawImage(im, 0, 0)
  doc.layers = [newLayer('Layer 1', { tiles: doc.tilesFrom(x.getImageData(0, 0, w, H).data, w, H) })]
  doc.at = 0
  doc.unsaved.add(doc.layer.id)
  const art = freshArt(w, H, 'Smiley'), s = h('canvas', { width: 480, height: Math.round(480 * H / w) }), y = s.getContext('2d')!
  y.fillStyle = '#fff'
  y.fillRect(0, 0, s.width, s.height)
  y.imageSmoothingQuality = 'high'
  y.drawImage(im, 0, 0, s.width, s.height)
  art.thumb = await new Promise(ok => s.toBlob(ok, 'image/webp', 0.88))
  return { art, doc }
}
/** The sunset that used to come first, known by its layers so nobody's own picture is mistaken for it. */
export const likeLake = (a: Art) => a.name === 'Lake at Dusk' && a.w === 1440 && a.h === 960
export const isLake = (a: Art) => likeLake(a) && ['Far hills', 'Near hills', 'Reeds', 'Sparkle'].every(n => a.layers.some(l => l.name === n))
/** Other pictures the app once put up by itself: each one's name, size and layers. */
const EXTRAS: [string, number, number, string][] = [['Brush test (do not clean)', 900, 640, 'Swatches,Accidents,Notes'], ['Cat, legs to follow', 840, 680, 'Sketch,Color,Ink'], ['Bucket Guy', 544, 544, 'Wall,Graffiti,Bucket Guy']]
export const isExtra = (a: Art) => EXTRAS.some(([n, w, H, l]) => a.name === n && a.w === w && a.h === H && a.layers.map(x => x.name).join() === l)
