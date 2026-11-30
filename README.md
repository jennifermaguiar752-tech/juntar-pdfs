# Juntar PDFs

PWA que combina vários arquivos PDF em um único documento, na ordem escolhida
pelo usuário. Todo o processamento acontece **no navegador**: nenhum PDF é
enviado para servidor, e o app continua funcionando **offline** depois do
primeiro acesso.

![Stack](https://img.shields.io/badge/stack-HTML%20%2B%20CSS%20%2B%20JS-4338ca)
![Offline](https://img.shields.io/badge/offline-100%25-0b7a6b)

---

## Recursos

- **Upload** por botão ("Adicionar PDFs") e por arrastar e soltar em uma área destacada.
- Aceita apenas `.pdf`; arquivos de outro tipo geram um aviso amigável com o nome do arquivo.
- É possível adicionar mais PDFs depois, sem perder a lista atual.
- **Cards** com miniatura da primeira página, nome, número de páginas e tamanho.
- **Reordenação** arrastando (mouse e toque) e por botões "subir" / "descer" (acessibilidade).
- Número da posição visível em cada card, remoção individual e "Limpar tudo".
- **União** com [pdf-lib](https://pdf-lib.js.org/), exatamente na ordem da lista.
- Barra de progresso com o arquivo que está sendo processado.
- Nome do arquivo final editável (padrão `pdf-unido.pdf`) e download automático.
- Erros claros para PDF **corrompido** ou **protegido por senha**, indicando qual arquivo falhou.
- **PWA instalável** (Android, iOS e desktop) com botão "Instalar app" quando o
  navegador oferece `beforeinstallprompt`; no iOS, instruções manuais.
- **Modo claro e escuro** seguindo a preferência do sistema, layout mobile-first,
  navegação por teclado e foco visível.

## Tecnologias

| Função | Biblioteca | Onde fica |
| --- | --- | --- |
| Unir PDFs | [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17 | `vendor/pdf-lib.min.js` |
| Miniaturas e contagem de páginas | [PDF.js](https://mozilla.github.io/pdf.js/) (pdfjs-dist 4.10) | `vendor/pdfjs/` |
| Arrastar e soltar com toque | [SortableJS](https://sortablejs.github.io/Sortable/) 1.15 | `vendor/Sortable.min.js` |

Nenhuma dependência vem de CDN: todas são servidas localmente, como o modo
offline exige. O projeto é **HTML, CSS e JavaScript puro** — não há build
obrigatório para rodar ou publicar.

## Estrutura

```
.
├── index.html                 # Interface (única página)
├── manifest.json              # Manifesto do PWA
├── sw.js                      # Service Worker (pré-cache + cache-first)
├── css/styles.css             # Tema claro/escuro, layout responsivo
├── js/app.js                  # Upload, miniaturas, ordenação, união, PWA
├── icons/                     # Ícones PNG (192, 512, maskable, iOS, favicon)
├── vendor/                    # pdf-lib, PDF.js (+ cmaps/fontes/wasm), SortableJS
├── scripts/
│   ├── dev-server.mjs         # Servidor local (npm start)
│   ├── copy-vendor.mjs        # Copia as libs de node_modules para vendor/
│   ├── generate-icons.mjs     # Gera os ícones PNG sem dependências
│   └── build-precache.mjs     # Gera a lista de pré-cache e a versão do SW
├── package.json               # Apenas dependências de desenvolvimento/cópia
└── README.md
```

> `vendor/` e `icons/` já estão prontos no repositório. `node_modules/` existe
> somente para copiar as bibliotecas novamente quando quiser atualizá-las.

## Como rodar localmente

O Service Worker **só funciona em `http://localhost` ou HTTPS** — abrir o
`index.html` direto pelo `file://` não registra o SW e quebra o modo offline.

### Opção 1 — servidor incluído (recomendado)

```bash
npm start
```

Abre em <http://localhost:5173>. Se a porta estiver ocupada, o servidor usa a
próxima livre (5174, 5175…). Para escolher outra porta:

```bash
PORT=8080 npm start
```

### Opção 2 — sem Node

Qualquer servidor estático serve. Exemplos:

```bash
python -m http.server 5173
# ou
npx serve .
```

### Opção 3 — extensão "Live Server" do VS Code

Clique com o botão direito em `index.html` → *Open with Live Server*.

### Reinstalar as bibliotecas (opcional)

Se quiser atualizar as versões ou regerar os arquivos:

```bash
npm install     # instala e roda o build (vendor + ícones + pré-cache)
npm run build   # ou apenas regerar vendor/, icons/ e sw.js
```

`npm install` dispara o script `postinstall`, que copia as bibliotecas para
`vendor/`, gera os ícones e atualiza a lista de pré-cache do Service Worker.

## Como testar o modo offline

1. Rode `npm start` e abra <http://localhost:5173>.
2. Espere o registro do Service Worker. O rodapé mostra
   **"Pronto para usar offline"** quando ele está ativo.
   No DevTools → *Application* → *Service Workers*, o status deve ser `activated`
   e *Cache Storage* deve conter `juntar-pdfs-<hash>` com todos os arquivos.
3. Adicione dois PDFs, junte-os e confirme o download (isso garante que as
   miniaturas e a união funcionam com o cache já preenchido).
4. No DevTools → *Network*, marque **Offline** (ou desligue o Wi-Fi).
5. Recarregue a página: a interface deve abrir normalmente e continuar unindo PDFs.
6. (Opcional) Em *Application* → *Manifest*, verifique se o app é instalável e
   use "Install" para abrir em modo standalone.

Para testar no celular na mesma rede, sirva em `0.0.0.0` com
`npx serve . --listen 5173` (o Service Worker também exige HTTPS fora de
`localhost` — veja a seção de publicação).

## Como publicar de graça

Todos os caminhos do projeto são **relativos**, então ele funciona tanto na raiz
de um domínio quanto em um subdiretório (por exemplo, `usuario.github.io/juntar-pdfs/`).
Não há etapa de build: publique os arquivos como estão.

### GitHub Pages

1. Crie um repositório e envie o projeto **sem** `node_modules/` (já está no `.gitignore`).
2. No GitHub: *Settings* → *Pages* → *Source*: **Deploy from a branch**.
3. Escolha a branch `main` e a pasta `/ (root)` e salve.
4. Em alguns minutos o app estará em `https://SEU-USUARIO.github.io/REPOSITORIO/`.

### Netlify

1. Em <https://app.netlify.com>, escolha **Add new site** → **Import an existing project**.
2. Selecione o repositório.
3. Build command: *(vazio)* · Publish directory: `.` (raiz).
4. **Deploy site**. Também é possível arrastar a pasta do projeto em
   <https://app.netlify.com/drop>.

### Vercel

1. Em <https://vercel.com/new>, importe o repositório.
2. Framework preset: **Other**. Build command: *(vazio)*. Output directory: `.`.
3. **Deploy**. O domínio `*.vercel.app` já tem HTTPS.

> **HTTPS é obrigatório** para o Service Worker em domínios reais. GitHub Pages,
> Netlify e Vercel fornecem HTTPS automaticamente com certificado gratuito.

### Outras opções gratuitas

Cloudflare Pages, GitLab Pages, Firebase Hosting (plano Spark) e Surge.sh também
servem arquivos estáticos com HTTPS.

## Como o processamento funciona

1. Cada PDF é lido com `File.arrayBuffer()` e aberto pelo **PDF.js** (versão 4.10,
   compatível com navegadores atuais e usado apenas no cliente) para obter o
   número de páginas e desenhar a primeira página em um `<canvas>`.
   O resultado vira um data URL e é exibido no card.
2. Ao juntar, cada arquivo é aberto pelo **pdf-lib** e suas páginas são copiadas
   (`copyPages`) para um documento novo, **na ordem atual da lista**.
3. O documento é salvo em memória (`Uint8Array`), virou um `Blob` e é baixado via
   `URL.createObjectURL` + `<a download>`.
4. Nada sai do dispositivo: não há `fetch`/`XHR` para servidores, nem upload.

## Acessibilidade e privacidade

- Estrutura semântica (`header`, `main`, `section`, `ol`/`li`), um único `h1` e
  títulos hierarquizados.
- Botões com `aria-label` incluindo o nome do arquivo e a posição.
- Alternativa ao arrastar: botões "subir" e "descer" em cada card.
- Mensagens de erro/sucesso em regiões `role="alert"` / `role="status"` e avisos
  curtos para leitores de tela (`aria-live`).
- Barra de progresso com `role="progressbar"` e `aria-valuenow` atualizado.
- Foco visível (`:focus-visible`), link "Pular para o conteúdo", alvos de toque
  de pelo menos 40×40 px e respeito a `prefers-reduced-motion`.
- Contraste conferido nos dois temas.
- Nenhum analytics, cookie ou requisição externa.

## Limitações conhecidas

- PDFs **protegidos por senha** são recusados (o navegador não tem uma caixa de
  senha integrada ao fluxo de união). A mensagem indica exatamente o arquivo.
- Arquivos muito grandes (centenas de MB) dependem da memória disponível no
  dispositivo; o processamento é feito inteiramente na RAM.
- A união preserva as páginas como estão; marcadores (bookmarks), formulários e
  assinaturas digitais não são recriados no arquivo final.
- O download automático pode exigir uma confirmação extra em alguns navegadores
  móveis.

## Atualizando a versão publicada

Depois de alterar qualquer arquivo do app, rode:

```bash
npm run build
```

Isso recalcula a versão do pré-cache em `sw.js`. Ao recarregar, o navegador
detecta o novo Service Worker, baixa os arquivos atualizados e remove o cache
antigo automaticamente.

## Licença

Código do app: MIT. As bibliotecas em `vendor/` mantêm suas próprias licenças
(incluídas na pasta `vendor/`).
