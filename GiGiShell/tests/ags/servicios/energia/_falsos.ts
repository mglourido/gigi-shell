// Falsos para cargar bajo node los módulos de energía que importan GTK/GLib, sin tocar el equipo:
// ningún comando se ejecuta (se anota) y el sistema de ficheros es un Map en memoria.
// No es un test: lo importan los *.test.ts de esta carpeta. Cada test corre en su propio proceso,
// así que los falsos no se comparten entre ficheros.
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"

export const RAIZ = fileURLToPath(new URL("../../../..", import.meta.url))

/**
 * Para pasar un script REAL del repo sin riesgo: el PATH lleva solo los falsos y las utilidades
 * inocuas pedidas, así que `systemctl`, `hyprctl` o `busctl` reales no se pueden encontrar.
 */
export function consolaAislada(utilidades: string[]) {
  const casa = mkdtempSync(join(tmpdir(), "energia-"))
  const bin = join(casa, "bin")
  mkdirSync(bin)
  const buscar = (p: string) => (process.env.PATH ?? "").split(delimiter)
    .map((d) => join(d, p)).find((r) => existsSync(r))
  const faltan = utilidades.filter((u) => !buscar(u))
  for (const u of utilidades) if (!faltan.includes(u)) symlinkSync(buscar(u)!, join(bin, u))
  const bash = buscar("bash")!
  const registro = join(casa, "ordenes.log")
  const falso = (nombre: string, cuerpo: string) => {
    writeFileSync(join(bin, nombre), `#!${bash}\n${cuerpo}\n`)
    chmodSync(join(bin, nombre), 0o755)
  }
  return {
    casa,
    faltan,
    falso,
    /** Deja un falso que solo apunta con qué argumentos lo llamaron. */
    anotar: (nombre: string) => falso(nombre, `echo "${nombre} $*" >> '${registro}'`),
    escribir(ruta: string, contenido: string) {
      mkdirSync(join(casa, ruta, ".."), { recursive: true })
      writeFileSync(join(casa, ruta), contenido)
    },
    /** Ejecuta un script del repo y devuelve su salida y las órdenes anotadas. */
    ejecutar(script: string, ...argumentos: string[]) {
      rmSync(registro, { force: true })
      const salida = execFileSync(bash, [join(RAIZ, script), ...argumentos],
        { env: { PATH: bin, HOME: casa, XDG_CONFIG_HOME: casa }, encoding: "utf8" })
      return { salida, ordenes: existsSync(registro) ? readFileSync(registro, "utf8").trim() : "" }
    },
    borrar: () => rmSync(casa, { recursive: true, force: true }),
  }
}

export function createState<T>(inicial: T) {
  let valor = inicial
  const oyentes = new Set<() => void>()
  const leer: any = () => valor
  leer.get = () => valor
  leer.subscribe = (fn: () => void) => { oyentes.add(fn); return () => oyentes.delete(fn) }
  const poner = (nuevo: T) => {
    if (Object.is(nuevo, valor)) return
    valor = nuevo
    for (const fn of [...oyentes]) fn()
  }
  return [leer, poner] as const
}

export const createComputed = (deps: any[], fn: (...v: any[]) => unknown) =>
  ({ get: () => fn(...deps.map((d) => d.get())) })

/** Ficheros virtuales: ruta → contenido. */
export const ficheros = new Map<string, string>()
/** Todo lo que el módulo habría ejecutado. */
export const ejecutados: string[][] = []
export const sistema = {
  responder: (_argv: string[]): string | Promise<string> => "",
  programas: new Set<string>(),
}

export const execAsync = (argv: string[]): Promise<string> => {
  ejecutados.push(argv)
  try {
    return Promise.resolve(sistema.responder(argv))
  } catch (e) {
    return Promise.reject(e)
  }
}

/** Lo que recibió por la entrada estándar cada programa lanzado con `Gio.Subprocess`. */
export const entradas: string[] = []
/** `Gio` con un `Subprocess` que responde igual que `execAsync`; la entrada queda en `entradas`. */
export const GioProcesos = {
  SubprocessFlags: { STDIN_PIPE: 1, STDOUT_PIPE: 2, STDERR_SILENCE: 4 },
  Subprocess: {
    new: (argv: string[]) => {
      let salida: Promise<string>
      let correcto = true
      return {
        communicate_utf8_async(entrada: string, _c: null, listo: (o: null, r: null) => void) {
          entradas.push(entrada)
          salida = execAsync(argv)
          salida.then((s) => { respuestas.set(argv, s); listo(null, null) }, () => { correcto = false; listo(null, null) })
        },
        communicate_utf8_finish: () => [true, respuestaDe(argv)],
        get_successful: () => correcto,
        get_exit_status: () => (correcto ? 0 : 7),
      }
    },
  },
}
const respuestas = new WeakMap<string[], string>()
const respuestaDe = (argv: string[]) => respuestas.get(argv) ?? ""

