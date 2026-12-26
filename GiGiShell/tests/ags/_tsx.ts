// Carga bajo node un .tsx REAL del shell, sin refactorizarlo ni añadir dependencias: lo transpila
// `ags bundle` (el mismo compilador que usa el shell) dejando fuera todos sus imports, que aquí se
// sustituyen por dobles. No es un test.
//
// - Las librerías ("ags", "gi://…") son los dobles de _gtk.ts, o lo que el test ponga en `dobles`.
// - Un import relativo a un .ts es el módulo real, salvo que `dobles` traiga su ruta desde la raíz
//   del repo sin extensión ("ags/estado/shell").
// - Un import relativo a un .tsx es un componente vacío con su nombre, salvo lo que traiga `dobles`.
// - `exportar` asoma funciones internas del módulo sin tocar producción.
// - Las librerías quedan fijadas en la primera carga del proceso: los dobles van en ella.
// - Para usar de verdad un módulo .tsx: `dobles: { "ags/x": await cargarTsx("ags/x.tsx") }`.
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { registerHooks } from "node:module"
import { delimiter, dirname, join, posix } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import * as gtk from "./_gtk.ts"
import { GLib as GLibFalso, RAIZ, ejecutados, execAsync, simular } from "./servicios/energia/_falsos.ts"

export const sinAgs: string | false =
  (process.env.PATH ?? "").split(delimiter).some((d) => existsSync(join(d, "ags")))
    ? false : "falta `ags`, que es quien transpila los .tsx"

/** GLib de mentira: lo de _falsos.ts y, para lo demás, cualquier cosa. */
export const GLib: any = Object.assign(gtk.universal("GLib"), GLibFalso, {
  PRIORITY_DEFAULT_IDLE: 200,
  idle_add: (_p: number, fn: () => unknown) => GLibFalso.timeout_add(0, 0, fn),
  path_get_basename: (r: string) => r.slice(r.lastIndexOf("/") + 1),
  get_monotonic_time: () => Date.now() * 1000,
})
// `universal` es una función: Object.assign no puede pisar estas propias de toda función.
for (const k of Object.keys(GLibFalso)) GLib[k] ??= (GLibFalso as any)[k]

const GObject: any = gtk.universal("GObject")
GObject.registerClass = (a: unknown, b?: unknown) => b ?? a

const gi = (nombre: string) => ({ default: gtk.universal(nombre) })

