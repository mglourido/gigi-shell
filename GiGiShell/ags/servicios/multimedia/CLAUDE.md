# CLAUDE.md — Audio y multimedia

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). La arquitectura y los contratos de audio están en [`docs/hyprland-modulos/audio/README.md`](../../../docs/hyprland-modulos/audio/README.md).

## Mapa de módulos

- `cambioSalida.ts` — selección manual y switch-on-connect de entrada y salida.
- `salidaTrasSuspension.ts` — protección de la salida activa al reanudar.
- `predeterminadoAudio.ts` — estado observable de los endpoints predeterminados.
- `estadoIndicadorVolumen.ts`, `estadoIndicadorMicrofono.ts` — estado y órdenes de los indicadores de la barra; `datosVolumen.ts` (puro) elige auriculares e icono.
- `iconoMezcla.ts` — glifo de las filas de aparatos y aplicaciones de Quick Settings.
- `endpointsAudio.ts` — filtros, nombres y visibilidad de endpoints.
- `escrituraVolumen.ts`, `volumenAmplificado.ts`, `volumenMicrofono.ts` — escritura, tramo amplificado y conversión del nivel de micrófono.
- `presetsDispositivos.ts`, `presetsApps.ts`, `puntosDulces.ts` — persistencia de niveles elegidos y puntos dulces.
- `capturasMicrofono.ts`, `origenCapturas.ts` — clasificación pura de capturas y consulta de metadatos de PipeWire.
- `identidadApps.ts`, `presentacionApps.ts`, `streamDeReproductor.ts` — identidad y presentación de streams.
- `controlReproductor.ts`, `duracionReproductor.ts`, `dispositivoReproduccion.ts`, `spotify/connect.ts` — controles, metadatos y dispositivo de reproducción.

## Invariantes de edición

- Mantén separadas las claves estables (`node.name`, clave cruda del preset) de ids efímeros y etiquetas visibles.
- Los cambios de entrada y salida se serializan de forma independiente; respeta la cancelación de selecciones superadas y los timeouts.
- La clasificación de capturas debe seguir siendo pura; las consultas a `pactl` pertenecen a `origenCapturas.ts`.
- Limpia las suscripciones y temporizadores al retirar consumidores o destruir servicios.
- Para reglas de selección, endpoints, presets, mezcla y captura, consulta la guía de audio enlazada arriba.
