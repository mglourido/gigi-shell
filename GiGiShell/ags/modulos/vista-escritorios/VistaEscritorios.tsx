import Gdk from "gi://Gdk"
import { Astal, Gtk } from "ags/gtk4"
import app from "ags/gtk4/app"
import { adquirirRepintadoCaptura, FPS_CAPTURA_NORMAL } from "../../servicios/escritorios/repintadoCapturas"
import { onCleanup } from "ags"
import System from "system"
import { type AreaUtilSalida, mismaArea, obtenerAreaUtilSalida } from "../../servicios/escritorios/areaUtilSalida"
import { cargarFondoMiniatura } from "../../servicios/escritorios/fondoMiniatura"
import { wsPreviewSuspended } from "../../servicios/energia/powerState"
import { obtenerHyprland, suscribirDatosEscritorios } from "../../servicios/escritorios/controlador"
import { esEscritorioEspecial } from "../../servicios/escritorios/especiales"
import { enfocarEscritorio } from "../../servicios/escritorios/operaciones"
import { blurSuave } from "../../utilidades/blurSuave"
import { esVentanaEmergenteX11 } from "../../servicios/ventanas/emergentesX11"
import { obtenerIconosClientesEscritorio } from "../../servicios/escritorios/iconos"
import type { ClienteEscritorio, IconoClienteEscritorio } from "../../servicios/escritorios/modelo"
import { ordenarClientesEscritorio } from "../../servicios/escritorios/orden"
import { iniciarCapturaEscritorios } from "../../servicios/escritorios/capturaEscritorios"
import {
  maximoIconos, repartirFilas, SEPARACION_ICONOS, TAMANO_ICONO, tamanoMiniatura, tamanoVistaGrande, valorFilaSiguiente,
} from "./disposicion"
import { cerrarVistaEscritorios, vistaEscritoriosFijada, vistaEscritoriosVisible } from "./estado"

const SEPARACION = 32
const MARGEN = 32
/** Medido con 3 escritorios activos: 1/2/3/4 búferes dan 24/26/28/28 fps y 34/48/62/75 MB. */
const BUFERES_MINIATURAS = 3
const BUFERES_GRANDE = 2
const INTERVALO_MINIATURAS_MS = 33
const INTERVALO_GRANDE_MS = 16
const INTERVALO_GRANDE_RESPALDO_MS = 33
const FPS_GRANDE = 60
const REFRESCO_PARA_60_FPS = 59
/** Lo más que se retrasa la aparición del menú esperando al blur suave. */
const ESPERA_MAX_BLUR_MS = 100

interface Miniatura {
  liberarRepintado?: () => void
  raiz: Gtk.Widget
  imagen: Gtk.Picture
  fondo: Gtk.Picture
  etiqueta: Gtk.Label
  /** Fila de iconos del rótulo y la firma con la que se pintó (ver `actualizarIconos`). */
  iconos: Gtk.Box
  firmaIconos: string
}

/** Pastilla «1» + un icono por ventana. Sin medida propia que empuje: va en un overlay, que no
 * cuenta para el tamaño de la miniatura, y recorta lo que sobre aunque falle `maximoIconos`. */
function crearRotulo(id: number): { rotulo: Gtk.Box; iconos: Gtk.Box } {
  const rotulo = new Gtk.Box({
    spacing: SEPARACION_ICONOS,
    halign: Gtk.Align.START,
    valign: Gtk.Align.START,
    overflow: Gtk.Overflow.HIDDEN,
  })
  rotulo.add_css_class("ve-rotulo")
  const numero = new Gtk.Label({ label: String(id) })
  numero.add_css_class("ve-numero")
  const iconos = new Gtk.Box({ spacing: SEPARACION_ICONOS, valign: Gtk.Align.CENTER, overflow: Gtk.Overflow.HIDDEN })
  rotulo.append(numero)
  rotulo.append(iconos)
  return { rotulo, iconos }
}

