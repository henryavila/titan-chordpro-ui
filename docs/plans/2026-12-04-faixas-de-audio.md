# Plano — Faixas de áudio em lista (F3 do Virtual SDA)

> **Estado:** decisões G1 a G6 tomadas pelo operador em 04/12/2026. T1 a T6 implementadas em 05/12/2026 na branch `feat/faixas-audio`; falta a T7 (versão). Pendências na seção 6.
> **Desenho aprovado:** artefato Titan Chodpro UI, página "Titan Faixas de Áudio",
> versão `1796417259-3fc3`. O gerador da página é
> `sda2/.worktrees/_titan-faixas-design/gerar.py` (o arquivo que ele grava tem o mesmo
> sha256 da página publicada: `cffe5293…d2d7d`).
> **Pedido:** `sda2` `docs/v5/handoff-titan-faixas-de-audio.md` (branch `v5`).
> **Plano do consumidor:** `sda2` `docs/superpowers/plans/v5-kits-com-guia.md`, fase F3.

## 1. O que muda para quem usa

Hoje o cartão de áudio tem duas faixas fixas, Cantado e Playback. Passa a ter uma lista
de faixas em grupos que o app manda ("Referência", "Com guia", "Só instrumento"…).

- **Escolher:** um seletor mostra a faixa que toca. Ao tocar nele, abre a lista por grupo:
  uma folha de baixo no celular e um painel no lugar do cartão no computador.
  Um grupo só, com até 3 faixas, mantém os botões lado a lado de hoje.
  Uma faixa só fica sem seletor.
- **Rótulo:** o nome da faixa. O grupo aparece depois de um ponto só quando outro grupo
  tem uma faixa com o mesmo nome ("Piano · Com guia").
- **Trocar de faixa** continua do mesmo ponto da música.
- **Uma faixa por música no aparelho:** cada faixa tem um ícone de baixar. Escolher outra
  troca a guardada; a anterior só sai quando a nova termina de baixar. Um aviso curto diz
  qual entrou e qual saiu. Tocar no anel cancela; tocar na guardada a tira.
  O cartão diz qual está no aparelho. No celular, o fone mostra o anel enquanto baixa.
- **Estados:** baixando, guardada, não baixou, sem espaço, faixa que não toca, sem rede.

## 2. Validação do desenho

### Confere com o pedido

| Pedido (handoff) | Quadro | Situação |
|---|---|---|
| Seletor por grupo, celular e computador, cartão aberto e fone | B1–B4, C3 | ok |
| Rótulo com o grupo só onde ajuda a distinguir | C1, C2 | ok |
| Uma faixa por música, ícone por faixa, troca sem confirmação | D1–D3, D6, D7 | ok |
| A anterior só sai quando a nova termina | D2 (nota) | ok |
| Tocar no anel cancela | D6 | ok |
| Cache automático não aparece como baixado | D1, D7 | ok |
| Baixando, baixada, falha, sem espaço | D2, D4, D5, D6 | ok |
| Uma faixa só, um grupo só, faixa que não toca, sem rede | E1–E5 | ok |
| Limite de grupos e faixas definido pelo desenho | nota da seção 1 | ok, com a ressalva G1 |
| Tema claro | F1, F2 | ok |
| Base no cartão do pacote 0.10 | A1–A4 | ok: classes, tokens e ícones conferem com `TitanChordproAudioRef.vue` e `titan-chordpro.css` |

### Pontos que o desenho não fechava (decididos em 04/12/2026)

- **G1. Limite.** A nota do desenho diz "até 4 grupos e até **12 faixas por grupo**".
  O plano do sda2 e a memória dizem "4 grupos e **12 faixas**", o que dá a entender 12 no total.
  **Decidido:** segue o desenho, 4 grupos × 12 faixas por grupo. A lista rola dentro da folha.
  O plano do sda2 precisa da mesma correção.
