// Suspensión falsa > apps que se congelan: añadir a mano o desde las abiertas, rechazar las que no se
// pueden congelar, no duplicar y quitar. La consulta a systemd está interceptada.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados, sistema, turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, desmontar } from "../../_dobles.ts"
import { ajustes, cargarComunes, entrada } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/energia.json" with { type: "json" }

const prefs = ajustes({ sfAppsCongeladas: [] as string[] })

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/energia/powerState": { ...prefs },
    "ags/modulos/ajustes/energia/scopesApps": {
      esAppProhibida: (n: string) => n === "terminal", nombresDeScopes: (s: string) => s.split("\n").filter(Boolean),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/energia/AppsCongeladas.tsx", { dobles: comunes })
}

const apps = t.suspensionFalsa.apps

test("añadir, rechazar, no duplicar, elegir de las abiertas y quitar", { skip: sinAgs }, async () => {
  sistema.responder = () => "editor\nterminal\n"
  ejecutados.length = 0
  const v = m.default()
  await turno()
  assert.deepEqual(ejecutados, [["systemctl", "--user", "list-units", "--type=scope", "--no-legend", "--plain", "--no-pager"]])
  anotado()
  const e = entrada(v, apps.placeholder)
  const anadir = (x: string) => { e.set_text(x); e.props.onActivate(); return anotado() }
  assert.deepEqual(anadir("  "), [])
  assert.deepEqual(anadir("terminal"), [])
  const rechazo = () => textos(v).includes(apps.prohibida.replace("{{nombre}}", "terminal"))
  assert.equal(rechazo(), true)
  assert.deepEqual(anadir(" juego "), [["setSfAppsCongeladas", ["juego"]]])
  assert.equal(rechazo(), false)
  assert.equal(e.texto, "")
  assert.deepEqual(anadir("juego"), [])

  const candidato = (nombre: string) => porClase(v, "sp-rule-row")
    .find((f) => textos(f, false).includes(nombre) && textos(f, false).includes("󰐕"))!
  const mas = (nombre: string) => porClase(candidato(nombre), "account-secondary-btn")[0]
  assert.equal(valor(mas("terminal").props.sensitive), false)
  assert.equal(valor(mas("editor").props.sensitive), true)
  pulsar(mas("editor"))
  assert.deepEqual(anotado(), [["setSfAppsCongeladas", ["juego", "editor"]]])
  assert.equal(valor(mas("editor").props.sensitive), false)

  const guardada = porClase(v, "sp-rule-row")
    .find((f) => textos(f, false).includes("juego") && textos(f, false).includes("󰅖"))!
  pulsar(porClase(guardada, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["setSfAppsCongeladas", ["editor"]]])

  sistema.responder = () => Promise.reject(new Error("sin systemd"))
  pulsar(porClase(v, "account-secondary-btn").find((b) => textos(b, false).includes("󰑐")))
  await turno()
  assert.ok(textos(v).includes(apps.sinCandidatos), "si la consulta falla, la lista queda vacía")
  sistema.responder = () => ""
  e.set_text("otro-juego")
  pulsar(porClase(v, "sp-add-rule")[0])
  assert.deepEqual(anotado().map((a) => a[0]), ["setSfAppsCongeladas"], "el botón hace lo mismo que Intro")
  desmontar()
})
