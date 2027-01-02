// Modelo puro de preferencias de ahorro y suspensión: valores predeterminados y lectura segura.

/** Cómo se calcula el brillo objetivo del ahorro: apuntar a un valor fijo o restar
 *  puntos al que haya en ese momento. */
export type BrilloAhorroModo = "fijo" | "relativo"

/** Un tiempo de inactividad del modo ahorro: minutos + si ese listener se usa. */
export interface TiempoAhorro { min: number; on: boolean }

export interface PowerConfig {
  thresholdPct: number         // battery % at/under which power-save turns on (0..100)
  forcePowerSave: boolean      // when true, power-save is ON regardless of battery level/charging/presence
  suspendNotifFilters: boolean // when true, notification filter timers pause during power-save
  pauseWsPreview: boolean      // when true, the workspace preview pauses during power-save
  hideSpotifyBar: boolean      // when true, the Spotify pill is unmounted during power-save
  freezeBackground: boolean    // when true, background maintenance polling freezes during power-save
  fallbackWave: boolean        // when true, the Spotify wave drops cava for its procedural animation
  hideMascota: boolean         // when true, the desktop pet window is unmounted during power-save
  opaquePanels: boolean        // when true, the shell's translucent surfaces turn fully opaque during power-save
  opaqueWindows: boolean       // when true, Hyprland's window opacity is forced to 1.0 during power-save
  reduceBrightness: boolean    // when true, screen brightness drops during power-save
  /** Cómo se calcula el brillo del ahorro. "fijo" apunta a `brightnessPct`; "relativo" resta
   *  `brightnessDropPct` PUNTOS al brillo que hubiera puesto (30 % con 10 → 20 %). El modo
   *  fijo NUNCA sube el brillo: si ya se está por debajo del objetivo, cae al cálculo
   *  relativo (ver `brilloAhorro.ts`), que es la razón de que los dos valores convivan
   *  aunque solo se edite uno. */
  brightnessMode: BrilloAhorroModo
  brightnessPct: number        // target brightness (0..100) while power-save is on, modo "fijo"
  brightnessDropPct: number    // puntos porcentuales que se restan al brillo actual, modo "relativo"
  reduceRefresh: boolean       // when true, monitors drop to `refreshHz` during power-save
  refreshHz: number            // tasa de refresco (Hz) a la que bajan los monitores durante el ahorro
  tlpAuto: boolean             // when true, the TLP config switches to "ahorro" during power-save
  tlpSav: boolean              // when true, TLP runs its power-saver (SAV) profile during power-save
  idleOverride: boolean        // when true, hypridle timeouts are replaced by the three below
  idleDpms: TiempoAhorro       // screen off
  idleLock: TiempoAhorro       // lock session
  idleSuspend: TiempoAhorro    // suspend
  /** Brillo de antes de que el ahorro lo bajara, o `null` si no hay reducción vigente.
   *  NO es un ajuste: es un APUNTE, y por eso vive en disco y no solo en RAM. El brillo es
   *  lo único de este módulo que deja residuo FÍSICO — por DDC se graba en la firmware del
   *  monitor y sobrevive al proceso, así que si AGS muere con el ahorro puesto la pantalla
   *  se queda baja para siempre y, peor, `brightness.subscribe(saveDisplayConfig)` adopta
   *  ese valor impuesto como si lo hubiera elegido el usuario y borra el real. Es el mismo
   *  fallo que documentan los apuntes de franja (`franjasPendientes`) del horario, y se cura
   *  igual: con el apunte en disco, la restauración pendiente se cobra en el arranque
   *  siguiente. Va en este fichero y no en uno propio porque se reescribe entero de una vez. */
  brightnessBefore: number | null

