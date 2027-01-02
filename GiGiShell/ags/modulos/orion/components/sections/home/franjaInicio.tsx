// Franja de Inicio, fuera del viewport desplazable. NavSections descuenta
// `alturaFranjaInicio` cuando aparece o se retira el piso de reproducción y juegos.
// Ver «La franja de Inicio» en el CLAUDE.md de Orion.

import { Gtk } from "ags/gtk4"
import type Gio from "gi://Gio"
import GioUnix from "gi://GioUnix?version=2.0"
import GLib from "gi://GLib"
import Pango from "gi://Pango"
import { createState, onCleanup } from "ags"
import { orionVisible, activeSection, setSection, hidePanel, showAppContext } from "../../../state"
import {
  currentWallpaper,
  currentGroup,
  wallpapersConfig,
  applyRandom,
} from "../../../data/wallpaperConfig"
import {
  variantesDe,
  franjaActual,
  minutosDe,
  aMinutos,
  vigente,
  type Grupo,
} from "../../../data/wallpaperSchedule"
import { historial, borrarHistorial, registrarAtajo, type EntradaHistorial } from "../../../data/historial"
import { tiempoRelativo } from "../../../data/historial.modelo"
import { launchApp } from "../../../data/launch"
import { extractBin } from "../../../data/appResolver"
import { miniatura, nombreDe } from "../rice/comunes"
import { crearIconoApp } from "../../shared/tarjetaApp"
import { activarDobleClic } from "../../shared/dobleClic"
import { vaciarCaja } from "../../shared/gtkUtils"
import { mostrarEnBusqueda } from "../../shell/SearchBar"
import { clientesJuego } from "../../../../../servicios/juegos/registro"
import { reproductoresMultimedia } from "../../../../../servicios/multimedia/mpris"
import {
  notifications,
  openNotifPanel,
  getAppIcon,
  type StoredNotification,
} from "../../../../notificaciones/store"
import { closeAllPanels } from "../../../../../estado/shell"
import { orionNotisApps } from "../../../../ajustes/preferences"
import Carrusel from "./CarruselFranja"
import PaginaAbiertas, { hayVentanas } from "./PaginaAbiertas"
import TarjetaJugando from "./TarjetaJugando"
import { TarjetaSonando, repartoSonando } from "./TarjetaSonando"
import { SIN_RECORTE, cajaFija, conReconstruccionPerezosa, etiqueta, hayJuegos, hayPisoAhora } from "./utilidadesFranja"

// Dos pisos: arriba lo que está pasando AHORA (Sonando / Jugando ahora), que
// solo aparece si hay algo; abajo Tema + Reciente, que están siempre.
const ALTO_PISO_TEMA = 101
// La tarjeta «Sonando» apila cabecera, título, artista, progreso y controles junto
// a la carátula (issue #330): ~81 px de columna + el marco de `.fx-tarjeta` (12),
// con unos píxeles de holgura: la caja del piso RECORTA lo que sobresalga.
const ALTO_PISO_AHORA = 96
const SEPARACION_PISOS = 7
// Relleno vertical de `.fi-contenedor` (7 + 4).
const RELLENO_FRANJA = 11

// Ancho útil de la columna de Orion (660 px) menos el relleno de `.fi-contenedor`.
// La franja NO puede proponer su ancho natural: las filas son homogéneas (cada
// mitad pide el natural de la más ancha), y un nombre de fondo largo o una fila
// del historial bastaban para ensanchar la layer entera de Orion — que no vuelve
// a encogerse sola. Y lo mismo en vertical: `NavSections` descuenta exactamente
// `alturaFranjaInicio` del viewport de Inicio, así que si la franja pidiera un
// píxel más, el panel entero crecería.
const ANCHO_FRANJA = 640

const altoContenido = () => ALTO_PISO_TEMA + (hayPisoAhora() ? ALTO_PISO_AHORA + SEPARACION_PISOS : 0)

/**
 * Alto total de la franja. Es ESTADO porque el piso de arriba va y viene, y
 * `NavSections` lo resta del viewport de Inicio: la franja crece a costa de las
 * apps favoritas y la layer de Orion mantiene su tamaño.
 */
