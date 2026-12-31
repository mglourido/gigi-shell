// Los dos editores usan el mismo validador que la limpieza real. El campo queda
// fuera de la lista reconstruida: rehacerla con el foco dentro acaba en SIGSEGV.
// Ver CLAUDE.md de Disco.
import { Gtk } from "ags/gtk4"
import { With, createState, onCleanup, type Accessor } from "ags"
import { validarRutaLimpieza, validarRutaProtegida } from "../../../servicios/disco/limpieza"
import { BotonAjustes, EntradaTextoAjustes, ListaAjustes, TextoInformativo } from "../componentes"
import {
  anadirRutaPersonalizada, quitarRutaPersonalizada, rutasPersonalizadas,
  anadirRutaProtegida, quitarRutaProtegida, rutasProtegidas,
} from "../../../servicios/disco/preferencias"
import textos from "../../../textos/ajustes/almacenamiento.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

type TextosLista = {
  titulo: string
  descripcion: string
  placeholder: string
  anadir: string
  quitar: string
  vacia: string
  invalida: string
  aviso: string
}

type Editor = {
  t: TextosLista
  validar: (ruta: string) => Promise<string>
  rutas: Accessor<string[]>
  anadir: (ruta: string) => boolean
  quitar: (ruta: string) => void
  /** Clase del aviso final: rojo donde se borra, neutro donde se salva. */
  claseAviso: string
}

/** Las carpetas y archivos que se borrarán. */
export default function RutasPersonalizadas() {
  return (
    <EditorDeRutas
      t={textos.auto.rutas}
      validar={validarRutaLimpieza}
      rutas={rutasPersonalizadas}
      anadir={anadirRutaPersonalizada}
      quitar={quitarRutaPersonalizada}
      claseAviso="alm-aviso"
    />
  )
}

/** Las que ninguna limpieza puede tocar. */
export function RutasProtegidas() {
  return (
    <EditorDeRutas
      t={textos.auto.protegidas}
      validar={validarRutaProtegida}
      rutas={rutasProtegidas}
      anadir={anadirRutaProtegida}
      quitar={quitarRutaProtegida}
      claseAviso="alm-nota"
    />
  )
}

function EditorDeRutas({ t, validar, rutas, anadir: guardar, quitar, claseAviso }: Editor) {
  const [error, setError] = createState("")
  let campo: Gtk.Entry | null = null

  // La validación es asíncrona y el usuario puede cerrar Ajustes mientras corre. Misma guarda que
  // el resto de la sección.
  let vivo = true
  onCleanup(() => { vivo = false })

  const anadir = () => {
    const escrito = campo?.get_text().trim() ?? ""
    if (!escrito) return
    validar(escrito)
      .then(canonica => {
        if (!vivo) return
        // Se guarda la ruta CANÓNICA, no lo tecleado: así la lista no puede tener dos entradas que
        // son la misma carpeta escritas distinto (`~/x/` y `~/x/../x`), y lo que se ve es lo que
        // se va a vaciar. En la lista de protegidas es todavía menos opcional: lo que decide si
        // algo se salva es una comparación textual, y una ruta sin canonicalizar no casaría nunca.
        guardar(canonica.trim())
        setError("")
        campo?.set_text("")
      })
      .catch(e => {
        if (!vivo) return
        // El motivo viaja por stderr, que `execAsync` entrega como el mensaje del rechazo.
        const motivo = String(e).replace(/^Error:\s*/, "").trim()
        setError(formatearTexto(t.invalida, { motivo }))
      })
  }

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={8} cssClasses={["dev-row"]}>
      <label cssClasses={["sp-field-label"]} label={t.titulo} halign={Gtk.Align.START} />
      <TextoInformativo label={t.descripcion} wrap xalign={0} maxWidthChars={62} />

      <box spacing={6}>
        <EntradaTextoAjustes
          placeholderText={t.placeholder}
          hexpand
          $={(self: Gtk.Entry) => { campo = self }}
          onActivate={anadir}
        />
        <BotonAjustes onClicked={anadir}>
          <label label={t.anadir} />
        </BotonAjustes>
      </box>

      {/* Ranura fija con `visible`, no un `<With>` que aparezca y desaparezca: así la caja del
          error no empuja la lista de abajo cada vez que te equivocas al teclear. */}
      <TextoInformativo
        cssClasses={["alm-resultado", "error"]}
        label={error}
        visible={error((e: string) => e.length > 0)}
        wrap
        xalign={0}
        maxWidthChars={60}
      />

      <ListaAjustes cantidad={rutas((lista) => lista.length)} vacia={t.vacia}>
        <With value={rutas}>
          {(lista: string[]) => (
            <box orientation={Gtk.Orientation.VERTICAL} spacing={4}>
              {lista.map(ruta => (
                <box spacing={10} cssClasses={["alm-ruta"]} valign={Gtk.Align.CENTER}>
                  {/* Recorte por el PRINCIPIO (Pango START = 1), no por el final como el resto del
                      shell: en `/home/x/proyectos/build/salida` lo que identifica la carpeta es el
                      final, y el `/home/x/` que comparten todas es justo lo prescindible. Con END se
                      quedaban varias filas leyéndose igual. El tooltip trae la ruta entera. */}
                  <label
                    cssClasses={["alm-ruta-texto"]}
                    label={ruta}
                    halign={Gtk.Align.START}
                    hexpand
                    ellipsize={1}
                    tooltipText={ruta}
                  />
                  <BotonAjustes onClicked={() => quitar(ruta)}>
                    <label label={t.quitar} />
                  </BotonAjustes>
                </box>
              ))}
            </box>
          )}
        </With>
      </ListaAjustes>

      <TextoInformativo
        cssClasses={[claseAviso]}
        label={t.aviso}
        wrap
        xalign={0}
        maxWidthChars={62}
      />
    </box>
  )
}
