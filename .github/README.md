# GiGi-shell

**→ Full feature list: [`GiGiShell/docs/caracteristicas.md`](../GiGiShell/docs/caracteristicas.md)**

Personal dotfiles for a full Arch Linux desktop, managed as a **bare git repo**
(`~/.local/share/gigishell/repo.git`, plus a `gigishell` alias for developers) whose work-tree is `$HOME`: every versioned file lives at its
real, final path in the home directory. No stow, no copying. It is deliberately **not** called
`~/.dotfiles`, so it can live next to your own dotfiles bare repo without touching it.

The centerpiece is **[GiGiShell](../GiGiShell/)**: a complete Hyprland/Wayland desktop (custom AGS
shell, a Lua Hyprland config, a set of small **Rust** binaries and background daemons for security,
power and USB safety). Everything else in this repo is the shell/terminal layer it runs on top of.

---

## 📦 Quick install (Arch Linux / CachyOS)

One command bootstraps the whole machine: packages, this repo checked out into `$HOME`, every
symlink GiGiShell needs, and the `/etc` fragments that require root:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | bash
```

Running it again **updates** an installed machine (fetches, fast-forwards, re-verifies symlinks).
Options and variables are listed at the top of
**[`GiGiShell/install.sh`](../GiGiShell/install.sh)**; what gets installed is in
**[GiGiShell/README.md](../GiGiShell/README.md)**, and the step-by-step guide and troubleshooting are in
**[GiGiShell/docs/SETUP.md](../GiGiShell/docs/SETUP.md)**.

**Rust is required.** The installer sets up `rustup` if `cargo` is missing and compiles every Rust
component into `~/.local/bin` (`gigishell-eventd`, `-almacenamiento`, `-brillo`, `-notif-respaldo`,
`-vista-escritorio`, `-transicion-fondo`, plus the optional file-protection daemon).**TODAY**, there is no
shell or TypeScript fallback (they were removed to facilitate maintenance): a binary that fails to build is reported in the final summary with what
stops working, and `GiGiShell/bin/preflight.sh --installed` flags a missing or outdated one.

## ❓ What the installer asks

Press Enter to take the default. Running it again offers your previous choice for the profiles, wallpapers, fastfetch
images, developer files, docs and native binaries.

| Question | Default | If you say yes (or pick it) |
|---|---|---|
| Kitty and Firefox profile | `auto` | `laptop` or `desktop` can be forced instead of detecting it. |
| Prepare hibernation? | no | Creates a swapfile of several GiB and edits the boot setup (GRUB). |
| Install the wallpapers? | yes | Without them you get a plain default background. |
| Install the fastfetch images? | yes | One shown at random in each terminal. Without them you get your distro's ASCII logo. |
| Will you develop GiGiShell? | no | Adds `~/.github/`, `GiGiShell/tests/` and the `gigishell` command. Not needed to use the desktop. |
| Install the documentation? | yes | Keeps `GiGiShell/docs/` on your machine. |
| Build binaries optimized for this CPU? | no | Tunes the Rust tools for this CPU; those binaries will not run on another PC. |
| Replace your power manager with TLP? | no | Only on laptops that already run another one. |
| Which AUR helper? (`yay` / `paru`) | `yay` | Only if you have neither. |
| Change your shell to Zsh? | yes | Only if your login shell is something else. |

**It also does these without asking**, so read them first:

- Upgrades the whole system (`pacman -Syu`) while installing the dependencies.
- Moves your files that are in the way to `~/.gigishell-backup-<date>/`.
- Enables SDDM if you have no other login manager, and by default **signs you into Hyprland without a password**. Use
  `SDDM_AUTOLOGIN=0` to keep the password prompt (see below).
- On laptops with no other power manager, installs and enables TLP.
- Hands the power button to Hyprland instead of letting it shut the machine down.

To require a password at login:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | SDDM_AUTOLOGIN=0 bash
```

## 🏠 What it leaves in your home directory

Everything is kept out of the root of `$HOME` except what a tool requires to be there:

