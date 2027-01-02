import app from "ags/gtk4/app"
import { Gdk, Gtk } from "ags/gtk4"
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
import { brilloDetectado, showBrightnessOSD } from "./estado/shell"
import { iniciarCambioSalidaAudio } from "./servicios/multimedia/cambioSalida"
import { iniciarEstadoSistema } from "./servicios/sistema/estadoSistema"
import { initDisplayService } from "./servicios/pantalla/service"
import { iniciarRepintadoCapturas } from "./servicios/escritorios/repintadoCapturas"
import { seguirMonitores } from "./servicios/pantalla/porMonitor"
import { atenderRequest } from "./puentes"
import { iniciarMedicionArranque } from "./modulos/medicion-arranque/MedicionArranque"

// El tope de arenas de malloc es solo para este proceso (glibc ya lo leyó al arrancar): que no lo
// hereden los programas que abra el shell. Se pone en hypr/gigishell/autostart.lua.
GLib.unsetenv("MALLOC_ARENA_MAX")

// La hoja compilada vive en la caché, no en el repo: la genera
// scripts/compilar-css.sh antes de cada `ags run`. Se pasa la RUTA, no un
// import (que la metería en el bundle y exigiría tenerla junto a las fuentes);
// apply_css de Astal la carga con load_from_path si el fichero existe.
const CSS = `${GLib.get_user_cache_dir()}/gigishell/out.css`
if (!GLib.file_test(CSS, GLib.FileTest.EXISTS))
  console.error(`Falta ${CSS}: ejecuta "${GLib.get_user_config_dir()}/ags/scripts/compilar-css.sh"`)

