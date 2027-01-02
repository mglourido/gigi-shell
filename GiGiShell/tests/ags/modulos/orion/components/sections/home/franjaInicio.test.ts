// Franja de Inicio entera, pulsando cada botón y rueda: tema puesto, carrusel (Reciente,
// Notificaciones, Abiertas), «Jugando ahora» y «Sonando». Con Orion «abierto» y con datos inventados.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, creados, emitir, pulsar, tiene, universal, widget } from "../../../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../../../_tsx.ts"
import { ejecutados, ficheros, relojes, vencer } from "../../../../../servicios/energia/_falsos.ts"
import { controladores, gesto, hallar, hondo, leido, todos } from "../../../_orion.ts"
import { sinRestos } from "../../../../_dobles.ts"

const hecho: unknown[][] = []
const apunta = (nombre: string) => (...a: unknown[]) => { hecho.push([nombre, ...a]) }

const [orionVisible, ponerVisible] = createState(false)
const [activeSection, ponerSeccion] = createState("inicio")
const [currentWallpaper, ponerFondo] = createState("/f/atardecer_neon-2.png")
const [currentGroup, ponerGrupo] = createState("")
const [wallpapersConfig] = createState({
  franjas: [{ id: "f", nombre: "Siempre", start: "00:00" }],
  grupos: [{ id: "g", nombre: "Montaña", tramos: [{ start: "00:00", paths: ["/f/a.png"] }, { start: "12:00", paths: ["/f/b.png"] }] }],
})
const [historial, ponerHistorial] = createState([] as any[])
const [notifications, ponerNotis] = createState([] as any[])
const [appsNotis] = createState(["charla"])
const [clientesJuego, ponerJuegos] = createState([] as any[])
const [juegoEnFoco, ponerFoco] = createState(null as string | null)
const [reproductores, ponerReproductores] = createState([] as any[])
const [revision, ponerRevision] = createState(0)
const [spotify] = createState(0)
const [ticInicio, ponerTic] = createState(0)
let ventanas: any[] = []
let avisarVentanas: (() => void) | null = null
let escuchasDispositivo = 0
let dispositivo: { glifo: string; nombre: string; local: boolean } | null = null

const Gtk = universal("Gtk")
Gtk.Fixed = function (props: object) {
  const fija = widget("Gtk.Fixed", props)
  fija.put = (hijo: unknown) => fija.append(hijo)
  return fija
}
const Gdk = { ScrollUnit: { WHEEL: "rueda", SURFACE: "tactil" }, Rectangle: class {} }

