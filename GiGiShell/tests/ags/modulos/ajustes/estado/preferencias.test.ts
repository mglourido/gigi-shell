// preferences.json: lo comparten el shell, Hyprland (Lua), init.sh y los monitores. Una clave que
// cambie de nombre, o que deje de leerse o guardarse, pierde el ajuste del usuario sin error.
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, GLib, simular, turno, vencer } from "../../../servicios/energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/preferences.json"
const borrados: string[] = []
simular({
  "gi://GLib": { default: { ...GLib, file_test: (r: string) => ficheros.has(r) || !r.endsWith(".json"), Dir: { open: () => { throw new Error("sin tapa") } } } },
  "gi://Gio": { default: { File: { new_for_path: (r: string) => ({ delete: () => borrados.push(r) }) } } },
  ags: { createState, createComputed: (fn: () => unknown) => ({ get: fn }) },
  "ags/process": { execAsync },
})
let n = 0
async function cargar(disco?: unknown): Promise<any> {
  ficheros.clear(); ejecutados.length = 0; borrados.length = 0
  if (disco !== undefined) ficheros.set(RUTA, typeof disco === "string" ? disco : JSON.stringify(disco))
  return import(`../../../../../ags/modulos/ajustes/estado/preferencias.ts?${++n}`)
}
const disco = () => JSON.parse(ficheros.get(RUTA)!)
/** Fuerza un guardado completo con un setter que escribe siempre. */
const guardar = (m: any) => { m.setTrayBarEnabled(m.trayBarEnabled.get()); return disco() }
const ordenes = () => ejecutados.map((a) => a.join(" "))
beforeEach(() => { ejecutados.length = 0 })

