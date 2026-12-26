// El nombre de app de una notificación lo elige quien la manda: nunca es una orden que ejecutar.
// La antigua «respuesta rápida» del panel lo lanzaba como comando.
import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const raiz = fileURLToPath(new URL("../../../../../ags/", import.meta.url))
const fuentes = (carpeta: string) => readdirSync(raiz + carpeta, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f))
  .map((f) => [`${carpeta}/${f}`, readFileSync(`${raiz}${carpeta}/${f}`, "utf8")] as const)

test("ningún proceso se lanza con el nombre de app del remitente", () => {
  const culpables = fuentes("modulos/notificaciones")
    .filter(([, texto]) => /exec(Async)?\(\s*\[[^\]]*\bappName\b/.test(texto))
    .map(([ruta]) => ruta)
  assert.deepEqual(culpables, [])
})
