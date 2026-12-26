# CLAUDE.md — almacenamiento

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`almacenamiento/` (binario Rust `gigishell-almacenamiento`: el análisis y la limpieza de Ajustes >
Almacenamiento. Lo llaman desde `~/.local/bin` AGS (`ags/servicios/disco/analisis.ts`, `limpieza.ts`
y `modulos/ajustes/disco/RutasPersonalizadas.tsx`) y `hypr/scripts/limpieza-arranque.sh`.
Análisis y limpieza salen del MISMO planificador
—ver `docs/hyprland-modulos/almacenamiento/README.md` antes de tocarlo—).

Protegidas y vetadas se comparan con la ruta **resuelta** (`~/.cache` o Descargas pueden ser enlaces), y lo protegido
también por el texto y por cada tramo del camino (`cubierta`): una subcarpeta enlazada fuera sigue siendo suya. Quien
canonicalice una ruta antes de borrarla tiene que preguntarlo **antes**, con la ruta original. La limpieza de
AUR no borra nada si la base de paquetes sale vacía: todo parecería desinstalado.

**`almacenamiento.json` ilegible no es «sin preferencias».** Leerlo como los valores por defecto borraba lo protegido y
la papelera reciente sin ningún error, por una coma de más o por un BOM (que `jq` admite y `serde` no). Ahora se salta,
con motivo, todo lo que no esté en `SIN_PREFERENCIAS` (`rutas.rs`: paquetes, huérfanos, temporales y Flatpak siguen;
no se para la limpieza entera), y el análisis da `liberable: 0` con la misma nota. La lista es de lo permitido: una
acción nueva queda bloqueada hasta que se decida lo contrario. Sin fichero siguen valiendo los valores por defecto.