// Los módulos .ts reales pueden pedir más librerías gi de las que el test conoce: cualquiera vale.
// Se registra antes que `simular`, así que solo ve lo que aquel no tiene.
;(globalThis as any).__universal = gtk.universal
/** Módulo del repo (URL sin extensión) → especificador falso: el doble vale en imports indirectos. */
const desviados = new Map<string, string>()
registerHooks({
  resolve(especificador, contexto, siguiente) {
    if (especificador.startsWith("gi:")) {
      return { url: `universal:${encodeURIComponent(especificador)}`, shortCircuit: true }
    }
    if (especificador.startsWith(".") || especificador.startsWith("file:")) {
      const sinExtension = new URL(especificador, contexto.parentURL).href.replace(/\.tsx?$/, "")
      const desvio = desviados.get(sinExtension)
      // `simular` (registrado después) ya ha pasado: se da su URL directamente.
      if (desvio) return { url: `falso:${encodeURIComponent(desvio)}`, shortCircuit: true }
      // Un import de carpeta (`./search`), que `simular` ya ha completado a `search.ts`.
      if (sinExtension.startsWith("file:") && !existsSync(new URL(`${sinExtension}.ts`))
          && existsSync(new URL(`${sinExtension}/index.ts`))) {
        return { url: `${sinExtension}/index.ts`, shortCircuit: true }
      }
      // Un .ts real que importa un .tsx: node no sabe leerlo; sin doble, queda hueco.
      if (sinExtension.startsWith("file:") && existsSync(new URL(`${sinExtension}.tsx`))) {
        return { url: `hueco:${encodeURIComponent(sinExtension)}`, shortCircuit: true }
      }
    }
    return siguiente(especificador, contexto)
  },
  load(url, contexto, siguiente) {
    if (url.startsWith("hueco:")) {
      const id = fileURLToPath(decodeURIComponent(url.slice(6))).slice(RAIZ.length).replace(/^\//, "")
      return { format: "module", shortCircuit: true, source: exportados(id).map((n) =>
        `${n === "default" ? "export default" : `export const ${n} =`} globalThis.__universal(${JSON.stringify(n)})`)
        .join("\n") }
    }
    if (!url.startsWith("universal:")) return siguiente(url, contexto)
    return { format: "module", shortCircuit: true,
      source: `export default globalThis.__universal(${JSON.stringify(url.slice(10))})` }
  },
})

const librerias: Record<string, Record<string, unknown>> = {
  ags: gtk.ags,
  "ags/gtk4": { Gtk: gtk.universal("Gtk"), Gdk: gtk.universal("Gdk"), Astal: gtk.universal("Astal") },
  "ags/gtk4/app": { default: gtk.universal("app") },
  "ags/gtk4/jsx-runtime": gtk.jsxRuntime,
  "ags/process": {
    execAsync,
    exec: (argv: string[]) => { ejecutados.push(argv); return "" },
    subprocess: gtk.universal("subprocess"),
  },
  "ags/file": {
    readFile: (r: string) => new TextDecoder().decode(GLibFalso.file_get_contents(r)[1]),
    writeFile: (r: string, v: string) => { GLibFalso.file_set_contents(r, v) },
    monitorFile: () => ({ cancel() {} }),
  },
  "gi://GLib": { default: GLib },
  "gi://GObject": { default: GObject },
  system: { default: gtk.universal("system") },
}

const RELATIVO = /(?:^|\n)[ \t]*(?:import|export)\b([^'"`;]*?)\bfrom[ \t]*["'](\.{1,2}\/[^"']+)["']|(?:^|\n)[ \t]*import[ \t]*["'](\.{1,2}\/[^"']+)["']/g

function localizar(id: string): string {
  for (const candidato of [id, `${id}.ts`, `${id}.tsx`, `${id}/index.ts`, `${id}/index.tsx`]) {
    const r = join(RAIZ, candidato)
    if (existsSync(r) && statSync(r).isFile()) return candidato
  }
  throw new Error(`no encuentro el import ${id}`)
}

/** Nombres que trae una cláusula de `import`/`export … from` (sin los que son solo de tipos). */
function nombres(clausula: string): string[] {
  if (/^\s*type\b/.test(clausula)) return []
  const llaves = clausula.match(/\{([^}]*)\}/)?.[1] ?? ""
  const sueltos = llaves.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type "))
    .map((n) => n.split(/\s+as\s+/)[0])
  if (/^\s*[A-Za-z_$][\w$]*\s*(,|$)/.test(clausula.replace(/\{[^}]*\}/, "").trim())) sueltos.push("default")
  return sueltos
}

/** Todo lo que exporta un módulo del repo: un doble parcial se completa para los imports indirectos. */
function exportados(id: string): string[] {
  const fuente = readFileSync(join(RAIZ, localizar(id)), "utf8")
  const r = [...fuente.matchAll(/^export (?:async )?(?:function|const|let|class) +([A-Za-z_$][\w$]*)/gm)].map((m) => m[1])
  for (const [, lista] of fuente.matchAll(/^export (?:const|let) \[([^\]]*)\]/gm)) {
    r.push(...lista.split(",").map((n) => n.trim()).filter(Boolean))
  }
  for (const [, lista] of fuente.matchAll(/^export \{([^}]*)\}/gm)) {
    r.push(...lista.split(",").map((n) => n.trim().split(/\s+as\s+/).at(-1)!).filter(Boolean))
  }
  if (/^export default /m.test(fuente)) r.push("default")
  return r
}

const completar = (id: string, doble: Record<string, unknown>) => ({
  ...Object.fromEntries(exportados(id).map((n) => [n, gtk.universal(`${id}.${n}`)])), ...doble,
})

export type Opciones = {
  exportar?: string[]
  dobles?: Record<string, Record<string, unknown>>
}

export async function cargarTsx(ruta: string, { exportar = [], dobles = {} }: Opciones = {}): Promise<any> {
  const tmp = mkdtempSync(join(tmpdir(), "tsx-"))
  try {
    const escribir = (r: string, contenido: string) => {
      mkdirSync(join(tmp, dirname(r)), { recursive: true })
      writeFileSync(join(tmp, r), contenido)
    }
    const fuente = readFileSync(join(RAIZ, ruta), "utf8")
    const pedidos = new Map<string, Set<string>>()
    for (const [, clausula, desde, solo] of fuente.matchAll(RELATIVO)) {
      const destino = localizar(posix.join(dirname(ruta), desde ?? solo))
      if (destino.endsWith(".json")) {
        mkdirSync(join(tmp, dirname(destino)), { recursive: true })
        copyFileSync(join(RAIZ, destino), join(tmp, destino))
        continue
      }
      const id = destino.replace(/\.tsx?$/, "")
      if (!pedidos.has(destino)) pedidos.set(destino, new Set())
      for (const n of nombres(clausula ?? "")) pedidos.get(destino)!.add(n)
      const deDefecto = pedidos.get(destino)!.has("default")
      escribir(destino, /\.tsx?$/.test(destino)
        ? `export * from "gi://dep/${id}"\n` + (deDefecto ? `export { default } from "gi://dep/${id}"\n` : "")
        : "")
    }
    // Lo que ya se exporta no se puede exportar dos veces.
    const nuevos = exportar.filter((n) =>
      !new RegExp(`^export (default )?(async )?(function|const|let|class) ${n}\\b`, "m").test(fuente))
    escribir(ruta, nuevos.length ? `${fuente}\nexport { ${nuevos.join(", ")} }\n` : fuente)

    const salida = join(tmp, "salida.sh")
    execFileSync("ags", ["bundle", "-g", "4", "--alias", "ags=gi://doble/ags",
      "--alias", "gnim=gi://doble/gnim", join(tmp, ruta), salida],
      { env: { PATH: process.env.PATH, HOME: tmp, XDG_RUNTIME_DIR: tmp }, stdio: "pipe" })
    const bruto = readFileSync(salida, "utf8")
    const base64 = bruto.match(/base64 --decode > \$file\n([\s\S]*?)\nEOF\n/)?.[1]
    let js = base64 ? Buffer.from(base64, "base64").toString("utf8") : bruto
    js = js.replace(/\n\/\/# sourceMappingURL=.*/g, "").replaceAll("gi://doble/", "")

    const falsos: Record<string, Record<string, unknown>> = {}
    // Un doble de carpeta vale por su `index`.
    const pedidas = new Set<string>()
    for (const [destino, pide] of pedidos) {
      const id = destino.replace(/\.tsx?$/, "")
      const clave = dobles[id] ? id : id.replace(/\/index$/, "")
      pedidas.add(clave)
      if (destino.endsWith(".ts") && !dobles[clave]) {
        js = js.replaceAll(`"gi://dep/${id}"`, JSON.stringify(pathToFileURL(join(RAIZ, destino)).href))
        continue
      }
      falsos[`gi://dep/${id}`] = {
        ...Object.fromEntries([...pide].map((n) =>
          [n, gtk.componenteVacio(n === "default" ? posix.basename(id) : n)])),
        ...(dobles[clave] && completar(id, dobles[clave])),
      }
      desviados.set(pathToFileURL(join(RAIZ, id)).href, `gi://dep/${id}`)
    }
    // Dobles de módulos del repo que este .tsx no importa directamente.
    for (const [id, doble] of Object.entries(dobles)) {
      if (librerias[id] || id.startsWith("gi:") || pedidas.has(id)) continue
      falsos[`gi://dep/${id}`] = completar(id, doble)
      desviados.set(pathToFileURL(join(RAIZ, id)).href, `gi://dep/${id}`)
    }
    for (const [, e] of js.matchAll(/^import\b[^"\n]*?"([^"]+)";/gm)) {
      if (!e.startsWith("file:") && !e.startsWith("gi://dep/")) falsos[e] = { ...(librerias[e] ?? gi(e)), ...dobles[e] }
    }
    // Los .ts reales importan las mismas librerías por su nombre: se simulan todas, se usen o no aquí.
    for (const [e, m] of Object.entries(librerias)) falsos[e] ??= { ...m, ...dobles[e] }
    for (const [e, m] of Object.entries(dobles)) if (e.startsWith("gi:")) falsos[e] ??= { ...gi(e), ...m }
    simular(falsos)
    const mjs = join(tmp, "modulo.mjs")
    writeFileSync(mjs, js)
    return await import(pathToFileURL(mjs).href)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}
