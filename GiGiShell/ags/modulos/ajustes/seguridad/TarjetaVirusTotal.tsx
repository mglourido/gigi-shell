// Clave de VirusTotal: con ella, cada archivo se consulta allí por su huella antes que con ClamAV.

import { createComputed, createState } from "ags"
import { Gtk } from "ags/gtk4"
import { BotonAjustes, EntradaTextoAjustes, FilaAjuste, TarjetaAjustes, TextoInformativo } from "../componentes"
import { vivo } from "../../../servicios/seguridad/antivirus"
import {
  comprobandoClave, errorClave, guardarClave, quitarClave, sincronizarVirustotal, virustotalActivo,
} from "../../../servicios/seguridad/virustotal"
import textos from "../../../textos/ajustes/seguridad.json" with { type: "json" }

const t = textos.virustotal

export default function TarjetaVirusTotal() {
  sincronizarVirustotal()
  const [clave, establecerClave] = createState("")
  let entrada: Gtk.Entry | null = null
  const guardar = async () => {
    if (await guardarClave(clave.get())) entrada?.set_text("")
  }
  const problema = createComputed(() => {
    const motivo = vivo()?.virustotal
    return virustotalActivo() && motivo ? t.problemas[motivo] : ""
  })
  return (
    <TarjetaAjustes titulo={t.titulo} icono="󰒙"
      detalle={<label cssClasses={["sp-field-value"]} hexpand halign={Gtk.Align.END}
        label={virustotalActivo((a) => a ? t.activo : t.inactivo)} />}>
      <box cssClasses={["dev-row"]}>
        <TextoInformativo label={t.descripcion} halign={Gtk.Align.START} wrap maxWidthChars={62} xalign={0} />
      </box>
      <box cssClasses={["dev-row"]} visible={problema((p) => p !== "")}>
        <TextoInformativo cssClasses={["av-destacado", "aviso"]} label={problema} wrap maxWidthChars={62} xalign={0} />
      </box>
      <box orientation={Gtk.Orientation.VERTICAL} visible={virustotalActivo((a) => !a)}>
        <FilaAjuste titulo={t.clave}>
          <EntradaTextoAjustes placeholderText={t.placeholder} visibility={false}
            $={(self: Gtk.Entry) => { entrada = self }}
            sensitive={comprobandoClave((c) => !c)}
            onChanged={(e: Gtk.Entry) => establecerClave(e.get_text())} onActivate={guardar} />
        </FilaAjuste>
        <box cssClasses={["dev-row"]} spacing={8}>
          <label cssClasses={["account-notice", "error"]} label={errorClave} visible={errorClave((e) => e !== "")}
            halign={Gtk.Align.START} wrap xalign={0} />
          <box hexpand />
          <BotonAjustes variante="principal" label={comprobandoClave((c) => c ? t.comprobando : t.guardar)}
            sensitive={createComputed(() => !comprobandoClave() && clave().trim() !== "")} onClicked={guardar} />
        </box>
      </box>
      <box cssClasses={["dev-row"]} halign={Gtk.Align.END} visible={virustotalActivo}>
        <BotonAjustes label={t.quitar} onClicked={quitarClave} />
      </box>
    </TarjetaAjustes>
  )
}
