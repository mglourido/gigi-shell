# GiGi-shell

Personal dotfiles for a full Arch Linux / CachyOS desktop, managed as a **bare git repo**
(`~/.gigishell`, alias `gigishell`) whose work-tree is `$HOME`: every versioned file lives at its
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
Override variables (`KITTY_PROFILE`, `FIREFOX_PROFILE`, `INSTALL_PACKAGES`, `GIGISHELL_BRANCH`) and
a feature tour are in **[GiGiShell/README.md](../GiGiShell/README.md)**; the step-by-step guide and
troubleshooting are in **[GiGiShell/docs/SETUP.md](../GiGiShell/docs/SETUP.md)**.

**Rust is required.** The installer sets up `rustup` if `cargo` is missing and compiles every Rust
component into `~/.local/bin` (`gigishell-eventd`, `-almacenamiento`, `-brillo`, `-notif-respaldo`,
`-vista-escritorio`, `-transicion-fondo`, plus the optional file-protection daemon). There is no
shell or TypeScript fallback: a binary that fails to build is reported in the final summary with what
stops working, and `GiGiShell/bin/preflight.sh --installed` flags a missing or outdated one.

## 🏠 What it leaves in your home directory

Everything is kept out of the root of `$HOME` except what a tool requires to be there:

| Path | What it is |
|---|---|
| `~/GiGiShell/` | All the code and docs of the desktop. |
| `~/.gigishell/` | The bare repo (the `.git` directory). |
| `~/.github/` | This page, the license, the contributor notes, and issue templates. GitHub only reads it from the repo root, which here is `$HOME`. |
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

## 🗂️ What's in `.config/`

Only the pieces that are **plain dotfiles**: zsh, bash, fish, Kitty, Firefox, fastfetch, MangoHud and
Dolphin. Everything Hyprland/AGS-related lives under `GiGiShell/` and is symlinked into `~/.config` by
`GiGiShell/bin/link.sh`, since it needs more than a straight checkout (profile selection,
machine-local JSON state, `/etc` fragments). See
[`GiGiShell/docs/anadir-perfiles-por-equipo.md`](../GiGiShell/docs/anadir-perfiles-por-equipo.md) for
how per-machine variants (Kitty, Firefox) are handled.

## 🐚 Shell & terminal

- **zsh** (`.config/zsh/`) is the daily driver: Powerlevel10k prompt, fzf/eza/bat/duf wrappers,
  history-substring-search, syntax highlighting, autosuggestions, plus a small
  `functions/fish-parity.zsh` with a few fish conveniences.
- **fish** (`.config/fish/`) is CachyOS's default shell, kept in parity: same directory-jump helpers
  (`ffcd`/`ffch`/`ffe`/`ffec`), same history bindings.
- **bash** (`.config/bash/bashrc`) carries the same shared settings.
- **Kitty** picks a low-power or a responsive profile depending on whether the machine has a battery
  (laptop vs. desktop), the same mechanism Firefox's per-machine profile selector uses. Details in
  [`GiGiShell/docs/kitty-profiles.md`](../GiGiShell/docs/kitty-profiles.md).

Each shell has a shared, versioned part and a local part generated per machine; see
[`GiGiShell/docs/shell-local.md`](../GiGiShell/docs/shell-local.md).

## 🔒 Repo-wide security: the pre-push hook

A dotfiles repo is an easy place for a stray binary, installer or macro-laden document to slip in,
by accident or from a compromised download. The repo ships `GiGiShell/.githooks/pre-push`, wired in
by `GiGiShell/bin/link.sh` through `core.hooksPath` (no manual step). Before each push it runs
`GiGiShell/bin/verify-files.sh` over every `git ls-files` entry:

- Checks every tracked file's **real type by magic bytes** (`file -b`), not by extension, so an
  executable renamed to `.txt` is caught too.
- Rejects tracked test files (tests stay local, apart from the documented exceptions).
- Losslessly optimizes changed wallpaper PNGs with `oxipng`; if it changed any, the push stops so the
  result can go into a commit.
- If `clamscan` (ClamAV) is available, runs a signature scan. A real detection blocks the push; any
  other failure (missing signature database, etc.) only warns.
- A legitimate file that gets flagged can be force-added (`git add -f`); the hook keeps warning about
  it on purpose, since it only looks at content. Details: [`DEVELOPMENT.md`](DEVELOPMENT.md).

## ✅ Validation

There is no CI: the repo has no GitHub Actions workflow, so nothing runs (or costs anything) on
GitHub's side. The maintainer pushes from their own machine, where the pre-push hook above is the
gate. If you send a pull request, run `GiGiShell/bin/preflight.sh` first; it validates files,
scripts, required commands and symlink targets. Tests (`*.test.*` and each Rust crate's
`cargo test`) are not versioned and run on the machine where they are written
(`node --test path/to/file.test.ts`; the Rust installers run `cargo test` before installing).

## 📄 License

Do whatever you want with this. The code is released under the [0BSD license](LICENSE): use, copy,
modify and distribute it for any purpose, with no attribution required and no warranty.

The exception is what isn't mine: the sounds in `GiGiShell/audio/` (CC-BY / CC-BY-SA, credits in
[`GiGiShell/audio/README.md`](../GiGiShell/audio/README.md)) and the wallpapers in
`GiGiShell/Wallpapers/` keep the license of their authors.

## 📖 More documentation

- **[`GiGiShell/README.md`](../GiGiShell/README.md)**: the desktop itself (features, installation,
  performance numbers).
- **[`GiGiShell/docs/SETUP.md`](../GiGiShell/docs/SETUP.md)**: full install walkthrough and
  troubleshooting.
- **[`GiGiShell/CLAUDE.md`](../GiGiShell/CLAUDE.md)** and
  **[`GiGiShell/ags/CLAUDE.md`](../GiGiShell/ags/CLAUDE.md)**: architectural notes on *why* things
  are built the way they are.
- **[`DEVELOPMENT.md`](DEVELOPMENT.md)**: repo-maintenance notes (the hook, mainly).
