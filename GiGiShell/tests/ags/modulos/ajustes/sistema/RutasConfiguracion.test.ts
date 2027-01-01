// Ajustes > Sistema > Rutas de configuración: una fila por servicio, que guarda solo la suya.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, pulsar, textos, tiene } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, desmontar, llamadas } from "../../_dobles.ts"
import { cargarComunes } from "../_comunes.ts"
import { normalizarRuta, SERVICIOS_RUTA } from "../../../../../ags/servicios/sistema/rutasServiciosDatos.ts"
import t from "../../../../../ags/textos/ajustes/rutas.json" with { type: "json" }

const guardadas: Record<string, string> = {}
let falla = false
let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/sistema/rutasServicios": {
      rutaGuardada: (s: string) => guardadas[s] ?? "",
      guardarRuta: (s: string, texto: string) => {
        llamadas.push(["guardarRuta", s, texto])
        if (falla) return false
        guardadas[s] = normalizarRuta(texto)!
        return true
      },
      estadoRuta: (s: string) => {
        llamadas.push(["estadoRuta", s])
        if (s === "sudoers") return { estado: "sin-comprobar", fichero: "" }
        return guardadas[s] === "/vacia" ? { estado: "ausente", fichero: "" } : { estado: "encontrado", fichero: `/f/${s}` }
      },
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/sistema/RutasConfiguracion.tsx", { dobles: comunes })
}

function montar() {
  const v = m.default()
  const entradas = arbol(v).filter((n) => n?.props?.placeholderText === t.detectar)
  const botones = arbol(v).filter((n) => n?.props?.label === t.guardar && n.props.onClicked)
  return { v, entradas, botones }
}
const enRojo = (v: any) => arbol(v).filter((n) => n?.props && tiene(n, "error")).length
const escribir = (entrada: any, texto: string) => { entrada.get_text = () => texto; entrada.set_text = (n: string) => { texto = n } }

test("una fila por servicio, en orden y con lo guardado", { skip: sinAgs }, () => {
  guardadas.sddm = "/opt/s"
  const { v, entradas, botones } = montar()
  assert.deepEqual(entradas.map((e) => e.props.text), ["", "", "", "", "", "/opt/s", ""])
  assert.equal(botones.length, 7)
  const vistos = textos(v)
  const titulos = SERVICIOS_RUTA.map((s) => vistos.indexOf(t.servicios[s].titulo))
  assert.deepEqual(titulos, [...titulos].sort((a, b) => a - b))
  assert.ok(!titulos.includes(-1))
  assert.ok(vistos.includes("Encontrado: /f/sddm") && vistos.includes(t.sinComprobar))
  desmontar(); anotado()
})

test("el botón e Intro guardan y solo refrescan su fila", { skip: sinAgs }, () => {
  const { v, entradas, botones } = montar()
  anotado()
  escribir(entradas[5], " /vacia/ ")
  pulsar(botones[5])
  assert.deepEqual(anotado(), [["guardarRuta", "sddm", " /vacia/ "], ["estadoRuta", "sddm"]])
  assert.equal(entradas[5].get_text(), "/vacia", "enseña lo que ha quedado guardado")
  assert.ok(textos(v).includes(`Ruta guardada. ${t.ausente}`), "confirma que se ha guardado")
  assert.equal(enRojo(v), 0, "que falte el fichero no es un error")
  escribir(entradas[6], "/s")
  pulsar(botones[6])
  assert.ok(textos(v).includes(`Ruta guardada. ${t.sinComprobar}`))
  anotado()
  escribir(entradas[2], "")
  entradas[2].props.onActivate()
  assert.deepEqual(anotado(), [["guardarRuta", "udev", ""], ["estadoRuta", "udev"]])
  assert.ok(textos(v).includes("Se detectará automáticamente. Encontrado: /f/udev"))
  desmontar()
})

test("lo que no se guarda se explica y se queda escrito", { skip: sinAgs }, () => {
  const { v, entradas, botones } = montar()
  anotado()
  escribir(entradas[0], "etc/x")
  pulsar(botones[0])
  assert.deepEqual(anotado(), [])
  assert.ok(textos(v).includes(t.noAbsoluta))
  assert.equal(enRojo(v), 1)
  assert.equal(entradas[0].get_text(), "etc/x")
  falla = true
  escribir(entradas[0], "/etc/x")
  pulsar(botones[0])
  falla = false
  assert.ok(textos(v).includes(t.noGuardada))
  assert.equal(entradas[0].get_text(), "/etc/x")
  desmontar(); anotado()
})