const FABRICA = {
  workspacePreview: true, spotifyBar: true, portadaSpotify: true, colorBarrasSpotify: "blanco",
  auraCaratulaSpotify: false, batteryBar: true, networkBar: true, micIndicator: true,
  screencastIndicator: true, volumeOsd: true, micOsd: true, brightnessOsd: true,
  startupVolumeMuted: false, startupMicMuted: false, startupBluetoothOff: false,
  microfonoAppsIgnoradas: [], audioDispositivosOcultos: [], trayBar: true, notificationBar: true,
  workspacesBar: true, titulosAppsWorkspace: true, lagartoBarra: false, workspaceAppLimit: 4,
  workspaceVisibleLimit: 9, barAutoHide: true, barraAvisoBateria: false,
  barraAvisoBateriaUsaUmbralAhorro: true, barraAvisoBateriaPct: 20, fpsAnimaciones: 120,
  fpsAnimacionesJuego: 30, fondoShell: "negro", acentoAdaptativo: false, acentoVideos: true,
  batteryMonitor: true, tempMonitor: true, ramMonitor: true, clipboardHistory: true,
  limpiezaPortapapelesAlIniciar: false, anclarVentanasRofi: true, traerVentanaUnica: true,
  escanerAppsInicio: false, absorberSuperSinAtajo: true, opacidadVentanasInactivas: "predeterminado",
  seguirVentanaAlMover: true, segundaVentanaAlLado: true, orion: true, orionAppsDefault: false,
  orionRecordarUltimaSeccion: false, orionNotisApps: ["whatsapp", "discord"],
  orionRutasEjecutables: [], orionComandosArchivo: [], updatesMonitor: true, updatesPeriodic: true,
  updatesIntervalHours: 3, updatesWatchList: [], gamingFreeze: true, escanerJuegos: true,
  pausaLuzNocturnaJuegos: true, pausaLuzNocturnaApps: [],
  silencioAuto: {
    juego: { modo: "todo", apps: [] }, apps: { modo: "todo", apps: [] },
    pantallaCompleta: { modo: "sistema", apps: [] },
  },
  popupsConversacion: ["discord", "zapzap"], autoDndFullscreenApps: [], popupDuracionNormalMs: 5500,
  popupDuracionSistemaMs: 10000, popupDuracionAccionesMs: 20000, timeFormat: "24h",
  relojBarraSegundos: false, relojQsSegundos: false, modoDaltonismo: "ninguno",
  botonApagado: "apagar", botonCuentaAtras: true, accionTapa: "suspender",
  tapaIgnorarConPantallaExterna: true, apagadoPreventivo: true, apagadoPreventivoPct: 3,
  apagadoPreventivoAccion: "apagar", transicionFondo: "animada", esperaArranqueFondo: null,
  medirEsperaArranque: false, accionesEnergiaOcultas: [],
}
/** Cada clave distinta de fábrica y válida. */
const PERSONAL: Record<string, unknown> = {
  ...Object.fromEntries(Object.entries(FABRICA).map(([k, v]) => [k, typeof v === "boolean" ? !v : v])),
  colorBarrasSpotify: "rgb", microfonoAppsIgnoradas: ["captura_falsa"],
  audioDispositivosOcultos: ["spk:alsa_Falso"], workspaceAppLimit: 6, workspaceVisibleLimit: 5,
  barraAvisoBateriaPct: 35, fpsAnimaciones: 60, fpsAnimacionesJuego: 20, fondoShell: "grafito",
  opacidadVentanasInactivas: "activado", orionNotisApps: ["mensajes"],
  orionRutasEjecutables: ["/datos/juegos"],
  orionComandosArchivo: [{ ext: "py", comando: "python3", terminal: true }],
  updatesIntervalHours: 12, updatesWatchList: ["paquete-falso"], pausaLuzNocturnaApps: ["editor"],
  silencioAuto: {
    juego: { modo: "nada", apps: ["a"] }, apps: { modo: "sistema", apps: ["b"] },
    pantallaCompleta: { modo: "nada", apps: ["c"] },
  },
  popupsConversacion: ["otra"], autoDndFullscreenApps: ["visor"], popupDuracionNormalMs: 3000,
  popupDuracionSistemaMs: 4000, popupDuracionAccionesMs: 5000, timeFormat: "12h",
  modoDaltonismo: "tritanopia", botonApagado: "menu", accionTapa: "suspensionFalsa",
  apagadoPreventivoPct: 15, apagadoPreventivoAccion: "hibernar", transicionFondo: "ahorro",
  esperaArranqueFondo: 4.5, accionesEnergiaOcultas: ["lock", "reboot"],
}

test("sin fichero o corrupto, valores de fábrica y cargar no escribe nada", async () => {
  for (const contenido of [undefined, "{a medias"]) {
    const m = await cargar(contenido)
    assert.equal(ficheros.get(RUTA), contenido === undefined ? undefined : "{}\n")
    ficheros.delete(RUTA) // qué hacer con un fichero corrupto al guardar no se fija aquí
    assert.deepEqual(guardar(m), FABRICA)
  }
})

test("todas las claves del usuario se leen y se vuelven a escribir igual", async () => {
  const m = await cargar(PERSONAL)
  assert.deepEqual(guardar(m), PERSONAL)
})

test("un tipo o valor inválido cae a fábrica sin arrastrar a los demás", async () => {
  const roto: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(FABRICA)) roto[k] = typeof v === "string" ? "???" : typeof v === "number" ? "9" : typeof v === "boolean" ? "si" : v === null ? "7" : 7
  const m = await cargar({ ...roto, lagartoBarra: true })
  ficheros.delete(RUTA) // encima de un tipo equivocado no se guarda: se prueba aparte
  assert.deepEqual(guardar(m), { ...FABRICA, lagartoBarra: true })
})