let m: any
if (!sinAgs) {
  const dobles: Record<string, Record<string, unknown>> = {
    "ags/gtk4": { Gtk, Gdk },
    "gi://GioUnix?version=2.0": { default: { DesktopAppInfo: { new: (id: string) =>
      id === "editor.desktop" ? { get_icon: () => null, get_filename: () => "/falso/apps/editor.desktop" } : null } } },
    "gi://Gio": { default: {} },
    "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => ventanas }) } },
    "ags/servicios/pantalla/fps": { topeFps: (n: number) => n },
    "ags/modulos/orion/state": { orionVisible, activeSection,
      setSection: apunta("seccion"), hidePanel: apunta("cerrar"), showAppContext: apunta("ficha") },
    "ags/modulos/orion/data/wallpaperConfig": { currentWallpaper, currentGroup, wallpapersConfig, applyRandom: apunta("aleatorio") },
    "ags/modulos/orion/data/historial": { historial, borrarHistorial: () => ponerHistorial([]), registrarAtajo: apunta("atajo") },
    "ags/modulos/orion/data/launch": { launchApp: apunta("lanzar") },
    "ags/modulos/orion/data/appResolver": { extractBin: (e: string) => e.split(" ")[0] },
    "ags/modulos/orion/data/ticInicio": { ticInicio },
    "ags/modulos/orion/components/sections/rice/comunes": { miniatura: () => widget("miniatura"), nombreDe: (r: string) => r.split("/").at(-1)!.replace(/\.\w+$/, "") },
    "ags/modulos/orion/components/shared/tarjetaApp": { crearIconoApp: () => widget("icono") },
    "ags/modulos/orion/components/shell/SearchBar": { mostrarEnBusqueda: apunta("buscar") },
    "ags/modulos/orion/components/sections/home/volumenApp": { crearVolumenApp: () => ({
      fila: widget("volumen"), enlazar() {}, arrastrando: () => false, alSoltar() {} }) },
    "ags/servicios/escritorios/escritorioEnfocado": { idEscritorioEnfocado: () => 2 },
    "ags/servicios/escritorios/controlador": { obtenerHyprland: () => ({ get_clients: () => ventanas }), suscribirDatosEscritorios: (f: () => void) => {
      avisarVentanas = f; f(); return () => { avisarVentanas = null } } },
    "ags/servicios/ventanas/emergentesX11": { filtrarVentanasDeUsuario: (v: any[]) => v },
    "ags/servicios/aplicaciones/entradasEscritorio": { obtenerEntradaEscritorio: (c: any) => ({ nombre: c.class.toUpperCase() }) },
    "ags/servicios/escritorios/iconos": { obtenerIconosClientesEscritorio: (cs: any[]) =>
      cs.map((c) => ({ direccion: c.address, icono: c.class, esGlifo: false, iconoGio: null })) },
    "ags/utilidades/fpsRecorrido": { escalaDeWidget: () => 1, hzDeWidget: () => 60, intervaloPorPixel: () => 16 },
    "ags/servicios/juegos/registro": { clientesJuego, clienteJuegoEnFoco: juegoEnFoco },
    "ags/servicios/juegos/iconos": { GLIFO_JUEGO: "J", describirJuego: (c: any) => ({ nombre: c.title, icono: null, nombreIcono: "j" }) },
    "ags/servicios/multimedia/mpris": { reproductoresMultimedia: reproductores, revisionMultimedia: revision,
      obtenerEstadoReproductor: (r: any) => r.estado },
    "ags/servicios/multimedia/mediaClient": { findMediaClient: (r: any, cs: any[]) => cs.find((c) => c.class === r.ventana) },
    "ags/servicios/multimedia/colorCaratula": { ACENTO_MEDIA_PREDETERMINADO: 0, semillaDeCaratula: () => 0,
      tonosDeAcento: () => ({ acentoLegible: [1, 2, 3] }) },
    "ags/servicios/multimedia/dispositivoActual": { cambiosDispositivo: spotify, describirDispositivo: () => dispositivo,
      pedirDispositivo: () => { escuchasDispositivo++; return () => { escuchasDispositivo-- } } },
    "ags/servicios/multimedia/streamDeReproductor": { streamEsDeReproductor: () => false, streamEsDeJuego: () => false },
    "ags/servicios/multimedia/presetsApps": { propsDeStream: () => ({}) },
    "ags/modulos/notificaciones/store": { notifications, openNotifPanel: apunta("panelNotis"), getAppIcon: () => "N" },
    "ags/estado/shell": { closeAllPanels: apunta("cerrarPaneles") },
    "ags/modulos/ajustes/preferences": { orionNotisApps: appsNotis },
  }
  // Las tarjetas y el carrusel van en archivos propios: se cargan de verdad, con los mismos dobles.
  const ruta = "ags/modulos/orion/components/sections/home"
  for (const pieza of ["CarruselFranja", "PaginaAbiertas", "TarjetaJugando", "TarjetaSonando"]) {
    dobles[`${ruta}/${pieza}`] = await cargarTsx(`${ruta}/${pieza}.tsx`, { dobles })
  }
  m = await cargarTsx(`${ruta}/franjaInicio.tsx`, { dobles })
}

