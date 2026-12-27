// Sección Temas entera, pulsando sus botones con wallpaperConfig.ts real: qué se le pide a
// wallpaper.sh y qué queda en wallpapers.json / wallpaper.json. Los tests de abajo son recorridos
// seguidos: cada uno parte de lo que dejó el anterior.
import assert from "node:assert/strict"
import test from "node:test"
import { createState, emitir, pulsar, universal, widget } from "../../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../../_tsx.ts"
import { ejecutados, ficheros, relojes, turno, vencer } from "../../../../servicios/energia/_falsos.ts"
import { gesto, hallar, hondo, leido, todos } from "../../_orion.ts"
import { desmontar, sinRestos } from "../../../_dobles.ts"

const DIR = "/falso/config/gigishell"
const ESTADO = `${DIR}/wallpaper.json`, CONFIG = `${DIR}/wallpapers.json`
const SH = "/falso/config/hypr/scripts/wallpaper.sh"
let fondos = ["/f/alba.png", "/f/brisa.png", "/f/cielo.png", "/f/duna.mp4"]
ficheros.set(ESTADO, JSON.stringify({ randomOnStart: true, current: "/f/brisa.png", currentGroup: "" }))
ficheros.set(CONFIG, JSON.stringify({ franjas: [], grupos: [], fondos: {} }))
GLib.get_user_cache_dir = () => "/falso/cache"

let cambiaCarpeta: () => void = () => {}
let vigilantes = 0
const miniaturas: string[][] = []
const [acentoOn] = createState(true)
const [videosOn] = createState(true)

// El deslizador mira sus controladores para quitar el de la rueda.
// GTK siempre trae un color puesto en su botón de color.
const Gtk = universal("Gtk")
Gtk.ColorDialogButton = function (props: object) {
  return widget("Gtk.ColorDialogButton", { ...props, rgba: { red: 0, green: 0, blue: 0 } })
}

Gtk.Scale = function (props: object) {
  const escala = widget("Gtk.Scale", props)
  escala.observe_controllers = () => ({ get_n_items: () => 0 })
  return escala
}

let RiceSection: any
if (!sinAgs) {
  // Las librerías quedan fijadas en la primera carga: el doble de Gtk va en ella.
  const interruptor = await cargarTsx("ags/componentes/Interruptor.tsx", { dobles: { "ags/gtk4": { Gtk } } })
  ;({ RiceSection } = await cargarTsx("ags/modulos/orion/components/sections/RiceSection.tsx", {
    dobles: {
      "gi://Gio": { default: { FileMonitorFlags: { NONE: 0 }, File: { new_for_path: () => ({
        monitor_file: () => ({ connect: () => 1 }) }) } } },
      "gi://Gdk": { default: { RGBA: class {
        red = 0; green = 0; blue = 0
        parse(hex: string) {
          ;[this.red, this.green, this.blue] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
          return true
        }
      } } },
      "ags/utilidades/rutas": { RAIZ_REPO: "/falso/repo" },
      "ags/componentes/Interruptor": interruptor,
      "ags/servicios/fondos/carpetasFondos": {
        listWallpapers: () => fondos, huellasDe: () => ({}), sincronizarVigilancia: () => {},
        alCambiarFondos: (f: () => void) => { cambiaCarpeta = f; vigilantes++; return () => { vigilantes-- } },
      },
      "ags/modulos/orion/services/wallpaperThumbs": {
        THUMB_W: 200, THUMB_H: 112,
        loadThumbnails: (rutas: string[], listo: (p: string, t: object) => void) => {
          miniaturas.push(rutas)
          for (const r of rutas) listo(r, {})
        },
      },
      "ags/servicios/fondos/acento": { paletaCalculada: async () => ["#112233", "#445566", "#778899"] },
      "ags/servicios/fondos/acentoPreferencias": { ajustesAcento: createState({ manuales: [null, null, null] })[0] },
      "ags/modulos/ajustes/preferences": { acentoAdaptativoEnabled: acentoOn, acentoVideos: videosOn },
    },
  }))
}

