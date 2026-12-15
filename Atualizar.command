#!/bin/bash
# Atualiza o Estúdio de Lotes para a versão mais nova, mantendo modelos, vídeos, resultados e ajustes.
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
echo "=== Estúdio de Lotes: atualização ==="
echo
echo "Feche o Estúdio de Lotes antes de continuar."
read -n 1 -s -r -p "Pressione qualquer tecla para atualizar."
echo
echo

command -v npm >/dev/null || parar "Node.js não encontrado. Instale a versão LTS em https://nodejs.org."

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "1/3  Baixando a versão mais nova..."
curl -fsSL "https://github.com/gustavomarquesss/estudio-de-lotes/archive/refs/heads/main.zip" -o "$TMP/novo.zip" \
  || parar "Não consegui baixar a atualização. Confira a internet."
unzip -q "$TMP/novo.zip" -d "$TMP" || parar "O arquivo baixado está corrompido. Tente de novo."
NOVO="$TMP/estudio-de-lotes-main"
[ -f "$NOVO/nucleo.mjs" ] || parar "O arquivo baixado não tem o formato esperado."

echo "2/3  Atualizando os arquivos (modelos, vídeos e resultados não são tocados)..."
rsync -a \
  --exclude 'modelos/' --exclude 'videos/' --exclude 'saidas/' --exclude 'cortes/' --exclude 'lixeira/' \
  --exclude 'verificacao/' --exclude 'node_modules/' --exclude '.git' --exclude '.gitignore' \
  --exclude 'prompt-padrao.txt' --exclude 'config.json' \
  "$NOVO/" "$AQUI/" || parar "Não consegui copiar os arquivos novos."
# O prompt padrão e os ajustes só são copiados se ainda não existirem, para não apagar o que você mudou.
[ -f "$AQUI/prompt-padrao.txt" ] || cp "$NOVO/prompt-padrao.txt" "$AQUI/prompt-padrao.txt"
[ -f "$AQUI/config.json" ] || cp "$NOVO/config.json" "$AQUI/config.json"
chmod +x "$AQUI"/*.command

echo "3/3  Atualizando o programa (Electron)..."
(cd "$AQUI/programa" && npm install --no-audit --no-fund) || parar "Não consegui atualizar o Electron. Confira a internet e rode de novo."

echo
echo "Pronto! Abra o aplicativo Estúdio de Lotes normalmente."
echo "Se o aplicativo não abrir, rode o Instalar.command de novo (não apaga nada seu)."
echo
read -n 1 -s -r -p "Pressione qualquer tecla para fechar."