/** Glifo, icono Gio o icono de tema, como `botonIcono` de la barra. */
function crearIconoVentana(icono: IconoClienteEscritorio): Gtk.Widget {
  if (icono.esGlifo) {
    const glifo = new Gtk.Label({ label: icono.icono, width_request: TAMANO_ICONO, halign: Gtk.Align.CENTER })
    glifo.add_css_class("ve-icono-glifo")
    return glifo
  }
  const imagen = icono.iconoGio
    ? new Gtk.Image({ gicon: icono.iconoGio, pixel_size: TAMANO_ICONO })
    : new Gtk.Image({ icon_name: icono.icono, pixel_size: TAMANO_ICONO })
  imagen.set_halign(Gtk.Align.CENTER)
  return imagen
}

/** Reclama la pulsación: sin eso también llega al clic de fondo, que al ver el sitio ya vacío
 * (se acaba de cerrar la vista grande) cerraría el menú entero. */
function alPulsar(widget: Gtk.Widget, alClic: (boton: number) => void) {
  const gesto = new Gtk.GestureClick({ button: 0 })
  gesto.connect("pressed", () => {
    gesto.set_state(Gtk.EventSequenceState.CLAIMED)
    alClic(gesto.get_current_button())
  })
  widget.add_controller(gesto)
}

function crearMiniatura(id: number, ancho: number, alto: number, alClic: (boton: number) => void): Miniatura {
  const raiz = new Gtk.Overlay({ width_request: ancho, height_request: alto, overflow: Gtk.Overflow.HIDDEN })
  raiz.add_css_class("ve-miniatura")
  const etiqueta = new Gtk.Label({ label: `Escritorio ${id}`, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER })
  etiqueta.add_css_class("ve-etiqueta")
  raiz.set_child(etiqueta)
  const fondo = new Gtk.Picture({ can_shrink: true, content_fit: Gtk.ContentFit.COVER })
  const imagen = new Gtk.Picture({ can_shrink: true, content_fit: Gtk.ContentFit.FILL })
  raiz.add_overlay(fondo)
  raiz.add_overlay(imagen)
  const { rotulo, iconos } = crearRotulo(id)
  raiz.add_overlay(rotulo)
  alPulsar(raiz, alClic)
  return { raiz, imagen, fondo, etiqueta, iconos, firmaIconos: "" }
}

