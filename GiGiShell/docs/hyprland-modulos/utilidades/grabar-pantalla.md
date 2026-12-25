# Grabar pantalla (`hypr/scripts/grabar-pantalla.sh`)

**Capturas y grabaciones comparten esquema de teclas**: la **tecla** dice el alcance y **SHIFT** dice si es foto o
vídeo: `SUPER+Z` recorte / `SUPER+SHIFT+Z` grabar ventana, `SUPER+X` pantalla completa / `SUPER+SHIFT+X` grabar el
monitor activo. Estaban en `CTRL+F`/`CTRL+S`: eran binds globales y el compositor se tragaba el guardado y la búsqueda
de todas las apps; moverlas a `mainMod` se las devuelve. `SUPER+SHIFT+P` (región con slurp) queda fuera del esquema: no
es un tercer alcance sino otra herramienta (`wf-recorder` a pelo, sin toggle ni audio del sistema; se detiene matando el
proceso).

**Toggle de dos invocaciones**: la primera arranca `wf-recorder` en segundo plano y bloquea esperándolo; la segunda (mismo
atajo) detecta la grabación y le manda `SIGINT` para cerrar el contenedor MP4 en vez de dejarlo truncado. Todo el estado va
bajo un `flock` (pulsar dos veces rápido es el caso de uso).

- **«Hay una grabación activa» no se conforma con que el PID exista**: `/proc/$pid/comm` debe ser `wf-recorder` **y**
  `/proc/$pid/cmdline` debe contener la ruta de salida guardada (un PID reciclado tras un cierre forzado no basta). Solo si
  esa doble comprobación falla se borra el fichero de estado (nunca antes: perdería la referencia a una grabación real).
- **El modo `ventana` restringe `slurp`** a las ventanas realmente seleccionables: geometrías de `hyprctl clients -j` en un
  workspace **visible ahora**, mapeadas, no ocultas y con tamaño > 0. Esc sale con 0 en silencio.
- **Audio interno siempre**: el sink por defecto (`pactl get-default-sink`) y su fuente `.monitor`, comprobando antes que
  exista en `pactl list short sources`.
- **Tras lanzar `wf-recorder` espera 0,5 s y comprueba que siga vivo**: un fallo de salida, audio o códec no se anuncia como
  «grabación iniciada». Es además la ventana en que se decide el respaldo de códec (abrir el codificador de la GPU es más
  lento que un error de audio o de fichero; con menos tiempo un NVENC lento fallaría en vez de degradarse).

**El codificador depende de la corriente y se decide al empezar.** Enchufado (o sin batería): `h264_nvenc` → `h264_vaapi`
→ software. En batería: `h264_vaapi` → `h264_nvenc` → software, porque NVENC en un portátil híbrido despierta la dGPU y le
pasa cada frame por PCIe desde la integrada. Si un códec no arranca, se prueba el siguiente sin notificar (queda en el log
de la sesión). El nodo VA-API es el `renderD*` de la GPU con `boot_vga=1` que no sea NVIDIA, nunca `renderD128` fijo (la
numeración de `/dev/dri` cambia entre arranques). **Desenchufar a mitad no cambia el codificador**: parar, relanzar y unir
trozos dejaría un hueco de imagen y audio.

La pila de un ratón o teclado inalámbrico sale en `/sys/class/power_supply` como `Battery` con `scope=Device`: no
cuenta, o un sobremesa se creería desenchufado.
