// Catálogo de apps instaladas para «Apps al inicio».
import { test } from "node:test"
import assert from "node:assert/strict"
import { simular } from "../../../servicios/energia/_falsos.ts"

const app = (nombre: string | null, comando: string | null, id: string | null = null, icono: string | null = null) => ({
  get_name: () => nombre, get_commandline: () => comando, get_id: () => id,
  get_icon: () => (icono ? { to_string: () => icono } : null),
})
simular({
  "gi://Gio": { default: { Icon: { new_for_string: (s: string) => { if (s === "malo") throw new Error(); return s } } } },
  "../../orion/data/appsInfo": { getAppInfos: () => [
    app("Zeta Editor", "zeta %F", "zeta.desktop", "ic"), app("Alfa", "alfa --x"),
    app("Sin orden", ""), app(null, "x"), app("Beta Editor", "beta"),
  ] },
  "../../../servicios/aplicaciones/appsInicio": { sanearComando: (c: string) => c.replace(/ %\w/g, "").trim() },
  "../../../servicios/aplicaciones/iconos": { esIconoUtilizable: (i: string) => i === "bueno" },
})
const m = await import("../../../../../ags/modulos/ajustes/inicio/catalogoApps.ts")

test("solo lo lanzable, ordenado y con el comando limpio", () => {
  const c = m.catalogoAppsInstaladas()
  assert.deepEqual(c.map((a) => a.nombre), ["Alfa", "Beta Editor", "Zeta Editor"])
  assert.deepEqual(c[2], { id: "zeta.desktop", nombre: "Zeta Editor", comando: "zeta", icono: "ic",
    busqueda: "zeta editor zeta" })
  assert.equal(c[0].id, "Alfa")
})

test("filtrar exige todos los términos y respeta el máximo", () => {
  const c = m.catalogoAppsInstaladas()
  const nombres = (q: string, max = 10) => m.filtrarAppsInstaladas(c, q, max).map((a) => a.nombre)
  assert.deepEqual(nombres("EDITOR zeta"), ["Zeta Editor"])
  assert.deepEqual(nombres("  ", 2), ["Alfa", "Beta Editor"])
  assert.deepEqual(nombres("editor", 1), ["Beta Editor"])
  assert.deepEqual(nombres("nada"), [])
})

test("icono desde su cadena, solo si sirve", () => {
  assert.equal(m.iconoDesdeCadena("bueno"), "bueno" as any)
  for (const c of ["", "roto", "malo"]) assert.equal(m.iconoDesdeCadena(c), null)
})