let raiz: any
if (!sinAgs) {
  raiz = m.FranjaInicio()
  // Como en el escritorio: la franja se monta con Orion cerrado y luego se abre.
  for (const w of [...creados]) if (w.senales.has("map")) emitir(w, "map")
  ponerVisible(true)
}

const fi = () => hondo(raiz)
const carrusel = () => hallar(raiz, "fc-carrusel")
const tituloCarrusel = () => hallar(carrusel(), "fi-eyebrow").props.label
const puntos = () => todos(carrusel(), "fc-punto")
const punto = (titulo: string) => puntos().find((p) => p.props.tooltipText === titulo)
const pagina = (nombre: string) => {
  const pila = hondo(carrusel()).find((n) => n.tipo === "Gtk.Stack")
  return pila.llamadas.find(([f, a]: [string, unknown[]]) => f === "add_named" && a[1] === nombre)[1][0]
}
const limpiar = () => { hecho.length = 0; ejecutados.length = 0 }

test("tema actual: nombre del fondo, clic lleva a Temas y el botón pide uno al azar", { skip: sinAgs }, () => {
  const tarjeta = hallar(raiz, "fi-tema")
  assert.deepEqual(leido(tarjeta), ["TEMA ACTUAL", "Atardecer neon 2", "Fondo suelto", "Franja: Siempre"])
  limpiar()
  gesto(tarjeta, "GestureClick", "released")
  pulsar(hallar(tarjeta, "fi-aleatorio"))
  assert.deepEqual(hecho, [["seccion", "rice"], ["aleatorio"]])

  ponerGrupo("g"); ponerFondo("/f/a.png")
  const texto = leido(tarjeta)
  for (const t of ["COLECCIÓN", "Montaña", "2 fondos · A"]) assert.ok(texto.includes(t), `${t}: ${texto}`)
  assert.ok(texto.some((t) => /^(00:00 → 12:00|12:00 → 00:00)$/.test(t)), texto.join())
  ponerFondo("")
  assert.ok(leido(tarjeta).includes("Sin fondo aplicado"))
})

test("sin nada reciente solo está Reciente, con su texto de vacío", { skip: sinAgs }, () => {
  assert.equal(tituloCarrusel(), "RECIENTE")
  assert.deepEqual([punto("Reciente").visible, punto("Notificaciones").visible], [true, false])
  assert.ok(leido(pagina("reciente")).includes("Lo que abras, fijes o busques en atajos aparecerá aquí"))
})

test("Reciente: clic abre la ficha, doble clic lanza y la papelera borra el historial", { skip: sinAgs }, () => {
  ponerHistorial([
    { tipo: "app", accion: "abierta", id: "editor.desktop", nombre: "Editor", exec: "editor -n", icono: "", ts: Date.now() },
    { tipo: "atajo", binding: "SUPER + T", descripcion: "Terminal", ts: Date.now() },
    { tipo: "app", accion: "fijada", id: "b.desktop", nombre: "B", exec: "b", icono: "", ts: Date.now() },
    { tipo: "app", accion: "abierta", id: "c.desktop", nombre: "Sobra", exec: "c", icono: "", ts: Date.now() },
  ])
  const filas = () => todos(pagina("reciente"), "fh-fila")
  assert.equal(filas().length, 3)

  limpiar()
  pulsar(filas()[0])
  const ficha = hecho[0][1] as any
  assert.deepEqual([ficha.appId, ficha.execRaw, ficha.execName, ficha.desktopFile],
    ["editor.desktop", "editor -n", "editor", "/falso/apps/editor.desktop"])
  ficha.launch()
  assert.deepEqual(hecho.at(-1), ["lanzar", "editor -n", { id: "editor.desktop", nombre: "Editor", icono: "" }])

  limpiar()
  gesto(filas()[0], "GestureClick", "pressed", 2)
  pulsar(filas()[0])
  assert.deepEqual(hecho.map(([n]) => n), ["lanzar", "cerrar"])

  limpiar()
  relojes.clear()
  pulsar(filas()[1])
  assert.deepEqual(hecho, [["seccion", "keybinds"], ["buscar", "SUPER + T"]])
  vencer()
  assert.deepEqual(hecho.at(-1), ["atajo", "SUPER + T", "Terminal"])

  const accion = hallar(carrusel(), "fc-accion")
  emitir(accion, "clicked")
  assert.equal(filas().length, 0)
})

