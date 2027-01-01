import { Gtk, Gdk } from "ags/gtk4"
import { createState, For, With, createComputed, onCleanup } from "ags"
import GLib from "gi://GLib"
import { puntosAccesoVisibles } from "./listaWifi"
import FichaWifiQs from "./componentes/FichaWifiQs"
import BarrasSenalWifi from "./componentes/BarrasSenalWifi"
import { ssidsGuardados, perfilesEmpresarialesPara } from "../../servicios/red/perfilesWifi"
import Interruptor from "../../componentes/Interruptor"
import { observarIntensidadPuntoWifi, observarPuntosAccesoWifi } from "../../servicios/red/puntosAccesoWifi"
import Pango from "gi://Pango"
import {
  quickSettingsVisible,
  qsView,
  infoSsid,
  setInfoSsid,
} from "../../estado/shell"
import {
  abrirEditorRed,
  abrirPortalCautivo,
  activarPerfilWifi,
  comprobarConectividadRed,
  conectarWifi,
  conectarWifiConContrasena,
  escanearWifi,
  faltaSecretoWifi,
  fijarRadioWifi,
} from "../../servicios/red/accionesWifi"
import { autenticacionWifi, tipoSeguridad } from "../../servicios/red/seguridadWifi"
import { observarEstadoWifi, refrescarEstadoWifi } from "../../servicios/red/estadoWifi"
import TextoAcotadoQs from "./componentes/TextoAcotadoQs"
import QsRowLabel from "./componentes/QsRowLabel"
import ListaDesplazableQs from "./componentes/ListaDesplazableQs"
import AvisoListaQs from "./componentes/AvisoListaQs"
import FilaEthernetQs from "./componentes/FilaEthernetQs"
import { observarEstadoEthernet, refrescarEstadoEthernet, type EstadoEthernet } from "../../servicios/red/estadoEthernet"
import QsMenuHeader from "./componentes/QsMenuHeader"
import { handleSearchSectionKey } from "./tecladoBusqueda"
import { netSpeed } from "./velocidadRedQs"

