import { Gtk } from "ags/gtk4"
import { onCleanup } from "ags"
import { conectarOActualizar } from "./controlador.ts"
import { estadoSync, type EstadoSincronizacion } from "./sincronizacion.ts"

function textoEstado(estado: EstadoSincronizacion): string {
  switch (estado.fase) {
    case "sin-configurar": return "Google sin conectar"
    case "sincronizando": return "Sincronizando…"
    case "sin-conexion": return "Sin conexión"
    case "error": return `Error: ${estado.mensaje}`
    case "actualizado": return estado.cuando === 0 ? "Google conectado" : "Actualizado"
  }
}

export function EstadoGoogle(): Gtk.Widget {
  const etiqueta = new Gtk.Label({ label: "" })
  etiqueta.set_css_classes(["cal-google-chip"])

  const boton = new Gtk.Button()
  boton.set_css_classes(["cal-icon-btn"])
  boton.set_child(etiqueta)
  boton.connect("clicked", conectarOActualizar)

  function pintar() {
    const estado = estadoSync.get()
    etiqueta.set_label(
      estado.fase === "sincronizando" ? "󰑓"
        : estado.fase === "sin-configurar" ? "󰃭"
        : estado.fase === "sin-conexion" ? "󰤭"
        : estado.fase === "error" ? "󰀪"
        : "󰄬",
    )
    boton.set_tooltip_text(
      estado.fase === "sin-configurar"
        ? "Google Calendar no está conectado.\nPulsa para conectar una cuenta"
        : `${textoEstado(estado)}\nPulsa para actualizar`,
    )
    boton.set_css_classes(
      estado.fase === "error" || estado.fase === "sin-conexion"
        ? ["cal-icon-btn", "aviso"]
        : ["cal-icon-btn"],
    )
  }

  const baja = estadoSync.subscribe(pintar)
  onCleanup(() => {
    if (typeof baja === "function") baja()
  })
  pintar()

  return boton as unknown as Gtk.Widget
}
