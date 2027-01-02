import { For, createState } from "ags"
import { Gtk } from "ags/gtk4"
import { crearCicloVida } from "../../../../utilidades/cicloVida"
import { crearObservadorConexion, type EstadoConexion } from "../../../../servicios/red/conectividad"
import { refrescarEstadoWifi } from "../../../../servicios/red/estadoWifi"
import { barrasActivas } from "../../../../servicios/red/barrasSenal"
import { clasesBarraRed } from "./datosRed"
import type { EstadoVisibilidadBarra } from "../../../../estado/visibilidadBarra"
import { tituloBarra } from "../../componentes/tituloBarra"

const GLIFO_ETHERNET = "󰈀"
const INDICES_BARRAS = [0, 1, 2, 3]

function tituloConexion({ tipo, calidad, ssid }: EstadoConexion) {
  const sufijo = calidad === "portal" ? " · Inicia sesión (portal cautivo)"
    : calidad === "limited" ? " · Sin internet" : ""
  if (tipo === "wired") return `Ethernet${sufijo}`
  if (tipo === "wifi") return `${ssid || "Wi-Fi"}${sufijo}`
  return "Sin conexión"
}

export default function Red({ visibilidad }: { visibilidad: EstadoVisibilidadBarra }) {
  const cicloVida = crearCicloVida()
  const conexion = crearObservadorConexion()
  const inicial = conexion.leer()
  const [instantanea, establecerInstantanea] = createState(inicial)
  const [cantidadBarras, establecerCantidadBarras] = createState(
    inicial.tipo === "wifi" ? barrasActivas(inicial.intensidad) : 0,
  )
  const sincronizar = () => {
    const dato = conexion.leer()
    establecerInstantanea(dato)
    establecerCantidadBarras(dato.tipo === "wifi" ? barrasActivas(dato.intensidad) : 0)
  }
  // Al revelar la barra, `refrescar` llega antes que `visible` (ver `estadoIndicadorVolumen.ts`).
  cicloVida.suscribir(visibilidad.refrescar, () => {
    if (visibilidad.refrescar.get()) { refrescarEstadoWifi(); sincronizar() }
  })
  conexion.suscribir(cicloVida, () => { if (visibilidad.refrescar.get()) sincronizar() })

  return (
    <box
      cssClasses={instantanea((dato) => ["network", dato.tipo === "wired" ? "wired" : dato.calidad])}
      valign={Gtk.Align.CENTER}
      $={(self: Gtk.Widget) => tituloBarra(self, instantanea(tituloConexion))}
      visible={instantanea((dato) => dato.tipo !== "none")}
    >
      <box
        cssClasses={instantanea((dato) => dato.tipo === "none" ? ["network-bars", "offline"] : ["network-bars"])}
        spacing={1}
        valign={Gtk.Align.CENTER}
        visible={instantanea((dato) => dato.tipo !== "wired")}
      >
        <For each={() => INDICES_BARRAS}>
          {(indice) => (
            <box
              cssClasses={cantidadBarras((cantidad) => clasesBarraRed(indice, cantidad))}
              valign={Gtk.Align.END}
            />
          )}
        </For>
      </box>
      <label cssClasses={["network-wired-glyph"]} label={GLIFO_ETHERNET} visible={instantanea((dato) => dato.tipo === "wired")} />
      <label
        cssClasses={["network-status-glyph"]}
        label="󰀦"
        visible={instantanea((dato) => dato.calidad === "portal" || dato.calidad === "limited")}
      />
    </box>
  )
}
