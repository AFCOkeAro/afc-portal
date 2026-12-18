/**
 * Proper-case display/write normalisation for names captured in ALL CAPS.
 *
 * Only tokens that are fully upper-case (two or more letters) are rewritten,
 * so correctly mixed-case names such as "McCarthy" or "Deji" are left alone.
 */
function properToken(token: string): string {
  if (token.length >= 2 && token === token.toUpperCase() && /[A-Z]/.test(token)) {
    return `${token.charAt(0)}${token.slice(1).toLowerCase()}`
  }
  return token
}

export function toProperName(value: string | null | undefined): string {
  const text = String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
  if (!text) return ''
  return text
    .split(' ')
    .map((word) =>
      word
        .split('-')
        .map((part) => part.replace(/[A-Za-z]+/g, properToken))
        .join('-'),
    )
    .join(' ')
}
