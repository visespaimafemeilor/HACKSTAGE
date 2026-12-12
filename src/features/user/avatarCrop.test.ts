import { describe, expect, it } from 'vitest'
import { clampCrop, cropRect, cropTransform, initialCrop, panCrop, zoomCrop } from './avatarCrop'

const landscape = { w: 4000, h: 3000 }
const portrait = { w: 1000, h: 2000 }

describe('încadrarea pozei de profil', () => {
  it('pornește din centru, cu latura mică a pozei', () => {
    expect(cropRect(landscape, initialCrop(landscape))).toEqual({ sx: 500, sy: 0, side: 3000 })
    expect(cropRect(portrait, initialCrop(portrait))).toEqual({ sx: 0, sy: 500, side: 1000 })
  })

  it('poza se mișcă odată cu degetul și nu iese din cerc', () => {
    const c = initialCrop(landscape)
    // degetul spre dreapta → vezi mai mult din stânga pozei (cx scade); 30 px pe un cerc de 300 = 1/10 din latură (300 px de poză)
    const left = panCrop(landscape, c, 30, 0, 300)
    expect(left.cx).toBe(1700)
    // prea departe: se oprește la margine
    const edge = panCrop(landscape, c, 10_000, 10_000, 300)
    expect(cropRect(landscape, edge)).toEqual({ sx: 0, sy: 0, side: 3000 })
  })

  it('zoom între 1 și 4', () => {
    const c = initialCrop(portrait)
    expect(zoomCrop(portrait, c, 0.2, 300).zoom).toBe(1)
    expect(zoomCrop(portrait, c, 9, 300).zoom).toBe(4)
  })

  it('zoom-ul ține pe loc punctul de sub degete', () => {
    const c = initialCrop(landscape)
    const view = 300
    const under = (cr: typeof c, px: number) => cropRect(landscape, cr).sx + (px / view) * cropRect(landscape, cr).side
    const z = zoomCrop(landscape, c, 2, view, 60, 150)
    expect(under(z, 60)).toBeCloseTo(under(c, 60))
  })

  it('după zoom pe margine, pătratul rămâne în poză', () => {
    const z = zoomCrop(landscape, initialCrop(landscape), 2, 300, 0, 0)
    const r = cropRect(landscape, z)
    expect(r.sx).toBeGreaterThanOrEqual(0)
    expect(r.sy).toBeGreaterThanOrEqual(0)
    expect(r.sx + r.side).toBeLessThanOrEqual(landscape.w)
    // micșorezi la loc: înapoi la toată înălțimea
    expect(cropRect(landscape, clampCrop(landscape, { ...z, zoom: 1 })).side).toBe(3000)
  })

  it('previzualizarea acoperă exact cercul', () => {
    const t = cropTransform(landscape, initialCrop(landscape), 300)
    expect(t.height).toBe(300)
    expect(t.left).toBe(-50)
    expect(t.width).toBe(400)
  })
})
