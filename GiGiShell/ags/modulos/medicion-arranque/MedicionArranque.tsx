// modulos/medicion-arranque/MedicionArranque.tsx — mide la espera del fondo al iniciar sesión.
//
// Tras el último modeset el monitor tarda en volver a enseñar imagen y ningún programa se entera
// (los fotogramas se entregan igual), así que la única forma de medirlo es preguntarle al usuario.
// Con `medirEsperaArranque` activado (Ajustes > Wallpapers), al arrancar AGS sale un aviso en cada
// monitor; la primera tecla o clic guarda en `esperaArranqueFondo` el tiempo desde que arrancó
// Hyprland, que es lo que `hypr/scripts/wallpaper.sh` espera antes de la animación. Mientras la
// medición está pendiente, `wallpaper.sh` no anima (espera a que el aviso se cierre).
//
// Coste 0 sin medición pendiente: las ventanas solo se construyen si toca medir, y se destruyen al
// acabar. Incluye el tiempo de reacción del usuario (~0,2–0,3 s): se queda del lado seguro.

import app from "ags/gtk4/app"
import { Astal, Gdk, Gtk } from "ags/gtk4"
import GLib from "gi://GLib"
import {
  ESPERA_ARRANQUE_MAX, medirEsperaArranque, setEsperaArranqueFondo, setMedirEsperaArranque,
} from "../ajustes/preferences"
import { edadHyprlandMs } from "./edadHyprland"
import textos from "../../textos/ajustes/wallpapers.json" with { type: "json" }

/** Sin respuesta en este tiempo, se cancela sin tocar la espera guardada. */
const TOPE_MS = 30_000

let ventanas: Gtk.Window[] = []
let tope: number | null = null

function terminar(segundos: number | null) {
  if (tope !== null) { GLib.source_remove(tope); tope = null }
  if (segundos !== null) setEsperaArranqueFondo(segundos)
  setMedirEsperaArranque(false)
  for (const v of ventanas) {
    try { v.destroy() } catch (_) {}
  }
  ventanas = []
}

function responder() {
  if (ventanas.length === 0) return
  const ms = edadHyprlandMs()
  if (ms === null) {
    console.error("[medicion-arranque] no se encontró el proceso de Hyprland; no se guarda nada")
    terminar(null)
    return
  }
  terminar(Math.min(ESPERA_ARRANQUE_MAX, ms / 1000))
}

function Aviso(monitor: Gdk.Monitor, conTeclado: boolean) {
  const { TOP, BOTTOM, LEFT, RIGHT } = Astal.WindowAnchor
  return (
    <window
      name="medicion-arranque"
      namespace="medicion-arranque"
      visible
      gdkmonitor={monitor}
      layer={Astal.Layer.OVERLAY}
      anchor={TOP | BOTTOM | LEFT | RIGHT}
      exclusivity={Astal.Exclusivity.IGNORE}
      // Teclado exclusivo en una sola superficie: con varias a la vez no está claro cuál se lo
      // queda. En las demás vale el clic.
      keymode={conTeclado ? Astal.Keymode.EXCLUSIVE : Astal.Keymode.NONE}
      application={app}
      cssClasses={["medicion-arranque-window"]}
    >
      <Gtk.EventControllerKey
        onKeyPressed={(_self, tecla) => {
          if (tecla === Gdk.KEY_Escape) terminar(null)
          else responder()
          return true
        }}
      />
      <Gtk.GestureClick onPressed={() => responder()} />
      <box cssClasses={["cuenta-atras-fondo"]} hexpand vexpand>
        <box
          cssClasses={["cuenta-atras-tarjeta"]}
          orientation={Gtk.Orientation.VERTICAL}
          halign={Gtk.Align.CENTER}
          valign={Gtk.Align.CENTER}
          hexpand
          spacing={10}
        >
          <label cssClasses={["medicion-arranque-icono"]} label="󰍹" />
          <label cssClasses={["cuenta-atras-titulo"]} label={textos.medicion.aviso} />
          <label
            cssClasses={["cuenta-atras-ayuda"]}
            label={textos.medicion.ayuda}
            wrap
            justify={Gtk.Justification.CENTER}
          />
        </box>
      </box>
    </window>
  ) as Gtk.Window
}

/** Al arrancar AGS: si hay una medición pendiente, enseña el aviso. Va al principio de `main()`. */
export function iniciarMedicionArranque() {
  if (!medirEsperaArranque.get() || ventanas.length > 0) return
  ventanas = app.get_monitors().map((m, i) => Aviso(m, i === 0))
  tope = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TOPE_MS, () => {
    tope = null
    terminar(null)
    return GLib.SOURCE_REMOVE
  })
}