test("los números se acotan y las listas se limpian al cargar", async () => {
  const m = await cargar({
    workspaceAppLimit: 99, workspaceVisibleLimit: 0, barraAvisoBateriaPct: 0, fpsAnimaciones: 75,
    apagadoPreventivoPct: 90, esperaArranqueFondo: 25.55, popupDuracionNormalMs: 10,
    updatesIntervalHours: 2.9, orionNotisApps: [" Chat ", "chat", 4, ""],
    orionRutasEjecutables: ["~/juegos", "relativa", 3], updatesWatchList: ["a", " ", 2],
    microfonoAppsIgnoradas: ["X", "", null],
  })
  const d = guardar(m)
  assert.deepEqual(
    [d.workspaceAppLimit, d.workspaceVisibleLimit, d.barraAvisoBateriaPct, d.fpsAnimaciones,
      d.apagadoPreventivoPct, d.esperaArranqueFondo, d.popupDuracionNormalMs, d.updatesIntervalHours],
    [8, 1, 1, 120, 20, 10, 5500, 2])
  assert.deepEqual([d.orionNotisApps, d.orionRutasEjecutables, d.updatesWatchList, d.microfonoAppsIgnoradas],
    [["chat"], ["~/juegos"], ["a"], ["X"]])
})

test("claves antiguas: autoDnd y bordeRgbCaratulaSpotify", async () => {
  const m = await cargar({ autoDnd: true, bordeRgbCaratulaSpotify: true })
  assert.equal(m.auraCaratulaSpotify.get(), true)
  assert.deepEqual(m.silencioAuto.get(), {
    juego: { modo: "nada", apps: [] }, apps: { modo: "nada", apps: [] },
    pantallaCompleta: { modo: "sistema", apps: [] },
  })
})

test("setters: acotan, ignoran lo inválido y no reescriben sin cambios", async () => {
  const m = await cargar()
  m.setWorkspaceAppLimit(Number.NaN); m.setFpsAnimaciones(75); m.setColorBarrasSpotify("azul")
  m.setUpdatesIntervalHours(0); m.setBarraAvisoBateriaPct(20); m.setBotonApagado("apagar")
  m.setPopupDuracionNormalMs(Infinity); m.setFondoShell("negro")
  assert.equal(ficheros.has(RUTA), false)
  m.setWorkspaceAppLimit(50); m.setWorkspaceVisibleLimit(-3); m.setPopupDuracionSistemaMs(10)
  m.setApagadoPreventivoPct(1); m.setBarraAvisoBateriaPct(1000); m.setEsperaArranqueFondo(-2)
  const d = disco()
  assert.deepEqual([d.workspaceAppLimit, d.workspaceVisibleLimit, d.popupDuracionSistemaMs,
    d.apagadoPreventivoPct, d.barraAvisoBateriaPct, d.esperaArranqueFondo], [8, 1, 1000, 3, 100, 0])
  assert.deepEqual(ordenes(), [])
})

test("listas: añadir normalizando, quitar, y alternar", async () => {
  const m = await cargar()
  assert.equal(m.alternarDispositivoAudioOculto("spk:A"), true)
  assert.equal(m.alternarDispositivoAudioOculto("spk:A"), false)
  assert.equal(m.alternarAppMicrofonoIgnorada("B"), true)
  m.addPopupConversacion(" Chat "); m.removePopupConversacion("zapzap")
  m.addAutoDndApp("Visor"); m.addPausaLuzNocturnaApp("Editor"); m.removePausaLuzNocturnaApp("editor")
  m.addOrionNotisApp("Discord"); m.removeOrionNotisApp("whatsapp")
  m.addAppSilencio("juego", " Chat "); m.setModoSilencio("juego", "sistema")
  assert.equal(m.addOrionRutaEjecutables("relativa"), false)
  assert.equal(m.addOrionRutaEjecutables("~/bin"), true)
  assert.equal(m.setOrionComandoArchivo("py", "  ", false), false)
  assert.equal(m.setOrionComandoArchivo("py", "python3", true), true)
  const d = disco()
  assert.deepEqual([d.audioDispositivosOcultos, d.microfonoAppsIgnoradas], [[], ["B"]])
  assert.deepEqual([d.popupsConversacion, d.autoDndFullscreenApps, d.pausaLuzNocturnaApps, d.orionNotisApps],
    [["discord", "chat"], ["visor"], [], ["discord"]])
  assert.deepEqual(d.silencioAuto.juego, { modo: "sistema", apps: ["chat"] })
  assert.deepEqual(d.orionRutasEjecutables, ["~/bin"])
  assert.equal(d.orionComandosArchivo.length, 1)
  m.removeOrionComandoArchivo(d.orionComandosArchivo[0].ext); m.removeOrionRutaEjecutables("~/bin")
  assert.deepEqual([disco().orionComandosArchivo, disco().orionRutasEjecutables], [[], []])
})

