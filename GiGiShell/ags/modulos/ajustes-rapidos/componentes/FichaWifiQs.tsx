import { Gtk } from "ags/gtk4"
import { createBinding } from "ags"
import TextoAcotadoQs from "./TextoAcotadoQs"
import { bandaWifi, canalWifi, velocidadMaxima } from "../listaWifi"

function Dato({ etiqueta, valor }: { etiqueta: string, valor: any }) {
  return (
    <box spacing={6} hexpand>
      <label cssClasses={["qs-wifi-info-label"]} label={etiqueta} />
      <TextoAcotadoQs cssClasses={["qs-wifi-info-value"]} label={valor} />
    </box>
  )
}

/** Ficha desplegable de una red (banda, canal, señal, seguridad, velocidad máxima y BSSID).
 *
 * Es de un punto de acceso concreto, no de la red: con bandas o repetidores distintos, los datos
 * son los del AP que la fila representa. La señal se enlaza a `strength` (propiedad GObject), no
 * se lee una vez: la ficha puede estar abierta mientras NetworkManager la actualiza. Los valores
 * van con elipsis (`TextoAcotadoQs`) por la misma razón que el resto de la fila: un texto largo
 * no debe fijar el ancho mínimo de toda la lista. */
export default function FichaWifiQs({ ap, seguridad }: { ap: any, seguridad: string }) {
  const intensidad = createBinding(ap, "strength")
  const canal = canalWifi(ap.frequency)
  return (
    <box cssClasses={["qs-wifi-info-section"]} orientation={Gtk.Orientation.VERTICAL} spacing={4}>
      <box homogeneous spacing={10}>
        <Dato etiqueta="Banda" valor={bandaWifi(ap.frequency)} />
        <Dato etiqueta="Canal" valor={canal === null ? "—" : String(canal)} />
      </box>
      <box homogeneous spacing={10}>
        <Dato etiqueta="Señal" valor={intensidad((v: number) => `${v ?? 0}%`)} />
        <Dato etiqueta="Máx." valor={velocidadMaxima(ap.maxBitrate)} />
      </box>
      <Dato etiqueta="Seguridad" valor={seguridad} />
      <Dato etiqueta="BSSID" valor={ap.bssid ?? "—"} />
    </box>
  )
}
