# Modo gestos por cámara (`hypr/scripts/gestos.sh` + `hypr/scripts/gestos/`)

Manejar el escritorio moviendo la mano delante de la webcam. Se enciende y apaga con **SUPER+SHIFT+G** (o
Ajustes > Cámara > Gestos) y **no se autoarranca**: es el único daemon de `hypr/scripts/` que no sale de
`autostart.lua`. Enciende la webcam, quema medio núcleo y la deja ocupada para cualquier otra app: un modo así
se pide a propósito. Detalles del motor, umbrales y trampas: [`motor.md`](motor.md). Los números exactos viven en
`Config` de `gestos/deteccion.py`, que es la fuente de verdad: **si tocas un umbral, actualiza su docstring y
este documento.**

| gesto | acción |
| --- | --- |
| palma abierta desplazándose en horizontal | escritorio anterior / siguiente (`focus{workspace='e±1'}`) |
| pulgar + índice juntos (pellizco) | agarrar la ventana activa y recolocarla, sin sacarla del mosaico |
| **dos** pellizcos rápidos | flotar la ventana, o devolverla al mosaico |
| puño cerrado | pausa corta: no se reconoce nada mientras lo mantengas |
| abrir y cerrar la mano **dos veces** | pausa larga (modo de espera): entra y sale |

## Reparto de ficheros

- `gestos/deteccion.py` — landmarks → intención. **Puro**: no importa mediapipe ni cv2 ni habla con el
  compositor; recibe tuplas `(x, y, z)` normalizadas y un instante monótono.
- `gestos/hypr.py` — puente con Hyprland. `gestos/gestos.py` — cámara, modelo, bucle, estado y apagado limpio.
- `gestos/manos_sinteticas.py` — manos de prueba y `gestos/barrido.py` — barrido de parámetros sobre el motor
  puro (sin cámara ni venv). Viven aquí y no en `tests/` porque esa carpeta es opcional al
  instalar y `barrido.py` no arrancaría sin ella.
- `gestos.sh` — el conmutador; es lo único que tocan el atajo y AGS.

La separación existe porque el motor es lo que hay que **calibrar**, y calibrarlo contra una webcam es
insufrible. Siendo puro se prueba con recorridos sintéticos en milisegundos y con el intérprete del sistema, sin
el venv (sus tests, en `tests/hypr/scripts/gestos/`).

## Herramientas

| herramienta | responde |
| --- | --- |
| `gestos.py --calibrar` | qué geometría tiene TU mano en cada postura (recomienda el corte con sesgo hacia el lado estable; si los rangos se solapan lo dice; no escribe nada: el valor se pone a mano en `Config`) |
| `gestos.py --diagnostico [s]` | qué ve la cámara ahora, **sin tocar el escritorio**, en dos fases: primero **sin manos** (todo lo detectado es falso positivo) y luego con la mano. Reporta frames con dos detecciones, tamaño aparente de la mano (>0,25 del cuadro: demasiado cerca) y la peor racha sin detección contra `gracia_perdida`. Toma el mismo cerrojo que el demonio |
| `barrido.py` | qué hace el MOTOR ante recorridos conocidos (sin cámara). Sus tablas **desmintieron cosas que parecían evidentes** (p. ej. un tiempo muerto más corto no siempre encadena mejor) |

`gestos.py`, para calibrar y diagnosticar, se ejecuta con el python del venv:
`~/.local/share/gigishell/gestos/venv/bin/python ~/.config/hypr/scripts/gestos/gestos.py --calibrar`.

## Ficheros de estado: un dueño cada uno

| fichero | lo escribe | lo lee |
| --- | --- | --- |
| `~/.config/gigishell/gestos.json` | AGS (Ajustes > Cámara > Gestos) | el demonio, **una vez al arrancar** |
| `~/.config/gigishell/gestos-estado.json` | el demonio | AGS (`ags/servicios/gestos/estado.ts`) |

