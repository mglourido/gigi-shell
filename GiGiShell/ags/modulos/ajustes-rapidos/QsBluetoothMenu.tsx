import { Gtk } from "ags/gtk4"
import { createState, createBinding, For, createComputed, onCleanup } from "ags"
import GLib from "gi://GLib"
import AstalBluetooth from "gi://AstalBluetooth"
import { quickSettingsVisible, qsView } from "../../estado/shell"
import {
  escaneandoBt,
  pedirDescubrimiento,
  rearmarDescubrimiento,
  reiniciarDescubrimiento,
  soltarDescubrimiento,
  volcandoCacheBt,
} from "../../servicios/bluetooth/descubrimiento"
import { crearCicloVida } from "../../utilidades/cicloVida"
import { abrirGestorBluetooth, cambiarConexionBluetooth } from "../../servicios/bluetooth/controlDispositivo"
import { fijarEnergiaBluetooth } from "../../servicios/bluetooth/restauracion"
import Interruptor from "../../componentes/Interruptor"
import QsRowLabel from "./componentes/QsRowLabel"
import ListaDesplazableQs from "./componentes/ListaDesplazableQs"
import AvisoListaQs from "./componentes/AvisoListaQs"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { handleSearchSectionKey } from "./tecladoBusqueda"

// ── Bluetooth Menu ────────────────────────────────────────────────────────────
// Una MAC con `:` o `-`. Constante de módulo: un literal dentro de la función se re-creaba en cada llamada.
const REGEX_MAC = /^([0-9a-f]{2}[:-]){5}[0-9a-f]{2}$/i

// Ordena por nombre en minúsculas calculado UNA vez por elemento (no dos `toLowerCase()` por
// comparación). `conectadosPrimero` lee `connected` una sola vez, no dentro del comparador.
function ordenarPorNombre(lista: any[], clave: (dev: any) => string, conectadosPrimero = false) {
  const filas = lista.map((dev) => ({
    dev,
    conectado: conectadosPrimero && !!dev.connected,
    clave: clave(dev).toLowerCase(),
  }))
  filas.sort((a, b) => a.conectado !== b.conectado
    ? (a.conectado ? -1 : 1)
    : a.clave.localeCompare(b.clave))
  return filas.map((fila) => fila.dev)
}

