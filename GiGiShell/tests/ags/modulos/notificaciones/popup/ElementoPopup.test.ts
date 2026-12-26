// La tarjeta del popup: qué hace cada clic, en qué orden, y que el nombre de la app (lo pone quien
// manda la notificación) no llegue como código al bash que enfoca su ventana.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { arbol, emitir, porClase, pulsar, textos } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { ejecutados, relojes, vencer } from "../../../servicios/energia/_falsos.ts"

let microsegundos = 0
GLib.get_monotonic_time = () => microsegundos
const hecho: unknown[] = []

const m = sinAgs ? null : await cargarTsx("ags/modulos/notificaciones/popup/ElementoPopup.tsx", {
  dobles: {
    "ags/modulos/notificaciones/store": {
      getAppIcon: () => "icono", openNotifPanel: () => { hecho.push("panel") }, resolveNotifColor: () => "#abcdef",
    },
    "ags/modulos/notificaciones/panel/item/acciones": {
      invocarAccion: (n: any, id: string) => { hecho.push(`invocar ${n.id} ${id}`) },
    },
  },
})

function tarjeta(extra: Record<string, unknown> = {}) {
  hecho.length = 0; ejecutados.length = 0; relojes.clear()
  const registro: { descartar?: () => void; cancelar?: () => void } = {}
  microsegundos = 1_000_000
  const caja = m.default({
    notificacion: { id: 7, appName: "Editor", summary: "Hola", body: "", urgency: 1, actions: [], meta: {}, ...extra },
    contador: 1,
    alCambiarCursor: (dentro: boolean) => { hecho.push(`cursor ${dentro}`) },
    alDescartar: () => { hecho.push("descartada") },
    registrarDescarte: (descartar: () => void, cancelar: () => void) => Object.assign(registro, { descartar, cancelar }),
  })
  const mandos = caja.llamadas.filter(([n]: [string]) => n === "add_controller").map(([, a]: any) => a[0])
  const soltar = (boton: number) => emitir(mandos.find((c: any) => c.props.button === boton), "released")
  const motion = mandos.find((c: any) => c.tipo === "Gtk.EventControllerMotion")
  microsegundos += 400_000
  return { caja, soltar, motion, registro, saliendo: () => caja.clases.has("leaving") }
}

const acciones = [{ id: "abrir", label: "Abrir" }, { id: "borrar", label: "Borrar" }]

// PATH solo con falsos y utilidades inocuas: si el guion pasara a llamar a otra cosa, no corre la real.
function utilidades(destino: string, nombres: string[]) {
  for (const n of nombres) {
    const real = process.env.PATH!.split(":").map((d) => join(d, n)).find((r) => existsSync(r))!
    symlinkSync(real, join(destino, n))
  }
}

test("un clic nada más aparecer no hace nada", { skip: sinAgs }, () => {
  const t = tarjeta({ actions: acciones })
  microsegundos = 1_100_000
  for (const boton of [1, 2, 3]) t.soltar(boton)
  pulsar(porClase(t.caja, "notif-popup-btn")[0])
  assert.deepEqual([hecho, t.saliendo(), ejecutados], [[], false, []])
})

test("clic izquierdo abre el panel, el central solo descarta, y la salida se cuenta una vez", { skip: sinAgs }, () => {
  const t = tarjeta()
  t.soltar(2)
  assert.deepEqual([hecho, t.saliendo()], [[], true])
  t.soltar(2)
  assert.equal(relojes.size, 1)
  vencer()
  assert.deepEqual(hecho, ["descartada"])

  const u = tarjeta()
  u.soltar(1)
  assert.deepEqual(hecho, ["panel"])
  u.registro.cancelar!()
  vencer()
  assert.deepEqual(hecho, ["panel"], "cancelada, no llega a descartarse")
})

test("con acciones, el botón y el clic derecho invocan antes de descartar", { skip: sinAgs }, () => {
  const t = tarjeta({ actions: acciones })
  pulsar(porClase(t.caja, "notif-popup-btn")[1])
  assert.deepEqual([hecho, t.saliendo()], [["invocar 7 borrar"], true])
  const u = tarjeta({ actions: acciones })
  u.soltar(3)
  assert.deepEqual([hecho, ejecutados], [["invocar 7 abrir"], []])
})

test("sin acciones, el clic derecho enfoca la app sin ejecutar nada de lo que traiga su nombre", { skip: sinAgs }, () => {
  const tmp = mkdtempSync(join(tmpdir(), "popup-"))
  try {
    writeFileSync(join(tmp, "hyprctl"), `#!/bin/sh\necho "$2" >> "${tmp}/ordenes"\necho "$RESPUESTA"\n`)
    chmodSync(join(tmp, "hyprctl"), 0o755)
    utilidades(tmp, ["bash", "touch"])   // `touch`: es lo que delataría una inyección
    const enfocar = (appName: string, respuesta: string) => {
      tarjeta({ appName }).soltar(3)
      if (!ejecutados.length) return []
      const [bash, c, guion] = ejecutados[0]
      rmSync(join(tmp, "ordenes"), { force: true })
      spawnSync(bash, [c, guion], { env: { PATH: tmp, RESPUESTA: respuesta }, cwd: tmp, timeout: 10_000 })
      return readFileSync(join(tmp, "ordenes"), "utf8").trim().split("\n")
    }
    const porClaseVentana = (n: string) => `hl.dsp.focus({window='class:(?i)${n}'})`
    assert.deepEqual(enfocar("Editor", "ok"), [porClaseVentana("editor")])
    assert.deepEqual(enfocar("Editor", "warning: window not found"),
      [porClaseVentana("editor"), "hl.dsp.focus({window='title:(?i)editor'})"])
    assert.deepEqual(enfocar(`a'"; $(touch malo) \`touch malo\``, "ok"), [porClaseVentana("atouchmalotouchmalo")])
    assert.equal(existsSync(join(tmp, "malo")), false)
    assert.deepEqual(enfocar("$()'", "ok"), [])
    assert.deepEqual(hecho, [])
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})

test("el puntero encima retiene la tarjeta, y la fila de botones no deja pasar el clic", { skip: sinAgs }, () => {
  const t = tarjeta({ actions: acciones })
  emitir(t.motion, "enter"); emitir(t.motion, "leave")
  assert.deepEqual(hecho, ["cursor true", "cursor false"])
  const [fila] = porClase(t.caja, "notif-popup-actions")
  const [[, [barrera]]] = fila.llamadas.filter(([n]: [string]) => n === "add_controller")
  emitir(barrera, "pressed")
  assert.ok(barrera.llamadas.some(([n]: [string]) => n === "set_state"))
  assert.ok(textos(t.caja).includes("▸ Abrir"))
  assert.ok(arbol(t.caja).length > 0)
})
