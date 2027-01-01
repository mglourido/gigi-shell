# eventd: escáner de Descargas

Código: `eventd/src/descargas.rs` (qué se analiza), `motor.rs` (cómo: `clamscan`, tiempos y tandas), `virustotal.rs` (la consulta previa), `clamav.rs`
(opciones y lectura de su salida) y `cola.rs` (cola, forzados, historial y órdenes). Barre el directorio de descargas del usuario (`xdg-user-dir DOWNLOAD`, con
`~/Downloads`/`~/Descargas` de respaldo) con dos trabajos: **avisar de ejecutables nuevos** (`+x`, magia ELF,
`.appimage/.run/.exe/…`) con el botón «Lanzar aislado» (`hypr/scripts/run-untrusted.sh`, abajo), y **pasar
ClamAV a todo lo nuevo** (un virus puede ser un `.com` o un documento). Prefiere `clamscan` (autónomo) a
`clamdscan` (necesita `clamd`). La primera vez siembra en silencio para no inundar.

## Cuándo barre

**inotify es el despertador, no el escáner.** Ante un evento espera ~3 s de calma (tope 30 s) para que extraer un
juego sea *un* barrido. **Solo se barre si hay algo que hacer**: un evento (también `IN_Q_OVERFLOW`) o algo que el
barrido anterior dejó pendiente. `barrer()` devuelve cuándo volver:

| Situación | Vuelve a los |
|---|---|
| Un fichero aún asentándose (`SETTLE`) | 15 s |
| En pausa (solo mira las banderas, no recorre) | 30 s |
| Lote sin analizar (motor roto, mtime en el futuro, escáner apagado, watch negado por `ENOSPC`) | 300 s |
| Nada pendiente | poll bloqueado hasta 1 h (última red) |

Antes barría a ciegas cada 300 s (~80 ms de CPU, 288 veces al día para nada). El debounce (3 s) es más corto que
`SETTLE` (15 s): **una descarga recién cerrada cae siempre en «asentándose»** y no llega otro evento; sin el
reintento a los 15 s esperaría a la red. **Histéresis al salir de una pausa**: no se retoma hasta que lleva 15 s
levantada (`CALMA_PAUSA`), para que salir del juego y volver no arranque un `clamscan` (~13 s solo de cargar
firmas) que la pausa mataría enseguida. **La raíz de Descargas se vigila siempre**, también en pausa: un barrido en
pausa no recorre nada y sin la raíz nadie despertaría el bucle.

## Estado en `${XDG_CACHE_HOME:-$HOME/.cache}/gigishell/`

- **`download-index`**: binario, cabecera `GGDIDX2\n` y 24 B por fichero (XXH64 de la ruta, mtime, tamaño;
  `clave()`). Con la ruta entera el índice ocupaba ~5 MB, la arena del hilo se quedaba en ~15 MB y cada cambio
  reescribía 4 MB. El recorrido calcula la clave sobre un búfer reutilizado y **solo crea la ruta de lo que no
  coincide**. Una colisión solo saltaría un fichero si además coincidieran mtime y tamaño. Se **poda** a lo que
  existe en cada pasada. Guarda `mtime|tamaño` como dos números (`Firma`, 16 B) y los hashes como `u64`; tras cada
  barrido corre `malloc_trim(0)` (solo glibc): el recorrido materializa el árbol y glibc se quedaba esas páginas.
- **`download-hashes`**: un XXH64 por *contenido* ya analizado **y limpio**, persistente; pasados 10 MB se trunca
  a las últimas 100 entradas. XXH64 **en proceso** da byte a byte lo mismo que `xxh64sum` (un test lo compara).
  Un contenido con amenaza **no se sella nunca** (`contenidos_limpios`): sellarlo callaba la misma descarga
  repetida con otro nombre. Si un análisis forzado halla amenaza en algo ya sellado (firmas nuevas, VirusTotal),
  `retirar_sello` lo quita del fichero y de la copia que el escáner tiene en memoria.
- **`download-reintentos.json`**: contadores de reintentos (abajo), escrito solo al cambiar y borrado al vaciarse.
- **Un índice `GGDIDX1` tira también los hashes** (`descartar_sellado_viejo`): es de cuando se sellaba como limpio
  lo que ClamAV se saltaba. Pasa una vez y Descargas se analiza de nuevo.
- **Una caché que no se entiende se borra entera** (`cargar_cache`): otra cabecera, registros cortados, una línea
  de hashes que no sea hex o una entrada ilegible de reintentos. Se regenera, sin migrar formatos viejos. Sin
  índice válido el primer barrido **no siembra avisos** y vuelve a hashear lo que haya, con prioridad idle; lo ya
  presente en `download-hashes` no pasa por `clamscan`.