function QsBluetoothMenu({ onBack }: { onBack: () => void }) {
  const bt = AstalBluetooth.get_default()
  const btPowered = createBinding(bt, "isPowered")
  const [btSupported, setBtSupported] = createState(!!bt.adapter)
  const [devices, setDevices] = createState<any[]>(bt.get_devices())
  const [showUnnamed, setShowUnnamed] = createState(false)
  const [search, setSearch] = createState("")

  const matchesSearch = (dev: any, query: string) => {
    if (!query) return true
    return [dev.alias, dev.name, dev.address]
      .some((v) => v && String(v).toLowerCase().includes(query))
  }

  // ── Cambios de PROPIEDAD de cada dispositivo ────────────────────────────────
  // `notify::devices` y `device-added`/`device-removed` solo hablan de ALTAS y
  // BAJAS en la lista: si un dispositivo YA descubierto cambia de nombre o de
  // estado, no salta ninguna señal del objeto raíz — el mismo agujero que ya
  // documenta el tile más arriba ("`notify::devices` no salta y el tile se
  // quedaba en Desconectado con los cascos puestos").
  //
  // Durante el discovery ese caso es la NORMA, no la excepción: BlueZ publica el
  // dispositivo en cuanto lo oye, con solo la MAC, y resuelve el nombre unos
  // segundos más tarde. Antes eso se tapaba con un `setInterval(update, 1000)`
  // que vivía lo que durase el escaneo. Escuchar a cada dispositivo cuesta lo
  // mismo de escribir, no despierta a nadie cuando no pasa nada, y de paso cubre
  // lo que el intervalo NO cubría: fuera de un escaneo no había refresco
  // ninguno, así que conectar unos cascos desde el propio aparato no se veía en
  // la lista hasta el siguiente escaneo.
  //
  // Las suscripciones se rehacen en cada `update()` (altas nuevas) y se sueltan
  // las de los dispositivos que ya no están: sin eso, un escaneo largo en una
  // zona concurrida deja cientos de handlers colgando de objetos muertos. Al SALIR
  // de la vista (o perder el adaptador) se sueltan todas, `wireDevices([])`: fuera de
  // ella `update()` no corre, así que los dispositivos dados de baja con el panel
  // cerrado se quedaban retenidos, con sus handlers, hasta la siguiente entrada.
  //
  // `trusted` no está: ni la fila ni el orden lo usan, y reconstruir la lista por eso era trabajo
  // perdido (al emparejar llega junto a `paired`/`connected`).
  const devSignals = new Map<any, number[]>()
  const DEV_PROPS = [
    "notify::alias", "notify::name", "notify::icon",
    "notify::connected", "notify::paired",
  ]
  const wireDevices = (lista: any[]) => {
    const vivos = new Set(lista)
    for (const [dev, ids] of devSignals) {
      if (vivos.has(dev)) continue
      for (const id of ids) { try { dev.disconnect(id) } catch {} }
      devSignals.delete(dev)
    }
    for (const dev of lista) {
      if (devSignals.has(dev)) continue
      const ids: number[] = []
      // El guard de `inBtView` va DENTRO de `programarUpdate`, no alrededor del connect:
      // evaluarlo aquí lo congelaría al valor del momento del alta.
      for (const sig of DEV_PROPS) {
        try { ids.push(dev.connect(sig, programarUpdate)) } catch {}
      }
      devSignals.set(dev, ids)
    }
  }

  const update = () => {
    // Un `update()` directo absorbe al pendiente: haría exactamente lo mismo.
    if (updatePendiente !== null) { GLib.source_remove(updatePendiente); updatePendiente = null }
    if (volcandoCacheBt.get()) return
    const lista = bt.get_devices()
    wireDevices(lista)
    setDevices(lista)
  }

  // Cada `update()` es caro (array nuevo → los tres bloques recalculan y cada `<For>` reordena a
  // todos sus hijos), y un solo cambio dispara varias señales a la vez: `notify::devices` y
  // `device-added` por la misma alta, o `paired` + `connected` al emparejar. Las señales piden
  // el refresco con esto y se atiende UNA vez en el siguiente idle; las acciones del usuario
  // (entrar en la vista, encender el BT) llaman a `update()` directo, que quiere ser inmediato.
  let updatePendiente: number | null = null
  const programarUpdate = () => {
    if (!inBtView() || updatePendiente !== null) return
    updatePendiente = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      updatePendiente = null
      if (inBtView()) update()
      return GLib.SOURCE_REMOVE
    })
  }

  // ── El discovery vive lo que dura la VISTA, no un contador ──────────────────
  // Antes el escaneo era una RÁFAGA con `duration` (5 s al entrar, 15 s desde el
  // botón) y al agotarse se llamaba a `stop_discovery()`. Sin discovery activo
  // BlueZ no vuelve a oír a nadie: a partir de ese segundo 5 la lista quedaba
  // CONGELADA mientras el usuario seguía mirándola, y poner un aparato en modo
  // visible después de entrar en la sección no aparecía nunca — había que pulsar
  // refrescar a mano, que es exactamente el síntoma reportado. Ahora el discovery
  // se arranca al entrar en la vista (o al encender el BT dentro de ella) y solo
  // se corta donde ya se cortaba: al salir de la sección o al cerrar el panel
  // (`stopScan`, que sigue siendo el único que apaga la radio de búsqueda).
  //
  // El estado del escaneo (en marcha, volcado de caché, vigilante, reintentos) vive en
  // `servicios/bluetooth/descubrimiento.ts` y es UNO para todas las instancias de este menú (una
  // por monitor): cada una solo declara si le interesa. Antes cada instancia llamaba a
  // `start_discovery()` por su cuenta y BlueZ contestaba InProgress a todas menos a la primera.
  const clienteDescubrimiento = {}
  const stopScan = () => soltarDescubrimiento(clienteDescubrimiento)
  const scan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    pedirDescubrimiento(clienteDescubrimiento)
  }

  // El botón de refrescar reinicia el ciclo de inquiry y quita la pausa tras un fallo, que es lo
  // único que puede hacer un usuario cuando la lista se ha quedado a medias.
  const rescan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    pedirDescubrimiento(clienteDescubrimiento)
    reiniciarDescubrimiento()
  }
  // Al terminar el volcado inicial de la caché, la lista se recompone una vez.
  onCleanup(volcandoCacheBt.subscribe(() => { if (!volcandoCacheBt.get() && inBtView()) update() }))

  // A diferencia de NetworkManager (que reescanea solo al encender la radio WiFi),
  // BlueZ NO inicia discovery al encender el adaptador: hay que llamar a
  // start_discovery() explícitamente. Por eso, además de escanear al ENTRAR en la
  // vista con el BT ya encendido, hay que reintentar el escaneo cuando el usuario
  // enciende el BT estando ya dentro de la sección. El adaptador puede tardar unos
  // ms en estar disponible tras el power-on, así que reintentamos brevemente.
  let powerOnTimer: number | null = null
  const clearPowerOnTimer = () => {
    if (powerOnTimer !== null) { clearTimeout(powerOnTimer); powerOnTimer = null }
  }
  // Sin guarda de `escaneandoBt`: con el escaneo ya en marcha por otra instancia, esta tiene que
  // apuntarse igual (`pedirDescubrimiento` es idempotente) o el último en salir no sería el último.
  const autoScan = () => {
    if (!btSupported.get() || !bt.isPowered) return
    if (bt.adapter) { scan(); return }
    // Adaptador aún no listo tras el power-on: reintenta una vez cuando aparezca.
    clearPowerOnTimer()
    powerOnTimer = setTimeout(() => {
      powerOnTimer = null
      if (inBtView() && bt.isPowered && bt.adapter) scan()
    }, 600)
  }

  // Al cerrar el panel: cortar el discovery y todos sus timers (antes la radio
  // seguía escaneando en background hasta agotar el `duration`).
  // Al abrir, resembrar `btSupported` por lo mismo que el tile: es una foto y el adaptador puede
  // haber ido y venido con el panel cerrado.
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) setBtSupported(!!bt.adapter)
    else { stopScan(); clearPowerOnTimer() }
  }))

  // Solo refrescamos la lista mientras la vista Bluetooth está visible. Con el QS
  // cerrado o en otra pestaña ignoramos las señales: antes cada notify::devices
  // reconstruía la lista aunque nadie la mirara (mismo patrón que el menú WiFi).
  const inBtView = () => qsView.get() === "bluetooth"
  const syncAdapter = () => {
    const supported = !!bt.adapter
    setBtSupported(supported)
    if (!supported) {
      stopScan()
      clearPowerOnTimer()
      wireDevices([])
      setDevices([])
    } else if (inBtView()) {
      update()
      autoScan()
    }
  }
  // Al encender el BT dentro de la sección: refresco inmediato + escaneo activo.
  const ciclo = crearCicloVida()
  ciclo.conectarSenales(bt, ["notify::is-powered"], () => { if (inBtView()) { update(); autoScan() } })
  ciclo.conectarSenales(bt, ["notify::devices", "device-added", "device-removed"], programarUpdate)
  ciclo.conectarSenales(bt, ["notify::adapter", "adapter-added", "adapter-removed"], syncAdapter)
  // La vista puede irse abierta con su monitor: escaneo, temporizadores y señales por aparato.
  ciclo.registrar(() => {
    stopScan()
    clearPowerOnTimer()
    wireDevices([])
    if (updatePendiente !== null) GLib.source_remove(updatePendiente)
  })

  const isMac = (str: string) => REGEX_MAC.test(str)
  const hasRealName = (dev: any) => {
    if (dev.alias && !isMac(dev.alias)) return true;
    if (dev.name && !isMac(dev.name)) return true;
    return false;
  }

  const getDeviceIcon = (dev: any) => {
    const name = (dev.name || dev.alias || "").toLowerCase()
    if (name.includes("head") || name.includes("auric") || dev.icon_name?.includes("head")) return "󰋋"
    if (name.includes("speak") || name.includes("altav") || dev.icon_name?.includes("speak")) return "󰓃"
    if (name.includes("phone") || name.includes("móvil") || dev.icon_name?.includes("phone")) return "󰏲"
    if (name.includes("mouse") || name.includes("ratón") || dev.icon_name?.includes("mouse")) return "󰍽"
    if (name.includes("keyboard") || name.includes("teclado") || dev.icon_name?.includes("keyboard")) return "󰌌"
    return "󰂯"
  }

  // Una sola pasada reparte los dispositivos en los tres bloques (antes eran tres `createComputed`
  // que recorrían la lista entera, normalizaban la búsqueda cada uno y evaluaban `hasRealName`
  // dos veces por dispositivo sin vincular). Los tres accessors de abajo cuelgan de ella.
  const bloques = createComputed(() => {
    const query = search().trim().toLowerCase()
    const vinculados: any[] = []
    const disponibles: any[] = []
    const sinNombre: any[] = []
    for (const d of devices() || []) {
      if (!matchesSearch(d, query)) continue
      if (d.paired || d.connected) vinculados.push(d)
      else if (hasRealName(d)) disponibles.push(d)
      else sinNombre.push(d)
    }
    return {
      vinculados: ordenarPorNombre(vinculados, (d) => d.alias || d.name || d.address || "", true),
      disponibles: ordenarPorNombre(disponibles, (d) => d.alias || d.name || ""),
      sinNombre: ordenarPorNombre(sinNombre, (d) => d.address || ""),
    }
  })
  const pairedBinding = bloques((b) => b.vinculados)
  const availableBinding = bloques((b) => b.disponibles)
  const unnamedBinding = bloques((b) => b.sinNombre)

  const renderDevice = (dev: any) => {
    const connectedBinding = createBinding(dev, "connected");
    const aliasBinding = createBinding(dev, "alias");

    return (
      <button
        cssClasses={connectedBinding((c) => {
          const classes = ["qs-wifi-item"];
          if (c) classes.push("active");
          else if (dev.paired) classes.push("known");
          return classes;
        })}
        onClicked={() => cambiarConexionBluetooth(dev.address, !dev.connected).catch(() => {})}
      >
        <box spacing={8}>
          <QsRowLabel
            icon={<label cssClasses={["qs-wifi-icon"]} label={aliasBinding(() => getDeviceIcon(dev))} />}
            title={aliasBinding((a) => {
              if (a && !isMac(a)) return a;
              if (dev.name && !isMac(dev.name)) return dev.name;
              return dev.address || "Desconocido";
            })}
            subtitle={
              <label
                label={connectedBinding((c) => c ? "Conectado" : dev.paired ? "Vinculado" : "Disponible")}
                halign={Gtk.Align.START}
                cssClasses={["qs-wifi-sec"]}
              />
            }
          />
          <label
            label="󰄬"
            cssClasses={["qs-wifi-lock"]}
            halign={Gtk.Align.END}
            visible={connectedBinding}
          />
        </box>
      </button>
    )
  }

  // Al entrar en la vista Bluetooth: refresco inmediato desde la caché + escaneo
  // activo (mismo patrón que WiFi). autoScan() es idempotente y no
  // hace nada si el BT está apagado. Al salir, stopScan() lo suelta (el último en soltarlo lo corta).
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() !== "bluetooth") { stopScan(); clearPowerOnTimer(); wireDevices([]); return }
    // Entrar en la vista es una acción del usuario: levanta la pausa tras un fallo del escaneo.
    rearmarDescubrimiento()
    update()
    autoScan()
  }))

  const searchEntry = new Gtk.Entry()
  searchEntry.set_width_chars(1)
  searchEntry.set_max_width_chars(1)
  searchEntry.set_css_classes(["qs-wifi-search-entry"])
  searchEntry.set_placeholder_text("Buscar dispositivos")
  searchEntry.set_hexpand(true)
  searchEntry.set_text(search())
  searchEntry.connect("changed", () => setSearch(searchEntry.text))

  return (
    <box cssClasses={["qs-bluetooth-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <Gtk.EventControllerKey
        onKeyPressed={(self, keyval, _keycode, state) => btSupported.get()
          ? handleSearchSectionKey(self, searchEntry, keyval, state)
          : false}
      />
      <QsMenuHeader title="Bluetooth" onBack={onBack} titleHexpand={false}>
        <box cssClasses={["qs-wifi-search"]} spacing={0} hexpand valign={Gtk.Align.CENTER} visible={btSupported}>
          {searchEntry}
        </box>
        <button
          cssClasses={["qs-icon-btn"]}
          visible={btSupported}
          onClicked={() => abrirGestorBluetooth().catch(() => {})}
        ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        <button
          cssClasses={escaneandoBt((s) => s ? ["qs-icon-btn", "scanning"] : ["qs-icon-btn"])}
          visible={btSupported}
          sensitive={createComputed(() => btSupported() && btPowered())}
          onClicked={() => rescan()}
        ><label label="󰑐" /></button>
        <Interruptor
          activo={btPowered}
          clasesAdicionales={["qs-header-toggle"]}
          visible={btSupported}
          alAlternar={() => { void fijarEnergiaBluetooth(!bt.isPowered) }}
        />
      </QsMenuHeader>

      <ListaDesplazableQs visible={btSupported}>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={8}>
          {/* Con el adaptador apagado no se lista nada: BlueZ conserva los
              vinculados, pero no se puede conectar a ninguno, y la lista vacía
              decía «No se encontraron dispositivos» como si hubiera buscado. */}
          <box orientation={Gtk.Orientation.VERTICAL} spacing={8} visible={btPowered}>
            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={pairedBinding((arr) => arr.length > 0)}>
              <label cssClasses={["qs-dropdown-header"]} label="VINCULADOS" halign={Gtk.Align.START} />
              <For each={pairedBinding}>
                {renderDevice}
              </For>
            </box>

            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={availableBinding((arr) => arr.length > 0)}>
              <label cssClasses={["qs-dropdown-header"]} label="DISPONIBLES" halign={Gtk.Align.START} />
              <For each={availableBinding}>
                {renderDevice}
              </For>
            </box>

            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={unnamedBinding((arr) => arr.length > 0)}>
              {/* Botón a todo el ancho, con el número de dispositivos y el chevron a la derecha:
                  antes era un texto de 9 px apagado con un chevron pegado, que no parecía pulsable. */}
              <button
                cssClasses={["qs-bt-otros"]}
                onClicked={() => setShowUnnamed(!showUnnamed.get())}
              >
                <box spacing={8}>
                  <label label="Otros dispositivos (MAC)" cssClasses={["qs-bt-otros-titulo"]} hexpand halign={Gtk.Align.START} />
                  <label label={unnamedBinding((arr) => String(arr.length))} cssClasses={["qs-bt-otros-cuenta"]} valign={Gtk.Align.CENTER} />
                  <label label={showUnnamed((s) => s ? "󰅃" : "󰅀")} cssClasses={["qs-bt-otros-chevron"]} />
                </box>
              </button>
              <revealer revealChild={showUnnamed} transitionType={Gtk.RevealerTransitionType.SLIDE_DOWN} transitionDuration={200}>
                <box orientation={Gtk.Orientation.VERTICAL} spacing={3}>
                  <For each={unnamedBinding}>
                    {renderDevice}
                  </For>
                </box>
              </revealer>
            </box>
          </box>

          <AvisoListaQs
            label={createComputed(() => !btPowered()
              ? "El Bluetooth está desactivado"
              : search().trim() ? "Sin resultados" : "No se encontraron dispositivos")}
            visible={createComputed(() => !btPowered() || (
              pairedBinding().length === 0 && availableBinding().length === 0 && unnamedBinding().length === 0
            ))}
          />
        </box>
      </ListaDesplazableQs>

      <box
        cssClasses={["qs-bt-unsupported"]}
        orientation={Gtk.Orientation.VERTICAL}
        spacing={8}
        visible={btSupported((supported) => !supported)}
        valign={Gtk.Align.CENTER}
        vexpand
      >
        <label cssClasses={["qs-bt-unsupported-icon"]} label="󰂲" />
        <label cssClasses={["qs-bt-unsupported-title"]} label="Bluetooth no compatible" />
        <label
          cssClasses={["qs-bt-unsupported-description"]}
          label="Este equipo no tiene ningún adaptador Bluetooth disponible."
          justify={Gtk.Justification.CENTER}
          wrap
        />
      </box>
    </box>
  )
}
