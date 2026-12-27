// El indicador de juegos: las órdenes que se mandan a Hyprland (sintaxis Lua) para enfocar, poner a
// pantalla completa y cerrar.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, creados, createState, emitir, porClase, pulsar, textos, universal, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { ejecutados, turno, vencer } from "../../../servicios/energia/_falsos.ts"

const [clientes, ponerClientes] = createState([] as any[])

const menus: any[] = []
const Gtk = new Proxy(universal("Gtk"), {
  get: (o, p) => p !== "PopoverMenu" ? o[p] : {
    new_from_model: () => { menus.push(widget("Gtk.PopoverMenu")); return menus.at(-1) },
  },
})

let m: any
if (!sinAgs) {
  m = await cargarTsx("ags/modulos/barra/juegos/IndicadorJuegos.tsx", {
    dobles: {
      "ags/gtk4": { Gtk, Gdk: universal("Gdk"), Astal: universal("Astal") },
      "gi://AstalHyprland": { default: { get_default: () => ({ get_clients: () => clientes() }) } },
      "ags/servicios/juegos/registro": { clientesJuego: clientes, iniciarRegistroJuegos: () => {} },
      "ags/servicios/juegos/iconos": {
        GLIFO_JUEGO: "J", describirJuego: (c: any) => ({ nombre: c.title, icono: null, nombreIcono: null }),
      },
      "ags/estado/shell": { panelAutoClose: () => ({ onEnter() {}, onLeave() {}, dispose() {} }) },
      "ags/modulos/barra/componentes/anclaBarra": { colgarDeBarra: () => {} },
      "ags/modulos/barra/componentes/tituloBarra": { tituloBarra: () => {} },
      "ags/modulos/barra/componentes/controlPopoverAnclado": {
        crearControlPopoverAnclado: () => ({ abrir() {}, cerrar() {} }),
      },
    },
  })
}

const orden = (lua: string) => ["hyprctl", "dispatch", lua]
const enfocar = orden("hl.dsp.focus({window='address:0xabc'})")
const completa = orden("hl.dsp.window.fullscreen({mode='fullscreen', action='toggle', window='address:0xabc'})")
const reposar = async () => { for (let i = 0; i < 5; i++) await turno() }

function indicador(fullscreen: number, address = "0xabc") {
  ponerClientes([])
  ponerClientes([{ address, title: "Juego (Beta)", fullscreen }])
  ejecutados.length = 0; creados.length = 0
  const caja = m.default({ visibilidad: widget("visibilidad") })
  const boton = porClase(caja, "game-tray-icon")[0]
  const accion = (nombre: string) => creados.find((w) => w.tipo.endsWith(".SimpleAction") && w.props.name === nombre)
  return { caja, boton, accion }
}

test("un clic enfoca el juego, lo pone a pantalla completa y lo vuelve a enfocar", { skip: sinAgs }, async () => {
  const { boton, caja } = indicador(0)
  assert.deepEqual(textos(caja), ["J"])
  pulsar(boton)
  await reposar()
  assert.deepEqual(ejecutados, [enfocar, completa, enfocar])
})

test("si ya está a pantalla completa no se le alterna", { skip: sinAgs }, async () => {
  pulsar(indicador(2).boton)
  await reposar()
  assert.deepEqual(ejecutados, [enfocar])
})

test("el menú enfoca sin más o cierra, y la dirección sin 0x se completa", { skip: sinAgs }, async () => {
  const { accion } = indicador(0, "abc")
  emitir(accion("focus"), "activate")
  await reposar()
  assert.deepEqual(ejecutados, [enfocar])
  ejecutados.length = 0
  emitir(accion("close"), "activate")
  assert.deepEqual(ejecutados, [orden("hl.dsp.window.close({window='address:0xabc'})")])
})

test("al cerrarse el menú no se desparenta antes de que llegue la acción elegida", { skip: sinAgs }, () => {
  const { boton } = indicador(0)
  arbol(boton).find((w) => w.tipo === "Gtk.GestureClick")!.props.onPressed()
  const menu = menus.at(-1)
  const desparentado = () => menu.llamadas.some(([orden]: [string]) => orden === "unparent")
  emitir(menu, "closed")
  // GTK activa la acción DESPUÉS de `closed`: sin padre ya no encuentra su grupo y no hace nada.
  assert.equal(desparentado(), false)
  vencer()
  assert.equal(desparentado(), true)
})

test("sin juegos el indicador se esconde", { skip: sinAgs }, () => {
  const { caja } = indicador(0)
  assert.equal(caja.props.visible(), true)
  ponerClientes([])
  assert.equal(caja.props.visible(), false)
})