- **La configuración no se aplica en caliente: el demonio se reinicia** (`guardar()` lo hace si estaba
  activo). Recargar en vivo obligaría a vigilar el fichero desde el bucle de inferencia y rehacer la máquina de
  estados a mitad de un gesto; arrancar cuesta ~1 s. Por eso los deslizadores de Ajustes **se posan 700 ms**
  antes de guardar (si no, arrastrar uno apagaría y encendería la cámara sesenta veces por segundo).
  `gestos.json` guarda la versión del formato y los fps elegidos.
- **El estado no se publica por frame**: al otro lado hay un `Gio.FileMonitor` que reparsea el JSON dentro del
  proceso que pinta la barra. Se publica solo cuando cambia algo visible y como mucho cada 200 ms. Conserva ese
  trato al tocar cualquiera de los dos lados.

## Este proceso se ve, y así tiene que ser

Mientras corre tiene `/dev/videoN` abierto: [`camara-monitor.sh`](../camara/README.md) enciende el indicador
rojo de privacidad y avisa «Cámara en uso» diciendo `python`. **No se evita**: ese indicador existe para que
nada mire por la cámara sin que se vea, y no se emite un aviso propio (sería un segundo aviso de lo mismo). En
la barra hay dos iconos, dos hechos: 󰄀 rojo pulsante = algo mira por la cámara (privacidad); 󱄄 violeta fijo =
el escritorio obedece a tus manos (modo), que se **ilumina con una mano en el cuadro** (sin esa
realimentación, «no me hace caso» y «no me ve» son indistinguibles) y cambia de glifo (󱐵) en espera.
El indicador es informativo, no un botón: está dentro de la pastilla que abre Quick Settings. El modo se
activa o desactiva desde Ajustes > Cámara > Gestos o con SUPER+SHIFT+G.

- **Con el modo encendido no hay videollamada**: una UVC no admite dos capturas. Si la cámara ya está
  ocupada al arrancar, el demonio no insiste: dice quién la tiene y sale. **El killswitch manda**: con la
  cámara bloqueada se niega a arrancar con el motivo escrito, en vez de un EACCES genérico. **Y si se bloquea
  con el modo encendido, se apaga**: el `chmod 000` no corta el descriptor abierto, así que el demonio mira los
  bits de modo del nodo cada segundo (cubre el bloqueo desde un TTY) y, además, bloquear desde la interfaz
  lanza `gestos.sh off` (`servicios/camara/bloqueo.ts`). Desbloquear no lo vuelve a encender.

## Instalación

MediaPipe no está en los repos oficiales: `python-mediapipe` (AUR) compila contra `python-tensorflow` y
`python-mediapipe-bin` va atrasado; la rueda de PyPI funciona, pero `pip` al sistema está prohibido (PEP 668).
El paso `gestos` de `install.sh` crea un venv en `~/.local/share/gigishell/gestos/venv` con
`--system-site-packages` (reutiliza `python-numpy` y `python-opencv`; sin eso pip traería su propio OpenCV y
ganaría la copia de pip) y descarga aparte el modelo `hand_landmarker.task` (~8 MB, **no se versiona**: el repo
no tiene ningún otro blob).

**Un venv muere con cada actualización mayor de Python**, aunque su `bin/python` siga siendo ejecutable (enlaza a
`/usr/bin/python3`, que es el nuevo; los paquetes quedan en `lib/python<anterior>`). No es mudo
(`gestos.sh` avisa con el motivo y Ajustes lo enseña); se arregla con `bash install.sh`, que lo rehace porque
`venv_sirve` mira que haya paquetes para la versión del intérprete, no solo que se pueda ejecutar. `bin/preflight.sh
--installed` lo caza comprobando que el intérprete **importe**, no que exista (un venv colgando conserva todos
sus ficheros).

## `flock`, no un fichero de PID

El demonio toma un `flock` sobre `$XDG_RUNTIME_DIR/gigishell-gestos.lock` y escribe dentro su PID; `gestos.sh`
lo **confirma contra `/proc/<pid>/cmdline`**. Un PID a mano queda obsoleto si el proceso muere de golpe y el
siguiente arranque creería que ya hay uno vivo; un `pgrep -f gestos.py` casaría con el editor que tenga el
fichero abierto. `apagar()` **espera** a que el proceso muera: un `off` seguido de `on` encontraría el nodo
todavía ocupado.