- **G2. Faixa ao abrir a próxima música.** O desenho não dizia qual faixa abre.
  **Decidido pelo operador:** a faixa que está tocando continua. Quem escolheu Piano e
  troca de música continua em Piano, se a música seguinte tiver essa faixa (mesmo grupo e
  mesmo nome). Se não tiver, abre o padrão, que é Cantado.
  - O pacote é genérico e não conhece o nome "Cantado": o padrão é a **primeira faixa da
    lista**. O app manda Cantado em primeiro (o sda2 precisa garantir essa ordem). Nas
    cifras antigas, a primeira já é Cantado.
  - A escolha vale para o aparelho: fica guardada e vale também quando a pessoa volta outro dia.
  - A faixa guardada no aparelho não muda qual faixa abre; ela só faz aquela faixa tocar sem rede.
  - Sem rede, se a faixa escolhida não pode tocar, abre a guardada daquela música; senão,
    a primeira que toca.
- **G3. Sem rede, faixa no cache automático.** No E5, todas as faixas não guardadas ficam
  apagadas. Uma faixa que a pessoa ouviu há pouco pode estar no cache automático e tocaria.
  **Decidido:** a que está no cache automático toca, sem ser marcada como baixada.
- **G4. "Fica no aparelho até a pessoa trocar ou tirar."** O navegador pode apagar o que um
  site guarda. O Safari do iPhone apaga depois de 7 dias sem uso quando o site não está na
  tela de início. O pacote pede armazenamento persistente (`navigator.storage.persist()`)
  ao guardar. Ao abrir a música, confere se o arquivo ainda está lá. Se sumiu, baixa de novo
  quando houver rede, e até lá mostra a faixa como não guardada.
  **Decidido:** a promessa vale até o navegador apagar.
- **G5. Música sem identidade.** A faixa guardada é por música. A identidade vem de
  `songId` (prop) ou do id do item da lista. **Decidido:** sem nenhum dos dois, o ícone de
  baixar não aparece.
- **G6. Arquivo novo da faixa guardada.** Quando o host troca o arquivo (outra URL, por
  exemplo outro hash), a faixa guardada fica velha. **Decidido:** o novo baixa em segundo
  plano quando houver rede; o velho só sai quando o novo termina (a mesma regra da troca).
  Sem rede, toca o velho.
- **G7. Manter a posição na troca.** Stems da mesma separação andam juntos. Cantado e
  Playback podem não andar (introdução diferente). O desenho aprovou manter a posição.
  Fica registrado o risco; não muda o plano.
- **G8. Tamanho no "Sem espaço".** O D5 diz "Esta faixa pede 7 MB". O tamanho só se sabe
  com o `Content-Length`. Sem ele, o texto sai sem o número.

### Efeitos no pacote que o desenho não mostra

- **Pré-carga.** Hoje o pacote enche o cache com Cantado e Playback da música e das
  vizinhas. Com 10 faixas por música, isso baixaria cerca de 10 vezes mais e estouraria
  os 100 MB. A pré-carga passa a buscar **só a faixa que abriria** em cada música
  (regra do G2: a escolhida, se a música tiver; senão, a primeira).
- **Troca reinicia hoje.** `useAudioRef` volta ao 0 quando a URL muda, e um teste exige isso
  (`tests/vue/audio-ref.test.ts`, "reloads when the URL hash changes"). A troca de faixa da
  mesma música passa a manter a posição; a troca de música continua no 0.
- **Teto do cache.** A faixa guardada vai num balde próprio, fora dos 100 MB e fora do limite
  de 20 MB por arquivo do cache automático. Só a cota do navegador limita (estado
  "Sem espaço"). Isso responde à pergunta do F3 do sda2.
- **CORS.** Guardar exige que o arquivo responda com CORS. Sem CORS, a faixa toca pela rede
  e o guardar falha com "Não baixou". O sda2 precisa conferir o CORS do R2.

## 3. Contrato novo

### Diretiva

```
{x_titan_audio_track: Referência | Cantado | https://cdn.exemplo/cantado.m4a}
{x_titan_audio_track: Referência | Playback | https://cdn.exemplo/playback.m4a}
{x_titan_audio_track: Com guia | Piano | https://cdn.exemplo/piano-guia.m4a}
{x_titan_audio_track: Só instrumento | Piano | https://cdn.exemplo/piano.m4a}
```

