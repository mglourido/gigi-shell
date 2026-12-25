import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { normalizarAjustes, firmaImagen, valorDe, acotar, DEFINICIONES_FONDO } from "../../../../ags/servicios/fondos/ajustesFondo.ts"

test("acotar y normalizar como ajustes_fondo.py", () => {
  assert.equal(acotar(DEFINICIONES_FONDO.imagen.gamma, 1.234), 1.25)
  assert.deepEqual(normalizarAjustes("imagen", { contraste: 12.4, tono: "x", saturacion: -300 }), { contraste: 12, saturacion: -100 })
  assert.equal(normalizarAjustes("video", { velocidad: 1 }), null)
  assert.equal(normalizarAjustes("video", null), null)
})

test("firma estable en el orden del JSON de fábrica", () => {
  assert.equal(firmaImagen({ desenfoque: 3, brillo: 10 }), "brillo=10,desenfoque=3")
  assert.equal(firmaImagen(null), "")
  assert.equal(valorDe("video", null, "velocidad"), 1)
})

// Si las dos normalizaciones discrepan, la miniatura y el acento se sellan con otra imagen.
test("normaliza lo mismo que ajustes_fondo.py, también fuera de rango y de paso", () => {
  const casos = [
    { brillo: 33.4, contraste: -500, saturacion: 0.2, gamma: 1.37, tono: 181, temperatura: -99.9, desenfoque: -3, otra: 1 },
    { gamma: 0.1, desenfoque: 12.7, brillo: true, contraste: "5" },
    { velocidad: 1.62, fps: 59.6, volumen: 250 },
    {},
  ]
  const python: unknown[] = JSON.parse(execFileSync("python3", ["-B", "-c", [
    "import json, sys",
    "sys.path.insert(0, sys.argv[1])",
    "from ajustes_fondo import normalizar",
    "print(json.dumps([normalizar(g, c) for c in json.loads(sys.argv[2]) for g in ('imagen', 'video')]))",
  ].join("\n"), fileURLToPath(new URL("../../../../hypr/scripts/lib", import.meta.url)), JSON.stringify(casos)], { encoding: "utf8" }))
  assert.deepEqual(casos.flatMap((c) => (["imagen", "video"] as const).map((g) => normalizarAjustes(g, c) ?? {})), python)
})
