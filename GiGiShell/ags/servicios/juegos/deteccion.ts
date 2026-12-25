// Heurística pura. La evidencia de .desktop y /proc se recoge en evidencia.ts.

import { esVentanaEmergenteX11 } from "../ventanas/emergentesX11.ts"
import type { ClienteVentanaLike } from "../ventanas/emergentesX11.ts"

export interface ClienteJuegoLike extends ClienteVentanaLike {
  class?: string | null
  initialClass?: string | null
  initial_class?: string | null
  title?: string | null
  fullscreen?: number | null
}

export interface EvidenciaJuego {
  categories?: readonly string[] | null
  exe?: string | null
  cmdline?: string | null
}

export const PANTALLA_COMPLETA_REAL = 2

const CLASES_LANZADOR = [
  "steam", "steamwebhelper", "lutris", "heroic", "bottles", "playonlinux",
  "itch", "minigalaxy", "gamehub", "protontricks", "winetricks", "winecfg",
]

const CLASES_NO_JUEGO = [
  "firefox", "chrome", "chromium", "brave", "brave-browser", "zen", "librewolf",
  "vivaldi", "opera", "epiphany", "waterfox", "tor-browser",
  "discord", "vesktop", "webcord", "armcord", "telegram", "org.telegram.desktop",
  "slack", "teams", "whatsapp", "signal", "element", "thunderbird", "zoom", "skype",
  "protonmail", "proton-mail", "proton-mail-desktop", "me.proton.mail",
  "mpv", "vlc", "imv", "feh", "eog", "loupe", "gwenview", "mpvpaper", "spotify",
  "celluloid", "totem", "rhythmbox",
  "kitty", "foot", "alacritty", "wezterm", "konsole", "ghostty", "st",
  "gnome-terminal", "xterm", "urxvt", "terminator", "tilix",
  "code", "code-oss", "vscodium", "cursor", "zed", "emacs", "sublime_text",
  "libreoffice", "obsidian", "twine",
  "obs", "nautilus", "thunar", "pcmanfm", "gimp", "blender",
]

function claseBase(clase: string): string {
  if (!clase || clase.endsWith(".exe")) return clase
  const punto = clase.lastIndexOf(".")
  return punto >= 0 ? clase.slice(punto + 1) : clase
}

function estaEnLista(clase: string, lista: readonly string[]): boolean {
  if (!clase) return false
  const candidatos = [clase, claseBase(clase)]
  return lista.some((entrada) => candidatos.some((candidato) =>
    candidato === entrada
      || candidato.startsWith(`${entrada}-`)
      || candidato.endsWith(`-${entrada}`),
  ))
}

function tieneSegmento(clase: string, segmento: string): boolean {
  return new RegExp(`(?:^|[._-])${segmento}(?:$|[._-])`).test(clase)
}

function senalClase(clase: string): boolean {
  if (!clase) return false
  if (/steam_app_\d+/.test(clase) || tieneSegmento(clase, "gamescope")) return true
  if (clase.endsWith(".exe")) return true
  const proton = clase === "proton"
    || clase.startsWith("steam_proton")
    || clase.startsWith("proton-")
  return tieneSegmento(clase, "wine") || proton
}

const RUTAS_FUERTES_COMUNES = [
  "/steamapps/", "steamapps/common", "/steam/steamapps", "/compatibilitytools.d/",
  "/lutris/", "/heroic/", "/gamescope",
]

function contieneRuta(valor: string | null | undefined, rutas: readonly string[]): boolean {
  if (!valor) return false
  return rutas.some((senal) => valor.includes(senal))
}

const TITULO_INSTALADOR =
  /(^|\s)(instalar|instalaci[oó]n|install|installing|installer|setup|uninstall|desinstalar)(\s|$|[:\-–—])/i
const COMANDO_INSTALADOR = /installer|setup\.exe|unins\d*\.exe|\\temp\\/i

export function esJuego(
  cliente: ClienteJuegoLike | null | undefined,
  evidencia?: EvidenciaJuego | null | ((cliente: ClienteJuegoLike) => EvidenciaJuego),
): boolean {
  if (!cliente) return false

  // Lo primero: el MENÚ de una app X11 llega como cliente propio con la clase de
  // su padre, así que el desplegable de un juego pasaba por un segundo juego
  // —pastilla duplicada y auto-DND disparado por una ventana que no existe—. Las
  // señales fuertes de clase no salvan de esto: la clase es exactamente la misma.
  // Si el título llega tarde, `notify::title` en el registro lo reevalúa.
  if (esVentanaEmergenteX11(cliente)) return false

  const clase = (cliente.class ?? "").toLowerCase()
  const claseInicial = (cliente.initialClass ?? cliente.initial_class ?? "").toLowerCase()

  // Bajo Wine la clase es el nombre del ejecutable (`winecfg.exe`, `steam.exe`): sin quitar la
  // extensión, la señal fuerte de `.exe` de más abajo hacía juego a un lanzador.
  if ([clase, claseInicial].some((c) => estaEnLista(c.replace(/\.exe$/, ""), CLASES_LANZADOR))) return false
  if (estaEnLista(clase, CLASES_NO_JUEGO) || estaEnLista(claseInicial, CLASES_NO_JUEGO)) return false
  if (TITULO_INSTALADOR.test(cliente.title ?? "")) return false

  // Los descartes anteriores usan solo datos ya recibidos de Hyprland. Recoger
  // evidencia después evita leer /proc o consultar .desktop en cada cambio de
  // título de navegadores, terminales, lanzadores y menús, aunque no haya juegos.
  const datos = typeof evidencia === "function" ? evidencia(cliente) : evidencia
  // No adelantar las señales fuertes de clase: un instalador Proton también las
  // tiene y a veces solo se delata por el comando, con el título aún sin llegar.
  if (COMANDO_INSTALADOR.test(datos?.cmdline ?? "")) return false
  if (senalClase(clase) || senalClase(claseInicial)) return true

  // Un argumento suelto terminado en .exe o una ruta genérica ya no bastan: deben
  // pertenecer a un árbol inequívoco de Steam/Lutris/Heroic/juegos.
  if (contieneRuta(datos?.exe, [...RUTAS_FUERTES_COMUNES, "/games/"])) return true
  if (contieneRuta(datos?.cmdline, RUTAS_FUERTES_COMUNES)) return true

  const categorias = datos?.categories
  if (categorias && categorias.length > 0) {
    return categorias.some((categoria) => categoria.toLowerCase() === "game")
  }

  // Sin clase solo aceptamos evidencia externa fuerte; la pantalla completa por
  // sí sola no identifica una aplicación y produciría falsos positivos.
  if (!clase && !claseInicial) return false
  return (cliente.fullscreen ?? 0) >= PANTALLA_COMPLETA_REAL
}
