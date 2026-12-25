# Detección de juegos

El shell sabe en todo momento si hay un juego abierto y cuál tiene el foco, sin
que tengas que avisarle. Es una pieza pequeña (`ags/servicios/juegos/`, unas 550
líneas) de la que cuelgan varios comportamientos que hacen que el escritorio se
aparte mientras juegas.

## Qué aporta

Con un juego abierto o en foco, el shell:

| Qué cambia | Cuándo |
| --- | --- |
| Muestra en la barra una pastilla con un icono por juego; clic para ir a él, clic derecho para su menú. Orion lo enseña en su franja de inicio. | juego abierto |
| Silencia las notificaciones (No molestar automático). | juego en el escritorio que miras |
| Retiene la luz nocturna hasta que cierres el juego, aunque toque por horario. Si la enciendes a mano, manda tu decisión. | juego abierto |
| Cierra Orion y rofi si se abrieron fuera del juego y el foco pasa a él, para que no se queden encima de la partida. | foco en un juego |
| Detiene la onda de Spotify y usa un tope propio de fps para las animaciones de fondo (Ajustes > Pantalla). | juego en foco |
| Aplaza el mantenimiento: comprobación de actualizaciones, sondeos SMART y de servicios, y el escaneo de Descargas (`clamscan` recarga ~200 MB de firmas cada vez). El trabajo se hace al cerrar el juego, no se pierde. | juego en foco, más 5 min de gracia |

El mantenimiento aplazado es lo que más se nota: evita que un `smartctl`, un
`clamscan` o una sincronización de `pacman` te metan un tirón en plena partida.
Las alertas siguen activas: temperatura, RAM, batería y los seguidores del
monitor de seguridad (journal, archivos críticos) no se congelan, para no abrir
una ventana ciega justo cuando la máquina más trabaja.

**¿Merece la pena?** Sí, como base común: un único detector sirve a todo lo
anterior en vez de que cada módulo adivine por su cuenta, y no cuesta nada
mientras no juegas (ver «Coste»). No es mágico: es una heurística, y puede
fallar (ver «Límites»). Por eso se puede apagar.

Lo que **no** depende del detector: el *tearing* y el VRR «Solo videojuegos»
son ajustes nativos de Hyprland, y el botón «modo gaming» de Ajustes rápidos
(GameMode de Feral, TLP en AC, sin modo ahorro) es un interruptor manual
distinto; son complementarios y no se hablan.

## Ajustes (Ajustes > Juegos)

- **Detectar juegos en marcha** (`escanerJuegos`, activado): interruptor maestro.
  Se aplica en caliente, sin reiniciar. Apagado, desaparecen la pastilla, el
  silencio automático por juego, el aplazamiento de tareas y la pausa de luz
  nocturna por juego (sigue funcionando su lista de apps manual).
- **Congelar tareas de fondo al jugar** (`gamingFreeze`, activado): solo gobierna
  el aplazamiento de mantenimiento. El modo ahorro tiene su propio interruptor
  en Energía y también lo respeta.
- **Pausar la luz nocturna al jugar** (`pausaLuzNocturnaJuegos`) y su lista de
  apps: para lo que el detector no reconoce (un emulador, un juego sin acceso
  directo). Cuentan mientras su ventana esté abierta: no pongas una app que
  tengas abierta todo el día.

## Cómo decide qué es un juego

Se evalúa solo la ventana que aparece o cambia, con eventos de Hyprland. Los
descartes van primero, con datos que ya trae la ventana; solo si siguen en pie
se lee `/proc` y el índice `.desktop`.

1. Descartes: menús emergentes X11 (el desplegable de un juego trae su misma
   clase y contaría como un segundo juego), lanzadores (Steam, Lutris, Heroic…:
   la ventana es el lanzador, no el juego), apps que nunca son juego
   (navegadores, Discord, terminales, editores, reproductores…) e instaladores
   de Wine/Proton (por título y por comando).
