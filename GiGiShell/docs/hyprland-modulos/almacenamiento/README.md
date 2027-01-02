# Almacenamiento y limpieza (`almacenamiento/` + `system/limpieza/`)

Ajustes > **Almacenamiento** (qué ocupa el disco, catálogo de apps por tamaño) y **Liberar espacio** (limpiezas
manuales y [autolimpieza](autolimpieza.md)). Cinco piezas, separadas a propósito:

| Pieza | Qué hace | Privilegio |
|---|---|---|
| `gigishell-almacenamiento analizar` | mide y emite JSON. **No borra nada.** | usuario (+ `sudo -n` solo para contar instantáneas) |
| `gigishell-almacenamiento limpiar` | ejecuta una o varias acciones y emite JSON con lo liberado | mezcla, ver abajo |
| [`limpieza-arranque.sh`](autolimpieza.md) | comprobación de un disparo al iniciar sesión: decide si toca | ninguno propio |
| `system/limpieza/gigishell-limpieza.sh` | la parte de root, root-owned + sudoers NOPASSWD | root |
| `almacenamiento/src/rutas.rs` | **la lista única de qué borra cada acción**; la usan analizador y limpiador | — |

El binario (`~/.local/bin`) lo llaman AGS (`servicios/disco/`) y `limpieza-arranque.sh`. Guía de código:
[`almacenamiento/CLAUDE.md`](../../../almacenamiento/CLAUDE.md). La desinstalación de apps **no** está aquí: la hace
[`desinstalar-app.sh`](desinstalar-app.md) desde Orion (repos, AUR, Flatpak, Steam, manual), con su propia lógica
fail-safe; duplicarla en Ajustes daría dos criterios para la misma operación irreversible.

## Un planificador, no dos programas

Si análisis y limpieza son dos programas con dos ideas de lo que hace cada acción, las cifras no corresponden a lo
que pasa. Síntomas que lo motivaron: la autolimpieza tardaba cinco minutos exactos por `cacheAur` (`yay -Sc` lanza
antes `sudo pacman -Sc`, AGS hereda la TTY de la sesión y sudo esperaba una contraseña invisible hasta su
`passwd_timeout`; al fallar, yay abortaba sin limpiar el AUR); «4,3 GB de caché del AUR» prometía la carpeta
**entera** y el borrado hacía otra cosa (la cifra nunca bajaba); y «se liberan 24 GB» liberaba 13 (tamaños
aparentes, compresión btrfs, ficheros dispersos y huérfanos que siguen en la instantánea de snap-pac).

**`plan::planificar(acción)` es la única función que decide qué se borra, y la llaman las dos mitades.** Para lo
que borra el propio binario, `liberable` es la suma de los objetivos del plan y limpiar es borrar *esos* objetivos.
Rust da pruebas al filtro de rutas que decide un `rm -rf` (`cargo test`, que `instalar.sh` exige) y mide con un solo
programa en vez de un enjambre de `du`/`find`/`jq` (el análisis pasó de 1,1 s a 0,33 s: las categorías van en
paralelo). Decisiones por acción:

### Mapa del código

- [`main.rs`](../../../almacenamiento/src/main.rs) despacha el CLI. [`analizar.rs`](../../../almacenamiento/src/analizar.rs)
  construye el JSON de solo lectura y [`limpiar.rs`](../../../almacenamiento/src/limpiar.rs) ejecuta las acciones.
- Ambos caminos comparten [`plan.rs`](../../../almacenamiento/src/plan.rs), que obtiene objetivos seguros de
  [`rutas.rs`](../../../almacenamiento/src/rutas.rs). [`pacman.rs`](../../../almacenamiento/src/pacman.rs) aporta
  el inventario de paquetes.
- [`medir.rs`](../../../almacenamiento/src/medir.rs) mide objetivos; [`disco.rs`](../../../almacenamiento/src/disco.rs)
  calcula espacio recuperado; [`en_uso.rs`](../../../almacenamiento/src/en_uso.rs) evita limpiar datos activos.
  Las operaciones root cruzan desde `limpiar.rs` al helper `system/limpieza/gigishell-limpieza.sh`.

