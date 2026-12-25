// servicios/dispositivos/tecladoVirtual.ts
//
// Teclado en pantalla (Ajustes > Teclado > «Teclado virtual»). Hyprland no trae ninguno: se usa
// `squeekboard`, que se muestra solo cuando la app enfocada avisa de un campo de texto (protocolo
// text-input de Wayland). Lo que no avisa (XWayland, algunas apps de Electron) lo cubre el botón de
// la barra, con `alternarVisibilidadTeclado()`.
//
// La preferencia es `tecladoVirtual` de devices.json. Apagada no queda ningún proceso.
//
//  - Corre como unidad transitoria de systemd, no como hijo de AGS: reiniciar el shell no lo mata
//    ni deja un segundo teclado, que no podría registrarse (solo cabe un método de entrada).
//  - `screen-keyboard-enabled` es obligatorio: sin él arranca pero no aparece nunca por sí solo.
//  - No sigue la distribución de Hyprland, sino `input-sources` de GNOME: hay que copiársela.
//  - `GTK_THEME` lo pone oscuro; no atiende al `color-scheme` de gsettings.
import { createState } from "ags"
import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import { deviceSettings, type DeviceSettings } from "./service"

const UNIDAD = "gigishell-teclado-virtual.service"
const BUS = "sm.puri.OSK0"
const RUTA = "/sm/puri/OSK0"
const CAPA = "osk"

/** Dónde está el teclado a la vista y cuánto ocupa por abajo (px lógicos), o null si está oculto. */
export const [tecladoEnPantalla, setTecladoEnPantalla] = createState<{ conector: string, alto: number } | null>(null)

// Únicas variantes de las que ofrece Ajustes con plantilla en squeekboard; las demás usan la
// distribución base.
const VARIANTES_CON_PLANTILLA = new Set(["us+dvorak", "us+colemak"])

/** Se consulta al pintar Ajustes, no al importar: el paquete puede instalarse con el shell abierto. */
export const tecladoVirtualInstalado = () => GLib.find_program_in_path("squeekboard") !== null

function fuenteXkb({ kbLayout, kbVariant }: DeviceSettings): string {
  const conVariante = `${kbLayout}+${kbVariant}`
  return VARIANTES_CON_PLANTILLA.has(conVariante) ? conVariante : kbLayout
}

const estaActivo = () =>
  execAsync(["systemctl", "--user", "is-active", UNIDAD]).then(() => true, () => false)

async function aplicar(ajustes: DeviceSettings) {
  const activo = await estaActivo()
  if (!ajustes.tecladoVirtual) {
    await execAsync(["gsettings", "set", "org.gnome.desktop.a11y.applications", "screen-keyboard-enabled", "false"])
    if (activo) await execAsync(["systemctl", "--user", "stop", UNIDAD])
    return
  }
  if (!tecladoVirtualInstalado()) return
  const fuentes = new GLib.Variant("a(ss)", [["xkb", fuenteXkb(ajustes)]]).print(false)
  await execAsync(["gsettings", "set", "org.gnome.desktop.input-sources", "sources", fuentes])
  await execAsync(["gsettings", "set", "org.gnome.desktop.a11y.applications", "screen-keyboard-enabled", "true"])
  if (activo) return
  await execAsync([
    "systemd-run", "--user", "--quiet", "--collect", `--unit=${UNIDAD}`,
    "--property=PartOf=graphical-session.target", "--property=Restart=on-failure",
    "--setenv=WAYLAND_DISPLAY", "--setenv=GTK_THEME=Adwaita:dark",
    "squeekboard",
  ])
}

// Una sola aplicación a la vez: pulsar el interruptor deprisa cruzaría un arranque con una parada.
// Lo que cambie mientras tanto se aplica al terminar, ya con el último valor.
let aplicando = false
let pendiente = false

async function sincronizar() {
  if (aplicando) { pendiente = true; return }
  aplicando = true
  do {
    pendiente = false
    try { await aplicar(deviceSettings.get()) } catch (e) { console.error("[teclado-virtual]", e) }
  } while (pendiente)
  aplicando = false
}

async function leerTecladoEnPantalla() {
  try {
    const salidas = JSON.parse(await execAsync(["hyprctl", "layers", "-j"])) as
      Record<string, { levels: Record<string, { namespace: string, h: number }[]> }>
    for (const [conector, { levels }] of Object.entries(salidas)) {
      const capa = Object.values(levels).flat().find((c) => c.namespace === CAPA)
      if (capa) { setTecladoEnPantalla({ conector, alto: capa.h }); return }
    }
    setTecladoEnPantalla(null)
  } catch (e) {
    console.error("[teclado-virtual] capa:", e)
  }
}

export function initTecladoVirtual() {
  // Se releen las capas también al cerrarse: con aperturas y cierres seguidos manda lo que hay.
  AstalHyprland.get_default().connect("event", (_hypr, nombre: string, datos: string) => {
    if ((nombre === "openlayer" || nombre === "closelayer") && datos === CAPA) void leerTecladoEnPantalla()
  })
  void leerTecladoEnPantalla()
  let anterior = deviceSettings.get()
  if (anterior.tecladoVirtual) void sincronizar()
  deviceSettings.subscribe(() => {
    const actual = deviceSettings.get()
    const cambiaEstado = actual.tecladoVirtual !== anterior.tecladoVirtual
    const cambiaPlantilla = actual.tecladoVirtual && fuenteXkb(actual) !== fuenteXkb(anterior)
    anterior = actual
    if (cambiaEstado || cambiaPlantilla) void sincronizar()
  })
}

function llamar(interfaz: string, metodo: string, parametros: GLib.Variant): Promise<GLib.Variant> {
  return new Promise((resolver, rechazar) => {
    Gio.DBus.session.call(
      BUS, RUTA, interfaz, metodo, parametros, null, Gio.DBusCallFlags.NO_AUTO_START, 1000, null,
      (conexion, resultado) => {
        try { resolver(conexion!.call_finish(resultado)) } catch (e) { rechazar(e) }
      },
    )
  })
}

/** Muestra u oculta el teclado a mano, haya o no un campo de texto enfocado. */
export async function alternarVisibilidadTeclado() {
  try {
    const respuesta = await llamar(
      "org.freedesktop.DBus.Properties", "Get", new GLib.Variant("(ss)", [BUS, "Visible"]))
    const [visible] = respuesta.recursiveUnpack() as [boolean]
    await llamar(BUS, "SetVisible", new GLib.Variant("(b)", [!visible]))
  } catch (e) {
    console.error("[teclado-virtual] visibilidad:", e)
  }
}
