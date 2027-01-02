# CLAUDE.md — Energía

Parte de la guía de `ags/` (mapa de áreas en [`ags/CLAUDE.md`](../../CLAUDE.md)). Comportamiento general y uso: [`docs/hyprland-modulos/energia/README.md`](../../../docs/hyprland-modulos/energia/README.md).

## Mapa de módulos

- `fuenteBateria.ts` — única puerta de AGS a `AstalBattery`: lecturas planas y suscripciones con función de baja. Una vista no llama a `AstalBattery.get_default()` ni retiene el objeto GI.
- `powerConfig.ts` — forma, valores por defecto y saneado de la configuración de ahorro; puro y con test.
- `powerState.ts` — configuración y estado derivado de ahorro y suspensión falsa.
- `brilloAhorro.ts`, `tlpAuto.ts`, `tlpPerfil.ts`, `opacidadAhorro.ts`, `opacidadVentanas.ts`, `refrescoAhorro.ts` — medidas del ahorro y coordinación de perfiles.
- `botonEncendido.ts` — estado y diagnóstico del botón físico. Comportamiento: [`boton-encendido.md`](../../../docs/hyprland-modulos/energia/boton-encendido.md).
- `tapaPortatil.ts` — estado y diagnóstico de la tapa. Comportamiento: [`tapa.md`](../../../docs/hyprland-modulos/energia/tapa.md).
- `gamingState.ts` — publica el estado de juego y ahorro para los scripts del sistema.
- `modulos/cuenta-atras/` — overlay de confirmación de apagado, reinicio, suspensión e hibernación; comportamiento: [`boton-encendido.md`](../../../docs/hyprland-modulos/energia/boton-encendido.md).

## Invariantes de implementación

- `powerState.ts` es dueño del archivo de configuración de ahorro; los servicios consumen sus estados derivados.
- `gamingState.ts` es el escritor de `runtime-state.json`; no añadas un segundo escritor desde otro servicio.
- Las variables CSS de opacidad de paneles deben tener una superficie `lamina()` correspondiente. La opacidad de ventanas se publica también para que `ventanas.lua` pueda aplicarla al recargar Hyprland.
- `tlpAuto.ts` y `tlpPerfil.ts` coordinan la configuración temporal y el perfil TLP. Mantén su orden de inicialización documentado en [`tlp.md`](../../../docs/hyprland-modulos/energia/tlp.md).
