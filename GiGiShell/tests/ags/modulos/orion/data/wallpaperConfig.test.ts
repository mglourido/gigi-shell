// wallpapers.json (grupos, franjas y ajustes por fondo) y wallpaper.json (el fondo puesto, que
// también escribe wallpaper.sh).
import { beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { createState, ejecutados, execAsync, ficheros, GLib, relojes, simular, sistema, turno, vencer } from "../../../servicios/energia/_falsos.ts"

const DIR = "/falso/config/gigishell"
const ESTADO = `${DIR}/wallpaper.json`, CONFIG = `${DIR}/wallpapers.json`
const HUELLAS = "/falso/cache/gigishell/fondos-huellas.json"
const SH = "/falso/config/hypr/scripts/wallpaper.sh"
const vigilados = new Map<string, () => void>()
let disponibles = ["/f/a.png", "/f/nuevo.png"]
let huellas: Record<string, string> = { "/f/a.png": "ha", "/f/nuevo.png": "hm" }
let cambianFondos: () => void = () => {}
ficheros.set(ESTADO, JSON.stringify({ randomOnStart: false, current: "/f/viejo.png", extra: 1 }))
ficheros.set(CONFIG, JSON.stringify({ grupos: [{ id: "g1", nombre: "G", tramos: [{ start: "00:00", paths: ["/f/viejo.png", "/f/perdido.png"] }] }] }))
ficheros.set(HUELLAS, JSON.stringify({ "/f/viejo.png": "hm", "/f/perdido.png": "hp", "/f/olvidado.png": "ho" }))
simular({
  "gi://GLib": { default: { ...GLib, get_user_cache_dir: () => "/falso/cache", path_get_basename: (r: string) => r.split("/").at(-1) } },
  "gi://Gio": { default: { FileMonitorFlags: { NONE: 0 }, File: { new_for_path: (r: string) => ({
    monitor_file: () => ({ connect: (s: string, f: () => void) => { if (s === "changed") vigilados.set(r, f) } }) }) } } },
  ags: { createState }, "ags/process": { execAsync },
  "../../../utilidades/rutas": { RAIZ_REPO: "/falso/repo" },
  "../../../servicios/fondos/carpetasFondos": {
    listWallpapers: () => disponibles, huellasDe: () => huellas,
    alCambiarFondos: (f: () => void) => { cambianFondos = f }, sincronizarVigilancia: () => {},
  },
})
const m = await import("../../../../../ags/modulos/orion/data/wallpaperConfig.ts")
const leer = (r: string) => JSON.parse(ficheros.get(r)!)
const cfg = () => leer(CONFIG)
const esperar = async () => { for (let i = 0; i < 8; i++) await turno() }
beforeEach(() => { ejecutados.length = 0; sistema.responder = () => "" })

test("carga lo guardado y sigue un fondo movido con AGS cerrado", async () => {
  assert.deepEqual([m.randomOnStart.get(), m.currentWallpaper.get()], [false, "/f/viejo.png"])
  vencer()
  await esperar()
  assert.deepEqual(cfg().grupos[0].tramos[0].paths, ["/f/nuevo.png", "/f/perdido.png"])
  assert.deepEqual([leer(ESTADO).current, leer(ESTADO).extra, m.currentWallpaper.get()], ["/f/nuevo.png", 1, "/f/nuevo.png"])
  assert.deepEqual(leer(HUELLAS), { ...huellas, "/f/perdido.png": "hp" },
    "lo que sigue en la configuración conserva su huella; lo demás se olvida")
  assert.deepEqual(ejecutados, [["python3", "/falso/repo/transicion-fondo/perfil.py", "mover", "/f/viejo.png", "/f/nuevo.png"]])
  cambianFondos(); vencer()
  assert.equal(ejecutados.length, 1, "sin cambios no repite")
})

test("aplicar: órdenes a wallpaper.sh; en ráfaga solo se ejecuta la última", async () => {
  m.applyWallpaper("/f/a.png"); m.applyGrupo("g1"); m.applyRandom()
  assert.equal(m.currentWallpaper.get(), "/f/a.png")
  ficheros.set(ESTADO, JSON.stringify({ current: "/f/elegido.png", currentGroup: "g1" }))
  await esperar()
  assert.deepEqual(ejecutados, [[SH, "--random"]])
  assert.equal(m.currentWallpaper.get(), "/f/elegido.png", "al terminar manda lo que escribió el script")
  ejecutados.length = 0
  await m.reevaluar()
  m.applyEntidad({ tipo: "grupo", grupo: { id: "g1" } } as any); await esperar()
  m.applyEntidad({ tipo: "fondo", path: "/f/a.png" } as any); await esperar()
  assert.deepEqual(ejecutados, [[SH, "--auto"], [SH, "--grupo", "g1"], [SH, "/f/a.png"]])
})

test("un script que falla no atasca el siguiente", async () => {
  console.error = () => {}
  sistema.responder = () => Promise.reject(new Error("x"))
  await m.reevaluar()
  sistema.responder = () => ""
  await m.reevaluar()
  assert.equal(ejecutados.length, 2)
})

test("aleatorio al inicio conserva el resto del estado", () => {
  ficheros.set(ESTADO, JSON.stringify({ current: "/f/a.png", currentGroup: "g1", extra: 2 }))
  m.setRandomOnStart(true)
  assert.deepEqual(leer(ESTADO), { current: "/f/a.png", currentGroup: "g1", extra: 2, randomOnStart: true })
})

test("franjas y ajustes por fondo", () => {
  m.crearFranjasPorDefecto(); m.anadirFranja()
  const ids = cfg().franjas.map((f: any) => f.id)
  assert.equal(ids.length, 4)
  m.anadirFranja()
  const horas = cfg().franjas.map((f: any) => f.start)
  assert.equal(new Set(horas).size, 5, `dos franjas a la misma hora: ${horas}`)
  m.borrarFranja(cfg().franjas[4].id)
  assert.equal(m.editarFranja(ids[3], { start: horas[0] }), false, "la hora de otra franja se rechaza")
  assert.equal(cfg().franjas[3].start, "12:00")
  assert.equal(m.editarFranja(ids[3], { nombre: "Siesta", start: "15:00" }), true)
  m.setFranjasDeFondo("/f/a.png", [ids[0]]); m.setSinEnfasis("/f/a.png", true)
  m.setAcentoFondo("/f/a.png", 1, "#102030")
  assert.deepEqual([cfg().fondos["/f/a.png"].franjas, cfg().fondos["/f/a.png"].sinEnfasis], [[ids[0]], true])
  assert.equal(cfg().fondos["/f/a.png"].acentos[1], "#102030")
  m.setFranjasDeFondo("/f/a.png", ids); m.setSinEnfasis("/f/a.png", false); m.quitarAcentosFondo("/f/a.png")
  assert.equal(cfg().fondos["/f/a.png"], undefined, "sin nada propio no ocupa sitio")
  m.borrarFranja(ids[3])
  assert.equal(cfg().franjas.length, 3)
  ejecutados.length = 0
  m.refrescarSiPuesto("/f/otro.png")
  assert.deepEqual(ejecutados, [])
})

test("grupos y tramos", () => {
  m.borrarGrupo("g1")
  const gid = m.crearGrupo("/f/a.png")
  const grupo = () => cfg().grupos.find((g: any) => g.id === gid)
  assert.deepEqual([grupo().nombre, grupo().tramos], ["a", [{ start: "00:00", paths: ["/f/a.png"] }]])
  m.renombrarGrupo(gid, "Mío")
  m.repartirTramos(gid, ["07:00", "20:00"])
  m.anadirTramo(gid, "12:00"); m.anadirTramo(gid, "12:00")
  assert.deepEqual(grupo().tramos.map((t: any) => [t.start, t.paths.length]), [["07:00", 1], ["12:00", 0], ["20:00", 0]])
  assert.equal(m.moverTramo(gid, "12:00", "07:00"), false)
  assert.equal(m.moverTramo(gid, "12:00", "99:99"), false)
  assert.equal(m.moverTramo(gid, "11:00", "13:00"), false)
  assert.equal(m.moverTramo(gid, "12:00", "13:00"), true)
  m.alternarEnTramo(gid, "13:00", "/f/nuevo.png")
  assert.deepEqual(grupo().tramos[1].paths, ["/f/nuevo.png"])
  m.alternarEnTramo(gid, "13:00", "/f/nuevo.png")
  m.borrarTramo(gid, "13:00")
  assert.deepEqual([grupo().nombre, grupo().tramos.length], ["Mío", 2])
  m.sacarDeGrupo("/f/a.png")
  assert.equal(JSON.stringify(cfg().grupos).includes("/f/a.png"), false)
})

test("el reloj de franjas es uno para todos y se apaga con el último", () => {
  relojes.clear()
  const uno = m.adquirirRelojFranjas(), dos = m.adquirirRelojFranjas()
  assert.equal(relojes.size, 1)
  uno(); uno()
  assert.equal(relojes.size, 1)
  dos()
  assert.equal(relojes.size, 0)
})

test("un cambio externo de los ficheros se recoge; uno corrupto no borra el fondo puesto", () => {
  ficheros.set(ESTADO, "{a medias")
  vigilados.get(ESTADO)!(); vencer()
  assert.notEqual(m.currentWallpaper.get(), "")
  ficheros.set(CONFIG, JSON.stringify({ franjas: [{ id: "x", start: "01:00" }] }))
  vigilados.get(CONFIG)!(); vencer()
  assert.deepEqual(m.wallpapersConfig.get().franjas, [{ id: "x", nombre: "x", start: "01:00" }])
})

const copiasDe = () => [...ficheros.keys()].filter((k) => k.startsWith(`${DIR}/copias-de-seguridad/wallpapers.json.`))

test("guardar sobre un wallpapers.json roto lo aparta y escribe uno nuevo", () => {
  ficheros.set(CONFIG, '{ "grupos": [ a medias')
  m.crearGrupo("/f/a.png", "Nuevo")
  const [copia] = copiasDe()
  assert.equal(new TextDecoder().decode(ficheros.get(copia) as any), '{ "grupos": [ a medias')
  assert.ok(cfg().grupos.length >= 1)
  ficheros.delete(copia)
  m.crearGrupo("/f/a.png", "Otro")
  assert.deepEqual(copiasDe(), [], "con el fichero sano no hay copia")
})

test("lo escrito a mano que se perdería al guardar no se pisa", () => {
  const texto = JSON.stringify({ franjas: [{ id: "x", start: "25:99" }] })
  ficheros.set(CONFIG, texto)
  const antes = m.wallpapersConfig.get()
  m.crearGrupo("/f/a.png", "No entra")
  assert.equal(ficheros.get(CONFIG), texto)
  assert.equal(m.wallpapersConfig.get(), antes, "el cambio no se aplica")
  vencer()
  assert.ok(ejecutados.some((a) => a.join(" ").includes("configuracion.sin-guardar")))
})