  // ── Suspensión falsa (docs/suspension-falsa.md) ─────────────────────────────
  // Viven aquí, y no en `suspension-falsa.json`, porque eso es ESTADO VIVO con guarda de
  // pid y esto son AJUSTES de usuario. Un fichero con dos ciclos de vida distintos acaba
  // borrándose entero cuando alguien limpia el que caduca.
  sfLock: boolean            // bloquear con hyprlock al entrar (es la puerta de salida)
  sfDnd: boolean             // No molestar mientras dure
  sfMuteNotis: boolean       // callar el sonido de las notificaciones normales
  /** Callar también alarmas / temporizador / cronómetro. Nace en FALSE a propósito: bajo el
   *  DND normal ya estarían mudas (`decidirSonido` corta el sonido con No molestar y una
   *  crítica NO se lo salta), así que si este ajuste no las dejara sonar por defecto no
   *  tendría nada que silenciar y el despertador no sonaría sin un solo aviso. Ver la
   *  sección «Alarmas, temporizador y No molestar» del documento. */
  sfMuteReloj: boolean
  sfLeds: boolean            // retroiluminación de teclado y LEDs a 0
  sfTlp: SfTlp               // perfil TLP mientras dure ("no-tocar" = no se toca ni se restaura)
  /** Perfil de `power-profiles-daemon` mientras dure. Es el HERMANO de `sfTlp` para las
   *  máquinas donde TLP no está —empezando por cualquier sobremesa, donde `tlpAvailable`
   *  es falso y la tarjeta de TLP ni se pinta—, y en esta casa es el ajuste que más vatios
   *  mueve de toda la sección: medido con RAPL en el sobremesa Intel, el paquete pasa de
   *  ~17-22 W en `performance` a ~10 W en `power-saver` con el escritorio en reposo. Ver
   *  `suspensionFalsa/perfilEnergia.ts`. */
  sfPpd: SfPpd
  sfFreezeApps: string[]     // allowlist EXPLÍCITO de apps a congelar; nace vacío
  sfSuspendMin: number       // suspender de verdad tras N minutos; 0 = nunca
  /** SUSTITUIR la suspensión real por la falsa en todo el sistema. No es un ajuste más de
   *  la suspensión falsa: cambia lo que hacen la inactividad de hypridle, el menú de energía
   *  y el botón físico de encendido. Existe porque hay equipos cuyo S3 no vuelve bien —el
   *  caso típico son los drivers de la GPU—, y ahí una suspensión que no gasta tan poco pero
   *  siempre vuelve es mejor que una que a veces deja el equipo colgado. Ver la sección
   *  «Sustituir la suspensión real» de docs/suspension-falsa.md. */
  sfSustituirReal: boolean
  sfBluetooth: boolean       // apagar el BT mientras dure
  sfMuteAudio: boolean       // silenciar el audio del sistema mientras dure
}

/** Perfil TLP durante la suspensión falsa. Solo hay tres valores porque `tlp.ts` solo
 *  conoce dos perfiles (`TlpMode`), y el tercero es no tocar nada — que es distinto de
 *  "normal": lo que no se impone tampoco se restaura al salir. */
export type SfTlp = "no-tocar" | "ahorro" | "normal"

/** Perfil de energía del sistema durante la suspensión falsa, en los nombres que entiende
 *  `powerprofilesctl`. Como en `SfTlp`, "no-tocar" no es sinónimo de "balanced": lo que no
 *  se impone tampoco se restaura al salir, así que deja pasar intacto lo que hubiera puesto
 *  el usuario (o un juego, o GNOME) sin que la suspensión falsa se lo coma.
 *
 *  `performance` NO está en la lista, y no es un olvido: este selector existe para GASTAR
 *  MENOS con el equipo desatendido. Ofrecer el perfil que gasta más sería un pie de foto sin
 *  ningún caso de uso detrás. */
