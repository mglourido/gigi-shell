import { Gtk } from "ags/gtk4"
import { With, createState, onCleanup } from "ags"
import Gio from "gi://Gio"
import GLib from "gi://GLib"
import ProfileAvatar from "../ProfileAvatar"
import { withPrivilegedPrompt } from "../../../estado/shell"
import { importarFotoPerfil, refreshAvatar } from "./avatar"
import elegirFotoPerfil from "./elegirFotoPerfil"
import { AjusteInterruptor, BotonAjustes, EntradaTextoAjustes, FilaAjuste, TarjetaAjustes, TextoInformativo } from "../componentes"
import { aplicarAutologin, leerAutologin, rutaConfigSddm } from "../../../servicios/sistema/autologin"
import { actualizarCuenta, AutorizacionCuentaCancelada, loginValido } from "../../../servicios/sistema/cuentaLinux"
import textos from "../../../textos/ajustes/cuenta.json" with { type: "json" }
import { formatearTexto } from "../../../textos/formatear"

type Notice = { kind: "idle" | "working" | "ok" | "error"; text: string }

function limpiarErrorAdministrador(error: unknown): string {
  if (error instanceof AutorizacionCuentaCancelada) return textos.avisos.autorizacionCancelada
  const mensaje = error instanceof Error ? error.message : String(error)
  return mensaje.replace(/^(usermod|chpasswd|pkexec):\s*/i, "").trim() || textos.avisos.operacionFallida
}