test("notificaciones recientes: solo las de las apps elegidas; caducan solas", { skip: sinAgs }, () => {
  const aviso = (appName: string, extra = {}) => ({ appName, summary: appName, body: "", timestamp: Date.now(), ...extra })
  relojes.clear()
  ponerNotis([aviso("Otra"), aviso("Charla", { source: "system" }), aviso("Charla", { timestamp: Date.now() - 600_000 })])
  assert.equal(punto("Notificaciones").visible, false)
  ponerNotis([aviso("Mi Charla", { summary: "hola" }), aviso("Otra")])
  assert.equal(punto("Notificaciones").visible, true)
  assert.equal(tituloCarrusel(), "NOTIFICACIONES", "lo que acaba de llegar se adelanta")
  const filas = todos(pagina("notificaciones"), "fh-fila")
  assert.equal(filas.length, 1)
  assert.ok(leido(filas[0]).includes("hola"))

  limpiar()
  pulsar(filas[0])
  assert.deepEqual(hecho.map(([n]) => n), ["cerrar", "cerrarPaneles", "panelNotis"])
  limpiar()
  emitir(hallar(carrusel(), "fc-accion"), "clicked")
  assert.ok(hecho.some(([n]) => n === "panelNotis"))

  // El temporizador de caducidad, con la notificación ya vieja, quita la página.
  assert.ok(relojes.size >= 1)
  notifications().forEach((n: any) => { n.timestamp -= 600_000 })
  vencer()
  assert.equal(punto("Notificaciones").visible, false)
  assert.equal(tituloCarrusel(), "RECIENTE")
})

const ventana = (address: string, clase: string, ws: number, title = address) =>
  ({ address, class: clase, title, workspace: { id: ws, name: String(ws) } })

test("Abiertas: una fila por escritorio y app; cada botón abre la ficha de SU ventana", { skip: sinAgs }, () => {
  ventanas = [ventana("0x1", "web", 3), ventana("0x2", "web", 2, "uno"), ventana("0x3", "web", 2, "dos"), ventana("0x4", "editor", 2)]
  avisarVentanas!()
  assert.equal(punto("Abiertas").visible, true)
  assert.equal(tituloCarrusel(), "RECIENTE", "Abiertas nunca es la página de entrada")
  pulsar(punto("Abiertas"))
  assert.equal(tituloCarrusel(), "ABIERTAS")
  const lista = hallar(pagina("abiertas"), "fh-lista", "workspace 3")
  // El escritorio enfocado (2) primero; dentro, por nombre.
  assert.deepEqual(lista.hijos.map((f: any) => leido(f).join(" ")),
    ["EDITOR workspace 2", "WEB workspace 2", "WEB workspace 3"])
  limpiar()
  pulsar(todos(lista, "fa-ventana")[1])
  assert.deepEqual((hecho[0][1] as any).ventana, { direccion: "0x3", titulo: "dos", escritorio: "2" })
  limpiar()
  pulsar(lista.hijos[2])
  assert.equal((hecho[0][1] as any).ventana.direccion, "0x1")
})

test("Abiertas: la rueda mueve la lista; en el borde el ratón se la queda y el touchpad la suelta", { skip: sinAgs }, () => {
  const caja = pagina("abiertas")
  let valor = 0, alto = 300
  caja.props.vadjustment = { get_upper: () => alto, get_page_size: () => 100, get_value: () => valor,
    set_value: (v: number) => { valor = v } }
  const [rueda] = controladores(caja, "EventControllerScroll")
  const girar = (dy: number, unidad = "rueda") => {
    rueda.props.current_event = { get_unit: () => unidad }
    return emitir(rueda, "scroll", 0, dy)[0]
  }
  assert.equal(girar(1), true)
  assert.equal(valor, 26)
  valor = 200
  assert.equal(girar(1), true)
  assert.equal(girar(1, "tactil"), false)
  alto = 100
  assert.equal(girar(1), false, "si cabe entera, la rueda es del carrusel")
})

