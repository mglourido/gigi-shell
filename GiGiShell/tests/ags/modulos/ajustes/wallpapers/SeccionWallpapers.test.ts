// Ajustes > Wallpapers: cada modo de transición, cada botón del modelo de recorte y de la caché, y
// cada fila de fondo llama a su orden y enseña su estado.
import assert from "node:assert/strict"
import test from "node:test"
import { arbol, componenteVacio, createState, porClase, pulsar, textos, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"
import { anotado, boton, espia } from "../../_dobles.ts"
import { cargarComunes, estado } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/wallpapers.json" with { type: "json" }

const perfil = estado<any>(null)
const trabajo = estado<any>(null)
const aviso = estado("")
const cola = estado<string[]>([])
const transicion = estado("animada")

let m: any
if (!sinAgs) {
  const DisplaySelect = componenteVacio("DisplaySelect")
  const comunes = await cargarComunes({
    "ags/servicios/fondos/perfilTransicion": {
      estadoPerfil: perfil, trabajoPerfil: trabajo, avisoPerfil: aviso, colaPerfil: cola,
      ...Object.fromEntries(["cancelarCola", "cancelarFondo", "desinstalarPerfil", "encolarFondos",
        "instalarPerfil", "olvidarFondo", "refrescarPerfil", "usarPerfil", "vaciarCachePerfil"]
        .map((n) => [n, espia(n)])),
    },
    "ags/modulos/ajustes/preferences": {
      transicionFondo: transicion, setTransicionFondo: (v: string) => { espia("setTransicionFondo")(v); transicion.poner(v) },
    },
    "ags/servicios/pantalla/controls": { DisplaySelect },
    "ags/modulos/ajustes/wallpapers/miniaturasEnVista": {
      crearMiniaturasEnVista: () => ({ miniatura: (ruta: string) => widget("miniatura", { ruta }), seguir() {} }),
    },
    "ags/modulos/ajustes/wallpapers/TarjetaArranque": { default: componenteVacio("TarjetaArranque") },
  })
  m = await cargarTsx("ags/modulos/ajustes/wallpapers/SeccionWallpapers.tsx", { dobles: comunes })
}

const fondo = (nombre: string, estadoFondo: string, usar = true) => ({ ruta: `/f/${nombre}`, estado: estadoFondo, usar })
const con = (datos: Record<string, unknown> = {}) => perfil.poner({
  instalado: true, cacheBytes: 0, limiteBytes: 100 * 2 ** 20, ramDisponible: 16e9, ramNecesaria: 9e9,
  fondos: [fondo("nuevo.png", "pendiente"), fondo("listo.png", "perfil"), fondo("liso.png", "contagio")], ...datos,
})
const montar = () => {
  trabajo.poner(null); aviso.poner(""); cola.poner([]); con()
  const v = m.default()
  anotado()
  return v
}
const fila = (v: any, nombre: string) =>
  porClase(v, "sp-fila-compacta").find((f) => textos(f, false).includes(nombre))!
const botones = (f: any) => arbol(f).filter((n) => n?.props?.onClicked)
const visibles = (f: any) => arbol(f, true).filter((n) => n?.props?.onClicked)
const activo = (b: any) => valor(b.props.sensitive) !== false
/** Solo las órdenes: GTK pasa el propio botón a las que se enganchan sin flecha. */
const ordenes = () => anotado().map((a) => a[0])

test("al abrirla se relee el estado una vez y no se prepara nada solo", { skip: sinAgs }, () => {
  m.default()
  assert.deepEqual(anotado(), [["refrescarPerfil"]])
})

test("los tres modos de transición se pueden elegir y cada uno se explica", { skip: sinAgs }, () => {
  const v = montar()
  const selector = arbol(v).find((n) => n?.tipo === "DisplaySelect")
  assert.deepEqual(valor(selector.props.options).map((o: any) => o.value), ["animada", "ahorro", "awww"])
  for (const modo of ["ahorro", "awww", "animada"]) {
    selector.props.onSelect(modo)
    assert.deepEqual(anotado(), [["setTransicionFondo", modo]])
    assert.equal(valor(selector.props.current), (t.transicion as any)[modo])
    assert.deepEqual(valor(selector.props.options).filter((o: any) => o.active).map((o: any) => o.value), [modo])
    assert.ok(textos(v).includes((t.transicion.explicacion as any)[modo]), modo)
  }
})

test("el modelo se instala o se quita según lo que haya, y la caché se vacía", { skip: sinAgs }, () => {
  const v = montar()
  pulsar(boton(v, t.perfil.desinstalar))
  con({ instalado: false })
  pulsar(boton(v, t.perfil.instalar))
  pulsar(boton(v, t.perfil.vaciar))
  assert.deepEqual(ordenes(), ["desinstalarPerfil", "instalarPerfil", "vaciarCachePerfil"])
  trabajo.poner({ tipo: "vaciar" })
  assert.equal(activo(boton(v, t.perfil.instalar)), false)
  assert.equal(activo(boton(v, t.perfil.vaciar)), false)
})

test("cada fila según su estado: preparar, borrar la caché o usar/no usar", { skip: sinAgs }, () => {
  const v = montar()
  assert.deepEqual(porClase(v, "sp-fila-compacta").length, 3)
  const nuevo = fila(v, "nuevo.png"), listo = fila(v, "listo.png"), liso = fila(v, "liso.png")
  assert.ok(textos(nuevo).includes(t.fondos.estadoPendiente))
  assert.ok(textos(listo).includes(t.fondos.estadoPerfil))
  assert.ok(textos(liso).includes(t.fondos.estadoContagio))

  assert.equal(visibles(nuevo).length, 1)
  pulsar(visibles(nuevo)[0])
  assert.equal(visibles(liso).length, 1)
  pulsar(visibles(liso)[0])
  assert.deepEqual(anotado(), [["encolarFondos", ["/f/nuevo.png"]], ["olvidarFondo", "/f/liso.png"]])

  const usar = (f: any) => arbol(f).find((n) => n?.props && textos(n, false).length === 0 && porClase(n, "qs-toggle").length === 1)
  assert.equal(valor(usar(nuevo).props.visible), false, "«usar» solo con perfil preparado")
  assert.equal(valor(usar(listo).props.visible), true)
  pulsar(porClase(listo, "qs-toggle")[0])
  con({ fondos: [fondo("listo.png", "perfil", false)] })
  pulsar(porClase(listo, "qs-toggle")[0])
  assert.deepEqual(anotado(), [["usarPerfil", "/f/listo.png", false], ["usarPerfil", "/f/listo.png", true]])
})

test("la cola: el que espera se cancela, el que se prepara no, y se ve por cuál va", { skip: sinAgs }, () => {
  const v = montar()
  const nuevo = fila(v, "nuevo.png")
  const [principal] = botones(nuevo)
  cola.poner(["/f/nuevo.png"])
  assert.ok(textos(nuevo).includes(t.fondos.estadoEnCola))
  pulsar(principal)
  pulsar(boton(v, t.fondos.cancelarCola))
  assert.deepEqual(ordenes(), ["cancelarFondo", "cancelarCola"])

  cola.poner(["/f/otro.png"])
  trabajo.poner({ tipo: "preparar", ruta: "/f/nuevo.png", hecho: 1 })
  assert.ok(textos(nuevo).includes(t.fondos.estadoPreparando))
  assert.equal(activo(principal), false)
  assert.ok(textos(v).some((x) => x.includes("nuevo.png") && x.includes("2") && x.includes("3")), textos(v).join(" | "))
  cola.poner([])
  assert.equal(valor(boton(v, t.fondos.cancelarCola).props.visible), false)
  assert.equal(activo(boton(v, t.fondos.prepararPendientes)), false, "el que está en curso no se vuelve a pedir")
})

test("«preparar pendientes» encola solo lo que falta, y sin modelo está apagado", { skip: sinAgs }, () => {
  const v = montar()
  const todos = boton(v, t.fondos.prepararPendientes)
  pulsar(todos)
  assert.deepEqual(anotado(), [["encolarFondos", ["/f/nuevo.png"]]])
  cola.poner(["/f/nuevo.png"])
  assert.equal(activo(todos), false, "ya no queda nada que encolar")
  cola.poner([])
  con({ instalado: false })
  assert.equal(activo(todos), false)
  assert.equal(activo(botones(fila(v, "nuevo.png"))[0]), false)
})

test("cada fallo y la falta de RAM se cuentan con su texto", { skip: sinAgs }, () => {
  const v = montar()
  for (const [codigo, texto] of [["sinRam", t.perfil.avisoSinRam], ["sinModelo", t.perfil.avisoSinModelo],
    ["error", t.perfil.avisoError]]) {
    aviso.poner(codigo)
    assert.ok(textos(v).includes(texto), codigo)
  }
  aviso.poner("")
  for (const [tipo, texto] of [["instalar", t.perfil.instalando], ["desinstalar", t.perfil.desinstalando],
    ["vaciar", t.perfil.vaciando]]) {
    trabajo.poner({ tipo })
    assert.ok(textos(v).includes(texto), tipo)
  }
  trabajo.poner(null)
  const marca = t.perfil.sinRamActual.split("{{")[0]
  assert.ok(!textos(v).some((x) => marca && x.startsWith(marca)))
  const antes = textos(v)
  con({ ramDisponible: 4e9 })
  const nuevos = textos(v).filter((x) => !antes.includes(x))
  assert.equal(nuevos.length, 1, `aviso de RAM: ${nuevos}`)
  assert.ok(!nuevos[0].includes("{{"))
})
