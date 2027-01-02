import { Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import { topeFps } from "../../../../../servicios/pantalla/fps"
import TextoCentradoPorTinta from "../../../../../componentes/TextoCentradoPorTinta"
import { onCleanup } from "ags"
import { orionVisible, hidePanel } from "../../../state"
import { clientesJuego, clienteJuegoEnFoco } from "../../../../../servicios/juegos/registro"
import { describirJuego, GLIFO_JUEGO } from "../../../../../servicios/juegos/iconos"
import { leerInicioProceso, leerSegundosDesdeArranque } from "../../../../../servicios/aplicaciones/procfs"
import { msVivo, duracionSesion, normalizarDireccion } from "../../../data/jugando.modelo"
import { enfocarVentana } from "../../../../../servicios/ventanas/acciones"
import {
  streamEsDeJuego,
  type IdentidadJuego,
} from "../../../../../servicios/multimedia/streamDeReproductor"
import { propsDeStream } from "../../../../../servicios/multimedia/presetsApps"
import { crearVolumenApp } from "./volumenApp"
import { SIN_RECORTE, conReconstruccionPerezosa, etiqueta } from "./utilidadesFranja"

// ── Tarjeta: Jugando ahora ────────────────────────────────────────────────────
// Sale del registro de juegos del shell (el mismo de la pastilla de la barra), sin
// sondeo propio: el registro ya lo arranca `gamingState` a los 4 s, y aquí no se
// llama a `iniciarRegistroJuegos()` a propósito — forzarlo desde la franja metería
// el parseo de los `.desktop` en la construcción de Orion. Con "Detectar juegos"
// apagado la lista está siempre vacía y la tarjeta, oculta.

/** Cuánto lleva abierto el juego: la edad de SU proceso, no desde que AGS lo vio. */
function tiempoDeJuego(pid: number | null | undefined): string | null {
  if (!pid || pid <= 0) return null
  const segundosDesdeArranque = leerSegundosDesdeArranque()
  const ms = msVivo(leerInicioProceso(pid), segundosDesdeArranque)
  return ms === null ? null : duracionSesion(ms)
}

// Hasta cuántos juegos se dibujan como círculos sobre el índice.
const MAX_PUNTOS_JUEGO = 8

// Segundos que tarda el color RGB del hover en dar la vuelta completa al círculo cromático.
const PERIODO_RGB_S = 5

/** Matiz (0..1) → color RGB vivo pero no cegador (saturación alta, luminosidad media). */
function rgbDeMatiz(h: number): [number, number, number] {
  const s = 0.85, l = 0.62
  const q = l + s - l * s, p = 2 * l - q
  const canal = (t: number) => {
    t = ((t % 1) + 1) % 1
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
    return Math.round(v * 255)
  }
  return [canal(h + 1 / 3), canal(h), canal(h - 1 / 3)]
}

export default function TarjetaJugando(): Gtk.Widget {
  // La tarjeta es una caja y NO un botón: el deslizador de volumen de abajo no puede ir dentro de
  // un botón (pulsarlo activaría también la tarjeta). El botón es solo la fila de arriba.
  const tarjeta = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fx-tarjeta", "fj-tarjeta"], hexpand: true })
  const boton = new Gtk.Button({ vexpand: true })
  tarjeta.append(boton)

  // Volumen del juego en foco/elegido (los streams que casan con su PID o su nombre).
  let identidadJuego: IdentidadJuego | null = null
  const volumenApp = crearVolumenApp((streams) =>
    identidadJuego ? streams.filter((s: any) => streamEsDeJuego(propsDeStream(s), identidadJuego!)) : [])
  tarjeta.append(volumenApp.fila)

  // Efecto RGB del hover: dos colores que giran por el círculo cromático, publicados como
  // variables CSS de ESTA tarjeta (`--rgb-a*`, `--rgb-b*`; ver `.fj-tarjeta` en orion.scss).
  // Es continuo, así que va con tope de fps (`topeFps`) y SOLO existe mientras el ratón está
  // encima: sin hover no hay temporizador, y al cerrar Orion (unmap) se suelta.
  const proveedorRgb = new Gtk.CssProvider()
  tarjeta.get_style_context().add_provider(proveedorRgb, Gtk.STYLE_PROVIDER_PRIORITY_USER)
  let temporizadorRgb: number | null = null
  const pintarRgb = () => {
    const h = (GLib.get_monotonic_time() / 1e6 / PERIODO_RGB_S) % 1
    const color = ([r, g, b]: [number, number, number], alfa = 1) => `rgba(${r}, ${g}, ${b}, ${alfa})`
    const a = rgbDeMatiz(h), b = rgbDeMatiz(h + 1 / 3)
    proveedorRgb.load_from_string(
      `* { --rgb-a: ${color(a)}; --rgb-a-glow: ${color(a, 0.55)}; --rgb-a-borde: ${color(a, 0.6)}; `
      + `--rgb-a-suave: ${color(a, 0.16)}; --rgb-b: ${color(b)}; --rgb-b-suave: ${color(b, 0.1)}; }`,
    )
  }
  const pararRgb = () => {
    if (temporizadorRgb === null) return
    GLib.source_remove(temporizadorRgb)
    temporizadorRgb = null
  }
  const arrancarRgb = () => {
    if (temporizadorRgb !== null) return
    pintarRgb()
    temporizadorRgb = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.round(1000 / topeFps(30)), () => {
      pintarRgb()
      return GLib.SOURCE_CONTINUE
    })
  }
  const movimiento = new Gtk.EventControllerMotion()
  movimiento.connect("enter", arrancarRgb)
  movimiento.connect("leave", pararRgb)
  tarjeta.add_controller(movimiento)
  tarjeta.connect("unmap", pararRgb)

  // Con varios juegos, la rueda pasa de uno a otro. La selección se guarda por dirección de
  // ventana, no por índice: si un juego se abre o se cierra mientras miras otro, sigues en él.
  let seleccion: string | null = null

  /** El elegido con la rueda; si no hay (o ya no existe), el que tiene el foco y, si ninguno, el primero. */
  function elegido(lista: any[]): any {
    const foco = clienteJuegoEnFoco.get()
    return (seleccion ? lista.find(c => normalizarDireccion(c.address) === seleccion) : undefined)
      ?? lista.find(c => foco && normalizarDireccion(c.address) === foco)
      ?? lista[0]
  }

  function reconstruir() {
    boton.set_child(null)
    const lista = clientesJuego.get()
    if (lista.length === 0) { identidadJuego = null; volumenApp.enlazar(); return }
    const foco = clienteJuegoEnFoco.get()
    const cliente = elegido(lista)
    const indice = lista.indexOf(cliente)
    const enFoco = !!foco && normalizarDireccion(cliente.address) === foco
    const apariencia = describirJuego(cliente)
    identidadJuego = { pid: cliente.pid, claves: [cliente.class, cliente.initialClass, apariencia.nombre] }
    volumenApp.enlazar()

    const fila = new Gtk.Box({ spacing: 10, valign: Gtk.Align.CENTER })
    // Sin expansión propia: la de su contenido (el glifo centrado por la tinta) no debe subir
    // por los padres y estirar la tarjeta.
    const icono = new Gtk.Box({ cssClasses: ["fj-icono"], valign: Gtk.Align.CENTER, hexpand: false, vexpand: false })
    if (apariencia.icono) {
      const img = Gtk.Image.new_from_gicon(apariencia.icono)
      img.pixel_size = 32
      img.halign = Gtk.Align.CENTER
      img.valign = Gtk.Align.CENTER
      img.hexpand = true
      icono.append(img)
    } else if (apariencia.nombreIcono) {
      icono.append(new Gtk.Image({ iconName: apariencia.nombreIcono, pixelSize: 32, halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, hexpand: true }))
    } else {
      // Un glifo de Nerd Font desborda su avance: un label lo dejaba descentrado en la pastilla.
      icono.append(TextoCentradoPorTinta({ texto: GLIFO_JUEGO, cssClasses: ["fj-glifo"] }))
    }
    fila.append(icono)

    const texto = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true })
    const cabecera = new Gtk.Box({ spacing: 6 })
    cabecera.append(etiqueta("JUGANDO AHORA", ["fi-eyebrow"], SIN_RECORTE))
    if (enFoco) cabecera.append(etiqueta("EN FOCO", ["fi-chip"], { ...SIN_RECORTE, valign: Gtk.Align.CENTER }))
    texto.append(cabecera)
    texto.append(etiqueta(apariencia.nombre, ["fj-nombre"]))
    const partes: string[] = []
    const ws = cliente.workspace?.id
    if (typeof ws === "number" && ws > 0) partes.push(`Escritorio ${ws}`)
    const tiempo = tiempoDeJuego(cliente.pid)
    if (tiempo) partes.push(tiempo === "ahora" ? "recién abierto" : tiempo)
    if (partes.length) texto.append(etiqueta(partes.join(" · "), ["fj-meta"]))
    fila.append(texto)

    if (lista.length > 1) {
      // Círculos sobre el índice «i/N»: uno por juego, el visible resaltado. Con muchos juegos
      // ya no se leen como puntos, y queda solo el índice.
      const indicador = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 3, valign: Gtk.Align.CENTER })
      if (lista.length <= MAX_PUNTOS_JUEGO) {
        const puntos = new Gtk.Box({ cssClasses: ["fj-puntos"], spacing: 4, halign: Gtk.Align.CENTER })
        lista.forEach((_, i) => puntos.append(new Gtk.Box({ cssClasses: ["fj-punto", ...(i === indice ? ["activo"] : [])] })))
        indicador.append(puntos)
      }
      indicador.append(etiqueta(`${indice + 1}/${lista.length}`, ["fj-mas"], { ...SIN_RECORTE, halign: Gtk.Align.CENTER }))
      fila.append(indicador)
    }
    fila.append(new Gtk.Image({ iconName: "go-next-symbolic", pixelSize: 12, cssClasses: ["fj-ir"] }))
    boton.set_child(fila)
    direccionActual = String(cliente.address ?? "")
  }

  let direccionActual = ""
  boton.connect("clicked", () => {
    const direccion = direccionActual
    if (!direccion) return
    hidePanel()
    enfocarVentana(direccion)
  })

  const rueda = new Gtk.EventControllerScroll({
    flags: Gtk.EventControllerScrollFlags.BOTH_AXES | Gtk.EventControllerScrollFlags.DISCRETE,
  })
  rueda.connect("scroll", (_c, dx, dy) => {
    const lista = clientesJuego.get()
    const d = Math.abs(dx) > Math.abs(dy) ? dx : dy
    if (d === 0 || lista.length < 2) return false
    const i = lista.indexOf(elegido(lista))
    seleccion = normalizarDireccion(lista[(i + (d > 0 ? 1 : -1) + lista.length) % lista.length].address)
    reconstruir()
    return true
  })
  tarjeta.add_controller(rueda)

  // Cada apertura de Orion, y cada cambio de foco, vuelven al juego en foco (se registran antes
  // que la reconstrucción perezosa, así esta ya ve la selección limpia).
  onCleanup(orionVisible.subscribe(() => { if (orionVisible.get()) seleccion = null }))
  onCleanup(clienteJuegoEnFoco.subscribe(() => { seleccion = null }))
  return conReconstruccionPerezosa(tarjeta, reconstruir, [clientesJuego, clienteJuegoEnFoco])
}