test("carrusel: la rueda pasa de página y el touchpad no salta varias de un gesto", { skip: sinAgs }, () => {
  const [rueda] = controladores(carrusel(), "EventControllerScroll")
  rueda.props.current_event = { get_unit: () => "rueda" }
  pulsar(punto("Reciente"))
  emitir(rueda, "scroll", 0, 1)
  assert.equal(tituloCarrusel(), "ABIERTAS")
  emitir(rueda, "scroll", 0, -1)
  assert.equal(tituloCarrusel(), "RECIENTE")

  rueda.props.current_event = { get_unit: () => "tactil", get_deltas: () => [0, 3] }
  emitir(rueda, "scroll-begin")
  emitir(rueda, "scroll", 0, 1)
  emitir(rueda, "scroll", 0, 1)
  assert.equal(tituloCarrusel(), "ABIERTAS")
  emitir(rueda, "scroll", 0, -1)
  assert.equal(tituloCarrusel(), "RECIENTE")

  // Un gesto NUEVO en el mismo sentido no espera la pausa del anterior.
  const gestoNuevo = () => { emitir(rueda, "scroll-begin"); emitir(rueda, "scroll", 0, 1); return tituloCarrusel() }
  assert.equal(gestoNuevo(), "ABIERTAS")
  assert.notEqual(gestoNuevo(), "ABIERTAS")
})

const jugando = () => hallar(raiz, "fj-tarjeta")
const juego = (address: string, title: string, pid = 0) => ({ address, title, class: title, initialClass: title, pid, workspace: { id: 4 } })

test("jugando ahora: datos del juego en foco; clic lo enfoca y la rueda cambia de juego", { skip: sinAgs }, () => {
  ficheros.set("/proc/uptime", "1000.0 1.0")
  ficheros.set("/proc/77/stat", `77 (juego) S ${"0 ".repeat(18)}0`)
  ponerFoco("b"); ponerJuegos([juego("0xa", "Uno"), juego("0xb", "Dos", 77)])
  assert.equal(jugando().visible, true)
  let t = leido(jugando())
  for (const x of ["Dos", "EN FOCO", "2/2"]) assert.ok(t.includes(x), `${x}: ${t}`)
  assert.ok(t.some((x) => x.startsWith("Escritorio 4")), t.join())

  limpiar()
  pulsar(hondo(jugando()).find((n) => n.tipo === "Gtk.Button"))
  assert.deepEqual(hecho, [["cerrar"]])
  assert.deepEqual(ejecutados, [["hyprctl", "dispatch", "hl.dsp.focus({window='address:0xb'})"]])

  assert.equal(gesto(jugando(), "EventControllerScroll", "scroll", 0, 1), true)
  t = leido(jugando())
  assert.ok(t.includes("Uno") && !t.includes("EN FOCO"), t.join())
  ponerJuegos([juego("0xa", "Uno")])
  assert.equal(gesto(jugando(), "EventControllerScroll", "scroll", 0, 1), false, "con uno solo no hay a dónde")
})

test("jugando ahora: el color del hover late solo con el ratón encima", { skip: sinAgs }, () => {
  relojes.clear()
  gesto(jugando(), "EventControllerMotion", "enter")
  gesto(jugando(), "EventControllerMotion", "enter")
  assert.equal(relojes.size, 1)
  gesto(jugando(), "EventControllerMotion", "leave")
  assert.equal(relojes.size, 0)
  gesto(jugando(), "EventControllerMotion", "enter")
  emitir(jugando(), "unmap")
  assert.equal(relojes.size, 0)
  ponerJuegos([])
  assert.equal(jugando().visible, false)
})

