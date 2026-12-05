import AstalBluetooth from "gi://AstalBluetooth"
import Gio from "gi://Gio"
import GObject from "gi://GObject"
import { createState } from "ags"
import { esRespuestaEnCurso } from "./estadoAdaptador"

// ── Un ÚNICO dueño del descubrimiento Bluetooth para todo el shell ──────────────────────────────
// El menú Bluetooth de Quick Settings existe una vez POR MONITOR y `qsView` es global: al entrar
// en la vista, todas las instancias pedían `start_discovery()` a la vez. BlueZ admite un solo
// descubrimiento por cliente D-Bus y el shell entero es UN cliente (una conexión al bus de
// sistema), así que de la segunda en adelante respondía `org.bluez.Error.InProgress`, y cada
// instancia llevaba su propio `scanning`, su vigilante y su reintento. Aquí el estado es uno y las
// instancias solo dicen si les interesa (`pedirDescubrimiento`/`soltarDescubrimiento`).
//
// Las llamadas van ASÍNCRONAS por D-Bus y no por `adapter.start_discovery()`, que es síncrono:
// BlueZ no contesta `StartDiscovery` hasta que el kernel ha arrancado el escaneo, y si el
// controlador se cuelga eso son los ~2 s del timeout HCI con el hilo principal bloqueado (medido:
// la respuesta llegó 2 ms después del `command 0x2005 tx timeout` del kernel). Misma conexión de
// sistema compartida que usa AstalBluetooth, o sea el mismo cliente para BlueZ.
//
// Un fallo del escaneo NUNCA toca el estado del adaptador (encendido / presente): eso sale solo
// de AstalBluetooth. Tras un fallo el arranque automático se PAUSA hasta una acción del usuario
// (`rearmarDescubrimiento`): con el RTL8761BU de esta máquina el fallo es un cuelgue de firmware
// que reinicia el dongle por USB, y volver a escanear en cuanto reaparece lo reiniciaba en bucle.

const VOLCADO_MS = 2000
const REINTENTO_MS = 2000
// Con tres caídas seguidas se deja de insistir: si BlueZ no sostiene el discovery (adaptador que
// desaparece, rfkill a medias), reintentar cada 2 s sería un bucle invisible.
const MAX_REINTENTOS = 3

const [escaneando, setEscaneando] = createState(false)
// Los 2 s iniciales en los que la lista no se recompone mientras BlueZ vuelca de golpe su caché.
const [volcandoCache, setVolcandoCache] = createState(false)
export { escaneando as escaneandoBt, volcandoCache as volcandoCacheBt }

const interesados = new Set<object>()
let enVuelo = false
let generacion = 0
let pausadoPorFallo = false
let reintentos = 0
let temporizadorVolcado: ReturnType<typeof setTimeout> | null = null
let temporizadorReintento: ReturnType<typeof setTimeout> | null = null
let vigilancia: { adaptador: any, id: number } | null = null

/**
 * Ruta D-Bus del adaptador (`/org/bluez/hciN`). `adaptador.object_path` devuelve `undefined` en
 * GJS aunque la propiedad `object-path` exista y sea legible (medido con AstalBluetooth), y con
 * ello `StartDiscovery` fallaba con «Expected type string for argument 'object_path'» y la lectura
 * de `PowerState` se daba por una baja: solo `get_property` con un `GObject.Value` la devuelve.
 */
export function rutaAdaptador(adaptador: any): string {
  const valor = new GObject.Value()
  valor.init(GObject.TYPE_STRING)
  adaptador.get_property("object-path", valor)
  return valor.get_string()
}

function llamarAdaptador(adaptador: any, metodo: "StartDiscovery" | "StopDiscovery"): Promise<void> {
  return new Promise((resolver, rechazar) => {
    try {
      Gio.bus_get_sync(Gio.BusType.SYSTEM, null).call(
        "org.bluez", rutaAdaptador(adaptador), "org.bluez.Adapter1", metodo,
        null, null, Gio.DBusCallFlags.NONE, -1, null,
        (conexion, resultado) => {
          try { conexion!.call_finish(resultado); resolver() } catch (error) { rechazar(error) }
        },
      )
    } catch (error) {
      rechazar(error)
    }
  })
}

function limpiarTemporizadores() {
  if (temporizadorVolcado !== null) { clearTimeout(temporizadorVolcado); temporizadorVolcado = null }
  if (temporizadorReintento !== null) { clearTimeout(temporizadorReintento); temporizadorReintento = null }
}