- Uma linha por faixa, na ordem em que aparecem. Os grupos seguem a ordem da primeira faixa
  de cada um.
- Campos separados por `|`: grupo, nome, endereço. Grupo e nome não podem ter `|` nem `}`.
  O endereço é o resto da linha e passa por `playableAudioUrl` (aceita `audios/…` do zip).
- Fica no bloco da cifra, como `x_titan_audio_sung` (chave da cifra, não da música).
- Linha inválida ou acima do limite (G1) é ignorada e entra nos avisos da cifra.
- Prefixo `x_titan_` (AGENTS §13). Sem alias.

### Compatibilidade

- Se a cifra tem ao menos uma `x_titan_audio_track`, a lista é só essa.
- Senão, `x_titan_audio_sung` e `x_titan_audio_playback` viram um grupo sem nome com
  "Cantado" e "Playback", como hoje. Cifras antigas não mudam de comportamento.
- `setRehearsalAudio`, `audioTracksOf`, `AudioKind` e companhia continuam exportados e
  funcionando (marcados como obsoletos na documentação). Nada é removido nesta versão.

### API pública nova (core, sem Vue)

- `type AudioTrack = { group: string; name: string; url: string }`
- `AUDIO_TRACK_GROUPS_MAX = 4`, `AUDIO_TRACKS_PER_GROUP_MAX = 12` (valores do G1)
- `audioTrackListOf(source): AudioTrack[]` — lê a lista (com a compatibilidade acima)
- `setAudioTracks(source, tracks: AudioTrack[] | null): string` — grava ou limpa
- `audioTrackKey(track): string` — identidade da faixa: grupo + nome (não a URL, que muda)
- `audioTrackLabel(track, all): { name; group: string | null }` — regra do rótulo
- `pickAudioTrack(tracks, { chosen?, playable? }): AudioTrack | null` — regra do G2: a
  escolhida (mesmo grupo e nome), senão a primeira; `playable` filtra o que toca sem rede

### Guardado no aparelho

- Arquivo: Cache Storage `titan-chordpro-audio-pinned-v1` (separado de
  `titan-chordpro-audio-ref-v1`).
- Índice: `localStorage` `titan-chordpro:audio-pin:<songId>` →
  `{ key, url, bytes, at }`.
- Faixa escolhida (G2): `localStorage` `titan-chordpro:audio-track` → `{ group, name }`.
  Grava a cada troca de faixa pelo seletor ou pelos botões.

## 4. Tarefas

Cada tarefa vira um cartão da skill `atomic-skills:delegate`, com gate rodado no host e
revisão de outra família. A rota e os modelos vão para o operador aprovar antes da leva.
Gate base de toda tarefa: `pnpm typecheck` e `pnpm test`. As tarefas com tela somam
`pnpm test:browser` (Playwright).

| # | Tarefa | Depende de | Arquivos principais |
|---|---|---|---|
| T1 | Core: diretiva, leitura, escrita, limites, rótulo, escolha | — | `src/core/audio-url.ts` (ou `audio-tracks.ts` novo), `src/core/charts.ts`, `src/core/define.ts`, `src/core/import/meta.ts`, `src/core/index.ts` |
| T2 | Zip: exportar e importar todas as faixas | T1 | `src/bundle/shared.ts`, `src/bundle/index.ts`, `src/bundle/import.ts`, `src/vue/use/useExport.ts` |
| T3 | Transporte: troca de faixa mantém a posição | — | `src/vue/use/useAudioRef.ts` |
| T4 | Guardar no aparelho: balde, índice, baixar com progresso, cancelar, trocar, tirar | T1 | `src/core/audio-pin.ts` (regras puras), `src/vue/use/audio-pin.ts` (Cache Storage, fetch) |
| T5 | Cartão, seletor, lista, ícones, avisos e estados | T1, T3, T4 | `src/vue/chrome/TitanChordproAudioRef.vue`, componente novo da lista, `src/vue/TitanChordpro.vue`, `src/vue/titan-chordpro.css` |
| T6 | Demo, documentação e changelog | T5 | `demo/` (página media), `docs/CONSUMER.md`, `docs/VISAO.md`, `CHANGELOG.md` |
| T7 | Versão 0.11.0 | T6 | `pnpm release` (MINOR, AGENTS §11) |

