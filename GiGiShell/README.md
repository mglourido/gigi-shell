# GiGiShell

## Features

```
GiGiShell
├── Barra
│   ├── Escritorios con miniatura en vivo (binario Rust)
│   ├── Widget de Spotify con ondas reactivas (opcional: cuenta + cava)
│   ├── Bandeja del sistema
│   ├── Indicadores: batería, RAM, temperatura, disco, red, Bluetooth, audio, micrófono
│   ├── Indicadores: actualizaciones, USB, cámara, grabación/captura de pantalla, gestos, alarma
│   ├── Menú del logo Arch
│   └── Mantener despierto (Wake up)
├── Orion (lanzador)
│   ├── Buscador avanzado de apps y ejecutables
│   ├── Favoritos, historial y apps en juego
│   ├── Navegador de atajos (lee el Lua en vivo)
│   ├── Cambiador de temas y fondos (franjas horarias, grupos)
│   ├── Desinstalar apps
│   └── Estadísticas del sistema
├── Buscador rápido de apps (Rofi)
├── Panel de emojis
├── Portapapeles con historial y miniaturas
├── Ajustes rápidos: Wi-Fi, Bluetooth, audio, pantalla, cámara
├── Notificaciones (muy avanzadas)
│   ├── Panel agrupado + historial
│   ├── Motor de reglas: coincidir, reescribir, silenciar
│   ├── Popups, sonidos y duración por app
│   ├── No molestar automático
│   ├── Skin propio para avisos del sistema
│   └── Respaldo con AGS caído (binario Rust)
├── Calendario
│   ├── Eventos con avisos
│   ├── Google Calendar (opcional)
│   ├── Alarmas
│   ├── Temporizador
│   └── Cronómetro
├── OSD de volumen, brillo y micrófono
├── Menú de energía + cuenta atrás
├── Vista de escritorios (SUPER+Tab)
├── Fondos
│   ├── Franjas horarias y grupos programados
│   ├── Acento adaptativo al fondo
│   ├── Transición «contagio» (binario Rust)
│   └── Transición «perfil» con IA de recorte BiRefNet (opcional, ~7,5 GB de RAM al prepararla)
├── Ajustes
│   ├── Cuenta: foto de perfil, inicio de sesión automático
│   ├── Idioma, región, fecha y hora, ubicación
│   ├── Pantalla: resolución, Hz, escala, VRR, luz nocturna, horarios
│   ├── Inactividad: apagar pantalla, bloquear, suspender, hibernar
│   ├── Personalización: diseño, comportamiento, acento, daltonismo
│   ├── Wallpapers
│   ├── Ratón, touchpad y teclado
│   ├── Impresoras
│   ├── Cámara (opcional) y modo gestos (opcional)
│   ├── Energía: perfiles TLP, modo ahorro, hibernación, tapa, botón de encendido
│   ├── Juegos: optimización del shell, congelar tareas de fondo
│   ├── Orion
│   ├── Portapapeles
│   ├── Apps al inicio
│   ├── Apps predeterminadas
│   ├── Almacenamiento y liberar espacio (limpieza avanzada, autolimpieza)
│   ├── Notificaciones
│   ├── Seguridad
│   │   ├── Vigilancia de eventos
│   │   ├── Escaneos y firmas de antivirus
│   │   └── Protección de archivos (opcional, apagada de fábrica)
│   ├── Supervisión y sistema
│   └── Atajos de teclado
├── Seguridad
│   ├── Monitor de eventos (binario Rust)
│   ├── Antivirus ClamAV
│   ├── Escáner de Descargas
│   ├── Lanzador aislado (Firejail)
│   ├── Protección de archivos (BPF LSM, opcional)
│   ├── Diálogo de contraseña de root (polkit)
│   └── Bloqueo de pantalla (hyprlock)
├── USB seguro
│   ├── Regla udev contra copias a medias
│   ├── Avisos de conexión sin duplicados
│   ├── Expulsar y reparar
│   └── Autoreparación del sistema de archivos
├── Energía
│   ├── Perfiles TLP conmutables
│   ├── Modo ahorro
│   ├── Suspensión e hibernación
│   ├── Tapa del portátil
│   └── Congelar tareas al jugar
├── Ventanas
│   ├── Reparto inteligente
│   ├── Tope por escritorio
│   ├── Anclaje al escritorio de origen
│   ├── Escritorio ancla
│   ├── Steam single-instance
│   └── Detección de juegos
├── Captura y grabación de pantalla
├── Brillo (respaldo Rust con AGS caído)
├── Comprobación de arranque
├── Perfiles por equipo (laptop/desktop): Kitty, Firefox, GPU
├── Tema oscuro de apps KDE/Qt
└── Instalador, symlinks y preflight
```

