// Ajustes > Energía: cada interruptor, deslizador, casilla, selector y desplegable escribe SU ajuste;
// lo que depende del equipo o de otro ajuste se enseña o se bloquea. Todo son dobles: no se toca
// TLP, ni el brillo, ni la hibernación.
import assert from "node:assert/strict"
import test from "node:test"
import { pulsar, textos, valor } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, desmontar, deTipo, espia } from "../../_dobles.ts"
import { ajustes, alternar, cargarComunes, encendido, estado, interruptor, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/energia.json" with { type: "json" }
import { ACCIONES_ENERGIA } from "../../../../../ags/modulos/menu-energia/acciones.ts"

const DE_AHORRO: [string, string][] = [
  [t.forzar.titulo, "forcePowerSave"],
  [t.tlp.automatico.titulo, "tlpAutoInPowerSave"],
  [t.tlp.sav.titulo, "tlpSavInPowerSave"],
  [t.brillo.titulo, "reduceBrightnessInPowerSave"],
  [t.refresco.titulo, "reduceRefreshInPowerSave"],
  [t.notificaciones.titulo, "suspendNotifFilters"],
  [t.vistasPrevias.titulo, "pauseWsPreviewInPowerSave"],
  [t.procesosFondo.titulo, "freezeBackgroundInPowerSave"],
  [t.spotify.titulo, "hideSpotifyBarInPowerSave"],
  [t.ondaSpotify.titulo, "fallbackWaveInPowerSave"],
  [t.mascota.titulo, "hideMascotaInPowerSave"],
  [t.transparencia.titulo, "opaquePanelsInPowerSave"],
  [t.transparenciaVentanas.titulo, "opaqueWindowsInPowerSave"],
]
const DE_PREFERENCIAS: [string, string][] = [
  [t.apagadoPreventivo.titulo, "apagadoPreventivo"],
  [t.botonEncendido.cuentaAtras.titulo, "botonCuentaAtras"],
  [t.tapa.externa.titulo, "tapaIgnorarConPantallaExterna"],
]

const ahorro = ajustes({
  ...Object.fromEntries(DE_AHORRO.map(([, n]) => [n, false])),
  powerSaveThreshold: 30, powerSaveBrightnessMode: "fijo", powerSaveBrightnessPct: 40,
  powerSaveBrightnessDropPct: 10, powerSaveRefreshHz: 60,
})
const prefs = ajustes({
  ...Object.fromEntries(DE_PREFERENCIAS.map(([, n]) => [n, false])),
  apagadoPreventivoPct: 8, apagadoPreventivoAccion: "apagar", botonApagado: "apagar", accionTapa: "suspender",
})
const ocultas = estado([] as string[])
const activo = estado(false)
const brillo = estado(true)
const hibernable = estado(true)
const teclaCedida = estado(true as boolean | null)
const tapaCedida = estado(true as boolean | null)
const tlp = estado<string | null>("normal")
const tlpPerfil = estado("auto")
const tlpOcupado = estado(false)
let sondeos = 0

let m: any
if (!sinAgs) {
  const RUTA = "ags/modulos/ajustes/energia"
  const comunes = await cargarComunes({
    "ags/servicios/energia/powerState": { ...ahorro, bateriaPresente: estado(true), powerSaveActive: activo, batteryStatusText: estado("87 % · cargando") },
    "ags/servicios/pantalla/brightness": { brightnessSupported: brillo },
    "ags/servicios/energia/tlp": { tlpAvailable: true, tlpMode: tlp, tlpBusy: tlpOcupado, tlpPerfil },
    "ags/servicios/energia/tlpAuto": { seleccionarModoTlp: espia("tlp") },
    "ags/modulos/ajustes/preferences": {
      ...prefs, accionesEnergiaOcultas: ocultas, APAGADO_PREVENTIVO_MIN: 3, APAGADO_PREVENTIVO_MAX: 20,
      setAccionEnergiaOculta: (clase: string, oculta: boolean) => {
        espia("ocultar")(clase, oculta)
        ocultas.poner(oculta ? [...ocultas(), clase] : ocultas().filter((c) => c !== clase))
      },
    },
    "ags/servicios/energia/hibernacion": {
      comprobarHibernacion: espia("comprobar"), hibernacionActivable: hibernable, hibernacionMotivo: estado("Sin swap"),
    },
    "ags/servicios/energia/botonEncendido": {
      ACCIONES_BOTON_ENCENDIDO: ["apagar", "suspender", "nada"], comprobarBotonEncendido: espia("comprobarBoton"),
      teclaCedidaAHyprland: teclaCedida,
    },
    "ags/servicios/energia/tapaPortatil": {
      ACCIONES_TAPA: ["suspender", "nada"], comprobarTapa: espia("comprobarTapa"), hayTapa: true,
      tapaCedidaAHyprland: tapaCedida,
    },
    "ags/servicios/pantalla/service": {
      monitors: estado([{ availableModes: ["1920x1080@59.95Hz", "1920x1080@143.97Hz"] }, {}]),
      acquirePoll: () => { sondeos++ }, releasePoll: () => { sondeos-- },
    },
    "ags/utilidades/deslizador": { conectarCambioDeslizador: (d: any, fn: unknown) => { d.cambiar = fn } },
  })
  comunes[`${RUTA}/Segmentado`] = await cargarTsx(`${RUTA}/Segmentado.tsx`, { dobles: comunes })
  m = await cargarTsx(`${RUTA}/SeccionEnergia.tsx`, { dobles: comunes })
}

const visible = (v: any, texto: string) => textos(v).includes(texto)
const desplegable = (v: any, titulo: string) => junto(v, titulo, (n) => n.tipo === "DisplaySelect")

test("cada interruptor enciende y apaga su propio ajuste", { skip: sinAgs }, () => {
  const v = m.default()
  for (const [lista, estados] of [[DE_AHORRO, ahorro], [DE_PREFERENCIAS, prefs]] as const) {
    for (const [titulo, nombre] of lista) {
      const poner = `set${nombre[0].toUpperCase()}${nombre.slice(1)}`
      anotado()
      alternar(v, titulo)
      assert.deepEqual(anotado(), [[poner, true]], titulo)
      assert.equal(encendido(interruptor(v, titulo)), true, titulo)
      alternar(v, titulo)
      assert.deepEqual(anotado(), [[poner, false]], titulo)
      assert.equal(estados[nombre](), false)
    }
  }
  desmontar()
  assert.equal(sondeos, 0, "suelta el sondeo de monitores")
})

test("umbrales y brillo: casilla y deslizador escriben el mismo ajuste con sus límites", { skip: sinAgs }, () => {
  ahorro.reduceBrightnessInPowerSave.poner(true)
  prefs.apagadoPreventivo.poner(true)
  const v = m.default()
  anotado()
  const casillas = deTipo(v, "InlineEditableValue")
  const deslizadores = deTipo(v, "Gtk.Scale")
  const esperado = [
    ["setApagadoPreventivoPct", 3, 20], ["setPowerSaveThreshold", 0, 100],
    ["setPowerSaveBrightnessPct", 5, 100], ["setPowerSaveBrightnessDropPct", 1, 100],
  ] as const
  assert.equal(casillas.length, 4)
  assert.equal(deslizadores.length, 4)
  for (const [poner, min, max] of esperado) {
    const i = casillas.findIndex((c) => c.props.min === min && c.props.max === max)
    casillas[i].props.onCommit(min + 1)
    const d = deslizadores.find((x) => x.props.adjustment.lower === min && x.props.adjustment.upper === max)!
    d.cambiar(min + 2)
    assert.deepEqual(anotado(), [[poner, min + 1], [poner, min + 2]])
    assert.equal(d.props.adjustment.value, min + 2, `${poner}: el deslizador sigue al ajuste`)
  }
  ahorro.reduceBrightnessInPowerSave.poner(false)
  prefs.apagadoPreventivo.poner(false)
  desmontar()
})

test("selectores: TLP, modo de brillo y acción del apagado preventivo", { skip: sinAgs }, () => {
  ahorro.reduceBrightnessInPowerSave.poner(true)
  prefs.apagadoPreventivo.poner(true)
  const v = m.default()
  anotado()
  pulsar(boton(v, t.tlp.ahorro))
  tlpOcupado.poner(true)
  assert.equal(valor(boton(v, t.tlp.ahorro).props.sensitive), false)
  assert.ok(visible(v, t.tlp.aplicando))
  tlpOcupado.poner(false)
  pulsar(boton(v, t.brillo.modoRelativo))
  assert.equal(visible(v, t.brillo.nivel), false, "en relativo no hay nivel fijo")
  assert.ok(visible(v, t.brillo.modoDescripcionRelativa))
  pulsar(boton(v, t.brillo.modoFijo))
  pulsar(boton(v, t.apagadoPreventivo.hibernar))
  assert.deepEqual(anotado(), [["tlp", "ahorro"], ["setPowerSaveBrightnessMode", "relativo"],
    ["setPowerSaveBrightnessMode", "fijo"], ["setApagadoPreventivoAccion", "hibernar"]])
  const aviso = () => textos(v).some((x) => x.startsWith(t.apagadoPreventivo.sinHibernacion))
  assert.equal(aviso(), false)
  hibernable.poner(false)
  assert.equal(aviso(), true)
  brillo.poner(false)
  assert.ok(visible(v, t.brillo.sinSoporte) && !visible(v, t.brillo.modo))
  brillo.poner(true)
  hibernable.poner(true)
  prefs.apagadoPreventivoAccion.poner("apagar")
  prefs.apagadoPreventivo.poner(false)
  ahorro.reduceBrightnessInPowerSave.poner(false)
  desmontar()
})

test("desplegables: botón de encendido, tapa y refresco, con sus avisos", { skip: sinAgs }, () => {
  ahorro.reduceRefreshInPowerSave.poner(true)
  const v = m.default()
  anotado()
  const hz = desplegable(v, t.refresco.nivel)
  assert.deepEqual(valor(hz.props.options).map((o: any) => o.value), ["144", "60"])
  hz.props.onSelect("144")
  desplegable(v, t.botonEncendido.titulo).props.onSelect("nada")
  desplegable(v, t.tapa.titulo).props.onSelect("nada")
  assert.deepEqual(anotado(), [["setPowerSaveRefreshHz", 144], ["setBotonApagado", "nada"], ["setAccionTapa", "nada"]])
  assert.equal(valor(interruptor(v, t.botonEncendido.cuentaAtras.titulo).props.sensitive), false, "«nada» no cuenta atrás")
  assert.equal(valor(interruptor(v, t.tapa.externa.titulo).props.sensitive), false)
  assert.ok(!visible(v, t.botonEncendido.aviso) && !visible(v, t.tapa.aviso))
  teclaCedida.poner(false)
  tapaCedida.poner(false)
  assert.ok(visible(v, t.botonEncendido.aviso) && visible(v, t.tapa.aviso))
  prefs.botonApagado.poner("apagar")
  prefs.accionTapa.poner("suspender")
  assert.ok(!visible(v, t.botonEncendido.aviso) && !visible(v, t.tapa.aviso))
  teclaCedida.poner(true)
  tapaCedida.poner(true)
  ahorro.reduceRefreshInPowerSave.poner(false)
  desmontar()
})

test("menú de energía: ocultar acciones, pero nunca la última", { skip: sinAgs }, () => {
  const v = m.default()
  anotado()
  const [primera, ...resto] = ACCIONES_ENERGIA
  alternar(v, primera.etiqueta)
  assert.deepEqual(anotado(), [["ocultar", primera.claseCss, true]])
  alternar(v, primera.etiqueta)
  assert.deepEqual(anotado(), [["ocultar", primera.claseCss, false]])
  ocultas.poner(resto.map((a) => a.claseCss))
  assert.equal(valor(interruptor(v, primera.etiqueta).props.sensitive), false)
  assert.notEqual(valor(interruptor(v, resto[0].etiqueta).props.sensitive), false)
  ocultas.poner([])
  assert.notEqual(valor(interruptor(v, primera.etiqueta).props.sensitive), false)
  desmontar()
})

test("si falta la configuración registrada, se puede seleccionar Normal y se ve aparte el perfil impuesto", { skip: sinAgs }, () => {
  tlp.poner(null)
  tlpPerfil.poner("sav")
  const v = m.default()
  assert.equal(visible(v, t.tlp.sinRegistrar), true)
  assert.equal(visible(v, t.tlp.impuesto.sav), true)
  anotado()
  pulsar(boton(v, t.tlp.normal))
  assert.deepEqual(anotado(), [["tlp", "normal"]])
  desmontar()
  tlp.poner("normal")
  tlpPerfil.poner("auto")
})
