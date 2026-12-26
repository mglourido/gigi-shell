// La lista de apps de inicio: la sanea AGS y la ejecuta un script de shell con `jq`, así que lo
// que se escribe tiene que ser una línea por comando y con el formato de siempre.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, execAsync, ejecutados, simular } from "../energia/_falsos.ts"

const escrituras: any[] = []
simular({
  "gi://GLib": { default: { get_user_config_dir: () => "/falso/config" } },
  ags: { createState },
  "ags/process": { execAsync },
  "../almacenamiento/json": {
    rutaConfig: (n: string) => `/falso/${n}`,
    cargarJson: () => ({ apps: [{ id: "vieja", comando: "vieja" }, null, { id: "vieja", comando: "otra" }] }),
    saveJsonAsync: (_r: string, datos: unknown) => escrituras.push(datos),
  },
})
const modelo = await import("../../../../ags/servicios/aplicaciones/appsInicioModelo.ts")
const apps = await import("../../../../ags/servicios/aplicaciones/appsInicio.ts")
const ultima = () => escrituras.at(-1).apps.at(-1)

test("el comando queda en una línea y sin los códigos de campo de un .desktop", () => {
  assert.equal(modelo.sanearComando("app %U --x=%f\n otra\targ %%  "), "app --x= otra arg %")
  assert.equal(modelo.sanearComando("app --url=a%20b"), "app --url=a%20b")
  assert.equal(modelo.sanearComando(" %F "), "")
})

test("al cargar se descartan filas sin id o comando y los ids repetidos", () => {
  assert.deepEqual(apps.appsInicio.get(), [{
    id: "vieja", nombre: "vieja", comando: "vieja", icono: "", activo: true, escritorio: 0, silencioso: false,
  }])
  for (const roto of [null, "texto", {}, undefined]) assert.deepEqual(modelo.normalizarListaAppsInicio(roto), [])
  assert.equal(modelo.normalizarAppInicio({ id: "x", comando: 3 }), null)
  assert.equal(modelo.normalizarAppInicio({ id: " ", comando: "x" }), null)
})

test("escritorio entre 0 y 99; el silencio solo existe con escritorio fijado", () => {
  for (const [entra, sale] of [[-3, 0], [2.6, 3], [500, 99], ["2", 0], [NaN, 0]] as const) {
    assert.equal(modelo.sanearEscritorio(entra), sale)
  }
  assert.equal(modelo.normalizarAppInicio({ id: "a", comando: "a", silencioso: true })!.silencioso, false)
})

test("añadir, fijar escritorio y silenciar persisten versión y lista", () => {
  assert.equal(apps.anadirAppInicio({ nombre: "x", comando: "  \n " }), null)
  assert.equal(escrituras.length, 0)
  const a = apps.anadirAppInicio({ nombre: "Mi App", comando: "miapp %u" })!
  const b = apps.anadirAppInicio({ nombre: "Mi App", comando: "miapp --otro" })!
  assert.deepEqual([a, b], ["mi-app", "mi-app-2"])
  assert.equal(escrituras.at(-1).version, 1)

  apps.alternarSilencioAppInicio(b) // sin escritorio no hace nada
  assert.equal(ultima().silencioso, false)
  apps.fijarEscritorioAppInicio(b, 3)
  apps.alternarSilencioAppInicio(b)
  assert.deepEqual([ultima().escritorio, ultima().silencioso], [3, true])
  apps.fijarEscritorioAppInicio(b, 0)
  assert.equal(ultima().silencioso, false)
  apps.alternarAppInicio(b)
  assert.equal(ultima().activo, false)

  const antes = escrituras.length
  apps.quitarAppInicio("no-existe")
  apps.alternarAppInicio("no-existe")
  assert.equal(escrituras.length, antes)
  apps.quitarAppInicio(b)
  assert.equal(ultima().id, a)
})

test("«probar» pasa por el mismo script que el arranque", () => {
  apps.probarAppInicio("vieja")
  assert.deepEqual(ejecutados.at(-1), ["/falso/config/inicializador/apps-inicio.sh", "--probar", "vieja"])
})

test("cada app nueva recibe un id propio a partir de su nombre", () => {
  assert.equal(modelo.idLibreAppInicio("Mi App! 2", []), "mi-app-2")
  assert.equal(modelo.idLibreAppInicio("Editor", ["editor", "editor-2"]), "editor-3")
  assert.equal(modelo.idLibreAppInicio("¿?", []), "app")
})
