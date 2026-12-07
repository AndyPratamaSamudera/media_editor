import { describe, expect, it } from 'vitest'
import { jpegOrientation } from '../../src/modules/image/exif'
import { sniffImage } from '../../src/modules/image/imageImport'

/** Minimal JPEG: SOI + APP1/EXIF with one IFD0 entry (orientation) + SOS. */
function jpegWithOrientation(orientation: number, little: boolean): Uint8Array {
  const tiff: number[] = []
  const u16 = (v: number) => (little ? [v & 0xff, v >> 8] : [v >> 8, v & 0xff])
  const u32 = (v: number) => (little ? [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, v >>> 24] : [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff])
  tiff.push(...(little ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8))
  tiff.push(...u16(1), ...u16(0x0112), ...u16(3), ...u32(1), ...u16(orientation), 0, 0, ...u32(0))
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
  const len = app1.length + 2
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...app1, 0xff, 0xda, 0, 2])
}

describe('jpegOrientation', () => {
  it('reads big- and little-endian EXIF', () => {
    expect(jpegOrientation(jpegWithOrientation(6, false))).toBe(6)
    expect(jpegOrientation(jpegWithOrientation(8, true))).toBe(8)
  })
  it('defaults to 1 without EXIF or for garbage', () => {
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1)
    expect(jpegOrientation(new Uint8Array([1, 2, 3]))).toBe(1)
  })
})

describe('sniffImage', () => {
  it('detects by content, not name', () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png')
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg')
    expect(sniffImage(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('webp')
    expect(sniffImage(new TextEncoder().encode('<svg xmlns='))).toBeNull()
  })
})
