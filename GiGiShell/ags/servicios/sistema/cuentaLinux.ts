import Gio from "gi://Gio"
import { rutaConfigSddm } from "./autologin"

// Los nombres de usuario viajan por argv y las contraseñas por stdin, en el orden del guion.
export class AutorizacionCuentaCancelada extends Error {}

export function loginValido(login: string): boolean {
  return /^[a-z_][a-z0-9_-]{0,31}$/.test(login)
}

export async function actualizarCuenta(datos: {
  usuario: string
  nombre: string
  login: string
  contrasena: string
  contrasenaRoot: string
  actualizarAutologin: boolean
}) {
  const { usuario, nombre, login, contrasena, contrasenaRoot, actualizarAutologin } = datos
  const salida = await ejecutarComoAdministrador(
    [usuario, nombre, login, contrasena ? "1" : "0", contrasenaRoot ? "1" : "0",
      actualizarAutologin ? rutaConfigSddm() : ""],
    (contrasena ? `${contrasena}\n` : "") + (contrasenaRoot ? `${contrasenaRoot}\n` : ""),
  )
  return { autologinActualizado: !salida.includes("AUTOLOGIN_NO_ACTUALIZADO") }
}

const GUION_CUENTA = `
set -e
usuario="$1"; nombre="$2"; nuevo_login="$3"; cambiar_pass="$4"; cambiar_root="$5"; sddm_conf="$6"
if [ -n "$nombre" ]; then usermod -c "$nombre" "$usuario"; fi
if [ "$cambiar_pass" = "1" ]; then
  IFS= read -r pass
  printf '%s:%s\\n' "$usuario" "$pass" | chpasswd
fi
if [ "$cambiar_root" = "1" ]; then
  IFS= read -r pass_root
  printf 'root:%s\\n' "$pass_root" | chpasswd
fi
if [ "$nuevo_login" != "$usuario" ]; then
  usermod -l "$nuevo_login" "$usuario"
  # RENOMBRAR EL USUARIO DEJA EL AUTOLOGIN APUNTANDO A UN USUARIO QUE YA NO EXISTE,
  # y SDDM no da ningún error por eso: enseña el saludador y el autologin deja de
  # funcionar sin más. Se arrastra aquí, dentro de la MISMA escalada de privilegios,
  # y solo si la clave sigue teniendo el nombre viejo (si apunta a otro usuario no
  # es nuestra). Solo llega ruta si el autologin estaba encendido (ver autologin.ts).
  if [ -n "$sddm_conf" ] && [ -f "$sddm_conf" ]; then
    tmp="$(mktemp)"
    if [ ! -L "$sddm_conf" ] && awk -v viejo="$usuario" -v nuevo="$nuevo_login" '
         /^[[:space:]]*\\[/ { dentro = ($0 ~ /^[[:space:]]*\\[Autologin\\][[:space:]]*$/); print; next }
         dentro && /^[[:space:]]*User[[:space:]]*=/ {
           val = $0; sub(/^[^=]*=[[:space:]]*/, "", val)
           if (val == viejo) { print "User=" nuevo; next }
         }
         { print }
       ' "$sddm_conf" > "$tmp" && install -m644 "$tmp" "$sddm_conf"; then :; else
      # No se aborta: las contraseñas y el nombre ya están cambiados y fallar aquí
      # no lo deshace. Se avisa por stdout, que la UI sí mira.
      echo AUTOLOGIN_NO_ACTUALIZADO
    fi
    rm -f "$tmp"
  fi
fi
exit 0
`

function ejecutarComoAdministrador(argumentos: string[], entrada: string): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const flags = Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
      // El "bash" repetido es $0: pkexec lo pasa tal cual y sin él el primer valor
      // real se perdería como nombre del programa en vez de llegar como "$1".
      const proceso = Gio.Subprocess.new(["pkexec", "bash", "-c", GUION_CUENTA, "bash", ...argumentos], flags)
      proceso.communicate_utf8_async(entrada, null, (proc, result) => {
        try {
          const [, stdout, stderr] = proc.communicate_utf8_finish(result)
          if (proc.get_successful()) return resolve((stdout ?? "").trim())
          // 126 = el usuario cerró el diálogo o falló la autenticación;
          // 127 = polkit no le autoriza. Ninguno de los dos deja stderr útil.
          const codigo = proc.get_exit_status()
          if (codigo === 126 || codigo === 127) return reject(new AutorizacionCuentaCancelada())
          reject(new Error((stderr ?? "").trim()))
        } catch (error) { reject(error) }
      })
    } catch (error) { reject(error) }
  })
}
