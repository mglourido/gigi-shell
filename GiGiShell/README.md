# GiGiShell

**→ Full feature list: [`docs/caracteristicas.md`](docs/caracteristicas.md)**

A personal, daily-driven **Hyprland** desktop for Arch Linux / CachyOS: a custom **AGS v2 (Astal)**
shell, a **Lua** Hyprland config, small **Rust** binaries and a set of quiet background daemons
that handle security, power, USB safety and wallpapers, so the desktop stays fast, pretty and out
of your way.

It is not a "here's my `hyprland.conf`" rice but a small **operating layer** on top of Hyprland:
real services with state, a real settings app, real safety nets. Everything lives in this one
repository and is deployed to your `$HOME` with symlinks.

![Hyprland](https://img.shields.io/badge/Hyprland-0.57-58e1ff?logo=wayland&logoColor=white)
![AGS](https://img.shields.io/badge/AGS-v2%20(Astal)-blueviolet)
![Shell](https://img.shields.io/badge/Config-Lua-2c2d72?logo=lua)
[![License](https://img.shields.io/badge/license-0BSD-lightgrey)](../.github/LICENSE)

---

## ✨ What you get

### A shell built from scratch
- A **bar** with live desktop thumbnails, a Spotify widget with an audio-reactive waveform, system
  tray and resource indicators.
- **Orion**, a native launcher and command palette: app search, a path explorer, a keybinds browser
  that reads the *live* Hyprland config, clipboard history, wallpaper themes.
- A full **Settings app** (display, input, power, security, region, notifications, storage…), a
  **notification center** with a rule engine, calendar with alarms and timers, OSDs and a power menu.
- Spotify and Google Calendar integrations, with credentials kept outside the repo.

→ How it is built: [`ags/CLAUDE.md`](ags/CLAUDE.md)

### Hyprland, entirely in Lua
- **One broken module can't take down your keybinds**: it reports on screen and the rest still loads.
- **Smart window placement**, a **per-desktop window cap** with overflow to the next free desktop,
  and apps that always open on the desktop you launched them from.
- **Live settings**: the Settings app writes JSON and the Lua config reads it on every reload, so a
  `hyprctl reload` never loses your resolution, refresh rate or scale.
- GPU profiles per machine, colorblind filters, a "home" desktop, and a game detector.

→ [`docs/hypr-estructura.md`](docs/hypr-estructura.md), [`docs/hyprland-modulos/`](docs/hyprland-modulos/README.md), [`docs/deteccion-juegos.md`](docs/deteccion-juegos.md)

### Rust for everything that must not die
Heavy or concurrent work, and anything that has to survive a shell crash, is a compiled binary: the
**security monitor**, disk analysis and cleanup, **brightness keys and notifications that keep
working with AGS down**, live desktop thumbnails, animated wallpaper transitions, and an optional
root file-protection daemon (BPF LSM).

→ [`bin/CLAUDE.md`](bin/CLAUDE.md)

## 📏 Size of the repository

- Total lines (excluding images): **178,725**
- Documentation lines (.md): **9,430**
- Test lines (.test*): **21,134**
- Real code lines (excluding docs, tests, lock files, log files...): **136,053**

### Security that stays out of the way
- Kernel, journal and file watchers for OOM kills, panics, disk errors, privilege escalations,
  sudo/SSH events, tampering with `/etc` and failing drives.
- A **Downloads scanner** that is event-driven (no polling), ClamAV-scans every new file and offers
  to launch new executables **sandboxed** with Firejail.
- **Optional VirusTotal lookup** (free API key): files are checked by hash first, largest first, and
  ClamAV scans whatever VirusTotal has no verdict on. Files are never uploaded.
- **ClamAV with no timers**: signatures are checked once at login and updated only if missing or old.
- **USB safety** against copies that "finished" but didn't, plus a **boot health check** that stays
  silent when everything is fine.

### It adapts to the machine
- **Laptop or desktop**: Kitty and Firefox pick a low-power or a responsive profile by themselves,
  and the GPU profile is detected at install time.
- **Power**: switchable TLP profiles, a "gaming gate" that freezes expensive background scans while a
  game has focus, and a "Wake Up" mode that keeps the machine awake for a chosen time.
- **Wallpapers** by time of day, with scheduled groups and animated transitions. Video wallpapers
  (mp4, webm, mkv, gif…) loop through mpvpaper and work with everything else: schedule, accent, transitions.
  Each wallpaper can opt out of the accent or pin its own accent colors, and has its own image correction
  (brightness, contrast, saturation, gamma, hue, temperature, blur); videos also get speed, an fps cap and volume.

→ [`docs/anadir-perfiles-por-equipo.md`](docs/anadir-perfiles-por-equipo.md), [`docs/suspension-falsa.md`](docs/suspension-falsa.md)

---

## 📊 Light on resources

Almost everything is event-driven (inotify, D-Bus, Hyprland callbacks) instead of polling. A real
snapshot from the author's daily desktop (12-thread CPU, 16 GB RAM, one 2560×1440 @ 240 Hz display):

| Metric | Value |
|---|---|
| Boot to graphical session | **~12 s** userspace (`systemd-analyze`, firmware and kernel excluded) |
| AGS shell memory (RSS) | **~240 MB** with the bar, Orion, notifications and every service running |
| Idle CPU with the shell and ~15 background daemons | **< 1–2%** |

Every optional daemon is a switch in Settings, so your numbers depend on what you leave on.

---

## 📦 Install

On Arch Linux or CachyOS, one command on a fresh machine:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | bash
```

It installs the packages, checks the repo out into `$HOME` (backing up anything in the way), links
every config, sets up the few `/etc` pieces that need root, builds the Rust binaries (installing
`rustup` if needed), and picks the right Kitty, Firefox and GPU profile. Run it again on an
installed machine and it offers a quick update: it keeps your choices and only rebuilds what changed.

It asks before the optional parts (wallpapers, fastfetch images, docs, developer files, hibernation and more). It also upgrades the
system and, by default, sets SDDM to sign you in without a password:
[read what it asks and does](../.github/README.md#-before-you-run-it) before running it.

Options and variables are listed at the top of [`install.sh`](install.sh). The step-by-step guide
and troubleshooting are in [`docs/SETUP.md`](docs/SETUP.md).

Your data and credentials (`~/.config/gigishell/`: Spotify, Google Calendar, preferences) live
outside the repo and are never versioned.

## ⚠️ Before you install

This is a **personal** rice, tuned to my own two machines. It installs cleanly on a fresh
Arch/CachyOS box, but expect to spend a little time in Settings choosing your GPU profile, region and
cursor theme. Issues and questions are welcome, but this isn't a general-purpose, distro-agnostic
rice project.

Maintainer notes and the reasons behind each design choice: [`CLAUDE.md`](CLAUDE.md).
