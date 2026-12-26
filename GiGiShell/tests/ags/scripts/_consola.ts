// Ejecuta un script de ags/scripts en una casa temporal, con un PATH que solo tiene las utilidades
// pedidas (enlaces) y los programas falsos que ponga cada test.
import { spawnSync } from "node:child_process"
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"

const buscar = (p: string) => (process.env.PATH ?? "").split(delimiter).map((d) => join(d, p)).find((r) => existsSync(r))!

export function consola(script: string, utilidades: string[]) {
  const casa = mkdtempSync(join(tmpdir(), "scripts-"))
  const bin = join(casa, "bin")
  const registro = join(casa, "ordenes")
  mkdirSync(bin); mkdirSync(join(casa, "tmp")); mkdirSync(join(casa, "ags/scripts"), { recursive: true })
  for (const u of utilidades) symlinkSync(buscar(u), join(bin, u))
  const bash = buscar("bash")
  // Copia: algún script borra ficheros relativos a donde está.
  copyFileSync(new URL(`../../../ags/scripts/${script}`, import.meta.url), join(casa, "ags/scripts", script))
  return {
    casa, bash,
    falso(nombre: string, cuerpo = "") {
      writeFileSync(join(bin, nombre),
        // Una sola escritura por orden: hay falsos que corren a la vez y sus líneas se mezclaban.
        `#!${bash}\nprintf -v linea '%s\\037' ${nombre} "$@"; printf '%s\\n' "$linea" >> '${registro}'\n${cuerpo}\n`)
      chmodSync(join(bin, nombre), 0o755)
    },
    quitar: (nombre: string) => rmSync(join(bin, nombre), { force: true }),
    escribir(ruta: string, contenido: string) {
      mkdirSync(dirname(join(casa, ruta)), { recursive: true })
      writeFileSync(join(casa, ruta), contenido)
    },
    existe: (ruta: string) => existsSync(join(casa, ruta)),
    leer: (ruta: string) => readFileSync(join(casa, ruta), "utf8"),
    /** Órdenes anotadas por los falsos, cada una como lista de argumentos. */
    ordenes: () => (existsSync(registro) ? readFileSync(registro, "utf8") : "")
      .split("\x1f\n").filter(Boolean).map((l) => l.split("\x1f")),
    ejecutar(args: string[] = [], entrada = "", env: Record<string, string> = {}) {
      rmSync(registro, { force: true })
      return spawnSync(bash, ["--norc", join(casa, "ags/scripts", script), ...args], {
        env: { PATH: bin, HOME: casa, XDG_CONFIG_HOME: join(casa, "config"), XDG_CACHE_HOME: join(casa, "cache"),
          TMPDIR: join(casa, "tmp"), ...env },
        input: entrada, encoding: "utf8", timeout: 20_000,
      })
    },
    borrar: () => rmSync(casa, { recursive: true, force: true }),
  }
}