- **Rutas como bytes, nunca texto**: un nombre no UTF-8 (un `.zip` de Windows extraído sin `-O`) pasado a `String`
  llevaba U+FFFD y dejaba de existir (ni hash, ni aviso, ni ClamAV, en cada barrido). En JSON van en `rutaHex`.

**Regla de dedup**: memo intacto → se salta sin hashear; nuevo o cambiado → se hashea y, si ese contenido ya se
analizó, se salta; si no, se analiza. Se hashea en un hilo de vida corta con `nice 19` + E/S idle, **no en el hilo
del escáner**: la prioridad se hereda y «Lanzar aislado» lanza la app del usuario desde ese hilo.

## Pausas, tope y recursos

Releídos de `security.json` en cada barrido. El hash y ClamAV corren con `nice -n19 ionice -c3`. Se aplaza el
barrido **entero** si una pausa está activa ahora: `dlPauseOnBattery`, `dlPauseInPowerSave` (umbral en
`~/.config/power-save/config.json`) o `dlPauseWhileGaming` (`runtime-state.json` `{gaming}`, [juegos](../juegos/README.md)).
Lo aplazado no marca nada y se recupera al levantarse la pausa. El tope de tamaño es `dlMaxScanGB` (8 GB por
defecto; un 1 guardado sin `dlMaxScanElegido` es el valor de fábrica antiguo, no una elección); lo que lo pasa avisa con el botón «Escanear» (`scan-file.sh`).

**`/sys/class/power_supply/` no lista solo la batería del equipo.** Un ratón inalámbrico aparece ahí (`hidpp_battery_0`)
y reporta `Discharging` siempre: un sobremesa se creería «a batería» y `dlPauseOnBattery` pausaría el escáner
para siempre y sin pista en la UI. La batería del equipo es `scope=System` o **no trae `scope`**; fuera
`scope=Device`, `present=0` y `type != Battery`. Con dos, el umbral de ahorro usa el porcentaje del conjunto
(la misma regla que `hypr/scripts/lib/bateria.sh`).

## VirusTotal antes que ClamAV (`virustotal.rs`)

Con clave en `~/.config/gigishell/virustotal-creds.json` (`{"api_key"}`, chmod 600; se pone en Ajustes > Seguridad >
Antivirus), `motor::analizar` consulta primero el **SHA-256** de cada fichero, tanto en lo automático como en los
forzados. Nunca se sube el fichero. Lo que no resuelva sigue a ClamAV. Sin clave, nada de esto corre.

- **Solo cuenta un veredicto claro.** Amenaza: 3 motores o más. Limpio: ninguno, con 20 motores o más opinando. Con 1 o
  2 (suele ser un falso positivo), desconocido (404) o comprimido con contraseña (los motores no lo abren y todos dicen
  «nada») decide ClamAV.
- **De mayor a menor, y nada de más de 650 MB**: VirusTotal no los admite, así que no puede conocerlos. El cupo gratuito
  es de 4 por minuto y 500 al día. Los de 100 MB o más esperan un hueco; los demás solo usan los libres, porque para
  ellos ClamAV tarda menos que la espera.
- **ZIP de más de 650 MB: se consultan hasta 4 de sus ejecutables** (primero lo que se lanza, luego las `.dll`; de mayor
  a menor), leyéndolos del ZIP sin extraerlos a disco. **Solo pueden condenarlo**: con uno detectado, el ZIP entero es
  una amenaza y ClamAV se ahorra; si salen limpios no se sabe nada del resto y ClamAV lo analiza igual. Van después de
  los ficheros enteros, que sí ahorran un análisis.
- **Un fallo no se ve en el resultado, solo en que analiza ClamAV**: por eso `aviso()` publica el motivo (`clave`, `cupo`,
  `red`) en el JSON en vivo y Ajustes lo enseña. Tras un fallo no se insiste durante 1 h, 5 min o 1 min; otra clave lo
  levanta. Lo que no tuvo veredicto se recuerda 1 h en memoria, o cada reintento gastaría cupo.
- Se consulta **antes** del turno de `clamscan` y de la guarda de RAM, que no necesita. Las pausas sí lo paran: calcular
  el hash lee el fichero entero.
- Cada amenaza guarda `antivirus` (`clamav`/`virustotal`) y, si es de VirusTotal, `detectan`, `motores` y `sha256` (para
  abrir el informe). Una entrada sin `antivirus` es anterior y fue de ClamAV.
- `run-untrusted.sh`, y `scan-file.sh` sin monitor en marcha, usan solo ClamAV.

