# Perfiles de rendimiento de Firefox

Privacidad e interfaz son comunes; los límites de procesos, cachés, precarga y
actividad en segundo plano se separan en dos perfiles:

```text
~/.config/firefox/
├── base.js
├── profiles/
│   ├── laptop.js
│   └── desktop.js
├── active-profile.js -> profiles/desktop.js
└── user.js                         # generado: base + perfil activo

<perfil-predeterminado>/user.js -> ~/.config/firefox/user.js
```

`base.js` y `profiles/*.js` están versionados. `active-profile.js` y `user.js`
son locales e ignorados por Git, así que cada equipo elige el suyo.

## Cómo llega la configuración a Firefox

Firefox solo lee `user.js` desde el directorio de su perfil, cuyo nombre lleva un
prefijo aleatorio que no se versiona. `bin/firefox-profile.sh` lo descubre así:

1. `FIREFOX_PROFILE_DIR=/ruta/al/perfil`, si se define (ruta absoluta).
2. El `Default=` de `installs.ini`. Si hay varias instalaciones con perfiles
   distintos, se detiene en vez de adivinar; usa el punto 1.
3. El perfil con `Default=1` de `profiles.ini`.
4. Si Firefox nunca se ha abierto, crea `gigishell.default-release` y su
   `profiles.ini`.

El almacén de perfiles es `~/.config/mozilla/firefox` (Firefox ≥ 147) o
`~/.mozilla/firefox` si ya existe o la versión instalada es anterior; se puede
forzar con `FIREFOX_PROFILE_STORE`.

Un `user.js` real previo se conserva como `user.js.pre-gigishell`.

## Elegir el perfil

`bin/firefox-profile.sh [auto|<perfil>|list|current|status]`:

- `auto` elige `laptop` si hay una batería del sistema y `desktop` si no
  (las baterías de periféricos se ignoran). Si falta la variante preferida,
  usa la otra clásica o la única disponible.
- Valida la sintaxis de `base.js` y del perfil (solo `user_pref` con valores
  booleanos o enteros) y rechaza preferencias repetidas entre ambos.
- Prepara todos los archivos temporales antes de activar ninguno y, si un paso
  falla o llega una señal, deshace los cambios. No es atómico entre
  directorios: un corte de corriente o `SIGKILL` entre renombrados podría dejar
  cambios parciales.
- `list` enumera las variantes de `profiles/` y `current` devuelve el
  nombre del perfil activo.
- `status` comprueba que el selector es válido, que `user.js` coincide con
  `base.js` + perfil y que el `user.js` del perfil real apunta al generado.

`install.sh` lo ejecuta con `FIREFOX_PROFILE` (`auto`, `conservar` o un nombre del catálogo); ver [SETUP.md](SETUP.md). Si el instalador conserva la elección
automáticamente, vuelve a aplicar el mismo perfil cuando cambian los fragmentos
o Firefox empieza a usar otro directorio de perfil. Tras cambiar de perfil,
cierra todos los procesos de Firefox y vuelve a abrirlo para que lea `user.js`.

## Diferencias

| Ajuste | `laptop` | `desktop` |
| --- | ---: | ---: |
| procesos de contenido | 4 | 6 |
| procesos aislados por origen | 2 | 3 |
| precargar procesos | no | sí |
| caché de memoria | 64 MiB | 128 MiB |
| caché de imágenes | 32 MiB | 64 MiB |
| descartar pestañas con poca memoria | tras 5 min inactiva | tras 15 min inactiva |
| entradas de historial por pestaña | 25 | 50 |
| páginas de historial en memoria | 2 | 4 |
| guardar sesión | cada 60 s | cada 30 s |
| precarga de páginas y DNS | no | sí |
| conexiones especulativas | 0 | 10 |
| precargar nueva pestaña | no | sí |
| capturar miniaturas | no | sí |
| desplazamiento suave | no | sí |

`desktop` está dimensionado para 16 GiB de RAM: duplica las cachés explícitas
(192 MiB entre general e imágenes, frente a 96 MiB), que son límites y no memoria
reservada al arrancar. La respuesta extra viene sobre todo de la precarga, las
conexiones especulativas moderadas y el desplazamiento suave.

## Ajustes comunes y seguridad

- Sin contenido patrocinado, sugerencias remotas ni telemetría; Safe Browsing,
  OCSP, WebRTC, lector, sensores y actualizaciones mantienen el comportamiento
  seguro de Firefox.
- WebRender, Canvas y la decodificación de vídeo quedan en detección
  automática: no se ignoran las listas de bloqueo de drivers ni se fuerza
  VA-API. Las variables específicas de NVIDIA las aporta el perfil de GPU de
  Hyprland.
- Conexiones: 900 en total y 6 persistentes por servidor.
- `hypr/gigishell/env-firefox.lua` aporta Wayland y EGL; es complementario a
  `user.js`, no lo sustituye.

No edites `user.js`: el selector lo reemplaza. Las preferencias personales viven
en `prefs.js`, que Firefox reescribe y no se versiona ni se edita con el
navegador abierto.

## Verificación

```sh
~/GiGiShell/bin/firefox-profile.sh status
~/GiGiShell/bin/preflight.sh --installed
```

En `about:support`, **Directorio del perfil** debe coincidir con el que muestra
el selector; **Gráficos** y **Multimedia** indican si WebRender y la
decodificación por hardware están activos. `preflight` valida las variantes del catálogo
(valores representativos y ausencia de preferencias inseguras o aceleración
forzada) y ejecuta `status`.