export const relojes = new Map<number, () => unknown>()
let siguiente = 1
const programar = (fn: () => unknown) => { relojes.set(siguiente, fn); return siguiente++ }

/** Vence una vez todos los temporizadores pendientes. */
export function vencer(): void {
  for (const [id, fn] of [...relojes]) {
    relojes.delete(id)
    if (fn() === true) relojes.set(id, fn)
  }
}

export const turno = () => new Promise<void>((r) => setImmediate(r))

/** Vence temporizadores hasta que la promesa termine. */
export async function bombear(promesa: unknown): Promise<void> {
  let hecho = false
  const fin = Promise.resolve(promesa).finally(() => { hecho = true })
  for (let i = 0; i < 500 && !hecho; i++) { await turno(); if (!hecho) vencer() }
  if (!hecho) throw new Error("la promesa no termina")
  await fin
}

export const GLib = {
  PRIORITY_DEFAULT: 0, PRIORITY_LOW: 1, SOURCE_REMOVE: false, SOURCE_CONTINUE: true,
  FileTest: { EXISTS: 1 },
  get_user_config_dir: () => "/falso/config",
  getenv: () => null,
  get_home_dir: () => "/falso/casa",
  get_user_data_dir: () => "/falso/datos",
  get_user_cache_dir: () => "/falso/cache",
  get_user_runtime_dir: () => "/falso/run",
  path_get_dirname: (r: string) => r.slice(0, r.lastIndexOf("/")),
  file_test: () => true,
  mkdir_with_parents: () => 0,
  file_get_contents: (r: string): [boolean, Uint8Array] => {
    const v = ficheros.get(r)
    if (v === undefined) throw new Error(`no existe ${r}`)
    return [true, new TextEncoder().encode(v)]
  },
  file_set_contents: (r: string, v: string) => { ficheros.set(r, v); return true },
  find_program_in_path: (p: string) => (sistema.programas.has(p) ? `/falso/bin/${p}` : null),
  shell_quote: (s: string) => `'${s}'`,
  timeout_add: (_p: number, _ms: number, fn: () => unknown) => programar(fn),
  timeout_add_seconds: (_p: number, _s: number, fn: () => unknown) => programar(fn),
  source_remove: (id: number) => relojes.delete(id),
}

/** Entradas de un directorio virtual, deducidas de `ficheros`. */
export function directorio(ruta: string) {
  const nombres = [...new Set([...ficheros.keys()]
    .filter((f) => f.startsWith(`${ruta}/`))
    .map((f) => f.slice(ruta.length + 1).split("/")[0]))]
  let i = 0
  return {
    next_file: () => (i < nombres.length ? { get_name: () => nombres[i++] } : null),
    close: () => {},
  }
}

export const Gio = {
  FileQueryInfoFlags: { NONE: 0 },
  File: { new_for_path: (r: string) => ({ enumerate_children: () => directorio(r) }) },
}

const falsos: Record<string, Record<string, unknown>> = {}
;(globalThis as any).__falsos = falsos

/**
 * Sustituye módulos por especificador EXACTO (tal como aparece en el `import`). `default` es la
 * exportación por defecto. Los imports relativos sin extensión del código real se completan a .ts.
 * Hay que llamarlo antes del `await import()` del módulo bajo prueba.
 */
export function simular(modulos: Record<string, Record<string, unknown>>): void {
  Object.assign(falsos, modulos)
  registerHooks({
    resolve(especificador, contexto, siguienteResolver) {
      if (Object.hasOwn(falsos, especificador)) {
        return { url: `falso:${encodeURIComponent(especificador)}`, shortCircuit: true }
      }
      if (especificador.startsWith(".") && !/\.(ts|js|json)(\?.*)?$/.test(especificador)) {
        return siguienteResolver(`${especificador}.ts`, contexto)
      }
      return siguienteResolver(especificador, contexto)
    },
    load(url, contexto, siguienteCargar) {
      if (!url.startsWith("falso:")) return siguienteCargar(url, contexto)
      const clave = decodeURIComponent(url.slice("falso:".length))
      const fuente = Object.keys(falsos[clave])
        .map((n) => {
          const de = `globalThis.__falsos[${JSON.stringify(clave)}][${JSON.stringify(n)}]`
          return n === "default" ? `export default ${de};` : `export const ${n} = ${de};`
        })
        .join("\n")
      return { format: "module", source: fuente, shortCircuit: true }
    },
  })
}