- **AUR, sin yay.** Por clon de `~/.cache/yay/<pkgbase>` (o `~/.cache/paru/clone/`): pkgbase no instalado → fuera
  entero; instalado → se conserva `.git`, lo versionado (`git ls-files`) y el `.pkg.tar*` **de la versión
  instalada**, y se borra el resto (versiones viejas, tarballs, `src/`, `pkg/`).
- **Caché de pacman, sin `paccache`**: se conserva EXACTAMENTE la versión instalada de cada paquete (nombre,
  versión **y arquitectura**, de `/var/lib/pacman/local/*/desc`) y se borra todo lo demás con sus `.sig`. `paccache`
  agrupa por nombre+arquitectura y CachyOS sirve el mismo paquete como `x86_64` o `x86_64_v3` según el repo: para él
  eran dos paquetes con una versión cada uno y no limpiaba nada. La regla está **dos veces** (`pacman::sobrantes_cache`
  para la estimación y el verbo `paccache` del helper para el borrado) y deben coincidir fichero a fichero. Si una
  base local ilegible dejara vacía la lista de instalados, las dos se niegan. Con pacman en marcha (`db.lck`) el
  helper no toca nada. Además borra las `download-XXXXXX` abandonadas (solo con pacman parado y de más de 1 h; sin
  root no se pueden medir, la fila lo dice en su `nota`).
- **Bloques asignados, no tamaño aparente**, cada inodo una vez (el helper mide igual: `du --block-size=1`).
  En btrfs con `compress=zstd` `st_blocks` informa del tamaño SIN comprimir.
- **Dos cifras al limpiar**: `liberado` (lo borrado) y `recuperado` (lo que creció el disponible por `statvfs`
  tras `syncfs`; en btrfs el espacio no es libre hasta confirmar la transacción). Solo la segunda incluye
  compresión e instantáneas; la UI y el aviso la enseñan **solo si es claramente menor** (<90 %), porque con otros
  procesos escribiendo puede salir mayor y es ruido. El análisis publica `compresion: true`.
- **Instantáneas**: lo que se borraría dentro de un subvolumen que snapper fotografía (`/etc/snapper/configs/*` →
  `SUBVOLUME`, comparando `st_dev`) sale con `liberable: 0` y una `nota`. Hoy afecta a huérfanos (`/usr`).
- **Journal**: se simula `journalctl --vacuum-size` (borra archivados del más antiguo, **nunca el activo**) en vez
  de restar «tamaño − retención».
- **Papelera con días**: antigüedad = `DeletionDate` del `.trashinfo` (con `find -mtime` una foto antigua tirada
  ayer se vaciaba, porque mover a la papelera conserva el `mtime`). **Descargas con días**: la más reciente de
  `mtime` y `ctime` (hay navegadores que ponen la fecha del servidor como `mtime`).
- **`cacheDesarrollo`** mide y vacía `~/.npm/_cacache` (no `~/.npm`), `~/.cargo/registry/cache` (no `registry`
  entero: dentro está `src/`, que la acción no toca y doblaba la cifra), pip y go.
- **El aviso de la autolimpieza lo da `limpieza-arranque.sh`** a partir del JSON (el binario no notifica).

## Dos cifras por categoría: `bytes` ≠ `liberable`

`bytes` es lo que la categoría **ocupa**; `liberable`, lo que quedaría libre al pulsar su botón. Casi nunca coinciden:

| Categoría | Por qué `liberable` < `bytes` |
|---|---|
| `cachePaquetes` | se conserva la versión instalada de cada paquete |
| `registros` | el journal se recorta a `retenerJournal`; por debajo de ese tamaño libera 0 |
| `temporales` | `/tmp` es tmpfs (RAM) y no se toca: solo cuenta `/var/tmp` y solo lo anterior a un día |
| `cacheUsuario` | respeta las cachés de GPU, las de GiGiShell y todo lo que tiene botón propio |
| `descargas` | con 0 días no borra **nada**, aunque ocupe 50 GB |
| `papelera` | con N días, solo lo anterior a N |
| `flatpak` | `liberable: null` (abajo) |

