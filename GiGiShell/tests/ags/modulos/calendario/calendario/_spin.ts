// Gtk de mentira con un SpinButton que acota el valor a su rango y avisa al cambiar, como el real.
// No es un test.
import { universal, widget } from "../../../_gtk.ts"

export const Gtk: any = universal("Gtk")
Gtk.SpinButton = {
  new_with_range(min: number, max: number, _paso: number) {
    const s = widget("SpinButton")
    let [desde, hasta, valor] = [min, max, min]
    const poner = (v: number) => {
      const nuevo = Math.min(hasta, Math.max(desde, v))
      if (nuevo === valor) return
      valor = nuevo
      for (const fn of s.senales.get("value-changed") ?? []) fn(s)
    }
    s.set_value = poner
    s.get_value_as_int = () => valor
    s.set_range = (a: number, b: number) => { desde = a; hasta = b; poner(valor) }
    s.rango = () => [desde, hasta]
    return s
  },
}
