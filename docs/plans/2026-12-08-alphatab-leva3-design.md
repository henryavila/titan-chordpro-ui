# Leva 3 do alphaTab: tocador, áudio de estudo, sincronia e alphaTex

Desenho para aprovação antes do código. Base: alphaTab 1.8.4 (peer `>=1.8.4 <1.9`),
decisões do dono em [`docs/analysis-alphatab-oportunidades.md`](../analysis-alphatab-oportunidades.md) §6.
Regra que vale para tudo: **nada muda no que já aparece por padrão**.

## F1. Ouvir e estudar o solo

### O que o músico faz

No menu ⋯ do solo aparece **Ouvir**. Tocar em Ouvir abre uma barra compacta dentro do
cartão do solo, logo abaixo do título:

`▶/❚❚   Velocidade 50 · 75 · 100%   ↻ Repetir   1-2-3-4 Contagem   ✕`

- ▶ toca o trecho (faixa e compassos da referência) com o som do instrumento da faixa.
- Um cursor fino anda nas notas, nos sistemas desenhados pelo Titan.
- Velocidade muda o andamento sem mudar o tom.
- Repetir toca o trecho em loop. Arrastar sobre compassos escolhe um pedaço menor
  (segunda etapa; na primeira, o loop é o trecho inteiro).
- Contagem toca um compasso de clique antes de começar.
- Tocar numa nota toca só aquela nota.
- ✕ fecha a barra; o cartão volta a ser como hoje.

Na leitura **Partitura** (música inteira), o mesmo Ouvir fica no menu ⋯ da partitura, com
uma escolha a mais: **Faixas** (ouvir só a guitarra, ou tudo menos a guitarra, para tocar junto).
O Rolar continua sendo o Rolar de hoje; enquanto o tocador toca, a página segue o cursor e o
Rolar fica desligado.

### Como funciona

- O som vem do `AlphaSynth` do alphaTab, com o SoundFont `sonivox.sf3` (977 kB) que já vem no
  pacote. Ele só é baixado quando alguém toca em Ouvir pela primeira vez.
- O alphaTab 1.8.4 não exporta as saídas de Web Audio prontas, só a interface `ISynthOutput`.
  **Proposta:** o Titan escreve a própria saída (Web Audio, ~120 linhas) e roda o sintetizador
  na thread principal. Vantagem: o app do consumidor não precisa servir worker nem worklet nem
  configurar plugin de bundler, e o CONSUMER.md segue prometendo "sem worker". Risco: em
  celular fraco o som pode engasgar em trechos densos; o cartão de implementação mede isso
  num iPhone simulado e num Android antes de liberar.
- A música tocada vem do `MidiFileGenerator` sobre a mesma cópia isolada do trecho (com
  repetições, andamento e a transposição da Partitura, nunca a da TAB).
- O cursor usa o `MidiTickLookup` (tick → batida) e as posições das batidas no `boundsLookup`,
  desenhado por cima dos nossos sistemas, como a faixa do compasso atual.
- O host pode desligar: `capabilities.player: false` esconde o Ouvir.
- PWA/offline: o SoundFont entra no cache do service worker da demo depois do primeiro uso.

### Fatias (cartões)

1. Motor: saída Web Audio, carregar SoundFont sob demanda, tocar/pausar um trecho, sem tela.
2. Barra do Ouvir no cartão do solo: tocar, velocidade, repetir, contagem, fechar.
3. Cursor nas notas e tocar uma nota.
4. Partitura: Ouvir com Faixas (solo/mudo) e página seguindo o cursor.
5. Cartão na demo para cada etapa visível.

## F3 (parte 2). Baixar áudio de estudo

No mesmo menu ⋯, **Baixar áudio do trecho** abre uma escolha de velocidade (50, 75 ou 100%)
e baixa um `.wav` com o som do tocador. Usa `AlphaSynth.exportAudio` do alphaTab (gera o som
mais rápido que o tempo real) e um codificador WAV do Titan. Depende da fatia 1 da F1.