const json = (r: string) => JSON.parse(ficheros.get(r)!)
const cfg = () => json(CONFIG)
const esperar = async () => { for (let i = 0; i < 8; i++) await turno() }
/** Lo que se le ha pedido a wallpaper.sh desde la última vez. */
async function ordenes(): Promise<string[]> {
  await esperar()
  const r = ejecutados.filter((a) => a[0] === SH).map((a) => a.slice(1).join(" "))
  ejecutados.length = 0
  return r
}

let raiz: any, pila: any, rejilla: any, flow: any
const ajenos = vigilantes // los que se apuntan al importar, no al montar la sección
if (!sinAgs) {
  raiz = RiceSection()
  pila = hondo(raiz).find((n) => n.tipo === "Gtk.Stack")
  rejilla = pila.llamadas.find(([n]: [string]) => n === "add_named")[1][0]
  flow = hondo(rejilla).find((n) => n.tipo === "Gtk.FlowBox")
  flow.remove_all = () => { for (const h of [...flow.hijos]) flow.remove(h) }
}
/** La vista que el Stack enseña ahora. */
function vista(): any {
  if (pila.props.visible_child_name === "rejilla") return rejilla
  return pila.llamadas.filter(([n]: [string]) => n === "add_named").at(-1)[1][0]
}
const tarjetas = () => flow.hijos as any[]
const abrir = () => { raiz.props.mapped = true; emitir(raiz, "map") }
const cerrar = () => { raiz.props.mapped = false; emitir(raiz, "unmap") }
const icono = (nombre: string) => {
  const b = hondo(rejilla).find((n) => n.clases.has("rice-random-btn")
    && hondo(n).some((h) => h.props.iconName === nombre))
  assert.ok(b, nombre)
  return b
}
const atras = () => pulsar(hallar(vista(), "rice-back-btn"))
function escribir(entrada: any, texto: string, como: "activate" | "salir" = "activate") {
  entrada.set_text(texto)
  if (como === "activate") emitir(entrada, "activate")
  else gesto(entrada, "EventControllerFocus", "leave")
}

test("la rejilla pinta los fondos, marca el puesto y solo consulta la hora con la sección a la vista", { skip: sinAgs }, async () => {
  relojes.clear()
  abrir()
  assert.equal(tarjetas().length, 4)
  assert.deepEqual(tarjetas().map((t) => t.clases.has("wp-current")), [false, true, false, false])
  assert.ok(leido(rejilla).includes("Sin franjas horarias"))
  assert.deepEqual(miniaturas.at(-1), fondos)
  assert.equal(relojes.size, 1)
  cerrar()
  assert.equal(relojes.size, 0)
  abrir()
})

test("clic en un fondo lo aplica; el botón aleatorio pide uno al azar", { skip: sinAgs }, async () => {
  pulsar(tarjetas()[2])
  assert.deepEqual(await ordenes(), ["/f/cielo.png"])
  pulsar(icono("media-playlist-shuffle-symbolic"))
  assert.deepEqual(await ordenes(), ["--random"])
})

test("el interruptor de aleatorio al iniciar se guarda sin pisar el fondo puesto", { skip: sinAgs }, () => {
  pulsar(hallar(rejilla, "qs-toggle"))
  assert.deepEqual([json(ESTADO).randomOnStart, json(ESTADO).current], [false, "/f/brisa.png"])
  pulsar(hallar(rejilla, "qs-toggle"))
  assert.equal(json(ESTADO).randomOnStart, true)
})

