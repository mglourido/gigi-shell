# Puntero: hyprcursor y XCursor son dos mitades (`bin/generar-hyprcursor.sh`)

**XCursor no se puede retirar** y plantearlo como «migrar a hyprcursor» lleva a la conclusión equivocada:
hyprcursor cubre **solo el cursor que dibuja el compositor**. XWayland no lo soporta (Xcursor y punto) y GTK/Qt
dibujan el suyo desde `XCURSOR_THEME`. Un tema aquí es **un directorio con las dos mitades**: `cursors/` (PNG
por tamaño, XCursor) y `hyprcursors/*.hlc` + `manifest.hl` (hyprcursor). Así **un solo nombre** vale para las
dos variables, que es lo que emiten `gigishell/dispositivos.lua` y AGS (la forma que ya traen los temas con
soporte de fábrica, como Bibata-Modern-Ice).

## Hay que fijar el tema, no «activar hyprcursor»

Sin `XCURSOR_THEME`/`HYPRCURSOR_THEME`, Hyprland cae a gsettings (`cursor-theme = 'default'`), un nombre que
libhyprcursor **no sabe resolver**: casa temas por **nombre de directorio** con `manifest.hl`, no lee
`index.theme` ni sigue `Inherits`. Y ante un nombre que no encuentra **no falla**: coge **el primer tema con
`manifest.hl` que se cruce**, ignorando el pedido (medido: `getFullPathForThemeName: failed, trying without
name of Adwaita` → `Found theme Adwaita at …/Bibata-Modern-Ice`). `valid=false` solo si no hay ningún tema
hyprcursor en el sistema. El puntero lo decidía el orden de lectura del directorio, y bastaba instalar otro
tema para cambiarlo. Por eso `temaCursor` **fija cuál**.

## Ajuste

`temaCursor` en `~/.config/gigishell/devices.json` (Ajustes > Dispositivos > Puntero).

- **Vacío = no se emite ningún `hl.env`** y manda el tema de la sesión (mismo criterio que el `locale` de
  `env.lua`: un nombre de fábrica cambiaría el puntero de una máquina que no lo ha tocado y quizá nombraría un
  tema inexistente).
- El desplegable **solo lista temas con `manifest.hl`**: elegir uno sin él dejaría al compositor dibujando otro
  en silencio.
- El nombre se valida contra `^[A-Za-z0-9._+-]+$` **en origen** (`normalize()`), porque acaba en `hyprctl
  setcursor` y en un literal Lua de `hl.env()`. **No** se comprueba que exista, para que un `devices.json`
  traído de otra máquina conserve la elección.
- **`hl.env` solo alcanza a lo que Hyprland lance después**: las apps abiertas cambian al reiniciarse;
  `setcursor` afecta al compositor al instante. AGS escribe además `cursor-theme` en GSettings: Hyprland lo lee
  al arrancar con `cursor:sync_gsettings_theme` y, desincronizado, revive el tema viejo en el siguiente login.

## El generador (`bin/generar-hyprcursor.sh`)

Le añade la mitad hyprcursor a un tema XCursor (`--list` enseña los instalados y su estado; `--ruta <tema>`
imprime su directorio o sale 1: `install.sh` pregunta «¿está instalado?» sin reimplementar la precedencia de
XCursor, que solo vive aquí). Sale **siempre** a `~/.local/share/icons`, nunca a `/usr/share/icons` (ficheros de
paquete que pacman no rastrearía). Es idempotente (`--force` rehace).

- **No inventa resolución**: un tema XCursor son PNG por tamaño, así que el `.hlc` generado lleva esos mismos
  PNG con `resize_algorithm = none`. El salto de calidad de hyprcursor (SVG nítido a cualquier tamaño y
  escala) solo lo dan los temas autorados en SVG (Bibata-Modern-Ice: 328 KB de SVG frente a 28 MB de XCursor).
  Sobre un tema de paquete da **paridad, no nitidez**.
- **El guardián de idempotencia mira el origen además del destino**: con Bibata instalado por paquete en
  `/usr/share/icons` (trae su `manifest.hl`), el destino en `~/.local/share/icons` está vacío; sin mirar el
  origen se repaquetaría su SVG a PNG sin `--force`, y esa copia peor **tapa a la buena** (más precedencia),
  sin error y con un `Listo: … 47 formas` que parece éxito.
- **`xcur2png` es obligatorio**: `hyprcursor-util --extract` no lee los XCursor él mismo y aborta con
  `missing dependency: -x requires xcur2png`; el paquete `hyprcursor` no lo arrastra (ni como `optdepend`). Se
  declara en tres sitios porque el diagnóstico tiene que llegar antes que el síntoma: el paso de paquetes de
  `install.sh`, el propio generador (comprueba antes de extraer y dice que no es problema del tema) y
  `bin/preflight.sh` (junto a `hyprcursor-util`). Sin él, cualquier tema falla igual: probar otro no arregla
  nada.

## Integración con `install.sh` (paso 10)

Prepara el terreno sobre `$CURSOR_THEME` (por defecto `Bibata-Modern-Ice`) y **no elige el tema**: añadir la
mitad hyprcursor a un tema no le cambia el puntero a nadie, cambiárselo a quien no lo pidió sí.

- `bibata-cursor-theme` entra siempre en la lista de paquetes (el instalador exige yay o paru, que lo resuelven
  desde repo o AUR); un `pacman -Si` no vería AUR.
- **Un tema por defecto ausente no es un fallo**: se cae al primer instalado (`breeze_cursors`, `Adwaita`, o
  el primero que liste el generador). Uno pedido **explícitamente** (`CURSOR_THEME=` en el entorno) sí avisa:
  esa distinción es `CURSOR_THEME_EXPLICITO`, que hay que calcular **antes** de aplicar el valor por defecto o
  siempre sale «explícito».
- El aviso incluye el **stderr real del generador** (si no, el motivo se lo lleva el scroll de pacman y el
  resumen dice que algo falló sin decir por qué).
