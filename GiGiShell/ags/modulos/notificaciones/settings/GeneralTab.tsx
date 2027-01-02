import AjustePopupsConversacion from "../../ajustes/personalizacion/AjustePopupsConversacion.tsx"
import { Gtk } from "ags/gtk4"
import AutoDndSetting from "../../ajustes/AutoDndSetting"
import DuracionPopupsSetting from "../../ajustes/DuracionPopupsSetting"
import protegido from "../../ajustes/componentes/protegido.tsx"

/** Preferencias generales que afectan a la entrega de los avisos. */
export default function GeneralTab() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={10} hexpand>
      {protegido("duración de notificaciones", () => <DuracionPopupsSetting />)}
      {protegido("no molestar automático", () => <AutoDndSetting />)}
      {protegido("popup de conversación", () => <AjustePopupsConversacion />)}
    </box>
  )
}