test("franjas: crear las de fábrica, renombrar, cambiar hora, añadir y borrar", { skip: sinAgs }, async () => {
  pulsar(icono("alarm-symbolic"))
  pulsar(hallar(vista(), "rice-btn", "Crear día, tarde y noche"))
  assert.equal(cfg().franjas.length, 3)
  const [primera] = todos(vista(), "rice-row")
  const nombre = () => cfg().franjas[0].nombre
  const campo = hallar(primera, "rice-nombre"), hora = hallar(primera, "rice-hora")
  const original = nombre()

  escribir(campo, "  Mañana  ", "salir")
  assert.equal(nombre(), "Mañana")
  // Volver al nombre con el que se abrió el editor también se guarda.
  escribir(campo, original)
  assert.equal(nombre(), original)
  escribir(campo, "Otra")
  escribir(campo, "   ")
  assert.deepEqual([nombre(), campo.props.text], ["Otra", "Otra"])

  ejecutados.length = 0
  escribir(hora, "630")
  assert.equal(cfg().franjas[0].start, "06:30")
  assert.deepEqual(await ordenes(), ["--auto"])
  assert.ok(leido(vista()).includes("hasta 06:30"), "el rango de la franja anterior se actualiza")
  escribir(hora, "99:99")
  assert.deepEqual([cfg().franjas[0].start, hora.props.text, hora.clases.has("invalida")], ["06:30", "06:30", true])
  escribir(hora, cfg().franjas[1].start)
  assert.deepEqual([cfg().franjas[0].start, hora.props.text, hora.clases.has("invalida")], ["06:30", "06:30", true])

  pulsar(hallar(vista(), "rice-btn", "Añadir franja"))
  assert.equal(cfg().franjas.length, 4)
  pulsar(todos(vista(), "rice-icon-btn")[0])
  assert.equal(cfg().franjas.length, 3)
  assert.deepEqual(await ordenes(), ["--auto"])
  atras()
  assert.equal(vista(), rejilla)
  assert.ok(leido(rejilla).some((t) => t.startsWith("Ahora: ")))
})

test("modo edición: el clic abre la ficha y no cambia el fondo", { skip: sinAgs }, async () => {
  const lapiz = icono("document-edit-symbolic")
  pulsar(lapiz)
  assert.ok(lapiz.clases.has("activo"))
  ejecutados.length = 0
  pulsar(tarjetas()[0])
  assert.deepEqual(await ordenes(), [])
  assert.ok(leido(vista()).includes("alba"))
})

test("ficha de un fondo: franjas en las que sale y «Aplicar ahora»", { skip: sinAgs }, async () => {
  const ids = cfg().franjas.map((f: any) => f.id)
  const chips = () => todos(vista(), "rice-chip")
  assert.ok(chips().every((c) => c.clases.has("on")))
  pulsar(chips()[0])
  assert.deepEqual(cfg().fondos["/f/alba.png"].franjas, ids.slice(1))
  assert.ok(!chips()[0].clases.has("on"))
  pulsar(chips()[0])
  assert.equal(cfg().fondos["/f/alba.png"], undefined, "todas marcadas es lo mismo que ninguna")
  await ordenes()
  pulsar(hallar(vista(), "rice-btn", "Aplicar ahora"))
  assert.deepEqual(await ordenes(), ["/f/alba.png"])
})

test("énfasis: quitarlo, colores propios y volver a los calculados", { skip: sinAgs }, async () => {
  await esperar()
  const botones = hondo(vista()).filter((n) => n.tipo === "Gtk.ColorDialogButton")
  assert.equal(botones.length, 3)
  botones[1].rgba = { red: 1, green: 0, blue: 0 }
  emitir(botones[1], "notify::rgba")
  assert.deepEqual(cfg().fondos["/f/alba.png"].acentos, [null, "#ff0000", null])
  pulsar(hallar(vista(), "rice-btn", "Volver a los calculados"))
  assert.equal(cfg().fondos["/f/alba.png"], undefined)
  assert.equal(botones[1].rgba.red, 0x44 / 255)
  pulsar(hallar(vista(), "qs-toggle"))
  assert.equal(cfg().fondos["/f/alba.png"].sinEnfasis, true)
  pulsar(hallar(vista(), "qs-toggle"))
  assert.equal(cfg().fondos["/f/alba.png"], undefined)
})