export default function QsWifiMenu({ onBack }: { onBack: () => void }) {
  const wifi = observarPuntosAccesoWifi()
  const estadoWifi = observarEstadoWifi()
  const [scanning, setScanning] = createState(false)
  const abrirEditorConexiones = () => {
    abrirEditorRed().catch((error) => {
      console.error("No se pudo abrir el editor de conexiones:", error)
    })
  }

  // Las conexiones Ethernet salen de libnm (`servicios/red/estadoEthernet.ts`):
  // `network.wired` de Astal es UN solo dispositivo y no dice si hay más puertos.
  const estadoEthernet = observarEstadoEthernet()
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() === "wifi") refrescarEstadoEthernet()
  }))

  if (!wifi) {
    // Sin Wi-Fi la vista es solo de cable. Con UN puerto Ethernet basta una frase
    // con la red conectada; con varios se listan como píldoras, igual que las redes
    // Wi-Fi, porque una frase no dice cuál de ellos está conectado.
    const variosPuertos = estadoEthernet((e) => e.dispositivos > 1)
    const avisoCable = (e: EstadoEthernet) => {
      if (e.dispositivos === 0) return "Este equipo no tiene red Wi-Fi ni Ethernet"
      if (!e.redHabilitada) return "La red está desactivada"
      if (e.dispositivos === 1 && e.conectadas.length === 1) return `Conectado por Ethernet a ${e.conectadas[0].nombre}`
      return e.dispositivos === 1 ? "El cable Ethernet no está conectado" : "Ninguna conexión Ethernet activa"
    }

    return (
      <box cssClasses={["qs-wifi-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
        <QsMenuHeader title="Ethernet" onBack={onBack}>
          <button
            cssClasses={["qs-icon-btn"]}
            onClicked={abrirEditorConexiones}
          ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        </QsMenuHeader>
        <ListaDesplazableQs>
          <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
            <box orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={variosPuertos}>
              <For each={estadoEthernet((e) => e.redHabilitada ? e.conectadas : [])}>
                {(conexion) => <FilaEthernetQs conexion={conexion} />}
              </For>
            </box>
            <AvisoListaQs
              label={estadoEthernet(avisoCable)}
              visible={estadoEthernet((e) => e.dispositivos <= 1 || !e.redHabilitada || e.conectadas.length === 0)}
            />
          </box>
        </ListaDesplazableQs>
      </box>
    )
  }

  const [apsVar, setApsVar] = createState<any[]>(wifi.listar())
  const [passwordTarget, setPasswordTarget] = createState<string | null>(null)
  const [passwordStr, setPasswordStr] = createState("")
  const [passwordError, setPasswordError] = createState(false)
  const [wifiNotice, setWifiNotice] = createState("")
  const ssidConectado = () => estadoWifi.get().conectada ? estadoWifi.get().ssid : ""
  const [wifiState, setWifiState] = createState({ ssid: ssidConectado(), connecting: null as string | null })
  const [savedSsids, setSavedSsids] = createState<string[]>([])
  const [search, setSearch] = createState("")
  // NetworkManager gestiona una activación por interfaz, pero dos órdenes
  // solapadas desde la lista podían competir y dejar sus callbacks fuera de orden.
  let conexionWifiEnCurso = false
  let revisionIntentoWifi = 0

  // Lectura síncrona del cliente libnm (`servicios/red/perfilesWifi.ts`): no lanza procesos. Solo
  // publica si la lista cambió; un array nuevo con el mismo contenido repintaba todas las filas.
  const updateSaved = () => {
    try {
      const nuevos = ssidsGuardados()
      const actuales = savedSsids.get()
      if (nuevos.length !== actuales.length || nuevos.some((ssid, i) => ssid !== actuales[i])) setSavedSsids(nuevos)
    } catch (error) {
      console.warn("No se pudo leer la lista de redes guardadas:", error)
    }
  }

  // Refresca la lista y los avisos solo mientras la vista esté abierta.
  const inWifiView = () => qsView.get() === "wifi"
  const nuevaOperacionWifi = () => ++revisionIntentoWifi
  const operacionWifiVigente = (revision: number) =>
    revision === revisionIntentoWifi && inWifiView() && quickSettingsVisible.get() && wifi.habilitado.get()
  const avisarSiOperacionVigente = (revision: number, mensaje: string) => {
    if (operacionWifiVigente(revision)) setWifiNotice(mensaje)
  }
  const actualizarPuntosAcceso = () => {
    try {
      setApsVar(wifi.listar())
    } catch (error) {
      console.warn("No se pudo actualizar la lista de redes Wi-Fi:", error)
    }
  }
  const sincronizarWifi = (connecting = wifiState().connecting) => {
    setWifiState({ ssid: ssidConectado(), connecting })
  }
  let comprobacionEnCurso = false
  const comprobarConectividad = () => {
    if (comprobacionEnCurso) return
    comprobacionEnCurso = true
    comprobarConectividadRed()
      .catch(() => { })
      .finally(() => { comprobacionEnCurso = false })
  }

  const conectarPerfilEmpresarial = async (ssid: string, revision: number): Promise<"connected" | "missing" | "ambiguous" | "failed" | "cancelled"> => {
    try {
      const perfiles = perfilesEmpresarialesPara(ssid)
      if (!operacionWifiVigente(revision)) return "cancelled"
      if (perfiles.length !== 1) {
        if (perfiles.length === 0) {
          avisarSiOperacionVigente(revision, `No hay un perfil empresarial configurado para ${ssid}. Ejecuta el instalador de esa red y vuelve a intentarlo.`)
          return "missing"
        }
        avisarSiOperacionVigente(revision, `Hay varios perfiles empresariales para ${ssid}. Revisa las conexiones guardadas en NetworkManager.`)
        return "ambiguous"
      }
      await activarPerfilWifi(perfiles[0])
      avisarSiOperacionVigente(revision, "")
      updateSaved()
      comprobarConectividad()
      return "connected"
    } catch (error) {
      console.error("WiFi Enterprise Connect Error:", error)
      avisarSiOperacionVigente(revision, `No se pudo consultar o activar el perfil empresarial de ${ssid}. Revisa la configuración, las credenciales y los certificados en NetworkManager.`)
      return "failed"
    }
  }

  wifi.alCambiarPuntos(() => { if (inWifiView()) actualizarPuntosAcceso() })
  let conectadaAnterior = estadoWifi.get().conectada
  onCleanup(estadoWifi.subscribe(() => {
    const conectada = estadoWifi.get().conectada
    const antes = conectadaAnterior
    conectadaAnterior = conectada
    if (!inWifiView()) return
    if (wifiState.get().ssid !== ssidConectado()) sincronizarWifi()
    if (conectada && !antes) comprobarConectividad()
  }))
  wifi.alCambiarRadio(() => {
    if (!inWifiView()) return
    sincronizarWifi(wifi.habilitado.get() ? wifiState().connecting : null)
    if (!wifi.habilitado.get()) {
      nuevaOperacionWifi()
      setPasswordTarget(null)
      setPasswordStr("")
      setPasswordError(false)
      setWifiNotice("")
    }
  })
  wifi.alCambiarConectividad(() => {
    if (!inWifiView()) return
    sincronizarWifi()
    updateSaved()
  })

  // NM rechaza rescans muy seguidos (~10s). El escaneo automático al abrir la vista
  // respeta ese margen; el botón manual fuerza el intento.
  let lastScan = 0
  const rescan = (force = false) => {
    if (scanning.get()) return
    if (!wifi.habilitado.get()) return
    const now = Date.now()
    if (!force && now - lastScan < 10000) {
      actualizarPuntosAcceso()
      updateSaved()
      return
    }
    lastScan = now
    setScanning(true)
    escanearWifi().catch((error) => {
      console.error("WiFi Rescan Error:", error)
    }).finally(() => {
      setTimeout(() => setScanning(false), 2000)
      updateSaved()
      actualizarPuntosAcceso()
    })
  }

  // Al entrar se muestran los datos en caché mientras se pide un escaneo.
  onCleanup(qsView.subscribe(() => {
    if (qsView.get() !== "wifi") {
      nuevaOperacionWifi()
      // Al salir de la vista se descarta el intento de contraseña a medias: el
      // menú no se desmonta (solo se oculta con `visible`), así que sin esto el
      // formulario seguía ahí al volver a entrar.
      setPasswordTarget(null)
      setPasswordStr("")
      setPasswordError(false)
      setWifiNotice("")
      return
    }
    actualizarPuntosAcceso()
    refrescarEstadoWifi()
    sincronizarWifi()
    updateSaved()
    // Con la radio apagada no tiene sentido escanear ni sondear conectividad:
    // ambos nmcli fallarían/serían inútiles. La lista de guardadas (updateSaved)
    // sí se muestra para poder reconectar al reactivar el WiFi.
    if (wifi.habilitado.get()) {
      rescan()
      // Fuerza a NM a re-evaluar la conectividad ahora (en vez de esperar su chequeo
      // periódico de ~5 min). Así, si el usuario acaba de iniciar sesión en el portal,
      // el estado portal→full se limpia al instante tanto aquí como en el glifo del bar.
      comprobarConectividad()
    }
  }))
  onCleanup(quickSettingsVisible.subscribe(() => {
    if (quickSettingsVisible.get()) return
    nuevaOperacionWifi()
    setPasswordTarget(null)
    setPasswordStr("")
    setPasswordError(false)
    setWifiNotice("")
  }))

  const wifiEnabled = wifi.habilitado
  const searchEntry = new Gtk.Entry()
  searchEntry.set_width_chars(1)
  searchEntry.set_max_width_chars(1)
  searchEntry.set_css_classes(["qs-wifi-search-entry"])
  searchEntry.set_placeholder_text("Buscar redes")
  searchEntry.set_hexpand(true)
  searchEntry.set_text(search())
  searchEntry.connect("changed", () => setSearch(searchEntry.text))

  // El formulario de contraseña vive FIJO entre la cabecera y la lista, NO dentro
  // del <For>. Metido en la lista, cada refresco de APs (el rescan manual, pero
  // sobre todo los notify::access-points que NM emite solo al fluctuar la señal)
  // reconstruía el Gtk.Entry: al re-pedir el foco por código GTK selecciona todo
  // el texto (gtk-entry-select-on-focus), y el reordenado de la lista además lo
  // desplazaba de sitio. Fijo y construido una sola vez —solo se rehace si cambia
  // `passwordTarget`, nunca al teclear— el campo queda quieto y sin reselección.
  const connectWithPassword = () => {
    const ssid = passwordTarget()
    if (!ssid || !wifi.habilitado.get() || conexionWifiEnCurso) return
    const pass = passwordStr()
    if (!pass) return
    const revision = nuevaOperacionWifi()
    conexionWifiEnCurso = true
    setWifiState({ ...wifiState(), connecting: ssid })
    setPasswordTarget(null)
    setPasswordError(false)
    const intento = conectarWifiConContrasena(ssid, pass)
    setPasswordStr("")
    intento
      .then(() => {
        updateSaved()
        comprobarConectividad()
      })
      .catch(e => {
        console.error("WiFi Connect Error:", e)
        if (operacionWifiVigente(revision)) {
          setPasswordError(true)
          setPasswordTarget(ssid)
        }
      })
      .finally(() => {
        conexionWifiEnCurso = false
        sincronizarWifi(null)
      })
  }

  const cerrarPassword = () => {
    setPasswordTarget(null)
    setPasswordStr("")
    setPasswordError(false)
  }

  const formularioPassword = (target: string) => (
    <box orientation={Gtk.Orientation.VERTICAL} cssClasses={["qs-wifi-item", "password-prompt"]} spacing={6}>
      <label
        label={passwordError((err) => err
          ? `No se pudo conectar a ${target}. Comprueba la contraseña, la señal o la configuración e inténtalo de nuevo.`
          : `Contraseña para ${target}`)}
        halign={Gtk.Align.FILL}
        wrap
        wrapMode={Pango.WrapMode.WORD_CHAR}
        maxWidthChars={1}
        hexpand
        xalign={0}
        cssClasses={passwordError((err) => err
          ? ["qs-wifi-password-label", "error"]
          : ["qs-wifi-password-label"])}
      />
      <box spacing={6}>
        <Gtk.Entry
          $={(self: Gtk.Entry) => {
            // grab_focus() en el `$` es prematuro: el widget todavía no está
            // insertado, así que no toma el foco. Se pide en un idle, ya montado.
            // set_position(-1) deshace la selección total que GTK hace al enfocar
            // por código, dejando el cursor al final.
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
              if (self.get_root()) {
                self.grab_focus()
                self.set_position(-1)
              }
              return GLib.SOURCE_REMOVE
            })
          }}
          placeholderText="Escribe y presiona Enter"
          visibility={false}
          widthChars={1}
          maxWidthChars={1}
          hexpand
          text={passwordStr.get()}
          onChanged={(self) => setPasswordStr(self.text)}
          onActivate={connectWithPassword}
        />
        <button cssClasses={["qs-icon-btn"]} onClicked={connectWithPassword}>
          <label label="󰄬" />
        </button>
        <button cssClasses={["qs-icon-btn"]} onClicked={cerrarPassword}>
          <label label="󰅖" />
        </button>
      </box>
    </box>
  )

  return (
    <box cssClasses={["qs-wifi-menu"]} orientation={Gtk.Orientation.VERTICAL} spacing={8}>
      <Gtk.EventControllerKey
        onKeyPressed={(self, keyval, _keycode, state) => {
          // Con el formulario de contraseña abierto, las pulsaciones van a ese
          // campo, no al buscador de redes (si no, escribir la contraseña
          // filtraba la lista y el foco saltaba al buscador).
          if (passwordTarget()) return false
          return handleSearchSectionKey(self, searchEntry, keyval, state)
        }}
      />
      <QsMenuHeader title="Wi-Fi" onBack={onBack} titleHexpand={false}>
        <box cssClasses={["qs-wifi-search"]} spacing={0} hexpand valign={Gtk.Align.CENTER}>
          {searchEntry}
        </box>
        <button
          cssClasses={["qs-icon-btn"]}
          onClicked={abrirEditorConexiones}
        ><label cssClasses={["qs-glifo-ajustes"]} label="󰒓" /></button>
        <button
          cssClasses={scanning((s) => s ? ["qs-icon-btn", "scanning"] : ["qs-icon-btn"])}
          onClicked={() => rescan(true)}
        ><label label="󰑐" /></button>
        <Interruptor
          activo={wifiEnabled}
          alAlternar={() => fijarRadioWifi(!wifi.habilitado.get())
            .catch((error) => console.error("WiFi Radio Error:", error))}
        />
      </QsMenuHeader>

      {/* La <box> NO es decorativa: un <With> cuyo valor cambia DESPUÉS de construirse
          añade su hijo con `append`, o sea AL FINAL del contenedor. Colgado a pelo de
          `qs-wifi-menu`, el formulario acababa debajo de la lista en vez de aquí.
          Dentro de su propia caja es el único hijo y el final es su sitio. El caso
          cerrado devuelve `<box />` y no `false` (ver la sección de `<With>` en
          ags/modulos/ajustes/CLAUDE.md: sin hijo, el scope anterior no se dispone). */}
      <box orientation={Gtk.Orientation.VERTICAL} visible={passwordTarget((t) => !!t)}>
        <With value={passwordTarget}>
          {(target: string | null) => target ? formularioPassword(target) : <box />}
        </With>
      </box>
      <label
        label={wifiNotice}
        visible={wifiNotice((notice) => !!notice)}
        wrap
        wrapMode={Pango.WrapMode.WORD_CHAR}
        maxWidthChars={1}
        hexpand
        halign={Gtk.Align.FILL}
        xalign={0}
        cssClasses={["qs-wifi-password-label", "error"]}
      />

      <ListaDesplazableQs>
        <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
          <Gtk.GestureClick onPressed={() => setInfoSsid(null)} />
          {/* Ethernet conectado va ARRIBA, antes de la Wi-Fi conectada: es la ruta
              por cable y la que NM prefiere cuando hay las dos. */}
          <For each={createComputed(() => {
            const consulta = search().trim().toLowerCase()
            const e = estadoEthernet()
            return e.redHabilitada
              ? e.conectadas.filter((c) => !consulta || c.nombre.toLowerCase().includes(consulta))
              : []
          })}>
            {(conexion) => <FilaEthernetQs conexion={conexion} />}
          </For>
          <AvisoListaQs label="El Wi-Fi está desactivado" visible={wifiEnabled((activo) => !activo)} />
          <For each={() => wifiEnabled()
            ? puntosAccesoVisibles(apsVar(), wifiState.get().ssid, wifi.activo(), search())
            : []}>
            {(ap: any) => {
              const isSecure = ap.flags > 0 || ap.wpaFlags > 0 || ap.rsnFlags > 0

              const secType = tipoSeguridad(ap.flags, ap.wpaFlags, ap.rsnFlags)

              // Barras de señal REACTIVAS. Antes eran `each={() => …ap.strength}`:
              // una función suelta no es un accessor, `For` la evalúa una vez y
              // `ap.strength` (propiedad GObject) no se rastrea, así que la fila
              // conservaba la intensidad del momento en que se creó —0 barras si
              // nació con el AP recién visto— aunque la red siguiera conectada.
              // La fila conectada lee la MISMA fuente que el tile
              // (`estadoWifi`, libnm directo); el resto, su propio AP.
              const intensidadFila = createComputed(
                [wifiState, estadoWifi, observarIntensidadPuntoWifi(ap)],
                (s, estado, intensidad) => s.ssid === ap.ssid && estado.conectada ? estado.intensidad : (intensidad ?? 0),
              )

              // Conectando / velocidad / portal / «WPA2 · Guardada». Depende de `wifiState` (conexión y
              // lista de guardadas) y de `netSpeed`: leer uno con `.get()` dejaba la fila vieja hasta
              // que el otro emitiera.
              const subtituloFila = createComputed([wifiState, netSpeed, savedSsids], (s, ns, guardadas) => {
                if (s.connecting === ap.ssid) return "Conectando..."
                if (s.ssid === ap.ssid) {
                  if (wifi.hayPortal()) return "󰀦 Autenticación necesaria"
                  return `󰇚${ns.down} 󰕒${ns.up}`
                }
                return isSecure && guardadas.includes(ap.ssid) ? `${secType} · Guardada` : secType
              })

              const alternarFicha = () => setInfoSsid(infoSsid() === ap.ssid ? null : ap.ssid)

              return (
                <box orientation={Gtk.Orientation.VERTICAL} spacing={0}>
                  <button
                    hexpand
                    cssClasses={createComputed([wifiState, infoSsid, savedSsids], (s, fichaAbierta, guardadas) => {
                    const active = s.ssid === ap.ssid
                    const isPortal = active && wifi.hayPortal()
                    const isKnown = !active && guardadas.includes(ap.ssid) && isSecure
                    // `abierta`: con la ficha desplegada debajo, la fila pierde las esquinas de abajo para fundirse con ella.
                    return ["qs-wifi-item", active ? "active" : "", isPortal ? "portal" : "", isKnown ? "known" : "", fichaAbierta === ap.ssid ? "abierta" : ""].filter(Boolean)
                  })}
                  onClicked={() => {
                    if (wifiState().ssid === ap.ssid) {
                      if (wifi.hayPortal()) {
                        abrirPortalCautivo()
                          .catch((error) => console.error("No se pudo abrir la página de estado de red:", error))
                      }
                      return
                    }
                    if (!wifi.habilitado.get() || conexionWifiEnCurso) return
                    const revision = nuevaOperacionWifi()
                    conexionWifiEnCurso = true
                    setWifiNotice("")
                    setPasswordTarget(null)
                    setPasswordStr("")
                    setPasswordError(false)
                    setWifiState({ ...wifiState(), connecting: ap.ssid })
                    const { admiteEap, admiteCredencial } = autenticacionWifi(ap.flags, ap.wpaFlags, ap.rsnFlags)
                    let usoRutaPersonal = !admiteEap
                    const intento = admiteEap
                      ? conectarPerfilEmpresarial(ap.ssid, revision).then(async (resultado) => {
                        // Solo se usa autenticación personal si no existe perfil
                        // EAP. Un perfil empresarial existente conserva prioridad.
                        if (admiteCredencial && resultado === "missing") {
                          if (!operacionWifiVigente(revision)) return
                          usoRutaPersonal = true
                          setWifiNotice("")
                          await conectarWifi(ap.ssid)
                          comprobarConectividad()
                        }
                      })
                      : conectarWifi(ap.ssid)
                    intento
                      .then(() => {
                        if (!admiteEap) comprobarConectividad()
                      })
                      .catch(e => {
                        if (faltaSecretoWifi(e)) {
                          console.warn("Wi-Fi requiere una contraseña; se mostrará el formulario.")
                        } else {
                          console.error("WiFi Connect Error:", e)
                        }
                        if (operacionWifiVigente(revision) && admiteCredencial && usoRutaPersonal) {
                          setPasswordStr("")
                          setPasswordError(false)
                          setPasswordTarget(ap.ssid)
                        }
                      })
                      .finally(() => {
                        conexionWifiEnCurso = false
                        sincronizarWifi(null)
                      })
                  }}
                >
                  <Gtk.GestureClick
                    button={Gdk.BUTTON_SECONDARY}
                    onPressed={alternarFicha}
                  />
                  <box spacing={8}>
                    <QsRowLabel
                      icon={
                        <BarrasSenalWifi cssClasses={["qs-wifi-icon", "qs-wifi-signal"]} intensidad={intensidadFila} />
                      }
                      title={ap.ssid}
                      subtitle={
                        <TextoAcotadoQs label={subtituloFila} cssClasses={["qs-wifi-sec"]} />
                      }
                    />
                    <label
                      halign={Gtk.Align.END}
                      label={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        if (active && wifi.hayPortal()) return "󰅍"
                        if (isSecure && !active) return "󰌾"
                        return ""
                      })}
                      cssClasses={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        if (active && wifi.hayPortal()) return ["qs-wifi-portal-icon"]
                        if (isSecure && !active) return ["qs-wifi-lock"]
                        return []
                      })}
                      visible={wifiState((s) => {
                        const active = s.ssid === ap.ssid
                        return (active && wifi.hayPortal()) || (isSecure && !active)
                      })}
                    />
                  </box>
                </button>
                <revealer
                  revealChild={infoSsid((s) => s === ap.ssid)}
                  transitionType={Gtk.RevealerTransitionType.SLIDE_DOWN}
                  transitionDuration={200}
                >
                  <FichaWifiQs ap={ap} seguridad={secType} />
                </revealer>
              </box>
            )
            }}
          </For>
        </box>
      </ListaDesplazableQs>
    </box>
  )
}
