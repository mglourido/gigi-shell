// Foto de perfil: cuadrada, como mucho 1024 px, escrita aparte y movida al final para no dejar a
// SDDM con media imagen. Y el diálogo de elegirla: cancelar no es un error.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createState, GLib, simular } from "../../../servicios/energia/_falsos.ts"

const pasos: string[] = []
let medidas: [unknown, number, number] = ["png", 6000, 4000]
let falloGuardar = false
const pixbuf = (w: number, h: number): any => ({
  get_width: () => w, get_height: () => h,
  new_subpixbuf: (x: number, y: number, a: number, b: number) => { pasos.push(`recorte ${x},${y} ${a}x${b}`); return pixbuf(a, b) },
  scale_simple: (a: number, b: number) => { pasos.push(`escala ${a}x${b}`); return pixbuf(a, b) },
  copy_options: () => {},
  apply_embedded_orientation: () => { pasos.push("orientar"); return null },
  save_to_streamv_async: (_f: unknown, tipo: string, _k: unknown, _v: unknown, _c: unknown, cb: any) => {
    pasos.push(`guardar ${tipo}`); cb(null, {})
  },
})
let abrir: (cb: any) => void = () => {}
class GError { codigo: number; constructor(codigo: number) { this.codigo = codigo } matches(_q: unknown, c: number) { return c === this.codigo } }
simular({
  ags: { createState },
  "gi://GLib": { default: {
    ...GLib, Error: GError, PRIORITY_DEFAULT: 0, get_user_data_dir: () => "/falso/datos",
    mkdir_with_parents: (r: string) => pasos.push(`mkdir ${r}`),
  } },
  "gi://GdkPixbuf": { default: {
    InterpType: { HYPER: 3 },
    Pixbuf: {
      get_file_info_async: (_o: string, _c: unknown, cb: any) => cb(null, {}),
      get_file_info_finish: () => medidas,
      new_from_stream_at_scale_async: (_f: unknown, w: number, h: number, _k: boolean, _c: unknown, cb: any) => {
        pasos.push(`decodificar ${w}x${h}`); decodificado = pixbuf(w, h); cb(null, {})
      },
      new_from_stream_async: (_f: unknown, _c: unknown, cb: any) => {
        pasos.push("decodificar entera"); decodificado = pixbuf(medidas[1], medidas[2]); cb(null, {})
      },
      new_from_stream_finish: () => decodificado,
      save_to_stream_finish: () => { if (falloGuardar) throw new Error("disco lleno") },
    },
  } },
  "gi://Gio": { default: {
    FileCreateFlags: { NONE: 0 }, FileCopyFlags: { OVERWRITE: 1 }, Cancellable: class {},
    ListStore: class { append() {} },
    File: { new_for_path: (ruta: string) => ({
      get_path: () => ruta, read: () => ({ close: () => {} }),
      replace: () => ({ close: () => {}, close_async: (_p: number, _c: unknown, cb: any) => cb(null, {}), close_finish: () => {} }),
      move: (d: any) => pasos.push(`mover ${ruta} -> ${d.get_path()}`),
    }) },
  } },
  "ags/gtk4": { Gtk: {
    FileFilter: class { add_pixbuf_formats() {} },
    FileDialog: class { open(_p: unknown, _c: unknown, cb: any) { abrir(cb) } open_finish(r: any) { return r() } },
    DialogError: { DISMISSED: 2, CANCELLED: 1 }, dialog_error_quark: () => 0,
  } },
  "../../../estado/shell": { withPrivilegedPrompt: <T>(f: () => T) => f() },
})
let decodificado: any
const m = await import("../../../../../ags/modulos/ajustes/cuenta/avatar.ts")
const elegir = (await import("../../../../../ags/modulos/ajustes/cuenta/elegirFotoPerfil.ts")).default
const FACE = "/falso/datos/gigishell/face.png"

test("una foto grande se reduce al decodificar, se recorta centrada y se mueve a su sitio", async () => {
  await m.importarFotoPerfil("/fotos/a.jpg")
  assert.deepEqual(pasos, ["mkdir /falso/datos/gigishell", "decodificar 3072x2048", "recorte 512,0 2048x2048",
    "escala 1024x1024", "orientar", "guardar png", `mover ${FACE}.nuevo -> ${FACE}`])
})

test("una pequeña no se amplía; un fallo no toca la foto actual y no atasca la siguiente", async () => {
  pasos.length = 0
  medidas = ["png", 300, 500]
  falloGuardar = true
  await assert.rejects(m.importarFotoPerfil("/fotos/b.png"), /disco lleno/)
  assert.equal(pasos.some((p) => p.startsWith("mover")), false)
  falloGuardar = false
  pasos.length = 0
  await m.importarFotoPerfil("/fotos/b.png")
  assert.deepEqual(pasos.slice(1, 3), ["decodificar entera", "recorte 0,100 300x300"])
  assert.equal(pasos.some((p) => p.startsWith("escala")), false)
})

test("un fichero que no es imagen se rechaza", async () => {
  medidas = [null, 0, 0]
  await assert.rejects(m.importarFotoPerfil("/fotos/texto.txt"))
})

test("refrescar el avatar avisa cada vez", () => {
  const antes = m.avatarRevision.get()
  m.refreshAvatar()
  assert.equal(m.avatarRevision.get(), antes + 1)
})

test("elegir: la ruta, null al cancelar y error en lo demás", async () => {
  const cancelacion = { is_cancelled: () => false } as any
  abrir = (cb) => cb(null, () => ({ get_path: () => "/fotos/c.png" }))
  assert.equal(await elegir(cancelacion), "/fotos/c.png")
  for (const codigo of [1, 2]) {
    abrir = (cb) => cb(null, () => { throw new GError(codigo) })
    assert.equal(await elegir(cancelacion), null)
  }
  abrir = (cb) => cb(null, () => { throw new Error("portal roto") })
  await assert.rejects(elegir(cancelacion), /portal roto/)
  assert.equal(await elegir({ is_cancelled: () => true } as any), null)
})
