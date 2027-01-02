import { Gtk, Gdk } from "ags/gtk4"
import { crearCicloVida } from "../../../../utilidades/cicloVida"
import { crearEstadoIndicadorVolumen } from "../../../../servicios/multimedia/estadoIndicadorVolumen"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import { tituloBarra } from "../../componentes/tituloBarra"

export default function Volumen({ visibilidad }: { visibilidad: EstadoVisibilidadBarra }) {
  const cicloVida = crearCicloVida()
  const estado = crearEstadoIndicadorVolumen(visibilidad)
  if (!estado) return (<box />)
  const { icon, appearance, tooltip, slashed } = estado

  // Diagonal (esquina inferior-izq → superior-der) sobre el icono de cascos.
  // Trazo con "recorte": primero una línea del color del bar (efecto de corte) y
  // encima la línea clara, para que se lea nítida sobre el glifo.
  const slashArea = new Gtk.DrawingArea()
  slashArea.set_can_target(false)          // no roba clic/scroll del botón
  slashArea.set_halign(Gtk.Align.FILL)
  slashArea.set_valign(Gtk.Align.FILL)
  slashArea.set_visible(slashed.get())
  slashArea.set_draw_func((_a, cr, width, height) => {
    // Diagonal corta y centrada sobre el glifo (no de esquina a esquina).
    const cx = width / 2, cy = height / 2
    const r = Math.min(width, height) * 0.42    // media longitud del trazo
    const u = Math.SQRT1_2                       // dirección ↙→↗ normalizada
    const x0 = cx - r * u, y0 = cy + r * u, x1 = cx + r * u, y1 = cy - r * u
    // Banda diagonal como paralelogramo relleno (evita depender de stroke).
    const band = (half: number) => {
      const dx = x1 - x0, dy = y1 - y0
      const len = Math.hypot(dx, dy) || 1
      const nx = (-dy / len) * half, ny = (dx / len) * half
      cr.moveTo(x0 + nx, y0 + ny)
      cr.lineTo(x1 + nx, y1 + ny)
      cr.lineTo(x1 - nx, y1 - ny)
      cr.lineTo(x0 - nx, y0 - ny)
      cr.closePath()
      cr.fill()
    }
    // recorte con el color del bar (#08080c) y encima la línea clara
    cr.setSourceRGBA(8 / 255, 8 / 255, 12 / 255, 1);          band(1.5)
    cr.setSourceRGBA(226 / 255, 226 / 255, 226 / 255, 0.9);   band(0.8)
  })
  cicloVida.suscribir(slashed, () => { slashArea.set_visible(slashed.get()); slashArea.queue_draw() })

  return (
    <button
      cssClasses={appearance((state) => state === "no-output"
        ? ["volume", "no-output"]
        : state === "muted" ? ["volume", "bt-muted"] : ["volume"])}
      $={(self: Gtk.Widget) => tituloBarra(self, tooltip)}
    >
      <Gtk.GestureClick
        button={Gdk.BUTTON_SECONDARY}
        onPressed={estado.alternarSilencio}
      />
      <Gtk.Overlay $={(self) => { self.add_overlay(slashArea) }}>
        <label
          cssClasses={appearance((state) => state === "muted" ? ["icon-muted"] : [])}
          label={icon}
        />
      </Gtk.Overlay>
      <Gtk.EventControllerScroll
        flags={Gtk.EventControllerScrollFlags.VERTICAL}
        onScroll={(_self, _dx, dy) => estado.desplazar(dy)}
      />
    </button>
  )
}
