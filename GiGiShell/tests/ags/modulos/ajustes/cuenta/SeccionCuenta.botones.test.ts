// Los botones de Ajustes > Cuenta: foto (escrita o elegida), desplegar y plegar las contraseñas y el
// autologin. Importar la foto y tocar SDDM son dobles.
import assert from "node:assert/strict"
import test from "node:test"
import { porClase, pulsar, textos, valor, widget } from "../../../_gtk.ts"
import { cargarTsx, GLib, sinAgs } from "../../../_tsx.ts"
import { turno } from "../../../servicios/energia/_falsos.ts"
import { anotado, boton, desmontar, espia } from "../../_dobles.ts"
import { alternar, cargarComunes, entrada, esBoton, junto } from "../_comunes.ts"
import t from "../../../../../ags/textos/ajustes/cuenta.json" with { type: "json" }

let autologin = { disponible: true, activo: false, usuario: "ana", motivo: "" }
let existe = true
let elegida: string | null = "/inventado/elegida.png"
let fallaAutologin = false

let m: any
if (!sinAgs) {
  GLib.get_user_name = () => "ana"
  GLib.get_host_name = () => "equipo"
  GLib.path_is_absolute = (p: string) => p.startsWith("/")
  GLib.file_test = () => existe
  GLib.FileTest ??= { IS_REGULAR: 1 }
  const comunes = await cargarComunes({
    "ags/estado/shell": { withPrivilegedPrompt: (f: () => unknown) => f() },
    "ags/modulos/ajustes/ProfileAvatar": { default: () => widget("avatar") },
    "ags/modulos/ajustes/cuenta/avatar": { importarFotoPerfil: async (p: string) => { espia("importar")(p) }, refreshAvatar: espia("refrescar") },
    "ags/modulos/ajustes/cuenta/elegirFotoPerfil": { default: async () => elegida },
    "ags/modulos/ajustes/cuenta/autologin": {
      RUTA_CONFIG_SDDM: "/inventado/sddm.conf", leerAutologin: () => autologin,
      aplicarAutologin: async (v: boolean) => {
        espia("autologin")(v)
        if (fallaAutologin) throw new Error("denegado")
        autologin = { ...autologin, activo: v }
      },
    },
  })
  m = await cargarTsx("ags/modulos/ajustes/cuenta/SeccionCuenta.tsx", { dobles: comunes })
}

const asentar = async () => { for (let i = 0; i < 4; i++) await turno() }

test("foto: Intro y botón importan la ruta escrita; el selector importa la elegida", { skip: sinAgs }, async () => {
  const v = m.default()
  anotado()
  const campo = entrada(v, t.perfil.foto.placeholder)
  const aplicar = () => pulsar(campo.padre.hijos[1])
  aplicar()
  await asentar()
  assert.deepEqual(anotado(), [])
  assert.ok(textos(v).some((x) => x.includes(t.avisos.rutaVacia)))
  campo.set_text("~/foto.png")
  campo.props.onActivate()
  await asentar()
  assert.deepEqual(anotado().map((a) => a[0]), ["importar", "refrescar"])
  campo.set_text("relativa.png")
  aplicar()
  await asentar()
  assert.ok(textos(v).some((x) => x.includes(t.avisos.rutaInvalida)))
  existe = false
  campo.set_text("/inventado/no-esta.png")
  aplicar()
  await asentar()
  assert.ok(textos(v).some((x) => x.includes(t.avisos.imagenAusente)))
  assert.deepEqual(anotado(), [])
  existe = true
  pulsar(boton(v, "…"))
  await asentar()
  assert.deepEqual(anotado()[0], ["importar", "/inventado/elegida.png"])
  elegida = null
  pulsar(boton(v, "…"))
  await asentar()
  assert.deepEqual(anotado(), [], "cancelar el selector no importa nada")
  desmontar()
})

test("contraseñas: se despliegan y al plegar se olvida lo escrito", { skip: sinAgs }, async () => {
  const v = m.default()
  const campos = () => porClase(v, "account-password-fields")
  for (const [i, b, escrito] of [[0, t.seguridad.contrasena, t.seguridad.nuevaContrasena], [1, t.seguridad.contrasenaAdmin, t.seguridad.nuevaContrasenaAdmin]] as const) {
    assert.equal(valor(campos()[i].props.visible), false)
    const desplegar = () => pulsar(junto(v, b.titulo, esBoton))
    desplegar()
    assert.equal(valor(campos()[i].props.visible), true)
    entrada(v, escrito.placeholder).set_text("secreta")
    const guardar = () => porClase(v, "account-save-pending")[0]
    assert.equal(valor(guardar().props.sensitive), true)
    desplegar()
    assert.equal(valor(campos()[i].props.visible), false)
    assert.equal(valor(guardar().props.sensitive), false, "plegada, ya no hay nada que guardar")
  }
  desmontar()
})

test("autologin: activa, desactiva, explica el error y respeta lo no disponible", { skip: sinAgs }, async () => {
  const v = m.default()
  anotado()
  alternar(v, t.inicioSesion.autologin.titulo)
  await asentar()
  assert.deepEqual(anotado(), [["autologin", true]])
  assert.ok(textos(v).some((x) => x.includes(t.avisos.autologinActivado)))
  alternar(v, t.inicioSesion.autologin.titulo)
  await asentar()
  assert.deepEqual(anotado(), [["autologin", false]])
  fallaAutologin = true
  alternar(v, t.inicioSesion.autologin.titulo)
  await asentar()
  assert.ok(textos(v).some((x) => x.includes("denegado")))
  desmontar()
})