## `clamscan`: un solo proceso por lote, interrumpible

Cada invocación carga la base entera: ~13 s, **~970 MB de RAM de pico y ~5,4 s de CPU** (ClamAV 1.5.4, fichero de
5 bytes; `--bytecode=no` no cambia nada). Por eso el lote **no se trocea**: un solo `clamscan --file-list` (la lista va a
`$XDG_RUNTIME_DIR`, no a `/tmp` con nombre predecible: con `protected_regular` otro usuario podía impedir escribirla).
Si acaba, se marcan índice y hashes de todo; si se mata, no se marca nada (las líneas `FOUND` ya emitidas sí
avisan). Se saltan las **descargas en curso** (temporales `.part`/`.crdownload`/`.aria2`/`.!qB`… *y su nombre
base*, y lo modificado en los últimos 15 s) y lo movido fuera durante el escaneo.

- **Solo cuenta lo que trae su línea de resultado** (`ruta: OK`, `ruta: Firma FOUND`), acabe como acabe el
  proceso. Darlo todo por limpio con rc 0 fue un agujero real: con la base vacía se sellaron 747 hashes con 0
  firmas y, siendo el memo permanente y por contenido, no se reanalizaron nunca.
- **rc 2 no es «sin firmas»**: un fichero borrado o movido durante el análisis, o ilegible, da el mismo código
  y `clamscan` analiza el resto. El aviso crítico de firmas exige rc 2, **nada** analizado y una línea
  `LibClamAV Error:` de carga de base en stderr (`error_de_firmas`; solo esas, porque los errores de fichero empiezan
  por la ruta y una descarga `database.sql` no debe parecer la base). Sale una vez por proceso, y uno por fichero
  y sesión. Lo demás va al log con la primera línea de stderr.
- **Un «OK» de ClamAV no siempre es limpio.** De fábrica responde `OK` con código 0 a lo que supera sus límites
  (120 s, 10 000 ficheros, 17 niveles, 2 GB) y a los comprimidos con contraseña: un ZIP con 10 500 ficheros o 20
  anidados escondía EICAR. `OPCIONES` (`eventd/src/clamav.rs`, repetidas en `hypr/scripts/lib/clamav.sh`) sube los
  límites de ficheros y niveles y hace que lo diga con `Heuristics.Limits.Exceeded.*` / `Heuristics.Encrypted.*`.
  Esas líneas `FOUND` **no son malware sino «sin analizar»**: van solo a `download-index`, nunca su hash, sin
  reintentos (daría lo mismo) y con aviso sin botón. Si hay además una firma real, ClamAV informa de esa. El tiempo
  lo pone `limite()` (abajo). **El motivo se mira antes que el código**: más de 2 GB da `FOUND` y rc 2.
- **No trocear un archivo por bytes**: el virus se pierde si el corte cae en él o en un ZIP interior.
- **Lo sellado en falso no se reevalúa solo**: tras instalar las firmas hay que borrar **los dos** ficheros
  (`download-index` **y** `download-hashes`: con solo el segundo, el memo salta el fichero antes de hashearlo) y
  relanzar `gigishell-eventd`. Alternativa: el escaneo forzado de Ajustes (`scan-downloads.sh`), que ignora el memo
  pero tampoco lo actualiza.
- **Reintentos con límite** (`dlRetryEnabled`, `dlMaxRetries` 1 por defecto/0 = ninguno, `dlNotifyUnscanned`).
  Un fichero que el motor no analiza **por culpa suya** se reintenta cada 300 s hasta `dlMaxRetries` veces. Agotados
  se marca **solo en `download-index`**, **nunca su hash** (si cambia se reanaliza y ese contenido no queda sellado
  como limpio para otra copia), se libera su contador y, con el aviso activo, sale `descargas.sin-analizar` con
  «Volver a analizar» (`scan-file.sh`: manual, notifica el resultado y no toca índice ni contadores). **No cuentan** un
  lote cortado por una pausa ni un fallo del motor entero: agotar los reintentos por un problema ajeno los dejaría
  marcados sin analizar.
- **Ilegible = fallo sin `clamscan`**: si no se puede abrir para el hash, `clamscan` (mismo usuario) tampoco, así
  que cuenta como intento fallido sin lanzarlo. Si no se pudo crear el hilo del hash, el lote va entero a
  `clamscan`.