`estimarLiberable` (`servicios/disco/catalogo.ts`) suma `liberable`; la fila enseña la segunda cifra **solo cuando
difieren**. **`null` = «no se ha podido saber», no 0**: hoy solo Flatpak (`flatpak uninstall --unused` no tiene
`--dry-run`, y reconstruir su criterio sería una segunda implementación que se desviaría); con una casilla así
marcada la frase dice «se liberarían **al menos** X». Del lado del análisis, `bytes: null` (un `du` que no llegó
bajo su `timeout`, 20 s) se pinta `—`: **`null` y `0` no deben unificarse** (una carpeta sin permisos pintada
como `0 B` haría creer limpio lo que pueden ser 40 GB).

**Cada acción borra exactamente lo suyo y la suma de lo marcado ES el espacio que se libera**, para cualquier
combinación. Por eso `cacheUsuario` **excluye todo lo que tiene botón propio** (`paru`/`yay`, `thumbnails`, `pip`,
`go-build` y las cachés de GPU): `miniaturas` y `cacheDesarrollo` viven dentro de `~/.cache` y, si `cacheUsuario`
se los llevara, `thumbnails` se contaba dos veces. Tampoco borra `gigishell` (mapa de fuentes del CSS, sondeo de
hardware: nadie lo regenera) ni `/tmp`.

- **`CACHE_PRESERVADO` son patrones de `find -name`, no nombres literales** (`rutas.rs`): `radv_builtin_shaders*`
  (el fichero real es `radv_builtin_shaders64`; el literal no casaba y se borraba), `qtshadercache-*` (lleva el
  triplete de la máquina). El analizador pide las rutas por patrón en vez de concatenar `$CACHE_HOME/$nombre`
  (eso prometía como liberable lo que casaba por patrón).
- **El analizador lee las preferencias** (`retenerJournal`, `diasPapelera`, `diasDescargas`) con los mismos valores
  por defecto que el limpiador (`rutas::Preferencias`): deciden *cuánto*, no solo cómo. Cambiarlas **invalida el
  análisis en caché** vía el contador `revisionLimpieza` (`preferencias.ts`). El consumidor (`modulos/ajustes/disco/usarAnalisis.ts`)
  agrupa con dos piezas: **`enVuelo`** deduplica el sondeo (`SettingsPanel` se instancia por monitor; el botón
  «Volver a analizar» durante un análisis se engancha al que corre) y **`pendiente`** recuerda lo llegado mientras
  tanto (un cambio de configuración durante un sondeo significa que mide con la config anterior): una sola
  repetición al terminar, y solo si queda alguna vista montada.
- **Ninguna herramienta informa de forma fiable de cuánto liberó** (`paccache`, `journalctl --vacuum-size`, `rm`):
  se mide con `du` antes y después. Como mide un blanco móvil, la resta puede salir negativa y se recorta a 0.

## Lo demás de la sección

- **El análisis se cachea en `~/.cache/gigishell/almacenamiento.json`** (se pinta lleno en el primer frame; recorrer
  `~/.cache`, `/var/cache/pacman` y el hogar con `du` cuesta ~1,4 s en caliente y decenas de segundos en frío).
- **`df` lista los subvolúmenes btrfs como discos distintos con cifras idénticas** (`/`, `/home`, `/var/cache`… del
  mismo `/dev/nvme0n1p3`): se deduplica por **dispositivo** quedándose con el punto de montaje más corto, como ya
  hacía `disk-monitor.sh` ([monitores](../monitores/recursos.md)).
- **El color de la barra no usa los umbrales de `disk-monitor.sh`**: la barra corta en 75/90 % de *uso*, el monitor
  avisa por espacio libre **absoluto** (<5 GiB) (10 % libre son 100 GB en 1 TB y 5 GB en 50). El mismo `df` pasa por
  `servicios/disco/alerta.ts`, que extiende el aviso a toda la sesión sin otro sondeo.