export type SfPpd = "no-tocar" | "power-saver" | "balanced"
const DEFAULTS: PowerConfig = {
  thresholdPct: 15,
  forcePowerSave: false,
  suspendNotifFilters: false,
  pauseWsPreview: true,
  hideSpotifyBar: true,
  freezeBackground: true,
  fallbackWave: true,
  hideMascota: true,
  // Apagado por defecto, como el brillo y TLP: es la única medida de esta sección que
  // CAMBIA EL ASPECTO del escritorio en vez de quitar algo que sobra, y encontrarse los
  // paneles opacos sin haberlo pedido se lee como un fallo del tema, no como un ahorro.
  opaquePanels: false,
  // Apagado por defecto por lo mismo que `opaquePanels`, del que es el gemelo para las
  // ventanas del compositor: se VE (desaparece el velo de las ventanas sin foco) y una
  // medida que se ve tiene que pedirse.
  opaqueWindows: false,
  reduceBrightness: false,
  brightnessMode: "fijo",
  brightnessPct: 40,
  brightnessDropPct: 20,
  // Apagado por defecto por lo mismo que el brillo: se nota (el ratón y las animaciones
  // dejan de ir a 240 Hz) y una medida que se nota tiene que pedirse.
  reduceRefresh: false,
  refreshHz: 60,
  tlpAuto: false,
  tlpSav: true,
  idleOverride: false,
  idleDpms: { min: 2, on: true },
  // Apagado por defecto: el listener general de bloqueo también lo está en esta
  // máquina, y que entrar en ahorro empezara a pedir contraseña sería una sorpresa.
  idleLock: { min: 3, on: false },
  idleSuspend: { min: 5, on: true },
  brightnessBefore: null,
  // Regla heredada de esta sección: lo que SE VE o puede perder datos nace apagado
  // (`opaquePanels`, `opaqueWindows`, `reduceBrightness`, `tlpAuto`). El bloqueo es la
  // excepción justificada: es la puerta de salida de la función, no un adorno.
  sfLock: true,
  sfDnd: true,
  sfMuteNotis: true,
  sfMuteReloj: false,
  sfLeds: true,
  sfTlp: "no-tocar",
  // "no-tocar" por el mismo criterio que `sfTlp`, y es DELIBERADO aunque aquí cueste vatios
  // medidos: cambiar el perfil de energía del sistema es una decisión que se toma a
  // sabiendas, no un efecto colateral de estrenar la suspensión falsa. El ahorro está a un
  // clic en Ajustes > Energía y la tarjeta dice lo que gana.
  sfPpd: "no-tocar",
  sfFreezeApps: [],
  sfSuspendMin: 0,
  // Apagado por defecto y no puede ser otra cosa: cambia el comportamiento del botón de
  // encendido y de la inactividad para TODO el sistema. Es de las poquísimas opciones del
  // shell que quien la enciende tiene que saber exactamente lo que hace.
  sfSustituirReal: false,
  sfBluetooth: false,
  sfMuteAudio: false,
}


export function crearPowerConfigPredeterminada(): PowerConfig {
  return {
    ...DEFAULTS,
    idleDpms: { ...DEFAULTS.idleDpms },
    idleLock: { ...DEFAULTS.idleLock },
    idleSuspend: { ...DEFAULTS.idleSuspend },
    sfFreezeApps: [...DEFAULTS.sfFreezeApps],
  }
}

