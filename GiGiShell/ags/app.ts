import app from "ags/gtk4/app"
import { Gdk, Gtk } from "ags/gtk4"
import { createRoot, onCleanup } from "ags"
import GLib from "gi://GLib"
import Barra from "./modulos/barra/Barra"
import Lagarto from "./modulos/mascotas/Lagarto"
import MenuEnergia from "./modulos/menu-energia/MenuEnergia"
import VistaEscritorios from "./modulos/vista-escritorios/VistaEscritorios"
import CuentaAtras from "./modulos/cuenta-atras/CuentaAtras"
import OSD, { showOSD } from "./modulos/osd/OSD"
import { showMicOSD } from "./modulos/osd/MicOSD"
import QuickSettings from "./modulos/ajustes-rapidos/QuickSettings"
import NotificationPopup, { abrirVentanaReanudacion, gestionarPopupEntrante } from "./modulos/notificaciones/NotificationPopup"
import { iniciarRecepcionNotificaciones } from "./modulos/notificaciones/procesamiento/recepcion"
import { esPopupDuplicado } from "./modulos/notificaciones/popup/pila"
import { alReanudar } from "./servicios/sistema/reanudacion"
import NotificationPanel from "./modulos/notificaciones/NotificationPanel"
import PanelCalendario from "./modulos/calendario/PanelCalendario"
import SettingsPanel from "./modulos/ajustes/SettingsPanel"
import VentanaGuardian from "./modulos/guardian/VentanaGuardian"
import Orion from "./modulos/orion/Orion"
import { orionEnabled } from "./modulos/ajustes/preferences"
import { startCleanupEngine } from "./modulos/notificaciones/cleanup/cleanupEngine"
import { initAutoDnd } from "./modulos/notificaciones/autoDnd/watcher"
import { initNotifDaemonCheck } from "./modulos/notificaciones/daemon/comprobacion"
import { initTrayApps } from "./modulos/ajustes/trayApps"
import { initGamingState } from "./servicios/energia/gamingState"
import { initCierreRofiJuego } from "./servicios/juegos/cierreRofi"
import { initBrilloAhorro } from "./servicios/energia/brilloAhorro"
import { initRefrescoAhorro } from "./servicios/energia/refrescoAhorro"
import { inicializarCamara } from "./servicios/camara/init.ts"
import { initTlpAuto } from "./servicios/energia/tlpAuto"
import { initTlpPerfil } from "./servicios/energia/tlpPerfil"
import { initInactividadAhorro } from "./servicios/pantalla/inactividadAhorro"
import { inicializarMantenerDespierto } from "./servicios/energia/mantenerDespierto"
import { initGamemode } from "./servicios/energia/gamemode"
import { initSuspensionFalsa } from "./servicios/energia/suspensionFalsa"
import { initPuenteWakeUp } from "./servicios/energia/wakeUpSuspensionFalsa"
import { initOpacidadAhorro } from "./servicios/energia/opacidadAhorro"
import { initOpacidadVentanas } from "./servicios/energia/opacidadVentanas"
import { initFondoShellVar } from "./servicios/apariencia/fondoShellVar"
import { iniciarCierreAjustesAlCambiarEscritorio } from "./servicios/escritorios/cierreAlCambiarEscritorio"
import { inicializarReloj } from "./modulos/calendario/reloj/estadoReloj"
import { iniciarGoogleCalendar } from "./modulos/calendario/google/controlador"
import { inicializarAvisosCalendario } from "./modulos/calendario/avisos"
import { initPlanificadorFondos } from "./servicios/fondos/planificador"
import { initAcentoAdaptativo } from "./servicios/fondos/acento"
import { initPresetsApps } from "./servicios/multimedia/presetsApps"
import { initPresetsDispositivos } from "./servicios/multimedia/presetsDispositivos"
import { initTecladoVirtual } from "./servicios/dispositivos/tecladoVirtual"
import { initGuardian } from "./servicios/seguridad/guardian"
import { brilloDetectado, showBrightnessOSD, calendarVisible, quickSettingsVisible, settingsPanelVisible, solicitudAlternarBar } from "./estado/shell"
import { notifPanelVisible } from "./modulos/notificaciones/store"
import { orionVisible } from "./modulos/orion/state"
import { iniciarCambioSalidaAudio } from "./servicios/multimedia/cambioSalida"
import { iniciarEstadoSistema } from "./servicios/sistema/estadoSistema"
import { initDisplayService } from "./servicios/pantalla/service"
import { iniciarRepintadoCapturas } from "./servicios/escritorios/repintadoCapturas"
import { seguirMonitores } from "./servicios/pantalla/porMonitor"
import { atenderRequest } from "./puentes"
import { iniciarMedicionArranque } from "./modulos/medicion-arranque/MedicionArranque"

