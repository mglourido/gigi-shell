import { createState, type Accessor, onCleanup } from "ags"
import { Gtk, Gdk } from "ags/gtk4"
import Pango from "gi://Pango"
import { espacioDisponible, seguirGeometriaMonitor } from "../../../utilidades/tamanoLamina"
import { settingsPanelVisible } from "../../../estado/shell"
import { conectarDesplazamientoSuave } from "./desplazamientoSuave"
import {
  ITEMS_NAVEGACION, SECCIONES_POR_ID, esGrupo,
  type IdSeccion, type SeccionNavegacion,
} from "./secciones.tsx"
import textos from "../../../textos/ajustes/general.json" with { type: "json" }

// Lo que rodea a la lista dentro de `.sp-nav`: padding vertical (16+16), el título y el
// espaciado. Se descuenta del alto de pantalla para que el techo de la lista sea el alto
// que de verdad le queda.
const MARCO_NAV = 76

// Alto de una fila de nav: `.sp-nav-item` fija `min-height: 32px` en `estilos/_ajustes.scss`
// y las filas se apilan en cajas con `spacing={2}`, así que cada una ocupa 34px de verdad.
const ALTO_FILA_NAV = 34

// Tope de ancho NATURAL de una etiqueta de la nav, en caracteres. Es lo que impide que
// un destino de nombre largo ensanche la nav entera: la nav mide lo que mide su etiqueta
// más ancha, y un hijo de acordeón suma además su sangría, así que "Información del
// sistema" colgando de Sistema empujaba el ancho de toda la lista. **En GTK4 esto NO se
// arregla con CSS**: su motor no implementa `max-width` y lo ignora sin dar ningún error.
// `ellipsize` por sí solo tampoco basta —acorta el texto pintado, pero la etiqueta sigue
// PIDIENDO su ancho natural completo—, así que hacen falta los dos: el tope de caracteres
// acota lo que pide y `ellipsize` decide qué hacer cuando no cabe.
const MAX_CARACTERES_ETIQUETA = 24

// Filas si TODOS los grupos estuvieran desplegados a la vez: los destinos sueltos de
// `ITEMS_NAVEGACION` más los hijos de cada grupo. Se calcula de los datos, nunca a mano,
// para que añadir o quitar una sección no desincronice este número.
const FILAS_NAV_EXPANDIDA =
  ITEMS_NAVEGACION.length +
  ITEMS_NAVEGACION.reduce((total, item) => total + (esGrupo(item) ? item.hijos.length : 0), 0)

function FilaDestino({
  destino, seccion, seleccionar, indentado,
}: {
  destino: SeccionNavegacion
  seccion: Accessor<IdSeccion>
  seleccionar: (seccion: IdSeccion) => void
  indentado?: boolean
}) {
  const clasesFila = indentado ? ["sp-nav-item", "sp-nav-item-hijo"] : ["sp-nav-item"]
  return (
    <button
      cssClasses={seccion((actual) =>
        actual === destino.id ? [...clasesFila, "active"] : clasesFila)}
      // Destinos que solo existen en algunas máquinas (ver `visible` en
      // `secciones.tsx`). Se ocultan, NO se filtran de la lista: un
      // botón invisible en GTK4 no ocupa sitio ni se puede pulsar, y
      // así el accessor puede encenderlo en caliente —enchufar una
      // webcam con Ajustes abierto— sin reconstruir la nav entera.
      visible={destino.visible ?? true}
      onClicked={() => seleccionar(destino.id)}
      valign={Gtk.Align.CENTER}
      overflow={Gtk.Overflow.VISIBLE}
    >
      <box
        cssClasses={["sp-nav-content"]}
        spacing={10}
        valign={Gtk.Align.CENTER}
        heightRequest={24}
        overflow={Gtk.Overflow.VISIBLE}
      >
        <label
          cssClasses={["sp-nav-icon"]}
          label={destino.icon}
          valign={Gtk.Align.CENTER}
          heightRequest={22}
          overflow={Gtk.Overflow.VISIBLE}
        />
        <label
          cssClasses={["sp-nav-label"]}
          label={destino.label}
          hexpand
          halign={Gtk.Align.START}
          valign={Gtk.Align.CENTER}
          heightRequest={22}
          maxWidthChars={MAX_CARACTERES_ETIQUETA}
          ellipsize={Pango.EllipsizeMode.END}
          overflow={Gtk.Overflow.VISIBLE}
        />
      </box>
    </button>
  )
}

