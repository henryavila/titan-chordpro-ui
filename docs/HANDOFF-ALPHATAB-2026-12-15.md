# Handoff: recursos do alphaTab (Leva 3 + ajustes U1/U2/U1c), 2026-12-15

Para o próximo agente, inclusive um modelo menor (DeepSeek Flash). Leia tudo antes de mexer.
Regras do projeto: [`AGENTS.md`](../AGENTS.md). Relatório da leva: [`plans/2026-12-09-alphatab-leva3-relatorio.md`](plans/2026-12-09-alphatab-leva3-relatorio.md).
Desenho aprovado: [`plans/2026-12-08-alphatab-leva3-design.md`](plans/2026-12-08-alphatab-leva3-design.md).

## Estado

- Tudo foi integrado na `main` a partir do ramo `feat/alphatab-recursos` (merge feito em 2026-12-15).
- Versão no npm: `1.0.0`. As mudanças estão em `CHANGELOG.md`, seção `## [Unreleased]`. **Nada foi publicado.**
- alphaTab fixo em `1.8.4`, com peer `>=1.8.4 <1.9`. Não suba para a 1.9.
- Último gate completo, rodado no commit d92afa3: 2243 testes unitários e 496 de navegador (Chromium + WebKit), todos verdes.

## Pendente (nesta ordem)

1. **Validação do dono (não foi feita).** O dono ainda não conferiu na demo:
   - leitura Partitura do cartão do ritornelo, com Rolar e metrônomo ligados: o clique e o pulso devem acompanhar a faixa do compasso;
   - na Partitura não aparece batida (sem botão, sem faixa, sem som);
   - ao voltar para Cifra ou Letra, Mudo e clique suave voltam como estavam.
   
   Demo: `node scripts/dev-server.mjs` → hub → grupo "Novidades do alphaTab" (`?novidade=ouvir`, `ouvir-partitura`, `gravacao`, `alphatex`).
   Se ele reportar bug, abra um cartão por bug com arquivo, comportamento esperado e teste.
2. **Release**, só depois da validação e com o sim do dono: `pnpm release`. Não escolha o número à mão. Serão features, então MINOR: `1.0.0` → `1.1.0`. Veja `.grok/skills/release/SKILL.md`.
3. Nada mais está aberto. Não comece features novas sem pedido do dono.

## Onde fica cada coisa

| Recurso | Arquivos principais |
|---|---|
| Motor do tocador (AlphaTabApi, worker/worklet, SoundFont sob demanda) | `src/vue/chart/score-player.ts`, `src/vue/chart/score-engine.ts` |
| Barra Ouvir no solo (▶, velocidade, Repetir, Contagem, ✕) | `src/vue/chart/ScorePlayerBar.vue`, `src/vue/use/useScorePlayback.ts`, `src/vue/use/score-playback-state.ts` |
| Cursor nas notas, tocar uma nota | `src/vue/chart/score-beat-map.ts`, `src/vue/chart/body/ChartScoreBlock.vue` |
| Ouvir na leitura Partitura, Faixas | `src/vue/use/useScoreReading.ts`, `src/vue/use/useScoreTrackMix.ts`, `src/vue/chart/ExternalScore.vue` |
| Rolar e contador de tempos na Partitura | `src/vue/use/useScoreRail.ts`, `src/vue/chart/score-timing.ts` (`beatMarks`), `src/core/score-clock.ts` |
| Clique e pulso seguindo a partitura (sem batida na Partitura) | `src/vue/use/useMetronome.ts`, `src/vue/use/useMetronomeStrum.ts`. **Não mude `src/vue/use/useStrumSound.ts`**: Cifra e Letra dependem dele como está |
| Baixar áudio do trecho (WAV) | `src/vue/chart/use-score-audio-export.ts`, `src/vue/chart/download-score.ts` |
| Gravação (GP8 com áudio e pontos de sincronia) | `src/vue/chart/score-player.ts`, `fixtures/notation/syncpoints.gp` |
| Bloco `format=alphatex` | `src/core/score.ts`, `src/vue/chart/body/score-host.ts` |
| Cabeçalho da Partitura, tom (− Tom +), "Só partitura" | `src/vue/chart/ScoreOptionsMenu.vue`, `src/vue/chart/body/ChartScoreMenu.vue`, `src/vue/use/useScoreDisplay.ts` |

Testes de navegador do tocador: `tests/browser/score-song-listen.spec.ts`, `partitura-reading.spec.ts`, `strum-sound.spec.ts`.
Unitários novos: `tests/vue/metronome-score.test.ts`, `tests/vue/score-rehearsal.test.ts`, `tests/vue/score-scroll-reanchor.test.ts`.

## Regras de produto que já custaram retrabalho

- Na leitura **Partitura** com Rolar ligado, quem manda no tempo é o relógio da partitura (`score-clock.ts`). Clique e pulso seguem esse relógio. A batida não toca.
- Ao sair da Partitura, o estado anterior (Mudo, clique suave, fonte) volta exatamente como era. Há teste para isso; não remova.
- Nada muda no que aparece por padrão. Recurso novo fica atrás de menu (⋯) ou de capacidade (`capabilities.player: false` esconde o Ouvir).
- Testes do tocador esperam **sinais reais** (posição avançou, áudio começou). Nunca use prazo fixo (`waitForTimeout`) como prova.
- Auto-scroll: nunca use estimativa de linhas como tempo esperado. Veja AGENTS.md, item 10.
- Changelog em português, para quem usa o app, escrito em `## [Unreleased]` junto com a mudança. Veja AGENTS.md, item 12.

## Como validar (gate)

Rode na raiz do repo, **um gate de cada vez**, e só com `uptime` mostrando carga abaixo de 15:

```bash
pnpm build && pnpm build:pages && pnpm test && pnpm typecheck && pnpm test:browser --reporter=line
```

Exceções conhecidas, que não são culpa sua:

- `pnpm typecheck` já tem erros antigos em `tests/core/charts-envelope.test.ts` (11), `tests/vue/chart-editor.test.ts` (1),
  `tests/vue/chart-switcher.test.ts` (2) e `tests/vue/suggestion-versions.regression.test.ts` (1). Só é falha se aparecer erro
  em outro arquivo ou se essas contagens subirem.
- No navegador, estes testes falham às vezes sem relação com o diff: "dragging Guitar Pro lands after the introduction"
  (1280/390px) e `notation-pdf.spec.ts` "a missing TAB keeps the choice open" (WebKit, em lote).
- Se quase todos os testes Chromium falharem com "waiting for element to be ... stable", o Chromium parou de desenhar
  (monitor desligado). Não é bug do código: rode `--project=webkit` e deixe o Chromium para quando o monitor estiver ligado.
- Para um teste instável do tocador, prove que está estável com `pnpm test:browser <arquivo> --repeat-each=3`.

## Ambiente

- Temporários, builds e caches ficam em `/Volumes/External` (use `$TMPDIR`). Nunca use `/tmp`.
- Worktrees ficam em `/Volumes/External/code/.wt-titan-<id>`. Apague ao terminar.
- A demo no Tailscale (`.claude/launch.json`, config `titan-alphatab-demo-tailscale`, porta 5194) serve o worktree `.wt-titan-int`.
  Para atualizar: `git -C /Volumes/External/code/.wt-titan-int checkout --detach main && pnpm -C /Volumes/External/code/.wt-titan-int install`.
