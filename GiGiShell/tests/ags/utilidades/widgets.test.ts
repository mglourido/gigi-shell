// Ayudas de widgets con comportamiento propio: deslizadores sin rueda, tooltip solo si se corta e
// icono por nombre de fichero.
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../servicios/energia/_falsos.ts"

class Rueda { fase = "captura"; set_propagation_phase(f: string) { this.fase = f } }
simular({
  "ags/gtk4": { Gtk: { EventControllerScroll: Rueda, PropagationPhase: { NONE: "ninguna" } } },
  "gi://Gio": { default: {
    content_type_guess: (n: string) => [n.endsWith(".txt") ? "text/plain" : n === "rompe" ? (() => { throw new Error() })() : ""],
    content_type_get_icon: (t: string) => `icono ${t}`,
  } },
})
const { conectarCambioDeslizador } = await import("../../../ags/utilidades/deslizador.ts")
const { tooltipSiCortado } = await import("../../../ags/utilidades/tooltipSiCortado.ts")
const { iconoFichero } = await import("../../../ags/utilidades/iconoFichero.ts")

test("el deslizador ignora la rueda y avisa de lo que mueve el usuario", () => {
  const rueda = new Rueda(), otro = {}
  let cambio: any
  const valores: number[] = []
  conectarCambioDeslizador({
    observe_controllers: () => ({ get_n_items: () => 2, get_item: (i: number) => [otro, rueda][i] }),
    connect: (s: string, f: any) => { assert.equal(s, "change-value"); cambio = f },
  } as any, (v) => valores.push(v))
  assert.equal(rueda.fase, "ninguna")
  assert.equal(cambio(null, null, 0.4), false, "deja que el widget aplique el valor")
  assert.deepEqual(valores, [0.4])
})

test("tooltip solo cuando el texto no cabe", () => {
  let cortado = false, consulta: any, puesto = ""
  tooltipSiCortado({
    set_has_tooltip: () => {}, get_label: () => "completo",
    connect: (_s: string, f: any) => { consulta = f },
    get_layout: () => ({ is_ellipsized: () => cortado }),
  } as any)
  const preguntar = () => consulta(null, 0, 0, false, { set_text: (t: string) => { puesto = t } })
  assert.equal(preguntar(), false)
  cortado = true
  assert.deepEqual([preguntar(), puesto], [true, "completo"])
})

test("icono según el tipo del nombre, o ninguno", () => {
  assert.equal(iconoFichero("a.txt") as any, "icono text/plain")
  assert.equal(iconoFichero("sin-tipo"), null)
  assert.equal(iconoFichero("rompe"), null)
})
