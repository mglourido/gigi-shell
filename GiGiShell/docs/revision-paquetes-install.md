# Paquetes de `install.sh`: qué hay, qué no y por qué

La lista está en `install_packages()` de `install.sh`, y `bin/preflight.sh` comprueba los ejecutables
que el shell invoca. Este documento no la copia: recoge las decisiones que no se ven en la lista, para
que nadie vuelva a añadir lo retirado ni quite lo que parece redundante. Antes de tocar un paquete,
busca su comando con `rg -n '\bcomando\b' -g '!*.md'`: que no aparezca en la lista del preflight no
significa que nadie lo use.

## Retirados: no se vuelven a añadir

| Paquete | Por qué no hace falta |
|---|---|
| `wget` | Nada lo invoca: las descargas (Spotify, calendario, carátulas, fondos) usan `curl`. |
| `bc` | Los cálculos de `inicializador/init.sh` (brillo y volumen guardados) van con `awk`, que ya está por `gawk`. **Si un script nuevo necesita aritmética decimal, usa `awk`, no `bc`**: si no, falla en silencio en una instalación nueva, porque `bc` no viene en `base`. |
| `npm` | GiGiShell no arranca con él. La limpieza de Ajustes > Almacenamiento borra `~/.npm/_cacache` directamente (`almacenamiento/src/rutas.rs`), sin llamar a `npm`. |

## Declarados a propósito

Comandos que el shell ejecuta directamente y que antes llegaban solo como dependencia de otro paquete:

| Paquete | Comando | Uso |
|---|---|---|
| `v4l-utils` | `v4l2-ctl` | Controles y formatos V4L2 de la cámara. |
| `psmisc` | `fuser` | Detecta qué proceso tiene abierta la cámara. |
| `mpv` | `mpv` | Vista previa de la cámara. `haruna` ya lo arrastraba, pero el shell lo ejecuta, así que lo declara. |

## Parejas que parecen duplicadas

- **`grim`, `slurp` y `hyprshot`:** `hyprshot` hace las capturas por atajo y usa `grim` por debajo; el
  shell no invoca `grim` por su cuenta. `slurp` sí lo invoca `grabar-pantalla.sh` para elegir región.
  Quitarlos exige migrar esos flujos y comprobar captura por monitor, selección y grabación.
- **`curl` y `wget`:** no son equivalentes aquí. `curl` sí se invoca (autenticación e integraciones de
  AGS) y `wget` no.
- **`libcanberra` y `sound-theme-freedesktop`:** el primero es el reproductor que resuelve
  `sound-name`; el segundo, los nombres de sonido del tema. Los cuatro sonidos del repo (`audio/`)
  cubren alarma y temporizador, pero sin el tema se pierde el respaldo para otros nombres.
  Incluir los ficheros propios no sustituye a `libcanberra`.
- **`libpulse` y PipeWire:** el audio principal va por AstalWp y `wpctl`, pero
  `ags/servicios/multimedia/origenCapturas.ts` usa `pactl` para enumerar clientes y clasificar capturas.
  `pipewire-pulse` no hace innecesario el cliente `pactl` (`libpulse`).
- **`imagemagick`:** se usa `magick` para las miniaturas del portapapeles
  (`miniatura-portapapeles.sh`) y para analizar los fondos de bloqueo (`fondo-bloqueo.py`). Sustituirlo
  por GdkPixbuf cambia la cobertura de formatos y las rutas de error.
- **`expac` y `pacman-contrib`:** no se solapan. `expac` acelera el inventario de paquetes;
  `pacman-contrib` aporta `checkupdates` (indicador de actualizaciones) y `paccache` (limpieza de
  caché). Cada uso degrada si falta su herramienta.

## Dependencias que no se recortan

- **`xcur2png` + `hyprcursor`:** dos etapas distintas del generador de cursores
  (`bin/generar-hyprcursor.sh`); `hyprcursor-util --extract` llama a `xcur2png`, y no es una
  dependencia transitiva.
- **`qt6-svg`, `qt6-multimedia-ffmpeg` y `qt6-virtualkeyboard`:** SVG, fondo de vídeo y teclado virtual
  del tema de SDDM. No son tres alternativas para la misma función.
- **`ffmpegthumbs` + `kdegraphics-thumbnailers`:** Dolphin usa generadores distintos por tipo de
  archivo; quitar uno reduce las miniaturas.
- **`procps-ng`, `glib2`, `fontconfig` y `gawk`:** se declaran por comandos concretos
  (`pgrep`/`pkill`, `gsettings`/`gio`, `fc-match`, extensiones GNU de awk), no por una dependencia
  transitiva accidental.
- **`base-devel`:** el shell no lo usa en sesión, pero hace falta para compilar los paquetes de AUR
  (AGS y Astal) cuando `paru` o `yay` los resuelven desde AUR.
