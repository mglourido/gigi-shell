#!/usr/bin/env bash

config="${XDG_CONFIG_HOME:-}"
[[ "$config" == /* ]] || config="$HOME/.config"
preferencia="$config/gigishell/ananicy-ags"
runtime="$config/ags/scripts/ananicy"
if [[ -r "$preferencia" && "$(<"$preferencia")" == si &&
      -r /etc/ananicy.d/gigishell-ags.rules && -x "$runtime/gjs" ]]; then
    export PATH="$runtime:$PATH"
fi

exec ags run "$config/ags/"
