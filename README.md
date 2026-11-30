# Juntar PDFs

PWA que combina **PDFs, imagens (PNG/JPG), documentos do Word (.docx) e planilhas do Excel (.xlsx/.xls)** em um único PDF, na ordem escolhida.

Todo o processamento — conversão e junção — acontece **no navegador**. Nenhum arquivo é enviado para servidor.

- Conversão automática em segundo plano, com status por arquivo
- Miniaturas, contagem de páginas, tamanho e formato original em cada card
- Reordenação por arrastar (mouse e toque) e por botões subir/descer
- Prévia do PDF antes de juntar, com navegação de páginas
- Nome editável do arquivo final e download automático
- Tema claro/escuro pelo sistema, textos em pt-BR, avisos para leitores de tela
- Funciona offline depois do primeiro acesso (Service Worker + Workbox)

## Como rodar localmente

Requisitos: **Node.js 20.19+** (testado com Node 24) e npm.

```bash
npm install
npm run dev
```

Abra o endereço mostrado no terminal (por padrão `http://127.0.0.1:5173`).

O script `dev` copia antes os CMaps e as fontes do PDF.js para `public/pdfjs/`. Se preferir, rode `npm run assets:pdfjs` separadamente.

Para gerar a versão de produção:

```bash
npm run build     # gera dist/
npm run preview   # serve dist/ em http://127.0.0.1:4173
```

> O Service Worker só funciona em **HTTPS** ou em **localhost/127.0.0.1**. Abrir o `index.html` direto do disco (`file://`) desativa o modo offline.

## Como testar o modo offline

1. Rode `npm run build && npm run preview` e abra a URL.
2. Espere o selo **“Pronto para usar offline”** aparecer no rodapé (o Workbox pré-cacheia o app inteiro, inclusive os conversores de Word/Excel).
3. No DevTools → Application → Service Workers, marque **Offline** (ou desligue o Wi-Fi).
4. Recarregue a página: ela abre normalmente; adicione arquivos e gere o PDF sem rede.

Para conferir o pré-cache: DevTools → Application → Cache Storage → `workbox-precache-v2-…`.

## Publicar de graça

A saída é 100% estática (`dist/`), com caminhos relativos (`base: './'`), então funciona na raiz ou em subpastas.

### GitHub Pages

```bash
npm run build
npx gh-pages -d dist        # publica dist/ na branch gh-pages
```

Ou envie o conteúdo de `dist/` para uma branch e configure **Settings → Pages** para servi-la. O app funciona em `https://usuario.github.io/repositorio/`.

### Netlify

- Build command: `npm run build`
- Publish directory: `dist`

### Vercel

O `vercel.json` já define build (`npm run build`) e saída (`dist`). Basta importar o repositório ou rodar `vercel --prod`.

Depois de publicar, o app fica instalável: no Android/desktop use o botão **“Instalar app”**; no iPhone, Compartilhar → **Adicionar à Tela de Início**.

## Formatos e limitações conhecidas

| Formato | Conversão | Observações |
| --- | --- | --- |
| `.pdf` | Nenhuma (usado como está) | PDF protegido por senha ou corrompido mostra erro no card e não entra na união |
| `.png`, `.jpg`, `.jpeg` | pdf-lib (`embedPng`/`embedJpg`) | Uma página A4 por imagem, com margem, proporção preservada e orientação EXIF corrigida; retrato/paisagem automático; lado maior limitado a 2600 px para economizar memória |
| `.docx` | mammoth.js → HTML → html2pdf.js (jsPDF + html2canvas) | Mantém títulos, negrito/itálico, listas, tabelas e imagens; o resultado é **rasterizado** (texto não selecionável) e pode diferir do Word em fontes personalizadas, colunas, caixas de texto e layout complexo |
| `.xlsx`, `.xls` | SheetJS → tabelas → jsPDF + autotable | Cada aba com conteúdo vira uma seção em página nova; cabeçalho repetido em cada página; paisagem automática em tabelas largas; abas vazias são ignoradas; texto real (selecionável), mas fontes são as padrão do PDF (caracteres fora do Latin-1, como emojis, podem não aparecer) |

Outras limitações:

- **`.doc` antigo, `.pptx`, `.odt`, `.csv`, `.gif`, `.webp`, `.heic`** não são suportados. O app avisa e sugere salvar como `.docx`, `.xlsx` ou PDF.
- Word e Excel **não ficam idênticos** ao original: a conversão acontece no navegador e prioriza conteúdo (texto, títulos, listas, tabelas, imagens), não fidelidade absoluta de layout. Para fidelidade máxima, exporte como PDF no Word/Excel.
- PDFs com criptografia (mesmo sem senha para abrir) podem ser recusados na junção — o app informa qual arquivo falhou.
- Arquivos muito grandes (centenas de páginas em Word, planilhas com milhares de linhas) podem demorar e consumir bastante memória; o processamento é sequencial para reduzir picos.
- O modo offline depende de o navegador suportar Service Worker (todos os navegadores atuais suportam).

## Estrutura do projeto

```
index.html                  interface (sprite SVG, área de upload, lista, painéis)
vite.config.js              Vite + vite-plugin-pwa (Workbox, manifest)
css/styles.css              tema claro/escuro, cards, status, prévia, tipografia do Word
public/icons/               ícones do PWA (192, 512, maskable, favicons)
public/pdfjs/               CMaps e fontes do PDF.js (copiados por script)
scripts/copy-pdfjs-assets.mjs   copia os recursos do PDF.js antes de dev/build
scripts/generate-icons.mjs      gera os PNGs sem dependências nativas
src/main.js                 controlador: upload, fila de conversão, ordenação, junção
src/ui.js                   cards, status, avisos (aria-live), progresso, download
src/files.js                detecção de formato e mensagens de arquivos recusados
src/format.js               utilidades (bytes, plural, nome do arquivo, nextFrame)
src/pdfjs.js                PDF.js sob demanda: páginas, miniaturas e render da prévia
src/preview.js              diálogo de prévia com navegação por página
src/merge.js                união com pdf-lib e erros por arquivo
src/pwa.js                  Service Worker e instalação (beforeinstallprompt/iOS)
src/converters/index.js     registro dos conversores (import dinâmico)
src/converters/image.js     imagem → PDF (A4, EXIF)
src/converters/docx.js      Word → HTML (mammoth) → PDF (html2pdf)
src/converters/excel.js     planilha → tabelas → PDF (jsPDF + autotable)
```

### Por que carrega rápido

- O PDF.js e cada conversor são **chunks separados**, baixados apenas quando aparece um arquivo daquele tipo.
- O Service Worker pré-cacheia todos esses chunks no primeiro acesso, então o uso offline também cobre Word/Excel.
- A conversão é sequencial e cede o controle ao navegador entre etapas, para a interface continuar respondendo.

## Privacidade

Os arquivos são lidos com `File.arrayBuffer()`/`Blob` e ficam apenas na memória da aba. O download é um `Blob` criado localmente. Não há requisições para servidores de terceiros nem analytics.
