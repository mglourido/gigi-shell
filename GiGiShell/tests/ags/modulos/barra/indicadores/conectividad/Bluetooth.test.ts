// El icono de Bluetooth de la barra: visibilidad, color y nombre del dispositivo conectado, con una
// sola pareja de señales por dispositivo y ninguna al desmontar.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"
import { desmontar, emisor } from "../../../_dobles.ts"

const dispositivo = (alias: string, connected = false) => emisor({ alias, name: "", address: "00:00", connected })
let dispositivos: any[] = []
const bt = emisor({ isPowered: false, isConnected: false, get_devices: () => dispositivos })

const m = sinAgs ? null : await cargarTsx("ags/modulos/barra/indicadores/conectividad/Bluetooth.tsx", {
  dobles: {
    "gi://AstalBluetooth": { default: { get_default: () => bt } },
    "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: (w: any, f: unknown) => { w.titulo = f } },
  },
})

test("sigue al adaptador y nombra al dispositivo conectado, sin acumular señales", { skip: sinAgs }, () => {
  const w = m.default()
  assert.equal(w.props.visible(), false)
  bt.isPowered = true
  bt.avisar("notify::isPowered")
  assert.equal(w.props.visible(), true)
  assert.equal(w.titulo(), "Sin conectar")
  const cascos = dispositivo("Cascos")
  dispositivos = [cascos]
  bt.avisar("device-added")
  bt.avisar("notify::devices")
  assert.equal(cascos.escuchas(), 2, "una pareja aunque lleguen dos avisos")
  cascos.connected = true
  cascos.avisar("notify::connected")
  assert.equal(w.titulo(), "Cascos")
  bt.isConnected = true
  bt.avisar("notify::isConnected")
  assert.deepEqual(w.props.cssClasses(), ["bluetooth-ind", "connected"])
  dispositivos = []
  bt.avisar("device-removed")
  assert.equal(cascos.escuchas(), 0)
  assert.equal(w.titulo(), "Sin conectar")
  desmontar()
  assert.equal(bt.escuchas(), 0)
})