const [alturaFranjaInicio, setAlturaFranjaInicio] = createState(altoContenido() + RELLENO_FRANJA)
export { alturaFranjaInicio }
// Con Orion cerrado no se recalcula: el alto solo sirve para maquetar el panel,
// y cada reproductor o juego que aparece movería el tamaño de una ventana que
// nadie ve (y, en cadena, el viewport de `NavSections`). Al abrir se recalcula
// antes del primer frame (esta suscripción es de módulo, anterior a la de la
// animación de entrada de `Orion.tsx`).
const recalcularAltura = () => {
  if (orionVisible.get()) setAlturaFranjaInicio(altoContenido() + RELLENO_FRANJA)
}
clientesJuego.subscribe(recalcularAltura)
reproductoresMultimedia.subscribe(recalcularAltura)
orionVisible.subscribe(recalcularAltura)

// ── Geometría de la pila de miniaturas ────────────────────────────────────────
// La carta de delante abajo a la izquierda y las de detrás asomando hacia arriba
// a la derecha, cada una un poco más girada: se lee como un mazo sin tener que
// explicarlo. Un fondo suelto es una sola carta, centrada en el mismo hueco.
// 120×68 (16:9) con la pila entera en 134×80: cabe en el piso de 101 px (`ALTO_PISO_TEMA`) menos el
// marco y el relleno de la tarjeta (~87 px) y deja ~3 px de aire arriba y abajo.
const CARTA_W = 120
const CARTA_H = 68
const PASO_X = 7
const PASO_Y = 6
const MAX_DETRAS = 2
const PILA_W = CARTA_W + PASO_X * MAX_DETRAS
const PILA_H = CARTA_H + PASO_Y * MAX_DETRAS

const FILAS_HISTORIAL = 3

// ── Utilidades ────────────────────────────────────────────────────────────────

/** "atardecer_neon-2" → "Atardecer neon 2". El nombre de fichero es lo único que hay. */
function nombreBonito(path: string): string {
  const base = nombreDe(path).replace(/[_\-.]+/g, " ").replace(/\s+/g, " ").trim()
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : "Fondo"
}

/** Próximo inicio de tramo del grupo tras `ahora` (con vuelta al día siguiente). */
function proximoTramo(grupo: Grupo, ahora: number): string | null {
  const inicios = [...new Set(grupo.tramos.map(t => t.start))]
    .map(s => ({ s, m: aMinutos(s) }))
    .filter((x): x is { s: string; m: number } => x.m !== null)
    .sort((a, b) => a.m - b.m)
  if (inicios.length < 2) return null
  return (inicios.find(x => x.m > ahora) ?? inicios[0]).s
}

// ── Tema actual ───────────────────────────────────────────────────────────────

function carta(path: string, clases: string[]): Gtk.Widget {
  const marco = new Gtk.Box({ cssClasses: ["fi-carta", ...clases] })
  marco.set_overflow(Gtk.Overflow.HIDDEN)
  marco.append(miniatura(path, CARTA_W, CARTA_H, "fi-carta-img"))
  // `set_size_request` es solo un MÍNIMO: la Gtk.Picture pide de natural el
  // tamaño de su textura (336 px) y Gtk.Fixed asigna a cada hijo su natural,
  // así que sin tope la pila robaba ancho a la columna de texto.
  // Sin recorte: las cartas de detrás van giradas y con sombra.
  return cajaFija(marco, CARTA_W + 2, CARTA_H + 2, false)
}

