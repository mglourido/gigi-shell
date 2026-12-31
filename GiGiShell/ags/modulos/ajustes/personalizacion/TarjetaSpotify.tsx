// modulos/ajustes/personalizacion/TarjetaSpotify.tsx
//
// Ajustes > Comportamiento > Spotify: vincular, volver a vincular y desvincular la cuenta
// que usan el corazón «Me gusta» y el nombre del dispositivo donde suena. La lógica (lanzar
// `scripts/spotify-auth.sh`, cancelar, borrar las credenciales) vive en
// `servicios/spotify/vinculacion.ts`; esta tarjeta solo la pinta.
//
// Los campos Client ID y Client Secret solo se ven mientras no hay cuenta o se ha pedido
// «Volver a vincular»: con la cuenta ya vinculada no hay nada que teclear.
import { Gtk } from "ags/gtk4"
import { With, createComputed, createState, onCleanup } from "ags"
import { BotonAjustes, EntradaTextoAjustes, FilaAjuste, TarjetaAjustes, TextoInformativo } from "../componentes"
import {
  cancelarVinculacion, desvincularSpotify, errorVinculacion, sincronizarVinculacion,
  spotifyVinculado, vincularSpotify, vinculacionEnCurso,
} from "../../../servicios/spotify/vinculacion"
import textos from "../../../textos/ajustes/personalizacion.json" with { type: "json" }

const t = textos.spotify
/** Debe coincidir con `REDIRECT` de `scripts/spotify-auth.sh`: Spotify exige el URI exacto. */
const REDIRECT_URI = "http://127.0.0.1:8888/callback"

export default function TarjetaSpotify() {
  // El usuario pudo vincular o borrar el fichero desde un terminal desde la última vez.
  sincronizarVinculacion()

  const [volviendoAVincular, setVolviendoAVincular] = createState(false)
  const [clientId, setClientId] = createState("")
  const [clientSecret, setClientSecret] = createState("")
  let entradaId: Gtk.Entry | null = null
  let entradaSecreto: Gtk.Entry | null = null

  const camposVisibles = createComputed(
    [spotifyVinculado, volviendoAVincular, vinculacionEnCurso],
    (vinculado, volviendo, enCurso) => !vinculado || volviendo || enCurso,
  )
  const estado = createComputed(
    [spotifyVinculado, vinculacionEnCurso],
    (vinculado, enCurso) => enCurso ? t.estado.esperando : vinculado ? t.estado.vinculada : t.estado.sinVincular,
  )

  /** El secret no debe quedarse en el campo cuando ya no hace falta. */
  const cerrarEdicion = () => {
    entradaId?.set_text("")
    entradaSecreto?.set_text("")
    setVolviendoAVincular(false)
  }

  // Termina un intento sin fallo con la cuenta ya vinculada (o cancelado): se cierran los
  // campos. Si falló se dejan abiertos, con lo escrito, para corregir y reintentar.
  onCleanup(vinculacionEnCurso.subscribe(() => {
    if (!vinculacionEnCurso.get() && spotifyVinculado.get() && errorVinculacion.get() === "") cerrarEdicion()
  }))

  return (
    <TarjetaAjustes
      titulo={textos.seccionesNuevas.funcionesShell.spotify}
      icono="󰓇"
      detalle={<label cssClasses={["sp-field-value"]} hexpand halign={Gtk.Align.END} label={estado} />}
    >
      <box cssClasses={["dev-row"]} spacing={8} halign={Gtk.Align.END}
        visible={createComputed(
          [spotifyVinculado, volviendoAVincular, vinculacionEnCurso],
          (vinculado, volviendo, enCurso) => vinculado && !volviendo && !enCurso,
        )}>
        <BotonAjustes label={t.botones.volver} onClicked={() => setVolviendoAVincular(true)} />
        <BotonAjustes label={t.botones.desvincular} onClicked={desvincularSpotify} />
      </box>

      <box orientation={Gtk.Orientation.VERTICAL} visible={camposVisibles}>
        <box cssClasses={["dev-row"]}>
          <TextoInformativo label={t.instrucciones} halign={Gtk.Align.START} />
        </box>
        <FilaAjuste titulo={t.redirect}>
          <label cssClasses={["sp-field-value"]} selectable label={REDIRECT_URI} />
        </FilaAjuste>
        <FilaAjuste titulo={t.clientId.titulo}>
          <EntradaTextoAjustes placeholderText={t.clientId.placeholder}
            $={(self: Gtk.Entry) => { entradaId = self }}
            sensitive={vinculacionEnCurso((enCurso: boolean) => !enCurso)}
            onChanged={(entrada: Gtk.Entry) => setClientId(entrada.get_text())} />
        </FilaAjuste>
        <FilaAjuste titulo={t.clientSecret.titulo}>
          <EntradaTextoAjustes placeholderText={t.clientSecret.placeholder} visibility={false}
            $={(self: Gtk.Entry) => { entradaSecreto = self }}
            sensitive={vinculacionEnCurso((enCurso: boolean) => !enCurso)}
            onChanged={(entrada: Gtk.Entry) => setClientSecret(entrada.get_text())} />
        </FilaAjuste>
        <box cssClasses={["dev-row"]} spacing={8}>
          <With value={errorVinculacion}>{(mensaje: string) => mensaje
            ? <label cssClasses={["account-notice", "error"]} label={mensaje} halign={Gtk.Align.START} wrap xalign={0} hexpand />
            : <box hexpand />}</With>
          <BotonAjustes variante="principal" label={t.botones.vincular}
            sensitive={createComputed(
              [clientId, clientSecret, vinculacionEnCurso],
              (id, secreto, enCurso) => !enCurso && id.trim() !== "" && secreto.trim() !== "",
            )}
            onClicked={() => vincularSpotify(clientId.get(), clientSecret.get())} />
          <BotonAjustes label={t.botones.cancelar}
            visible={createComputed([vinculacionEnCurso, spotifyVinculado], (enCurso, vinculado) => enCurso || vinculado)}
            onClicked={() => vinculacionEnCurso.get() ? cancelarVinculacion() : cerrarEdicion()} />
        </box>
      </box>
    </TarjetaAjustes>
  )
}