## F6. Partitura seguindo a gravação

O que dá para fazer com segurança na 1.8.4:

- **Arquivo Guitar Pro 8 com áudio embutido e pontos de sincronia** (como `fixtures/notation/syncpoints.gp`):
  no Ouvir aparece **Gravação** ao lado de **Sintetizador**. Com Gravação, toca o áudio do
  próprio arquivo e o cursor segue a gravação pelos pontos de sincronia gravados nele.
- **Faixas de áudio do Titan** (Cantado, Playback…): não têm pontos de sincronia, então
  não dá para alinhar a partitura com elas sem alguém marcar esses pontos. Fica fora desta
  leva; seria uma ferramenta de "marcar compassos ouvindo", um projeto próprio.

Isso muda o VISAO.md: "player áudio sincronizado" deixa de ser fora de escopo **para a
partitura de um arquivo Guitar Pro que traz a própria gravação**. As faixas de áudio do host
continuam sem sincronia.

## F5. alphaTex como notação escrita dentro da cifra

Hoje `{x_titan_start_of_score}…{x_titan_end_of_score}` usa o modelo próprio (`src/core/score.ts`)
e o VexFlow, e tem um editor visual. Trocar tudo de uma vez quebraria cifras salvas e o editor.

**Proposta em duas etapas, sem quebrar nada:**

1. **Formato novo, opcional:** `{x_titan_start_of_score: format=alphatex}` … `{x_titan_end_of_score}`
   desenha o conteúdo como alphaTex pelo alphaTab (mesmo desenho dos solos: TAB/Partitura,
   ritmo, transposição, PDF). No editor de fonte, erros do alphaTex aparecem na linha certa,
   em português. O formato antigo continua igual, com VexFlow e o editor visual.
2. **Depois, se o dono quiser:** um botão "Converter para alphaTex" no bloco antigo e, mais
   tarde, o editor visual escrevendo alphaTex. Só então o VexFlow poderia sair.

Na 1.8.4 o importador de alphaTex existe, mas os diagnósticos ricos com posição chegaram no 1.9.
A etapa 1 usa o erro que o importador 1.8.4 dá (mensagem e posição quando houver); o cartão
verifica o que a 1.8.4 realmente entrega antes de prometer "linha certa".

## Decisões para o dono

1. **F1, onde fica:** Ouvir no menu ⋯ abrindo uma barra no cartão (proposta), ou um botão ▶
   sempre visível no título do solo?
2. **F1, motor:** saída de áudio própria na thread principal, sem worker (proposta), ou usar
   o visualizador completo do alphaTab com worker/worklet (mais robusto no celular, mas o
   consumidor precisa servir arquivos extras)?
3. **F6:** aceitar o escopo "só arquivo GP8 com gravação embutida" e atualizar o VISAO.md?
4. **F5:** aceitar a etapa 1 (formato opcional, nada antigo muda) e deixar a etapa 2 para depois?

## Decisões tomadas (2026-12-08)

1. **Ouvir:** no menu ⋯, abrindo uma barra no cartão do solo.
2. **Motor:** o player completo do alphaTab (`AlphaTabApi`) com worker e worklet, em vez de saída própria.
   Consequência: o app consumidor precisa servir os arquivos de worker/worklet do alphaTab e
   configurar o plugin de bundler (`@coderline/alphatab-vite` 1.8.x, ou equivalente), e isso vai
   para o CONSUMER.md e o changelog como ajuste obrigatório para quem quiser o Ouvir. Sem essa
   configuração o Ouvir não aparece; o resto do app não muda. O player desenha num contêiner
   escondido; o Titan continua mostrando os próprios sistemas e desenha o cursor a partir dos
   eventos e do `tickCache` do player.
3. **F6:** escopo aceito (arquivo GP8 com gravação embutida e pontos de sincronia). VISAO.md atualizado no cartão da F6.
4. **F5:** só a etapa 1 (formato `format=alphatex` opcional). A etapa 2 fica para depois.
