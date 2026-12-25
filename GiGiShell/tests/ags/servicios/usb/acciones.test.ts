import { test } from "node:test"
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { GLib, RAIZ, ejecutados, execAsync, simular, sistema, turno } from "../energia/_falsos.ts"

simular({
  "gi://GLib": { default: { ...GLib, build_filenamev: (p: string[]) => p.join("/") } },
  "ags/process": { execAsync },
})
const a = await import("../../../../ags/servicios/usb/acciones.ts")

test("cada botón llama a un script que existe, con el dispositivo como argumento suelto", async () => {
  sistema.responder = () => { throw new Error("el script falla y avisa él") }
  a.abrirVolumen("sdz"); a.montarVolumen("sdz1"); a.expulsarDisco("sdz"); a.repararVolumen("/dev/sdz1")
  await turno()
  const dir = "/falso/config/hypr/scripts/"
  assert.deepEqual(ejecutados.map(([s, ...args]) => [s.replace(dir, ""), ...args]), [
    ["usb-open.sh", "sdz"], ["usb-open.sh", "--montar", "sdz1"], ["usb-eject.sh", "sdz"], ["usb-repair.sh", "/dev/sdz1"],
  ])
  for (const [s] of ejecutados) assert.ok(existsSync(join(RAIZ, "hypr/scripts", s.replace(dir, ""))), s)
})