/** La pila y dónde ha quedado la carta de delante (para colgarle el botón aleatorio). */
function construirPila(delante: string, detras: string[], total: number): { pila: Gtk.Fixed; x: number; y: number } {
  const pila = new Gtk.Fixed({ cssClasses: ["fi-pila"], valign: Gtk.Align.CENTER })
  pila.set_size_request(PILA_W, PILA_H)

  if (detras.length === 0) {
    const x = PASO_X * MAX_DETRAS / 2, y = PASO_Y * MAX_DETRAS / 2
    pila.put(carta(delante, ["sola"]), x, y)
    return { pila, x, y }
  }

  // Gtk.Fixed pinta en orden de inserción: primero la más lejana.
  const capas = detras.slice(0, MAX_DETRAS)
  for (let i = capas.length; i >= 1; i--) {
    pila.put(carta(capas[i - 1], [`detras-${i}`]), PASO_X * i, PASO_Y * (MAX_DETRAS - i))
  }
  pila.put(carta(delante, ["delante"]), 0, PASO_Y * MAX_DETRAS)

  const insignia = new Gtk.Box({ cssClasses: ["fi-insignia"], spacing: 3 })
  insignia.append(new Gtk.Label({ label: "󰉏", cssClasses: ["fi-insignia-glifo"] }))
  insignia.append(new Gtk.Label({ label: String(total) }))
  pila.put(insignia, 5, PASO_Y * MAX_DETRAS + CARTA_H - 20)
  return { pila, x: 0, y: PASO_Y * MAX_DETRAS }
}

function TemaActual(): Gtk.Widget {
  const raiz = new Gtk.Box({ cssClasses: ["fi-tema"], spacing: 16, hexpand: true })
  raiz.set_cursor_from_name("pointer")

  // Clic en la tarjeta = ir a Temas. El botón aleatorio de dentro es un
  // GtkButton y reclama su clic, así que no llega aquí.
  const clic = new Gtk.GestureClick({ button: 1 })
  clic.connect("released", () => setSection("rice"))
  raiz.add_controller(clic)

  function reconstruir() {
    vaciarCaja(raiz)
    const cfg = wallpapersConfig.get()
    const actual = currentWallpaper.get()
    const grupo = cfg.grupos.find(g => g.id === currentGroup.get()) ?? null
    const ahora = minutosDe(new Date())

    if (!actual) {
      const vacio = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true })
      vacio.append(etiqueta("TEMA ACTUAL", ["fi-eyebrow"], SIN_RECORTE))
      vacio.append(etiqueta("Sin fondo aplicado", ["fi-nombre"]))
      vacio.append(etiqueta("Elige uno en Temas", ["fi-meta"]))
      raiz.append(vacio)
      return
    }

    const variantes = grupo ? variantesDe(grupo) : []
    const detras = variantes.filter(p => p !== actual)
    const { pila, x, y } = construirPila(actual, grupo ? detras : [], Math.max(variantes.length, 1))
    raiz.append(pila)

    const texto = new Gtk.Box({
      orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true, spacing: 3,
    })
    const cabecera = new Gtk.Box({ spacing: 8 })
    cabecera.append(etiqueta("TEMA ACTUAL", ["fi-eyebrow"], SIN_RECORTE))
    if (grupo) cabecera.append(etiqueta("COLECCIÓN", ["fi-chip"], SIN_RECORTE))
    texto.append(cabecera)

    const nombre = grupo?.nombre || nombreBonito(actual)
    texto.append(etiqueta(nombre, ["fi-nombre"]))

    if (grupo) {
      texto.append(etiqueta(
        `${variantes.length} ${variantes.length === 1 ? "fondo" : "fondos"} · ${nombreBonito(actual)}`,
        ["fi-meta"],
      ))
      const vig = vigente(grupo.tramos, ahora)
      const prox = proximoTramo(grupo, ahora)
      if (vig && prox) texto.append(etiqueta(`${vig.start} → ${prox}`, ["fi-sub"]))
    } else {
      texto.append(etiqueta("Fondo suelto", ["fi-meta"]))
      const franja = franjaActual(cfg, ahora)
      if (franja) texto.append(etiqueta(`Franja: ${franja.nombre}`, ["fi-sub"]))
    }
    raiz.append(texto)

    // Sobre la esquina de la carta de delante: fuera de la columna de texto, que
    // es la que necesita el ancho.
    const aleatorio = new Gtk.Button({ cssClasses: ["fi-aleatorio"] })
    aleatorio.set_child(new Gtk.Image({ iconName: "media-playlist-shuffle-symbolic", pixelSize: 11 }))
    aleatorio.connect("clicked", () => applyRandom())
    pila.put(aleatorio, x + CARTA_W - 24, y + 4)
  }

  return conReconstruccionPerezosa(raiz, reconstruir, [
    currentWallpaper, currentGroup, wallpapersConfig,
  ])
}

