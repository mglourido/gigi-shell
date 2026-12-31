import Gdk from "gi://Gdk"
import Graphene from "gi://Graphene"
import type { Accessor } from "ags"
import { createComputed, For, onCleanup } from "ags"
import { Gtk } from "ags/gtk4"
import { execAsync } from "ags/process"

import { titulosAppsWorkspaceActivos, workspaceAppLimit } from "../../ajustes/preferences"
import type { EscritorioVisible, IconoClienteEscritorio } from "../../../servicios/escritorios/modelo"
import { TAMANO_IMAGEN } from "../../../servicios/escritorios/iconos"
import { claseAplicacionCssSegura, etiquetaEscritorio } from "../../../servicios/escritorios/modelo"
import { idEscritorioAncla } from "../../../servicios/escritorios/ancla"
import { controlPulsado, enfocarEscritorio } from "../../../servicios/escritorios/operaciones"
import type { GestorVistaPreviaEscritorios } from "./gestorVistaPrevia"
import { tituloBarra } from "../componentes/tituloBarra"

export interface InteraccionesBotonEscritorio {
  cambiarArrastre: (arrastrando: boolean) => void
  adquirirTeclado: () => void
  liberarTeclado: () => void
}

// El <For> de Escritorios está indexado por id, así que este componente se
// construye UNA vez por escritorio y vive mientras ese id siga en la barra. De
// `escritorio` solo puede leerse lo que no cambia en toda esa vida —`id` (la propia
// clave) y `enfocar`, que solo depende del id—; los clientes llegan por accessor.
interface PropiedadesBotonEscritorio {
  escritorio: EscritorioVisible
  clientes: Accessor<IconoClienteEscritorio[]>
  overlay: Gtk.Overlay
  idEnfocado: Accessor<number>
  direccionEnfocada: Accessor<string>
  vistaPrevia: GestorVistaPreviaEscritorios
  vistaPreviaActiva: () => boolean
  interacciones: InteraccionesBotonEscritorio
  alIntercambiar: (primerId: number, segundoId: number) => void
  alDesplazar: (idOrigen: number, idDestino: number) => void
  alRenumerar: (idOrigen: number, idDestino: number) => void
  obtenerEscritorios: () => readonly EscritorioVisible[]
}

