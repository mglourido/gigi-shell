import app from "ags/gtk4/app"
import { Gtk } from "ags/gtk4"
import { AjusteInterruptor, BotonAjustes, FilaAjuste, TarjetaAjustes } from "../componentes"
import LimpiezaPortapapeles from "./LimpiezaPortapapeles"
import AppsNotificacionesOrion from "./AppsNotificacionesOrion"
import CarpetasEjecutablesOrion from "./CarpetasEjecutablesOrion"
import ComandosArchivoOrion from "./ComandosArchivoOrion"
import {
  orionEnabled, setOrionEnabled,
  orionAppsDefault, setOrionAppsDefault,
  orionRecordarUltimaSeccion, setOrionRecordarUltimaSeccion,
  clipboardHistoryEnabled, setClipboardHistoryEnabled,
  limpiezaPortapapelesAlIniciar, setLimpiezaPortapapelesAlIniciar,
} from "../preferences"
import { setSettingsPanelVisible } from "../../../estado/shell"
import { showPanel as abrirOrion } from "../../orion/state"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

type VistaFunciones = "orion" | "portapapeles"

// La ventana de Orion solo se crea al arrancar la interfaz con Orion activado
// (app.ts): activarlo en caliente no la crea, y abrir el panel sin ventana
// cerraría Ajustes para no mostrar nada. Por eso el botón exige las dos cosas.
const orionDisponible = orionEnabled((activo: boolean) => activo && app.get_window("orion") !== null)

function abrirOrionDesdeAjustes() {
  setSettingsPanelVisible(false)
  abrirOrion()
}

export default function SeccionFuncionesShell({ vista }: { vista: VistaFunciones }) {
  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14} cssClasses={["sp-section", "dev-section"]} hexpand>

      {vista === "orion" && <TarjetaAjustes titulo={textos.seccionesNuevas.funcionesShell.orion} icono="󰆍">
        <FilaAjuste titulo={textos.orion.abrir.titulo} informacion={textos.orion.abrir.descripcion} visible={orionDisponible}>
          <BotonAjustes variante="principal" onClicked={abrirOrionDesdeAjustes}>
            <label label={textos.orion.abrir.boton} />
          </BotonAjustes>
        </FilaAjuste>
        <AjusteInterruptor titulo={textos.orion.menu.titulo} informacion={textos.orion.menu.descripcion} activo={orionEnabled} alAlternar={() => setOrionEnabled(!orionEnabled.get())} />
        <AjusteInterruptor titulo={textos.orion.paginaInicial.titulo} informacion={textos.orion.paginaInicial.descripcion} activo={orionAppsDefault} visible={orionEnabled} alAlternar={() => setOrionAppsDefault(!orionAppsDefault.get())} />
        <AjusteInterruptor titulo={textos.orion.ultimaSeccion.titulo} informacion={textos.orion.ultimaSeccion.descripcion} activo={orionRecordarUltimaSeccion} visible={orionEnabled} alAlternar={() => setOrionRecordarUltimaSeccion(!orionRecordarUltimaSeccion.get())} />
        <box cssClasses={["dev-row"]} visible={orionEnabled}>
          <AppsNotificacionesOrion />
        </box>
        <box cssClasses={["dev-row"]} visible={orionEnabled}>
          <CarpetasEjecutablesOrion />
        </box>
        <box cssClasses={["dev-row"]} visible={orionEnabled}>
          <ComandosArchivoOrion />
        </box>
      </TarjetaAjustes>}

      {vista === "portapapeles" && <TarjetaAjustes titulo={textos.seccionesNuevas.funcionesShell.portapapeles} icono="󰅇">
        <AjusteInterruptor titulo={textos.portapapeles.titulo} informacion={textos.portapapeles.descripcion} activo={clipboardHistoryEnabled} alAlternar={() => setClipboardHistoryEnabled(!clipboardHistoryEnabled.get())} />
        <LimpiezaPortapapeles />
        <AjusteInterruptor
          titulo={textos.portapapeles.limpiezaAutomatica.titulo}
          informacion={textos.portapapeles.limpiezaAutomatica.descripcion}
          activo={limpiezaPortapapelesAlIniciar}
          alAlternar={() => setLimpiezaPortapapelesAlIniciar(!limpiezaPortapapelesAlIniciar.get())}
        />
      </TarjetaAjustes>}
    </box>
  )
}
