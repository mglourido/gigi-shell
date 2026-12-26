import { test } from "node:test"
import assert from "node:assert/strict"
import {
  comandoAur, comandoPrioritarios, comandoShell, comandoSistema, comandoTodo, incompleta, interpretarRevision, normales, prioritarios, totalPendientes,
} from "../../../../ags/servicios/sistema/revisionActualizacionesDatos.ts"

const p = (name: string, prioridad = "") => ({ name, from: "1", to: "2", prioridad })
const crear = (cambios: object = {}) => interpretarRevision(JSON.stringify({
  revisado: 1000, gestor: "arch", ayudante: "yay", updateCmd: "sudo pacman -Syu",
  sistema: { estado: "ok", paquetes: [p("linux", "kernel"), p("otro")] },
  aur: { estado: "ok", paquetes: [p("app-git", "watched")] },
  shell: { estado: "ok", rama: "main", pendientes: 0, cambios: [] }, ...cambios,
}))

test("una salida vacía o ajena lanza en vez de pasar por «al día»", () => {
  for (const mala of ["", "null", "{}", "[]", "{\"revisado\":"]) assert.throws(() => interpretarRevision(mala), mala)
})

test("un origen ausente o raro cuenta como error y se descartan sus paquetes rotos", () => {
  const r = crear({ aur: undefined, sistema: { estado: "ok", paquetes: [null, {}, { name: "a", prioridad: "raro" }] } })
  assert.equal(r.aur.estado, "error")
  assert.ok(incompleta(r))
  assert.deepEqual(r.sistema.paquetes, [{ name: "a", from: "", to: "", prioridad: "" }])
})

test("los prioritarios de los dos orígenes van juntos y no se repiten debajo", () => {
  const r = crear()
  assert.deepEqual(prioritarios(r).map((x) => x.name), ["linux", "app-git"])
  assert.deepEqual(normales(r.sistema).map((x) => x.name), ["otro"])
  assert.equal(totalPendientes(r), 3)
})

test("GiGiShell suma una actualización y sus cambios salen sin etiqueta", () => {
  const r = crear({ shell: { estado: "ok", rama: "main", pendientes: 5, cambios: ["[FEAT] Barra: algo", 3] } })
  assert.equal(totalPendientes(r), 4)
  assert.deepEqual(r.shell.cambios, ["Barra: algo"])
})

test("actualizar solo los prioritarios separa pacman y AUR, y solo se ofrece en Arch", () => {
  assert.equal(comandoPrioritarios(crear()), "sudo pacman -Sy --needed linux && yay -S --needed app-git")
  assert.equal(comandoPrioritarios(crear({ sistema: { estado: "ok", paquetes: [p("otro")] }, aur: { estado: "ok", paquetes: [] } })), "")
  assert.equal(comandoPrioritarios(crear({ gestor: "fedora" })), "")
})

test("un nombre que no es de paquete nunca llega a la terminal", () => {
  const r = crear({ sistema: { estado: "ok", paquetes: [p("a;reboot", "gpu"), p("--root", "gpu"), p("$(x)", "gpu")] }, aur: { estado: "ok", paquetes: [] } })
  assert.equal(comandoPrioritarios(r), "")
})

test("actualizar todo usa el instalador solo si hay versión nueva del shell", () => {
  assert.equal(comandoTodo(crear(), "'/i.sh'"), "yay -Syu")
  assert.equal(comandoTodo(crear({ ayudante: "" }), "'/i.sh'"), "sudo pacman -Syu")
  const shell = { estado: "ok", rama: "pruebas", pendientes: 1, cambios: [] }
  assert.equal(comandoTodo(crear({ shell }), "'/i.sh'"), "GIGISHELL_BRANCH=pruebas bash '/i.sh' --actualizar")
  assert.equal(comandoShell(crear({ shell: { ...shell, rama: "x; y" } }), "'/i.sh'"), "bash '/i.sh' --actualizar")
})

test("cada origen se actualiza con su orden; sin ayudante no hay orden de AUR", () => {
  assert.equal(comandoSistema(crear()), "sudo pacman -Syu")
  assert.equal(comandoAur(crear()), "yay -Sua")
  assert.equal(comandoAur(crear({ ayudante: "" })), "")
})
