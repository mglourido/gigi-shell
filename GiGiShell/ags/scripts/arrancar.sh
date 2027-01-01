#!/usr/bin/env bash

preferencia="${XDG_CONFIG_HOME:-$HOME/.config}/gigishell/ananicy-ags"
runtime="$HOME/.config/ags/scripts/ananicy"
if [[ -r "$preferencia" && "$(<"$preferencia")" == si &&
      -r /etc/ananicy.d/gigishell-ags.rules && -x "$runtime/gjs" ]]; then
    export PATH="$runtime:$PATH"
fi

exec ags run "$HOME/.config/ags/"
