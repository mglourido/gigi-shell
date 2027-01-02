// Reposición de controles en cada cámara que APARECE (no en las ya presentes), lectura de
// formatos con v4l2-ctl y la ventana de prueba con mpv.
import { test } from "node:test"
import assert from "node:assert/strict"
import { GLib, createState, ejecutados, execAsync, simular, sistema, turno } from "../energia/_falsos.ts"

const [camaras, ponerCamaras] = createState<{ clave: string; nodo: string }[]>([{ clave: "a", nodo: "/dev/video0" }])
const repuestas: string[] = []
let iniciadas = 0, bloqueo = 0
simular({
  "gi://GLib": { default: GLib },
  "ags/process": { execAsync },
  "./dispositivos.ts": { camaras, inicializarCamaras: () => iniciadas++ },
  "./persistencia.ts": { restaurarControles: async (c: { clave: string }) => { repuestas.push(c.clave) } },
  "./bloqueo.ts": { refrescarBloqueo: async () => { bloqueo++ } },
})
const raiz = "../../../../ags/servicios/camara"
const { inicializarCamara } = await import(`${raiz}/init.ts`)
const formatos = await import(`${raiz}/formatos.ts`)
const vista = await import(`${raiz}/vistaPrevia.ts`)

test("repone solo las cámaras nuevas, también al reenchufarlas", () => {
  inicializarCamara()
  assert.deepEqual([iniciadas, bloqueo, repuestas], [1, 1, ["a"]])
  const a = camaras.get()[0]
  ponerCamaras([a, { clave: "b", nodo: "/dev/video2" }])
  assert.deepEqual(repuestas, ["a", "b"])
  ponerCamaras([a])
  ponerCamaras([a, { clave: "b", nodo: "/dev/video4" }])
  assert.deepEqual(repuestas, ["a", "b", "b"])
})

test("formatos: pregunta al nodo; si falla, lista vacía", async () => {
  ejecutados.length = 0
  sistema.responder = () => "\t[0]: 'MJPG' (Motion-JPEG, compressed)\n\t\tSize: Discrete 640x480\n\t\t\tInterval: Discrete 0.033s (30.000 fps)\n"
  const leidos = await formatos.leerFormatos("/dev/video0")
  assert.deepEqual(ejecutados, [["v4l2-ctl", "-d", "/dev/video0", "--list-formats-ext"]])
  assert.equal(leidos.length, 1)
  sistema.responder = () => { throw new Error("desenchufada") }
  assert.deepEqual(await formatos.leerFormatos("/dev/video0"), [])
})

test("vista previa con la clase que reconoce la regla de Hyprland, y se cierra por ella", async () => {
  ejecutados.length = 0
  sistema.responder = () => ""
  vista.abrirVistaPrevia({ nodo: "/dev/video2" })
  const orden = ejecutados[0]
  assert.equal(orden[0], "mpv")
  assert.ok(orden.includes("--wayland-app-id=gigishell-camara-preview"))
  assert.ok(orden.includes("--x11-name=gigishell-camara-preview"))
  assert.ok(orden.includes("--no-audio"))
  assert.equal(orden.at(-1), "av://v4l2:/dev/video2")
  sistema.responder = () => { throw new Error("nada que matar") }
  vista.cerrarVistaPrevia()
  await turno()
  assert.deepEqual(ejecutados[1], ["pkill", "-f", "gigishell-camara-preview"])
})

test("vista previa: si mpv no arranca queda en el registro", async () => {
  const errores: unknown[][] = []
  const errorOriginal = console.error
  console.error = (...args: unknown[]) => errores.push(args)
  sistema.responder = () => { throw new Error("mpv ausente") }
  try {
    vista.abrirVistaPrevia({ nodo: "/dev/video2" })
    await turno()
    assert.deepEqual(errores.map(([mensaje]) => mensaje), ["[camara] vista previa:"])
  } finally {
    console.error = errorOriginal
  }
})