A personal, daily-driven **Hyprland** desktop for Arch Linux / CachyOS — a full rice built
from scratch: a custom **AGS v2 (Astal)** shell, a **Lua-native Hyprland config**, a set of small
**Rust** binaries, and a pile of background daemons that quietly handle security, power, USB safety,
wallpapers and more so the desktop stays fast, pretty and out of your way.

This is not a minimal "here's my `hyprland.conf`" rice — it's a whole small **operating layer**
on top of Hyprland: real services with JSON state, real settings UI, real safety nets. Everything
lives in this one repository and is deployed to your `$HOME` via symlinks, dotfiles-style.

> Built and maintained for my own machines (one laptop, one desktop). It's opinionated and
> personal, but designed to be readable, documented, and safe to install on a fresh box.

![Hyprland](https://img.shields.io/badge/Hyprland-0.56-58e1ff?logo=wayland&logoColor=white)
![AGS](https://img.shields.io/badge/AGS-v2%20(Astal)-blueviolet)
![Shell](https://img.shields.io/badge/Config-Lua-2c2d72?logo=lua)
![License](https://img.shields.io/badge/license-personal--use-lightgrey)

---

## ✨ Features

### The shell (AGS v2 / Astal, TypeScript + JSX for GTK4)
- Custom **bar** — workspaces (with live desktop icons and drag-aware repositioning), a Spotify
  widget with an FFT audio-reactive waveform (via `cava`), system tray, resource indicators
  (battery, RAM, temperature, disk, updates, screencast, USB).
- **Orion** — a from-scratch application launcher / command palette (à la Rofi, but native to the
  shell): app search, keybinds browser (parses the *live* Hyprland Lua config, loops and all),
  calculator, clipboard history, wallpaper themes, favorites.
- **Settings app** ("Ajustes") — a full native settings surface: Display (resolution/Hz/scale/VRR
  per monitor), Devices (pointer/cursor theme, input), Personalization (gaps/animations,
  window-desktop behavior), Power (TLP profile switch, power-save thresholds, Wake Up), Security
  (ClamAV signature updates, sandboxed launching, per-category monitor toggles), Account (profile
  photo), Region (date/time/locale), Notifications (rule engine), Calendar & Clock (events, alarms,
  timer, stopwatch).
- **Notification center** with a small rule engine (match/rewrite/mute by app, urgency, hint) and
  a distinct "system" skin for background-script alerts.
- Spotify and Google Calendar integrations, authenticated once via helper scripts, credentials kept
  outside the repo.

### The compositor (Hyprland, config fully in **Lua**, hyprlang retired from this repo)
- Since Hyprland 0.55, hyprlang is deprecated in favor of Lua. This rice fully embraced that:
  every module (`env`, `monitores`, `input`, `ventanas`, `animaciones`, `reglas`, `keybinds`,
  `autostart`, …) is Lua, loaded through a small `util.carga()` wrapper so **one broken module
  can't take down your keybinds** — it logs on-screen and every other module still loads.
- **Per-machine GPU profiles** (hybrid laptop / desktop NVIDIA / …), selected by a one-line local
  file, never committed.
- **Live display/device settings**: the Settings app writes JSON, the Lua config reads it on every
  reload — no more codegen, no more escaping bugs, no more losing your 240 Hz + 1.25 scale on a
  stray `hyprctl reload`.
- **Smart window placement**: new windows get a pre-selected split axis/side based on cursor
  position and the target window's shape, so opening a 5th terminal doesn't leave you with a
  120 px sliver. Dragging a window into a tight spot resizes its neighbor just enough instead of
  crushing it.
- **Per-desktop window cap** with automatic overflow to the next free desktop, arbitrated against
  window *anchoring* (apps that launch always land on the desktop you launched them from, even if
  you've since switched away).
- **App-open desktop scan**: for the first 30 s of a session, jumps you to wherever your
  autostart/session-restore windows actually landed.
- **`SUPER` doesn't leak into apps** — every unbound `SUPER+key` combo is captured as a no-op
  (generated by a loop, not a hand-maintained 335-line file).
- Anchor-desktop workspace (go-to/return-to a "home" desktop), gaps/border toggle, colorblind
  filters, compacting desktop IDs — all exposed as instant keybinds or shell toggles.

### Rust binaries (`eventd/`, `almacenamiento/`, `brillo/`, `notif-respaldo/`, `vista-escritorio/`, `transicion-fondo/`, `guardian/`)
Everything that is heavy, concurrent or must survive a shell crash is a compiled binary installed to
`~/.local/bin` (the root guardian goes to `/usr/local/bin`). **Rust is required — there is no shell/TypeScript fallback for any of them.**
- **`gigishell-eventd`** — the security monitor (see below), one supervised process.
- **`gigishell-almacenamiento`** — disk analysis and cleanup behind Settings > Storage; the
  estimate shown is computed by the same planner that deletes.
- **`gigishell-brillo`** and **`gigishell-notif-respaldo`** — safety nets that work while AGS is
  down: brightness keys, and notifications saved via D-Bus activation and replayed when AGS returns.
- **`gigishell-vista-escritorio`** and **`gigishell-transicion-fondo`** — live desktop thumbnails
  (bar and `SUPER+Tab`) and animated wallpaper transitions; if the transition fails the wallpaper
  still changes with a plain fade.
- **`gigishell-guardian`** — optional root file-protection daemon (BPF LSM + fanotify), installed
  **off**; needs `clang`, `bpftool` and a kernel with BPF LSM.

### Background safety & maintenance daemons (`hypr/scripts/`)
- **Security monitor** (`gigishell-eventd`) — kernel/journal/file watchers for OOM kills, panics, disk I/O errors,
  hardware errors, unsigned kernel modules, privilege escalations (with a curated allow-list so
  GameMode doesn't spam you), sudo/SSH auth events, `/etc/passwd`-class file tampering, SMART
  failures, failed systemd units.
- **Downloads scanner** — event-driven (inotify, not polling), content-hash deduplicated, flags new
  executables with a **"launch sandboxed"** action (Firejail + ClamAV pre-scan), and ClamAV-scans
  every new file, with battery/power-save/gaming-aware pausing.
- **ClamAV signature management** from the Settings UI — see freshness, update on demand, and a
  single "refresh signatures at login" toggle. **No periodic service and no timer of any kind**:
  signatures are checked once when the session starts and downloaded silently only if they are
  missing or over a day old, all via a tightly-scoped root helper (no interactive `sudo`, no shell
  escalation). Mid-session, a scanner that finds no engine offers a one-click fix instead of pulling
  200 MB behind your back.
- **USB safety** — a udev rule fixes the real root cause of "my USB copy said done but wasn't"
  (`vm.dirty_ratio` letting writeback lag behind the progress bar) for removable storage only, plus
  smart connect/disconnect notifications that de-duplicate composite/hub devices, and safe
  auto-repair of dirty filesystems at the one moment it's actually safe to do so.
- **Boot health check** — one pass at login: hardware-aware (only checks what's actually present),
  battery wear vs. design capacity, previous-boot suspend/hibernate failures, deduplicated kernel
  errors, silent when everything's fine.
- **Power management** — adaptive-interval battery/temperature/RAM monitors (near-zero forking on
  the hot path), a switchable TLP profile (Normal/Power-save) applied via a locked-down root
  helper, a "gaming gate" that freezes expensive background scans (SMART, updates, unit checks)
  while a game has focus or the battery is low, and a "Wake Up" feature that vetoes idle
  suspend/lock/DPMS for a chosen duration without ever touching your saved hypridle timers.
- **Wallpapers** — time-of-day wallpaper slots (day/evening/night) plus independently-scheduled
  wallpaper *groups* with their own 24h variant timeline, a single precisely-armed timer (no
  polling) that also survives suspend/resume via a logind signal.
- **Screen recording / screenshots** — region/window/monitor/fullscreen, toggle-based recording
  with proper MP4 finalization, always with system audio.
- **Clipboard manager** — persistent history survivable across shell restarts, image thumbnails, a
  Rofi-based picker.

### Per-machine application profiles
- **Kitty** and **Firefox** each auto-detect laptop vs. desktop (battery presence) and apply a
  tuned profile (low-power vs. responsive), overridable at install time or after.

---

## 📦 Installation

Target: **Arch Linux or CachyOS**. One command, on a fresh machine:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | bash
```

This will:

1. Install every package this rice depends on (Hyprland, AGS/Astal, hyprlock/hypridle,
   ClamAV, Firejail, TLP, and the full desktop app set) in **one transaction**. When `paru`
   or `yay` is present it drives the whole list, repo and AUR together — one confirmation,
   one dependency resolution, and AGS/Astal come as a **binary** from any repo that carries
   them (`chaotic-aur` does) instead of compiling `libastal-meta` from source.
2. Clone the bare repo into `~/.gigishell` and check it out into `$HOME` (backing up anything in the way).
3. Symlink every config into its canonical XDG path (`~/.config/ags`, `~/.config/hypr`, …).
4. Install the `/etc` fragments that legitimately need root (USB writeback udev rule, `i2c-dev`
   for DDC/CI brightness, TLP profile switch helper + sudoers rule, ClamAV update helper +
   sudoers rule, handing the power button over to Hyprland) — and kick off the ~200 MB ClamAV
   signature download **in the background**, so it overlaps with everything below.
   Rust is required: if `cargo` is missing the installer sets up `rustup`, then compiles and tests
   every binary above into `~/.local/bin`. One that fails to build does not stop the install; it is
   listed in the final summary with what stops working.
5. Select the right Kitty/Firefox profile for this machine (or force it, see below).
6. Compile the shell's SCSS, rebuild the Dolphin thumbnail cache.
7. Enable the services the desktop needs (NetworkManager, Bluetooth, and — on a laptop —
   TLP, disabling `power-profiles-daemon` first because the two fight over the same knobs).
8. Detect the GPU and write this machine's profile to `~/.config/gigishell/gpu-perfil`
   (never overwriting one you wrote yourself).
9. Run a final preflight check.

The default command runs the full installation. To change package handling, use
`install.sh --solo-paquetes` for dependencies only or `install.sh --sin-paquetes` to run the
full installation without managing packages. When piping the installer from `curl`, pass the
option with `bash -s -- --sin-paquetes`.

Useful overrides:

```sh
curl -fsSL <url> | bash -s -- --sin-paquetes     # skip package installation
curl -fsSL <url> | KITTY_PROFILE=desktop bash     # force a Kitty profile
curl -fsSL <url> | FIREFOX_PROFILE=laptop bash    # force a Firefox profile
curl -fsSL <url> | GIGISHELL_BRANCH=<branch> bash    # install a different branch
curl -fsSL <url> | ASSUME_YES=1 bash              # unattended: no confirmations at all
```

`ASSUME_YES=1` is what you want for an unattended reinstall: it silences
pacman's confirmation and, for anything that really has to be built from AUR, the
helper's PKGBUILD review prompts too.

The same command **updates** an already-installed machine: it fetches, fast-forwards the local
checkout, and re-verifies every symlink.

### After installing

A couple of one-time, per-machine choices that are intentionally **not** versioned (they're local
state, not code — see `docs/anadir-perfiles-por-equipo.md`):

- **GPU profile**: the installer detects it and writes `~/.config/gigishell/gpu-perfil` for you
  (`laptop-hibrida`, `sobremesa-nvidia`, `sobremesa-amd`, or `integrada`). It never
  overwrites a file you already wrote, so override it by hand whenever the guess is wrong.
- **Region/locale**: set once from Settings → Region (nothing is assumed on your behalf).
- **Cursor theme**: set once from Settings → Devices → Pointer, if you want a specific one.

Full step-by-step notes (including a from-scratch checklist and troubleshooting) live in
[`docs/SETUP.md`](docs/SETUP.md). Repairing or auditing symlinks on an already-installed machine:

```sh
bin/link.sh          # create/repair symlinks, never overwrites a real dir/file
bin/link.sh --check  # report-only, exit 0 if everything's fine
bin/link.sh --force  # back up whatever's in the way, then link
```

`kdeglobals` and `mimeapps.list` are **not** symlinked: they are base files installed to
`/etc/xdg/` by `install.sh` (sudo), so whatever apps save lands in the user's own
`~/.config/kdeglobals` / `~/.config/mimeapps.list`, outside the repo, while the base still applies
through the XDG cascade. After editing either one in the repo, reinstall it with
`sudo install -Dm644 ~/GiGiShell/<file> /etc/xdg/<file>`; `link.sh` warns when they differ.

### Reloading / restarting Hyprland

```sh
hyprctl reload              # apply config changes only
hyprctl reload full-reset   # actually restart Hyprland and re-run autostart
```

A plain reload does **not** re-run the autostart daemons — use `full-reset` for that, or relaunch
AGS separately when its own code changes.

---

## 📊 Performance

GiGiShell is built to stay light even with dozens of background daemons running — almost everything
is event-driven (inotify, D-Bus signals, Hyprland's Lua callbacks) rather than polling, and hot
paths avoid forking a process per tick. Numbers below are a real snapshot from the author's daily
desktop (12-thread CPU, 16 GB RAM, single 2560×1440 @ 240 Hz display), not a synthetic benchmark:

| Metric | Value | Notes |
|---|---|---|
| Boot to graphical session | **~12.0 s** userspace (`systemd-analyze`) | firmware+loader+kernel excluded — hardware/bootloader, not this rice |
| Full cold boot (firmware → desktop) | ~34.3 s | `systemd-analyze`, includes BIOS/POST |
| AGS shell memory (RSS) | **~240 MB** | full shell: bar, Orion, notification center, all services running |
| Idle CPU with shell + ~15 background daemons | **< 1–2%** | `top`, system otherwise idle |
| Compositor | Hyprland 0.56, Lua config | no legacy `hyprctl keyword`/`dispatch` parsing overhead |

Your numbers will vary with monitor count/refresh rate and how many of the optional daemons
(ClamAV downloads scanner, screencast/USB/Bluetooth watchers, etc.) you leave enabled — every one
of them is an individually toggleable switch in Settings.

Design choices that keep it this way:
- Bash monitors (`hypr/scripts/*-monitor.sh`) use builtins on the hot path and only fork out to
  `jq`/`notify-send` when there's actually something to report.
- Adaptive polling intervals (battery/temperature tighten up near a threshold, relax with margin).
- A single precisely-armed timer for wallpaper scheduling instead of periodic polling.
- A "gaming gate" and power-save-aware freezing defer expensive scans (SMART, `checkupdates`, unit
  checks) while a game has focus or the battery is low — deferred, not skipped.

---

## 🗂️ Repository layout

```
ags/            AGS v2 (Astal) shell — TypeScript/JSX, GTK4        → ~/.config/ags
hypr/           Hyprland config (Lua) + hyprlock/hypridle/hyprpaper → ~/.config/hypr
inicializador/  init.sh — restores brightness/night-light/wifi/bt/volume at login
Wallpapers/     wallpaper pool, read directly by wallpaper.sh (no symlink)
system/         files that install to /etc via sudo, never symlinked (udev, TLP, sudoers, …)
bin/            link.sh (symlink manager), profile selectors, small install helpers
docs/           setup guide and per-topic specs
```

Runtime state, preferences and secrets (`~/.config/gigishell/`, Spotify/Calendar credentials, the
profile photo, calendar events, wallpaper JSON) deliberately live **outside** this repo — nothing
personal or machine-specific is versioned.

See [`CLAUDE.md`](CLAUDE.md) and [`ags/CLAUDE.md`](ags/CLAUDE.md) for the full architectural
deep-dive (why things are built the way they are, not just what they do), and
[`docs/hypr-estructura.md`](docs/hypr-estructura.md) for the Hyprland module layout.

## 🔒 Private data

`~/.config/gigishell/spotify-creds.json` and `~/.config/gigishell/google-calendar-creds.json` are never
versioned — restore them from a secure backup or run `~/.config/ags/scripts/spotify-auth.sh` /
`google-calendar-auth.sh`. The profile photo (`~/.local/share/gigishell/face.png`, also outside the
repo) is optional too: set it from Settings → Account, and AGS shows your initials without it.

## ⚠️ Before you install

This is a **personal** rice, tuned to my own two machines. It installs cleanly on a fresh
Arch/CachyOS box, but expect to spend some time in Settings choosing your GPU profile, region and
cursor theme, and to read [`docs/SETUP.md`](docs/SETUP.md) if anything looks unfamiliar. Issues
and questions are welcome, but this isn't a general-purpose, distro-agnostic rice project.
