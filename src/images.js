/**
 * Read the image attachments referenced by a conversation, within conservative
 * local-size limits. Images that cannot be embedded keep their text placeholder.
 */

export const MAX_EMBED_IMAGE_BYTES = 5 * 1024 * 1024
export const MAX_EMBED_TOTAL_BYTES = 30 * 1024 * 1024
const EMBEDDABLE_IMAGE = /^image\/(?:png|jpeg|webp|gif)$/iu

export function collectImageRefs(conversation) {
  const refs = new Map()
  for (const turn of conversation.turns) {
    for (const question of turn.questions) {
      for (const item of question.items) {
        if (item.type === 'image' && typeof item.ref?.attachmentId === 'string' && !refs.has(item.ref.attachmentId)) {
          refs.set(item.ref.attachmentId, item.ref)
        }
      }
    }
  }
  return [...refs.values()]
}

export async function collectAttachmentImages(store, refs, limits = {}) {
  const images = new Map()
  if (store === undefined || store === null || typeof store.readImage !== 'function' || !Array.isArray(refs)) return images
  const maxImageBytes = Number.isFinite(limits.maxImageBytes) ? limits.maxImageBytes : MAX_EMBED_IMAGE_BYTES
  const maxTotalBytes = Number.isFinite(limits.maxTotalBytes) ? limits.maxTotalBytes : MAX_EMBED_TOTAL_BYTES
  let total = 0
  for (const ref of refs) {
    if (ref === null || typeof ref !== 'object' || typeof ref.attachmentId !== 'string') continue
    if (images.has(ref.attachmentId)) continue
    if (typeof ref.mediaType !== 'string' || !EMBEDDABLE_IMAGE.test(ref.mediaType)) continue
    const declared = Number(ref.bytes)
    if (Number.isFinite(declared) && declared > maxImageBytes) continue
    if (total + (Number.isFinite(declared) ? declared : 0) > maxTotalBytes) break
    try {
      const stored = await store.readImage(ref)
      const data = stored?.data
      if (!(data instanceof Uint8Array) && !ArrayBuffer.isView(data) && !(data instanceof ArrayBuffer)) continue
      const buffer = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      if (buffer.byteLength === 0 || buffer.byteLength > maxImageBytes) continue
      if (total + buffer.byteLength > maxTotalBytes) break
      total += buffer.byteLength
      images.set(ref.attachmentId, `data:${ref.mediaType};base64,${buffer.toString('base64')}`)
    } catch {
      // Missing or corrupt attachments leave the placeholder in place.
    }
  }
  return images
}

export function decodeDataUri(value) {
  if (typeof value !== 'string') return null
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/u.exec(value)
  if (match === null) return null
  try {
    return { mediaType: match[1], buffer: Buffer.from(match[2], 'base64') }
  } catch {
    return null
  }
}

/** Read intrinsic dimensions from PNG, GIF or JPEG bytes when attachment metadata lacks them. */
export function intrinsicImageSize(buffer, mediaType = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length < 10) return null
  const type = mediaType.toLowerCase()
  if ((type === 'image/png' || type === '') && buffer[0] === 0x89 && buffer[1] === 0x50) {
    if (buffer.length >= 24) return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
  }
  if ((type === 'image/gif' || type === '') && buffer.toString('ascii', 0, 3) === 'GIF') {
    return { width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) }
  }
  if ((type === 'image/jpeg' || type === '') && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset++
        continue
      }
      const marker = buffer[offset + 1]
      offset += 2
      if (marker === 0xd8 || marker === 0xd9) continue
      if (offset + 2 > buffer.length) break
      const length = buffer.readUInt16BE(offset)
      if (length < 2) break
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        if (offset + 7 <= buffer.length) return { width: buffer.readUInt16BE(offset + 5), height: buffer.readUInt16BE(offset + 3) }
      }
      offset += length
    }
  }
  return null
}

export function imageSizeForLayout(ref, buffer, mediaType) {
  const fromRef = Number.isFinite(ref?.width) && ref.width > 0 && Number.isFinite(ref?.height) && ref.height > 0
    ? { width: ref.width, height: ref.height }
    : null
  return fromRef ?? intrinsicImageSize(buffer, mediaType) ?? { width: 640, height: 400 }
}

