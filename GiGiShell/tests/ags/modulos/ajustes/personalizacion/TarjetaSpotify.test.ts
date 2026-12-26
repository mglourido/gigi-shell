// Tarjeta de vinculación de Spotify: qué se ve en cada estado y qué hace cada botón. La vinculación
// real (navegador, credenciales) se intercepta entera.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { cargarComunes, entrada, estado } from "../_comunes.ts"
import textosAjustes from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }

const t = textosAjustes.spotify
const vinculado = estado(false)
const enCurso = estado(false)
const error = estado("")

let m: any
if (!sinAgs) {
  const comunes = await cargarComunes({
    "ags/servicios/spotify/vinculacion": {
      spotifyVinculado: vinculado, vinculacionEnCurso: enCurso, errorVinculacion: error,
      sincronizarVinculacion: espia("sincronizar"), vincularSpotify: espia("vincular"),
      desvincularSpotify: espia("desvincular"), cancelarVinculacion: espia("cancelar"),
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/personalizacion/TarjetaSpotify.tsx", { dobles: comunes })
}

const activo = (v: any, texto: string) => valor(boton(v, texto).props.sensitive)

test("sin vincular: exige los dos datos y vincula con lo escrito", { skip: sinAgs }, () => {
  anotado()
  const v = m.default()
  assert.deepEqual(anotado(), [["sincronizar"]])
  assert.ok(textos(v).includes(t.estado.sinVincular))
  assert.equal(textos(v).includes(t.botones.desvincular), false)
  assert.equal(activo(v, t.botones.vincular), false)
  entrada(v, t.clientId.placeholder).set_text("  id-inventado ")
  assert.equal(activo(v, t.botones.vincular), false)
  entrada(v, t.clientSecret.placeholder).set_text("   ")
  assert.equal(activo(v, t.botones.vincular), false, "solo espacios no vale")
  entrada(v, t.clientSecret.placeholder).set_text("secreto-inventado")
  assert.equal(activo(v, t.botones.vincular), true)
  pulsar(boton(v, t.botones.vincular))
  assert.deepEqual(anotado(), [["vincular", "  id-inventado ", "secreto-inventado"]])

  enCurso.poner(true)
  assert.ok(textos(v).includes(t.estado.esperando))
  assert.equal(activo(v, t.botones.vincular), false)
  assert.equal(valor(entrada(v, t.clientId.placeholder).props.sensitive), false)
  pulsar(boton(v, t.botones.cancelar))
  assert.deepEqual(anotado(), [["cancelar"]])

  error.poner("credenciales rechazadas")
  enCurso.poner(false)
  assert.ok(textos(v).includes("credenciales rechazadas"))
  assert.equal(entrada(v, t.clientSecret.placeholder).texto, "secreto-inventado", "con error no se borra lo escrito")
  error.poner("")
  enCurso.poner(true)
  vinculado.poner(true)
  enCurso.poner(false)
  assert.equal(entrada(v, t.clientSecret.placeholder).texto, "", "al vincular se borran las credenciales")
  assert.ok(textos(v).includes(t.estado.vinculada))
  desmontar()
})

test("vinculada: volver a vincular, cancelar la edición y desvincular", { skip: sinAgs }, () => {
  vinculado.poner(true)
  const v = m.default()
  anotado()
  assert.equal(textos(v).includes(t.botones.vincular), false)
  pulsar(boton(v, t.botones.volver))
  assert.ok(textos(v).includes(t.botones.vincular))
  entrada(v, t.clientSecret.placeholder).set_text("a medias")
  pulsar(boton(v, t.botones.cancelar))
  assert.equal(entrada(v, t.clientSecret.placeholder).texto, "")
  assert.equal(textos(v).includes(t.botones.vincular), false)
  pulsar(boton(v, t.botones.desvincular))
  assert.deepEqual(anotado().map((a) => a[0]), ["desvincular"])
  desmontar()
})
