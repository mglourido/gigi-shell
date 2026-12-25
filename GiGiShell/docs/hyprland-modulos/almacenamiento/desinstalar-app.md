# Desinstalar apps desde Orion (`hypr/scripts/desinstalar-app.sh`)

El panel derecho de Orion tiene una acción **Desinstalar** (además de Abrir / Editar config / Fijar en inicio). La
ejecuta `desinstalar-app.sh` con dos verbos de **mismos argumentos**: `detectar` (solo consulta, devuelve JSON) y
`desinstalar` (hace el trabajo). Los dos detectan por su cuenta: `desinstalar` no depende de que alguien llamara
antes a `detectar`.

**Es fail-safe, al revés que casi todo el repo.** Los demás scripts son fail-open (ante la duda, hacen el trabajo);
aquí toda ambigüedad termina en «no se desinstala nada» con el motivo escrito, porque el fallo silencioso sería
borrar software que nadie pidió borrar. Igual en TS: `interpretarSalida` trata como `error` **todo lo que no sea
exactamente `ok` o `cancelado`** (`externo` tiene su camino, abajo).

## Confirmación: una vez, nunca dos

`detectar` devuelve `confirmar` y Orion lo consulta antes de `desinstalar`: con `true` enseña la tarjeta de
`ags/modulos/confirmacion/` (sin botón por defecto: Intro no confirma, Esc cancela). Hace falta porque los métodos que
**no** pasan por pkexec (Flatpak de usuario y el borrado manual **dentro de `$HOME`**) borrarían sin preguntar. `confirmar`
es `false` **solo** si `pkcheck` sin interacción responde rc=2 («hace falta autenticarse») para la acción que se usará
(`org.freedesktop.policykit.exec` para pacman/AUR y para ficheros fuera de `$HOME`;
`org.freedesktop.Flatpak.app-uninstall` para un Flatpak de sistema) o con Steam, que abre su diálogo. Cualquier otra
respuesta (regla que concede sin contraseña, autorización recordada, acción sin registrar, `pkcheck` ausente) pide
confirmación. **Limitación**: un usuario sin privilegios no puede pasar a `pkcheck` los detalles de pkexec (`program`;
da `Only trusted callers … can pass details`), así que una regla que conceda sin contraseña solo para
`/usr/bin/pacman` no se detecta. El resto del JSON de `detectar` es el **diagnóstico** («¿por qué este método?», «¿qué
se llevaría por delante?»).

## pkexec, no `sudo` ni `paru`/`yay`

Sale de un clic en una interfaz gráfica: no hay terminal, así que `sudo` se colgaría en un stdin inexistente. `pkexec`
abre el diálogo ([hyprpolkitagent](../utilidades/polkit.md)) y su acción por defecto es `auth_admin`: pide la contraseña
y **no la recuerda** (correcto para algo irreversible). Los helpers del AUR no sirven de ejecutores (se niegan a correr
como root y por dentro llaman a `sudo`) ni hacen falta: **`pacman -Rns` borra igual un paquete del AUR que uno de los
repos**. Se detectan para etiquetar el paquete como AUR en la UI y **limpiar su clon en la caché**
(`~/.cache/{paru,yay}/clone/<pkg>`), que pacman no conoce.

## Cinco métodos, y el ORDEN de detección evita el peor fallo

Lo que solo **usa** un programa no es ese programa. Una web instalada como app (`--app-id=`) de un Flatpak no se
desinstala (se llevaría el navegador y sus datos), y tampoco un acceso directo que cumpla las tres: nadie posee el
`.desktop`, el `Exec` lleva argumentos y el paquete no trae un `.desktop` con ese nombre (web de Chromium, juego de
Lutris o Wine, `kitty -e htop`). En el borrado manual, un symlink a un fichero de un paquete solo quita el enlace.

Steam y Flatpak van **antes** que pacman: sus `.desktop` viven en `~/.local/share/applications` y no los posee ningún
paquete; al revés caerían en «manual» y se ofrecería borrar el **acceso directo**, dejando el juego de 80 GB y al
usuario convencido de haberlo desinstalado.

