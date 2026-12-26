// Doble de `Gio.Subprocess`: ningún proceso se lanza. Se anota el argv y el test decide cuándo
// y cómo termina cada hijo. No es un test: lo importan los *.test.ts.
export interface Hijo {
  argv: string[]
  senales: number[]
  /** Termina el hijo: dispara el callback de `communicate_utf8_async` o `wait_async`. */
  terminar(salida?: { ok?: boolean; stdout?: string; stderr?: string }): void
  [extra: string]: unknown
}

export const procesos = {
  hijos: [] as Hijo[],
  /** `true` (o un predicado sobre el argv) hace que lanzar falle, como un binario ausente. */
  fallaAlLanzar: false as boolean | ((argv: string[]) => boolean),
  argv: () => procesos.hijos.map((h) => h.argv),
  ultimo: () => procesos.hijos[procesos.hijos.length - 1],
  vaciar() { procesos.hijos.length = 0; procesos.fallaAlLanzar = false },
}

function crear(argv: string[]) {
  const f = procesos.fallaAlLanzar
  if (f === true || (typeof f === "function" && f(argv))) throw new Error(`no se pudo lanzar ${argv[0]}`)
  let fin: { ok: boolean; stdout: string; stderr: string } | null = null
  let avisar: (() => void) | null = null
  const hijo = {
    argv,
    senales: [] as number[],
    terminar(s: { ok?: boolean; stdout?: string; stderr?: string } = {}) {
      fin = { ok: s.ok ?? true, stdout: s.stdout ?? "", stderr: s.stderr ?? "" }
      avisar?.()
    },
    communicate_utf8_async(_entrada: unknown, _c: unknown, cb: (p: unknown, r: unknown) => void) {
      avisar = () => { avisar = null; cb(hijo, {}) }
      if (fin) avisar()
    },
    communicate_utf8_finish: () => [true, fin!.stdout, fin!.stderr],
    wait_async(_c: unknown, cb: (p: unknown, r: unknown) => void) {
      avisar = () => { avisar = null; cb(hijo, {}) }
      if (fin) avisar()
    },
    wait_finish: () => true,
    get_successful: () => fin!.ok,
    send_signal(n: number) { hijo.senales.push(n) },
    force_exit() { hijo.senales.push(9) },
  }
  procesos.hijos.push(hijo)
  return hijo
}

export const Subprocess = { new: (argv: string[], _flags?: unknown) => crear(argv) }
export const SubprocessFlags = { NONE: 0, STDOUT_PIPE: 1, STDERR_PIPE: 2, STDOUT_SILENCE: 4, STDERR_SILENCE: 8 }
