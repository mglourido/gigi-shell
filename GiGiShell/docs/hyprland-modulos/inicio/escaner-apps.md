# Escáner de apps al iniciar sesión (`gigishell/escaner-apps.lua`)

Al empezar la sesión se abren ventanas solas (autostart, restauración) y no siempre en el escritorio que
miras. El módulo vigila los primeros 30 s y te lleva donde hayan quedado: 0 ventanas nuevas → nada; un
escritorio destino → salta a él; dos o más → `GiGiShell.compactar()` y salta al destino **más cercano** al
activo (empate → id menor).

- **La decisión se toma al final de los 30 s, no en cada evento**: saltar a cada `window.open` haría rebotar
  el escritorio cuatro o cinco veces durante el arranque, el desconcierto que esto quita. Peaje: la
  corrección llega a los 30 s.
- **Se registra a t=0** (excepción al calendario escalonado): las apps de autostart abren exactamente ahí y
  retrasarlo sería perderse las ventanas que existe para seguir. Es un callback (`hl.on("window.open")`),
  no un proceso, y a los 30 s se desuscribe (`sub:remove()`). La ventana la cierra un `hl.timer` de un disparo.
- **Los escritorios se re-resuelven después de compactar**, porque `compactar()` renumera (es síncrona: la
  re-resolución va justo detrás). Solo cuentan ventanas que **no existían** al registrarse (base con
  `hl.get_windows()`) y se ignoran los escritorios especiales.
- **Un solo disparo, no un vigilante**: lee su preferencia al cargar el config, así que no aplica la
  advertencia de los `*-monitor.sh` (no hay proceso con código viejo); el cambio vale en la próxima sesión.
- **Alcance**: corre al arrancar Hyprland, no al volver de suspensión/hibernación (no reinicia el
  compositor, así que `hyprland.start` no se dispara).
- **Ajuste**: `escanerAppsInicio` en `preferences.json` (Ajustes > Personalización > Ventanas y
  escritorios). **Ausente = desactivado**, al revés que la mayoría: mover el escritorio activo es intrusivo y
  hay que optar. `GIGISHELL_ESCANER_SEGS` acorta la ventana para probarlo.
