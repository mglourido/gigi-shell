// Ajustes del modo gestos: los lee y sanea AGS y los relee el demonio en Python. Si los rangos, los
// estados o los nombres de gesto se separan entre los dos, el panel miente sin dar error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createState, ejecutados, execAsync, ficheros, GLib, simular } from "../energia/_falsos.ts"

const RUTA = "/falso/config/gigishell/gestos.json"
const python = (f: string) => readFileSync(new URL(`../../../../hypr/scripts/gestos/${f}`, import.meta.url), "utf8")
ficheros.set(RUTA, JSON.stringify({ fps: 15, sensibilidad: 9, cooldown: -1, paso: "x", ganancia: null, swipe: "no", puno: false, nodo: "" }))

const [gestos, publicar] = createState({ activo: false })
const glib = { ...GLib, get_user_data_dir: () => "/falso/datos", FileTest: { EXISTS: 1, IS_DIR: 2, IS_EXECUTABLE: 3 } }
simular({
  "gi://GLib": { default: glib },
  ags: { createState },
  "ags/process": { execAsync },
  "./estado.ts": { gestos },
})
const c = await import("../../../../ags/servicios/gestos/control.ts")

test("cada valor roto cae al de fábrica o se acota", () => {
  const g = c.configGestos.get()
  assert.deepEqual([g.sensibilidad, g.cooldown, g.paso, g.ganancia, g.swipe, g.puno, g.nodo],
    [0.45, 0.2, 0.11, 1.8, true, false, null])
  assert.equal(g.fps, 15, "una frecuencia válida se conserva")
})

const fuenteDe = (ruta: string) => readFileSync(new URL(`../../../../ags/${ruta}`, import.meta.url), "utf8")

test("el ritmo mínimo es 15 en el shell, en el deslizador y en el demonio", () => {
  const rango = /num\("fps", FPS_POR_DEFECTO, (\d+), (\d+)\)/.exec(python("gestos.py"))!
  const shell = /num\(datos\.fps, FABRICA\.fps, (\d+), (\d+)\)/.exec(fuenteDe("servicios/gestos/control.ts"))!
  const barra = /clave="fps" min=\{(\d+)\} max=\{(\d+)\}/.exec(fuenteDe("modulos/ajustes/camara/TarjetaGestos.tsx"))!
  for (const r of [rango, shell, barra]) assert.deepEqual([+r[1], +r[2]], [15, 30])
})

test("rangos y valores de fábrica coinciden con los de gestos.py", () => {
  const lectura = python("gestos.py"), deteccion = python("deteccion.py")
  const fuente = readFileSync(new URL("../../../../ags/servicios/gestos/control.ts", import.meta.url), "utf8")
  for (const [clave, campo] of [["sensibilidad", "umbral_swipe"], ["paso", "paso_arrastre"], ["cooldown", "cooldown_swipe"], ["ganancia", "ganancia_arrastre"]]) {
    const py = new RegExp(`num\\("${clave}", Config\\.${campo}, ([\\d.]+), ([\\d.]+)\\)`).exec(lectura)
    const ts = new RegExp(`num\\(datos\\.${clave}, FABRICA\\.${clave}, ([\\d.]+), ([\\d.]+)\\)`).exec(fuente)
    assert.ok(py && ts, `el test ya no encuentra el rango de ${clave}`)
    assert.deepEqual([+ts[1], +ts[2]], [+py[1], +py[2]], `rango de ${clave}`)
    const fabrica = new RegExp(`^\\s+${campo}: float = ([\\d.]+)`, "m").exec(deteccion)
    assert.equal(+new RegExp(`^  ${clave}: ([\\d.]+),`, "m").exec(fuente)![1], +fabrica![1], `fábrica de ${clave}`)
  }
})

test("guardar escribe la versión y, si estaba encendido, lo reinicia", async () => {
  await c.guardar({ fps: 20 })
  const escrito = JSON.parse(ficheros.get(RUTA)!)
  assert.deepEqual([escrito.version, escrito.fps], [2, 20])
  assert.equal(ejecutados.length, 0)
  publicar({ activo: true })
  await c.guardar({ swipe: false })
  assert.deepEqual(ejecutados.map((a) => a.at(-1)), ["off", "on"])
  assert.equal(ejecutados[0][0], "/falso/config/hypr/scripts/gestos.sh")
  assert.equal(c.gestosOcupado.get(), false)
})

test("los gestos solo se ofrecen con el entorno Python y el modelo, y el botón alterna", async () => {
  const hay = new Set<string>()
  glib.file_test = (r: string) => [...hay].some((n) => r.endsWith(n))
  // Se mira al arrancar el shell: cada carga del módulo es un arranque.
  let carga = 0
  const disponibles = async () =>
    (await import(`../../../../ags/servicios/gestos/control.ts?arranque=${++carga}`)).gestosDisponibles.get()
  assert.equal(await disponibles(), false)
  hay.add("venv/bin/python")
  assert.equal(await disponibles(), false, "sin modelo tampoco")
  hay.add(".task")
  assert.equal(await disponibles(), true)

  for (const [activo, verbo] of [[false, "on"], [true, "off"]] as const) {
    publicar({ activo })
    ejecutados.length = 0
    c.alternarGestos()
    await new Promise((r) => setImmediate(r))
    assert.deepEqual(ejecutados, [["/falso/config/hypr/scripts/gestos.sh", verbo]])
  }
})
