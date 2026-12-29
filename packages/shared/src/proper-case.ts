/**
 * Proper-case normalisation for names captured in ALL CAPS or all lowercase.
 *
 * Uppercase tokens are lower-cased after the first letter; lowercase tokens
 * simply gain a capital first letter. Mixed-case tokens are left intact.
 */
function properToken(token: string): string {
  if (!/[A-Za-z]/.test(token)) return token
  const letters = token.replace(/[^A-Za-z]/g, '')
  if (letters.length === 0) return token
  if (letters === letters.toUpperCase()) {
    if (letters.length === 1) return token
    return `${token.charAt(0).toUpperCase()}${token.slice(1).toLowerCase()}`
  }
  if (letters === letters.toLowerCase()) {
    return `${token.charAt(0).toUpperCase()}${token.slice(1)}`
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
