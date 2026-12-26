# CLAUDE.md — almacenamiento

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`almacenamiento/` (binario Rust `gigishell-almacenamiento`: el análisis y la limpieza de Ajustes >
Almacenamiento. Lo llaman desde `~/.local/bin` AGS (`ags/servicios/disco/analisis.ts`, `limpieza.ts`
y `modulos/ajustes/disco/RutasPersonalizadas.tsx`) y `hypr/scripts/limpieza-arranque.sh`.
Análisis y limpieza salen del MISMO planificador
—ver `docs/hyprland-modulos/almacenamiento/README.md` antes de tocarlo—).

Protegidas y vetadas se comparan con la ruta **resuelta** (`~/.cache` o Descargas pueden ser enlaces), y lo protegido
también por el texto y por cada tramo del camino: una subcarpeta enlazada fuera sigue siendo suya. La limpieza de
AUR no borra nada si la base de paquetes sale vacía: todo parecería desinstalado.