test("ajustes de imagen: se guardan al parar de mover, se restablecen y no se pierden al cerrar", { skip: sinAgs }, () => {
  const [brillo] = hondo(vista()).filter((n) => n.tipo === "Gtk.Scale")
  const guardado = () => cfg().fondos["/f/alba.png"]?.imagen?.brillo
  relojes.clear()
  emitir(brillo, "change-value", null, 5)
  emitir(brillo, "change-value", null, 10)
  assert.equal(guardado(), undefined)
  assert.equal(relojes.size, 1, "un solo guardado pendiente aunque el deslizador emita muchos valores")
  vencer()
  assert.equal(guardado(), 10)
  pulsar(hallar(vista(), "rice-btn", "Restablecer"))
  assert.equal(guardado(), undefined)

  emitir(brillo, "change-value", null, 7)
  const ficha = hondo(vista()).find((n) => n.senales.has("unrealize"))
  relojes.clear()
  emitir(ficha, "unrealize")
  assert.equal(guardado(), 7)
  atras()
})

test("ficha sin franjas: «Configurar franjas» lleva al editor", { skip: sinAgs }, () => {
  pulsar(icono("alarm-symbolic"))
  while (todos(vista(), "rice-icon-btn").length) pulsar(todos(vista(), "rice-icon-btn")[0])
  assert.deepEqual(cfg().franjas, [])
  atras()
  pulsar(tarjetas()[2])
  pulsar(hallar(vista(), "rice-btn", "Configurar franjas"))
  assert.ok(leido(vista()).includes("Franjas horarias"))
  atras()
})

const grupo = () => cfg().grupos[0]
const tramos = () => grupo().tramos.map((t: any) => [t.start, t.paths.map((p: string) => p.slice(3))])
/** La tarjeta de la hora `h` del editor de grupo. */
const tramo = (h: string) => todos(vista(), "rice-tramo").find((t) => hallar(t, "rice-hora").props.text === h)

test("crear un grupo desde la ficha y repartirlo en tramos con una plantilla", { skip: sinAgs }, async () => {
  pulsar(tarjetas()[0])
  pulsar(hallar(vista(), "rice-btn", "Crear grupo con este fondo"))
  assert.equal(tramos().length, 1)
  assert.deepEqual(tramos()[0][1], ["alba.png"])
  assert.equal(todos(vista(), "rice-icon-btn").length, 0, "el único tramo no se puede borrar")
  const plantilla = hondo(hallar(vista(), "rice-plantillas")).filter((n) => n.clases.has("rice-btn"))[0]
  await ordenes()
  pulsar(plantilla)
  assert.ok(tramos().length > 1)
  assert.deepEqual(tramos()[0][1], ["alba.png"])
  assert.deepEqual(await ordenes(), ["--auto"])
})

test("grupo: renombrar y volver al nombre de antes", { skip: sinAgs }, () => {
  const campo = hallar(vista(), "rice-nombre")
  const original = grupo().nombre
  escribir(campo, "Montañas")
  assert.equal(grupo().nombre, "Montañas")
  escribir(campo, original, "salir")
  assert.equal(grupo().nombre, original)
  escribir(campo, "Mar")
  escribir(campo, "")
  assert.deepEqual([grupo().nombre, campo.props.text], ["Mar", "Mar"])
})

test("grupo: cambiar la hora de un tramo dos veces seguidas; repetir la de otro se rechaza", { skip: sinAgs }, () => {
  const [primero, segundo] = grupo().tramos.map((t: any) => t.start)
  const hora = hallar(tramo(segundo), "rice-hora")
  escribir(hora, "13:00")
  escribir(hora, "14:00")
  assert.ok(grupo().tramos.some((t: any) => t.start === "14:00"))
  escribir(hora, primero)
  assert.deepEqual([hora.props.text, hora.clases.has("invalida")], ["14:00", true])
})

