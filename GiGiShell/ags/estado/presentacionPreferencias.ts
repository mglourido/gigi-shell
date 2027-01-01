import GLib from "gi://GLib"
import { createComputed } from "ags"
import { barAutoHideEnabled, fondoShell, timeFormat, type TimeFormat } from "./preferencias.ts"

export function clasesFondoShell(...clasesBase: string[]) {
  return fondoShell((fondo) => [...clasesBase, `fondo-shell-${fondo}`])
}

// Margen superior efectivo de una superficie anclada arriba (paneles, popups, OSD).
// Con auto-ocultado el bar vive en exclusivity NORMAL: no reserva nada, así que cada
// panel tiene que separarse él mismo los ~38px del bar. Sin auto-ocultado el bar es
// EXCLUSIVE y el compositor ya baja por debajo de él a toda superficie no exclusiva,
// de modo que ese margen propio se sumaría al hueco reservado y dejaría el doble de
// aire. Por eso ahí el margen pasa a 0 (o al mínimo que quiera el llamante).
export function barTopMargin(px: number, offPx = 0) {
  return createComputed(() => barAutoHideEnabled() ? px : offPx)
}

// Formatea una hora según la preferencia. En 12h calculamos AM/PM a mano en vez
// de usar %p: en locales como es_US.UTF-8 %p viene vacío y el reloj quedaría
// ambiguo ("09:09 " sin sufijo). Así el formato es independiente del idioma.
export function formatClock(
  dt: GLib.DateTime = GLib.DateTime.new_now_local(),
  fmt: TimeFormat = timeFormat.get(),
  segundos = false,
): string {
  const hhmm = segundos ? "%M:%S" : "%M"
  if (fmt === "12h") {
    const period = dt.get_hour() < 12 ? "AM" : "PM"
    return `${dt.format(`%I:${hhmm}`) ?? ""} ${period}`
  }
  return dt.format(`%H:${hhmm}`) ?? ""
}