function reproductor(nombre: string, esSpotify: boolean, extra: object = {}) {
  return {
    bus_name: nombre, identity: nombre, ventana: nombre, length: 200, position: 50,
    can_go_previous: true, can_go_next: true, can_control: true, can_raise: true,
    previous: apunta(`anterior ${nombre}`), next: apunta(`siguiente ${nombre}`),
    play_pause: apunta(`pausa ${nombre}`), raise: apunta(`raise ${nombre}`),
    estado: { esSpotify, reproduciendo: true, titulo: `Pista ${nombre}`, artista: "Alguien", caratula: "" },
    ...extra,
  }
}
/** Las dos mitades de «Sonando», izquierda y derecha. */
const sonando = () => todos(raiz, "fs-tarjeta")
const dentro = (t: any) => leido(t)

test("sonando: cada control manda la orden a su reproductor", { skip: sinAgs }, () => {
  ponerReproductores([reproductor("lista", true)])
  const [izq, der] = sonando()
  assert.deepEqual([izq.visible, der.visible], [true, false])
  assert.ok(dentro(izq).includes("SONANDO") && dentro(izq).includes("Pista lista"))
  const controles = todos(izq, "fs-control")
  limpiar()
  for (const b of controles) pulsar(b)
  assert.deepEqual(hecho.map(([n]) => n), ["anterior lista", "pausa lista", "siguiente lista"])
  assert.deepEqual([dentro(izq).includes("0:50"), dentro(izq).includes("-2:30")], [true, true])
})

test("sonando: carátula y título llevan a la ventana sin cerrar Orion; sin ventana, raise", { skip: sinAgs }, () => {
  const [izq] = sonando()
  ventanas = [ventana("0x9", "lista", 1)]
  limpiar()
  pulsar(todos(izq, "fs-abrir")[0])
  assert.deepEqual(ejecutados, [["hyprctl", "dispatch", "hl.dsp.focus({window='address:0x9'})"]])
  assert.deepEqual(hecho, [])
  ventanas = []
  limpiar()
  pulsar(todos(izq, "fs-abrir")[1])
  assert.deepEqual([hecho, ejecutados], [[["raise lista"]], []])
})

test("sonando: Spotify a la izquierda y el resto a la derecha, con flechas y rueda", { skip: sinAgs }, () => {
  ponerReproductores([reproductor("video", false), reproductor("lista", true), reproductor("radio", false, { length: -1 })])
  const [izq, der] = sonando()
  assert.ok(dentro(izq).includes("Pista lista") && dentro(der).includes("Pista video") && dentro(der).includes("1/2"))
  relojes.clear()
  pulsar(todos(der, "fs-cambiar")[1])
  pulsar(todos(der, "fs-cambiar")[1])
  for (let i = 0; i < 3; i++) vencer()
  assert.ok(dentro(der).includes("Pista radio"), dentro(der).join())
  // Un directo no enseña progreso, pero conserva el sitio.
  assert.equal(hallar(der, "fs-fila-progreso").props.opacity, 0)
  assert.equal(gesto(der, "EventControllerScroll", "scroll", 0, -1), true)
  for (let i = 0; i < 3; i++) vencer()
  assert.ok(dentro(der).includes("Pista video"))
  assert.equal(gesto(izq, "EventControllerScroll", "scroll", 0, 1), false)
  assert.equal(hallar(der, "fs-contenido").clases.size, 1, "no queda ninguna clase de la transición")
})

