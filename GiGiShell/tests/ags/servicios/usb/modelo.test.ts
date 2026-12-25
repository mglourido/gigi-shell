import { test } from "node:test"
import assert from "node:assert/strict"
import {
  construirDispositivosUsb, mismosDispositivos, textoVolumen, tituloUsb, uuidValido,
  type BloqueUdisks, type UnidadUdisks,
} from "../../../../ags/servicios/usb/modelo.ts"

const unidad = (ruta: string, extra: Partial<UnidadUdisks> = {}): UnidadUdisks =>
  ({ ruta, bus: "usb", medio: true, fabricante: "", modelo: "", ...extra })
const bloque = (unidad: string, dev: string, extra: Partial<BloqueUdisks> = {}): BloqueUdisks => ({
  ruta: dev, unidad, dispositivo: `/dev/${dev}`, uso: "filesystem", tipo: "vfat", etiqueta: "",
  uuid: "", tamano: 1024 ** 3, ignorar: false, particion: true, montajes: [], ...extra,
})
const disco = (u: string, dev: string) => bloque(u, dev, { particion: false, uso: "", montajes: null })

test("solo unidades USB con medio: nada de internos, lectores vacíos ni discos sin su bloque", () => {
  assert.deepEqual(construirDispositivosUsb(
    [unidad("interno", { bus: "" }), unidad("lector", { medio: false }), unidad("llegando")],
    [disco("interno", "sda"), disco("lector", "sdb"), bloque("llegando", "sdc1")],
  ), [])
})

test("volúmenes montables en orden numérico, con el disco entero como destino de expulsión", () => {
  const [d] = construirDispositivosUsb([unidad("u")], [
    disco("u", "sdb"),
    bloque("u", "sdb10", { montajes: ["/falso/b", "/falso/c"] }),
    bloque("u", "sdb2"),
    bloque("u", "sdb3", { ignorar: true }),
    bloque("u", "sdb4", { uso: "crypto" }),
    bloque("u", "sdb5", { montajes: null }),
  ])
  assert.equal(d.disco, "sdb")
  assert.deepEqual(d.volumenes.map((v) => [v.dispositivo, v.montaje]), [["/dev/sdb2", null], ["/dev/sdb10", "/falso/b"]])
})

test("nombre: fabricante y modelo, si no la etiqueta, si no el disco", () => {
  const nombres = construirDispositivosUsb(
    [unidad("a", { fabricante: "Marca", modelo: "Modelo" }), unidad("b"), unidad("c")],
    [disco("a", "sda"), disco("b", "sdb"), bloque("b", "sdb1", { etiqueta: "FOTOS" }), disco("c", "sdc")],
  )
  assert.deepEqual(nombres.map((d) => d.nombre), ["Marca Modelo", "FOTOS", "sdc"])
  assert.equal(tituloUsb([]), "")
  assert.equal(tituloUsb(nombres.slice(0, 1)), "Marca Modelo")
  assert.equal(tituloUsb(nombres), "3 dispositivos USB")
  assert.equal(mismosDispositivos(nombres, structuredClone(nombres)), true)
  assert.equal(mismosDispositivos(nombres, nombres.slice(1)), false)
})

test("la línea del volumen dice si está montado y, con varios, cuál es", () => {
  const v = { dispositivo: "/dev/sdb1", etiqueta: "", tipo: "vfat", uuid: "", tamano: 1024 ** 3, montaje: null }
  assert.equal(textoVolumen(v, null, false), "Sin montar · 1 GiB")
  assert.equal(textoVolumen(v, null, true), "sdb1 · Sin montar · 1 GiB")
  assert.equal(textoVolumen({ ...v, montaje: "/m", etiqueta: "X" }, { libre: 1024, total: 2048 }, false), "X · 1 KiB libres de 2 KiB")
})

test("un UUID del pendrive no puede salir de la carpeta de marcas", () => {
  for (const malo of ["", "..", "../x", "a/b", "a b", "a\nb"]) assert.equal(uuidValido(malo), false, malo)
  assert.equal(uuidValido("12AB-34CD"), true)
})
