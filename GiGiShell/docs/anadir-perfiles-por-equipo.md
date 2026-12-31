# Añadir perfiles `laptop` y `desktop` a otra aplicación

Patrón de Kitty y Firefox para una aplicación cuya configuración deba variar
según el equipo: una sola rama de dotfiles, y la elección de cada máquina como
estado local que no se versiona. Implementaciones de referencia:
[Kitty](kitty-profiles.md) (inclusión nativa) y [Firefox](firefox-profiles.md)
(archivo compuesto y ruta dinámica).

## 1. Clasificar cada ajuste

- **Común:** tema, fuente, atajos, privacidad, seguridad.
- **Laptop:** límites de memoria, menos procesos, menos historial, menos
  precarga y actividad en segundo plano.
- **Desktop:** menor latencia, cachés algo mayores, precarga que dé respuesta
  sin desperdiciar recursos; dimensionada según la RAM y CPU reales, no «sin
  límites».
- **Local (no se versiona):** rutas de dispositivos, nombres de monitores,
  identificadores de perfil, credenciales, estado generado.

Antes de escribir un perfil, comprueba qué opciones existen en la versión
instalada y sus valores predeterminados. `laptop` y `desktop` deben fijar las
mismas opciones, para que cambiar de uno a otro revierta todo.

## 2. Cómo consume la configuración la aplicación

**Con `include` (Kitty):** el selector solo enlaza el fragmento variable y la
aplicación compone la configuración.

```text
~/.config/aplicacion/
├── config.conf          # incluye base.conf y active-profile.conf (globinclude)
├── base.conf
├── profiles/{laptop,desktop}.conf
└── active-profile.conf -> profiles/desktop.conf
```

**Con un único archivo (Firefox):** el selector genera `config.conf` =
base + perfil, de forma atómica. Si la ruta final lleva un identificador
aleatorio, la descubre desde los metadatos oficiales de la aplicación y enlaza
allí el archivo generado; ese nombre nunca se versiona.

```text
~/.config/aplicacion/
├── base.conf
├── profiles/{laptop,desktop}.conf
├── active-profile.conf -> profiles/desktop.conf
└── config.conf          # generado
```

## 3. Qué se versiona

- Versionados: `.config/aplicacion/base.conf`, `profiles/{laptop,desktop}.conf`,
  `GiGiShell/bin/aplicacion-profile.sh` (`0755`) y
  `GiGiShell/docs/aplicacion-profiles.md`. Los declarativos, `0644`.
- Ignorados en `GiGiShell/gitignore-home`: `active-profile.*` y, si se genera,
  el archivo compuesto. Si `config.conf` es una fuente real, no se ignora.
- Nunca: secretos, cachés, historial, identificadores aleatorios.
- `bin/link.sh` no gestiona estas apps: el checkout del repo bare coloca los
  archivos y el selector crea el resto.

## 4. Contrato del selector

`GiGiShell/bin/<aplicacion>-profile.sh [auto|laptop|desktop|status]`, con
`set -euo pipefail`, que:

1. Valida la base y ambos perfiles antes de modificar nada, y rechaza valores
   desconocidos y archivos locales que no sean symlinks.
2. Con `auto`, usa `laptop` solo si hay una batería del sistema. Sourcea
   `hypr/scripts/lib/bateria.sh` y llama a `buscar_baterias`, como
   `kitty-profile.sh`: descarta la pila de ratones y mandos y las bahías vacías;
   mirar solo `/sys/class/power_supply/*` no basta.
3. Crea el archivo o symlink temporal y lo activa con `mv -Tf`; si un paso
   falla, restaura el estado anterior.
4. Valida la configuración efectiva con la propia aplicación si existe un
   comando fiable, y respalda una configuración personal previa antes de
   sustituirla.
5. Indica si hace falta recargar, reiniciar la aplicación o volver a iniciar
   sesión.
6. En `status`, comprueba el perfil elegido y el destino que la aplicación usa
   realmente, no solo el selector.

## 5. Integrarlo en `install.sh`

Copia el bloque de Kitty/Firefox con una variable propia (`APP_PROFILE`; no
reutilices `KITTY_PROFILE`):

- Valores válidos: `auto`, `laptop`, `desktop` y `conservar`; cualquier otro
  falla con `die`. `conservar` deja intacto el perfil local ya activo.
- Si la variable no viene del entorno, `elegir_perfil` decide: en una
  reinstalación (el selector ya existe, leído con `perfil_actual`) conserva el
  perfil, o lo pregunta si hay terminal; en una instalación nueva usa `auto`.
  Para ello guarda antes si la variable fue explícita (`APP_PROFILE_EXPLICITO`).
- Después del checkout, y de `bin/link.sh` si la ruta depende de sus symlinks,
  ejecuta el selector. Un fallo es un `warn` con el comando para reintentar, no
  aborta la instalación por un ajuste de rendimiento.
- Añade el paquete a las dependencias y menciona la variable en la cabecera
  de ayuda, en el resumen final y en la tabla de variables de
  [SETUP.md](SETUP.md).

## 6. Ampliar `bin/preflight.sh`

- Selector presente, ejecutable y con sintaxis válida (`bash -n`); añadirlo a
  su lista `required`, pero nunca un test, que son opcionales al instalar.
- Base y ambos perfiles presentes, con valores representativos de cada uno.
  Valida siempre los dos: un error en `laptop` debe verse aunque la máquina use
  `desktop`.
- Sin opciones inseguras ni específicas de una GPU en la base portable.
- Selector local válido, destino efectivo correcto y, en `--installed`, la
  aplicación instalada.

## 7. Documentar

`GiGiShell/docs/<aplicacion>-profiles.md` con: árbol de archivos y qué se
versiona; cómo encuentra la aplicación su configuración; comandos de cambio y
consulta; tabla de diferencias y el porqué de cada una; cómo recargar; cómo
diagnosticar desde la propia aplicación; limitaciones. Enlázalo desde esta guía,
`docs/caracteristicas.md` y `docs/SETUP.md`.

## 8. Pruebas

```sh
bash -n GiGiShell/bin/app-profile.sh GiGiShell/install.sh GiGiShell/bin/preflight.sh
GiGiShell/bin/app-profile.sh laptop && GiGiShell/bin/app-profile.sh status
GiGiShell/bin/app-profile.sh desktop && GiGiShell/bin/app-profile.sh status
GiGiShell/bin/preflight.sh --installed
```

Además, con un `HOME` temporal y solo los archivos del índice de Git (no los
sin seguimiento de esta máquina): instalación sin configuración previa, cambio
en ambos sentidos, `auto`, respaldo de un archivo previo, permisos `0644/0755` y
rechazo de un perfil inválido. Antes de subir, comprueba que los archivos
nuevos están añadidos al repo bare (`gigishell add`) y que no se versiona nada
de los «ignorados» del punto 3.
