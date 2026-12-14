/** The names used before (newest first, each once, ignoring case), with the record they came from: what a form offers. */
export function recentOnes<T>(list: T[], name: (x: T) => unknown, date: (x: T) => unknown): { name: string; item: T }[] {
  const time = (x: T) => new Date(date(x) as string | Date).getTime() || 0
  const seen = new Set<string>()
  const out: { name: string; item: T }[] = []
  for (const item of [...list].sort((a, b) => time(b) - time(a))) {
    const n = String(name(item) ?? '').trim()
    // automatic descriptions ("Aporte a …") are not something a person would type again
    if (!n || n.startsWith('Aporte a ') || seen.has(n.toLowerCase())) continue
    seen.add(n.toLowerCase())
    out.push({ name: n, item })
  }
  return out
}