// ── Página del carrusel: Reciente ─────────────────────────────────────────────

function iconoDeApp(id: string, icono: string): Gtk.Image {
  let gicon: Gio.Icon | null = null
  try { gicon = GioUnix.DesktopAppInfo.new(id)?.get_icon() ?? null } catch (_) {}
  return crearIconoApp(gicon, icono, 18)
}

function filaHistorial(e: EntradaHistorial, ahora: number): Gtk.Widget {
  const boton = new Gtk.Button({ cssClasses: ["fh-fila"], hexpand: true })
  const fila = new Gtk.Box({ spacing: 8 })

  const icono = new Gtk.Box({ cssClasses: ["fh-icono"], valign: Gtk.Align.CENTER })
  icono.append(e.tipo === "app"
    ? iconoDeApp(e.id, e.icono)
    : new Gtk.Image({ iconName: "input-keyboard-symbolic", pixelSize: 14 }))
  fila.append(icono)

  const titulo = e.tipo === "app" ? e.nombre : (e.descripcion || e.binding)
  fila.append(etiqueta(titulo, ["fh-titulo"], {
    hexpand: true, ellipsize: Pango.EllipsizeMode.END, tooltipText: titulo,
  }))

  if (e.tipo === "atajo") {
    fila.append(etiqueta(e.binding, ["fh-tecla"], { ellipsize: Pango.EllipsizeMode.END, maxWidthChars: 14 }))
  } else if (e.accion === "fijada") {
    fila.append(etiqueta("󰐃 fijada", ["fh-accion", "fijada"]))
  } else {
    fila.append(etiqueta("abierta", ["fh-accion"]))
  }
  fila.append(etiqueta(tiempoRelativo(e.ts, ahora), ["fh-tiempo"], { xalign: 1 }))
  boton.set_child(fila)

  if (e.tipo === "atajo") {
    boton.set_tooltip_text(`Ver ${e.binding} en Atajos`)
    boton.connect("clicked", () => {
      setSection("keybinds")
      mostrarEnBusqueda(e.binding)
      // Diferido: reordenar el historial reconstruye esta misma fila, y no se
      // destruye un botón desde su propio "clicked".
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        registrarAtajo(e.binding, e.descripcion)
        return GLib.SOURCE_REMOVE
      })
    })
    return boton
  }

  // Misma convención que el resto de Orion: un clic abre la ficha, doble clic lanza.
  const identidad = { id: e.id, nombre: e.nombre, icono: e.icono }
  const lanzar = () => launchApp(e.exec, identidad)
  const estaSuprimido = activarDobleClic(boton, () => { lanzar(); hidePanel() })
  boton.connect("clicked", () => {
    if (estaSuprimido()) return
    let info: GioUnix.DesktopAppInfo | null = null
    try { info = GioUnix.DesktopAppInfo.new(e.id) } catch (_) {}
    showAppContext({
      id: e.id, name: e.nombre, iconName: e.icono || "application-x-executable",
      gicon: info?.get_icon() ?? null,
      execRaw: e.exec,
      execName: extractBin(e.exec),
      appId: e.id,
      desktopFile: info?.get_filename() ?? "",
      launch: lanzar,
    })
  })
  return boton
}

function PaginaReciente(): Gtk.Widget {
  const caja = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fh-lista"], spacing: 2 })

  function reconstruir() {
    vaciarCaja(caja)
    const lista = historial.get().slice(0, FILAS_HISTORIAL)
    if (lista.length === 0) {
      const vacio = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fh-vacio"],
        valign: Gtk.Align.CENTER, vexpand: true, spacing: 2,
      })
      vacio.append(new Gtk.Label({ label: "󰋚", cssClasses: ["fh-vacio-glifo"] }))
      vacio.append(new Gtk.Label({
        label: "Lo que abras, fijes o busques en atajos aparecerá aquí",
        cssClasses: ["fh-vacio-texto"], wrap: true, justify: Gtk.Justification.CENTER,
        maxWidthChars: 30,
      }))
      caja.append(vacio)
      return
    }
    const ahora = Date.now()
    for (const e of lista) caja.append(filaHistorial(e, ahora))
  }

  return conReconstruccionPerezosa(caja, reconstruir, [historial])
}

