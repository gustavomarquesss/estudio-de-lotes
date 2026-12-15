#!/bin/bash
# Instala o Estúdio de Lotes neste Mac. Pode rodar de novo sem problema.
cd "$(dirname "$0")" || exit 1
AQUI="$(pwd)"

parar() {
  echo
  echo "PAROU: $1"
  echo
  read -n 1 -s -r -p "Pressione qualquer tecla para fechar."
  exit 1
}

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "=== Estúdio de Lotes: instalação ==="
echo

# Arquivos baixados ficam bloqueados pelo macOS; isto libera só esta pasta.
xattr -dr com.apple.quarantine "$AQUI" 2>/dev/null

echo "1/5  Conferindo o Node.js..."
command -v node >/dev/null && command -v npm >/dev/null \
  || parar "Node.js não encontrado. Instale a versão LTS em https://nodejs.org e rode este instalador de novo."

echo "2/5  Conferindo o ffmpeg..."
if ! command -v ffmpeg >/dev/null; then
  command -v brew >/dev/null \
    || parar "ffmpeg não encontrado. Instale o Homebrew (https://brew.sh), depois rode este instalador de novo."
  brew install ffmpeg || parar "Não consegui instalar o ffmpeg com o Homebrew."
fi

echo "3/5  Conferindo o CLI da Higgsfield..."
if ! command -v higgsfield >/dev/null; then
  if ! npm install -g @higgsfield/cli; then
    echo "Sem permissão para instalar para todo o sistema. Instalando só para o seu usuário..."
    mkdir -p "$HOME/.npm-global"
    npm install -g --prefix "$HOME/.npm-global" @higgsfield/cli \
      || parar "Não consegui instalar o CLI da Higgsfield (@higgsfield/cli)."
    export PATH="$HOME/.npm-global/bin:$PATH"
  fi
fi
HF="$(command -v higgsfield)"
[ -n "$HF" ] || parar "O CLI da Higgsfield foi instalado, mas não foi encontrado. Feche o Terminal e rode este instalador de novo."

echo "4/5  Entrando na sua conta Higgsfield..."
if ! "$HF" account status >/dev/null 2>&1; then
  echo "Vai abrir o navegador: entre na sua conta Higgsfield e volte para cá."
  "$HF" auth login
fi
"$HF" account status || echo "Aviso: não consegui confirmar o login agora. Você pode entrar depois com: higgsfield auth login"

echo
echo "5/5  Instalando o programa (baixa o Electron, uns 100 MB)..."
(cd "$AQUI/programa" && npm install --no-audit --no-fund) || parar "Não consegui instalar o Electron. Confira a internet e rode de novo."
MOTOR="$AQUI/programa/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"
[ -x "$MOTOR" ] || parar "O Electron não foi instalado corretamente."

# Cria o aplicativo "Estúdio de Lotes" na pasta Aplicativos do usuário.
APP="$HOME/Applications/Estúdio de Lotes.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$AQUI/programa/icone.icns" "$APP/Contents/Resources/icone.icns"
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Estúdio de Lotes</string>
  <key>CFBundleDisplayName</key><string>Estúdio de Lotes</string>
  <key>CFBundleIdentifier</key><string>estudio.lotes.atalho</string>
  <key>CFBundleExecutable</key><string>abrir</string>
  <key>CFBundleIconFile</key><string>icone</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
</dict></plist>
PLIST
cat > "$APP/Contents/MacOS/abrir" <<LANCADOR
#!/bin/bash
exec "$MOTOR" "$AQUI/programa"
LANCADOR
chmod +x "$APP/Contents/MacOS/abrir"
xattr -cr "$APP" 2>/dev/null

echo
echo "Pronto! O aplicativo está em: $APP"
echo "Abra pelo Launchpad ou pelo Finder (pasta Aplicativos do seu usuário). Dá para arrastar para o Dock."
echo "Não mova nem renomeie a pasta do Estúdio de Lotes. Se mover, rode este instalador de novo."
echo
open "$APP"