1. **Steam** (`steam://rungameid/N` o `-applaunch N`) → `steam steam://uninstall/N`. Steam no tiene desinstalación no
   interactiva: abre su diálogo, por eso el botón dice «Abrir Steam» y se avisa.
2. **Flatpak** (`flatpak run …`) → `flatpak uninstall -y --delete-data`. Escala por polkit si el runtime es de sistema.
3. **pacman** → `pacman -Qoq` **primero sobre el `.desktop`** y solo si no lo posee nadie, sobre el binario (el `Exec`
   puede ser un envoltorio `sh -c`/`env` y resolvería al intérprete). AUR se distingue con `pacman -Qmq`.
4. **Manual** (curl | sh, AppImage, tarball): se listan **solo ficheros concretos, nunca directorios** (un `rm -rf`
   sobre un directorio adivinado sería pérdida de datos): el binario, su destino si es symlink y el `.desktop` solo si
   es del usuario. Root solo si algo cae fuera de `$HOME`.
5. **Desconocido** → no se ofrece nada, con el motivo escrito.

## Desenlace por STDOUT

`ok`/`externo`/`cancelado`/`error` van por **stdout con rc=0**: `execAsync` rechaza con el stderr ante cualquier rc≠0,
y codificarlo ahí hacía indistinguible «el usuario cerró el diálogo» de un fallo. Los rc≠0 quedan para lo que ni se
intentó (uso incorrecto, sin `jq`). Solo un `ok` borra el favorito y tira la caché del catálogo.

- **`externo` (Steam) no puede colapsarse a `ok`**: no se ha desinstalado nada hasta que el usuario confirme en Steam, y
  de eso nunca nos enteramos. Tratarlo como éxito borraba el favorito de un juego quizá aún instalado y hacía
  reaparecer Orion encima del diálogo de Steam.
- **El script es el ÚNICO que notifica el resultado**: pkexec puede tardar lo que tarde el usuario en teclear la
  contraseña y Orion lleva rato cerrado. Excepción: «falta el script», donde AGS notifica.
- **Un rc≠0 de `pacman -Rs --print` NO es un fallo: es la respuesta** (otro paquete depende de este). Su texto sale por
  **stdout** y se recorta a cuatro líneas más un contador (con `glibc` son 68 KB idénticos).
- **`-Rns` arrastra las dependencias que quedan huérfanas** (desinstalar `kitty` se lleva cuatro paquetes): la
  notificación de éxito dice cuántos se quitaron; `detectar` permite mirarlo antes.
- **`CRITICOS` sigue aunque su aviso no tenga dónde pintarse**: pacman solo se niega si algo depende del paquete, pero
  varios que dejan la sesión inutilizable son hojas (`hyprland`, `sddm`, el propio shell). Hoy solo `detectar` devuelve
  `aviso`; si vuelve a haber UI previa, es el dato a pintar en ámbar. **No lo conviertas en bloqueo**: el usuario manda.

## AGS aparta Orion antes de lanzar nada

El diálogo de polkit es una ventana normal y Orion es una layer-shell `OVERLAY` con keymode `ON_DEMAND` (por encima de
todas y peleando por el teclado): el diálogo salía debajo. No basta `hidePanel()`: la salida son ~280 ms de animación
más un par de frames, así que `data/uninstall.ts` **sondea el estado real de la ventana** (`app.get_windows()`, nombre
`orion` y `visible`) en vez de dormir una constante, con techo de ~1 s. **Se aparta, no se cierra**: `hidePanel()` vacía
búsqueda y resultados y devuelve la sección a Inicio, y el usuario no pidió salir. `suspenderPanel()`/`reanudarPanel()`
(`ags/modulos/orion/state.ts`) guardan una foto, cierran sin limpiar y la reponen; las tres reglas (reapertura manual,
cuándo se suelta la ficha del panel derecho, por qué `externo` **descarta** la foto) están en
[`ags/modulos/orion/CLAUDE.md`](../../../ags/modulos/orion/CLAUDE.md).

**eventd no avisa de ello**: pkexec loguea su `COMMAND=`, y como `privEsc` calla todo pkexec autenticado con contraseña
([reglas](../seguridad/eventd-reglas.md)), una desinstalación no genera «Escalada de privilegios».
