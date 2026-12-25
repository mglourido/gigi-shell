import { test } from "node:test"
import assert from "node:assert/strict"
import {
  reabrirVentanaRestauracion, resolverRestauracionBluetooth, valorBluetoothParaGuardar,
} from "../../../../ags/servicios/bluetooth/estadoInicio.ts"

test("«coincide» no cierra la restauración hasta que el adaptador se asienta", () => {
  assert.deepEqual(resolverRestauracionBluetooth(false, true, false, false), { accion: null, completada: false })
  assert.deepEqual(resolverRestauracionBluetooth(false, true, true, false), { accion: false, completada: false })
  assert.deepEqual(resolverRestauracionBluetooth(false, true, false, true), { accion: null, completada: true })
  assert.deepEqual(resolverRestauracionBluetooth(false, false, false, true), { accion: null, completada: false })
  assert.deepEqual(resolverRestauracionBluetooth(null, true, true, false), { accion: null, completada: true })
})

test("mientras restaura no se guarda el encendido de BlueZ como decisión del usuario", () => {
  assert.equal(valorBluetoothParaGuardar(false, false, true, true), false)
  assert.equal(valorBluetoothParaGuardar(false, true, false, false), false)
  assert.equal(valorBluetoothParaGuardar(false, true, true, true), true)
  assert.equal(valorBluetoothParaGuardar(null, false, false, false), null)
  assert.deepEqual(reabrirVentanaRestauracion(false), { completada: false, asentado: false })
  assert.deepEqual(reabrirVentanaRestauracion(null), { completada: true, asentado: true })
})
