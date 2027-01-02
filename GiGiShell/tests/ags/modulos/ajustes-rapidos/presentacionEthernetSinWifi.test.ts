import assert from "node:assert/strict"
import test from "node:test"
import { presentacionEthernetSinWifi } from "../../../../ags/modulos/ajustes-rapidos/presentacionEthernetSinWifi.ts"

const conexion = (nombre: string) => ({ interfaz: "enp1s0", nombre, velocidad: 1000 })

test("sin adaptadores o sin enlace muestra el aviso específico", () => {
  assert.deepEqual(presentacionEthernetSinWifi({ redHabilitada: true, dispositivos: 0, conectadas: [] }), {
    mostrarLista: false,
    conexiones: [],
    avisoVisible: true,
    aviso: "Este equipo no tiene red Wi-Fi ni Ethernet",
  })
  assert.equal(presentacionEthernetSinWifi({ redHabilitada: true, dispositivos: 1, conectadas: [] }).aviso,
    "El cable Ethernet no está conectado")
})

test("un único puerto conectado se describe en texto, sin lista de puertos", () => {
  const estado = presentacionEthernetSinWifi({ redHabilitada: true, dispositivos: 1, conectadas: [conexion("Oficina")] })
  assert.deepEqual(estado, {
    mostrarLista: false,
    conexiones: [conexion("Oficina")],
    avisoVisible: true,
    aviso: "Conectado por Ethernet a Oficina",
  })
})

test("varios puertos listan los conectados; apagado y ninguno conectado mantienen un aviso", () => {
  const conectadas = [conexion("Oficina")]
  assert.deepEqual(presentacionEthernetSinWifi({ redHabilitada: true, dispositivos: 2, conectadas }), {
    mostrarLista: true, conexiones: conectadas, avisoVisible: false,
    aviso: "Ninguna conexión Ethernet activa",
  })
  assert.deepEqual(presentacionEthernetSinWifi({ redHabilitada: true, dispositivos: 2, conectadas: [] }), {
    mostrarLista: true, conexiones: [], avisoVisible: true,
    aviso: "Ninguna conexión Ethernet activa",
  })
  assert.deepEqual(presentacionEthernetSinWifi({ redHabilitada: false, dispositivos: 2, conectadas }), {
    mostrarLista: true, conexiones: [], avisoVisible: true,
    aviso: "La red está desactivada",
  })
})