2. Señales de clase: `steam_app_<id>`, `gamescope`, `wine`/`proton`, `*.exe`.
3. Ruta del proceso: árboles de Steam, Lutris, Heroic o `/games/`.
4. Categorías del `.desktop`: con `Game` es juego; sin `Game` no lo es.
5. Solo si el escritorio no conoce la aplicación: pantalla completa real.

Las listas casan por nombre, no por subcadena (`st`, el terminal, casaba dentro
de `counter-strike`). `fullscreen` de Astal es un modo (0 nada, 1 maximizada,
2 completa): solo el 2 cuenta, o cualquier ventana maximizada pasaría por juego.

## Coste

Mientras no hay juegos el detector está dormido:

- Escucha `client-added` y `client-removed` de AstalHyprland y, por ventana,
  `notify::title`, `notify::class` y `notify::fullscreen` (algunos juegos publican
  sus datos tarde y el título puede delatar un instalador).
- No hay barrido periódico, ni consultas periódicas a `hyprctl`, ni búsqueda en
  la lista de procesos. El único temporizador es un reintento de 600 ms si una
  ventana nace sin clase.
- Los cambios de foco y de escritorio consultan el mapa de juegos ya reconocidos;
  no reclasifican nada.
- Los menús, lanzadores, apps excluidas e instaladores por título se descartan
  antes de leer `/proc`. Una comprobación aislada con 10 000 evaluaciones de
  Firefox pasó de 10 001 lecturas de `/proc` a 0 (no es una medida del consumo
  global de AGS).

Memoria: dos mapas de estado vivo, sin historial.

| Registro | Contenido |
| --- | --- |
| `registrosClientes` | Una entrada por ventana abierta: referencia al cliente de Astal (que ya posee Astal), IDs de señales y, si existe, ID del reintento. Permite desconectar y cancelar todo al cerrar la ventana o apagar el escáner. |
| `juegos` | Solo las ventanas reconocidas como juego. Permite saber si una ventana lo es sin repetir la detección y conservar el reconocimiento cuando abandona la pantalla completa. |

`clientesJuego` es la lista reactiva que consumen los widgets y apunta a esos
mismos juegos. No se sustituye por un booleano: barra, Orion, Rofi y la
identificación de apps de audio necesitan los datos de la ventana.

El tamaño depende de las ventanas abiertas, no de las que se hayan abierto en la
sesión. La caché de procesos tiene un máximo de 128 entradas y comprueba la fecha
de inicio para no confundir PID reciclados. El índice `.desktop` es compartido con
otros módulos y se construye de forma diferida.

Al apagar `escanerJuegos` se desconectan las señales por ventana, se cancelan los
reintentos, se descarta la evidencia de procesos y se publica lista vacía y foco
`null`. Se conservan las referencias de las ventanas abiertas para reactivar sin
reiniciar. `revisionVentanas` sigue emitiendo, porque el No molestar automático lo
usa también para su lista de apps a pantalla completa, que no depende de los
juegos.

## Límites

- Es una heurística. Una app desconocida a pantalla completa puede tomarse por
  juego; una app que no es juego pero corre con Proton (p. ej. Voicemod) se
  detecta como juego, porque el compositor le da la misma clase y no queda señal
  que los distinga. Un juego que no se reconoce solo puede cubrirse con la lista
  de apps de la luz nocturna; el resto de comportamientos no la usan.
- Sin estado legible, sin PID o con AGS muerto, los scripts responden «no» y el
  trabajo se hace (falla abierto: peor caso, un tirón; nunca escáneres parados
  para siempre).
- La guarda de PID comprueba que el proceso existe, no su encarnación: un PID
  reciclado puede validar un estado antiguo hasta el siguiente arranque de AGS.

## Para desarrolladores

### Dentro de AGS

Consumir el registro reactivo evita leer disco o repetir la detección. Usa
`esClienteJuego()` o el registro, no `esJuego()` sin evidencia.

```ts
import { hayJuegosAbiertos, clienteJuegoEnFoco } from "./servicios/juegos/registro"

const hayJuego = hayJuegosAbiertos.get()
const tieneFoco = clienteJuegoEnFoco.get() !== null
const cancelar = hayJuegosAbiertos.subscribe(() => actualizar())
```

