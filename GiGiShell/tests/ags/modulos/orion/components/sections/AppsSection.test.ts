// El catálogo de aplicaciones de Orion: cómo se lee cada .desktop (los códigos de campo de Exec no
// pueden llegar al comando) y con qué se lanza.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../../_tsx.ts"

const info = (nombre: string | null, orden: string | null, extra: object = {}) => ({
  get_name: () => nombre, get_commandline: () => orden, get_executable: () => "bin",
  get_id: () => `${nombre}.desktop`, get_icon: () => null, ...extra,
})
const hecho: unknown[][] = []

const m = sinAgs ? null : await cargarTsx("ags/modulos/orion/components/sections/AppsSection.tsx", {
  exportar: ["getAllApps", "launchAppDirect"],
  dobles: {
    "ags/servicios/aplicaciones/catalogoInstaladas": {
      getAppInfos: () => [
        info("zeta", "zeta %U"), info("Árbol", "arbol --abrir %f %i", { get_categories: () => "Graphics;Utility;" }),
        info("Sin comando", null), info(null, "anonima"),
      ],
    },
    "ags/modulos/orion/data/launch": { launchApp: (...a: unknown[]) => { hecho.push(["lanzar", ...a]) } },
    "ags/modulos/orion/state": { hidePanel: () => { hecho.push(["cerrar"]) } },
  },
})

test("el catálogo sale sin códigos de campo, sin entradas inservibles y en orden español", { skip: sinAgs }, () => {
  assert.deepEqual(m.getAllApps().map((a: any) => [a.name, a.exec, a.iconName, a.categories]), [
    ["Árbol", "arbol --abrir", "application-x-executable", ["Graphics", "Utility"]],
    ["zeta", "zeta", "application-x-executable", []],
  ])
})

test("lanzar pasa el comando y la identidad, y cierra Orion", { skip: sinAgs }, () => {
  m.launchAppDirect(m.getAllApps()[1])
  assert.deepEqual(hecho, [
    ["lanzar", "zeta", { id: "zeta.desktop", nombre: "zeta", icono: "application-x-executable" }], ["cerrar"],
  ])
})
