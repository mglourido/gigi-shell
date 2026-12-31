# CLAUDE.md — Servicio de Spotify

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Aquí: `SpotifyService.ts`, `parse.ts` y el corazón «Me gusta».

- `SpotifyService.ts` usa la Web API para «Me gusta» y para leer en qué dispositivo suena (Spotify Connect). `autenticacion.ts` administra las credenciales y comparte la renovación del token por cuenta.
- `meGusta.ts` decide cuándo mostrar el corazón y asocia cada consulta o escritura a la selección que la inició. Las respuestas se aplican si siguen vigentes la pista y el vínculo. Lo que responde la consulta durante un guardado se recuerda sin pintarlo: si el guardado falla, el corazón vuelve a ese valor y no al vacío inicial. Si la consulta falla y ningún guardado confirma el estado, el corazón se oculta hasta la siguiente pista.
- `connect.ts` observa MPRIS y comparte las consultas al dispositivo activo entre los consumidores visibles. [`dispositivoActual.ts`](../multimedia/dispositivoActual.ts) combina esa respuesta con los datos de la salida local.
- El consentimiento OAuth se ejecuta en `scripts/spotify-auth.sh`. `vinculacion.ts` pasa las claves por entorno y cancela por SIGTERM para que el script libere el puerto. Al releer las credenciales, solo un cambio invalida el token cacheado y las renovaciones anteriores.
