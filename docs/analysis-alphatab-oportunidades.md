# alphaTab: o que usamos, o que sobra e o que vale a pena

> **Estado atual (após a seção 6):** o projeto voltou ao alphaTab 1.8.4 (peer `>=1.8.4 <1.9`); as seções 2.2 e 2.3 e a menção a `spacingRatio` descrevem o estado anterior.

Análise de 2026-12-08 sobre `@coderline/alphatab` 1.9.0 (versão do lockfile naquele dia), lida
direto no `alphaTab.d.ts` e no `alphaTab.core.mjs` do pacote, cruzada com
`src/vue/chart/*`, `src/vue/edit/ImportScoreDialog.vue`, `docs/VISAO.md` e
`docs/CONSUMER.md`.

## 1. O que usamos hoje

Usamos uma fatia pequena do alphaTab, e de propósito (CONSUMER.md: "sem montar o
visualizador de documento").

| Peça do alphaTab | Onde | Para quê |
|---|---|---|
| `importer.ScoreLoader.loadScoreFromBytes` | `notation-loader.ts` | Ler GP3–5/GPX/GP/MusicXML |
| `rendering.ScoreRenderer` (baixo nível, sem `AlphaTabApi`) | `notation-renderer.ts` | Desenhar os sistemas do trecho em SVG (tela) e Canvas (PDF) |
| `Settings.display` (`startBar`, `barCount`, `scale`, `spacingRatio` (só 1.9, removido), `padding`) | idem | Recorte de compassos e escala |
| `Settings.notation` (`rhythmMode`, `elements`) | idem | Ritmo na TAB, esconder capa/afinação/acordes/letra/marcadores |
| `RenderingResources` (cores) | idem | Tema claro/escuro e papel |
| `boundsLookup` + `includeNoteBounds` | `namesInSystem` | Posição x das notas para os rótulos de nome |
| `JsonConverter` (clone) | idem | Cópia privada antes de `isolateExcerpt` |
| `model.MasterBar` (`calculateDuration`, `tempoAutomations`) | `score-timing.ts` | Relógio do modo Partitura e do clique |
| Internos privados: `renderer.layout.getRendererForBar`, `paintBeamingStem` | `useTabRhythm` | Haste da mínima a 50% (NOTACAO-VISUAL.md) |

Não usamos: player/sintetizador, cursor, seleção de trecho, transposição, exportadores
(GP7, alphaTex, MIDI, áudio), o tick lookup de MIDI, alphaTex, multi-faixa, layout
horizontal, modo SongBook, estilos por elemento, eventos de clique em nota.

## 2. Achados de risco no que já existe (fazer primeiro)

### 2.1 O modo Partitura ignora ritornelos e casas de volta

`timingFromScore` percorre `score.masterBars` em ordem linear. Música com `|: :|`,
casa 1/casa 2, D.C./D.S./Coda (`masterBar.isRepeatStart`, `repeatCount`,
`alternateEndings`, `directions`) toca compassos mais de uma vez, então:

- a duração total sai curta (cada trecho repetido conta uma vez só);
- o Rolar anda sempre para baixo, mas o músico precisa voltar ao início do ritornelo;
- o clique troca de andamento na hora errada se houver mudança de tempo dentro da repetição.

Nenhuma fixture em `fixtures/notation/` tem repetição (conferido: 0 compassos com
repetição em todas), então os testes não pegam isso. Arquivos reais de Guitar Pro
usam ritornelo o tempo todo.

**Correção com o próprio alphaTab:** `midi.MidiFileGenerator` + `MidiTickLookup` já
expandem a ordem de execução (repetições, casas, direções) e dão o tempo real de cada
compasso tocado. O relógio passaria a vir do arquivo, como pede o AGENTS.md §10, sem
estimativa. Para a rolagem há duas opções de produto: (a) rolar na ordem tocada,
saltando de volta ao ritornelo; (b) rolar linear com a duração somada das passagens e
um aviso visual no ritornelo. Precisa de decisão e de uma fixture real com repetição
(o README de `fixtures/notation` mostra de onde vieram as outras; o corpus de testes
do alphaTab tem arquivos com ritornelo e licença compatível).

### 2.2 Os testes locais rodam a versão errada do alphaTab

O `pnpm-lock.yaml` fixa 1.9.0 e o CI roda `pnpm install --frozen-lockfile` (1.9.0),
mas o `node_modules` desta máquina está em **1.8.4**. Quem testa aqui exercita os
ramos de compatibilidade da 1.8 e não os da 1.9. Correção: `pnpm install`.

### 2.3 A dependência peer promete mais do que garantimos

`peerDependencies` aceita `>=1.8.4 <2`, mas `useTabRhythm` substitui
`paintBeamingStem` em objetos internos (`layout.getRendererForBar`). Interno não segue
semver: uma 1.10 pode quebrar a haste da mínima em produção no consumidor sem
nenhum aviso de instalação. Hoje o código lança "Esta versão do renderizador não
suporta o ritmo da TAB." e o trecho some. Opções: limitar o peer a `<1.10` e subir a
cada minor testada; ou, em vez de erro, cair no desenho padrão do alphaTab. A 1.9
trouxe `EngravingSettings` público (`stemUp`/`stemDown`, `standardStemLength`), mas
ele mede hastes da pauta, não da TAB, então não substitui o patch.

### 2.4 Custo de redesenho

A cada troca de tema, zoom, largura ou preferência, `drawNotation` faz
`scoreToJsObject` + `jsObjectToScore` do arquivo **inteiro** e redesenha tudo na
thread principal (`useWorkers=false`, `enableLazyLoading=false`). Em `full-song.gp`
(96 compassos, 11 faixas) isso pesa no celular. Ganho barato: guardar a cópia isolada
por referência (ela não muda com tema/zoom) e clonar só a faixa escolhida.

## 3. Oportunidades de melhoria (recursos que já temos, feitos melhor)

| # | Oportunidade | Recurso do alphaTab | Valor | Esforço |
|---|---|---|---|---|
| M1 | **Transpor a partitura junto com a cifra.** Hoje a CONSUMER.md declara: "a transposição da cifra não transpõe o arquivo externo". | `notation.transpositionPitches` (por faixa; vira `staff.transpositionPitch`) | Alto: o músico transpõe a música e o solo fica no tom errado | Baixo para Partitura. Na TAB as casas são as do arquivo; transpor a TAB exige re-dedilhar (ver nota). |
| M2 | **Compasso atual destacado** no modo Partitura enquanto rola | `boundsLookup.staffSystems[].bars[]` (já usamos) + segundos por compasso | Médio: o leitor não se perde na página | Baixo, sem player |
| M3 | **Marcadores do arquivo** ("Chorus", "Final Chorus" em `full-song.gp`) como rótulos na pauta | `NotationElement.EffectMarker` (hoje escondido) ou `masterBar.section` | Médio no modo música inteira | Baixo |
| M4 | **Rótulos de nota** usando o tom real (enarmonia pela armadura já é feita); poderiam também respeitar M1 | `note.calculateRealValue` com transposição | Baixo | Baixo |
| M5 | **Relógio do clique e da rolagem** vindo do gerador MIDI em vez da conta própria em `score-timing.ts` | `MidiFileGenerator` + `MidiTickLookup` | Corrige 2.1 e remove código nosso | Médio |

Nota sobre M1 na TAB: alphaTab muda a altura escrita, não a casa. Para TAB há três
saídas honestas: manter as casas e mostrar "Capo/tom original" (como hoje), recalcular
as casas em código nosso, ou permitir transpor só no modo Partitura. Verificar no
navegador antes de prometer.

## 4. Novas features que o alphaTab já entrega quase prontas

### F1. Ouvir e estudar o solo (sintetizador)

`AlphaTabApi` com `player.enablePlayer` + SoundFont `sonivox.sf3` (977 kB, já vem no
pacote) dá:

- tocar/pausar o trecho com cursor andando nas notas (`enableCursor`,
  `enableAnimatedBeatCursor`, `enableElementHighlighting`);
- **velocidade reduzida** sem mudar o tom (`playbackSpeed`, ex.: 50%, 75%);
- **loop de compassos** (`playbackRange`, `isLooping`, seleção arrastando:
  `enablePlaybackRangeSelection`);
- **contagem de entrada e metrônomo** do próprio arquivo (`countInVolume`,
  `metronomeVolume`), já certos em ritornelo e mudança de andamento;
- solo/mudo por faixa (`changeTrackSolo`, `changeTrackMute`): ouvir só a guitarra, ou
  tudo menos a guitarra para tocar junto;
- tocar uma nota ao tocar nela (`noteMouseDown` + `playNote`).

É a feature de maior valor para "ensaio de pé". Conflitos a decidir: CONSUMER.md diz
"sem worker ou SoundFont" (escolha de peso e de offline) e o sintetizador usa
AudioWorklet/worker. O VISAO.md põe "player áudio sincronizado" fora de escopo, mas
isso fala da faixa de áudio do host, não de tocar a partitura. Precisa de ratificação.

Também substituiria o `beepNote` com oscilador de `src/vue/edit/score/playback.ts`
no editor de notação.

### F2. Criar a cifra a partir do arquivo Guitar Pro / MusicXML

O arquivo traz o que a cifra precisa:

| No arquivo | Vira no ChordPro |
|---|---|
| `masterBar.section` (marcadores) | `{start_of_verse}`, `{start_of_chorus}`, `{comment}` |
| `beat.chord` / `chordId` (nome do acorde por tempo) | `[C]` na posição da sílaba |
| `track.lyrics` / `beat.lyrics` (MusicXML: `importer.beatTextAsLyrics`) | letra |
| `score.tempo`, fórmula de compasso, `tempoAutomations` | `{tempo:}`, `{time:}` |
| duração real dos compassos | marcas `x///` contadas do arquivo, e `{duration:}` |
| `score.title`, `artist`, `album`, `music`, `words` | metadados |
| `staff.capo`, afinação | `{capo:}`, comentário de afinação |

Isso respeita o AGENTS.md §9–10: as marcas viriam da duração escrita no arquivo, não
de estimativa. Encaixa no `ImportScoreDialog` (que já lê o arquivo) como "Criar cifra
deste arquivo", ao lado de "Usar como solo". Ressalva: muitos GP não têm letra nem
acordes nomeados (as fixtures atuais têm acordes em `chords.gp` e `rhythm.gp`, e
nenhuma tem letra); a UI deve dizer o que faltou.

### F3. Exportar o trecho, MIDI e áudio de estudo

- **Só o trecho em `.gp`**: `exporter.Gp7Exporter` sobre a cópia recortada. Hoje
  "Baixar" entrega o arquivo inteiro.
- **MIDI** do trecho: `MidiFileGenerator` (para levar para DAW ou outro app).
- **Áudio WAV** do solo a 70% para estudar no fone: `api.exportAudio` (1.8+).
  Depende de F1.

### F4. Mais formas de ver o arquivo

| Opção | Recurso | Para quem |
|---|---|---|
| TAB e Partitura juntas | `StaveProfile.ScoreTab` / `staff.showStandardNotation && showTablature` | quem lê pauta e quer a digitação |
| Notação de cancioneiro | `NotationMode.SongBook` (bends e let ring simplificados) | público de igreja, leitura menos carregada |
| Várias faixas juntas (guitarra + baixo) | `renderScore(score, [i, j])` | ensaio de banda |
| Uma linha horizontal no palco | `LayoutMode.Horizontal` | tela pequena / pedal de virar |
| Paginação do próprio arquivo | `LayoutMode.Parchment` + `SystemsLayoutMode.UseModelLayout` | quem quer a mesma quebra do Guitar Pro |
| Notação de barras (ritmo de base) | `staff.showSlash` | violão base, liga com a ideia de `x///` |
| Diagramas de acorde do arquivo | `NotationElement.ChordDiagrams` | quando o arquivo traz o shape da gravação |

Cada uma é um item a mais no menu de três pontos do trecho. Todas passam pela mesma
`drawNotation`, só mudando configurações.

### F5. alphaTex como notação escrita dentro da cifra (longo prazo)

Hoje `{x_titan_start_of_score}…{x_titan_end_of_score}` usa modelo próprio
(`src/core/score.ts`) + VexFlow (segundo engraver, segundo peer opcional). O alphaTab
1.9 tem alphaTex com parser de AST e diagnósticos com posição
(`importer.AlphaTexImporter`, `AlphaTexErrorWithDiagnostics`) e exportador
(`exporter.AlphaTexExporter`). Ganhos: um engraver só, bends/ligaduras/quiálteras que
o modelo próprio não tem, erros sublinhados no editor de fonte. Custo: migrar o
editor visual de notação e o formato salvo, com conversão de cifras antigas. Só vale
se o editor de notação for crescer; não é para agora.

### F6. Partitura sincronizada com a faixa de áudio (futuro, fora de escopo hoje)

`PlayerMode.EnabledBackingTrack` / `EnabledExternalMedia` com pontos de sincronia
(`updateSyncPoints`, `BackingTrackSyncPoint`, gravados em arquivos GP8) fazem o cursor
seguir uma gravação real. Combina com as faixas de áudio de referência que já temos,
mas o VISAO.md exclui sync de áudio. Registrar como possibilidade, não implementar.

## 5. Ordem sugerida

1. `pnpm install` local (2.2) e decidir a faixa do peer (2.3).
2. Fixture real com ritornelo + relógio pelo gerador MIDI (2.1 / M5).
3. Transpor a Partitura com a cifra (M1) e destacar o compasso atual (M2): baratos e visíveis.
4. Cache da cópia isolada (2.4).
5. Decisão de produto sobre F1 (sintetizador). Se sim, F1 → F3 (áudio de estudo).
6. F2 (criar cifra do arquivo) como feature própria do importador.
7. F4 item por item, conforme pedido de usuário.
8. F5 e F6 ficam registrados.

Cada feature segue o AGENTS.md: MINOR no semver, linha em `## [Unreleased]` no
CHANGELOG escrita para o músico, fixtures reais em `fixtures/`.

## 6. Decisões do dono do produto (2026-12-08)

- **Versão:** fica no alphaTab 1.8.x (`>=1.8.4 <1.9`). O 1.9 exige a marca visível "♪ alphaTab.net" em toda partitura, e removê-la exige permissão dos mantenedores (https://alphatab.net/docs/attribution). Subir de versão só com essa permissão ou aceitando a marca.
- **Ritornelo no modo Partitura:** a página desce uma vez só (linear). Cada compasso fica na tela pelo tempo somado de todas as vezes que é tocado, e o ritornelo ganha um aviso visual. A tela não pula de volta.
- **Transposição:** a Partitura transpõe com a cifra. A TAB mantém as casas do arquivo e mostra o aviso "TAB no tom original".
- **Escopo:** todas as features (F1–F6) serão feitas. F5 e F6 começam por um documento de desenho aprovado antes do código. A F6 muda o VISAO.md (sync de áudio deixa de ser fora de escopo para a partitura).
- **Regra para todas:** nada muda no que já aparece por padrão. Opções novas ficam no menu de três pontos ou no cartão do solo.
- **Fixtures novas** (alphaTab `9dc087c`): `repeat-alternate-endings.gp`, `directions.gp`, `lyrics.gp`, `beat-lyrics.gp`, `syncpoints.gp`.
- **Criar cifra do arquivo (F2):** com a cifra vazia, preenche direto. Com conteúdo, pergunta "Substituir a cifra atual pelo rascunho do arquivo?" (Substituir / Cancelar).
- **Formas de ver (F4):** ficam num grupo recolhido "Exibição ›" no menu de três pontos do solo. O menu de hoje não muda até alguém abrir o grupo.
