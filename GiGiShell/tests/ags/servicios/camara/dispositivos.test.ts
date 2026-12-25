import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, simular } from "../energia/_falsos.ts"

let nodos: any[] = []
let alCambiar: (cliente: unknown, accion: string) => void = () => {}
const udev = (nodo: string, props: Record<string, string>) => ({
  get_device_file: () => nodo,
  get_property: (k: string) => props[k] ?? null,
  get_sysfs_attr: () => null,
  get_sysfs_path: () => `/sys/falso${nodo}`,
  get_name: () => nodo.slice(5),
})
class Client {
  connect(_s: string, fn: typeof alCambiar) { alCambiar = fn }
  query_by_subsystem() { return nodos }
}
simular({ "ags": { createState }, "gi://GUdev": { default: { Client } } })

const { camaras, hayCamara, inicializarCamaras, camaraPorClave } =
  await import("../../../../ags/servicios/camara/dispositivos.ts")

const captura = { ID_V4L_CAPABILITIES: ":capture:", ID_VENDOR_ID: "1111", ID_MODEL_ID: "2222" }

test("el nodo de metadatos no cuenta y dos nodos de captura son UNA cámara, la de número menor", () => {
  nodos = [
    udev("/dev/video10", { ...captura, ID_V4L_PRODUCT: "Camara de prueba" }),
    udev("/dev/video9", { ...captura, ID_V4L_PRODUCT: "Camara de prueba", ID_BUS: "usb" }),
    udev("/dev/video11", { ...captura, ID_V4L_CAPABILITIES: ":" }),
  ]
  inicializarCamaras()
  assert.deepEqual(camaras.get().map((c) => [c.nodo, c.clave, c.nombre, c.usb]),
    [["/dev/video9", "usb:1111:2222", "Camara de prueba", true]])
  assert.equal(hayCamara.get(), true)
})

test("la identidad es el número de serie si lo hay, y sin datos cae a la ruta sysfs", () => {
  nodos = [udev("/dev/video0", { ...captura, ID_SERIAL_SHORT: "ABC" }), udev("/dev/video2", {})]
  alCambiar(null, "add")
  assert.deepEqual(camaras.get().map((c) => c.clave), ["serial:ABC", "sysfs:/sys/falso/dev/video2"])
  assert.equal(camaraPorClave("serial:ABC")?.nodo, "/dev/video0")
  assert.equal(camaraPorClave(null), null)
})

test("un `change` de udev no republica; un `remove` sí", () => {
  const antes = camaras.get()
  nodos = []
  alCambiar(null, "change")
  assert.equal(camaras.get(), antes)
  alCambiar(null, "remove")
  assert.equal(hayCamara.get(), false)
})
