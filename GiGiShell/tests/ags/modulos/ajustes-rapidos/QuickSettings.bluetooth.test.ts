// Menú Bluetooth de Ajustes rápidos: cómo se reparten y ordenan los aparatos, qué orden de
// `bluetoothctl` lanza cada fila y cuándo se enciende y se apaga la búsqueda.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, createState, porClase, prop, pulsar, textos } from "../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../_tsx.ts"
import { ejecutados } from "../../servicios/energia/_falsos.ts"
import { asentar, avanzar, ponerReloj } from "../../_reloj.ts"

const [escaneando] = createState(false)
const [volcando] = createState(false)
const busqueda: string[] = []
const anota = (n: string) => () => { busqueda.push(n) }

const senales = new Map<string, () => void>()
const bt: any = {
  adapter: {} as object | null,
  isPowered: true,
  lista: [] as any[],
  get_devices: () => [...bt.lista],
  connect: (s: string, fn: () => void) => { senales.set(s, fn) },
}

const oyentes = new Map<object, Map<string, () => void>>()
function aparato(address: string, extra: Record<string, unknown> = {}) {
  const dev: any = {
    address, alias: address.replaceAll(":", "-"), name: null, connected: false, paired: false, icon_name: "", ...extra,
    connect: (s: string, fn: () => void) => {
      if (!oyentes.has(dev)) oyentes.set(dev, new Map())
      oyentes.get(dev)!.set(s, fn)
      return 1
    },
    disconnect: () => { oyentes.delete(dev) },
  }
  return dev
}

let shell: any
let menu: any
if (!sinAgs) {
  ponerReloj()
  shell = await cargarTsx("ags/estado/shell.tsx")
  const modulo = await cargarTsx("ags/modulos/ajustes-rapidos/QsBluetoothMenu.tsx", {
    exportar: ["QsBluetoothMenu"],
    dobles: {
      "ags/modulos/ajustes-rapidos/componentes/QsMenuHeader": await cargarTsx("ags/modulos/ajustes-rapidos/componentes/QsMenuHeader.tsx"),
      "ags/estado/shell": shell,
      "ags/servicios/bluetooth/descubrimiento": {
        escaneandoBt: escaneando, volcandoCacheBt: volcando,
        pedirDescubrimiento: anota("pedir"), soltarDescubrimiento: anota("soltar"),
        reiniciarDescubrimiento: anota("reiniciar"), rearmarDescubrimiento: anota("rearmar"),
        rutaAdaptador: () => "/org/bluez/hci0",
      },
      "gi://AstalBluetooth": { default: { get_default: () => bt } },
      "gi://AstalNetwork": { default: { get_default: () => null } },
      "gi://AstalWp": { default: { get_default: () => null } },
    },
  })
  await avanzar(0)
  menu = modulo.QsBluetoothMenu({ onBack() {} })
}

const cabecera = (texto: string) => arbol(menu).find((n) => n.props?.label === texto)?.padre
const nombresDe = (nodo: any) => porClase(nodo, "qs-wifi-item")
  .flatMap((b) => arbol(b).filter((n) => n.tipo === "QsRowLabel").map((n) => prop(n, "title")))
const vinculados = () => nombresDe(cabecera("VINCULADOS"))
const disponibles = () => nombresDe(cabecera("DISPONIBLES"))
const otros = () => nombresDe(porClase(menu, "qs-bt-otros")[0].padre)
const aviso = () => {
  const n = arbol(menu).find((x) => x.tipo === "AvisoListaQs")
  return prop(n, "visible") ? prop(n, "label") : ""
}

async function entrar(...lista: any[]) {
  shell.setQsView("main")
  bt.lista = lista
  bt.adapter = {}
  bt.isPowered = true
  busqueda.length = 0
  shell.setQuickSettingsVisible(true)
  shell.setQsView("bluetooth")
  await avanzar(0)
}

test("reparte en vinculados (conectados primero), disponibles con nombre y el resto por MAC", { skip: sinAgs }, async () => {
  await entrar(
    aparato("AA:00:00:00:00:02", { alias: "zumbador", paired: true }),
    aparato("AA:00:00:00:00:03", { alias: "Teclado", paired: true }),
    aparato("AA:00:00:00:00:04", { alias: "Ratón", paired: true, connected: true }),
    aparato("AA:00:00:00:00:05", { alias: "Barra" }),
    aparato("AA:00:00:00:00:09"),
    aparato("AA:00:00:00:00:01"),
    aparato("AA:00:00:00:00:06", { name: "Altavoz" }),
  )
  assert.deepEqual(vinculados(), ["Ratón", "Teclado", "zumbador"])
  assert.deepEqual(disponibles(), ["Altavoz", "Barra"])
  assert.deepEqual(otros(), ["AA:00:00:00:00:01", "AA:00:00:00:00:09"])
  assert.equal(aviso(), "")
})

