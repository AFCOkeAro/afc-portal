import { encodeQR } from '@paulmillr/qr'

/**
 * Render any short string as a standalone SVG QR code.
 *
 * The ticket QR helper validates a ticket-code shape; the pairing QR carries
 * a one-time `afcpair_…` code, so it needs the same geometry without the
 * ticket-code gate. Callers pass text, never a URL that carries a credential.
 */
export function qrSvgForText(text: string): string {
  let cells: boolean[][]
  try {
    cells = encodeQR(text, 'raw', { ecc: 'medium' }) as unknown as boolean[][]
  } catch {
    return ''
  }
  const size = cells.length
  if (size === 0) return ''
  const rects: string[] = []
  for (let y = 0; y < size; y++) {
    const row = cells[y] ?? []
    for (let x = 0; x < size; x++) {
      if (row[x]) rects.push(`<rect x="${x}" y="${y}" width="1" height="1"/>`)
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 -2 ${size + 4} ${size + 4}" ` +
    `width="240" height="240" role="img" aria-label="Pairing QR code">` +
    `<rect x="-2" y="-2" width="${size + 4}" height="${size + 4}" fill="white"/>` +
    `<g fill="black">${rects.join('')}</g></svg>`
  )
}
