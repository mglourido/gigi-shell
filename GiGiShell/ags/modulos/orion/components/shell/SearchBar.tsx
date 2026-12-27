// Campo de búsqueda de Orion. `focusSearchAndType` es el punto de entrada de
// "empezar a escribir enfoca la búsqueda" (ver el handler de teclado en
// `Orion.tsx`), de ahí que las referencias al `Gtk.Entry` se guarden a nivel de
// módulo en vez de pasarse como prop. Hay una por monitor: quien escribe desde
// fuera usa la de la ventana activa (con la última montada como respaldo).

import { onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import { setQuery, setSearchQuery, searchQuery, orionVisible } from "../../state"
import { registrarBuscador } from "../../data/rutas"

const _entradas: Gtk.Entry[] = []
const entradaActiva = (): Gtk.Entry | undefined =>
  _entradas.find((e) => (e.get_root() as Gtk.Window | null)?.is_active) ?? _entradas.at(-1)
let _sinResolver = false

// La búsqueda corre síncrona en el bucle de GTK (escaneo de apps + reconstruir
// la lista reactiva), así que se debouncea: al teclear rápido solo se resuelve
// una vez que el texto se asienta, en vez de por pulsación.
const DEBOUNCE_MS = 80

export function focusSearchAndType(char: string) {
  const entry = entradaActiva()
  if (!entry) return
  entry.text = entry.text + char
  entry.set_position(-1)
  // `grab_focus()` a secas selecciona todo y la tecla siguiente se comería este carácter.
  entry.grab_focus_without_selecting()
}

/**
 * Escribe `texto` en el buscador SIN pasar por el motor: la sección activa lo
 * filtra en sitio (la de Atajos lee `searchQuery`). Lo usa el historial de
 * Inicio para abrir un atajo ya localizado; resolverlo como una búsqueda podría
 * mandarlo a la lista reactiva si alguna app puntuara más que el atajo.
 */
export function mostrarEnBusqueda(texto: string) {
  const entry = entradaActiva()
  if (!entry) return
  _sinResolver = true
  entry.text = texto
  _sinResolver = false
  entry.set_position(-1)
  setSearchQuery(texto)
}

export default function SearchBar() {
  const entry = new Gtk.Entry()
  entry.set_css_classes(["search-input"])
  entry.placeholder_text = "Buscador inteligente"
  entry.hexpand = true
  _entradas.push(entry)
  // Si no, teclear sin ventana activa escribiría en el buscador de un monitor que ya no está.
  onCleanup(() => {
    cancelarDebounce()
    _entradas.splice(_entradas.indexOf(entry), 1)
  })
  // El explorador de rutas escribe aquí al entrar en una carpeta. Pasa por
  // `changed` como si se hubiera tecleado, debounce incluido.
  registrarBuscador({
    leer: () => entradaActiva()?.text ?? "",
    escribir: (texto) => {
      const destino = entradaActiva() ?? entry
      destino.text = texto
      // Sin seleccionar: `grab_focus` lo seleccionaría todo y la siguiente
      // tecla borraría la ruta en vez de seguir escribiéndola.
      destino.grab_focus_without_selecting()
      destino.set_position(-1)
    },
  })

  let debounce: number | null = null
  function cancelarDebounce() {
    if (debounce !== null) { clearTimeout(debounce); debounce = null }
  }

  entry.connect("changed", () => {
    const texto = entry.text
    cancelarDebounce()
    if (_sinResolver) return
    // Vaciar es la salida rápida de la búsqueda (limpia resultados y vuelve a la
    // sección de origen); no interesa retrasarla ni un frame.
    if (!texto.trim()) { setQuery(texto); return }
    debounce = setTimeout(() => { debounce = null; setQuery(texto) }, DEBOUNCE_MS)
  })

  onCleanup(orionVisible.subscribe(() => {
    // Ninguna resolución pendiente debe dispararse a caballo entre sesiones.
    cancelarDebounce()
    // La búsqueda se conserva durante la salida para que el contenido no cambie
    // mientras Orion baja. Se limpia al comenzar la siguiente apertura.
    if (!orionVisible.get()) return
    // Una apertura normal llega con la consulta ya vaciada (`preparePanelOpen`);
    // al reanudar tras apartarse (desinstalar, renombrar, borrar) llega con la
    // que había, y vaciar aquí el campo la borraba: su `changed` resolvía ""
    // y tiraba los resultados repuestos. Se escribe SIN resolver.
    _sinResolver = true
    entry.text = searchQuery.get()
    _sinResolver = false
    entry.grab_focus_without_selecting()
    entry.set_position(-1)
  }))

  return (
    <box cssClasses={["search-zone"]}>
      <box cssClasses={["search-bar"]} hexpand>
        <image iconName="system-search-symbolic" pixelSize={13} cssClasses={["search-icon"]} />
        {entry}
      </box>
    </box>
  )
}
