// Lo que se lee de /proc y de los .desktop para decidir si una ventana es un juego, incluida la
// caché por PID: un PID reciclado no puede heredar los datos del proceso anterior.
import { test } from "node:test"
import assert from "node:assert/strict"
import { ficheros, GLib, simular } from "../energia/_falsos.ts"

const enlaces = new Map<string, string>()
let entrada: { categorias: string[] } | null = null
simular({
  "gi://GLib": {
    default: {
      ...GLib,
      file_read_link: (r: string) => {
        const v = enlaces.get(r)
        if (v === undefined) throw new Error("sin permiso")
        return v
      },
    },
  },
  "../aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: () => entrada },
})
const ev = await import("../../../../ags/servicios/juegos/evidencia.ts")

/** /proc/<pid>/stat con un `comm` con espacios y paréntesis; `inicio` es el campo 22. */
const stat = (pid: number, inicio: string) =>
  `${pid} (Mi (juego) 2) S 1 ${Array(17).fill("0").join(" ")} ${inicio} 0 0`

function proceso(pid: number, inicio: string, exe: string, cmdline: string) {
  ficheros.set(`/proc/${pid}/stat`, stat(pid, inicio))
  ficheros.set(`/proc/${pid}/cmdline`, cmdline)
  enlaces.set(`/proc/${pid}/exe`, exe)
}

test("ejecutable y comando salen en minúsculas, con los NUL como espacios", () => {
  proceso(10, "500", "/Disco/SteamApps/common/X/bin", "Wine\0Z:\\Juego.EXE\0-arg\0")
  assert.deepEqual(ev.recogerEvidenciaJuego({ class: "x", pid: 10 }), {
    categories: null,
    exe: "/disco/steamapps/common/x/bin",
    cmdline: "wine z:\\juego.exe -arg",
  })
})

test("la caché vale mientras sea el mismo proceso y se renueva si el PID se recicla", () => {
  proceso(11, "100", "/a", "a")
  assert.equal(ev.recogerEvidenciaJuego({ pid: 11 }).exe, "/a")
  proceso(11, "100", "/b", "b")
  assert.equal(ev.recogerEvidenciaJuego({ pid: 11 }).exe, "/a")
  proceso(11, "200", "/b", "b")
  assert.equal(ev.recogerEvidenciaJuego({ pid: 11 }).exe, "/b")
  proceso(11, "200", "/c", "c")
  ev.invalidarEvidenciaProceso(11)
  assert.equal(ev.recogerEvidenciaJuego({ pid: 11 }).exe, "/c")
})

test("sin PID, con el proceso muerto o sin permiso para exe no lanza", () => {
  for (const pid of [undefined, 0, -1, 999]) {
    assert.deepEqual(ev.recogerEvidenciaJuego({ pid }), { categories: null, exe: null, cmdline: null })
  }
  ficheros.set("/proc/12/stat", stat(12, "1"))
  assert.deepEqual(ev.recogerEvidenciaJuego({ pid: 12 }), { categories: null, exe: null, cmdline: null })
  assert.deepEqual(ev.recogerEvidenciaJuego(null), {})
})

test("esClienteJuego usa las categorías del .desktop", () => {
  entrada = { categorias: ["game"] }
  assert.equal(ev.esClienteJuego({ class: "app", title: "x" }), true)
  entrada = { categorias: ["utility"] }
  assert.equal(ev.esClienteJuego({ class: "app", title: "x", fullscreen: 2 }), false)
})