- **Enlazar descargas simultáneas** (`dlLinkDownloads`, activo por defecto): si algo aún se está escribiendo (un
  temporal escrito hace <15 s o un fichero que asienta), lo ya listo **espera** para ir en el mismo `clamscan`. No
  sondea: renombrar el temporal despierta por inotify; la revisión de 15 s (`SEGUIMIENTO`) cubre una descarga que
  se para sin terminar, y el tope de 45 s (`ENLACE_TOPE`) evita que una larga retrase lo listo. La decisión va
  **antes** del hash.
- **Un `.zip` lleno de muestras daba una crítica `-t 0` por firma.** Las líneas `FOUND` se encolan y se vuelcan al
  terminar de leer la salida del `clamscan`. Los **archivos grandes sin analizar** siguen el mismo tope que los
  ejecutables nuevos (≤4 individuales con su botón, más → un resumen sin botón: el botón es por fichero).

## Tiempo por fichero y tandas

- **`limite()`: 30 s + 0,6 s por MB + 10 ms por fichero de dentro.** Cuenta lo de dentro: un ZIP de 1 MB con 10 500
  ficheros tarda ~47 s. Lo automático no pasa de 5 min por fichero, con todas sus tandas; lo forzado no tiene tope
  total. No se puede fijar en GB: la velocidad medida va de ~2 a ~26 MB/s según el contenido.
- `--max-scantime` vale para **todo** el proceso, así que lleva el del fichero más lento y a los demás los vigila el
  bucle de `pasada()`: `clamscan` escribe cada resultado al momento y en el orden de la lista. Pasarse, o
  cancelarlo, mata el proceso y **relanza los demás**.
- **ZIP por tandas** (`avTandasZip`): los de más de 1 GB abiertos se extraen de 1 GB en 1 GB en
  `${XDG_CACHE_HOME:-$HOME/.cache}/gigishell/antivirus-tandas` (en disco: `/tmp` suele ser RAM). De una pieza, la RAM de `clamscan` crece con
  el ZIP (1,4 GB con uno de 0,5 GB) y no admite más de 2 GB. Los nombres son números, **nunca la ruta del ZIP**, y se
  cuentan los bytes que salen, no los declarados. Una entrada de más de 2 GB, cifrada o dañada deja el ZIP
  «sin analizar» con cuántas faltan (`parcial`). Tras una pausa se repite solo la tanda a medias (`AVANCES`, en memoria).
- Un archivo suelto de más de 2 GB que no sea ZIP no se puede analizar.

## Cola, forzados e historial (`cola.rs`)

- **Un `clamscan` a la vez** (`TURNO`). Un forzado va antes: mientras trabaja, cuenta como una pausa para lo automático.
- `scan-file.sh` y `scan-downloads.sh` **encolan** con `gigishell-eventd --pedir analizar <ruta>` y solo analizan ellos
  si no hay monitor. Órdenes: `analizar`, `cancelar`, `ignorar-analisis`/`atender-analisis` (ruta),
  `ignorar-amenaza`/`atender-amenaza` (id).
- **`$XDG_RUNTIME_DIR/gigishell-antivirus.json`**: lo que hay en curso y en cola, como mucho una escritura por segundo.
  **`~/.config/gigishell/antivirus.json`**: sin analizar, amenazas, ignorados y velocidades. Lo escribe **solo**
  eventd (lo tiene en memoria: una edición a mano se pierde). Ilegible → se aparta como `.ilegible`, no se borra.
- **Ignorar una amenaza vale para ese contenido** (XXH64): si el fichero cambia, avisa otra vez. Con solo amenazas
  ignoradas el aviso dice «Sin amenazas nuevas», nunca «Sin amenazas».
- **`carpeta`** de una amenaza: la analizada, para avisar al lanzar otra cosa de dentro. En Descargas o `$HOME`, su
  subcarpeta de primer nivel, y ninguna si el fichero está suelto: si no, todo Descargas saldría marcado.
- **`avAhorroForzados`** (activado): los forzados respetan las pausas de abajo. Se relee cada segundo: encenderlo con un
  juego abierto los para en el acto, y apagarlo los retoma sin la histéresis.
- `--simular` no abre el socket ni escribe nada de esto: se lo quitaría al monitor en marcha.

## Aviso al lanzar (`hypr/scripts/amenazas.py`)

`lanzar-anclado.py`, por donde pasan Orion y rofi, pregunta antes de lanzar (Cancelar, por defecto, o Continuar) si el
comando nombra una amenaza de `antivirus.json` sin ignorar ni resolver, o un archivo dentro de su `carpeta`.

- **Dos fallos, dos respuestas opuestas:** sin historial, o ilegible, se lanza; con una amenaza marcada y sin poder
  preguntar (falta rofi, o sale en menos de 0,2 s), **no** se lanza y se notifica.
