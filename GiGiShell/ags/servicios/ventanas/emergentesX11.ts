/** Ventanas emergentes de X11 (menús, desplegables, tooltips) que Hyprland
 *  entrega como clientes normales.
 *
 * Un cliente X11 **override-redirect** —lo que Chromium/GTK/Qt usan para dibujar
 * un menú o un tooltip cuando corren sobre XWayland— no lo gestiona el
 * compositor, pero **sí sale en `hyprctl clients` y sí emite `openwindow`**, así
 * que Astal lo mete en su lista igual que a una ventana de verdad. La clase es la
 * del programa padre (por ejemplo, los menús de Steam usan `class: "steam"`), por
 * lo que sin filtrarlos aparecen como ventanas de la app en la barra.
 *
 * Hyprland incluye estos clientes como ventanas mapeadas, así que hay que
 * identificarlos por sus propiedades, no por si están visibles o aceptan entrada:
 *
 *   - `xwayland`: los emergentes nativos de Wayland son `xdg_popup` y no llegan
 *     a ser clientes, así que esto solo puede pasar en X11.
 *   - `floating`: una ventana no gestionada nunca entra en el mosaico.
 *   - sin título **ni título inicial**: un menú no pone `WM_NAME`. Se exigen los
 *     dos para no tragarse una ventana real que todavía no ha puesto el suyo:
 *     esa acaba teniendo `title`, y los dos consumidores reaccionan a que llegue
 *     (`notify::title` en el registro de juegos, la lista de clientes en la barra).
 *
 * Vive en `servicios/` porque lo comparten la barra de escritorios y la
 * detección de juegos: un menú tampoco es un juego, y colarse ahí duplicaba la
 * pastilla y podía activar el auto-DND por una ventana que no existe.
 */

/** Forma estructural de AstalHyprland.Client. Los nombres ingleses (y sus
 *  variantes con guion bajo, que GJS también expone) son la API externa. */
export interface ClienteVentanaLike {
  title?: string | null
  initialTitle?: string | null
  initial_title?: string | null
  floating?: boolean | null
  xwayland?: boolean | null
}

export function esVentanaEmergenteX11(cliente: ClienteVentanaLike | null | undefined): boolean {
  if (!cliente?.xwayland || !cliente.floating) return false
  const titulo = cliente.title ?? ""
  const tituloInicial = cliente.initialTitle ?? cliente.initial_title ?? ""
  return titulo.trim() === "" && tituloInicial.trim() === ""
}

/** Clientes que representan una ventana del usuario y merecen aparecer. */
export function filtrarVentanasDeUsuario<T extends ClienteVentanaLike>(
  clientes: Iterable<T> | null | undefined,
): T[] {
  return [...(clientes ?? [])].filter((cliente) => !esVentanaEmergenteX11(cliente))
}
