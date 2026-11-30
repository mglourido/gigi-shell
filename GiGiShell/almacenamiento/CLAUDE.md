# CLAUDE.md — almacenamiento

Parte de la guía de GiGiShell (mapa de zonas en el [`CLAUDE.md` raíz](../CLAUDE.md)).

`almacenamiento/` (binario Rust `gigishell-almacenamiento`: el análisis y la limpieza de Ajustes >
Almacenamiento. Lo llaman desde `~/.local/bin` AGS (`ags/servicios/disco/analisis.ts`, `limpieza.ts`
y `modulos/ajustes/disco/RutasPersonalizadas.tsx`) y `hypr/scripts/limpieza-arranque.sh`.
Análisis y limpieza salen del MISMO planificador
—ver la subsección «La reescritura en Rust» en `docs/hyprland-modulos.md` antes de tocarlo—).
