# Congelar tareas de fondo al jugar y en modo ahorro (`lib/gaming-gate.sh`)

El «modo juego» tiene dos mitades: el auto-DND calla las notificaciones y `hypr/scripts/lib/gaming-gate.sh`
quita la **carga** (sondeos que despiertan discos, forkean o tocan la red en mitad de una partida). Se
**sourcea** y expone `gaming_active` / `gaming_gate_wait`. La detección de juegos y el estado que lee el
gate: [`../../deteccion-juegos.md`](../../deteccion-juegos.md).

**No detecta nada**: lee el flag que AGS escribe en `~/.config/gigishell/runtime-state.json`
(`ags/servicios/energia/gamingState.ts`). Lo usan `updates-monitor.sh`, `wallpaper.sh` y otros scripts de
`hypr/scripts/`; los sondeos SMART y de unidades de `gigishell-eventd` aplican la misma regla en Rust
(`eventd/src/sistema.rs`, puerto del gate: mantén ambos alineados).

## Qué se congela y qué no

- **Se congela** solo el sondeo de mantenimiento caro y aplazable: `updates-monitor.sh` (red + BD temporal
  de pacman), SMART (`smartctl` despierta cada disco) y unidades (4 forks de `systemctl` cada 120 s). El
  escáner de Descargas tiene su pausa propia (`dlPauseWhileGaming`), que es la más cara (`clamscan`
  recarga ~200 MB de firmas) y por eso viene **activada**; los defaults son por clave en
  `ags/modulos/ajustes/seguridad/preferencias.ts` (`dlPauseInPowerSave` activada, `dlPauseOnBattery` en
  `false`). `dlPauseInPowerSave` solo pausa con batería y por debajo del umbral, no mira el ahorro forzado.
- **No se congela**, y no es un olvido: los seguidores de eventos (kernel, sistema, archivos) leen con
  `-n 0` y no recuperan el pasado, así que congelarlos abriría una ventana ciega (un OOM, un `sudo`
  fallido, un cambio en `/etc/shadow`) sin ahorrar nada; `temp-monitor.sh` (jugar es cuando CPU y GPU se
  cuecen); `ram-monitor` y `battery-monitor` (builtins, cero forks); `usb`/`bt`/`wifi`/`screencast`
  (event-driven); `disk-monitor` (una pasada: ya salió).

## Reglas de funcionamiento

- **El gate bloquea, no salta**: el trabajo aplazado se hace al descongelar. Va justo antes del cuerpo del
  sondeo y después de la espera, así `updates-monitor` sigue bloqueado en su `inotifywait` y solo se retiene
  el `run_check`.
- **«Juego abierto» no es «estás jugando».** `gaming` vive hasta cerrar la ventana; con solo eso, un juego
  aparcado en otro workspace bloquearía el mantenimiento indefinidamente y en silencio. `gamingState.ts`
  publica además `gameFocused` y `lastGameFocus` (epoch absoluto, por lo mismo que el `until` de
  `wakeup.json`). El gate congela si el juego tiene el foco o lo perdió hace menos de
  `GAMING_FOCUS_GRACE` (5 min): descongelar en cada alt-tab lanzaría `smartctl`/`clamscan` con el juego a
  punto de recuperar el foco. Solo se escribe en la transición de foco. Un fichero sin esas claves congela
  mientras el juego viva.
- **Al descongelar espera `GAMING_GATE_RESUME_DELAY` (5 s)**: al cerrar un juego el sistema aún devuelve
  RAM/VRAM y baja relojes. Solo se paga si hubo congelación.
- **En unidades el gate se salta la primera pasada**: `systemctl --failed` es estado de nivel, y si el
  gate atrapara la siembra, lo que fallara durante la partida se sembraría como «preexistente» y no se
  avisaría nunca.
- **Fail-open**: sin fichero, JSON corrupto, sin `pid` o con el pid muerto, responde «no estoy jugando» y
  el trabajo se hace. Degradar a «la congelación no funciona» es visible; «los escáneres no vuelven a
  correr» no. Por eso `gamingState.ts` escribe también el pid de AGS y `initGamingState()` reescribe el
  fichero al arrancar (los pid se reciclan).
- **Sin forks en el camino caliente**: el flag se lee con un redirect builtin + regex, no con `jq`. El ajuste
  `gamingFreeze` de `preferences.json` (ausente = activado; interruptor en Ajustes > Juegos, oculto si el escáner está apagado) sí usa `jq`, cacheado
  30 s y leído en vivo: apagarlo descongela en ≤30 s sin reiniciar monitores. **En bash no se lee con
  `.gamingFreeze // true`**: el `//` de jq trata un `false` literal como ausente; va con `if has(…)`.

## Segundo motivo: modo ahorro

La lista congelada es la misma: con la batería baja el mantenimiento cuesta autonomía (`smartctl` despierta
discos, `updates-monitor` enciende la radio). **Bash no rederiva «¿estoy en ahorro?»**: AGS lo publica ya
combinado como `powerSaveFreeze` en el mismo `runtime-state.json` (ahorro activo **y** el interruptor
Ajustes > Energía > «Reducir procesos en segundo plano», `freezeBackground` en
`~/.config/power-save/config.json`, ausente = activado; lo escribe `gamingState.ts` suscrito a
`powerState.ts`). Mirar `/sys/class/power_supply` a mano falló: lista también la pila del ratón, que
reporta `Discharging` para siempre. Una sola fuente de verdad evita la discrepancia entre Ajustes y el
gate. Mismo fichero porque se reescribe entero en cada cambio y dos escritores se pisarían.

**Son dos interruptores**: `gamingFreeze` gobierna solo el motivo «juego»; apagarlo no apaga el del
ahorro, ni al revés. El bucle de espera **relee ambos motivos** en cada vuelta: salir del ahorro o
desactivar el ajuste descongela en ≤`GAMING_GATE_POLL` (10 s) sin reiniciar nada.

## `GAMING_GATE_SLEEP`

Permite atender eventos durante la pausa: `updates-monitor` usa `esperar_mantenimiento` (lee su pipe de
paquetes y retira avisos sin sincronizar repositorios). El valor por defecto `sleep` se resuelve con el
builtin `read -t`, sin hijos y con señales inmediatas; solo el respaldo sin vigilancia usa `blocking sleep`,
para que bash no difiera el SIGTERM del interruptor maestro mientras espera a `/usr/bin/sleep`.
