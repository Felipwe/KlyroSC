export type Rgb = [number, number, number]

export const parseHex = (hex: string): Rgb => {
  const value = parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

export const toHex = (rgb: Rgb) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`

export const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const v = c / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export const contrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const mix = (a: Rgb, b: Rgb, t: number) => a.map((c, i) => c + (b[i]! - c) * t) as Rgb

/** Moves a colour towards white or black until it reads on the background. */
export function readable(color: Rgb, background: Rgb, wanted = 4.5): Rgb {
  const target: Rgb = luminance(background) < 0.18 ? [255, 255, 255] : [0, 0, 0]
  for (let t = 0; t < 1; t += 0.06) {
    const candidate = mix(color, target, t)
    if (contrast(candidate, background) >= wanted) return candidate
  }
  return target
}

/** The most present vivid colour among RGBA pixels, or null for greyscale covers. */
export function vivid(pixels: Uint8ClampedArray): Rgb | null {
  const bins = new Map<number, { weight: number; sum: Rgb }>()
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]
    const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
    const chroma = max - min
    if (chroma < 36 || max < 50) continue
    const hue = max === r ? ((g - b) / chroma + 6) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
    const bin = bins.get(Math.floor(hue * 3)) ?? { weight: 0, sum: [0, 0, 0] as Rgb }
    bin.weight += chroma
    bin.sum = [bin.sum[0] + r * chroma, bin.sum[1] + g * chroma, bin.sum[2] + b * chroma]
    bins.set(Math.floor(hue * 3), bin)
  }
  const best = [...bins.values()].sort((a, b) => b.weight - a.weight)[0]
  if (!best || best.weight < 36 * 12) return null
  return best.sum.map((c) => c / best.weight) as Rgb
}

export function coverColor(url: string): Promise<Rgb | null> {
  return new Promise((resolve) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 32, height: 32 })
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return resolve(null)
      context.drawImage(image, 0, 0, 32, 32)
      try {
        resolve(vivid(context.getImageData(0, 0, 32, 32).data))
      } catch {
        resolve(null)
      }
    }
    image.onerror = () => resolve(null)
    image.src = url
  })
}