test("sonando: el progreso sigue el tic y un salto se anima hasta el sitio", { skip: sinAgs }, () => {
  ponerReproductores([reproductor("lista", true)])
  const [izq] = sonando()
  const barra = hondo(izq).find((n) => n.tipo === "Gtk.DrawingArea" && tiene(n, "fs-progreso"))
  barra.props.width = 100
  barra.props.mapped = true
  barra.props.color = { red: 0, green: 0, blue: 0, alpha: 1 }
  const pintado = () => {
    const tramos: number[] = []
    const draw = barra.llamadas.find(([n]: [string]) => n === "set_draw_func")[1][0]
    let ultimo = 0
    const cr = new Proxy({}, { get: (_t, p) => (...a: number[]) => {
      if (p === "arc") ultimo = Math.max(ultimo, a[0] + a[2])
      if (p === "fill") { tramos.push(Math.round(ultimo)); ultimo = 0 }
    } })
    draw(barra, cr, 100, 3)
    return tramos
  }
  assert.deepEqual(pintado(), [24, 100], "lo sonado llega hasta el 25 % menos el hueco")
  relojes.clear()
  reproductores()[0].position = 150
  ponerTic(1)
  assert.ok(dentro(izq).includes("2:30"))
  assert.equal(relojes.size, 1, "el salto se anima")
  const ahora = Date.now
  Date.now = () => ahora() + 1000
  try { vencer() } finally { Date.now = ahora }
  assert.equal(relojes.size, 0, "y el temporizador se suelta al llegar")
  assert.deepEqual(pintado(), [74, 100])
})

test("sonando: rehacer la tarjeta no vacía la barra de progreso, que se reutiliza", { skip: sinAgs }, () => {
  ponerReproductores([reproductor("lista", true)])
  const barra = hondo(sonando()[0]).find((n) => n.tipo === "Gtk.DrawingArea" && tiene(n, "fs-progreso"))
  ponerRevision(revision() + 1)
  assert.ok(hondo(sonando()[0]).includes(barra))
  const dibujos = barra.llamadas.filter(([f]: [string]) => f === "set_draw_func").map(([, a]: any) => a[0])
  assert.ok(!dibujos.includes(null), "sin su función de dibujo quedaría en blanco")
})

test("sonando: dice dónde suena y marca lo que no es este equipo", { skip: sinAgs }, () => {
  dispositivo = { glifo: "M", nombre: "Móvil", local: false }
  ponerReproductores([reproductor("lista", true)])
  const [izq] = sonando()
  const chip = () => hallar(izq, "fs-dispositivo")
  assert.deepEqual([leido(chip()), chip().clases.has("externo")], [["M", "Móvil"], true])
  dispositivo = { glifo: "P", nombre: "Este PC", local: true }
  ponerReproductores([reproductor("lista", true)])
  assert.deepEqual([leido(chip()), chip().clases.has("externo")], [["P", "Este PC"], false])
  dispositivo = null
})

test("con Orion cerrado nada se rehace ni queda escuchando; al reabrir se pone al día", { skip: sinAgs }, () => {
  assert.equal(escuchasDispositivo, 2, "una por tarjeta, con Inicio a la vista")
  ponerSeccion("apps")
  assert.equal(escuchasDispositivo, 0)
  assert.equal(raiz.props.visible(), false)
  ponerSeccion("inicio")
  ponerVisible(false)
  assert.equal(escuchasDispositivo, 0)
  assert.equal(avisarVentanas, null, "las señales de Hyprland se sueltan")
  const [izq] = sonando()
  const antes = dentro(izq)
  relojes.clear()
  ponerReproductores([reproductor("otro", true)])
  ponerNotis([{ appName: "Charla", summary: "x", body: "", timestamp: Date.now() }])
  ponerRevision(1)
  assert.deepEqual(dentro(izq), antes)
  assert.equal(relojes.size, 0)
  ponerVisible(true)
  assert.ok(dentro(izq).includes("Pista otro"))
  assert.equal(tituloCarrusel(), "NOTIFICACIONES")
  assert.notEqual(avisarVentanas, null)
})

test("la franja de un monitor que se va no deja suscripciones ni temporizadores", { skip: sinAgs }, () => {
  sinRestos(() => m.FranjaInicio())
})
