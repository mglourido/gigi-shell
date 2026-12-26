// Las rutas que el usuario añade a la limpieza automática o protege: solo entran las que el binario
// valida (en su forma canónica), y el rechazo se explica sin guardar nada.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados, sistema, turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { cargarComunes, entrada, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/almacenamiento.json" with { type: "json" }

const rutas = estado([] as string[])
const protegidas = estado(["/inventado/guardar"])

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/disco/preferencias": {
      rutasPersonalizadas: rutas, rutasProtegidas: protegidas,
      anadirRutaPersonalizada: espia("anadir"), quitarRutaPersonalizada: espia("quitar"),
      anadirRutaProtegida: espia("proteger"), quitarRutaProtegida: espia("desproteger"),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/disco/RutasPersonalizadas.tsx", { dobles: comunes })
}

for (const [nombre, componente, textosLista, validador, anadir, quitar, lista] of [
  ["limpieza", "default", t.auto.rutas, "--validar-ruta", "anadir", "quitar", rutas],
  ["protegidas", "RutasProtegidas", t.auto.protegidas, "--validar-protegida", "proteger", "desproteger", protegidas],
] as const) {
  test(`rutas de ${nombre}: valida con el binario, guarda la canónica y quita`, { skip: sinAgs }, async () => {
    ejecutados.length = 0
    const v = m[componente]()
    const campo = entrada(v, textosLista.placeholder)
    anotado()
    const anadirBoton = () => pulsar(boton(v, textosLista.anadir))
    campo.set_text("   ")
    anadirBoton()
    assert.deepEqual(ejecutados, [], "vacío no se valida")

    sistema.responder = () => "/inventado/canonica\n"
    campo.set_text("  ~/proyectos  ")
    anadirBoton()
    await turno()
    assert.deepEqual(ejecutados.map((a) => a.slice(1)), [["limpiar", validador, "~/proyectos"]])
    assert.ok(ejecutados[0][0].endsWith("/.local/bin/gigishell-almacenamiento"))
    assert.deepEqual(anotado(), [[anadir, "/inventado/canonica"]])
    assert.equal(campo.get_text(), "")

    sistema.responder = () => { throw new Error("está fuera de tu carpeta") }
    campo.set_text("/etc")
    campo.props.onActivate()
    await turno()
    const error = () => porClase(v, "alm-resultado")[0]
    assert.deepEqual(anotado(), [], "rechazada no se guarda")
    assert.equal(valor(error().props.visible), true)
    assert.ok(textos(error(), false).join("").includes("está fuera de tu carpeta"))
    assert.equal(campo.get_text(), "/etc", "se conserva para corregirla")

    lista.poner(["/inventado/uno", "/inventado/dos"])
    pulsar(porClase(v, "alm-ruta")[1].hijos.at(-1))
    assert.deepEqual(anotado(), [[quitar, "/inventado/dos"]])

    sistema.responder = () => "/inventado/tarde\n"
    campo.set_text("tarde")
    anadirBoton()
    desmontar()
    await turno()
    assert.deepEqual(anotado(), [], "cerrado el panel, no se guarda nada")
    sistema.responder = () => ""
  })
}
