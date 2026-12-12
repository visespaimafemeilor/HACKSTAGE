// Încadrarea pozei de profil: ce pătrat din poză ajunge în avatar.
// Starea e în pixeli ai pozei (nu ai ecranului), ca să nu depindă de mărimea ferestrei:
//   cx, cy = punctul din poză aflat în centrul cercului; zoom = 1 → latura pătratului e latura mică a pozei.

export const CROP_MAX_ZOOM = 4

export interface Crop {
  cx: number
  cy: number
  zoom: number
}

export interface Size {
  w: number
  h: number
}

/** Latura pătratului decupat, în pixeli ai pozei. */
export const cropSide = (img: Size, zoom: number) => Math.min(img.w, img.h) / zoom

const clampNum = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Pătratul rămâne mereu în poză (fără margini goale în avatar), zoom între 1 și CROP_MAX_ZOOM. */
export function clampCrop(img: Size, c: Crop): Crop {
  const zoom = clampNum(c.zoom, 1, CROP_MAX_ZOOM)
  const half = cropSide(img, zoom) / 2
  return { zoom, cx: clampNum(c.cx, half, img.w - half), cy: clampNum(c.cy, half, img.h - half) }
}

/** Început: centrul pozei, cât mai mult din ea. */
export const initialCrop = (img: Size): Crop => ({ cx: img.w / 2, cy: img.h / 2, zoom: 1 })

/** Tragi cu degetul (dx, dy pixeli pe ecran, într-un cerc de `view` pixeli): poza se mișcă odată cu degetul. */
export function panCrop(img: Size, c: Crop, dx: number, dy: number, view: number): Crop {
  const k = cropSide(img, c.zoom) / view
  return clampCrop(img, { ...c, cx: c.cx - dx * k, cy: c.cy - dy * k })
}

/**
 * Zoom ținând pe loc punctul de sub degete (px, py, față de colțul cercului).
 * Fără punct: zoom pe centru (slider, butoane).
 */
export function zoomCrop(img: Size, c: Crop, zoom: number, view: number, px = view / 2, py = view / 2): Crop {
  const before = cropSide(img, c.zoom) / view
  const ix = c.cx + (px - view / 2) * before
  const iy = c.cy + (py - view / 2) * before
  const z = clampNum(zoom, 1, CROP_MAX_ZOOM)
  const after = cropSide(img, z) / view
  return clampCrop(img, { zoom: z, cx: ix - (px - view / 2) * after, cy: iy - (py - view / 2) * after })
}

/** Dreptunghiul din poză (pentru drawImage) și cum se desenează poza pe ecran (pentru previzualizare). */
export function cropRect(img: Size, c: Crop) {
  const side = cropSide(img, c.zoom)
  return { sx: c.cx - side / 2, sy: c.cy - side / 2, side }
}

export function cropTransform(img: Size, c: Crop, view: number) {
  const { sx, sy, side } = cropRect(img, c)
  const scale = view / side
  return { scale, left: -sx * scale, top: -sy * scale, width: img.w * scale, height: img.h * scale }
}
