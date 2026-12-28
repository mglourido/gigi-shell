// Ajustes > Diseño: cada interruptor escribe SU ajuste (el fallo típico es copiar la fila y dejar el
// setter de otra), y las filas de bandeja, micrófono, daltonismo, colores y fondo hacen lo que dicen.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, tiene, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, emisor, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, encendido, estado, interruptor, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/personalizacion.json" with { type: "json" }
import acc from "../../../../../ags/textos/ajustes/accesibilidad.json" with { type: "json" }

const b = t.barra
const INTERRUPTORES: [string, string][] = [
  [t.apariencia.desplazamientoSuave.titulo, "desplazamientoSuaveAjustes"],
  [t.apariencia.acento.titulo, "acentoAdaptativoEnabled"],
  [t.apariencia.acentoVideos.titulo, "acentoVideos"],
  [t.apariencia.auraCaratulaSpotify.titulo, "auraCaratulaSpotify"],
  [b.spotify.titulo, "spotifyBarEnabled"],
  [b.portadaSpotify.titulo, "portadaSpotifyEnabled"],
  [b.bateria.titulo, "batteryBarEnabled"],
  [b.red.titulo, "networkBarEnabled"],
  [b.indicadorMicrofono.titulo, "micIndicatorEnabled"],
  [b.compartirPantalla.titulo, "screencastIndicatorEnabled"],
  [b.bandeja.titulo, "trayBarEnabled"],
  [b.notificaciones.titulo, "notificationBarEnabled"],
  [b.lagarto.titulo, "lagartoBarraEnabled"],
  [b.workspaces.titulo, "workspacesBarEnabled"],
  [t.vistaPrevia.titulo, "wsPreviewEnabled"],
  [b.workspaces.titulosApps.titulo, "titulosAppsWorkspaceActivos"],
]

const prefs = ajustes({
  ...Object.fromEntries(INTERRUPTORES.map(([, n]) => [n, false])),
  colorBarrasSpotify: "rgb", fondoShell: "negro", modoDaltonismo: "ninguno",
})
const bandeja = ajustes({ trayOverflowAt: 4 })
const ocultas = estado([] as string[])
const conocidas = estado([{ id: "a", title: "App A", iconName: "" }, { id: "b", title: "App B", iconName: "i" }])
const ignoradas = estado([] as string[])
const origenes = estado(new Map<number, string>())
const audio = emisor({
  recorders: [
    { serial: 1, clave: "Grabadora", detalle: "voz" }, { serial: 2, clave: "medidor", detalle: "" },
    { serial: 3, clave: "Siempre", detalle: "" },
  ],
})

let m: any
if (!sinAgs) {
  const RUTA = "ags/modulos/ajustes"
  const comunes = await cargarComunes({
    "gi://AstalWp": { default: { get_default: () => ({ audio }) } },
    "ags/modulos/ajustes/preferences": {
      ...prefs, microfonoAppsIgnoradas: ignoradas, alternarAppMicrofonoIgnorada: espia("alternarMicro"),
    },
    "ags/modulos/ajustes/trayApps": {
      ...bandeja, hiddenTrayApps: ocultas, knownTrayApps: conocidas,
      hideTrayApp: espia("ocultar"), showTrayApp: espia("mostrar"), forgetTrayApp: espia("olvidar"),
    },
    "ags/modulos/ajustes/estado/preferencias": { ...prefs },
    "ags/modulos/ajustes/inicio/catalogoApps": { iconoDesdeCadena: (n: string) => n ? { n } : null },
    "ags/servicios/multimedia/capturasMicrofono": {
      CAPTURAS_IGNORADAS_SIEMPRE: ["Siempre"], claveCaptura: (c: any) => c.clave, detalleCaptura: (c: any) => c.detalle,
    },
    "ags/servicios/multimedia/origenCapturas": { origenCapturas: origenes, sincronizarOrigenes: espia("sincronizar") },
  })
  const cargar = (r: string) => cargarTsx(`${RUTA}/${r}.tsx`, { dobles: comunes })
  const Segmentado = await cargar("energia/Segmentado")
  comunes[`${RUTA}/energia/Segmentado`] = Segmentado
  for (const hijo of [
    "barra/CapturasMicrofono", "accesibilidad/OpcionDaltonismo", "personalizacion/SelectorFondoShell",
    "personalizacion/SelectorColorBarrasSpotify",
  ]) comunes[`${RUTA}/${hijo}`] = await cargar(hijo)
  m = await cargar("personalizacion/SeccionDiseno")
}

