// El bloqueo de apagado es un descriptor de logind: mientras esté abierto, no se puede apagar.
// Lo que no puede pasar es que quede uno abierto sin que la interfaz lo enseñe.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { GLib, simular } from "./_falsos.ts"

const cerrados: number[] = []
const pedidos: any[][] = []
let lanzar = false
let responder: (fds: number[] | Error) => void = () => {}
class Variant {
  tipo: string; valor: any
  constructor(tipo: string, valor: unknown) { this.tipo = tipo; this.valor = valor }
}
simular({
  "gi://GLib": { default: { ...GLib, close: (fd: number) => cerrados.push(fd), Variant, VariantType: class {} } },
  "gi://Gio": {
    default: {
      DBusCallFlags: { NONE: 0 },
      DBus: { system: { call_with_unix_fd_list: (...a: any[]) => {
        if (lanzar) throw new Error("sin bus")
        pedidos.push(a)
        const cb = a.at(-1)
        responder = (fds) => cb({ call_with_unix_fd_list_finish: () => {
          if (fds instanceof Error) throw fds
          return [null, { steal_fds: () => fds }]
        } }, null)
      } } },
    },
  },
})
const { fijarInhibidorApagado } = await import("../../../../ags/servicios/energia/inhibidorApagado.ts")
let fallos = 0
const fijar = (v: boolean) => fijarInhibidorApagado(v, () => fallos++)
beforeEach(() => { lanzar = false; fijar(false); cerrados.length = 0; pedidos.length = 0; fallos = 0 })

test("pide a logind bloquear suspensión y apagado, una sola vez, y lo suelta cerrando", () => {
  fijar(true); fijar(true)
  assert.equal(pedidos.length, 1)
  const [destino, ruta, interfaz, metodo, args] = pedidos[0]
  assert.deepEqual([destino, ruta, interfaz, metodo], ["org.freedesktop.login1",
    "/org/freedesktop/login1", "org.freedesktop.login1.Manager", "Inhibit"])
  assert.equal(args.tipo, "(ssss)")
  assert.deepEqual([args.valor[0], args.valor[1], args.valor[3]], ["sleep:shutdown", "GiGiShell", "block"])
  responder([11])
  fijar(true)
  assert.equal(pedidos.length, 1)
  fijar(false)
  assert.deepEqual(cerrados, [11])
})

test("si se quita antes de que conteste logind, el descriptor se cierra al llegar", () => {
  fijar(true); fijar(false); responder([12])
  assert.deepEqual(cerrados, [12])
})

test("un rechazo avisa a la interfaz y permite reintentar", () => {
  fijar(true); responder(new Error("denegado"))
  assert.equal(fallos, 1)
  lanzar = true; fijar(true)
  assert.equal(fallos, 2)
  lanzar = false; fijar(true)
  assert.equal(pedidos.length, 2)
  fijar(false); responder(new Error("denegado"))
  assert.equal(fallos, 2, "ya no lo quería: no hay nada que avisar")
})