`clientesJuego` da la lista completa y `esClienteRegistradoComoJuego(cliente)`
consulta una ventana. Libera las suscripciones al destruir el widget. Importar
estos valores no inicia el escáner: el arranque sigue aplazado desde `app.ts`.
`isGaming` (en `gamingState.ts`) es un alias de `hayJuegosAbiertos`.

### Scripts Bash

Sourcea la librería una vez y usa sus predicados (sin procesos por consulta):

```bash
source "$HOME/.config/hypr/scripts/lib/gaming-gate.sh"
if hay_juegos_abiertos; then :; fi
```

| Función | Qué significa |
| --- | --- |
| `hay_juegos_abiertos` | Hay una ventana de juego, incluso sin foco. |
| `juego_en_foco` | Hay un juego y tiene el foco ahora. |
| `gaming_active` | Hay un juego con foco o dentro de la gracia de cinco minutos. |
| `escaner_juegos_activo` | AGS está vivo y tiene la detección activada. |
| `gaming_gate_wait` | Espera según `gamingFreeze`, foco/gracia y ahorro; después deja ejecutar el trabajo. |

Los predicados devuelven **0 = sí, 1 = no**, sin imprimir. Consultar no espera ni
aplica `gamingFreeze`: ese ajuste solo gobierna la puerta de mantenimiento.

Desde cualquier programa:

```bash
bash ~/.config/hypr/scripts/estado-juegos.sh [abiertos|foco|reciente|escaner]
```

Imprime `true` o `false` y devuelve 0 o 1; sin argumento consulta `abiertos` y un
argumento incorrecto devuelve 2. Para consultas repetidas en Bash, las funciones
evitan iniciar otro Bash cada vez.

### Publicación y consumidores

`ags/servicios/energia/gamingState.ts` es el **único escritor** de
`${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/runtime-state.json`. No añadas otro:
sobrescribiría las claves del ahorro.

| Clave | Valor |
| --- | --- |
| `gaming` | Hay juegos abiertos. |
| `gameFocused` | Un juego tiene el foco. |
| `lastGameFocus` | Epoch en segundos de la última transición del foco del juego. |
| `gameScanner` | Preferencia `escanerJuegos`. |
| `powerSaveFreeze` | Ahorro activo y reducción de procesos solicitada. |
| `powerSave` | Ahorro activo, sin combinar con ningún interruptor. |
| `pid` | Proceso AGS que publicó el estado. |

Solo publica cuando cambia el contenido y siempre al iniciar AGS; la gracia se
calcula con el epoch, sin temporizador, y sobrevive a una suspensión. Al cerrar
el último juego se publica también `gameFocused:false`.

`eventd/src/sistema.rs` comparte la lectura y la guarda del PID entre su puerta y
`hay_juegos_abiertos()`. **No cambies una consulta por la otra**: Descargas usa
*juego abierto*; SMART, unidades y actualizaciones usan *foco con gracia*. Dejar
un juego aparcado permite el mantenimiento pasados cinco minutos, pero sigue
pausando el escaneo de Descargas si su ajuste (`dlPauseWhileGaming`) está activo.

El lector Bash admite `GAMING_STATE_FILE`, `GAMING_PREFS_FILE` y
`GAMING_FOCUS_GRACE`; Rust fija la gracia en 300 s. Ambos respetan
`XDG_CONFIG_HOME`. La lectura Bash usa expresiones regulares sobre el JSON plano
de AGS, no un parser general.

El detector no está en `eventd`: duplicaría las señales y la evidencia que AGS
necesita para sus widgets. Tampoco hay archivos de estado extra, demonios ni
temporizadores.

### Comprobaciones

```bash
python3 tests/hypr/scripts/updates-monitor.test.py
cd eventd && cargo test --offline
```

Tras cambiar el puente, reinicia AGS; para el daemon, recompila con
`eventd/instalar.sh` y relanza `gigishell-eventd`.
