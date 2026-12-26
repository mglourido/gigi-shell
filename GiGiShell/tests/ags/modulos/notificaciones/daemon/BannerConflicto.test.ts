// El aviso de que otro daemon nos robó las notificaciones: tiene que decir quién y qué parar.
import assert from "node:assert/strict"
import test from "node:test"
import { cargarTsx, sinAgs } from "../../../_tsx.ts"

const m = sinAgs ? null : await cargarTsx("ags/modulos/notificaciones/daemon/BannerConflicto.tsx", {
  dobles: { "ags/componentes/EmptyState": { default: (p: unknown) => p } },
})

test("nombra el proceso y su unidad; sin nombre, al menos el pid", { skip: sinAgs }, () => {
  const con = m.default({ conflict: { pid: 4242, comm: "dunst" }, wrapClass: "w" })
  assert.equal(con.wrapClass, "w")
  assert.match(con.title, /dunst/)
  assert.match(con.subtitle, /dunst\.service/)
  const sin = m.conflictText({ pid: 4242, comm: "" })
  assert.match(sin.title, /4242/)
  assert.doesNotMatch(sin.subtitle, /4242|\{/)
})