test("cada interruptor enciende y apaga su propio ajuste y refleja el valor", { skip: sinAgs }, () => {
  const v = m.default()
  for (const [titulo, nombre] of INTERRUPTORES) {
    const poner = `set${nombre[0].toUpperCase()}${nombre.slice(1)}`
    anotado()
    alternar(v, titulo)
    assert.deepEqual(anotado(), [[poner, true]], titulo)
    assert.equal(encendido(interruptor(v, titulo)), true, titulo)
    alternar(v, titulo)
    assert.deepEqual(anotado(), [[poner, false]], titulo)
  }
  desmontar()
})

test("apps de bandeja: ocultar, mostrar, olvidar y cuándo agrupar", { skip: sinAgs }, () => {
  prefs.trayBarEnabled.poner(true)
  const v = m.default()
  anotado()
  const filas = () => porClase(v, "sp-fila-compacta").filter((n) => porClase(n, "sp-rule-del").length === 1
    && textos(n, false).some((x) => x.startsWith("App ")))
  assert.equal(filas().length, 2)
  const [primera, segunda] = filas()
  const toggle = (f: any) => porClase(f, "qs-toggle")[0]
  assert.equal(encendido(toggle(primera)), true)
  pulsar(toggle(primera))
  ocultas.poner(["a"])
  assert.equal(encendido(toggle(primera)), false)
  pulsar(toggle(primera))
  pulsar(porClase(segunda, "sp-rule-del")[0])
  assert.deepEqual(anotado(), [["ocultar", "a"], ["mostrar", "a"], ["olvidar", "b"]])
  pulsar(boton(v, "+"))
  pulsar(boton(v, "−"))
  assert.deepEqual(anotado(), [["setTrayOverflowAt", 5], ["setTrayOverflowAt", 4]])
  ocultas.poner([])
  desmontar()
})

test("micrófono: una fila por app capturando o ignorada, y el sistema no se puede tocar", { skip: sinAgs }, () => {
  prefs.micIndicatorEnabled.poner(true)
  anotado()
  const v = m.default()
  assert.deepEqual(anotado(), [["sincronizar", audio.recorders]])
  const titulos = () => textos(v).filter((x) => ["Grabadora", "medidor", "Siempre", "Vieja"].includes(x))
  assert.deepEqual(titulos(), ["Grabadora", "medidor"])
  alternar(v, "Grabadora")
  assert.deepEqual(anotado(), [["alternarMicro", "Grabadora"]])
  ignoradas.poner(["Grabadora", "Vieja"])
  assert.deepEqual(titulos(), ["Grabadora", "medidor", "Vieja"])
  assert.equal(encendido(interruptor(v, "Grabadora")), false)
  origenes.poner(new Map([[2, "sistema"]]))
  const delSistema = interruptor(v, "medidor")
  assert.equal(valor(delSistema.props.sensitive), false)
  assert.equal(encendido(delSistema), false)
  ignoradas.poner([])
  origenes.poner(new Map())
  desmontar()
  assert.equal(audio.escuchas(), 0, "no quedan señales colgadas del servicio de audio")
})

test("daltonismo: elegir un modo, cambiar a otro y apagarlo", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  alternar(v, acc.modos.protanopia.titulo)
  alternar(v, acc.modos.tritanopia.titulo)
  assert.equal(encendido(interruptor(v, acc.modos.protanopia.titulo)), false)
  alternar(v, acc.modos.tritanopia.titulo)
  assert.deepEqual(anotado().map((a) => a[1]), ["protanopia", "tritanopia", "ninguno"])
  desmontar()
})

test("color de las barras de Spotify y fondo del shell: cada opción guarda la suya y queda marcada", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const opcion = (texto: string) => boton(v, texto)
  const c = t.apariencia.barrasSpotify.opciones
  pulsar(opcion(c.blanco))
  assert.ok(tiene(opcion(c.blanco), "active") && !tiene(opcion(c.rgb), "active"))
  pulsar(opcion(c.rgb))
  const f = t.apariencia.fondo.opciones
  for (const x of ["gris", "grafito", "negro"] as const) {
    pulsar(opcion(f[x]))
    assert.ok(tiene(opcion(f[x]), "active"))
  }
  assert.deepEqual(anotado(), [["setColorBarrasSpotify", "blanco"], ["setColorBarrasSpotify", "rgb"],
    ["setFondoShell", "gris"], ["setFondoShell", "grafito"], ["setFondoShell", "negro"]])
  desmontar()
})