/** Aísla el arranque de servicios independientes sin ocultar fallos en consola. */
function protegerInicio<T>(nombre: string, iniciar: () => T): T | undefined {
  try {
    const resultado = iniciar()
    if (resultado && typeof (resultado as { then?: unknown }).then === "function") {
      void Promise.resolve(resultado).catch((e) => console.error(`[app] ${nombre} failed:`, e))
    }
    return resultado
  } catch (e) {
    console.error(`[app] ${nombre} failed:`, e)
    return undefined
  }
}

// El tope de arenas (lo pone hypr/gigishell/autostart.lua) es solo para este proceso, y glibc ya lo
// leyó al arrancar: se quita para que no lo hereden los programas que abra el shell.
GLib.unsetenv("MALLOC_ARENA_MAX")

// La hoja compilada vive en la caché. Se pasa su ruta para que Astal la cargue
// desde disco sin incluirla en el bundle.
const CSS = `${GLib.get_user_cache_dir()}/gigishell/out.css`
if (!GLib.file_test(CSS, GLib.FileTest.EXISTS))
  console.error(`Falta ${CSS}: ejecuta "${GLib.get_user_config_dir()}/ags/scripts/compilar-css.sh"`)

app.start({
  css: CSS,
  requestHandler: atenderRequest,
  main() {
    protegerInicio("iniciarGoogleCalendar", iniciarGoogleCalendar)
    // GTK anima el parpadeo del cursor a la frecuencia del monitor durante el
    // timeout configurado. Orion enfoca su buscador al abrir, así que se desactiva
    // el parpadeo para esta app sin cambiar la preferencia del escritorio.
    protegerInicio("desactivar parpadeo del cursor", () => Gtk.Settings.get_default()?.set_property("gtk-cursor-blink", false))
    // Publica primero el acento adaptativo para que las ventanas nazcan con el
    // color actual del fondo.
    protegerInicio("initAcentoAdaptativo", initAcentoAdaptativo)
    // Debe montarse antes que la barra para medir cuándo el escritorio queda visible.
    protegerInicio("iniciarMedicionArranque", iniciarMedicionArranque)
    // Restauran el estado de la sesión y observan la enumeración inicial del hardware.
    protegerInicio("iniciarCambioSalidaAudio", iniciarCambioSalidaAudio)
    protegerInicio("initDisplayService", initDisplayService)
    protegerInicio("iniciarEstadoSistema", iniciarEstadoSistema)

    // Las ventanas se montan por monitor y se desmontan al desconectarlo.
    const conOrion = orionEnabled.get()
    const montarEnMonitor = (monitor: Gdk.Monitor) => {
      const montar = (
        nombre: string,
        ventana: (m: Gdk.Monitor) => unknown,
        reintentar?: { subscribe: (callback: () => void) => () => void },
      ) => {
        if (!reintentar) {
          try { ventana(monitor) } catch (error) { console.error(`[app] ${nombre} failed:`, error) }
          return
        }
        let montada = false
        let soltarReintento: (() => void) | null = null
        let soltarAmbito: (() => void) | null = null
        let ventanasReintento: ReturnType<typeof app.get_windows> = []

        const intentar = (reintento: boolean) => {
          if (montada) return
          const previas = new Set(app.get_windows())
          let desechar: (() => void) | null = null
          try {
            createRoot((dispose) => { desechar = dispose; ventana(monitor) })
            montada = true
            soltarAmbito = desechar
            if (reintento) ventanasReintento = app.get_windows().filter((w) => !previas.has(w))
            soltarReintento?.()
            soltarReintento = null
          } catch (e) {
            console.error(`[app] ${nombre} failed:`, e)
            try { desechar?.() } catch (error) { console.error(`[app] limpieza de ${nombre}:`, error) }
            for (const w of app.get_windows().filter((w) => !previas.has(w))) {
              try { w.destroy() } catch (error) { console.error(`[app] ventana parcial de ${nombre}:`, error) }
            }
          }
        }
        intentar(false)
        if (!montada && reintentar) {
          soltarReintento = reintentar.subscribe(() => intentar(true))
        }
        onCleanup(() => {
          try { soltarReintento?.() } catch (error) { console.error(`[app] suscripción de ${nombre}:`, error) }
          try { soltarAmbito?.() } catch (error) { console.error(`[app] limpieza de ${nombre}:`, error) }
          for (const w of ventanasReintento) {
            try { w.destroy() } catch (error) { console.error(`[app] ventana de ${nombre}:`, error) }
          }
        })
      }
      montar("Barra", Barra, solicitudAlternarBar)
      // Se monta aunque esté oculta para aplicar el ajuste de visibilidad en caliente.
      montar("Lagarto", Lagarto)
      montar("MenuEnergia", MenuEnergia)
      montar("VistaEscritorios", VistaEscritorios)
      montar("CuentaAtras", CuentaAtras)
      montar("OSD", OSD)
      montar("QuickSettings", QuickSettings, quickSettingsVisible)
      montar("NotificationPopup", NotificationPopup)
      montar("NotificationPanel", NotificationPanel, notifPanelVisible)
      // Si Orion está desactivado, no se crea la ventana ni sus procesos auxiliares.
      if (conOrion) montar("Orion", Orion, orionVisible)
      montar("PanelCalendario", PanelCalendario, calendarVisible)
      montar("SettingsPanel", SettingsPanel, settingsPanelVisible)
    }
    protegerInicio("iniciarRepintadoCapturas", iniciarRepintadoCapturas)
    protegerInicio("iniciarRecepcionNotificaciones", () => iniciarRecepcionNotificaciones(gestionarPopupEntrante, esPopupDuplicado))
    protegerInicio("alReanudar", () => alReanudar(abrirVentanaReanudacion))
    const salidas = { monitores: () => app.get_monitors(), ventanas: () => app.get_windows() }
    const alDia = [
      protegerInicio("seguirMonitores", () => seguirMonitores(salidas, montarEnMonitor)),
      // Protección de archivos aparece solo en el monitor principal.
      protegerInicio("seguirMonitoresGuardian", () => seguirMonitores({ ...salidas, monitores: () => app.get_monitors().slice(0, 1) }, VentanaGuardian)),
    ].filter((sincronizar): sincronizar is () => void => typeof sincronizar === "function")
    protegerInicio("suscripción a cambios de monitor", () => {
      Gdk.Display.get_default()?.get_monitors().connect("items-changed", () => {
        for (const sincronizar of alDia) protegerInicio("sincronizar monitores", sincronizar)
      })
    })
    // Agrupa los OSD iniciales; el brillo DDC puede tardar, así que no lo esperamos
    // más de dos segundos para mostrar los de audio.
    setTimeout(() => {
      const tope = new Promise<void>((resolver) => setTimeout(resolver, 2000))
      void Promise.race([brilloDetectado, tope]).then(() => {
        showBrightnessOSD(true)
        showOSD(true)
        showMicOSD(true)
      }).catch((e) => console.error("[app] OSD de arranque:", e))
    }, 1200)
    // Cierra Ajustes al cambiar de escritorio.
    protegerInicio("iniciarCierreAjustesAlCambiarEscritorio", iniciarCierreAjustesAlCambiarEscritorio)
    // Estado heredado peligroso de un AGS anterior, sin UI donde verlo: no se aplaza. Un Wake up
    // vetaría la suspensión y un registro de GameMode dejaría la CPU en `performance`.
    protegerInicio("inicializarMantenerDespierto", inicializarMantenerDespierto)
    protegerInicio("initGamemode", initGamemode)
    protegerInicio("initSuspensionFalsa", initSuspensionFalsa)
    // Aplican estados visuales desde el primer fotograma.
    protegerInicio("initOpacidadAhorro", initOpacidadAhorro)
    protegerInicio("initOpacidadVentanas", initOpacidadVentanas)
    protegerInicio("initFondoShellVar", initFondoShellVar)

    // Retrasa el trabajo no visual hasta que termine el pintado inicial. Los
    // vigilantes enumeran el estado actual antes de suscribirse; las alarmas y
    // los planificadores calculan vencimientos con el reloj de pared.
    setTimeout(() => {
      protegerInicio("startCleanupEngine", startCleanupEngine)
      protegerInicio("initAutoDnd", initAutoDnd)
      protegerInicio("initTrayApps", initTrayApps)
      protegerInicio("initGamingState", initGamingState)
      protegerInicio("initCierreRofiJuego", initCierreRofiJuego)
      protegerInicio("initNotifDaemonCheck", initNotifDaemonCheck)
      // Alarmas y avisos se comprueban contra el reloj de pared.
      protegerInicio("inicializarReloj", inicializarReloj)
      protegerInicio("inicializarAvisosCalendario", inicializarAvisosCalendario)
      protegerInicio("initPlanificadorFondos", initPlanificadorFondos)
      // Estos servicios leen el estado actual al iniciar y no dependen de eventos
      // ocurridos durante la espera.
      protegerInicio("inicializarCamara", inicializarCamara)
      protegerInicio("initBrilloAhorro", initBrilloAhorro)
      protegerInicio("initRefrescoAhorro", initRefrescoAhorro)
      protegerInicio("initTlpAuto", initTlpAuto)
      protegerInicio("initTlpPerfil", initTlpPerfil)
      protegerInicio("initInactividadAhorro", initInactividadAhorro)
      // Siembran los streams y dispositivos presentes antes de observar cambios.
      protegerInicio("initPresetsApps", initPresetsApps)
      protegerInicio("initPresetsDispositivos", initPresetsDispositivos)
      protegerInicio("initPuenteWakeUp", initPuenteWakeUp)
      protegerInicio("initGuardian", initGuardian)
      protegerInicio("initTecladoVirtual", initTecladoVirtual)
    }, 4000)
  },
})