export default function NavegacionAjustes({
  seccion,
  seleccionar,
  gdkmonitor,
  navCompacta,
}: {
  seccion: Accessor<IdSeccion>
  seleccionar: (seccion: IdSeccion) => void
  gdkmonitor: Gdk.Monitor
  navCompacta: Accessor<boolean>
}) {
  let lista: Gtk.ScrolledWindow | undefined
  // El alto del panel lo estira ESTA lista, no la sección abierta: la nav es lo único
  // constante entre secciones, así que el panel deja de cambiar de tamaño al navegar. El
  // techo es lo que quepa en la pantalla; a partir de ahí la lista se desplaza.
  // Además, min == max: así el panel se planta en el alto que le tocaría con TODOS los
  // grupos desplegados (acotado por la pantalla) desde el principio, y abrir o cerrar un
  // acordeón no cambia el alto que pide la lista — la ventana deja de "respirar" al navegar.
  const aplicarTecho = () => {
    const disponible = espacioDisponible(gdkmonitor)
    const altoExpandido = FILAS_NAV_EXPANDIDA * ALTO_FILA_NAV
    if (navCompacta.get()) {
      // La nav ocupa una fila al cerrarse y crece con los grupos abiertos. Reserva
      // espacio para la sección; si los destinos no caben, la lista se desplaza.
      const techo = Math.max(ALTO_FILA_NAV, disponible.alto - MARCO_NAV - 180)
      lista?.set_min_content_height(ALTO_FILA_NAV)
      lista?.set_max_content_height(Math.min(techo, altoExpandido))
    } else {
      // En modo lateral su altura estable sigue determinando el alto del panel.
      const techoPantalla = Math.max(1, disponible.alto - MARCO_NAV)
      const alto = Math.min(techoPantalla, altoExpandido)
      // El mínimo se suelta antes: GTK rechaza un mínimo mayor que el máximo vigente (al crecer) y
      // un máximo menor que el mínimo (al encoger).
      lista?.set_min_content_height(-1)
      lista?.set_max_content_height(alto)
      lista?.set_min_content_height(alto)
    }
  }

  return (
    // En el modo lateral, `hexpand={false}` es obligatorio: en GTK4 el hexpand de un hijo sube
    // por sus ancestros salvo que uno lo fije a la fuerza, y las etiquetas de las entradas
    // lo llevan (es lo que alinea el texto a la izquierda del glifo). Sin esto la nav
    // «expandía» igual que el contenido y se repartía con él todo el ancho sobrante del
    // panel: los botones pasaban de sus ~225 px a más del doble. No se notaba mientras el
    // contenido pedía un mínimo mayor que el panel, porque entonces no sobraba nada que
    // repartir. La nav mide lo que miden sus etiquetas y ahí se queda.
    <box
      cssClasses={navCompacta((compacta) => compacta ? ["sp-nav", "compacto"] : ["sp-nav"])}
      orientation={Gtk.Orientation.VERTICAL}
      spacing={4}
      hexpand={navCompacta((compacta) => compacta)}
    >
      <label cssClasses={["sp-nav-title"]} label={textos.panel.titulo} halign={Gtk.Align.START} />
      {/* En disposición lateral el scroll vertical es EXTERNAL y el horizontal está
          desactivado. En compacto ambos ejes son AUTOMATIC: la lista se vuelve horizontal,
          y los hijos de los acordeones pueden desplazarse verticalmente si no caben. */}
      <Gtk.ScrolledWindow
        cssClasses={["sp-nav-scroll"]}
        $={(self: Gtk.ScrolledWindow) => {
          lista = self
          conectarDesplazamientoSuave(self)
          aplicarTecho()
          seguirGeometriaMonitor(gdkmonitor, aplicarTecho)(self)
        }}
        vexpand={navCompacta((compacta) => !compacta)}
        propagateNaturalHeight
        hscrollbarPolicy={navCompacta((compacta) => compacta ? Gtk.PolicyType.AUTOMATIC : Gtk.PolicyType.NEVER)}
        vscrollbarPolicy={navCompacta((compacta) => compacta ? Gtk.PolicyType.AUTOMATIC : Gtk.PolicyType.EXTERNAL)}
      >
        <box
          orientation={navCompacta((compacta) => {
            aplicarTecho()
            return compacta ? Gtk.Orientation.HORIZONTAL : Gtk.Orientation.VERTICAL
          })}
          spacing={2}
        >
          {ITEMS_NAVEGACION.map((item) => {
            if (!esGrupo(item)) {
              return <FilaDestino destino={item} seccion={seccion} seleccionar={seleccionar} />
            }

            const grupo = item
            // Todos los grupos arrancan cerrados. Al cerrar Ajustes se pliegan todos menos el
            // que contiene la sección seleccionada, que queda desplegado. Se hace al cerrar y
            // no releyendo `seccion`: con la ventana abierta manda lo que pliegue el usuario.
            const [abierto, setAbierto] = createState(false)
            onCleanup(settingsPanelVisible.subscribe(() => {
              if (!settingsPanelVisible.get()) setAbierto(grupo.hijos.includes(seccion.get()))
            }))

            return (
              <box orientation={Gtk.Orientation.VERTICAL} spacing={2}>
                <button
                  cssClasses={seccion((id: IdSeccion) => grupo.hijos.includes(id) ? ["sp-nav-item", "sp-nav-item-grupo", "con-activa"] : ["sp-nav-item", "sp-nav-item-grupo"])}
                  onClicked={() => setAbierto(!abierto.get())}
                  valign={Gtk.Align.CENTER}
                  overflow={Gtk.Overflow.VISIBLE}
                >
                  <box
                    cssClasses={["sp-nav-content"]}
                    spacing={10}
                    valign={Gtk.Align.CENTER}
                    heightRequest={24}
                    overflow={Gtk.Overflow.VISIBLE}
                  >
                    <label cssClasses={["sp-nav-icon"]} label={grupo.icon} valign={Gtk.Align.CENTER} heightRequest={22} overflow={Gtk.Overflow.VISIBLE} />
                    <label cssClasses={["sp-nav-label"]} label={grupo.label} hexpand halign={Gtk.Align.START} valign={Gtk.Align.CENTER} heightRequest={22} maxWidthChars={MAX_CARACTERES_ETIQUETA} ellipsize={Pango.EllipsizeMode.END} overflow={Gtk.Overflow.VISIBLE} />
                    <label cssClasses={["sp-nav-chevron"]} label={abierto((a: boolean) => a ? "▾" : "▸")} valign={Gtk.Align.CENTER} />
                  </box>
                </button>
                <box cssClasses={seccion((id: IdSeccion) => grupo.hijos.includes(id) ? ["sp-nav-grupo-hijos", "activo"] : ["sp-nav-grupo-hijos"])} orientation={Gtk.Orientation.VERTICAL} spacing={2} visible={abierto}>
                  {grupo.hijos.map((idHijo) => (
                    <FilaDestino
                      destino={SECCIONES_POR_ID[idHijo]}
                      seccion={seccion}
                      seleccionar={seleccionar}
                      indentado
                    />
                  ))}
                </box>
              </box>
            )
          })}
        </box>
      </Gtk.ScrolledWindow>
    </box>
  )
}