- **Contar instantáneas es de root, y snapper miente con rc=0**: `snapper list` sin privilegios responde «Sin
  permisos» y sale con 0 (el `grep -c` daba 0 y la fila desaparecía). La cuenta sale del helper
  (`gigishell-limpieza instantaneas`) vía `sudo -n`; sin helper **la fila no se enseña** en vez de afirmar cero. El
  *tamaño* de las instantáneas no se da a propósito: solo lo sabe `btrfs qgroup show` y sumar sus `du` contaría lo
  compartido una vez por snapshot.

## Tres niveles de privilegio

1. **usuario**: todo lo que vive bajo `$HOME` (cachés, miniaturas, papelera, descargas, flatpak).
2. **`sudo -n` al helper**: lo de root que **se regenera solo** (caché de pacman, journal, `/var/tmp`, huérfanos).
   El NOPASSWD permite la autolimpieza desatendida.
3. **`pkexec`**: lo irreversible: vaciar la caché **entera** (`pacman -Scc`), que deja sin poder revertir una
   actualización sin red. **Nunca automatizable**, invariante probada (`servicios/disco/catalogo.test.ts`): un
   diálogo de contraseña que aparece solo de madrugada enseña a darle a Intro sin mirar.

**El helper hay que reinstalarlo tras actualizar** (`sudo install -Dm755
~/GiGiShell/system/limpieza/gigishell-limpieza.sh /usr/local/bin/gigishell-limpieza`, o el paso `sistema` de
`install.sh`, que instala también `/etc/sudoers.d/gigishell-limpieza` validada con `visudo -cf`). Como los helpers de
[TLP](../energia/tlp.md) y [ClamAV](../seguridad/clamav.md), **no se symlinkea** (un comando NOPASSWD apuntando a un
fichero escribible por el usuario es una escalada silenciosa). Sin helper, las acciones de nivel 2 devuelven
`estado:"sin-permisos"` con el paso que falta y todo lo de `$HOME` sigue funcionando.

## Guarda de «en uso» (`en_uso.rs`)

Varias acciones borraban lo que un proceso en marcha estaba usando, sin error visible: `cacheAur` se llevaba el clon
de un paquete que yay/paru compilaban **por primera vez** (y, en una actualización, su `src/`, `pkg/` y el `.pkg.tar`
recién hecho); `huerfanos` quitaba las dependencias de compilación `--asdeps` mientras yay compilaba (sin `db.lck`);
`cacheDesarrollo` vaciaba cargo/npm/pip/go con un build en marcha. Antes de cada una de esas acciones (y de
`cachePaquetes`/`cachePaquetesTotal`) se lee `/proc/*/comm`: si aparece un proceso de `PAQUETERIA` (`pacman`, `makepkg`,
`yay`, `paru`) o, para `cacheDesarrollo`, de `DESARROLLO` (además `cargo`, `npm`, `npx`, `pip`, `pip3`, `go`), la acción
sale `omitida` con el motivo y `"reintentar": true`. Vale **también para los botones de Ajustes**. Límite: no ve un
`python -m pip` (su `comm` es `python`). La lista vive solo en Rust.

## Aviso durante el análisis

`ags/servicios/disco/vigilancia.ts` decide los avisos al abrir Ajustes > Almacenamiento usando el resultado del análisis existente; no inicia un sondeo ni un proceso adicional. `disk-monitor.sh` sigue comprobando una vez al inicio de sesión. Como no hay una fuente de eventos de Linux para el espacio libre, reutilizar el análisis da cobertura durante la sesión sin dejar otro vigilante activo. Ambos emisores comparten el evento `disco.casi-lleno` y el fichero de marcas: umbrales de 5 GiB libres y 6 GiB de tamaño mínimo, con una espera de seis horas por punto de montaje. El estado se reconstruye solo con montajes que siguen bajo el umbral, de modo que un disco liberado puede volver a avisar al llenarse otra vez.
