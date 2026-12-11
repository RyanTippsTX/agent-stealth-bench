/** Small, sync, non-cryptographic hash (FNV-1a 32-bit x2) — good enough to compare fingerprints. */
export function fnv(str: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x01000193 ^ str.length
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 16777619)
    h2 = Math.imul(h2 ^ c, 2246822519)
  }
  return ((h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0'))
}