app.start({
  css: CSS,
  requestHandler: atenderRequest,
  main() {
    iniciarGoogleCalendar()
    // Cursor de texto FIJO en todo el shell. En GTK4 el parpadeo es un fundido
    // animado con el reloj de frames: mientras parpadea, la ventana se redibuja a
    // la frecuencia del monitor, y dura `cursor-blink-timeout` (10 s) tras enfocar
    // un campo. El buscador de Orion se enfoca solo al abrir, así que cada
    // apertura costaba 10 s a ~250 despertares/s (medido a 240 Hz; sin parpadeo,
    // un segundo de pico y luego ~5/s). Asignar la propiedad aquí la fija para
    // esta app (fuente APPLICATION), sin tocar la preferencia del escritorio.
    try { Gtk.Settings.get_default()?.set_property("gtk-cursor-blink", false) } catch (_) {}
    // Acento adaptativo ANTES de construir ventanas: con la caché en caliente (lo
    // normal) acertar cuesta un `stat` y un JSON, así que las ventanas nacen ya
    // teñidas. Con la caché en frío el extractor se lanza en cuanto se sabe el
    // fondo, fuera del hilo de GTK (ver `acento.ts`).
    try { initAcentoAdaptativo() } catch (e) { console.error("[app] initAcentoAdaptativo failed:", e) }
    // Medición de la espera del fondo al arrancar (Ajustes > Wallpapers): solo construye algo si
    // está pendiente, y va antes que la barra porque mide cuándo el usuario ve la pantalla.
    try { iniciarMedicionArranque() } catch (e) { console.error("[app] iniciarMedicionArranque failed:", e) }
    // Restauran el estado de la sesión y observan la enumeración inicial del hardware.
    iniciarCambioSalidaAudio()
    try { initDisplayService() } catch (e) { console.error("[app] initDisplayService:", e) }
    iniciarEstadoSistema()

    // Todo lo que hay una vez por pantalla: se monta en las que hay ahora y en las que se
    // conecten después, y se desmonta con ellas.
    const conOrion = orionEnabled.get()
    const montarEnMonitor = (monitor: Gdk.Monitor) => {
      const montar = (nombre: string, ventana: (m: Gdk.Monitor) => unknown) => {
        try { ventana(monitor) } catch (e) { console.error(`[app] ${nombre} failed:`, e) }
      }
      montar("Barra", Barra)
      // Mascota puramente cosmética: se monta siempre (ventana barata, oculta por
      // `visible`) para que el toggle de Ajustes se aplique en caliente, igual
      // que spotifyBarEnabled. El try/catch la aísla de las demás ventanas por
      // si el sprite no carga en una máquina nueva.
      montar("Lagarto", Lagarto)
      montar("MenuEnergia", MenuEnergia)
      montar("VistaEscritorios", VistaEscritorios)
      montar("CuentaAtras", CuentaAtras)
      montar("OSD", OSD)
      montar("QuickSettings", QuickSettings)
      montar("NotificationPopup", NotificationPopup)
      montar("NotificationPanel", NotificationPanel)
      // La construcción debe ocurrir dentro de un ámbito reactivo. Si está desactivado no
      // se crea la ventana, por lo que tampoco puede arrancar el polling ni ningún proceso
      // auxiliar de Orion.
      if (conOrion) montar("Orion", Orion)
      montar("PanelCalendario", PanelCalendario)
      montar("SettingsPanel", SettingsPanel)
    }
    iniciarRepintadoCapturas()
    try {
      iniciarRecepcionNotificaciones(gestionarPopupEntrante, esPopupDuplicado)
      alReanudar(abrirVentanaReanudacion)
    } catch (e) {
      console.error("[app] iniciarRecepcionNotificaciones:", e)
    }
    const salidas = { monitores: () => app.get_monitors(), ventanas: () => app.get_windows() }
    const alDia = [
      seguirMonitores(salidas, montarEnMonitor),
      // Protección de archivos: solo en el monitor principal (una pregunta por
      // pantalla sería contestable dos veces). Oculta mientras no haya tarjetas.
      seguirMonitores({ ...salidas, monitores: () => app.get_monitors().slice(0, 1) }, VentanaGuardian),
    ]
    Gdk.Display.get_default()?.get_monitors().connect("items-changed", () => {
      for (const sincronizar of alDia) sincronizar()
    })
    // Resumen inicial simultáneo: cada tarjeta aplica su propia condición (el
    // volumen y el micrófono se omiten si arrancan silenciados o a cero, y el brillo
    // si ya está al máximo), pero las que procedan aparecen juntas. Por eso se espera al sondeo
    // DDC del brillo, con tope: un bus mudo no puede retener los de audio.
    setTimeout(() => {
      const tope = new Promise<void>((resolver) => setTimeout(resolver, 2000))
      void Promise.race([brilloDetectado, tope]).then(() => {
        showBrightnessOSD(true)
        showOSD(true)
        showMicOSD(true)
      }).catch((e) => console.error("[app] OSD de arranque:", e))
    }, 1200)
    // Las dos ventanas de ajustes tapan la pantalla entera y no viven en ningún
    // escritorio: se cierran al cambiar de workspace. Va a t=0 (una conexión de
    // señal, coste nulo) para que no queden abiertas si el cambio ocurre pronto.
    iniciarCierreAjustesAlCambiarEscritorio()
    // Deja el Wake up apagado: es por sesión, y un wakeup.json heredado seguiría
    // vetando la suspensión sin que ninguna UI lo enseñe. NO se aparta con los
    // demás (abajo): su único trabajo es limpiar estado heredado peligroso, y es
    // un borrado de fichero — retrasar justo eso no tiene sentido.
    inicializarMantenerDespierto()
    // Misma razón, mismo sitio: un registro de GameMode huérfano de un AGS muerto
    // dejaría el gobernador de CPU en `performance` sin UI donde apagarlo. Es un
    // `pkill` acotado a nuestro argv0, así que tampoco tiene sentido apartarlo.
    initGamemode()
    // Y por tercera vez la misma razón: un `suspension-falsa.json` heredado de un AGS
    // muerto lleva un pid que el kernel pudo reciclar, y con el pid vivo la guarda de
    // `blocked()` da el veto por bueno — el equipo dejaría de suspenderse para siempre sin
    // que nada lo diga. Además descongela las apps que aquel AGS dejara congeladas.
    initSuspensionFalsa()
    // Quita la transparencia de los paneles si el ahorro ya está activo al arrancar.
    // A t=0 y no con los init* de abajo porque SE VE: apartarlo cuatro segundos serían
    // cuatro segundos de paneles translúcidos que luego cambian solos a la vista. Es un
    // CssProvider y una suscripción, así que no compite con nada.
    initOpacidadAhorro()
    // Su gemelo para las ventanas del compositor. Mismo t=0 y por lo mismo, y encima
    // aquí es gratis: la primera pasada solo lanza el `hyprctl` si lo que quiere no es
    // ya lo que el config aplicó al cargarse (lo compara contra el fichero en disco).
    initOpacidadVentanas()
    // Publica `--bg-shell` para que los tooltips y los menús emergentes sigan
    // "Color de fondo global" igual que la barra. A t=0 y no con los init* de
    // abajo porque el fondo del shell se ve desde el primer fotograma.
    initFondoShellVar()

    // ── Trabajo de fondo, apartado del pintado inicial ────────────────────────
    // Nada de esto se ve: son vigilantes y un barrido de limpieza. Corriendo aquí
    // competían con la construcción de las ventanas (una por monitor) justo cuando
    // el escritorio se está pintando, y alguno no es gratis — initAutoDnd e
    // initGamingState consultan `isGameClient`, que puede acabar parseando los ~161
    // .desktop del sistema (Gio.AppInfo.get_all) para decidir si una ventana es un
    // juego. Es el mismo gesto que el resumen de OSD de arriba.
    //
    // Apartarlos es seguro porque NINGUNO depende de eventos ocurridos mientras
    // esperan: initTrayApps e initGamingState SIEMBRAN de lo que haya vivo al
    // arrancar (`tray.get_items()` / `hypr.get_clients()`) antes de suscribirse, así
    // que a los 4 s ven un superconjunto de lo que verían ahora; initAutoDnd adopta
    // el estado del DND al empezar; e initNotifDaemonCheck va suscrito a
    // NameOwnerChanged (y de hecho gana fiabilidad: a los pocos ms del arranque el
    // dueño del nombre de notificaciones aún se está resolviendo).
    //
    // Sobre initGamingState: escribe runtime-state.json para que bash lo lea. Su
    // estado lo consumen las pausas de descargas y mantenimiento (bash/eventd), que
    // no empiezan sus sondeos hasta más tarde — el flag lleva ahí mucho antes.
    setTimeout(() => {
      startCleanupEngine()
      initAutoDnd()
      initTrayApps()
      initGamingState()
      initCierreRofiJuego()
      // La recepción ya creó el AstalNotifd que reclama el nombre.
      initNotifDaemonCheck()
      // Engancha las alarmas al tic global del minuto. Va aquí y no a t=0 porque NO siembra de
      // eventos: lee la lista del disco, que no cambia mientras espera, y las alarmas puntuales
      // vencidas ya se desactivaron al cargar el módulo. Cuatro segundos de margen no pueden
      // hacer que se pierda un vencimiento: se revisa contra el reloj de pared.
      inicializarReloj()
      // Mismo criterio para los recordatorios de eventos del calendario: se arman contra el reloj de
      // pared, y lo vencido con AGS apagado no se repite al arrancar (ver `calendario/avisos.ts`).
      inicializarAvisosCalendario()
      // Mismo criterio: el fondo del arranque ya lo puso `wallpaper.sh` desde el
      // autostart de Hyprland, y este solo vigila el próximo cambio de franja
      // contra el reloj de pared — cuatro segundos no pueden perderle ninguno.
      initPlanificadorFondos()
      // Las tres medidas de ahorro que actúan sobre el SISTEMA (brillo del panel, perfil
      // de TLP y tiempos de hypridle). Van aquí por el mismo criterio: siembran del
      // ESTADO —`powerSaveActive` ya está resuelto y sus apuntes están en disco—, no de
      // eventos ocurridos mientras esperan, así que cuatro segundos no les pierden nada.
      // Su primera pasada es además la recuperación de un apunte huérfano que pudiera
      // haber dejado un AGS muerto con el ahorro puesto (brillo bajo, tiempos cortos).
      // Cámaras: enumeración por udev y reposición de los controles guardados.
      // Mismo criterio que los anteriores — siembra de lo VIVO (le pregunta a udev
      // qué hay), no de eventos ocurridos mientras espera, así que a los 4 s ve un
      // superconjunto de lo que habría visto a t=0. Sin cámara enchufada no deja
      // absolutamente nada corriendo.
      inicializarCamara()
      initBrilloAhorro()
      initRefrescoAhorro()
      initTlpAuto()
      initTlpPerfil()
      initInactividadAhorro()
      // Vigilante del volumen por aplicación. Aplica los presets de `audioPresets.json`
      // a los streams que aparecen, que hasta ahora SOLO ocurría con el submenú
      // "Aplicaciones" de Quick Settings abierto: una app lanzada con el panel cerrado
      // sonaba al volumen que ella quisiera. Mismo criterio de apartado que el resto —
      // su barrido inicial atiende a lo que ya estuviera sonando, así que cuatro
      // segundos no le pierden ningún stream, solo lo atienden un poco más tarde.
      initPresetsApps()
      // Y el mismo vigilante para el volumen POR DISPOSITIVO. Restaura el preset del
      // aparato al APARECER (no al mirar la lista, que es lo que hacía Quick Settings) y
      // —lo que faltaba— lo mantiene al día con el volumen real, de modo que no pueda
      // quedar rancio y pisar el volumen vivo. Ver la cabecera de su módulo: ese pisotón
      // acababa en `system_state.json` y de ahí en el arranque siguiente.
      initPresetsDispositivos()
      // El puente «Wake up + al vencer la inactividad, entrar en suspensión falsa». Aquí y
      // no a t=0 porque no limpia nada peligroso: solo pone un Gio.FileMonitor sobre el
      // aviso que deja idle-action.sh al vetar, y los avisos que pudieran caer en estos
      // cuatro segundos son de la sesión anterior y los descarta su ventana de validez.
      initPuenteWakeUp()
      // Cliente del daemon de protección de archivos. Siembra del ESTADO (pregunta a
      // systemd si el servicio está activo), no de eventos: lo que el daemon deniegue
      // en estos cuatro segundos le llega después como resumen. Con el servicio
      // apagado —lo normal— no deja nada corriendo.
      initGuardian()
      // Teclado en pantalla: siembra de la preferencia guardada; apagado no lanza nada.
      initTecladoVirtual()
    }, 4000)
  },
})
