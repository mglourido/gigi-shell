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

## 4. Añadir, renombrar o retirar un perfil

El directorio `profiles/` es el catálogo. Añade un fragmento con un nombre como
`laptop-silencioso` y la extensión de la aplicación. Usa minúsculas, cifras,
guiones o guiones bajos, con una letra o cifra al principio. Los selectores
reservan `auto`, `conservar`, `list`, `current` y `status`.

`list` enumera las variantes disponibles y `current` devuelve el nombre exacto
del destino activo si existe dentro del catálogo. Para retirar o renombrar la
variante activa, selecciona otra primero o ejecuta `auto` tras actualizar. El
instalador lo intenta automáticamente cuando desaparece una elección conservada
por defecto. Si se indicó `conservar` expresamente, respeta el estado local.

En Firefox, mantén las mismas claves en cada variante. Si se retira una clave
del catálogo completo, documenta cómo restablecerla en Firefox: puede seguir en
`prefs.js` después de que desaparezca de `user.js`.

## 5. Contrato del selector

`GiGiShell/bin/<aplicacion>-profile.sh [auto|<perfil>|list|current|status]`, con
`set -euo pipefail`, que:

1. Usa las funciones de catálogo de `bin/lib/perfiles.sh` y rechaza nombres
   desconocidos y selectores locales que sean archivos reales.
2. Con `auto`, prefiere `laptop` si hay batería del sistema y `desktop` en caso
   contrario. Usa la otra variante clásica si existe, o la única disponible.
   Si hay varias variantes sin una elección automática, pide un nombre. La
   detección reutiliza `buscar_baterias` de `hypr/scripts/lib/bateria.sh`.
3. Crea el archivo o symlink temporal y lo activa con `mv -Tf`; si un paso
   falla, restaura el estado anterior.
4. Valida la configuración efectiva con la propia aplicación si existe un
   comando fiable, y respalda una configuración personal previa antes de
   sustituirla.
5. Indica si hace falta recargar, reiniciar la aplicación o volver a iniciar
   sesión.
6. En `status`, comprueba el perfil elegido y el destino que la aplicación usa
   realmente, no solo el selector.

## 6. Integrarlo en `install.sh` y `bin/preflight.sh`

- En `install.sh`, pasa el selector a `preguntar_perfil` y `aplicar_perfil` con
  una variable de entorno propia. Se acepta `auto`, `conservar` o un nombre
  del catálogo. Las preguntas ocurren antes del checkout. Una instalación
  nueva muestra las opciones iniciales `laptop` y `desktop`; cualquier nombre
  disponible en la rama se puede solicitar con la variable de entorno.
- En `preflight`, comprueba el selector y su sintaxis, enumera las variantes
  con `list` para validarlas y comprueba también la configuración efectiva
  con `status` o `current` y las comprobaciones propias de la aplicación.
- Para sustituir toda una integración, cambia esas llamadas del instalador,
  la comprobación específica y el selector. Revisa qué archivos locales
  generaba antes de retirarla. En Firefox, conserva los respaldos del
  `user.js` original. Las dependencias y aplicaciones predeterminadas se
  configuran por separado.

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
