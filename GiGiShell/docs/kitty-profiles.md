# Perfiles de rendimiento de Kitty

Tema, fuente, pestañas y atajos son comunes. Solo lo que afecta al consumo y a
la latencia se separa en dos perfiles:

```text
~/.config/kitty/
├── kitty.conf
├── base.conf
├── theme.conf
├── profiles/
│   ├── laptop.conf
│   └── desktop.conf
└── active-profile.conf -> profiles/desktop.conf
```

`kitty.conf` incluye `base.conf` y, al final, `globinclude active-profile.conf`
(`globinclude` deja arrancar Kitty con solo la base si aún no hay perfil elegido).
Los cinco archivos de configuración están versionados; `active-profile.conf` es
un symlink local ignorado por Git, así que cada equipo elige el suyo sin pisar a
los demás. `bin/link.sh` no gestiona Kitty: el checkout del repo bare deja los
archivos directamente en `~/.config/kitty/`.

## Elegir el perfil

`bin/kitty-profile.sh [auto|<perfil>|list|current|status]`:

- `auto` elige `laptop` si hay una batería del sistema y `desktop` si no
  (las baterías de periféricos se ignoran). Si falta la variante preferida,
  usa la otra clásica o la única disponible.
- Crea el symlink de forma atómica, valida la configuración resultante con el
  propio Kitty y, si falla, deja el selector como estaba.
- `list` enumera las variantes de `profiles/` y `current` devuelve el
  nombre del perfil activo.
- `status` muestra el perfil del symlink si su destino existe en el catálogo.

`install.sh` lo ejecuta con `KITTY_PROFILE` (`auto`, `conservar` o un nombre del catálogo); ver [SETUP.md](SETUP.md). Tras cambiarlo, `Ctrl+Shift+F5` recarga
Kitty (o abre una ventana nueva).

## Diferencias

Solo estas opciones cambian entre perfiles:

| Opción | `laptop` | `desktop` |
| --- | ---: | ---: |
| `repaint_delay` | 16 ms | 0 ms |
| `input_delay` | 5 ms | 0 ms |
| `scrollback_pager_history_size` | 0 | 5 MB |

El perfil de sobremesa reduce las esperas internas y guarda hasta 5 MB de salida para el visor del historial
(`Ctrl+Shift+H`) sin ampliar las 2000 líneas del
desplazamiento normal. Ambos fijan `sync_to_monitor yes` (evita tearing),
`cursor_trail 1`, `cursor_blink_interval 0` y `scrollback_lines 2000`; se
repiten en cada perfil para que `preflight` compruebe el conjunto completo.
Si en `desktop` aún se nota latencia con un monitor de baja frecuencia, se
puede probar `sync_to_monitor no` a costa de posible tearing al desplazar.

## Ajustes comunes

- Intervalo de clic de 0,12 s.

- Aviso por el daemon de notificaciones de AGS cuando un comando tarda ≥ 15 s y
  su ventana no está visible (`notify_on_cmd_finish`).
- Al copiar se eliminan espacios finales, salvo en selecciones rectangulares.
- Al agrandar una ventana, el espacio nuevo se rellena desde el scrollback.
- Un punto `●` marca actividad nueva en pestañas sin foco.
- Integración con Zsh activada; control remoto (`allow_remote_control`)
  desactivado y sin copia automática por selección, para no exponer el
  portapapeles ni otras ventanas.

## Atajos propios (`kitty.conf`)

| Atajo | Acción |
| --- | --- |
| `Ctrl+Enter`, `Alt+Enter`, `Ctrl+Shift+Z` | secuencias diferenciadas para la edición de línea de Zsh |
| `Ctrl+Shift+Enter` / `T` / `N` | división / pestaña / ventana en el directorio actual |
| `PgUp` / `PgDn` | subir / bajar una página en el historial de la terminal |
| `Ctrl+Alt+Z` / `Ctrl+Alt+X` | prompt anterior / siguiente (`Ctrl+Shift+Z` queda para el redo de Zsh) |
| `Ctrl+Shift+G` | última salida de comando en el pager |
| `Ctrl+Shift+H` | todo el scrollback en el pager |
| `Ctrl+Shift+E` | abrir una URL con el teclado |
| `Ctrl+Alt+L` | borrar el último comando y su salida |

## Verificación

```sh
~/GiGiShell/bin/kitty-profile.sh status
~/GiGiShell/bin/preflight.sh --installed
kitty --debug-gl     # dentro de la sesión gráfica, si `desktop` sigue lento
```

`preflight` carga `kitty.conf`, valida todas las variantes del catálogo, comprueba el symlink y que sigan presentes los atajos de la tabla
anterior.