export default function SeccionCuenta() {
  const currentUser = GLib.get_user_name() || textos.seccion.usuarioPredeterminado
  const [loginName, setLoginName] = createState(currentUser)
  const [fullName, setFullName] = createState("")
  const [newPassword, setNewPassword] = createState("")
  const [confirmPassword, setConfirmPassword] = createState("")
  const [avatarInput, setAvatarInput] = createState("")
  const [avatarNotice, setAvatarNotice] = createState<Notice>({ kind: "idle", text: "" })
  const [passwordExpanded, setPasswordExpanded] = createState(false)
  const [newRootPassword, setNewRootPassword] = createState("")
  const [confirmRootPassword, setConfirmRootPassword] = createState("")
  const [rootPasswordExpanded, setRootPasswordExpanded] = createState(false)
  const [notice, setNotice] = createState<Notice>({ kind: "idle", text: "" })
  const [hayCambios, setHayCambios] = createState(false)
  let usuarioGuardado = currentUser
  let nombreCompletoGuardado = ""
  const actualizarCambios = () => setHayCambios(
    loginName.get().trim() !== usuarioGuardado
      || (fullName.get().trim() !== "" && fullName.get().trim() !== nombreCompletoGuardado)
      || newPassword.get() !== ""
      || newRootPassword.get() !== "",
  )
  // El autologin no es una preferencia de GiGiShell: se lee de la configuración de
  // SDDM cada vez que se pinta la sección, porque puede haberla cambiado el
  // instalador o un fichero ajeno desde fuera (ver autologin.ts).
  const [autologin, setAutologin] = createState(leerAutologin())
  const [eligiendoFoto, establecerEligiendoFoto] = createState(false)
  const cancelacionFoto = new Gio.Cancellable()
  let seccionViva = true
  onCleanup(() => { seccionViva = false; cancelacionFoto.cancel() })

  // La importación es asíncrona (ver avatar.ts): mientras dura se ignoran el doble
  // clic y el Intro repetido, y si la sección se cierra antes de acabar la foto se
  // guarda igual y la barra se refresca, pero no se toca el estado de la sección.
  let importandoFoto = false
  const applyAvatar = async () => {
    if (importandoFoto) return
    const raw = avatarInput.get().trim()
    if (!raw) return setAvatarNotice({ kind: "error", text: textos.avisos.rutaVacia })
    const path = raw === "~" ? GLib.get_home_dir()
      : raw.startsWith("~/") ? `${GLib.get_home_dir()}/${raw.slice(2)}`
      : raw
    importandoFoto = true
    try {
      if (!GLib.path_is_absolute(path)) throw new Error(textos.avisos.rutaInvalida)
      if (!GLib.file_test(path, GLib.FileTest.IS_REGULAR)) throw new Error(textos.avisos.imagenAusente)
      // No es una copia del original: se recorta cuadrado y se reduce (ver avatar.ts).
      await importarFotoPerfil(path)
      refreshAvatar()
      if (!seccionViva) return
      // Solo si no se ha escrito otra ruta mientras tanto.
      if (avatarInput.get().trim() === raw) setAvatarInput("")
      setAvatarNotice({ kind: "ok", text: textos.avisos.fotoActualizada })
    } catch (error) {
      if (seccionViva) setAvatarNotice({ kind: "error", text: error instanceof Error ? error.message : String(error) })
    } finally {
      importandoFoto = false
    }
  }

  const seleccionarFoto = async () => {
    if (eligiendoFoto.get()) return
    establecerEligiendoFoto(true)
    try {
      const ruta = await elegirFotoPerfil(cancelacionFoto)
      if (ruta && seccionViva) { setAvatarInput(ruta); await applyAvatar() }
    } catch (error) {
      if (seccionViva) setAvatarNotice({ kind: "error", text: String(error) })
    } finally {
      if (seccionViva) establecerEligiendoFoto(false)
    }
  }

  const applyChanges = async () => {
    const nextLogin = loginName.get().trim()
    const realName = fullName.get().trim()
    const password = newPassword.get()
    const rootPassword = newRootPassword.get()
    if (!loginValido(nextLogin)) return setNotice({ kind: "error", text: textos.avisos.usuarioInvalido })
    if (password && password !== confirmPassword.get()) return setNotice({ kind: "error", text: textos.avisos.contrasenasNoCoinciden })
    if (rootPassword && rootPassword !== confirmRootPassword.get()) return setNotice({ kind: "error", text: textos.avisos.contrasenasAdminNoCoinciden })
    if (nextLogin === currentUser && !realName && !password && !rootPassword) return setNotice({ kind: "error", text: textos.avisos.sinCambios })

    setNotice({ kind: "working", text: textos.avisos.aplicando })
    try {
      // withPrivilegedPrompt aparta la ventana de Ajustes mientras polkit pide la
      // contraseña: es una capa OVERLAY y taparía el diálogo, que es un toplevel
      // normal. Mismo envoltorio que fechaHora.ts y printers.ts.
      const estadoAutologin = autologin.get()
      const { autologinActualizado } = await withPrivilegedPrompt(() => actualizarCuenta({
        usuario: currentUser, nombre: realName, login: nextLogin, contrasena: password, contrasenaRoot: rootPassword,
        actualizarAutologin: estadoAutologin.disponible && estadoAutologin.activo,
      }))
      setNewPassword("")
      setConfirmPassword("")
      setNewRootPassword("")
      setConfirmRootPassword("")
      usuarioGuardado = nextLogin
      nombreCompletoGuardado = realName
      setHayCambios(false)
      setAutologin(leerAutologin())
      if (!autologinActualizado) {
        return setNotice({ kind: "error", text: formatearTexto(textos.avisos.autologinDesfasado, { fichero: rutaConfigSddm() }) })
      }
      setNotice({ kind: "ok", text: nextLogin !== currentUser ? textos.avisos.cuentaActualizadaReinicio : textos.avisos.cuentaActualizada })
    } catch (error) {
      setNotice({ kind: "error", text: limpiarErrorAdministrador(error) })
    }
  }

  const alternarAutologin = async () => {
    const estado = autologin.get()
    // Sensitive=false ya lo impide desde la UI; esto cubre la carrera de que el
    // fichero cambie por debajo entre el pintado y el clic.
    if (!estado.disponible) return setNotice({ kind: "error", text: estado.motivo || textos.avisos.operacionFallida })
    const objetivo = !estado.activo
    setNotice({ kind: "working", text: textos.avisos.aplicando })
    try {
      await aplicarAutologin(objetivo)
      setNotice({ kind: "ok", text: objetivo ? textos.avisos.autologinActivado : textos.avisos.autologinDesactivado })
    } catch (error) {
      setNotice({ kind: "error", text: limpiarErrorAdministrador(error) })
    }
    // Se relee SIEMPRE, también tras un fallo: el interruptor tiene que enseñar lo
    // que hay en el fichero, no lo que se pidió. Un pkexec cancelado no cambia nada
    // y dejar el interruptor movido sería enseñar un autologin que no existe.
    setAutologin(leerAutologin())
  }

  const passwordEntry = (placeholder: string, setter: (v: string) => void) => (
    <EntradaTextoAjustes placeholderText={placeholder} visibility={false}
      onChanged={(entry) => { setter(entry.get_text()); actualizarCambios() }} />
  )

  return (
    <box orientation={Gtk.Orientation.VERTICAL} spacing={14} cssClasses={["sp-section", "account-section"]} hexpand>

      <TarjetaAjustes titulo={textos.perfil.titulo} icono="󰀄" cssClasses={["account-card"]}>
        <box cssClasses={["dev-row", "account-profile-summary"]} spacing={14} valign={Gtk.Align.CENTER}>
          <ProfileAvatar
            size={46}
            fallbackLabel={currentUser.slice(0, 2).toUpperCase()}
            fallbackCssClasses={["account-avatar", "fallback"]}
            borderWidth={2}
            borderRgba={[203 / 255, 166 / 255, 247 / 255, 0.45]}
          />
          <box orientation={Gtk.Orientation.VERTICAL} spacing={3} hexpand valign={Gtk.Align.CENTER}>
            <label cssClasses={["account-current-user"]} label={currentUser} halign={Gtk.Align.START} />
            <TextoInformativo label={formatearTexto(textos.perfil.equipo, { nombre: GLib.get_host_name() })} halign={Gtk.Align.START} />
          </box>
        </box>
        <FilaAjuste titulo={textos.perfil.foto.titulo} informacion={textos.perfil.foto.descripcion}
          cssClasses={["account-row"]} maxCaracteresInformacion={38}>
          <box cssClasses={["account-controls"]} orientation={Gtk.Orientation.VERTICAL} spacing={6} hexpand={false}>
            <box spacing={8} valign={Gtk.Align.CENTER}>
              <EntradaTextoAjustes cssClasses={["account-entry-compact"]} placeholderText={textos.perfil.foto.placeholder}
                onChanged={(entry) => {
                  setAvatarInput(entry.get_text())
                  setAvatarNotice({ kind: "idle", text: "" })
                }}
                onActivate={applyAvatar} />
              <BotonAjustes label={textos.perfil.foto.boton} onClicked={applyAvatar} />
              <BotonAjustes label="…" tooltipText={textos.perfil.foto.elegir}
                sensitive={eligiendoFoto((ocupado) => !ocupado)} onClicked={seleccionarFoto} />
            </box>
            <With value={avatarNotice}>{(state: Notice) => state.text
              ? <label cssClasses={["account-notice", state.kind]} label={formatearTexto(textos.avisos.formato, { mensaje: state.text })} halign={Gtk.Align.START} wrap xalign={0} hexpand />
              : <box />}</With>
          </box>
        </FilaAjuste>
      </TarjetaAjustes>

      <TarjetaAjustes titulo={textos.datosPersonales.titulo} icono="󰓝" cssClasses={["account-card"]}>
        <FilaAjuste titulo={textos.datosPersonales.usuario.titulo} informacion={textos.datosPersonales.usuario.descripcion}
          cssClasses={["account-row"]} maxCaracteresInformacion={52}>
          <box cssClasses={["account-controls"]}>
            <EntradaTextoAjustes cssClasses={["account-entry-compact"]} text={currentUser}
              onChanged={(entry) => { setLoginName(entry.get_text()); actualizarCambios() }} />
          </box>
        </FilaAjuste>
        <FilaAjuste titulo={textos.datosPersonales.nombreCompleto.titulo} informacion={textos.datosPersonales.nombreCompleto.descripcion}
          cssClasses={["account-row"]} maxCaracteresInformacion={52}>
          <box cssClasses={["account-controls"]}>
            <EntradaTextoAjustes cssClasses={["account-entry-compact"]} placeholderText={textos.datosPersonales.nombreCompleto.placeholder}
              onChanged={(entry) => { setFullName(entry.get_text()); actualizarCambios() }} />
          </box>
        </FilaAjuste>
      </TarjetaAjustes>

      <TarjetaAjustes titulo={textos.seguridad.titulo} icono="󰌾" cssClasses={["account-card"]}>
        <FilaAjuste titulo={textos.seguridad.contrasena.titulo} informacion={textos.seguridad.contrasena.descripcion}
          cssClasses={["account-row"]} maxCaracteresInformacion={52}>
          <BotonAjustes
            activo={passwordExpanded}
            onClicked={() => {
              const open = !passwordExpanded.get()
              setPasswordExpanded(open)
              if (!open) {
                setNewPassword("")
                setConfirmPassword("")
                actualizarCambios()
              }
            }}
            label={passwordExpanded((open: boolean) => open ? textos.seguridad.contrasena.ocultar : textos.seguridad.contrasena.mostrar)}
          />
        </FilaAjuste>
        <box visible={passwordExpanded} cssClasses={["account-password-fields"]} orientation={Gtk.Orientation.VERTICAL}>
          <FilaAjuste titulo={textos.seguridad.nuevaContrasena.titulo} informacion={textos.seguridad.nuevaContrasena.descripcion}
            cssClasses={["account-row"]} maxCaracteresInformacion={52}>
            <box cssClasses={["account-controls"]}>{passwordEntry(textos.seguridad.nuevaContrasena.placeholder, setNewPassword)}</box>
          </FilaAjuste>
          <FilaAjuste titulo={textos.seguridad.confirmarContrasena.titulo} cssClasses={["account-row"]}>
            <box cssClasses={["account-controls"]}>{passwordEntry(textos.seguridad.confirmarContrasena.placeholder, setConfirmPassword)}</box>
          </FilaAjuste>
        </box>

        <FilaAjuste titulo={textos.seguridad.contrasenaAdmin.titulo} informacion={textos.seguridad.contrasenaAdmin.descripcion}
          cssClasses={["account-row"]} maxCaracteresInformacion={52}>
          <BotonAjustes
            activo={rootPasswordExpanded}
            onClicked={() => {
              const open = !rootPasswordExpanded.get()
              setRootPasswordExpanded(open)
              if (!open) {
                setNewRootPassword("")
                setConfirmRootPassword("")
                actualizarCambios()
              }
            }}
            label={rootPasswordExpanded((open: boolean) => open ? textos.seguridad.contrasenaAdmin.ocultar : textos.seguridad.contrasenaAdmin.mostrar)}
          />
        </FilaAjuste>
        <box visible={rootPasswordExpanded} cssClasses={["account-password-fields"]} orientation={Gtk.Orientation.VERTICAL}>
          <FilaAjuste titulo={textos.seguridad.nuevaContrasenaAdmin.titulo} informacion={textos.seguridad.nuevaContrasenaAdmin.descripcion}
            cssClasses={["account-row"]} maxCaracteresInformacion={52}>
            <box cssClasses={["account-controls"]}>{passwordEntry(textos.seguridad.nuevaContrasenaAdmin.placeholder, setNewRootPassword)}</box>
          </FilaAjuste>
          <FilaAjuste titulo={textos.seguridad.confirmarContrasenaAdmin.titulo} cssClasses={["account-row"]}>
            <box cssClasses={["account-controls"]}>{passwordEntry(textos.seguridad.confirmarContrasenaAdmin.placeholder, setConfirmRootPassword)}</box>
          </FilaAjuste>
        </box>
      </TarjetaAjustes>

      <TarjetaAjustes titulo={textos.inicioSesion.titulo} icono="󰍃" cssClasses={["account-card"]}>
        <AjusteInterruptor
          titulo={textos.inicioSesion.autologin.titulo}
          informacion={autologin((estado) => estado.motivo
            || formatearTexto(textos.inicioSesion.autologin.descripcion, { usuario: estado.usuario }))}
          activo={autologin((estado) => estado.activo)}
          sensible={autologin((estado) => estado.disponible)}
          alAlternar={alternarAutologin}
          maxCaracteresInformacion={72}
          expandirInformacion
        />
      </TarjetaAjustes>

      <box cssClasses={["account-actions"]} spacing={12} valign={Gtk.Align.CENTER}>
        <With value={notice}>{(state: Notice) => state.text
          ? <label cssClasses={["account-notice", state.kind]} label={formatearTexto(textos.avisos.formato, { mensaje: state.text })} halign={Gtk.Align.START} wrap xalign={0} hexpand />
          : <box hexpand />}</With>
        <BotonAjustes variante="principal" cssClasses={["account-save-pending"]}
          sensitive={hayCambios} label={textos.acciones.guardar} onClicked={applyChanges} />
      </box>
    </box>
  )
}
