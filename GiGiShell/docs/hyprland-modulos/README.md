# Módulos de Hyprland: el porqué de cada uno

Una carpeta por área y un fichero por módulo (o grupo de módulos que comparten causa). Cada documento explica **el porqué, las
decisiones tomadas o descartadas y los fallos silenciosos medidos**, no lo que el código ya dice: los scripts y módulos Lua llevan su
detalle en su propia cabecera, y estos documentos enlazan a ella en vez de copiarla. **Lee el documento del módulo antes de
tocarlo.** Reglas generales del config Lua, antes de tocar un `.lua`: [`hypr/CLAUDE.md`](../../hypr/CLAUDE.md); directorio y orden de
carga: [`../hypr-estructura.md`](../hypr-estructura.md).

| Carpeta | Documentos |
|---|---|
| [`config-lua/`](config-lua/README.md) | Perfil de GPU, JSON de AGS → tablas Lua (dispositivos, pantalla, fecha y hora, idioma), autostart escalonado |
| `energia/` | [Inactividad](energia/inactividad.md) (`idle-action.sh`, Wake up) · [Bloqueo](energia/bloqueo.md) · [Salir de suspensión](energia/salir-suspension.md) · [Hibernación](energia/hibernacion.md) · [Botón de encendido](energia/boton-encendido.md) · [Tapa](energia/tapa.md) · [TLP](energia/tlp.md) · [Brillo](energia/brillo.md) |
| [`juegos/`](juegos/README.md) | Puerta de juego: congelar tareas de fondo al jugar y en modo ahorro |
| [`notificaciones/`](notificaciones/README.md) | `lib/notif.sh` (identidad de los avisos) y `lib/notif-agrupar.sh` (ráfagas) |
| `ventanas/` | [Reparto](ventanas/reparto.md) · [Mover de escritorio](ventanas/mover-escritorio.md) · [Opacidad](ventanas/opacidad.md) · [Tope](ventanas/limite.md) · [Anclaje](ventanas/anclaje.md) · [Steam](ventanas/traer-steam.md) · [Avisos de Steam](ventanas/avisos-steam.md) · [Binds sordos](ventanas/nop-binds.md) · [Escritorio ancla](ventanas/ancla-escritorio.md) · [Vista de escritorios](ventanas/vista-escritorios.md) |
| `inicio/` | [Restaurar estado al iniciar](inicio/restaurar-estado.md) · [Apps al inicio](inicio/apps-inicio.md) · [Escáner de apps](inicio/escaner-apps.md) |
| `monitores/` | [Updates](monitores/updates.md) · [Screencast](monitores/screencast.md) · [WiFi](monitores/wifi.md) · [Recursos](monitores/recursos.md) (batería, temperatura, RAM, disco, Bluetooth) · [Comprobación de arranque](monitores/boot-healthcheck.md) |
| [`camara/`](camara/README.md) | Detector de uso, ajustes V4L2 y killswitch |
| `gestos/` | [Modo gestos](gestos/README.md) · [Motor](gestos/motor.md) |
| [`usb/`](usb/README.md) | `usb-monitor.sh`, apertura, expulsión, reparación y reglas udev |
| [`puntero/`](puntero/README.md) | hyprcursor + XCursor |
| `seguridad/` | [eventd](seguridad/eventd.md) ([reglas](seguridad/eventd-reglas.md) · [archivos](seguridad/eventd-archivos.md) · [Descargas](seguridad/eventd-descargas.md) · [paquetes](seguridad/eventd-paquetes.md)) · [Firmas de ClamAV](seguridad/clamav.md) · [Protección de archivos](seguridad/guardian.md) |
| `almacenamiento/` | [Almacenamiento y limpieza](almacenamiento/README.md) · [Rutas a medida](almacenamiento/rutas-personalizadas.md) · [Autolimpieza](almacenamiento/autolimpieza.md) · [Desinstalar apps](almacenamiento/desinstalar-app.md) |
| `fondos/` | [Franjas horarias y grupos](fondos/README.md) |
| `utilidades/` | [polkit](utilidades/polkit.md) · [Grabar pantalla](utilidades/grabar-pantalla.md) · [Portapapeles y selectores de rofi](utilidades/portapapeles.md) · [Tema KDE](utilidades/tema-kde.md) · [Atajos cortos y `wallpaper.sh`](utilidades/atajos-cortos.md) |

## Convenciones de estos documentos

- Sin historia: lo que el código hace hoy y por qué. Un fallo del pasado solo aparece si explica una decisión que evita una
  regresión.
- Una cifra o constante citada es la del código (`rg -n` el nombre antes de cambiarla); donde dos sitios deben coincidir (bash ↔ TS ↔
  Rust, lista en dos lenguajes) está dicho.
- Los helpers root (`/usr/local/bin/gigishell-*`) **no se symlinkean**: se instalan con `sudo` desde `install.sh`; ver
  [TLP](energia/tlp.md), [ClamAV](seguridad/clamav.md), [almacenamiento](almacenamiento/README.md#tres-niveles-de-privilegio) y
  [brillo](energia/brillo.md).
