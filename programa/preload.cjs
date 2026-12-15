// Ponte entre a tela e o programa. A tela não tem acesso direto ao computador.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('estudio', {
  chamar: (acao, dados) => ipcRenderer.invoke('estudio', acao, dados),
  caminho: (arquivo) => webUtils.getPathForFile(arquivo),
});
