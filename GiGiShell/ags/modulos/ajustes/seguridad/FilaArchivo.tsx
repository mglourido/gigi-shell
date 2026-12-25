import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import type { Accessor } from "ags"
import { TextoInformativo } from "../componentes"
import { iconoFichero } from "../../../utilidades/iconoFichero"
import { carpetaCorta, nombreArchivo } from "../../guardian/rutas"

export function IconoArchivo({ ruta, carpeta = false, tamano = 24 }: { ruta: string; carpeta?: boolean; tamano?: number }) {
  const icono = carpeta ? null : iconoFichero(nombreArchivo(ruta))
  return icono
    ? <image gicon={icono} pixelSize={tamano} valign={Gtk.Align.CENTER} />
    : <image iconName={carpeta ? "folder" : "text-x-generic"} pixelSize={tamano} valign={Gtk.Align.CENTER} />
}

/** Fila de un archivo en las listas del antivirus: icono de su tipo, nombre, carpeta, una línea
 *  de datos, otra opcional que destaca, y los botones que se le pasen. */
export default function FilaArchivo({ ruta, carpeta = false, datos, destacado, claseDestacado = "aviso", children }: {
  ruta: string
  carpeta?: boolean
  datos: string | Accessor<string>
  destacado?: string
  claseDestacado?: "aviso" | "amenaza" | "resuelta"
  children?: any
}) {
  return (
    <box spacing={12} hexpand>
      <IconoArchivo ruta={ruta} carpeta={carpeta} />
      <box orientation={Gtk.Orientation.VERTICAL} spacing={2} hexpand valign={Gtk.Align.CENTER}>
        <label cssClasses={["sp-field-label"]} label={nombreArchivo(ruta)} xalign={0}
          ellipsize={Pango.EllipsizeMode.MIDDLE} maxWidthChars={44} />
        <TextoInformativo label={carpetaCorta(ruta)} wrap={false} ellipsize={Pango.EllipsizeMode.MIDDLE} maxWidthChars={52} />
        {destacado ? <TextoInformativo cssClasses={["av-destacado", claseDestacado]} label={destacado} /> : <box visible={false} />}
        <TextoInformativo label={datos} />
      </box>
      <box spacing={6} valign={Gtk.Align.CENTER}>{children}</box>
    </box>
  )
}
