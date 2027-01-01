// Velocidad de red que pintan el tile y la fila conectada del menú Wi-Fi: un solo estado y un solo muestreo.
import GLib from "gi://GLib"
import { createState } from "ags"
import { quickSettingsVisible } from "../../estado/shell"
import { bytesPorSegundo, formatearVelocidad, sumarBytesInterfaces } from "../../servicios/red/velocidadRed"

const [netSpeed, setNetSpeed] = createState({ up: "0B", down: "0B" })
export { netSpeed }
let lastBytes = { up: 0, down: 0, time: 0 }

// Lee /proc/net/dev en el propio proceso: es un fichero de kernel diminuto y
// leerlo cuesta microsegundos, frente al `bash -c cat` que se lanzaba cada
// segundo con el panel abierto.
const sampleNetSpeed = () => {
  try {
    const [ok, contenido] = GLib.file_get_contents("/proc/net/dev")
    if (!ok) return
    const total = sumarBytesInterfaces(new TextDecoder().decode(contenido))
    const now = Date.now()
    if (lastBytes.time > 0) {
      const segundos = (now - lastBytes.time) / 1000
      const down = formatearVelocidad(bytesPorSegundo(lastBytes.down, total.bajada, segundos))
      const up = formatearVelocidad(bytesPorSegundo(lastBytes.up, total.subida, segundos))
      // Con la red en reposo el texto no cambia: sin emitir no se reevalúa el tile ni cada fila.
      const actual = netSpeed.get()
      if (actual.down !== down || actual.up !== up) setNetSpeed({ down, up })
    }
    lastBytes = { down: total.bajada, up: total.subida, time: now }
  } catch (error) {
    console.warn("No se pudo leer la velocidad de red:", error)
  }
}

// El muestreo de velocidad solo corre mientras QS está abierto (se abre poco):
// arranca al abrir y se detiene al cerrar, en vez de un timer eterno gateado que
// despertaba la CPU 1×/s siempre. Al abrir se resiembra lastBytes para que el
// primer tick no calcule un pico sobre todo el tiempo que estuvo cerrado.
let netSpeedTimer: number | null = null
// OJO: el callback de subscribe en gnim se invoca SIN argumentos, hay que leer
// .get() dentro (no `subscribe((v) => …)`, que daría v === undefined siempre).
quickSettingsVisible.subscribe(() => {
  if (quickSettingsVisible.get()) {
    if (netSpeedTimer !== null) return
    lastBytes = { up: 0, down: 0, time: 0 }
    sampleNetSpeed()
    netSpeedTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1000, () => {
      sampleNetSpeed()
      return GLib.SOURCE_CONTINUE
    })
  } else if (netSpeedTimer !== null) {
    GLib.source_remove(netSpeedTimer)
    netSpeedTimer = null
    setNetSpeed({ up: "0B", down: "0B" })
  }
})
