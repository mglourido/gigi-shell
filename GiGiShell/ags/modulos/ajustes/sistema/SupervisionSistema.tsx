import { Gtk } from "ags/gtk4"
import { AjusteInterruptor, TarjetaAjustes } from "../componentes"
import {
  batteryMonitorEnabled, setBatteryMonitorEnabled,
  tempMonitorEnabled, setTempMonitorEnabled,
  ramMonitorEnabled, setRamMonitorEnabled,
} from "../preferences"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

export default function SupervisionSistema() {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14}>
      <TarjetaAjustes titulo={textos.seccionesNuevas.sistema.supervision} icono="󰓅">
        <AjusteInterruptor titulo={textos.monitores.bateria.titulo} informacion={textos.monitores.bateria.descripcion} activo={batteryMonitorEnabled} alAlternar={() => setBatteryMonitorEnabled(!batteryMonitorEnabled.get())} />
        <AjusteInterruptor titulo={textos.monitores.temperatura.titulo} informacion={textos.monitores.temperatura.descripcion} activo={tempMonitorEnabled} alAlternar={() => setTempMonitorEnabled(!tempMonitorEnabled.get())} />
        <AjusteInterruptor titulo={textos.monitores.memoria.titulo} informacion={textos.monitores.memoria.descripcion} activo={ramMonitorEnabled} alAlternar={() => setRamMonitorEnabled(!ramMonitorEnabled.get())} />
      </TarjetaAjustes>
    </box>
  )
}
