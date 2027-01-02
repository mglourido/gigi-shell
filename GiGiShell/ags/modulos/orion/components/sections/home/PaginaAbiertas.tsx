import { Gtk, Gdk } from "ags/gtk4"
import { createState } from "ags"
import { orionVisible, showAppContext } from "../../../state"
import { idEscritorioEnfocado } from "../../../../../servicios/escritorios/escritorioEnfocado"
import { crearIconoApp } from "../../shared/tarjetaApp"
import { vaciarCaja } from "../../shared/gtkUtils"
import { suscribirDatosEscritorios, obtenerHyprland } from "../../../../../servicios/escritorios/controlador"
import { filtrarVentanasDeUsuario } from "../../../../../servicios/ventanas/emergentesX11"
import { obtenerEntradaEscritorio } from "../../../../../servicios/aplicaciones/entradasEscritorio"
import { obtenerIconosClientesEscritorio } from "../../../../../servicios/escritorios/iconos"
import type { IconoClienteEscritorio } from "../../../../../servicios/escritorios/modelo"
import { SIN_RECORTE, conReconstruccionPerezosa, etiqueta } from "./utilidadesFranja"

const hypr = obtenerHyprland()

// ── Página del carrusel: Abiertas ────────────────────────────────────────────
// Las ventanas abiertas AHORA, una fila por (escritorio, app): tres Firefox en el
// escritorio 2 son UNA fila, y un Firefox en el 2 y otro en el 5 son dos. Si la
// fila tiene una sola ventana, la fila entera es el botón; si agrupa varias, los
// botones son los iconos de la app, uno por ventana y a la izquierda. Lo que se abre es
// el menú lateral de siempre, con acciones de ventana (ver `RightPanel.tsx`).
//
// TODO(vista previa): al pasar el ratón por una fila o por el botón de una
// ventana se debería enseñar una miniatura de ESA ventana. Hoy Hyprland no nos
// da una captura por ventana que sirva aquí (y `grim` solo captura salidas
// enteras), así que queda pendiente para cuando lo permita. El sitio para
// engancharlo es `filaVentanas`: el hover de `principal` y de cada botón de ventana.
//
// Coste: las señales de Hyprland solo se escuchan con Orion ABIERTO (el
// controlador compartido de la barra, `suscribirDatosEscritorios`), y la lista
// solo se reconstruye si cambia de verdad (firma por escritorio, clase y
// direcciones): con `follow_mouse`, cruzar el ratón entre ventanas avisa sin que
// haya nada nuevo que pintar.

interface GrupoVentanas {
  clave: string
  escritorioId: number
  escritorio: string
  nombre: string
  ventanas: { cliente: any; icono: IconoClienteEscritorio }[]
}

const [gruposVentanas, setGruposVentanas] = createState<GrupoVentanas[]>([])
export const [hayVentanas, setHayVentanas] = createState(false)
let firmaVentanas = ""

function etiquetaEscritorioDe(ws: any): string {
  const id = Number(ws?.id ?? 0)
  if (id > 0) return String(id)
  return String(ws?.name ?? "").replace(/^special:/, "") || "especial"
}

function calcularGruposVentanas() {
  const clientes = filtrarVentanasDeUsuario(hypr.get_clients() as any[]).filter((c: any) => !!c.class)
  const iconos = obtenerIconosClientesEscritorio(clientes as any)
  const porDireccion = new Map(iconos.map(i => [i.direccion, i]))
  const grupos = new Map<string, GrupoVentanas>()
  for (const c of clientes) {
    const ws = c.workspace
    const icono = porDireccion.get(c.address)
    if (!icono) continue
    const clave = `${ws?.id ?? 0}|${String(c.class).toLowerCase()}`
    let g = grupos.get(clave)
    if (!g) {
      g = {
        clave, escritorioId: Number(ws?.id ?? 0), escritorio: etiquetaEscritorioDe(ws),
        nombre: obtenerEntradaEscritorio(c)?.nombre || String(c.class),
        ventanas: [],
      }
      grupos.set(clave, g)
    }
    g.ventanas.push({ cliente: c, icono })
  }
  // El escritorio en el que estás primero; luego por número (especiales al final).
  const aqui = idEscritorioEnfocado(hypr) ?? 0
  const orden = (id: number) => id === aqui ? -1 : id > 0 ? id : 1000 - id
  const lista = [...grupos.values()].sort((a, b) =>
    orden(a.escritorioId) - orden(b.escritorioId) || a.nombre.localeCompare(b.nombre))
  const firma = `${aqui}#` + lista.map(g => `${g.clave}:${g.ventanas.map(v => v.cliente.address).join(",")}`).join(";")
  setHayVentanas(lista.length > 0)
  if (firma === firmaVentanas) return
  firmaVentanas = firma
  setGruposVentanas(lista)
}

let bajaEscritorios: (() => void) | null = null
orionVisible.subscribe(() => {
  if (orionVisible.get()) {
    if (!bajaEscritorios) bajaEscritorios = suscribirDatosEscritorios(calcularGruposVentanas)
  } else if (bajaEscritorios) {
    bajaEscritorios()
    bajaEscritorios = null
  }
})

