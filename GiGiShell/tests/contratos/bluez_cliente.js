// Cliente de `bluetooth-astal.test.py`: la AstalBluetooth REAL contra el BlueZ falso. No es un test.
// argv: JSON {senales: [...], pasos: [[paso, encendidoEsperado], ...]}. Escribe una línea JSON por paso.
import AstalBluetooth from "gi://AstalBluetooth"
import GLib from "gi://GLib"
import Gio from "gi://Gio"
import system from "system"

const { senales, pasos } = JSON.parse(system.programArgs[0])
const bus = Gio.bus_get_sync(Gio.BusType.SYSTEM, null)
const bt = AstalBluetooth.get_default()
const bucle = new GLib.MainLoop(null, false)
const esperar = (ms) => new Promise((r) => GLib.timeout_add(0, ms, () => { r(); return false }))

// La foto solo cambia cuando llega una de las señales que escucha el mosaico, como en el shell.
const leer = () => !!bt.adapter && bt.isPowered
let foto = leer()
for (const s of senales) bt.connect(s, () => { foto = leer() })

const hacer = (paso) => new Promise((r, j) => bus.call(
  "prueba.control", "/prueba", "prueba.Control", "Hacer", new GLib.Variant("(s)", [paso]),
  null, 0, 3000, null, (c, res) => { try { c.call_finish(res); r() } catch (e) { j(e) } }))

async function main() {
  await esperar(300)
  print(JSON.stringify({ paso: "inicio", real: true, encendido: bt.isPowered, foto }))
  for (const [paso, real] of pasos) {
    await hacer(paso)
    // Hasta 3 s: las señales llegan por el bus y una máquina cargada no debe dar un rojo falso.
    for (let i = 0; i < 60 && !(i > 3 && bt.isPowered === real && foto === real); i++) await esperar(50)
    print(JSON.stringify({ paso, real, encendido: bt.isPowered, foto }))
  }
}
main().catch((e) => printerr(e)).finally(() => bucle.quit())
bucle.run()