T1 e T3 correm juntas. T2 e T4 correm juntas depois de T1.

### T1. Core

- Leitor da diretiva que respeita a máscara de notação e o envelope de cifras (a mesma
  regra das outras chaves de áudio).
- `x_titan_audio_track` entra nas listas de chaves da cifra em `charts.ts` e no editor de
  diretivas (`define.ts`).
- Escrita: `setAudioTracks` troca todas as linhas de uma vez, no bloco certo, e recusa URL que
  não toca (mesma mensagem de `setAudioUrl`).
- **Testes** (`tests/core/audio-tracks.test.ts`): ordem e grupos; `|` no endereço; `}`
  recusado; acima do limite ignorado com aviso; compatibilidade com sung/playback; envelope
  com duas cifras; rótulo com e sem nome repetido; `pickAudioTrack`: escolhida existe,
  escolhida não existe (primeira), mesmo nome em outro grupo não conta, sem rede.
- **Fecha quando** o gate passa e as funções antigas continuam com os testes de hoje verdes.

### T2. Zip

- Cada endereço de `x_titan_audio_track` vira um anexo `audios/…`. Só o endereço é reescrito;
  grupo e nome ficam.
- Serviço online (YouTube etc.) segue a regra de hoje (`ORIGEM.txt`).
- Importar valida o endereço com `playableAudioUrl`.
- **Testes** em `tests/bundle/export.test.ts` e `import.test.ts`: ida e volta com 10 faixas em
  3 grupos; mesma URL em duas faixas vira um anexo só.

### T3. Transporte

- Trocar a URL com a mesma identidade de música guarda a posição e retoma nela (e retoma o
  tocar, se tocava). Trocar a identidade continua no 0.
- O caso "mesma música, arquivo novo" (hash) passa a manter a posição também; ajustar o teste
  que hoje exige 0 e registrar no changelog.
- Guardar por URL a falha de tocar na sessão, para o estado "Não toca" da lista.
- **Testes** em `tests/vue/audio-ref.test.ts`.

### T4. Guardar no aparelho

- Regras puras em core (sem Vue): estados `none | busy | saved | fail | space`, troca só no
  fim, cancelar, tirar, arquivo novo (G6), arquivo sumido (G4).
- Lado do navegador: `fetch` com leitura em partes para o progresso (`Content-Length`;
  sem ele, anel sem número), `AbortController` para cancelar, `QuotaExceededError` vira
  "Sem espaço", `navigator.storage.persist()` ao guardar.
- Tocar: a faixa guardada toca do balde próprio antes do cache automático e da rede.
- Sem `songId` nem item da lista: nada é guardado (G5).
- **Testes** com Cache Storage falso (molde de `tests/vue/audio-cache-store.test.ts`): troca
  completa tira a anterior; falha mantém a anterior; cancelar mantém a anterior; tirar
  limpa balde e índice; a guardada não entra na conta dos 100 MB.

### T5. Telas

- Cartão: a linha das faixas vira seletor (vários grupos, ou um grupo com mais de 3), botões
  (um grupo com até 3) ou rótulo (uma faixa). Ícone da faixa atual ao lado. Linha
  "No aparelho: …" embaixo, com "Sem rede" quando offline.
- Lista: folha de baixo no celular (com véu) e painel no lugar do cartão no computador
  (sem véu, mesma largura, cresce para cima). Cabeçalhos de grupo só com mais de um grupo.
  Tocar no nome troca e fecha. Pé da lista com a regra, o aviso de sem espaço ou o de sem rede.
- Chip do computador: o kicker mostra o rótulo da faixa. Fone do celular: anel enquanto baixa.
- Aviso curto depois da troca: "No aparelho: X · Saiu Y".
- Erro no lugar dos controles com o seletor ainda ativo (E4).
- Central de Mídia: o álbum passa a ser o rótulo da faixa.
- Faixa escolhida (G2): trocar de música mantém a faixa, se a música tiver; senão, a
  primeira. Teste no ensaio com lista: Piano na música 1, música 2 com Piano abre Piano,
  música 3 sem Piano abre a primeira, música 4 com Piano volta a Piano.