test("pulsar una fila conecta, o desconecta si ya lo estaba", { skip: sinAgs }, async () => {
  await entrar(aparato("AA:00:00:00:00:02", { alias: "Cascos", paired: true }),
    aparato("AA:00:00:00:00:03", { alias: "Ratón", paired: true, connected: true }))
  ejecutados.length = 0
  for (const b of porClase(cabecera("VINCULADOS"), "qs-wifi-item")) pulsar(b)
  assert.deepEqual(ejecutados, [
    ["bluetoothctl", "disconnect", "AA:00:00:00:00:03"], ["bluetoothctl", "connect", "AA:00:00:00:00:02"],
  ])
})

test("el buscador filtra por alias, nombre o dirección", { skip: sinAgs }, async () => {
  await entrar(aparato("AA:00:00:00:00:02", { alias: "Cascos" }), aparato("BB:00:00:00:00:03", { alias: "Ratón" }))
  const entrada = arbol(menu).find((n) => n.clases.has("qs-wifi-search-entry"))
  const teclear = (t: string) => { entrada.text = t; entrada.senales.get("changed")![0]() }
  teclear("casc")
  assert.deepEqual(disponibles(), ["Cascos"])
  teclear("bb:00")
  assert.deepEqual(disponibles(), ["Ratón"])
  teclear("nada")
  assert.equal(aviso(), "Sin resultados")
  teclear("")
})

test("busca al entrar en la vista y suelta al salir o al cerrar el panel", { skip: sinAgs }, async () => {
  await entrar()
  assert.ok(busqueda.indexOf("rearmar") < busqueda.indexOf("pedir"))
  assert.ok(busqueda.includes("pedir"))
  assert.equal(aviso(), "No se encontraron dispositivos")
  busqueda.length = 0
  shell.setQsView("main")
  assert.deepEqual(busqueda, ["soltar"])
  await entrar()
  busqueda.length = 0
  shell.setQuickSettingsVisible(false)
  assert.ok(busqueda.includes("soltar") && !busqueda.includes("pedir"))
})

test("apagado no busca ni lista nada, y busca al encenderlo dentro de la vista", { skip: sinAgs }, async () => {
  await entrar()
  shell.setQsView("main")
  bt.isPowered = false
  busqueda.length = 0
  shell.setQsView("bluetooth")
  assert.ok(!busqueda.includes("pedir"))
  assert.equal(aviso(), "El Bluetooth está desactivado")
  pulsar(porClase(menu, "qs-icon-btn").find((b) => textos(b).includes("󰑐")))
  assert.ok(!busqueda.includes("pedir"))
  bt.isPowered = true
  senales.get("notify::is-powered")!()
  assert.ok(busqueda.includes("pedir"))
})

test("el botón de refrescar reinicia la búsqueda", { skip: sinAgs }, async () => {
  await entrar()
  busqueda.length = 0
  pulsar(porClase(menu, "qs-icon-btn").find((b) => textos(b).includes("󰑐")))
  assert.deepEqual(busqueda, ["pedir", "reiniciar"])
})

test("un nombre que BlueZ resuelve tarde mueve la fila de «otros» a «disponibles»", { skip: sinAgs }, async () => {
  const tardio = aparato("AA:00:00:00:00:07")
  await entrar(tardio)
  assert.deepEqual(otros(), ["AA:00:00:00:00:07"])
  tardio.alias = "Pulsera"
  oyentes.get(tardio)!.get("notify::alias")!()
  await avanzar(0)
  assert.deepEqual(disponibles(), ["Pulsera"])
  assert.deepEqual(otros(), [])
  shell.setQsView("main")
  assert.equal(oyentes.size, 0, "fuera de la vista no queda ninguna suscripción viva")
})

test("sin adaptador se avisa de que no es compatible", { skip: sinAgs }, async () => {
  await entrar(aparato("AA:00:00:00:00:02", { alias: "Cascos" }))
  const sinSoporte = porClase(menu, "qs-bt-unsupported")[0]
  assert.equal(prop(sinSoporte, "visible"), false)
  bt.adapter = null
  senales.get("adapter-removed")!()
  await asentar()
  assert.equal(prop(sinSoporte, "visible"), true)
  assert.deepEqual(disponibles(), [])
})