- Es un diálogo de rofi, no de AGS, para que funcione también con AGS caído. Usa su propio fichero de pid: el rofi
  desde el que se lanza puede seguir cerrándose.
- Mira las rutas del comando, también dentro de `sh -c '…'`, tras un `cd`, en `file://` y en las unidades de Wine.
- **No lo cubre:** lo que se abre sin pasar por ese lanzador (Dolphin, una terminal, los juegos de Steam por su
  identificador, las apps al inicio) ni una copia de la amenaza en otra carpeta sin analizar.
- Los tipos («Troyano») salen de `ags/config/tipos-amenaza.json`, que comparte con Ajustes.

## Juegos y RAM

Lo que retiene ~1 GB es `clamscan`, así que todo va a que no coincida con un juego: (1) la pausa se vuelve a mirar
**justo antes de lanzarlo** (el hash previo de ficheros grandes puede tardar); (2) mientras corre se mira cada
segundo y, si hay pausa, se mata en el acto (lo analizado cuenta, lo demás se retoma tras la histéresis); (3) sale
con **`oom_score_adj` 1000**, primero al que mata el OOM-killer; (4) muerto por señal o no lanzable **no gasta
reintentos**; (5) guarda de RAM: con menos de 1,5 GB de `MemAvailable` no se lanza (`RAM_MINIMA`; se aplaza a la red de
300 s sin gastar reintentos). Con menos de 1,5 GB de RAM **total** el escáner no corre aunque `security.json` lo
active, y Ajustes > Seguridad > Descargas pinta el interruptor apagado y bloqueado con el motivo
(`ramSuficienteAntivirus` en `preferencias.ts`, que lee `MemTotal` una vez). `/proc/meminfo` ilegible → se permite.
Los forzados no llevan la guarda de RAM: los pide el usuario.
**Pausar es matar**: congelado (SIGSTOP) `clamscan` conservaría su GB. Muere también con eventd (`PDEATHSIG`).

## Scripts manuales

- **`hypr/scripts/run-untrusted.sh`**: lanza un fichero con *escanear y luego contener*: ClamAV primero
  (`clamscan`, y `clamdscan` solo si falta, porque toma los límites de `clamd.conf`; un positivo bloquea el
  lanzamiento, un resultado no concluyente avisa pero sigue) y después Firejail (`--whitelist` solo del home, `--noroot --nodbus --net=none`; `--whitelist` solo vacía el directorio raíz de la ruta
  que se le da, así que con el archivo fuera de `$HOME` se añade `--private` o la jaula ve la carpeta personal entera).
  **Del `$XDG_RUNTIME_DIR` solo entran el audio (`pipewire-0`, `pulse`) y un socket Wayland restringido**: con
  el directorio entero se hablaba con el socket de Hyprland (`hyprctl dispatch exec`), y con el socket Wayland de
  la sesión quedaban teclado y puntero virtuales y captura de pantalla; por los dos se salía de la jaula. El
  restringido lo crea `hypr/scripts/jaula-wayland.py` con `security-context-v1`, vive lo que dura el programa y
  **si no se puede crear no se lanza nada** (`aislado.sin-wayland`). `/mnt` y `/run/media` van tapados salvo que
  el archivo lanzado esté dentro. **Límites** (decisión del usuario: que Wine y los juegos sigan funcionando): X11
  va por `/tmp/.X11-unix` sin aislar, así que puede ver y escribir en otras ventanas XWayland, y el audio incluye
  el micrófono. `tests/contratos/wayland-protocolos.test.py` avisa si Hyprland pasa a ofrecer algo privilegiado
  por el socket restringido.
  **No desinfecta**: limita el radio de daño. Requiere `firejail` (y `wine` para `.exe`/`.msi`); sin ellos avisa y
  se niega en vez de ejecutar sin sandbox. Lo invoca el botón de las notificaciones de ejecutable nuevo
  (`notify-send -A`).
- **`hypr/scripts/scan-file.sh`**: análisis a demanda de una ruta (sin tope de tamaño; `clamscan -r` desciende a
  archivos comprimidos) que notifica limpio/infectado/sin analizar del todo/no analizable (veredicto en `lib/clamav.sh`). Lo llaman el botón «Escanear» y el campo
  «Analizar un archivo» de Ajustes > Seguridad. Ambos scripts prefieren `clamscan` y caen entre motores, y
  sugieren `sudo freshclam` si falta la base.
- **`hypr/scripts/scan-downloads.sh`**: escaneo **forzado** (botón de Ajustes): ignora el interruptor maestro, las pausas y el
  tope, resuelve la carpeta y delega en `scan-file.sh` con `nice`/`ionice`.
