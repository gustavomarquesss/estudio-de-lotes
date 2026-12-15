#!/bin/bash
# Alternativa para abrir o programa se o aplicativo "Estúdio de Lotes" não abrir.
cd "$(dirname "$0")" || exit 1
MOTOR="$(pwd)/programa/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
[ -x "$MOTOR" ] || { echo "Rode primeiro o Instalar.command."; read -n 1 -s -r -p "Pressione qualquer tecla."; exit 1; }
nohup "$MOTOR" "$(pwd)/programa" >/dev/null 2>&1 &
