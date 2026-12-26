import { after, test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { GLib, RAIZ, consolaAislada, createState, simular } from "../energia/_falsos.ts"

// Marcas de «volumen sucio» escritas por la librería real de los scripts.
const c = consolaAislada(["bash", "mkdir", "rm"])
after(c.borrar)
c.falso("lsblk", "echo 12AB-34CD")
execFileSync(join(c.casa, "bin/bash"), ["-c", `. "${join(RAIZ, "hypr/scripts/lib/usb-sucios.sh")}"; usb_marcar_sucio /dev/falso1`],
  { env: { PATH: join(c.casa, "bin"), XDG_RUNTIME_DIR: c.casa } })

// Un proxy de GDBus como los da GJS: `get_bytestring` devuelve bytes con su \0, no una cadena.
const proxy = (props: Record<string, unknown>) => ({
  get_cached_property: (k: string) => (k in props ? {
    unpack: () => props[k],
    get_bytestring: () => new TextEncoder().encode(`${props[k]}\0`),
    get_bytestring_array: () => props[k],
  } : null),
})
const objeto = (ruta: string, ifaces: Record<string, object>) => ({
  get_object_path: () => ruta,
  get_interface: (n: string) => ifaces[n.split(".").pop()!] ?? null,
})
let objetos: unknown[] = [
  objeto("/u", { Drive: proxy({ ConnectionBus: "usb", MediaAvailable: true, Vendor: "Marca", Model: "M" }) }),
  objeto("/sdz", { Block: proxy({ Drive: "/u", Device: "/dev/sdz" }) }),
  objeto("/sdz1", {
    Block: proxy({ Drive: "/u", PreferredDevice: "/dev/sdz1", IdUsage: "filesystem", IdLabel: "DATOS", Size: 2048 }),
    Partition: {}, Filesystem: proxy({ MountPoints: ["/falso/medio"] }),
  }),
]
const senales: Record<string, () => void> = {}
let idle: (() => unknown) | null = null
const gestor = { get_objects: () => objetos, connect: (s: string, fn: () => void) => { senales[s] = fn } }

simular({
  "gi://GLib": { default: {
    ...GLib, get_user_runtime_dir: () => c.casa, build_filenamev: (p: string[]) => p.join("/"),
    file_test: (r: string) => existsSync(r),
    idle_add: (_p: number, fn: () => unknown) => { idle = fn; return 1 },
  } },
  "gi://Gio": { default: {
    BusType: { SYSTEM: 0 }, DBusObjectManagerClientFlags: { NONE: 0 },
    File: { new_for_path: (ruta: string) => {
      if (ruta.endsWith("lanza")) throw new Error("ruta imposible")
      return {
        query_filesystem_info_async(_a: string, _p: number, _c: null, listo: any) { listo(this, {}) },
        query_filesystem_info_finish: () => {
          if (ruta !== "/falso/medio") throw new Error("no montado")
          return { get_attribute_uint64: (k: string) => (k.endsWith("free") ? 512 : 2048) }
        },
      }
    } },
    DBusObjectManagerClient: {
      new_for_bus: (...a: any[]) => a.at(-1)(null, null),
      new_for_bus_finish: () => gestor,
    },
  } },
  "ags": { createState },
})
const { consultarEspacio, dispositivosUsb, volumenSucio } = await import("../../../../ags/servicios/usb/udisks.ts")

test("las rutas de dispositivo llegan como texto, no como bytes (el menú salía vacío)", () => {
  const [d] = dispositivosUsb.get()
  assert.deepEqual([d.nombre, d.disco], ["Marca M", "sdz"])
  assert.deepEqual(d.volumenes.map((v) => [v.dispositivo, v.etiqueta, v.tamano, v.montaje]),
    [["/dev/sdz1", "DATOS", 2048, "/falso/medio"]])
})

test("al desenchufar se vacía la lista en el siguiente idle", () => {
  objetos = []
  senales["object-removed"]()
  idle!()
  assert.deepEqual(dispositivosUsb.get(), [])
})

test("el menú encuentra la marca de sucio que deja el monitor", () => {
  assert.equal(volumenSucio("12AB-34CD"), true)
  assert.equal(volumenSucio("FFFF-0000"), false)
  assert.equal(volumenSucio("../bin/lsblk"), false)
})

test("el espacio de un volumen sale de Gio; si no se puede consultar no hay cifra", async () => {
  assert.deepEqual(await consultarEspacio("/falso/medio"), { libre: 512, total: 2048 })
  assert.equal(await consultarEspacio("/falso/desenchufado"), null)
  assert.equal(await consultarEspacio("/falso/lanza"), null)
})