// ── Página del carrusel: Notificaciones ──────────────────────────────────────
// Lo que ha llegado en los últimos 5 minutos de las apps elegidas en Ajustes >
// Orion (`orionNotisApps`, por defecto WhatsApp y Discord),
// sacado del mismo almacén que el panel de notificaciones. Los avisos del propio
// sistema (`source: "system"`, los de `hypr/scripts/`) se quedan fuera: no son
// "lo que te han escrito". Sin nada reciente la página no existe (ni punto).
//
// Caducar a los 5 min no necesita sondeo: un solo temporizador armado hasta que
// vence la más antigua, y solo con Orion abierto. Cerrado no corre nada; al
// abrir se recalcula.

const VENTANA_NOTIS_MS = 5 * 60 * 1000

function notisRecientes(): StoredNotification[] {
  const desde = Date.now() - VENTANA_NOTIS_MS
  // Solo las apps elegidas en Ajustes > Orion (subcadena del nombre, minúsculas).
  const apps = orionNotisApps.get()
  return notifications.get()
    .filter(n => n.source !== "system" && n.timestamp >= desde
      && apps.some(a => String(n.appName ?? "").toLowerCase().includes(a)))
    .sort((a, b) => b.timestamp - a.timestamp)
}

const [hayNotisRecientes, setHayNotisRecientes] = createState(false)
let caducidadNotis: number | null = null

function recalcularNotisRecientes() {
  if (caducidadNotis !== null) { GLib.source_remove(caducidadNotis); caducidadNotis = null }
  // Cerrado no se filtra nada: cada notificación que llegara recorrería el
  // almacén para una página que nadie ve. Al abrir se recalcula (este mismo
  // manejador va suscrito a `orionVisible`, antes que el carrusel).
  if (!orionVisible.get()) return
  const lista = notisRecientes()
  setHayNotisRecientes(lista.length > 0)
  if (lista.length === 0) return
  const vence = lista[lista.length - 1].timestamp + VENTANA_NOTIS_MS - Date.now()
  caducidadNotis = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.max(250, vence + 50), () => {
    caducidadNotis = null
    recalcularNotisRecientes()
    return GLib.SOURCE_REMOVE
  })
}
notifications.subscribe(recalcularNotisRecientes)
orionNotisApps.subscribe(recalcularNotisRecientes)
orionVisible.subscribe(recalcularNotisRecientes)

function abrirPanelNotificaciones() {
  hidePanel()
  closeAllPanels()
  openNotifPanel()
}

function filaNotificacion(n: StoredNotification, ahora: number): Gtk.Widget {
  const boton = new Gtk.Button({ cssClasses: ["fh-fila"], hexpand: true })
  const fila = new Gtk.Box({ spacing: 8 })
  const icono = new Gtk.Box({ cssClasses: ["fh-icono"], valign: Gtk.Align.CENTER })
  icono.append(new Gtk.Label({ label: getAppIcon(n.appName), cssClasses: ["fn-glifo"] }))
  fila.append(icono)
  fila.append(etiqueta(n.appName, ["fn-app"], SIN_RECORTE))
  const texto = n.summary || n.body
  fila.append(etiqueta(texto, ["fh-titulo", ...(n.read ? [] : ["fn-nueva"])], {
    hexpand: true, tooltipText: n.body ? `${n.summary}\n${n.body}` : n.summary,
  }))
  fila.append(etiqueta(tiempoRelativo(n.timestamp, ahora), ["fh-tiempo"], { xalign: 1 }))
  boton.set_child(fila)
  boton.connect("clicked", abrirPanelNotificaciones)
  return boton
}

function PaginaNotificaciones(): Gtk.Widget {
  const caja = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fh-lista"], spacing: 2 })
  function reconstruir() {
    vaciarCaja(caja)
    const ahora = Date.now()
    for (const n of notisRecientes().slice(0, FILAS_HISTORIAL)) caja.append(filaNotificacion(n, ahora))
  }
  return conReconstruccionPerezosa(caja, reconstruir, [notifications, hayNotisRecientes, orionNotisApps])
}