function iconoVentana(icono: IconoClienteEscritorio, tam: number): Gtk.Widget {
  if (icono.esGlifo) return new Gtk.Label({ label: icono.icono, cssClasses: ["fa-glifo"] })
  return crearIconoApp(icono.iconoGio, icono.icono, tam)
}

function abrirFichaVentana(g: GrupoVentanas, v: GrupoVentanas["ventanas"][number]) {
  showAppContext({
    id: `ventana:${v.cliente.address}`,
    name: g.nombre,
    iconName: v.icono.esGlifo ? "application-x-executable" : v.icono.icono,
    gicon: v.icono.iconoGio,
    execRaw: "", execName: String(v.cliente.class ?? ""), appId: `ventana:${v.cliente.address}`,
    launch: () => {},
    ventana: {
      direccion: String(v.cliente.address),
      // El título se lee al abrir la ficha, no al construir la fila: cambia sin
      // parar (pestañas, pistas) y no forma parte de la firma de la lista.
      titulo: String(v.cliente.title ?? ""),
      escritorio: g.escritorio,
    },
  })
}

function filaVentanas(g: GrupoVentanas): Gtk.Widget {
  const info = () => {
    const caja = new Gtk.Box({ spacing: 8, hexpand: true })
    caja.append(etiqueta(g.nombre, ["fh-titulo"], { hexpand: true }))
    caja.append(etiqueta(`workspace ${g.escritorio}`, ["fa-escritorio"], { ...SIN_RECORTE, xalign: 1 }))
    return caja
  }

  // UNA ventana: la fila entera es el botón (icono + nombre + escritorio).
  if (g.ventanas.length === 1) {
    const v = g.ventanas[0]
    const boton = new Gtk.Button({ cssClasses: ["fh-fila"], hexpand: true })
    const cuerpo = new Gtk.Box({ spacing: 8 })
    const icono = new Gtk.Box({ cssClasses: ["fh-icono"], valign: Gtk.Align.CENTER })
    icono.append(iconoVentana(v.icono, 18))
    cuerpo.append(icono)
    cuerpo.append(info())
    boton.set_child(cuerpo)
    boton.set_tooltip_text(String(v.cliente.title || g.nombre))
    boton.connect("clicked", () => abrirFichaVentana(g, v))
    return boton
  }

  // VARIAS: los botones son los iconos, uno por ventana y a la izquierda; el
  // nombre y el escritorio son solo rótulo. (Nada de botones dentro de un botón:
  // el clic llegaría a los dos, como pasó con las flechas de "Sonando".)
  const fila = new Gtk.Box({ cssClasses: ["fa-fila-varias"], spacing: 6, hexpand: true })
  const botones = new Gtk.Box({ cssClasses: ["fa-ventanas"], spacing: 2, valign: Gtk.Align.CENTER })
  for (const v of g.ventanas) {
    const b = new Gtk.Button({ cssClasses: ["fa-ventana"], valign: Gtk.Align.CENTER })
    b.set_child(iconoVentana(v.icono, 16))
    b.set_tooltip_text(String(v.cliente.title || g.nombre))
    b.connect("clicked", () => abrirFichaVentana(g, v))
    botones.append(b)
  }
  fila.append(botones)
  fila.append(info())
  return fila
}

export default function PaginaAbiertas(): Gtk.Widget {
  const lista = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, cssClasses: ["fh-lista"], spacing: 2 })
  // Desplazable: con la barra en modo EXTERNAL el ScrolledWindow no atiende la
  // rueda él mismo, lo hace este controlador. Si la lista cabe entera, no se queda
  // nada y el carrusel cambia de página como en cualquier otra. Si no cabe:
  //   - RATÓN: se la queda siempre, también en los bordes. El carrusel cambia de
  //     página con la rueda en toda la tarjeta, y soltarla al llegar al final
  //     haría saltar de página a quien solo bajaba por la lista; para salir con la
  //     rueda está la cabecera.
  //   - TOUCHPAD: en los bordes la deja pasar, y el gesto cambia de página.
  const desplazable = new Gtk.ScrolledWindow({ vexpand: true, hexpand: true })
  desplazable.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.EXTERNAL)
  desplazable.set_propagate_natural_height(false)
  desplazable.set_child(lista)
  const rueda = new Gtk.EventControllerScroll({ flags: Gtk.EventControllerScrollFlags.VERTICAL })
  rueda.connect("scroll", (c, _dx, dy) => {
    const adj = desplazable.get_vadjustment()
    const max = adj.get_upper() - adj.get_page_size()
    if (dy === 0 || max <= 0) return false
    const valor = adj.get_value()
    if ((dy > 0 && valor >= max - 0.5) || (dy < 0 && valor <= 0.5)) {
      const evento = c.get_current_event() as Gdk.ScrollEvent | null
      return evento?.get_unit() === Gdk.ScrollUnit.WHEEL
    }
    adj.set_value(Math.max(0, Math.min(max, valor + dy * 26)))
    return true
  })
  desplazable.add_controller(rueda)

  function reconstruir() {
    vaciarCaja(lista)
    for (const g of gruposVentanas.get()) lista.append(filaVentanas(g))
  }
  conReconstruccionPerezosa(lista, reconstruir, [gruposVentanas])
  return desplazable
}
