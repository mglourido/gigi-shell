// Puntuación fuzzy de subsecuencia (algoritmo estilo rofi/fzf): todas las
// letras de la consulta deben aparecer en el texto, en orden. Devuelve null si
// no casa y una puntuación positiva si casa (más alta = mejor; 2000 = idéntico,
// 1800 = empieza por, 1600 = contiene). Puro, sin GTK, para probarlo con
// `node --test`.

/** Compara sin distinguir mayúsculas. */
export function fuzzy(target: string, query: string): number | null {
  return fuzzyNormalizado(target.toLowerCase(), query.toLowerCase())
}

/**
 * Igual que `fuzzy`, pero con los dos textos YA en minúsculas. Para corpus
 * grandes que se comparan en cada tecla (el índice de ficheros de Orion): así
 * el `toLowerCase()` de cada nombre se paga una vez al construir el índice y
 * el de la consulta una vez por tecla, no una vez por fichero.
 */
export function fuzzyNormalizado(t: string, q: string): number | null {
  // Fast exact paths
  if (t === q)          return 2000
  if (t.startsWith(q)) return 1800
  if (t.includes(q))   return 1600

  // Subsequence scan: find each query char in order
  const pos: number[] = []
  let ti = 0
  for (let qi = 0; qi < q.length; qi++) {
    const idx = t.indexOf(q[qi], ti)
    if (idx === -1) return null   // not a subsequence → no match
    pos.push(idx)
    ti = idx + 1
  }

  let score = 200

  // Consecutive-run bonus: tightly-grouped chars score much higher
  let run = 1
  for (let i = 1; i < pos.length; i++) {
    if (pos[i] === pos[i - 1] + 1) {
      score += 20 + (++run) * 10
    } else {
      run = 1
    }
  }

  // Word-boundary bonus: match starts at a word start
  for (const p of pos) {
    if (p === 0 || /[\s\-_.]/.test(t[p - 1])) score += 20
  }

  // Penalise late first-match (earlier = more relevant)
  score -= pos[0] * 4

  // Penalise wide span (tighter match = better)
  score -= pos[pos.length - 1] - pos[0]

  // Penalise long targets (shorter = more specific match)
  score -= (t.length - q.length) * 0.4

  return Math.max(score, 1)
}
