import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { ejecutar } from "../../utilidades/ejecutar"

const TEMPERATURA_NEUTRA = 6000

type Color = { temperatura: number; gamma: number }

// Incluye un posible proceso heredado de otro AGS. Hay que esperar a que suelte la CTM.
const DETENER = `
pkill -TERM -u "$UID" -x hyprsunset
case $? in
  1) exit 0 ;;
  0) ;;
  *) exit 1 ;;
esac
for ((intento = 0; intento < 20; intento++)); do
  pgrep -u "$UID" -x hyprsunset >/dev/null
  case $? in
    1) exit 0 ;;
    0) sleep 0.05 ;;
    *) exit 1 ;;
  esac
done
exit 1
`

function ipc(canal: "temperature" | "gamma", valor?: number) {
  const orden = ["hyprctl", "hyprsunset", canal]
  if (valor !== undefined) orden.push(String(valor))
  return ejecutar(orden)
}

async function ajustar(canal: "temperature" | "gamma", valor: number) {
  const respuesta = (await ipc(canal, valor)).trim()
  if (respuesta !== "ok") throw new Error(`${canal}: ${respuesta}`)
}

function esperarArranque() {
  return new Promise<void>((listo) => {
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 75, () => {
      listo()
      return GLib.SOURCE_REMOVE
    })
  })
}

/** Un solo proceso para los dos canales. Solo se recuerdan los valores confirmados. */
export function crearControlHyprsunset() {
  let proceso: Gio.Subprocess | undefined
  let aplicado: Color | null | undefined
  let pendiente: Color | null | undefined
  let trabajo: Promise<void> | undefined

  async function detener() {
    await ejecutar(["bash", "-c", DETENER])
    proceso = undefined
    aplicado = null
  }

  async function iniciar(color: Color) {
    await detener()
    const nuevo = Gio.Subprocess.new(
      ["hyprsunset", "-t", String(color.temperatura), "-g", String(color.gamma)],
      Gio.SubprocessFlags.STDOUT_SILENCE,
    )
    proceso = nuevo
    aplicado = undefined
    nuevo.wait_async(null, (_proceso, resultado) => {
      try {
        nuevo.wait_finish(resultado)
      } catch (error) {
        console.warn("[hyprsunset] No se pudo esperar la salida del proceso:", error)
      } finally {
        if (proceso === nuevo) {
          proceso = undefined
          aplicado = undefined
        }
      }
    })

    for (let intento = 0; intento < 8 && proceso === nuevo; intento++) {
      if (intento > 0) await esperarArranque()
      try {
        const temperatura = Number((await ipc("temperature")).trim())
        const gamma = Number((await ipc("gamma")).trim())
        if (proceso === nuevo && temperatura === color.temperatura && Math.abs(gamma - color.gamma) < 0.01) {
          aplicado = color
          return
        }
      } catch {
        // El socket puede tardar varios ticks en aceptar conexiones.
      }
    }
    throw new Error("el proceso no confirmó la temperatura y el gamma de arranque")
  }

  async function reconciliar(color: Color | null) {
    if (color === null) {
      if (aplicado !== null) await detener()
      return
    }

    const actual = proceso
    if (!actual) {
      await iniciar(color)
      return
    }

    try {
      if (color.temperatura !== aplicado?.temperatura) await ajustar("temperature", color.temperatura)
      if (color.gamma !== aplicado?.gamma) await ajustar("gamma", color.gamma)
      if (proceso === actual) aplicado = color
    } catch (error) {
      // Una de las dos órdenes puede haberse aplicado antes del fallo.
      aplicado = undefined
      throw error
    }
  }

  async function procesar() {
    try {
      while (pendiente !== undefined) {
        const color = pendiente
        pendiente = undefined
        try {
          await reconciliar(color)
        } catch (error) {
          console.warn("[hyprsunset] No se pudo aplicar el ajuste de pantalla:", error)
        }
      }
    } finally {
      trabajo = undefined
    }
  }

  return function aplicarColor(temperatura: number | null, atenuacion: number): Promise<void> {
    const gamma = Math.max(1, Math.min(100, Math.round(atenuacion * 100)))
    pendiente = temperatura === null && gamma === 100
      ? null
      : { temperatura: temperatura ?? TEMPERATURA_NEUTRA, gamma }
    return trabajo ??= procesar()
  }
}
