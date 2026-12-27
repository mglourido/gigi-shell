import AstalTray from "gi://AstalTray"
import { createBinding, createComputed, For, With } from "ags"
import { Gtk } from "ags/gtk4"

import { hiddenTrayApps, trayOverflowAt } from "../../ajustes/trayApps"
import { vaciarArbol } from "../../../utilidades/vaciarWidget"
import type { ControlVisibilidadBarra } from "../../../estado/visibilidadBarra"
import BotonElementoBandeja from "./BotonElementoBandeja"
import DesbordamientoBandeja from "./DesbordamientoBandeja"

/** Raíz reactiva del tray. Las ramas inline y overflow tienen scopes separados;
 * al cambiar el umbral, cada menú abierto libera su retención antes de desmontar. */
export default function BandejaSistema({ visibilidad }: { visibilidad: ControlVisibilidadBarra }) {
  const bandeja = AstalTray.get_default()
  const elementosCrudos = createBinding(bandeja, "items")
  const elementos = createComputed(() =>
    elementosCrudos().filter((elemento: AstalTray.TrayItem) =>
      !hiddenTrayApps().includes(elemento.id)
    ),
  )
  const usarDesbordamiento = createComputed(() => elementos().length >= trayOverflowAt())
  // La lista de la rama que no toca vale vacía: cuando el <With> desecha una rama, gnim aún avisa una vez
  // a su <For>, que crearía botones que ya no limpia nadie.
  const sueltos = createComputed(() => usarDesbordamiento() ? [] : elementos())
  const agrupados = createComputed(() => usarDesbordamiento() ? elementos() : [])

  return (
    <box spacing={2}>
      <With value={usarDesbordamiento} cleanup={vaciarArbol}>
        {(desbordamientoActivo) => desbordamientoActivo ? (
          <DesbordamientoBandeja elementos={agrupados} visibilidad={visibilidad} />
        ) : (
          <box
            cssClasses={["tray-capsula"]}
            spacing={2}
            valign={Gtk.Align.CENTER}
            visible={sueltos((lista) => lista.length > 0)}
          >
            <For each={sueltos} cleanup={vaciarArbol}>
              {(elemento) => (
                <BotonElementoBandeja elemento={elemento} visibilidad={visibilidad} />
              )}
            </For>
          </box>
        )}
      </With>
    </box>
  )
}
