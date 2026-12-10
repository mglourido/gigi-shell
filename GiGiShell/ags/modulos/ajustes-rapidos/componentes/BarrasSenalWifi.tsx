import { Gtk } from "ags/gtk4"
import { Accessor, createComputed } from "ags"

const BARRAS = 4

function barrasActivas(intensidad: number) {
  if (intensidad >= 80) return 4
  if (intensidad >= 60) return 3
  if (intensidad >= 35) return 2
  if (intensidad >= 15) return 1
  return 0
}

/** Las cuatro barras de señal (tile de red y filas del menú Wi-Fi).
 *
 * Son cuatro `box` FIJAS cuya clase sigue al número de barras encendidas. Antes salían de un
 * `<For>` sobre `string[][]` nuevos en cada evaluación: `For` indexa por referencia, así que
 * cada cambio de la señal (o de `wifiState`) destruía y recreaba los cuatro widgets de cada
 * fila. Aquí el `createComputed` solo notifica cuando cambia el NÚMERO de barras (Object.is), y
 * un cambio de intensidad que no cruza un umbral no toca nada. `propiedades` va al contenedor. */
export default function BarrasSenalWifi({ intensidad, ...propiedades }: { intensidad: Accessor<number>; [p: string]: any }) {
  const encendidas = createComputed([intensidad], barrasActivas)
  return (
    <box {...propiedades} spacing={1} valign={Gtk.Align.CENTER}>
      {Array.from({ length: BARRAS }, (_, i) => (
        <box
          valign={Gtk.Align.END}
          cssClasses={encendidas((n) => i < n
            ? ["qs-wifi-signal-bar", `bar-${i + 1}`, "active"]
            : ["qs-wifi-signal-bar", `bar-${i + 1}`])}
        />
      ))}
    </box>
  )
}
