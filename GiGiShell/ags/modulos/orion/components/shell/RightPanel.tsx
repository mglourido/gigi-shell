// Panel contextual de la derecha: acciones sobre la app seleccionada (abrir,
// abrir como root, mostrar ubicación, editar config, fijar en Inicio,
// desinstalar) o sobre un fichero encontrado por extensión (abrir, mostrar
// ubicación y, si es un ejecutable suelto, abrir como root). Sustituye la reserva
// `.orion-balance` derecha cuando está visible — ver el comentario de
// `panelInner` en `Orion.tsx` para el porqué de esa reserva simétrica.

import { onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import { execAsync } from "ags/process"
import GLib from "gi://GLib"
import {
  rightPanelApp, rightPanelVisible, hidePanel, hideRightPanel, orionVisible,
  suspenderPanel, reanudarPanel, descartarSuspension,
  type AppContextItem,
} from "../../state"
import { addFavorite, removeFavorite, isFavorite, favorites } from "../../data/favorites"
import { rutasDeConfig } from "../../data/appResolver"
import { olvidarApp } from "../../data/historial"
import { invalidarCatalogoApps } from "../../../../servicios/aplicaciones/invalidacionCatalogo"
import { desinstalarApp } from "../../data/uninstall"
import {
  lanzarComoRoot, comandoDe, execDeApp, mostrarUbicacionFicha, ubicacionDeApp, seEjecuta,
} from "../../data/ejecutables"
import { carpetaCorta, extensionDe } from "../../data/ejecutables.modelo"
import { abrirEnExplorador, entrarEnCarpeta, permisosDe } from "../../data/rutas"
import { renombrarDesdeOrion, borrarDesdeOrion } from "./accionesRuta"
import { crearIconoApp } from "../shared/tarjetaApp"
import {
  enfocarVentana, traerVentanaAqui, alternarPantallaCompletaVentana,
  alternarMaximizarVentana, cerrarVentana, modoPantallaCompleta,
} from "../../../../servicios/ventanas/acciones"
import { vaciarCaja } from "../shared/gtkUtils"
import type {
  ElementoNavegacionBusqueda,
  NavegacionBusqueda,
} from "../shared/NavegacionBusqueda"
import { prioridadNormal } from "../../../../utilidades/prioridadNormal"

interface PropiedadesPanelDerecho {
  navegacion: NavegacionBusqueda
}

// ".PDF", o "BINARIO" / "SIN EXTENSIÓN" para lo que no tiene: con el bit de
// ejecución es un programa, sin él un fichero cualquiera (un README).
function tipoDeFichero(ruta: string): string {
  const ext = extensionDe(ruta)
  if (ext) return `.${ext.toUpperCase()}`
  return GLib.file_test(ruta, GLib.FileTest.IS_EXECUTABLE) ? "BINARIO" : "SIN EXTENSIÓN"
}

function guessConfigPath(execName: string, appId: string): string | null {
  return rutasDeConfig(execName, appId, GLib.get_home_dir()).find(p => GLib.file_test(p, GLib.FileTest.EXISTS)) ?? null
}

export default function RightPanel({ navegacion }: PropiedadesPanelDerecho) {
  const inner = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["rp-inner"] })
  let accionesActuales: ElementoNavegacionBusqueda[] = []

  function sincronizarAcciones(): void {
    navegacion.establecerAcciones(rightPanelVisible.get() ? accionesActuales : [])
  }

  function crearAccion(
    icono: string,
    etiqueta: string,
    alActivar: () => void,
    clasesExtra: string[] = [],
  ): { boton: Gtk.Button; navegable: ElementoNavegacionBusqueda } {
    const boton = new Gtk.Button({ cssClasses: ["rp-action", ...clasesExtra] })
    const fila = new Gtk.Box({ spacing: 9, cssClasses: ["rp-action-row"] })
    fila.append(new Gtk.Image({ iconName: icono, pixelSize: 14, cssClasses: ["rp-action-ico"] }))
    fila.append(new Gtk.Label({ label: etiqueta, halign: Gtk.Align.START, hexpand: true, cssClasses: ["rp-action-label"] }))
    boton.set_child(fila)
    const navegable: ElementoNavegacionBusqueda = {
      marcarSeleccionado: (seleccionado) => {
        if (seleccionado) boton.add_css_class("seleccionado")
        else boton.remove_css_class("seleccionado")
      },
      enfocar: () => boton.grab_focus(),
      activar: alActivar,
    }
    boton.connect("notify::has-focus", () => {
      if (boton.has_focus) navegacion.seleccionarAccion(navegable)
    })
    boton.connect("clicked", () => {
      navegacion.seleccionarAccion(navegable)
      alActivar()
    })
    return { boton, navegable }
  }

  /**
   * Desinstalar APARTA ORION PRIMERO, y no es solo por quitarse de en medio: el
   * diálogo de contraseña de polkit es una ventana normal y Orion es una
   * layer-shell `OVERLAY`, capa que va por encima de todas las ventanas
   * normales por definición del protocolo. Con Orion en pantalla el diálogo
   * sale **debajo** y hay que cerrar Orion a mano para poder escribir.
   *
   * Se aparta con `suspenderPanel()` y NO con `hidePanel()`: cerrar de verdad
   * vacía la búsqueda y devuelve la sección a Inicio (salvo con
   * `orionRecordarUltimaSeccion` activado), y aquí el usuario no ha pedido salir
   * de ningún sitio — se le está quitando la vista por un motivo técnico. Al
   * terminar se repone donde estaba.
   *
   * La confirmación es el diálogo de contraseña de polkit cuando lo hay; cuando
   * no (Flatpak de usuario, ficheros en `$HOME`…), `desinstalarApp` enseña su
   * propia tarjeta, y rechazarla vuelve como `cancelado`. El resultado —incluido el motivo cuando
   * no se puede— lo cuenta la notificación del script, que sigue viva cuando
   * Orion ya no lo está.
   */
  function desinstalar(app: AppContextItem) {
    const suspendido = suspenderPanel()
    desinstalarApp({
      appId: app.appId,
      desktopFile: app.desktopFile ?? "",
      execRaw: app.execRaw,
      name: app.name,
    }).then((resultado) => {
      // `externo` (Steam) no es un éxito: el juego sigue instalado hasta que el
      // usuario confirme en la ventana de Steam, y de eso no nos vamos a
      // enterar. Así que ni se toca el favorito ni se repone Orion — que es una
      // layer OVERLAY y taparía justo el diálogo donde hay que decidir. La foto
      // se descarta explícitamente: olvidarla dejaría a Orion sin limpiar su
      // estado en todos los cierres siguientes.
      if (resultado === "externo") {
        if (suspendido) descartarSuspension()
        return
      }

      if (resultado === "ok") {
        // Un favorito que apunta a algo desinstalado es un tile que no abre
        // nada. `appResolver` no lo salvaría: buscaría una variante del binario
        // y aquí no hay ninguna, la app ya no está.
        if (isFavorite(app.appId)) removeFavorite(app.appId)
        olvidarApp(app.appId)
        invalidarCatalogoApps()
      }
      // La ficha del panel derecho solo se suelta si la app ha dejado de
      // existir; tras cancelar el diálogo de contraseña se repone tal cual, que
      // es lo que espera quien se ha arrepentido a medias.
      if (suspendido) reanudarPanel({ soltarApp: resultado === "ok" })
    })
  }

  /**
   * Ficha de una ventana abierta (página "Abiertas" de Inicio). Las acciones que
   * te llevan a la ventana cierran Orion —es una layer OVERLAY y la taparía—;
   * cerrar la ventana lo deja abierto, porque lo normal es seguir recogiendo y la
   * fila desaparece sola de la lista.
   */
  function accionesDeVentana(direccion: string) {
    const acts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["rp-actions"] })
    const agregar = (icono: string, etiqueta: string, alActivar: () => void, clases: string[] = []) => {
      const { boton, navegable } = crearAccion(icono, etiqueta, alActivar, clases)
      acts.append(boton)
      accionesActuales.push(navegable)
    }
    const modo = modoPantallaCompleta(direccion)
    agregar("go-jump-symbolic", "Ir a la ventana", () => { hidePanel(); enfocarVentana(direccion) })
    agregar("go-down-symbolic", "Traer aquí", () => { hidePanel(); traerVentanaAqui(direccion) })
    agregar(
      "view-fullscreen-symbolic", modo === 2 ? "Salir de pantalla completa" : "Pantalla completa",
      () => { hidePanel(); alternarPantallaCompletaVentana(direccion) },
    )
    agregar(
      "window-maximize-symbolic", modo === 1 ? "Restaurar tamaño" : "Maximizar",
      () => { hidePanel(); alternarMaximizarVentana(direccion) },
    )
    acts.append(new Gtk.Box({ cssClasses: ["rp-action-sep"] }))
    agregar("window-close-symbolic", "Cerrar ventana", () => {
      cerrarVentana(direccion)
      hideRightPanel()
    }, ["destructiva"])
    inner.append(acts)
  }

  /**
   * Ficha de una carpeta del explorador de rutas. «Abrir» entra en ella desde
   * el buscador y deja Orion abierto (no sale en la carpeta que ya se está
   * listando: no haría nada); renombrar y mover a la papelera apartan Orion para
   * pedir el nombre o la confirmación (ver `accionesRuta.ts`).
   */
  function accionesDeCarpeta(ruta: string, esActual: boolean) {
    const acts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["rp-actions"] })
    const agregar = (icono: string, etiqueta: string, alActivar: () => void, clases: string[] = []) => {
      const { boton, navegable } = crearAccion(icono, etiqueta, alActivar, clases)
      acts.append(boton)
      accionesActuales.push(navegable)
    }
    if (!esActual) agregar("go-next-symbolic", "Abrir", () => entrarEnCarpeta(ruta))
    agregar("system-file-manager-symbolic", "Abrir en el explorador", () => {
      abrirEnExplorador(ruta)
      hidePanel()
    })
    agregarRenombrarYPapelera(ruta, true, agregar, acts)
    inner.append(acts)
  }

  /**
   * Las dos acciones de escritura del explorador de rutas, solo si el sistema
   * las permite (`permisosDe`). La papelera va la última y separada, como
   * «Desinstalar»: es la acción destructiva de la ficha.
   */
  function agregarRenombrarYPapelera(
    ruta: string, esCarpeta: boolean,
    agregar: (icono: string, etiqueta: string, alActivar: () => void, clases?: string[]) => void,
    acts: Gtk.Box,
  ) {
    const permisos = permisosDe(ruta)
    if (permisos.renombrar) {
      agregar("document-edit-symbolic", "Renombrar", () => renombrarDesdeOrion(ruta, esCarpeta))
    }
    if (permisos.papelera) {
      acts.append(new Gtk.Box({ cssClasses: ["rp-action-sep"] }))
      agregar("user-trash-symbolic", "Mover a la papelera", () => borrarDesdeOrion(ruta), ["destructiva"])
    }
  }

  function rebuild() {
    const app = rightPanelApp.get()
    vaciarCaja(inner)
    accionesActuales = []
    if (!app) {
      sincronizarAcciones()
      return
    }

    // ── Header ───────────────────────────────────────────────────────────────
    const header = new Gtk.Box({ cssClasses: ["rp-header"], spacing: 10 })
    const eyebrow = new Gtk.Label({
      label: app.ventana
        ? `VENTANA · ESCRITORIO ${app.ventana.escritorio.toUpperCase()}`
        : app.rutaCarpeta
          ? "CARPETA"
          : app.rutaEjecutable
          ? `${seEjecuta(app.rutaEjecutable) ? "EJECUTABLE" : "ARCHIVO"} · ${tipoDeFichero(app.rutaEjecutable)}`
          : "APLICACIÓN",
      cssClasses: ["rp-eyebrow"], halign: Gtk.Align.START,
    })
    inner.append(eyebrow)
    const headerIcon = crearIconoApp(app.gicon, app.iconName, 30)
    headerIcon.set_css_classes(["rp-app-icon"])
    const iconWrap = new Gtk.Box({ cssClasses: ["rp-app-icon-wrap"], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER })
    iconWrap.append(headerIcon)
    header.append(iconWrap)
    header.append(new Gtk.Label({
      label: app.name, halign: Gtk.Align.START, hexpand: true,
      cssClasses: ["rp-app-name"], ellipsize: 3, maxWidthChars: 13,
    }))
    inner.append(header)
    const rutaFicha = app.rutaEjecutable ?? app.rutaCarpeta
    if (rutaFicha) {
      inner.append(new Gtk.Label({
        label: carpetaCorta(rutaFicha, GLib.get_home_dir(), 26),
        halign: Gtk.Align.START, cssClasses: ["rp-ventana-titulo", "rp-ruta"],
        ellipsize: 2, maxWidthChars: 26, tooltipText: rutaFicha,
      }))
    }
        if (app.ventana?.titulo) {
      inner.append(new Gtk.Label({
        label: app.ventana.titulo, halign: Gtk.Align.START, cssClasses: ["rp-ventana-titulo"],
        ellipsize: 3, maxWidthChars: 22, tooltipText: app.ventana.titulo,
      }))
    }
    inner.append(new Gtk.Box({ cssClasses: ["j-hdiv"] }))

    if (app.ventana) {
      accionesDeVentana(app.ventana.direccion)
      sincronizarAcciones()
      return
    }

    if (app.rutaCarpeta) {
      accionesDeCarpeta(app.rutaCarpeta, !!app.carpetaActual)
      sincronizarAcciones()
      return
    }

    // ── Actions ───────────────────────────────────────────────────────────────
    const acts = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["rp-actions"] })
    const agregarAccion = (
      icono: string, etiqueta: string, alActivar: () => void, clases: string[] = [],
    ) => {
      const { boton, navegable } = crearAccion(icono, etiqueta, alActivar, clases)
      acts.append(boton)
      accionesActuales.push(navegable)
    }

    agregarAccion("media-playback-start-symbolic", "Abrir", () => {
      app.launch()
      hidePanel()
    })

    // Root pasa por el diálogo de polkit: `lanzarComoRoot` espera a que Orion
    // (layer OVERLAY) se haya ido antes de lanzar, o el diálogo saldría debajo.
    // El comando se recalcula aquí y no se reutiliza `launch`, que es un
    // closure con el comando ya cerrado para el usuario normal.
    // Un fichero que no es un programa (un PDF) no se "ejecuta": abrirlo como
    // root sería lanzar su visor como root, que no es lo que nadie busca. Sí
    // cuenta como programa una extensión a la que el usuario le puso comando.
    const esPrograma = !app.rutaEjecutable || seEjecuta(app.rutaEjecutable)
    if (esPrograma) {
      agregarAccion("dialog-password-symbolic", "Ejecutar como root", () => {
        const linea = app.rutaEjecutable ? comandoDe(app.rutaEjecutable) : execDeApp(app.execRaw)
        hidePanel()
        lanzarComoRoot(linea)
      })
    }

    agregarAccion("folder-open-symbolic", "Mostrar ubicación", () => {
      mostrarUbicacionFicha(app.rutaEjecutable ?? ubicacionDeApp(app.execRaw, app.desktopFile ?? ""))
      hidePanel()
    })

    // Un fichero suelto no tiene `.desktop`: ni config que adivinar, ni
    // favorito que guardar (los favoritos se resuelven por id de `.desktop`),
    // ni paquete que desinstalar.
    if (app.rutaEjecutable) {
      const ruta = app.rutaEjecutable
      if (app.enExplorador) agregarRenombrarYPapelera(ruta, false, agregarAccion, acts)
      inner.append(acts)
      sincronizarAcciones()
      return
    }

    agregarAccion("document-edit-symbolic", "Editar config", () => {
      const p = guessConfigPath(app.execName, app.appId)
      execAsync(prioridadNormal(p
        ? ["xdg-open", p]
        : ["kitty", "--", "bash", "-c", `echo 'No config para ${app.execName}'; sleep 3`])
      ).catch(() => {})
      hidePanel()
    })

    const pinned = isFavorite(app.appId)
    agregarAccion(
      pinned ? "starred-symbolic" : "non-starred-symbolic",
      pinned ? "Desfijar" : "Fijar en inicio",
      () => {
        if (isFavorite(app.appId)) removeFavorite(app.appId)
        else addFavorite({ id: app.appId, name: app.name, exec: execDeApp(app.execRaw) || app.execName, iconName: app.iconName })
        rebuild()
      }
    )

    // Va la última y separada del resto: es la única acción de este panel que no
    // tiene vuelta atrás, y ponerla pegada a "Fijar en inicio" la dejaba a un
    // píxel de distancia de una acción trivial.
    acts.append(new Gtk.Box({ cssClasses: ["rp-action-sep"] }))
    agregarAccion("user-trash-symbolic", "Desinstalar", () => desinstalar(app), ["destructiva"])

    inner.append(acts)
    sincronizarAcciones()
  }

  // Al teclear en el buscador, cada tecla resuelta puede volver a proponer la
  // MISMA app como primer resultado (`setQuery` en `../../state.ts` llama a
  // `showAppContext` en cada resolución): sin esta guarda, `rebuild()`
  // vaciaba y reconstruía el panel entero (cabecera + 4 acciones) aunque no
  // hubiera nada que cambiara en pantalla. `favorites.subscribe` sigue yendo
  // directo a `rebuild()`, sin pasar por aquí: un fijado/desfijado tiene que
  // reflejarse aunque la app no haya cambiado.
  let ultimaAppId: string | null = null
  function sincronizarApp() {
    const app = rightPanelApp.get()
    // Una ventana se identifica por su dirección, no por la app: dos ventanas de
    // Firefox son dos fichas distintas. Y lleva lo que la ficha pinta de ella
    // (título, escritorio, maximizada o no): sin eso, al volver a la misma tras
    // «Maximizar» seguía ofreciendo «Maximizar» con el título de antes.
    const v = app?.ventana
    const clave = app
      ? [app.appId, v && [v.direccion, v.titulo, v.escritorio, modoPantallaCompleta(v.direccion)]].join("\0")
      : null
    if (clave !== null && clave === ultimaAppId) return
    ultimaAppId = clave
    rebuild()
  }

  // Con Orion cerrado el panel no se reconstruye: desinstalar (que aparta Orion)
  // cambia favoritos y ficha con la ventana oculta. Se apunta y se rehace al
  // abrir, antes del primer frame (`reanudarPanel` repone la ficha y luego abre).
  let pendienteApp = false
  let pendienteFavoritos = false
  onCleanup(rightPanelApp.subscribe(() => {
    if (!orionVisible.get()) { pendienteApp = true; return }
    sincronizarApp()
  }))
  onCleanup(favorites.subscribe(() => {
    if (!orionVisible.get()) { pendienteFavoritos = true; return }
    rebuild()
  }))
  onCleanup(orionVisible.subscribe(() => {
    if (!orionVisible.get() || (!pendienteApp && !pendienteFavoritos)) return
    // Un fijado/desfijado cambia la ficha aunque la app sea la misma.
    if (pendienteFavoritos) ultimaAppId = null
    pendienteApp = false
    pendienteFavoritos = false
    sincronizarApp()
  }))
  onCleanup(rightPanelVisible.subscribe(sincronizarAcciones))
  sincronizarApp()

  return (
    <box
      cssClasses={["right-panel"]}
      orientation={Gtk.Orientation.VERTICAL}
      visible={rightPanelVisible(v => v)}
    >
      {inner as unknown as any}
    </box>
  )
}
