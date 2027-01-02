#!/usr/bin/env bash
# Revierte la preparación de hibernación manualmente con sudo; pasos y efectos: docs/hyprland-modulos/energia/hibernacion.md.
# No tiene regla sudoers: quitar swap y reescribir el arranque exige confirmación en terminal.
set -uo pipefail

[[ $EUID -eq 0 ]] || { echo "gigishell-hibernacion-quitar: hay que ejecutarlo como root (sudo)" >&2; exit 1; }

SWAP_SUBVOL=/swap
SWAPFILE="$SWAP_SUBVOL/swapfile"
GRUB_DEFAULT_FILE=/etc/default/grub
DROPIN=/etc/systemd/sleep.conf.d/99-gigishell-hibernacion.conf

info() { printf '\033[1;36m  ::\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m  !!\033[0m %s\n' "$*" >&2; }

# ── 1. Apagar el swap ────────────────────────────────────────────────────────────────
# Se hace primero porque es el único paso que deshabilita la hibernación de inmediato.
if swapon --show=NAME --noheadings 2>/dev/null | grep -qx "$SWAPFILE"; then
  info "Desactivando el swap ($SWAPFILE) ..."
  swapoff "$SWAPFILE" || warn "No pude desactivar el swap ahora mismo; seguirá activo hasta reiniciar."
fi

# Evita que el retardo de GiGiShell siga habilitando una hibernación automática posterior.
if [[ -f $DROPIN ]]; then
  info "Quitando el retardo de hibernación de GiGiShell ..."
  rm -f "$DROPIN"
fi

# ── 2. fstab ─────────────────────────────────────────────────────────────────────────────
if grep -qF "$SWAPFILE" /etc/fstab 2>/dev/null; then
  info "Quitando la entrada de /etc/fstab ..."
  cp -a /etc/fstab "/etc/fstab.gigishell.bak.$(date +%Y%m%d-%H%M%S)"
  # Retira también el comentario añadido por setup para no acumularlo en cada ciclo.
  sed -i -e '/^# GiGiShell: swap persistente para hibernar/{N;/'"${SWAPFILE//\//\\/}"'/d}' \
         -e "\|^${SWAPFILE//\//\\/}[[:space:]]|d" /etc/fstab
  systemctl daemon-reload || true
fi

# ── 3. Borrar el swapfile y, si es un subvolumen propio y vacío salvo por él, el subvolumen
fs_raiz=$(findmnt -no FSTYPE / 2>/dev/null)
if [[ $fs_raiz == btrfs ]] && btrfs subvolume show "$SWAP_SUBVOL" >/dev/null 2>&1; then
  # Conserva el subvolumen si contiene algo además del swapfile.
  resto=$(find "$SWAP_SUBVOL" -mindepth 1 -not -name swapfile -print -quit 2>/dev/null)
  if [[ -n "$resto" ]]; then
    warn "$SWAP_SUBVOL contiene algo más aparte del swapfile ($resto); borro solo el swapfile."
    rm -f "$SWAPFILE"
  else
    info "Borrando el subvolumen $SWAP_SUBVOL (~$(du -sh --apparent-size "$SWAPFILE" 2>/dev/null | cut -f1)) ..."
    btrfs subvolume delete "$SWAP_SUBVOL" >/dev/null 2>&1 \
      || warn "No pude borrar el subvolumen $SWAP_SUBVOL; bórralo a mano (sudo btrfs subvolume delete $SWAP_SUBVOL)."
  fi
elif [[ -f $SWAPFILE ]]; then
  info "Borrando el swapfile ..."
  rm -f "$SWAPFILE"
  rmdir "$SWAP_SUBVOL" 2>/dev/null || true   # solo si queda vacío; rmdir no falla el script
else
  info "No había swapfile que borrar."
fi

# ── 4. Línea de comandos del kernel ─────────────────────────────────────────────────────
if [[ -f $GRUB_DEFAULT_FILE ]] && command -v grub-mkconfig >/dev/null 2>&1; then
  actual=$(sed -n 's/^GRUB_CMDLINE_LINUX_DEFAULT=["'"'"']\(.*\)["'"'"']$/\1/p' "$GRUB_DEFAULT_FILE" | tail -1)
  # No reescribas GRUB si la línea no se pudo leer completa.
  if [[ "$actual" == *resume* && "$actual" != *[\"\\\$\`\|\&]* ]]; then
    cp -a "$GRUB_DEFAULT_FILE" "$GRUB_DEFAULT_FILE.gigishell.bak.$(date +%Y%m%d-%H%M%S)"
    limpio=$(printf '%s' "$actual" | sed -E 's/(^| )resume(_offset)?=[^ ]*//g; s/  +/ /g; s/^ //; s/ $//')
    info "Quitando resume=/resume_offset= de GRUB_CMDLINE_LINUX_DEFAULT ..."
    sed -i "s|^GRUB_CMDLINE_LINUX_DEFAULT=.*|GRUB_CMDLINE_LINUX_DEFAULT=\"$limpio\"|" "$GRUB_DEFAULT_FILE"
    info "Regenerando grub.cfg ..."
    grub-mkconfig -o /boot/grub/grub.cfg >/dev/null 2>&1 || warn "grub-mkconfig falló; regenera grub.cfg a mano."
  elif grep -q '^GRUB_CMDLINE_LINUX_DEFAULT=.*resume' "$GRUB_DEFAULT_FILE"; then
    warn "No sé editar GRUB_CMDLINE_LINUX_DEFAULT: quita a mano resume=/resume_offset= y regenera grub.cfg."
  else
    info "La línea de comandos del kernel ya no tenía resume=."
  fi
fi

# ── 5. NVIDIA ────────────────────────────────────────────────────────────────────────────
# Conserva nvidia-suspend/resume: también son necesarios para suspensiones S3.
for unidad in nvidia-hibernate.service nvidia-suspend-then-hibernate.service; do
  systemctl is-enabled --quiet "$unidad" 2>/dev/null \
    && { systemctl disable "$unidad" >/dev/null 2>&1 || warn "No pude desactivar $unidad."; }
done
if [[ -f /etc/modprobe.d/gigishell-nvidia-hibernacion.conf ]]; then
  info "Quitando las opciones de conservación de VRAM para hibernación ..."
  rm -f /etc/modprobe.d/gigishell-nvidia-hibernacion.conf
fi

# ── 6. initramfs ─────────────────────────────────────────────────────────────────────────
if command -v mkinitcpio >/dev/null 2>&1; then
  info "Regenerando el initramfs ..."
  mkinitcpio -P >/dev/null 2>&1 || warn "mkinitcpio falló; ejecútalo a mano (sudo mkinitcpio -P)."
fi

info "Listo. La hibernación ya NO FUNCIONA (el swap se desactivó al principio de este"
info "script). El arranque dejará de esperar el resume desde el PRÓXIMO reinicio."
info "Para volver a habilitarla: sudo bash ~/GiGiShell/system/hibernacion/gigishell-hibernacion-setup.sh"