| Path | What it is |
|---|---|
| `~/GiGiShell/` | All the code and docs of the desktop. |
| `~/.local/share/gigishell/repo.git/` | The bare repo (the `.git` directory). |
| `~/.github/` | **Developers only.** This page, the license, the contributor notes and the issue templates. GitHub only reads it from the repo root, which here is `$HOME`. |
| `~/.zshenv` | Generated locally, never versioned. Only sets `ZDOTDIR` and hands over to `~/.config/zsh/.zshenv`. |
| `~/.bashrc` | Generated locally, never versioned. Loads the shared config in `~/.config/bash/bashrc`. |
| `~/.config/…` | Plain dotfiles (below) and symlinks to the components inside `GiGiShell/`. |

What it deliberately does **not** ship or touch:

- **`~/.gitconfig`** (your name, email and credential helpers) is never versioned and never
  overwritten. Neither is `~/.git-credentials`.
- **The ignore rules** for `$HOME` live in `GiGiShell/gitignore-home`, loaded through
  `core.excludesFile` (set by the installer), so there is no `~/.gitignore` either. Rules for the
  code itself are in `GiGiShell/.gitignore`.
- **Per-machine files** (the active Kitty and Firefox profile, shell files with machine-specific
  paths, command history) are generated or selected locally and ignored by git.
- **Collisions are backed up.** If a file you already own is in the way, the installer moves it to
  `~/.gigishell-backup-<date>/` before linking. A local `.bashrc`/`.zshenv` that does not load the
  shared config is replaced by the installer and kept in that backup; running
  `GiGiShell/bin/link.sh` or `shell-local.sh` without `--force` leaves it alone.

Credentials and user state (`~/.config/gigishell/`, Spotify and Google Calendar credentials) live
outside the repo and are never versioned.

## 🗂️ Dotfiles in `.config/`

Plain dotfiles for zsh (the daily driver), fish, bash, Kitty, Firefox, fastfetch, MangoHud and
Dolphin. Kitty and Firefox pick a laptop or desktop profile on their own. Everything Hyprland/AGS
lives under `GiGiShell/` and is symlinked into `~/.config` by the installer.

Your own pictures go in `GiGiShell/Wallpapers/` (wallpapers) and `.config/fastfetch/images/` (terminal logo), loose or in
subfolders. The ones that ship with the repo stay in `!PROPIOS-SHELL/` inside each folder, and updating with the
installer never deletes or replaces what you already have there.

Details: the header of [`bin/shell-local.sh`](../GiGiShell/bin/shell-local.sh) (shells) and
[`anadir-perfiles-por-equipo.md`](../GiGiShell/docs/anadir-perfiles-por-equipo.md) (per-machine profiles).

## 🔒 Safety checks

A pre-push hook (`GiGiShell/.githooks/pre-push`, enabled by the installer) checks every tracked file by
its real type and, if ClamAV is installed, scans it, so a stray binary or macro document can't slip
into the repo. There is no CI: before sending a pull request (answer yes to "Will you develop GiGiShell?" to get the tests), run `GiGiShell/bin/preflight.sh` and `GiGiShell/tests/ejecutar.sh`.
Details in [`DEVELOPMENT.md`](DEVELOPMENT.md).

## 📄 License

Do whatever you want with this. The code is released under the [0BSD license](LICENSE): use, copy,
modify and distribute it for any purpose, with no attribution required and no warranty.

The exception is what isn't mine: the sounds in `GiGiShell/audio/` (CC-BY / CC-BY-SA, credits in
[`GiGiShell/audio/README.md`](../GiGiShell/audio/README.md)), the wallpapers in
`GiGiShell/Wallpapers/` and the images in `.config/fastfetch/images/` keep the license of their authors.

## 📖 More documentation

- **[`GiGiShell/README.md`](../GiGiShell/README.md)**: the desktop itself (features, installation,
  performance numbers).
- **[`GiGiShell/docs/SETUP.md`](../GiGiShell/docs/SETUP.md)**: full install walkthrough and
  troubleshooting.
- **[`GiGiShell/CLAUDE.md`](../GiGiShell/CLAUDE.md)** and
  **[`GiGiShell/ags/CLAUDE.md`](../GiGiShell/ags/CLAUDE.md)**: architectural notes on *why* things
  are built the way they are.
- **[`DEVELOPMENT.md`](DEVELOPMENT.md)**: repo-maintenance notes (the hook, mainly).
