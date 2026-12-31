# CLAUDE.md — Servicio de Spotify

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Aquí: `SpotifyService.ts`, `parse.ts` y el corazón «Me gusta».

- `SpotifyService.ts` usa la Web API para «Me gusta» y Spotify Connect. `autenticacion.ts` administra las credenciales y comparte la renovación del token por cuenta. `reproduccion.ts` coordina los clics de la barra y el respaldo por MPRIS.
- El consentimiento OAuth se ejecuta en `scripts/spotify-auth.sh`. `vinculacion.ts` pasa las claves por entorno y cancela por SIGTERM para que el script libere el puerto. Al releer las credenciales, solo un cambio invalida el token cacheado y las renovaciones anteriores.
