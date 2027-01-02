# Modo ahorro de energía

El modo ahorro reduce consumo cuando la batería está baja. AGS deriva `powerSaveActive` del estado
de UPower y del umbral configurado en Ajustes > Energía. El
usuario también puede forzarlo desde esa sección; el forzado se mantiene en `~/.config/power-save/config.json`
hasta que el inicializador lo restablece al arrancar una sesión nueva. En equipos sin batería no se activa
por nivel de carga, aunque sí puede forzarse.

La página de Ajustes permite configurar el umbral, el brillo objetivo, el refresco y qué medidas se aplican.
Las medidas que cambian el aspecto o el comportamiento del sistema nacen desactivadas salvo que se indique
lo contrario. La batería se lee en `ags/servicios/energia/fuenteBateria.ts` y el estado común vive en `powerState.ts`.

## Medidas

| Medida | Efecto al activar ahorro | Relación y referencia |
|---|---|---|
| Brillo | Reduce el brillo con un objetivo fijo o una reducción relativa. Respeta cambios manuales y recupera el valor anterior. | [Brillo](brillo.md) |
| Inactividad | Sustituye temporalmente los tiempos de apagar pantalla, bloquear y suspender por los valores elegidos para ahorro. | [Inactividad](inactividad.md) |
| TLP automático | Aplica la configuración TLP de ahorro mientras `powerSaveActive` está activo. El perfil SAV y el modo de GameMode se coordinan aparte. | [TLP](tlp.md) |
| Transparencia de paneles | Hace opacas las superficies translúcidas del shell para reducir composición y blur en Hyprland. | `opacidadAhorro.ts` |
| Opacidad de ventanas | Fuerza a opaco el contenido de ventanas inactivas de Hyprland. | [Opacidad de ventanas](../ventanas/opacidad.md) |
| Frecuencia de refresco | Baja los monitores a la frecuencia configurada mientras dura el ahorro. | `ags/servicios/energia/refrescoAhorro.ts` |
| Trabajo de fondo | Pausa sondeos de mantenimiento que no necesitan ejecutarse durante el ahorro. | [Puerta de juego](../juegos/README.md) |
| Elementos visuales opcionales | Puede desmontar la píldora de Spotify, pausar la vista previa de escritorios, sustituir la onda de Spotify por una animación ligera, pausar filtros de notificaciones y ocultar la mascota. | Preferencias de Ajustes > Energía |

Las medidas no son equivalentes: brillo, inactividad, TLP y refresco aplican cambios del sistema; las de
interfaz y trabajo de fondo reducen actividad del shell. Cada una tiene su interruptor y algunas requieren
un backend disponible. La opacidad de paneles y ventanas es opcional porque cambia de forma visible la
apariencia del escritorio.

## Cómo se coordinan

`powerSaveActive` es el estado derivado que consumen los servicios. Las acciones del sistema reaccionan a
sus transiciones y no repiten comandos mientras el estado siga igual. Un cambio manual de brillo hace que
el servicio ceda el control; los tiempos generales de inactividad se conservan aparte de los valores
impuestos durante ahorro.

La suspensión falsa tiene su propio ciclo de vida y puede combinarse con el modo ahorro. Sus indicadores
se agregan a los estados de suspensión del shell; al terminar, sigue vigente el ahorro por batería si aún
corresponde. GameMode manual y modo ahorro se excluyen: al activar uno se desactiva el otro. La detección
automática de juegos solo pausa trabajo del shell y no registra GameMode. La coordinación del perfil TLP con modo ahorro, suspensión falsa y GameMode está documentada
en [TLP](tlp.md). El diseño completo de la suspensión falsa está en [su guía](../../suspension-falsa.md).

El estado `backgroundJobsSuspended` se publica para los scripts y servicios que necesitan pausar trabajo
prescindible. La detección de juego y el modo GameMode son estados distintos: detectar una ventana de juego no
registra GameMode, y este se activa desde su control manual.

## Operación

- Ajusta el umbral y las medidas desde Ajustes > Energía.
- Para probar las medidas sin depender del nivel de batería, activa «Forzar modo ahorro»; el inicio de una
  sesión nueva borra ese forzado.
- El clic derecho sobre el icono de ahorro de la barra lo desactiva, también la activación por batería
  baja, hasta que AGS vuelva a arrancar (forzarlo a mano retira esa excepción).
- Si un cambio visible no te conviene, desactiva su medida individual. El perfil SAV de TLP puede seguir
  activo independientemente de la conmutación automática Normal/Ahorro.
- Para configurar la respuesta a inactividad, botón de encendido y tapa, consulta [Inactividad](inactividad.md),
  [Botón de encendido](boton-encendido.md) y [Tapa](tapa.md).
