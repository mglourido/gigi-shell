import { Gtk } from "ags/gtk4"
import QsRowLabel from "./QsRowLabel"
import TextoAcotadoQs from "./TextoAcotadoQs"
import { formatearVelocidadEnlace, type ConexionEthernet } from "../../../servicios/red/estadoEthernet"

export const GLIFO_ETHERNET = "󰈀"   // nf-md-ethernet

/** Fila de una conexión Ethernet activa en la lista de redes.
 *
 * Misma píldora que una red Wi-Fi conectada, pero sin barras de señal ni candado:
 * un cable no tiene intensidad ni contraseña. No es un botón porque no hay nada
 * que elegir: el cable ya está conectado. */
export default function FilaEthernetQs({ conexion }: { conexion: ConexionEthernet }) {
  const velocidad = formatearVelocidadEnlace(conexion.velocidad)
  return (
    <box cssClasses={["qs-wifi-item", "active", "qs-ethernet-item"]}>
      <QsRowLabel
        icon={<label cssClasses={["qs-wifi-icon", "qs-ethernet-icon"]} label={GLIFO_ETHERNET} valign={Gtk.Align.CENTER} />}
        title={conexion.nombre}
        subtitle={
          <TextoAcotadoQs
            cssClasses={["qs-wifi-sec"]}
            label={["Ethernet", conexion.interfaz, velocidad].filter(Boolean).join(" · ")}
          />
        }
      />
    </box>
  )
}