export default function VistaEscritorios(monitorGdk: Gdk.Monitor) {
  const nombreSalida = monitorGdk.get_connector() ?? ""
  const hyprland = obtenerHyprland()
  const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor

  const ventana = new Astal.Window({
    application: app,
    name: `vista-escritorios-${nombreSalida.replace(/[^a-zA-Z0-9_-]/g, "-") || "monitor"}`,
    namespace: "vista-escritorios",
    visible: false,
    decorated: false,
    layer: Astal.Layer.OVERLAY,
    exclusivity: Astal.Exclusivity.IGNORE,
    anchor: TOP | BOTTOM | LEFT | RIGHT,
    keymode: Astal.Keymode.EXCLUSIVE,
    gdkmonitor: monitorGdk,
    css_classes: ["ve-ventana"],
  })

  const teclado = new Gtk.EventControllerKey()
  teclado.connect("key-pressed", (_c, tecla) => {
    if (tecla !== Gdk.KEY_Escape) return false
    cerrarVistaEscritorios()
    return true
  })
  ventana.add_controller(teclado)

  const raiz = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, hexpand: true, vexpand: true, spacing: SEPARACION })
  raiz.add_css_class("ve-fondo")
  const contenedorGrande = new Gtk.Box({ halign: Gtk.Align.CENTER, visible: false })
  const desplazable = new Gtk.ScrolledWindow({
    hscrollbar_policy: Gtk.PolicyType.NEVER,
    vexpand: true,
  })
  const cuadricula = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: SEPARACION,
    halign: Gtk.Align.CENTER,
    valign: Gtk.Align.CENTER,
  })
  desplazable.set_child(cuadricula)

  // La rueda salta una fila entera por paso y queda alineada a su inicio. En fase de captura el
  // ScrolledWindow no llega a verla. Un panel táctil manda deltas pequeños: se acumulan.
  let acumuladoRueda = 0
  const rueda = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL })
  rueda.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  rueda.connect("scroll", (_c, _dx, dy) => {
    const ajuste = desplazable.get_vadjustment()
    const maximo = ajuste.get_upper() - ajuste.get_page_size()
    const primera = cuadricula.get_first_child()
    if (maximo <= 0 || !primera) return false
    acumuladoRueda += dy
    if (Math.abs(acumuladoRueda) < 1) return true
    const delta = acumuladoRueda > 0 ? 1 : -1
    acumuladoRueda -= delta
    ajuste.set_value(valorFilaSiguiente(ajuste.get_value(), primera.get_height() + SEPARACION, delta, maximo))
    return true
  })
  desplazable.add_controller(rueda)
  raiz.append(contenedorGrande)
  raiz.append(desplazable)
  ventana.set_child(raiz)

  // Un clic sin miniatura debajo cierra, como en el menú de energía, pero solo con el menú fijado:
  // en modo mantener no hace nada (Esc cierra siempre). La barra de desplazamiento cuenta como
  // «algo debajo»: arrastrarla no debe cerrar.
  const clicFondo = new Gtk.GestureClick({ button: 0 })
  clicFondo.connect("pressed", (_g, _n, x, y) => {
    if (!vistaEscritoriosFijada()) return
    let widget: Gtk.Widget | null = raiz.pick(x, y, 0)
    while (widget && widget !== raiz) {
      if (widget.has_css_class("ve-miniatura") || widget.has_css_class("ve-grande") || widget instanceof Gtk.Scrollbar) return
      widget = widget.get_parent()
    }
    cerrarVistaEscritorios()
  })
  raiz.add_controller(clicFondo)

  /** Todo lo que vive solo mientras el menú está abierto se libera aquí. */
  let liberar = () => {}
  // Invalida la apertura que aún espera a `hyprctl` si entretanto se cierra o se abre otra.
  let secuenciaApertura = 0

  // El área de la apertura anterior. `undefined` = aún no se conoce; `null` = no se pudo saber.
  let areaConocida: AreaUtilSalida | null | undefined

  const mostrar = async (apertura: number, area: AreaUtilSalida | null) => {
    await construir(area)
    if (apertura !== secuenciaApertura) return
    ventana.set_visible(true)
  }

  // El área (lo que deja la barra) se pide a `hyprctl` en cada apertura, pero no se espera: se abre
  // con la de la vez anterior y, si la nueva difiere (la barra cambió de modo), se rehace el menú. No
  // hay evento de Hyprland que avise de un cambio de zona reservada, así que una caché sin esta
  // comprobación recortaría mal en silencio.
  const abrir = async (apertura: number) => {
    const enfocado = hyprland.get_focused_monitor()?.name ?? ""
    if (enfocado !== nombreSalida) return
    const consulta = obtenerAreaUtilSalida(nombreSalida)
    const previa = areaConocida
    if (previa !== undefined) await mostrar(apertura, previa)
    const area = await consulta
    if (apertura !== secuenciaApertura) return
    areaConocida = area
    if (previa !== undefined && mismaArea(previa, area)) return
    liberar()
    await mostrar(apertura, area)
  }

  /** Devuelve lo que hay que esperar antes de enseñar la ventana. */
  const construir = (area: AreaUtilSalida | null): Promise<unknown> => {
    const geometria = monitorGdk.get_geometry()
    const escala = monitorGdk.get_scale()
    const recorte = area?.recorte ?? [0, 0, 0, 0]
    const proporcion = area ? area.ancho / area.alto : geometria.width / geometria.height
    const { ancho, alto } = tamanoMiniatura(geometria.width, geometria.height, proporcion, SEPARACION, MARGEN)
    const fisico = { ancho: Math.round(ancho * escala), alto: Math.round(alto * escala) }
    const imagenFija = wsPreviewSuspended.get()
    const miniaturas = new Map<number, Miniatura>()
    const nombres = new Map<number, string>()
    let texturaFondo: Gdk.Texture | null = null
    let fondoGrande: Gtk.Picture | null = null
    let idGrande: number | null = null
    let detenerGrande = () => {}
    let filasActuales: number[] = []
    let cancelarFondo = () => {}
    let dejarDatos = () => {}

    const captura = iniciarCapturaEscritorios({
      ancho: fisico.ancho,
      alto: fisico.alto,
      intervaloMs: INTERVALO_MINIATURAS_MS,
      recorte,
      buferes: BUFERES_MINIATURAS,
      imagenFija,
      alFotograma: (clave, textura) => {
        const miniatura = miniaturas.get(clave)
        if (!miniatura) return
        miniatura.etiqueta.set_visible(false)
        miniatura.imagen.set_paintable(textura)
      },
    })

    const soltarGrande = () => {
      const detener = detenerGrande
      detenerGrande = () => {}
      const anterior = idGrande
      idGrande = null
      fondoGrande = null
      try { detener() } finally {
        try {
          if (anterior !== null) miniaturas.get(anterior)?.raiz.remove_css_class("ve-seleccionada")
        } finally {
          contenedorGrande.set_visible(false)
          const hijo = contenedorGrande.get_first_child()
          if (hijo) contenedorGrande.remove(hijo)
        }
      }
    }

    const abrirGrande = (id: number) => {
      try {
        soltarGrande()
        idGrande = id
        // La miniatura se queda en su sitio y en vivo: solo se marca cuál está abierta.
        miniaturas.get(id)?.raiz.add_css_class("ve-seleccionada")
        const tam = tamanoVistaGrande(proporcion, ancho, alto, geometria.height, SEPARACION, MARGEN)
        const marco = new Gtk.Overlay({ width_request: tam.ancho, height_request: tam.alto, overflow: Gtk.Overflow.HIDDEN })
        marco.add_css_class("ve-grande")
        const fondo = new Gtk.Picture({ can_shrink: true, content_fit: Gtk.ContentFit.COVER })
        if (texturaFondo) fondo.set_paintable(texturaFondo)
        fondoGrande = fondo
        const imagen = new Gtk.Picture({ can_shrink: true, content_fit: Gtk.ContentFit.FILL })
        // Todo en overlays: una textura mayor que el marco (monitor escalado) lo ensancharía si
        // participara en la medida.
        marco.set_child(new Gtk.Box())
        marco.add_overlay(fondo)
        marco.add_overlay(imagen)
        alPulsar(marco, (boton) => {
          if (boton === Gdk.BUTTON_PRIMARY) irA(id)
          else if (boton === Gdk.BUTTON_SECONDARY) soltarGrande()
        })
        contenedorGrande.append(marco)
        contenedorGrande.set_visible(true)

        const refresco = hyprland.get_focused_monitor()?.refresh_rate ?? 60
        const a60 = refresco >= REFRESCO_PARA_60_FPS
        // `detener()` puede dejar un último fotograma en camino.
        let grandeVigente = true
        const capturaGrande = iniciarCapturaEscritorios({
          ancho: Math.round(tam.ancho * escala),
          alto: Math.round(tam.alto * escala),
          intervaloMs: a60 ? INTERVALO_GRANDE_MS : INTERVALO_GRANDE_RESPALDO_MS,
          intervaloRespaldoMs: a60 ? INTERVALO_GRANDE_RESPALDO_MS : undefined,
          recorte,
          buferes: BUFERES_GRANDE,
          imagenFija,
          soloRefinado: true,
          alFotograma: (_clave, textura) => {
            if (grandeVigente) imagen.set_paintable(textura)
          },
        })
        detenerGrande = () => {
          grandeVigente = false
          capturaGrande.detener()
        }
        capturaGrande.anadir(id, nombres.get(id) ?? String(id))
        const liberarRepintado = imagenFija ? undefined :
          adquirirRepintadoCaptura(id, a60 ? FPS_GRANDE : FPS_CAPTURA_NORMAL)
        detenerGrande = () => {
          grandeVigente = false
          try { liberarRepintado?.() } finally { capturaGrande.detener() }
        }
      } catch (error) {
        console.error(`[vista-escritorios] no se pudo abrir la vista grande de ${id}:`, error)
        try { soltarGrande() } catch (limpieza) { console.error("[vista-escritorios] limpieza de vista grande:", limpieza) }
      }
    }

    const irA = (id: number) => {
      void enfocarEscritorio(id, nombres.get(id)).catch(() => {})
      cerrarVistaEscritorios()
    }

    const maxIconos = maximoIconos(ancho)

    /** Rehace los iconos de una miniatura solo si cambió su firma (direcciones, clases y orden de
     * sus ventanas): un título cambiante o un cambio de foco no tocan nada. La firma usa datos
     * baratos del cliente; el icono se resuelve solo cuando esa firma cambia. */
    const actualizarIconos = () => {
      const porEscritorio = new Map<number, ClienteEscritorio[]>()
      try {
        for (const cliente of hyprland.get_clients() as ClienteEscritorio[]) {
          try {
            if (esVentanaEmergenteX11(cliente)) continue
            const id = cliente.workspace?.id ?? cliente.get_workspace?.()?.id
            if (typeof id !== "number" || !miniaturas.has(id) || !cliente.class) continue
            const lista = porEscritorio.get(id) ?? []
            lista.push(cliente)
            porEscritorio.set(id, lista)
          } catch (error) { console.error("[vista-escritorios] cliente inválido:", error) }
        }
      } catch (e) {
        console.error("[vista-escritorios] no se pudieron leer las ventanas:", e)
        return
      }
      for (const [id, miniatura] of miniaturas) {
        try {
          const clientes = ordenarClientesEscritorio(porEscritorio.get(id))
          const firma = clientes
            .map((c) => `${c.address}|${c.class}|${c.initialClass ?? c.initial_class ?? ""}`)
            .join(",")
          if (firma === miniatura.firmaIconos) continue
          // Si falla la resolución, la miniatura se queda con su número.
          try {
            const iconos = obtenerIconosClientesEscritorio(clientes.slice(0, maxIconos))
            for (let hijo = miniatura.iconos.get_first_child(); hijo; hijo = miniatura.iconos.get_first_child()) {
              miniatura.iconos.remove(hijo)
            }
            let fallo = false
            for (const icono of iconos) {
              try { miniatura.iconos.append(crearIconoVentana(icono)) }
              catch (error) {
                fallo = true
                console.error(`[vista-escritorios] icono del escritorio ${id}:`, error)
              }
            }
            if (!fallo) miniatura.firmaIconos = firma
          } catch (e) {
            console.error(`[vista-escritorios] iconos del escritorio ${id}:`, e)
          }
        } catch (error) { console.error(`[vista-escritorios] no se pudo actualizar el escritorio ${id}:`, error) }
      }
    }

    const actualizar = () => {
      const propios = hyprland.get_workspaces().filter((e) => {
        try { return e.get_monitor()?.name === nombreSalida && !esEscritorioEspecial(e.id) }
        catch (error) {
          console.error("[vista-escritorios] no se pudo leer un escritorio:", error)
          return false
        }
      }).sort((a, b) => a.id - b.id)
      const ids = propios.map((e) => e.id)
      if (ids.join() === filasActuales.join()) {
        actualizarIconos()
        return
      }
      for (const e of propios) {
        try { nombres.set(e.id, e.name) }
        catch (error) { console.error("[vista-escritorios] no se pudo leer el nombre:", error) }
      }
      for (const id of [...miniaturas.keys()]) {
        if (!ids.includes(id)) {
          try { captura.quitar(id) } catch (error) { console.error("[vista-escritorios] error al quitar captura:", error) }
          try { miniaturas.get(id)?.liberarRepintado?.() } catch (error) {
            console.error("[vista-escritorios] error al liberar repintado:", error)
          }
          miniaturas.delete(id)
          if (idGrande === id) {
            try { soltarGrande() } catch (error) { console.error("[vista-escritorios] error al cerrar vista grande:", error) }
          }
        }
      }
      for (const id of ids) {
        if (miniaturas.has(id)) continue
        try {
          const miniatura = crearMiniatura(id, ancho, alto, (boton) => {
            if (boton === Gdk.BUTTON_PRIMARY) irA(id)
            else if (boton === Gdk.BUTTON_SECONDARY) {
              if (idGrande === id) soltarGrande()
              else abrirGrande(id)
            }
          })
          if (texturaFondo) miniatura.fondo.set_paintable(texturaFondo)
          miniaturas.set(id, miniatura)
          if (!imagenFija) miniatura.liberarRepintado = adquirirRepintadoCaptura(id)
          captura.anadir(id, nombres.get(id) ?? String(id))
        } catch (error) {
          console.error(`[vista-escritorios] no se pudo crear la miniatura ${id}:`, error)
          try { miniaturas.get(id)?.liberarRepintado?.() } catch (_) {}
          miniaturas.delete(id)
          captura.quitar(id)
        }
      }
      for (let hijo = cuadricula.get_first_child(); hijo; hijo = cuadricula.get_first_child()) {
        for (let m = (hijo as Gtk.Box).get_first_child(); m; m = (hijo as Gtk.Box).get_first_child()) {
          (hijo as Gtk.Box).remove(m)
        }
        cuadricula.remove(hijo)
      }
      for (const fila of repartirFilas(ids.filter((id) => miniaturas.has(id)))) {
        const caja = new Gtk.Box({ spacing: SEPARACION, halign: Gtk.Align.CENTER })
        for (const id of fila) caja.append(miniaturas.get(id)!.raiz)
        cuadricula.append(caja)
      }
      // Si falló una miniatura, el siguiente aviso de Hyprland vuelve a intentarla.
      filasActuales = ids.filter((id) => miniaturas.has(id))
      actualizarIconos()
    }

    // Antes de suscribir nada: si algo de lo que sigue falla, `abrir` aún puede soltar lo ya creado.
    liberar = () => {
      liberar = () => {}
      const intentar = (accion: () => void) => {
        try { accion() } catch (error) { console.error("[vista-escritorios] error de limpieza:", error) }
      }
      intentar(dejarDatos)
      intentar(cancelarFondo)
      intentar(soltarGrande)
      intentar(captura.detener)
      for (const miniatura of miniaturas.values()) {
        if (miniatura.liberarRepintado) intentar(miniatura.liberarRepintado)
      }
      intentar(() => { void blurSuave("escritorios", false).catch((error) =>
        console.error("[vista-escritorios] no se pudo quitar el blur:", error)) })
      miniaturas.clear()
      intentar(() => {
        for (let hijo = cuadricula.get_first_child(); hijo; hijo = cuadricula.get_first_child()) cuadricula.remove(hijo)
      })
      // Las recolecciones de la captura van por bytes: sin esta, lo último quedaría retenido con
      // el menú cerrado. Fuera de la señal, con los widgets ya soltados.
      setTimeout(() => System.gc(), 0)
    }

    if (nombreSalida) {
      cancelarFondo = cargarFondoMiniatura(nombreSalida, fisico.ancho, fisico.alto, (textura) => {
        texturaFondo = textura
        for (const m of miniaturas.values()) {
          try { m.fondo.set_paintable(textura) }
          catch (error) { console.error("[vista-escritorios] error al pintar un fondo:", error) }
        }
        try { fondoGrande?.set_paintable(textura) }
        catch (error) { console.error("[vista-escritorios] error al pintar el fondo grande:", error) }
      })
    }

    // Espera al blur suave antes de mostrar la capa; el detalle está en
    // `docs/hyprland-modulos/ventanas/vista-escritorios.md`.
    const blurPuesto = Promise.race([
      blurSuave("escritorios", true),
      new Promise<void>((resolver) => setTimeout(resolver, ESPERA_MAX_BLUR_MS)),
    ])
    dejarDatos = suscribirDatosEscritorios(actualizar)
    return blurPuesto
  }

  // Deshace el blur que haya dejado un AGS caído con el menú abierto.
  blurSuave("escritorios", false)

  onCleanup(vistaEscritoriosVisible.subscribe(() => {
    const apertura = ++secuenciaApertura
    if (vistaEscritoriosVisible.get()) {
      void abrir(apertura).catch((e) => {
        console.error("[vista-escritorios] no se pudo abrir:", e)
        if (apertura !== secuenciaApertura) return
        try { ventana.set_visible(false) } catch (error) { console.error("[vista-escritorios] no se pudo ocultar:", error) }
        liberar()
        cerrarVistaEscritorios()
      })
    } else {
      ventana.set_visible(false)
      liberar()
    }
  }))
  // El monitor puede irse con el menú abierto: se suelta la captura y se anula la apertura en curso.
  onCleanup(() => {
    secuenciaApertura++
    liberar()
  })

  return ventana
}
