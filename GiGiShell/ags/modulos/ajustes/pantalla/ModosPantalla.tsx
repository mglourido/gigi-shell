import { Gtk } from "ags/gtk4"
import Pango from "gi://Pango"
import { createComputed, For, onCleanup } from "ags"
import {
  anadirModo, borrarModo, editarModo, idModoActivo, modosPantalla,
} from "../../../servicios/pantalla/service"
import type { ModoPantalla } from "../../../servicios/pantalla/modos"
import { EntradaTextoAjustes, TarjetaAjustes } from "../componentes"
import textos from "../../../textos/ajustes/pantalla.json" with { type: "json" }
import CanalesPantalla, { TEMPERATURA_REGLA_PREDETERMINADA } from "./CanalesPantalla.tsx"

function FilaModo({ modo }: { modo: ModoPantalla }) {
  // La fila sobrevive a la edición (`id` estable en el `<For>`), así que lee siempre el modo
  // vivo y no el capturado.
  const actual = createComputed(() => modosPantalla().find((m) => m.id === modo.id) ?? modo)
  const activo = idModoActivo((id) => id === modo.id)

  let entrada: Gtk.Entry
  const confirmarNombre = () => {
    const nombre = entrada.get_text().trim()
    if (!nombre) entrada.set_text(actual.get().nombre)   // sin nombre no habría qué pulsar
    else if (nombre !== actual.get().nombre) editarModo(modo.id, { nombre })
  }

  return (
    <box
      orientation={Gtk.Orientation.VERTICAL}
      spacing={4}
      cssClasses={activo((si) => si ? ["sp-rule-card", "active"] : ["sp-rule-card"])}
    >
      <box spacing={6} valign={Gtk.Align.CENTER} cssClasses={["sp-rule-row"]}>
        <EntradaTextoAjustes
          maxLength={24}
          $={(self: Gtk.Entry) => {
            entrada = self
            self.set_text(modo.nombre)
            onCleanup(actual.subscribe(() => {
              if (!self.has_focus) self.set_text(actual.get().nombre)
            }))
          }}
          onActivate={confirmarNombre}
        >
          <Gtk.EventControllerFocus onLeave={confirmarNombre} />
        </EntradaTextoAjustes>
        <label
          cssClasses={["sp-rule-active-chip"]}
          label={textos.modos.activo}
          visible={activo}
          valign={Gtk.Align.CENTER}
        />
        <box hexpand />
        <button cssClasses={["sp-rule-del"]} onClicked={() => borrarModo(modo.id)} valign={Gtk.Align.CENTER}>
          <label label="󰅖" />
        </button>
      </box>
      <CanalesPantalla actual={actual} alCambiar={(cambios) => editarModo(modo.id, cambios)} />
    </box>
  )
}

/** Crear y editar los modos; se activan desde Quick Settings > Pantalla. */
export default function ModosPantalla() {
  return (
    <TarjetaAjustes titulo={textos.modos.titulo} icono="󰔎">
      <box orientation={Gtk.Orientation.VERTICAL} spacing={8} cssClasses={["dev-row"]}>
        <label
          cssClasses={["sp-schedule-now"]}
          label={textos.modos.descripcion}
          halign={Gtk.Align.START} xalign={0}
          wrap wrapMode={Pango.WrapMode.WORD_CHAR}
        />
        <button
          cssClasses={["sp-add-rule"]}
          halign={Gtk.Align.START}
          onClicked={() => anadirModo({
            nombre: textos.modos.nombreNuevo,
            temp: TEMPERATURA_REGLA_PREDETERMINADA,
            brightness: null,
          })}
        >
          <box spacing={6} valign={Gtk.Align.CENTER}>
            <label label="󰐕" />
            <label label={textos.modos.anadir} />
          </box>
        </button>
        {/* En su propia caja: `For` añade siempre al final de su contenedor. */}
        <box orientation={Gtk.Orientation.VERTICAL} spacing={6}>
          <For each={modosPantalla} id={(modo: ModoPantalla) => modo.id}>
            {(modo: ModoPantalla) => <FilaModo modo={modo} />}
          </For>
        </box>
      </box>
    </TarjetaAjustes>
  )
}
