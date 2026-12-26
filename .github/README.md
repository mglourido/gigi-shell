# GiGi-shell

> [!NOTE]
> Currently, the repository is primarily in English (with the exception of the issues I create), though this does not apply to the documentation.
>
> The shell’s codebase is mostly in Spanish, with very little English content.
>
> At present, the shell’s user interface is only available in Spanish. In the future, English translations will be added, along with a translation system that will allow for the easy implementation of any language. Since the text is currently separated from the core codebase, it is straightforward to refine it and add further translations.

 GiGiShell is an Arch Linux desktop that’s ready to run, powered by Hyprland and AGS.
 It bundles a modern shell, a Lua‑based Hyprland configuration, and lightweight Rust binaries for power management, security, and
 USB safety.
 All components live in a single repository, making upgrades effortless and maintenance straightforward.

 Personal dotfiles for a full Arch Linux desktop are managed as a bare git repo (~/.local/share/gigishell/repo.git, plus a
 gigishell alias for developers) whose work‑tree is $HOME: every versioned file lives at its real, final path in the home
 directory. No stow, no copying.

**dev musings:**

The shell is as efficient as it can be. The desktop is active almost 100% of the time the device is powered on. A CPU process that
runs the desktop is essentially a waiting process for your applications, and this is especially noticeable during code
compilations and in games. Because of this, the shell suffers any micro‑optimisation that is applied, which is why part of it is
written in Rust instead of only TypeScript and shell scripts. Every function that is implemented in Rust is there to reduce
processes, improve stability, or run faster (the less time tasks take, the sooner the hardware can enter low‑power mode).

The shell is highly customizable; almost every feature can be disabled or adjusted via the settings UI, so you aren’t forced to use my personal configuration. For `.zshrc` and similar files, the setup uses auxiliary files, allowing you to modify the main configuration files without your changes being overwritten by the shell's default settings. For instance, to address potential conflicts, paths are now added automatically; previously, the shell would push global variables to the repository, but that is no longer the case. As for Hyprland, you can manage configurations in the `GiGiShell/hypr/` directory. While it’s not possible to fully separate these, you can use auxiliary files alongside the main file that contains the `autostart` sources. It is recommended to use the optimized build, as it significantly improves the performance of the global workspace visualizer.
Since I use it on several completely different PCs, I have to adapt the customization for each one—so why not make it possible for anyone to create their own ideal setup? That way, I won’t have to come back here later to change things ... when I have to install it on a new PC.

My goal is for this shell to be extremely easy to maintain, so that 20 years from now, the maintenance required for this repo will have been virtually nil—not out of laziness, but because there will be very little that needs fixing or adding.From time to time, I will update the packages that are bundled into the Rust binaries. With the tests in place, I expect it will be easier to detect issues without having to go through every single changelog for each package. The same applies to Hyprland; I regularly review the changelogs, and as a maintainer of the repository, I’m aware that many components currently rely on patches—patches that I hope will no longer be necessary in the future.

Any improvement is welcome; I use the shell day and night, so any issue you spot or encounter is one I won’t have to deal with myself. You don’t need to write the code—just open an issue, and I’ll take care of it when I can. I’ve been improving this project since March 2026 (following extensive testing before this repository was even created), often making dozens of changes in a single day. The repository has grown quite large. While I do rely on AI to help find solutions and write code, keep in mind: 1) The code in the stable tags represents points where I’ve verified the project is solid and bug-free; this also allows me to track any performance regressions. Please use the stable version if you can—you won’t be missing out on much by skipping the `main` branch. 2) I test everything thoroughly, create comprehensive plans, and conduct extensive reviews. I’ve gained so much experience working with Claude here that I know exactly where it’s likely to cause issues (for instance, back in March, Claude’s *Sonnet* model was unusable for this project, but now it works perfectly for UI, documentation, and testing). I’m open about using AI—I’ve even listed Claude as a contributor (though, as of December, I’ve removed it from the commit history, as I didn’t like seeing its logo everywhere).

As for the repository’s history and commits: this is the largest project I’ve built from scratch—not just one I’ve contributed to, but one I’ve led. It’s also the first project where I began using GitHub in earnest, my first time using AI for coding, and my first experience with Arch Linux (I switched directly to Arch with Hyprland after only a few weeks of using Fedora with KDE). So, if you dig deep into the history—especially from March to July—it’s a total mess. The speed at which AI works completely transformed my workflow; what used to take me hours—making significant changes to large projects—now takes just seconds with Claude. As a result, the commit history is quite messy: you might find very generic commit messages, each containing thousands of lines and a wide variety of changes. That’s no longer the case today, and besides, 70–90% of the code from that period has since been rewritten and improved. There’s no point in me rewriting the history now. (A note for the jokers looking for API keys in the repo: you won’t find anything here.) It’s worth mentioning that any API keys you add to the shell will never be pushed to the repository; however, since they can’t be encrypted, a virus could potentially access them.

