# Almacenamiento: rutas a medida, sombreadores y descargas

Todo el filtrado vive en `almacenamiento/src/rutas.rs` y lo comparten analizador y limpiador (ver
[README](README.md#un-planificador-no-dos-programas)).

## «Borrar lo que yo elija» (`rutasPersonalizadas`)

Es la única acción cuyo objetivo **no lo decide este repositorio**, y por eso la única con un filtro. Acepta carpetas
y ficheros, y los trata distinto:

- **Carpeta** → se borra su **contenido** y la carpeta sobrevive (hay apps que no recrean su directorio de trabajo y
  dejan de funcionar hasta el siguiente login).
- **Fichero** → se borra él mismo.

El reparto lo hace `objetivos_de_ruta`, **compartido con el analizador**. Nada pasa por la papelera.

El filtro es `personalizada_valida` y **vive en Rust, no en la UI, a propósito**: el JSON se puede editar a mano,
restaurar de un backup o venir de otro equipo donde esa ruta significaba otra cosa. Quien borra es quien valida.
Ajustes llama al **mismo** filtro con `gigishell-almacenamiento limpiar --validar-ruta` para dar el error al momento
(`--validar-protegida` para la otra lista). Qué rechaza:

- **No canónica**: se resuelve con `realpath -m` **antes** de comparar (un `~/basura` que es symlink a `/` pasaría
  cualquier comprobación textual y `rm -rf` seguiría el enlace; probado con ese caso).
- **Protegidas**: `/`, `$HOME`, `~/.config`, `~/.local` (+`share`/`state`), `~/.cache`, `~/.ssh`, `~/.gnupg`,
  `~/.dotfiles`, `~/.mozilla`, `/home`, `/root` y los directorios raíz del sistema: no «cosas de root» sino
  directorios cuyo **contenido es la configuración o la identidad de la sesión**, donde el vaciado no se nota hasta
  el siguiente arranque.
- **Ancestro de `$HOME`** por prefijo (cubre un hogar fuera de `/home`).
- **Relativa, inexistente, o ni carpeta ni fichero regular** (socket, FIFO, nodo de dispositivo).

Lo rechazado **no se ignora en silencio**: viaja en el `mensaje` («limpieza correcta, 0 bytes» sería indistinguible de
«no había nada»). Sin ninguna ruta válida el estado es `omitida`, no `ok`. Es **automatizable** (de ahí que exista el
filtro); su casilla nace apagada y en el catálogo va marcada `peligrosa`.

## `rutasProtegidas`: lo que NINGUNA limpieza toca

Misma pantalla, verbo contrario. Existe porque `CACHE_PRESERVADO` lo decide este repo y cada equipo tiene una carpeta
que técnicamente es caché pero cuesta cara de perder (el perfil de un navegador bajo `~/.cache`, la caché de
compilación de esta semana); sin ella había que desmarcar la acción entera. `filtrar_protegidos`:

1. El objetivo **es** una ruta protegida o está **dentro** → no se toca.
2. No tiene relación → se borra como siempre.
3. El objetivo **contiene** una protegida → **no se salta: se desciende un nivel** y se refiltra. Saltarlo «por si
   acaso» convertiría proteger 4 KB en no limpiar el gigabyte que los rodea.

**«Dentro» se decide por todos los caminos** (`cubierta`): el texto, la ruta resuelta y cada tramo. Un enlace hacia
fuera colgado de una protegida no se borra, y **eso se mira antes de canonicalizar**: sombreadores y rutas a medida
resolvían primero y vaciaban el destino sin avisar. Un mismo destino alcanzado por dos caminos (las ubicaciones de
Steam, dos entradas a medida) queda protegido si lo está por uno. Límite: si solo se escribe el destino, no se sabe
que dentro de una protegida hay un enlace hacia él (habría que recorrerlas enteras).

Se aplica en el punto por el que pasa todo lo que borra el propio binario (cachés de usuario, miniaturas, papelera,
descargas, rutas personalizadas). **Lo que borra un tercero no puede respetarla** (`paccache`, `paru -Sc`, `npm cache
clean`, `pip cache purge`, `flatpak uninstall`, el helper root): no aceptan exclusiones, y la UI lo dice. El filtro es
mucho más flojo que el de borrado, a propósito (el error posible es proteger de más): solo rechaza vacía, relativa y
`/`. **No exige que exista** (una carpeta aún no creada o en un disco desconectado debe valer cuando aparezca) y sí
**canonicalizar** antes de guardar (la comparación es textual: `~/x/../x` no casaría). Se **podan** al leerlas
(duplicados y descendientes) porque el analizador las mide con `du` para descontarlas. **Una ruta en las dos listas
no es configuración sino descuido y gana la protección**: se rechaza con motivo y la UI la retira de la lista de
borrar al protegerla.

**El analizador descuenta lo protegido de `liberable`, nunca de `bytes`** (sigue ocupando disco y debe salir en el
desglose). En `rutasPersonalizadas` la paridad es exacta (mismo `filtrar_protegidos`); en `cacheUsuario`,
`miniaturas` y `cacheDesarrollo` se resta con `du`. En papelera y descargas con filtro de días el descuento puede
quedarse corto por abajo (resta todo lo protegido aunque parte no fuera a borrarse aún): prometer de menos, nunca de más.

## «Limpiar caché de sombreadores» (`cacheSombreadores`): la única acción de usuario SIN casilla

Lo que compilan los drivers de la GPU: Mesa (OpenGL y RADV), NVIDIA, AMDVLK, Qt, `~/.nv/ComputeCache` y el
**`steamapps/shadercache`** de Steam. Las rutas las lista `rutas.rs` y se expanden con `objetivos_de_ruta` (los
directorios sobreviven vacíos: varios drivers no recrean el suyo hasta reiniciar la app).

- **Solo botón, no automatizable, y no por privilegios** (corre bajo `$HOME`): su coste no se paga en disco sino en la
  siguiente partida (recompilar con tirones y, con Steam, **volver a descargar**). Eso se decide mirando la cifra. Por
  eso el catálogo del shell tiene el campo **`manual`**, separado de `privilegio`; la barrera real es la lista blanca
  `AUTOMATIZABLES` de `limpieza-arranque.sh`, que tampoco la incluye.
- **La entrada gorda es Steam** (14 GB frente a ~1 GB de todo lo demás). Se listan sus **tres** ubicaciones (nativa,
  symlink histórico `~/.steam/steam` y Flatpak) y se **canonicaliza con `realpath` antes de deduplicar**: las dos
  primeras suelen ser el mismo directorio y medirlo dos veces duplicaba la cifra. La cifra de ocupación incluye las
  protegidas; si no queda ninguna que vaciar se dice que están protegidas, no que no hay caché.

## «Limpiar descargas antiguas» BORRA; la papelera es opcional y va apagada

Antes usaba `gio trash` siempre, y la cifra mentía: la papelera vive en el **mismo sistema de ficheros**, así que mover
5 GB no libera un byte. **`descargasAPapelera`** (Ajustes > Liberar espacio, bajo los días) devuelve ese comportamiento
para quien quiera la red de seguridad, y entonces la contabilidad es honesta al revés: `ok` con **`liberado: 0`**, un
`mensaje` con cuánto movió y `liberable: 0` para la categoría (el espacio lo libera «Vaciar papelera», con su fila y
su cifra: contarlo en las dos prometería el mismo hueco dos veces).

- La clave se lee con `has()` y no con `//` (en jq `//` trata `false` como falsy).
- `textoResultado` enseña el `mensaje` cuando un `ok` lo trae (sin eso decía «No había nada que liberar» tras mover
  5 GB). Y `_legible` (bash) debe dar el mismo formato que `formatearBytes` (TS): `3,9 MiB`, unidades binarias con `i`
  y coma decimal; `--to=iec` no vale (cuenta en 1024 pero rotula `MB`).