export default function BotonEscritorio({
  escritorio,
  clientes,
  overlay,
  idEnfocado,
  direccionEnfocada,
  vistaPrevia,
  vistaPreviaActiva,
  interacciones,
  alIntercambiar,
  alDesplazar,
  alRenumerar,
  obtenerEscritorios,
}: PropiedadesBotonEscritorio) {
  let controlAlPulsar = Promise.resolve(false)
  let desmontado = false
  let eliminarInteraccion = () => {}

  // Depende de las DOS fuentes: la dirección enfocada cambia sin que se mueva la
  // lista (alt-tab dentro del escritorio), pero la lista también cambia sin que se
  // mueva el foco (reordenar ventanas), y entonces el índice del cliente activo es
  // otro. Colgarlo solo de `direccionEnfocada` dejaba el resaltado en la ventana
  // equivocada hasta el siguiente cambio de foco.
  const indiceClienteActivo = createComputed(() => {
    const direccion = direccionEnfocada()
    return clientes().findIndex((cliente) => cliente.direccion === direccion)
  })

  // Clic derecho → pantalla completa; clic central → maximizado. Los dos alternan.
  const alternarModoVentana = (direccion: string, modo: "fullscreen" | "maximized") => {
    const direccionNormalizada = direccion.startsWith("0x") ? direccion : `0x${direccion}`
    // Formas Lua de los dispatchers legacy (workspace / fullscreen 0|1 / focuswindow);
    // `mode='fullscreen'` + toggle = `fullscreen 0`, `mode='maximized'` = `fullscreen 1`.
    // El primer salto va por `enfocarEscritorio` y no por un `focus` a pelo: en un
    // escritorio especial el focus por id no hace nada (y responde `ok`), así que
    // el resto de la cadena caía sobre la ventana equivocada.
    // La pantalla completa va DIRIGIDA a la ventana (`window=`), no a la enfocada, y
    // ANTES del focus (issue #337): con `misc.on_focus_under_fullscreen = 0`
    // (`hypr/gigishell/ventanas.lua`) Hyprland ignora el focus a otra ventana mientras
    // haya una maximizada, y el toggle sin destino caía sobre la maximizada. Dirigido,
    // Hyprland le quita el maximizado a la otra (medido en 0.57.1); el focus de después
    // ya no lo bloquea nada y deja el teclado en la ventana elegida.
    enfocarEscritorio(escritorio.id, escritorio.nombre)
      .then(() => execAsync(["hyprctl", "dispatch", `hl.dsp.window.fullscreen({mode='${modo}', action='toggle', window='address:${direccionNormalizada}'})`]))
      .then(() => execAsync(["hyprctl", "dispatch", `hl.dsp.focus({window='address:${direccionNormalizada}'})`]))
      .catch(() => {})
  }

  const botonIcono = (indice: number) => {
    // El revealer necesita conservar el dibujo mientras se cierra. Si el icono
    // lee directamente `clientes()[indice]`, desaparece antes de la animación.
    let ultimoCliente = clientes.get()[indice]
    const clienteMostrado = createComputed(() => {
      const actual = clientes()[indice]
      if (actual) ultimoCliente = actual
      return ultimoCliente
    })

    return (
      <button
        cssClasses={clienteMostrado((cliente) => [
          "ws-icon-btn",
          ...(indice === 0 ? ["ws-primer-icono"] : []),
          cliente?.esGlifo ? "ws-glyph-btn" : "ws-image-btn",
        ])}
        // El hueco sigue al icono: 4 px de aire a los lados de una imagen (24 con 20 px, antes del
        // tamaño por app) y al menos 16 para un glifo.
        widthRequest={clienteMostrado((cliente) => cliente?.esGlifo
          ? Math.max(16, cliente.tamano)
          : (cliente?.tamano ?? TAMANO_IMAGEN) + 4)}
        // Función y no accessor: el texto —lo único que hay que construir para el
        // icono— se arma al abrir el título y no en cada señal de Hyprland. Vacío deja
        // el título sin abrir (títulos desactivados o icono ya sin cliente).
        $={(self: Gtk.Widget) => tituloBarra(self, () =>
          titulosAppsWorkspaceActivos.get() ? clientes()[indice]?.descripcion() : null)}
      >
        <Gtk.GestureClick
          button={Gdk.BUTTON_SECONDARY}
          onPressed={() => {
            const cliente = clientes()[indice]
            if (cliente) alternarModoVentana(cliente.direccion, "fullscreen")
          }}
        />
        <Gtk.GestureClick
          button={Gdk.BUTTON_MIDDLE}
          onPressed={() => {
            const cliente = clientes()[indice]
            if (cliente) alternarModoVentana(cliente.direccion, "maximized")
          }}
        />
        {/* Overlay para el puntito de «flotante»: va superpuesto bajo el icono y no
            en la caja, para no cambiar la métrica del botón (el icono sigue donde estaba). */}
        <Gtk.Overlay
          $={(self: Gtk.Overlay) => self.add_overlay(
            <box
              cssClasses={["ws-flotante-punto"]}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.END}
              canTarget={false}
              visible={clienteMostrado((cliente) => !!cliente?.flotante)}
            /> as Gtk.Widget,
          )}
        >
          <box
            cssClasses={indiceClienteActivo((indiceActivo) => {
              const cliente = clienteMostrado()
              return [
                "ws-icon-wrap",
                cliente?.esGlifo ? "ws-glyph-wrap" : "ws-image-wrap",
                indiceActivo === indice ? "active-client" : "",
              ].filter(Boolean)
            })}
            halign={Gtk.Align.CENTER}
            valign={Gtk.Align.CENTER}
            hexpand={false}
            vexpand={false}
          >
            <label
              cssClasses={clienteMostrado((cliente) => [
                "ws-icons",
                "ws-glyph-icon",
                cliente?.esGlifo
                  ? `ws-glyph-${claseAplicacionCssSegura(cliente.claseAplicacion)}`
                  : "",
                cliente?.esGlifo ? `ws-tam-${cliente.tamano}` : "",
              ].filter(Boolean))}
              label={clienteMostrado((cliente) => cliente?.esGlifo ? cliente.icono : "")}
              visible={clienteMostrado((cliente) => !!cliente?.esGlifo)}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.CENTER}
            />
            <Gtk.Image
              cssClasses={["ws-app-icon", "ws-image-icon"]}
              gicon={clienteMostrado((cliente) => cliente?.iconoGio ?? null)}
              pixelSize={clienteMostrado((cliente) => cliente?.tamano ?? TAMANO_IMAGEN)}
              visible={clienteMostrado((cliente) => !!(
                cliente && !cliente.esGlifo && cliente.iconoGio
              ))}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.CENTER}
            />
            <Gtk.Image
              cssClasses={["ws-app-icon", "ws-image-icon"]}
              iconName={clienteMostrado((cliente) =>
                cliente?.esGlifo ? "" : (cliente?.icono ?? "")
              )}
              pixelSize={clienteMostrado((cliente) => cliente?.tamano ?? TAMANO_IMAGEN)}
              visible={clienteMostrado((cliente) => !!(
                cliente && !cliente.esGlifo && !cliente.iconoGio
              ))}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.CENTER}
            />
          </box>
        </Gtk.Overlay>
      </button>
    )
  }

  onCleanup(() => {
    desmontado = true
    eliminarInteraccion()
  })

  return (
    <box
      focusable
      cssClasses={idEnfocado((id) => id === escritorio.id ? ["ws-btn", "focused"] : ["ws-btn"])}
      valign={Gtk.Align.CENTER}
      $={(self) => {
        let inicioPulsacion = 0
        let temporizadorPreparado: ReturnType<typeof setTimeout> | null = null
        let arrastrando = false
        let seArrastro = false
        let renumeradoPendiente = false
        let temporizadorRenumerado: ReturnType<typeof setTimeout> | null = null
        let fantasma: Gtk.Box | null = null
        let xBase = 0
        let xAgarre = 0
        let desplazamientoPendiente = 0
        let idFotograma: number | null = null

        const limpiarPreparado = () => {
          if (temporizadorPreparado !== null) clearTimeout(temporizadorPreparado)
          temporizadorPreparado = null
          self.remove_css_class("ws-hold-ready")
        }

        const iniciarFantasma = () => {
          const [traducido, punto] = self.compute_point(
            overlay,
            new Graphene.Point({ x: 0, y: 0 }),
          )
          xBase = traducido ? punto.x : self.get_allocation().x
          self.set_opacity(0)
          fantasma = new Gtk.Box({
            css_classes: idEnfocado() === escritorio.id
              ? ["ws-btn", "focused", "ws-dragging", "ws-ghost"]
              : ["ws-btn", "ws-dragging", "ws-ghost"],
            halign: Gtk.Align.START,
            valign: Gtk.Align.CENTER,
            margin_start: xBase,
            can_target: false,
          })
          fantasma.append(new Gtk.Label({ label: etiquetaEscritorio(escritorio.id), css_classes: ["ws-id"] }))
          overlay.add_overlay(fantasma)

          let mitadAncho = 0
          idFotograma = self.add_tick_callback(() => {
            if (!arrastrando) {
              idFotograma = null
              return false
            }
            if (!fantasma) return true
            if (mitadAncho === 0 && fantasma.get_allocated_width() > 0)
              mitadAncho = fantasma.get_allocated_width() / 2
            fantasma.set_margin_start(
              xBase + xAgarre + desplazamientoPendiente - mitadAncho,
            )
            return true
          })
        }

        const detenerArrastre = () => {
          if (idFotograma !== null) self.remove_tick_callback(idFotograma)
          idFotograma = null
          if (fantasma) {
            try { fantasma.unparent() } catch (_) {}
            fantasma = null
          }
          self.set_opacity(1)
          self.remove_css_class("ws-dragging")
          if (arrastrando) interacciones.cambiarArrastre(false)
          arrastrando = false
        }

        const cancelarRenumerado = () => {
          if (!renumeradoPendiente) return
          renumeradoPendiente = false
          self.remove_css_class("ws-renumber-pending")
          if (temporizadorRenumerado !== null) clearTimeout(temporizadorRenumerado)
          temporizadorRenumerado = null
          interacciones.liberarTeclado()
        }

        const iniciarRenumerado = () => {
          if (renumeradoPendiente) return
          renumeradoPendiente = true
          self.add_css_class("ws-renumber-pending")
          interacciones.adquirirTeclado()
          self.grab_focus()
          temporizadorRenumerado = setTimeout(cancelarRenumerado, 3000)
        }

        const finalizarArrastre = (desplazamientoX: number) => {
          limpiarPreparado()
          inicioPulsacion = 0
          if (!arrastrando) return
          const paso = self.get_allocated_width() + 2
          const posiciones = Math.round(desplazamientoX / paso)
          const escritorios = obtenerEscritorios()
          const indiceActual = escritorios.findIndex((actual) => actual.id === escritorio.id)
          const indiceDestino = Math.max(
            0,
            Math.min(escritorios.length - 1, indiceActual + posiciones),
          )
          if (indiceActual >= 0 && indiceDestino !== indiceActual) {
            const destino = escritorios[indiceDestino].id
            void controlPulsado().then((conControl) => {
              if (conControl) alIntercambiar(escritorio.id, destino)
              else alDesplazar(escritorio.id, destino)
              // Después de mover: antes, la pastilla se vería un instante en su sitio viejo.
              detenerArrastre()
            })
            return
          }
          detenerArrastre()
        }

        const gestoPulsacion = new Gtk.GestureClick({ button: Gdk.BUTTON_PRIMARY })
        gestoPulsacion.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        gestoPulsacion.connect("pressed", () => {
          inicioPulsacion = Date.now()
          seArrastro = false
          controlAlPulsar = controlPulsado()
          temporizadorPreparado = setTimeout(() => {
            temporizadorPreparado = null
            self.add_css_class("ws-hold-ready")
          }, 300)
        })
        gestoPulsacion.connect("released", () => {
          limpiarPreparado()
          inicioPulsacion = 0
          if (seArrastro) return
          void controlAlPulsar.then((conControl) => {
            if (desmontado) return
            if (conControl) iniciarRenumerado()
            else escritorio.enfocar()
          })
        })
        self.add_controller(gestoPulsacion)

        const gestoArrastre = new Gtk.GestureDrag()
        gestoArrastre.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
        gestoArrastre.connect("drag-begin", (_gesto, xInicial) => { xAgarre = xInicial })
        gestoArrastre.connect("drag-update", (_gesto, desplazamientoX) => {
          if (!arrastrando) {
            if (Date.now() - inicioPulsacion < 300) return
            arrastrando = true
            seArrastro = true
            limpiarPreparado()
            self.add_css_class("ws-dragging")
            interacciones.cambiarArrastre(true)
            iniciarFantasma()
          }
          desplazamientoPendiente = Math.round(desplazamientoX)
        })
        gestoArrastre.connect("drag-end", (_gesto, desplazamientoX) =>
          finalizarArrastre(desplazamientoX)
        )
        gestoArrastre.connect("cancel", () => {
          limpiarPreparado()
          inicioPulsacion = 0
          detenerArrastre()
        })
        self.add_controller(gestoArrastre)

        const controladorTeclado = new Gtk.EventControllerKey()
        controladorTeclado.connect("key-pressed", (_controlador, tecla) => {
          if (!renumeradoPendiente) return false
          if (tecla === Gdk.KEY_Escape) {
            cancelarRenumerado()
            return true
          }
          if (tecla >= Gdk.KEY_1 && tecla <= Gdk.KEY_9) {
            cancelarRenumerado()
            alRenumerar(escritorio.id, tecla - Gdk.KEY_0)
            return true
          }
          return false
        })
        self.add_controller(controladorTeclado)

        const controladorFoco = new Gtk.EventControllerFocus()
        controladorFoco.connect("leave", cancelarRenumerado)
        self.add_controller(controladorFoco)

        eliminarInteraccion = () => {
          limpiarPreparado()
          cancelarRenumerado()
          detenerArrastre()
        }
      }}
    >
      <button cssClasses={clientes((iconos) => [
        "ws-num-btn",
        ...(iconos.length === 0 ? ["sin-apps"] : []),
      ])}>
        <Gtk.EventControllerMotion
          onEnter={vistaPrevia.alEntrar}
          onLeave={vistaPrevia.alSalir}
        />
        <Gtk.GestureClick
          button={Gdk.BUTTON_SECONDARY}
          onPressed={(gesto) => {
            if (!vistaPreviaActiva()) return
            vistaPrevia.mostrar(gesto.get_widget(), escritorio.id, escritorio.nombre)
          }}
        />
        {/* Overlay por lo mismo que el punto de «flotante»: el punto del ancla no ocupa sitio ni
            mueve el número. */}
        <Gtk.Overlay
          $={(self: Gtk.Overlay) => self.add_overlay(
            <box
              cssClasses={["ws-ancla-punto"]}
              halign={Gtk.Align.CENTER}
              valign={Gtk.Align.END}
              canTarget={false}
              visible={idEscritorioAncla((idAncla) => idAncla === escritorio.id)}
            /> as Gtk.Widget,
          )}
        >
          <label cssClasses={["ws-id"]} label={etiquetaEscritorio(escritorio.id)} />
        </Gtk.Overlay>
      </button>
      <revealer
        revealChild={clientes((iconos: IconoClienteEscritorio[]) => iconos.length > 0)}
        transitionType={Gtk.RevealerTransitionType.SLIDE_RIGHT}
        transitionDuration={250}
      >
        <box cssClasses={["ws-apps"]} spacing={0}>
          <For each={() => Array.from({ length: workspaceAppLimit() }, (_, indice) => indice)}>
            {(indice) => (
              <revealer
                revealChild={clientes((iconos) => indice < iconos.length)}
                transitionType={Gtk.RevealerTransitionType.SLIDE_RIGHT}
                transitionDuration={180}
              >
                <box spacing={0}>
                  <box
                    cssClasses={["ws-icon-separator"]}
                    visible={clientes((iconos) => indice > 0 && indice < iconos.length)}
                  />
                  {botonIcono(indice)}
                </box>
              </revealer>
            )}
          </For>
        </box>
      </revealer>
    </box>
  )
}