test("grupo: añadir una imagen con el selector, quitarla con la × y abrir su ficha", { skip: sinAgs }, async () => {
  const h = grupo().tramos[1].start
  pulsar(hallar(tramo(h), "rice-add-tile"))
  const selector = () => hondo(vista()).find((n) => n.tipo === "Gtk.FlowBox" && n.clases.has("rice-grid"))
  assert.equal(selector().hijos.length, 4, "los tres sueltos y la que ya está en otro tramo")
  await ordenes()
  pulsar(selector().hijos[0])
  assert.deepEqual(tramos()[1][1], ["brisa.png"])
  assert.equal(selector(), undefined, "elegir cierra el selector")
  assert.deepEqual(await ordenes(), ["--auto"])

  // Volver sin elegir no cambia nada.
  pulsar(hallar(tramo(h), "rice-add-tile"))
  pulsar(hallar(hondo(vista()).filter((n) => n.clases.has("rice-subheader")).at(-1), "rice-back-btn"))
  assert.equal(selector(), undefined)

  pulsar(hallar(tramo(h), "rice-quitar"))
  assert.deepEqual(tramos()[1][1], [])
  assert.ok(leido(tramo(h)).includes("Sin imágenes: a estas horas el grupo no sale."))

  pulsar(hallar(tramo(grupo().tramos[0].start), "rice-chip-img-btn"))
  assert.ok(leido(vista()).some((t) => t.startsWith("Imagen del grupo")))
  assert.equal(todos(vista(), "rice-chip").length, 0, "en un grupo no hay franjas")
  atras()
  assert.ok(leido(vista()).includes("Grupo"), "se vuelve al grupo, no a la rejilla")
})

test("grupo: añadir y borrar tramos, aplicarlo", { skip: sinAgs }, async () => {
  const antes = tramos().length
  pulsar(hallar(vista(), "rice-btn", "+ Añadir tramo"))
  assert.equal(tramos().length, antes + 1)
  pulsar(hallar(todos(vista(), "rice-tramo").at(-1), "rice-icon-btn"))
  assert.equal(tramos().length, antes)
  await ordenes()
  pulsar(hallar(vista(), "rice-btn", "Aplicar ahora"))
  assert.deepEqual(await ordenes(), [`--grupo ${grupo().id}`])
})

test("en la rejilla el grupo es una sola tarjeta y el clic aplica el grupo", { skip: sinAgs }, async () => {
  atras()
  assert.equal(tarjetas().length, 4, "un grupo y tres fondos sueltos")
  assert.ok(leido(tarjetas()[0]).includes("Mar"))
  pulsar(tarjetas()[0])
  assert.ok(leido(vista()).includes("Grupo"), "en modo edición abre el grupo")
  atras()
  pulsar(icono("document-edit-symbolic"))
  await ordenes()
  pulsar(tarjetas()[0])
  assert.deepEqual(await ordenes(), [`--grupo ${grupo().id}`])
})

test("deshacer el grupo devuelve sus imágenes a la rejilla", { skip: sinAgs }, () => {
  pulsar(icono("document-edit-symbolic"))
  pulsar(tarjetas()[0])
  pulsar(hallar(vista(), "rice-btn", "Deshacer grupo"))
  assert.deepEqual(cfg().grupos, [])
  assert.equal(vista(), rejilla)
  assert.equal(tarjetas().length, 4)
  pulsar(icono("document-edit-symbolic"))
})

test("un fondo nuevo en la carpeta: a la vista se rehace tras 800 ms; oculta, al volver", { skip: sinAgs }, () => {
  relojes.clear()
  fondos = [...fondos, "/f/eco.png"]
  cambiaCarpeta()
  cambiaCarpeta()
  assert.equal(tarjetas().length, 4)
  assert.equal(relojes.size, 1, "los avisos en ráfaga se juntan en uno")
  vencer()
  assert.equal(tarjetas().length, 5)

  cerrar()
  relojes.clear()
  fondos = fondos.slice(0, 3)
  cambiaCarpeta()
  assert.equal(relojes.size, 0, "con la sección oculta no se programa nada")
  assert.equal(tarjetas().length, 5)
  abrir()
  assert.equal(tarjetas().length, 3)
})

test("al destruirse suelta el vigilante de la carpeta y al ocultarse, el reloj", { skip: sinAgs }, () => {
  assert.equal(vigilantes, ajenos + 1)
  relojes.clear()
  cerrar()
  desmontar()
  assert.equal(vigilantes, ajenos)
  assert.equal(relojes.size, 0)
})

test("Temas, ya abierto en un monitor que se va, no deja suscripciones", { skip: sinAgs }, () => {
  sinRestos(() => {
    const seccion = RiceSection()
    seccion.props.mapped = true
    emitir(seccion, "map")
  })
})
