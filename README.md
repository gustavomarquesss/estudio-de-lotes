# Estúdio de Lotes

Programa de computador (Windows e Mac) para trocar a pessoa de vídeos em lote por uma modelo sua, usando a [Higgsfield](https://higgsfield.ai) (modelo WAN 3.0) pelo CLI oficial. Você cadastra as modelos (foto, descrição, se tem tatuagem), arrasta os vídeos, confere tudo no **Verificar lote** e gera.

Não usa Claude, ChatGPT nem outra IA de chat para funcionar. Quem gera os vídeos é a Higgsfield, com os créditos da sua conta. Existe uma análise por IA opcional (veja abaixo), desativada por padrão.

## O que tem

- **Modelos:** foto ou prancha, descrição da aparência, opção "tem tatuagem" (ajusta o prompt sozinha), renomear e excluir.
- **Gerar lote:** vídeos em fila com várias gerações ao mesmo tempo, corte automático até 14 s, início do trecho, "quem trocar" por vídeo, custo estimado antes de confirmar, retomada do que já foi enviado sem cobrar de novo.
- **Verificar lote:** confere foto, descrição, ffmpeg, login, saldo, duração, cortes, custo e o prompt final; mostra 4 quadros de cada vídeo e deixa corrigir "Quem trocar" quando há mais de uma pessoa. Não envia nada nem gasta créditos.
- **Status do lote:** resumo de todas as modelos, fila e previsão.
- **Chave de IA (opcional, aba Configurações):** com a chave de API da OpenAI (ChatGPT) ou da Anthropic (Claude), a IA olha os quadros e sugere "Quem trocar" nos vídeos com mais de uma pessoa, e traduz para inglês o "Quem trocar" escrito em português. Os quadros (imagens pequenas, nunca o vídeo inteiro) vão para o serviço escolhido. A chave fica cifrada pelo sistema (Chaveiro do Mac, DPAPI no Windows), fora da pasta do projeto.
- Tudo que se exclui vai para a pasta `lixeira`, de onde dá para recuperar.

## Requisitos

- Conta Higgsfield com créditos.
- [Node.js](https://nodejs.org) LTS.
- ffmpeg.
- CLI da Higgsfield: `npm i -g @higgsfield/cli` e depois `higgsfield auth login`.

## Instalar no Mac

1. Baixe o repositório (Code > Download ZIP) e descompacte em uma pasta fixa, por exemplo Documentos.
2. Clique com o botão direito em `Instalar.command`, escolha **Abrir** e confirme.
3. O instalador confere Node, ffmpeg (Homebrew), CLI e login, instala o Electron e cria o app **Estúdio de Lotes** em `~/Applications`.

Se o app não abrir, use `Abrir.command`.

## Atualizar

No Mac, feche o programa e rode `Atualizar.command` (botão direito > Abrir). Ele baixa a versão nova e troca só o código; modelos, vídeos, resultados, prompt padrão e ajustes ficam como estão. No Windows: `git pull` (ou baixe o ZIP de novo) e rode `npm install` dentro de `programa`.

## Instalar no Windows

```powershell
winget install Gyan.FFmpeg
npm i -g @higgsfield/cli
higgsfield auth login
cd programa
npm install
npx electron .
```

## Usar

1. **Modelos:** crie a modelo, envie a foto, descreva a aparência e marque a tatuagem se houver.
2. **Gerar lote:** escolha a modelo e arraste os vídeos (MP4 ou MOV, 5 s ou mais).
3. **Verificar lote:** confira os quadros e o custo. Teste primeiro com 1 vídeo.
4. **Gerar selecionados** e confirme. Cada geração leva uns 15 minutos.

Modelos, vídeos e resultados ficam nas pastas `modelos/`, `videos/` e `saidas/` (fora do Git, veja `.gitignore`).

## Cuidados

- Cada geração gasta créditos da sua conta Higgsfield.
- Use apenas vídeos e imagens que você tem direito de usar, e modelos criadas por IA ou de pessoas que autorizaram. Não use para conteúdo sexual ou nu de pessoas reais, nem para remover marca d'água de outras pessoas.
- Feito e testado no Windows. O Mac usa o mesmo código, mas não foi testado em um Mac de verdade.

## Estrutura

```
nucleo.mjs          regras do lote (planejar, prompt, fila, custo)
programa/           o programa (Electron): principal.mjs, preload.cjs, ia.mjs
interface/          a tela
prompt-padrao.txt   prompt padrão, editável no programa
```
