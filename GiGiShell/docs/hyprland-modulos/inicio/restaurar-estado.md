# Restaurar estado al iniciar sesión (`inicializador/init.sh`)

`hypr/gigishell/autostart.lua` llama a `init.sh` al empezar cada sesión de Hyprland. El script
restaura hardware y radios desde JSON de usuario; AGS guarda parte de ese estado para el siguiente
inicio. Los ficheros están bajo `${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/`, fuera del repo.

## De dónde sale cada valor

`ags/servicios/sistema/estadoSistema.ts` observa Wi-Fi, Bluetooth y el altavoz predeterminado, y
guarda sus cambios en `system_state.json`. `display.json` y `preferences.json` contienen ajustes
editables desde AGS. `init.sh` combina esos datos así:

| Estado | Valor restaurado |
|---|---|
| Brillo | `display.json` guarda la posición del slider. `init.sh` la convierte a porcentaje de hardware con el mismo `DIM_FLOOR` que AGS y solo aplica el valor si existe `/sys/class/backlight`; si falta `display.json` o la clave, pone el 50 %. El monitor externo conserva su brillo DDC/CI en firmware; AGS es quien gestiona `hyprsunset` y la luz nocturna. Ver [Brillo](../energia/brillo.md). |
| Wi-Fi | `system_state.json` → `wifi`; si falta, se enciende por defecto. Se conserva `false` como un valor válido. |
| Bluetooth | `preferences.json` → `startupBluetoothOff` tiene prioridad: `true` apaga y cualquier otro valor enciende. `system_state.json` → `bluetooth` solo se usa si aún no existe `preferences.json`. |
| Volumen del altavoz | `system_state.json` → `volume`, convertido de 0–1 a porcentaje; si falta, 50 %. `preferences.json` → `startupVolumeMuted` decide el mute inicial, por defecto apagado. No se repone el mute de la sesión anterior. |
| Micrófono | `preferences.json` → `startupMicMuted`, por defecto apagado. No se guarda un mute anterior para restaurarlo. |

Para el volumen y el micrófono, `init.sh` espera hasta 10 segundos a que WirePlumber publique el
endpoint predeterminado; si no aparece dentro de ese plazo, omite esa restauración. Esto evita que
los `wpctl` fallen antes de que arranque el audio de usuario.

## Al cambiar el flujo

Si una opción cambia de propietario o de fuente, actualiza tanto quien escribe el JSON como quien lo
lee al inicio. Conserva la diferencia entre el estado observado (`system_state.json`) y la intención
persistente del usuario (`preferences.json`): una preferencia de inicio debe prevalecer sobre el
último estado de la sesión. Para el arranque completo y sus tiempos, consulta
[Estructura de `hypr/`](../../hypr-estructura.md) y [Apps al inicio](apps-inicio.md).