> [!WARNING]
> As of now, the repository has never been tested in a multi-monitor setup, so there may be things you don’t like. If you run into any issues, please open an entry in the "Issues" section, and I’ll address your requests. I’ve never used a multi-monitor setup myself, so I’m not sure what the best design choices for the shell would be in that context.

## 📏 Size of the repository (25/12/2026)

- Total lines (excluding images): **178,725**
- Documentation lines (.md): **9,430**
- Test lines (.test*): **21,134**
- Real code lines (excluding docs, tests, lock files, log files...): **136,053**

**→ Full feature list: [`GiGiShell/docs/caracteristicas.md`](../GiGiShell/docs/caracteristicas.md)**

## 📦 Battery and ram test

The 6 W figure is based on battery usage tests I ran myself while simulating the activities I normally do for university work – browsing, coding, light media playback – and is meant to illustrate the typical power draw of the complete stack.

In this test, the memory consumed by the shell was about 191 MiB, with roughly 184 MiB attributed to ags.

---

## 📦 Quick install (Arch Linux / CachyOS)

One command bootstraps the whole machine: packages, this repo checked out into `$HOME`, every
symlink GiGiShell needs, and the `/etc` fragments that require root:

```sh
curl -fsSL https://raw.githubusercontent.com/mglourido/gigi-shell/main/GiGiShell/install.sh | SDDM_AUTOLOGIN=0 bash
```

Run it again on an installed machine and it offers a quick **update** (keeps your choices, only rebuilds the
Rust binaries that changed) or a full reinstall.
Options and variables are listed at the top of
**[`GiGiShell/install.sh`](../GiGiShell/install.sh)**; what gets installed is in
**[GiGiShell/README.md](../GiGiShell/README.md)**, and the step-by-step guide and troubleshooting are in
**[GiGiShell/docs/SETUP.md](../GiGiShell/docs/SETUP.md)**.

**Rust is required to build.** The installer sets up `rustup` if `cargo` is missing (and, unless you are a developer, offers to remove it afterwards) and compiles every Rust
component into `~/.local/bin` (`gigishell-eventd`, `-almacenamiento`, `-brillo`, `-notif-respaldo`,
`-vista-escritorio`, `-transicion-fondo`, plus the optional file-protection daemon).**TODAY**, there is no
shell or TypeScript fallback (they were removed to facilitate maintenance): a binary that fails to build is reported in the final summary with what
stops working, and `GiGiShell/bin/preflight.sh --installed` flags a missing or outdated one.

## 👀 Before you run it

The installer asks before the optional parts; the questions are in
[`GiGiShell/install.sh`](../GiGiShell/install.sh). **It does these without asking**, so read them first:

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

Everything is kept out of the root of `$HOME` except what a tool requires to be there. These are
always there:

| Path | What it is |
|---|---|
| `~/GiGiShell/` | The code of the desktop. |
| `~/.local/share/gigishell/repo.git/` | The bare repo (the `.git` directory). |
| `~/.zshenv` | Generated locally, never versioned. Only sets `ZDOTDIR` and hands over to `~/.config/zsh/.zshenv`. |
| `~/.bashrc` | Generated locally, never versioned. Loads the shared config in `~/.config/bash/bashrc`. |
| `~/.config/…` | Plain dotfiles (below) and symlinks to the components inside `GiGiShell/`. |

The rest of the repo depends on what you answer to the installer (which asks in Spanish):

| What | Installed by default? |
|---|---|
| `~/.github/`: this page, the license, the contributor notes and the issue templates. GitHub only reads it from the repo root, which here is `$HOME`. | **No**, developers only |
| `~/GiGiShell/tests/`: the TypeScript, Python and Bash tests. | **No**, developers only |
| The `gigishell` alias, to run git on the bare repo. | **No**, developers only |
| `~/GiGiShell/docs/`: the documentation. | Yes |
| The wallpapers and terminal logo images that ship with the repo. | Yes |

**If you only want to use the desktop, you will not find `~/.github/`, `GiGiShell/tests/` or the
`gigishell` command on your machine.** That is expected. To get them, run the installer again, choose
the full reinstall and answer yes to "¿Vas a desarrollar GiGiShell?" ("Will you develop GiGiShell?").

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
into the repo. There is no CI: before sending a pull request (the tests are only there on a [developer install](#-what-it-leaves-in-your-home-directory)), run `GiGiShell/bin/preflight.sh` and `GiGiShell/tests/ejecutar.sh`.
Details in [`DEVELOPMENT.md`](DEVELOPMENT.md).

The installer allows you to run tests on what you are about to install, if you wish.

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