// ── Montaje ───────────────────────────────────────────────────────────────────

export function FranjaInicio() {
  // Piso de arriba: lo que pasa ahora. Fila homogénea: con una sola tarjeta
  // visible, esa ocupa el ancho entero (las ocultas no cuentan). «Sonando» es
  // la excepción: nunca pasa de la mitad, y si va sola el resto es un `hueco`
  // vacío (sitio reservado para lo que se añada a su lado).
  const pisoAhora = new Gtk.Box({ cssClasses: ["fi-piso-ahora"], spacing: 8, homogeneous: true })
  const sonandoIzq = TarjetaSonando("izq")
  const sonandoDer = TarjetaSonando("der")
  const jugando = TarjetaJugando()
  const hueco = new Gtk.Box({ canTarget: false, canFocus: false })
  pisoAhora.append(sonandoIzq)
  pisoAhora.append(sonandoDer)
  pisoAhora.append(jugando)
  pisoAhora.append(hueco)

  const pisoTema = new Gtk.Box({ cssClasses: ["fi-franja"], spacing: 8, homogeneous: true })
  pisoTema.append(TemaActual())
  pisoTema.append(Carrusel([
    {
      id: "notificaciones",
      titulo: "Notificaciones",
      widget: PaginaNotificaciones(),
      accion: { icono: "preferences-system-notifications-symbolic", tooltip: "Abrir notificaciones", alPulsar: abrirPanelNotificaciones },
      hayContenido: hayNotisRecientes,
    },
    {
      id: "reciente",
      titulo: "Reciente",
      widget: PaginaReciente(),
      accion: { icono: "edit-clear-all-symbolic", tooltip: "Borrar historial", alPulsar: borrarHistorial },
    },
    {
      id: "abiertas",
      titulo: "Abiertas",
      widget: PaginaAbiertas(),
      hayContenido: hayVentanas,
      // Siempre hay ventanas: si pudiera ser la de entrada, Orion se abriría aquí
      // en vez de en Reciente. Se llega con los puntos o la rueda.
      prioritaria: { get: () => false, subscribe: () => () => {} },
    },
  ]))

  // Cada piso en su caja de alto FIJO: si el contenido de uno pidiera un píxel
  // de más, la caja vertical se lo quitaría al otro y lo cortaría por abajo.
  const cajaAhora = cajaFija(pisoAhora, ANCHO_FRANJA, ALTO_PISO_AHORA)
  const pisos = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: SEPARACION_PISOS })
  pisos.append(cajaAhora)
  pisos.append(cajaFija(pisoTema, ANCHO_FRANJA, ALTO_PISO_TEMA))
  const limite = cajaFija(pisos, ANCHO_FRANJA, altoContenido)
  limite.hexpand = true

  const sincronizarPisos = () => {
    const reparto = repartoSonando()
    sonandoIzq.visible = reparto.izq !== null
    sonandoDer.visible = reparto.der !== null
    jugando.visible = hayJuegos()
    hueco.visible = sonandoIzq.visible && !sonandoDer.visible && !jugando.visible
    cajaAhora.visible = hayPisoAhora()
    limite.queue_resize()
  }
  sincronizarPisos()
  // Igual que el alto: con Orion cerrado no se toca la maqueta; al abrir se pone
  // al día (aunque el alto no haya cambiado, puede haber cambiado QUÉ tarjeta
  // del piso de arriba se ve).
  const siAbierto = () => { if (orionVisible.get()) sincronizarPisos() }
  onCleanup(alturaFranjaInicio.subscribe(siAbierto))
  onCleanup(reproductoresMultimedia.subscribe(siAbierto))
  onCleanup(clientesJuego.subscribe(siAbierto))
  onCleanup(orionVisible.subscribe(siAbierto))

  return (
    <box
      cssClasses={["fi-contenedor"]}
      hexpand
      heightRequest={alturaFranjaInicio}
      visible={activeSection(section => section === "inicio")}
    >
      {limite as unknown as any}
    </box>
  )
}