test("el menú de energía no se puede dejar vacío", async () => {
  const m = await cargar()
  for (const id of ["lock", "logout", "suspend", "fake-suspend", "shutdown", "hibernate", "reboot"]) {
    m.setAccionEnergiaOculta(id, true)
  }
  assert.equal(disco().accionesEnergiaOcultas.length, 6)
})

test("lo que Hyprland aplica en caliente: guarda antes y ejecuta la orden exacta", async () => {
  const m = await cargar()
  m.setAbsorberSuperSinAtajo(false); m.setSegundaVentanaAlLado(false)
  m.setOpacidadVentanasInactivas("activado"); m.setModoDaltonismo("protanopia")
  m.setSeguirVentanaAlMover(false); m.setAnclarVentanasRofi(false)
  assert.deepEqual(ordenes(), [
    "hyprctl reload", "hyprctl reload",
    'hyprctl eval GiGiShell and GiGiShell.opacidad_inactivas and GiGiShell.opacidad_inactivas("activado")',
    'hyprctl eval GiGiShell.daltonismo("protanopia")',
  ])
  assert.equal(disco().seguirVentanaAlMover, false)
})

test("los monitores se relanzan o se matan con su interruptor", async () => {
  const m = await cargar()
  m.setScreencastIndicatorEnabled(false)
  m.setClipboardHistoryEnabled(false)
  m.setRamMonitorEnabled(false)
  await turno()
  assert.deepEqual(ordenes(), [
    "pkill -f screencast-monitor.sh",
    "/falso/config/hypr/scripts/clipboard-history.sh stop",
    "pkill -f hypr/scripts/ram-monitor[.]sh",
  ])
  assert.deepEqual(borrados, ["/falso/config/gigishell/screencast.json"])
  ejecutados.length = 0
  m.setRamMonitorEnabled(true); m.setScreencastIndicatorEnabled(true); m.setClipboardHistoryEnabled(true)
  await turno(); await turno()
  assert.ok(ordenes().includes("/falso/config/hypr/scripts/screencast-monitor.sh"))
  assert.ok(ordenes().includes("/falso/config/hypr/scripts/clipboard-history.sh start"))
  assert.ok(ejecutados.some((a) => a[0] === "setsid" && a.at(-1) === "/falso/casa/.config/hypr/scripts/ram-monitor.sh"))
})

test("actualizaciones: apagar mata y borra; cambiar lo vigilado reinicia solo si está encendido", async () => {
  const m = await cargar()
  m.addUpdatesWatch(" pkg "); m.addUpdatesWatch("pkg"); await turno(); await turno()
  assert.deepEqual(ordenes(), ["pkill -f updates-monitor.sh", "/falso/config/hypr/scripts/updates-monitor.sh"])
  ejecutados.length = 0
  m.setUpdatesMonitorEnabled(false)
  m.removeUpdatesWatch("pkg"); await turno()
  assert.deepEqual(ordenes(), ["pkill -f updates-monitor.sh"])
  assert.deepEqual(borrados, ["/falso/config/gigishell/updates.json"])
})