export function normalizarPowerConfig(valor: unknown): PowerConfig {
  if (valor === null || typeof valor !== "object" || Array.isArray(valor)) return crearPowerConfigPredeterminada()
  const data = valor as any
  return {
    thresholdPct: typeof data.thresholdPct === "number" ? clampPct(data.thresholdPct) : DEFAULTS.thresholdPct,
    forcePowerSave: !!data.forcePowerSave,
    suspendNotifFilters: !!data.suspendNotifFilters,
    pauseWsPreview: typeof data.pauseWsPreview === "boolean" ? data.pauseWsPreview : DEFAULTS.pauseWsPreview,
    hideSpotifyBar: typeof data.hideSpotifyBar === "boolean" ? data.hideSpotifyBar : DEFAULTS.hideSpotifyBar,
    freezeBackground: typeof data.freezeBackground === "boolean" ? data.freezeBackground : DEFAULTS.freezeBackground,
    fallbackWave: typeof data.fallbackWave === "boolean" ? data.fallbackWave : DEFAULTS.fallbackWave,
    hideMascota: typeof data.hideMascota === "boolean" ? data.hideMascota : DEFAULTS.hideMascota,
    opaquePanels: typeof data.opaquePanels === "boolean" ? data.opaquePanels : DEFAULTS.opaquePanels,
    opaqueWindows: typeof data.opaqueWindows === "boolean" ? data.opaqueWindows : DEFAULTS.opaqueWindows,
    reduceBrightness: typeof data.reduceBrightness === "boolean" ? data.reduceBrightness : DEFAULTS.reduceBrightness,
    brightnessMode: data.brightnessMode === "relativo" || data.brightnessMode === "fijo"
      ? data.brightnessMode : DEFAULTS.brightnessMode,
    brightnessPct: typeof data.brightnessPct === "number" ? clampPct(data.brightnessPct) : DEFAULTS.brightnessPct,
    brightnessDropPct: typeof data.brightnessDropPct === "number"
      ? clampPct(data.brightnessDropPct) : DEFAULTS.brightnessDropPct,
    reduceRefresh: typeof data.reduceRefresh === "boolean" ? data.reduceRefresh : DEFAULTS.reduceRefresh,
    refreshHz: typeof data.refreshHz === "number" && data.refreshHz >= 1 && data.refreshHz <= 1000
      ? Math.round(data.refreshHz) : DEFAULTS.refreshHz,
    tlpAuto: typeof data.tlpAuto === "boolean" ? data.tlpAuto : DEFAULTS.tlpAuto,
    tlpSav: typeof data.tlpSav === "boolean" ? data.tlpSav : DEFAULTS.tlpSav,
    idleOverride: typeof data.idleOverride === "boolean" ? data.idleOverride : DEFAULTS.idleOverride,
    idleDpms: leerTiempo(data.idleDpms, DEFAULTS.idleDpms),
    idleLock: leerTiempo(data.idleLock, DEFAULTS.idleLock),
    idleSuspend: leerTiempo(data.idleSuspend, DEFAULTS.idleSuspend),
    brightnessBefore: typeof data.brightnessBefore === "number"
      ? Math.max(0, Math.min(1, data.brightnessBefore))
      : null,
    sfLock: typeof data.sfLock === "boolean" ? data.sfLock : DEFAULTS.sfLock,
    sfDnd: typeof data.sfDnd === "boolean" ? data.sfDnd : DEFAULTS.sfDnd,
    sfMuteNotis: typeof data.sfMuteNotis === "boolean" ? data.sfMuteNotis : DEFAULTS.sfMuteNotis,
    sfMuteReloj: typeof data.sfMuteReloj === "boolean" ? data.sfMuteReloj : DEFAULTS.sfMuteReloj,
    sfLeds: typeof data.sfLeds === "boolean" ? data.sfLeds : DEFAULTS.sfLeds,
    sfTlp: data.sfTlp === "ahorro" || data.sfTlp === "normal" || data.sfTlp === "no-tocar"
      ? data.sfTlp : DEFAULTS.sfTlp,
    sfPpd: data.sfPpd === "power-saver" || data.sfPpd === "balanced" || data.sfPpd === "no-tocar"
      ? data.sfPpd : DEFAULTS.sfPpd,
    sfFreezeApps: normalizarListaApps(data.sfFreezeApps),
    sfSuspendMin: typeof data.sfSuspendMin === "number" && data.sfSuspendMin > 0
      ? Math.min(1440, Math.round(data.sfSuspendMin)) : 0,
    sfSustituirReal: typeof data.sfSustituirReal === "boolean"
      ? data.sfSustituirReal : DEFAULTS.sfSustituirReal,
    sfBluetooth: typeof data.sfBluetooth === "boolean" ? data.sfBluetooth : DEFAULTS.sfBluetooth,
    sfMuteAudio: typeof data.sfMuteAudio === "boolean" ? data.sfMuteAudio : DEFAULTS.sfMuteAudio,
  }
}

export function clampPct(v: number): number { return Math.max(0, Math.min(100, Math.round(v))) }

/** Un tiempo del disco, campo a campo: una clave ausente cae a su valor por defecto
 *  en vez de invalidar el objeto entero (mismo criterio que el resto de este loader). */
function leerTiempo(bruto: any, porDefecto: TiempoAhorro): TiempoAhorro {
  if (!bruto || typeof bruto !== "object") return { ...porDefecto }
  return {
    min: typeof bruto.min === "number" && bruto.min >= 1 ? Math.round(bruto.min) : porDefecto.min,
    on: typeof bruto.on === "boolean" ? bruto.on : porDefecto.on,
  }
}

/** El allowlist de apps a congelar, saneado. Cualquier cosa que no sea una cadena no
 *  vacía se descarta en vez de invalidar la lista entera: una entrada rota no puede
 *  hacer que se pierdan las demás, y aquí "perderse" significa que una app que el
 *  usuario quería congelada se queda corriendo (visible) — nunca al revés. */
export function normalizarListaApps(bruto: unknown): string[] {
  if (!Array.isArray(bruto)) return []
  const vistas = new Set<string>()
  for (const v of bruto) {
    if (typeof v !== "string") continue
    const nombre = v.trim()
    if (nombre) vistas.add(nombre)
  }
  return [...vistas]
}