- Pré-carga: só a faixa que abriria (regra do G2), na música e nas vizinhas.
- Nomes de classe e `data-*` no namespace `titan-chordpro-*` (AGENTS §15).
- Medidas e tokens do gerador do desenho (`gerar.py`), linhas de CSS 129 a 223.
- **Testes:** `tests/vue/audio-ref.test.ts` para os modos do seletor, rótulo, estados e
  aviso; `tests/browser/audio-ref.spec.ts` para 10 faixas em 3 grupos sem rolar em 390×844 e
  em 1180×720, e para a folha e o painel nos dois temas.
- **Fecha quando** os gates passam e as capturas do navegador batem com B1–B4, D1–D8 e E1–E5
  para o operador aprovar.

### T6. Demo e documentação

- Página de mídia do demo com `audio=faixas`: 10 faixas em 3 grupos, usando os arquivos de
  áudio que o demo já tem (sem inventar cifra nova; AGENTS §5).
- `docs/CONSUMER.md`: a diretiva, a compatibilidade, a API nova, o CORS e a promessa do G4.
- `docs/VISAO.md`: a linha do áudio de referência.
- `CHANGELOG.md` em `## [Unreleased]`, em português, para quem usa o app (AGENTS §12).

### T7. Versão

- `pnpm release` escolhe a versão (deve dar 0.11.0, feature = MINOR). O operador publica com
  2FA. Depois disso o sda2 liga as faixas em `apps/web/utils/cifra.ts` (F4 do plano de lá).

## 5. Fora deste plano

- O site do Virtual SDA mandando as faixas (F4 do sda2).
- O app nativo e o Apple Watch.
- Sincronizar o áudio com a rolagem (continua do host, SPEC §2).

## 6. Como ficou (05/12/2026)

Implementado pela Muse (OpenCode) e revisado pelo Sonnet (`claude-review`, porque a cota do Sonnet no Antigravity estava zerada), com o gate no host em cada tarefa: nenhum erro de tipo novo, `pnpm test` inteiro e, nas telas, os testes de navegador do áudio em Chromium e WebKit.

| Tarefa | Branch | Resultado |
|---|---|---|
| T1 core | `feat/faixas-audio-t1` (PR 107) | 4 graves corrigidos na revisão |
| T3 posição na troca | `feat/faixas-audio-t3` (PR 108) | limpa |
| T2 zip | `feat/faixas-audio-t2` | 5 graves corrigidos |
| T4 guardar no aparelho | `feat/faixas-audio-t4` + CLEAN2 | 7 graves; o da corrida entre músicas com o mesmo arquivo foi fechado na CLEAN2 para a mesma aba |
| CLEAN (core) | só os commits do core | os commits do zip foram descartados: trouxeram 4 regressões |
| T5A player com a lista | + T5AFIX | sem rede, trocar de música continua tocando |
| T5B seletor e lista | + T5BFIX | lista dentro do leitor, não some no Rolar, Esc só dela |
| T5C guardar pelo cartão | + T5CFIX | troca, remoção, re-download e mensagens |
| T6 demo e guia | `?audio=faixas` | o trecho de guardar no aparelho foi reescrito depois da T5C |

**Pendências registradas (casos raros, nenhuma grave aberta no código):**
- Zip: `{x_titan_audio_tracks: …}` (nome parecido) é empacotado como faixa; uma linha de faixa com um só `|` deixa o endereço remoto num pacote "offline" sem erro. A tentativa de corrigir trouxe regressões e foi descartada.
- Guardar no aparelho: corrida entre abas diferentes com o mesmo arquivo; um arquivo pode sobrar no espaço da faixa guardada se um download concorrente falhar; uma re-baixa em segundo plano pulada por causa do download do músico não é tentada de novo; sem rede, uma faixa substituída cujo arquivo antigo o navegador apagou ainda conta como tocável.
- Testes: a regra de descartar a cifra escolhida de uma vizinha é testada só no composable, não na ligação do componente; o teto de altura no celular deitado de verdade (844×390 com a altura mínima do leitor) não tem teste.