test("reloj 12h y 24h, con y sin segundos", async () => {
  const m = await cargar()
  const hora = (h: number) => ({ get_hour: () => h, format: (f: string) => f })
  assert.equal(m.formatClock(hora(9) as any), "%H:%M")
  assert.equal(m.formatClock(hora(9) as any, "24h", true), "%H:%M:%S")
  assert.equal(m.formatClock(hora(11) as any, "12h"), "%I:%M AM")
  assert.equal(m.formatClock(hora(12) as any, "12h", true), "%I:%M:%S PM")
})

test("el margen bajo la barra desaparece cuando la barra reserva su hueco", async () => {
  const m = await cargar()
  const margen = m.barTopMargin(40, 6)
  assert.equal(margen.get(), 40)
  m.setBarAutoHideEnabled(false)
  assert.equal(margen.get(), 6)
})

test("guardar conserva las claves puestas a mano que Ajustes no gestiona", async () => {
  const aMano = { maxVentanasEscritorio: 6, repartoVentanas: false, anchoMinimoVentana: 300, altoMinimoVentana: 200 }
  const m = await cargar({ ...aMano, trayBar: true })
  m.setTrayBarEnabled(false)
  assert.deepEqual([disco().trayBar, disco().maxVentanasEscritorio, disco().repartoVentanas,
    disco().anchoMinimoVentana, disco().altoMinimoVentana], [false, 6, false, 300, 200])
  // Cambiado a mano con el shell abierto: tampoco se pisa.
  ficheros.set(RUTA, JSON.stringify({ ...disco(), maxVentanasEscritorio: 3 }))
  m.setTrayBarEnabled(true)
  assert.equal(disco().maxVentanasEscritorio, 3)
})

test("guardar sobre algo que no es un objeto escribe un fichero válido", async () => {
  for (const roto of ["{a medias", "[1,2]", "null"]) {
    const m = await cargar(roto)
    m.setTrayBarEnabled(false)
    assert.deepEqual([disco().trayBar, disco()["0"]], [false, undefined], roto)
  }
})

test("un fichero que no se entiende va a copias de seguridad ya al arrancar y queda uno vacío", async () => {
  const m = await cargar('{ "trayBar": false, ')
  const copia = [...ficheros.keys()].find((k) => k.startsWith("/falso/config/gigishell/copias-de-seguridad/preferences.json."))!
  assert.equal(new TextDecoder().decode(ficheros.get(copia) as any), '{ "trayBar": false, ')
  assert.equal(ficheros.get(RUTA), "{}\n")
  m.setTrayBarEnabled(false)
  assert.equal(disco().trayBar, false)
  const sano = await cargar({ trayBar: true })
  sano.setTrayBarEnabled(false)
  assert.equal([...ficheros.keys()].some((k) => k.includes("copias-de-seguridad")), false)
})

test("un valor de tipo equivocado escrito a mano no se pisa: no se guarda nada y se avisa", async () => {
  for (const [clave, malo] of [["trayBar", "no"], ["workspaceAppLimit", "4"], ["orionNotisApps", "discord"],
    ["silencioAuto", { juego: { modo: 3 } }], ["esperaArranqueFondo", "auto"], ["timeFormat", null]] as const) {
    const texto = JSON.stringify({ [clave]: malo, maxVentanasEscritorio: 3 })
    const m = await cargar(texto)
    m.setLagartoBarraEnabled(true)
    assert.equal(ficheros.get(RUTA), texto, clave)
    vencer()
    assert.ok(ordenes().some((o) => o.includes("configuracion.sin-guardar") && o.includes(clave)), clave)
    ejecutados.length = 0
  }
})

test("la espera de arranque admite número o automático sin bloquear el guardado", async () => {
  for (const [antes, despues] of [[12.5, null], [null, 8]] as const) {
    const m = await cargar({ esperaArranqueFondo: antes })
    m.setEsperaArranqueFondo(despues)
    assert.equal(disco().esperaArranqueFondo, despues)
  }
})