function desvigilar() {
  if (!vigilancia) return
  try { vigilancia.adaptador.disconnect(vigilancia.id) } catch {}
  vigilancia = null
}

// BlueZ puede dar de baja el discovery por su cuenta (el adaptador se reinicia, otro cliente
// D-Bus llama a StopDiscovery, un bloqueo de rfkill) sin emitir ningún error para nosotros: se
// vigila `notify::discovering` del adaptador CONCRETO (muere y renace con cada reenumeración del
// dongle) y se rearranca mientras alguien siga interesado.
function vigilar(adaptador: any) {
  if (vigilancia?.adaptador === adaptador) return
  desvigilar()
  try {
    const id = adaptador.connect("notify::discovering", () => {
      if (adaptador.discovering || !escaneando.get()) return
      setEscaneando(false)
      setVolcandoCache(false)
      if (interesados.size === 0 || !AstalBluetooth.get_default()?.isPowered) return
      if (reintentos >= MAX_REINTENTOS) return
      reintentos++
      if (temporizadorReintento !== null) clearTimeout(temporizadorReintento)
      temporizadorReintento = setTimeout(() => { temporizadorReintento = null; arrancar() }, REINTENTO_MS)
    })
    vigilancia = { adaptador, id }
  } catch {}
}

function arrancar() {
  if (enVuelo || escaneando.get() || pausadoPorFallo || interesados.size === 0) return
  const bt = AstalBluetooth.get_default()
  const adaptador = bt?.adapter
  if (!adaptador || !bt.isPowered) return

  const turno = ++generacion
  enVuelo = true
  setEscaneando(true)
  setVolcandoCache(true)
  if (temporizadorVolcado !== null) clearTimeout(temporizadorVolcado)
  temporizadorVolcado = setTimeout(() => { temporizadorVolcado = null; setVolcandoCache(false) }, VOLCADO_MS)

  llamarAdaptador(adaptador, "StartDiscovery").then(() => {
    enVuelo = false
    if (turno !== generacion) {
      // Se paró mientras arrancaba (`parar` no manda el Stop con la llamada en vuelo): se para
      // ahora y, si alguien sigue interesado (refrescar), se vuelve a arrancar tras la parada.
      void llamarAdaptador(adaptador, "StopDiscovery").catch(() => {}).then(arrancar)
      return
    }
    vigilar(adaptador)
  }, (error) => {
    enVuelo = false
    const vigente = turno === generacion
    // InProgress con el adaptador ya descubriendo: hay un escaneo nuestro en marcha, se adopta.
    if (vigente && esRespuestaEnCurso(error) && adaptador.discovering) { vigilar(adaptador); return }
    // Cualquier otro caso es un fallo real (InProgress incluido: es la respuesta genérica de BlueZ
    // cuando el kernel no logra arrancar el escaneo). Solo afecta al escaneo.
    console.warn(`No se pudo iniciar el escaneo Bluetooth: ${(error as any)?.message ?? error}`)
    pausadoPorFallo = true
    if (!vigente) return
    limpiarTemporizadores()
    setEscaneando(false)
    setVolcandoCache(false)
  })
}

function parar(): Promise<void> {
  generacion++
  limpiarTemporizadores()
  reintentos = 0
  desvigilar()
  if (!escaneando.get()) return Promise.resolve()
  // Las banderas se bajan ANTES de parar: `notify::discovering` llega después del viaje por D-Bus.
  setVolcandoCache(false)
  setEscaneando(false)
  const adaptador = AstalBluetooth.get_default()?.adapter
  if (enVuelo || !adaptador) return Promise.resolve()
  return llamarAdaptador(adaptador, "StopDiscovery").catch(() => {})
}

/** Una instancia del menú quiere el descubrimiento en marcha (idempotente por instancia). */
export function pedirDescubrimiento(cliente: object) {
  interesados.add(cliente)
  arrancar()
}

/** La instancia deja de quererlo; el último en soltarlo lo para. */
export function soltarDescubrimiento(cliente: object) {
  interesados.delete(cliente)
  if (interesados.size === 0) void parar()
}

/**
 * Acción del usuario (entrar en la vista o pulsar refrescar): quita la pausa por fallo y rearma la
 * cuenta de reintentos. No arranca nada por sí sola.
 */
export function rearmarDescubrimiento() {
  pausadoPorFallo = false
  reintentos = 0
}

/** Botón de refrescar: reinicia el ciclo de inquiry esperando a que la parada termine. */
export function reiniciarDescubrimiento() {
  rearmarDescubrimiento()
  void parar().then(arrancar)
}
