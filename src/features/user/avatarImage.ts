// Poza de profil: o micșorăm pe telefon înainte de upload (pătrat, max 256 px, JPEG),
// ca să fie mică (zeci de KB) și să nu trimitem metadate (EXIF, locația din poză).

export const AVATAR_SIZE = 256
export const AVATAR_MAX_BYTES = 300 * 1024
export const AVATAR_TYPE = 'image/jpeg'

/** Decupează centrul pozei într-un pătrat și îl redesenează la AVATAR_SIZE px. Redesenarea pierde EXIF-ul. */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('Alege o imagine.')
  const bitmap = await createImageBitmap(file)
  const side = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.min(AVATAR_SIZE, side)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Nu am putut procesa poza.')
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, AVATAR_TYPE, 0.85))
  if (!blob) throw new Error('Nu am putut procesa poza.')
  return blob
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}
