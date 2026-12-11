# Demo público (PWA + Cloudflare Workers)

Demo real do `<TitanChordpro>`: hub + standalone + shell + lista. É um **PWA**:
depois da primeira visita com internet, as páginas, as cifras do corpus, as
fontes, o metrônomo e o áudio empacotado abrem sem rede (ícone na tela
inicial, `display: standalone`). Cifra Club e duração do YouTube continuam
precisando do proxy (Cloudflare).

**PWA:** `pnpm build:pages` gera `dist-demo/` com `sw.js` e
`manifest.webmanifest`. O demo é publicado na Cloudflare (Worker com assets),
como descrito em [Build e deploy](#build-e-deploy).

**Persistência de lab:** o overlay pessoal, a fila de sugestões e a cifra

**Persistência de lab:** o overlay pessoal, a fila de sugestões e a cifra
oficial usam `localStorage` do navegador (mesmo `songId`); os arquivos
Guitar Pro/MusicXML enviados ficam no IndexedDB. O demo passa explicitamente
`persistSuggestion`, `suggestionQueue`, `loadBundleAsset` e `uploadScore` ao
viewer. Isso permite validar **local → sugerir com arquivo → persisted →
revisar antes/depois → aceitar → recarregar** em abas do mesmo navegador.
Prefs de tema também sobrevivem ao reload. A demo não sincroniza aparelhos;
para isso, o consumer implementa a API descrita no [guia](./CONSUMER.md#10-edição-e-persistência).

**Papéis (`editMode`)**

| URL | Papel |
|---|---|
| `/standalone.html` ou `?editMode=local` | Músico — overlay + Sugerir |
| `?editMode=persisted` | Admin — oficial + fila |
| `?editMode=none` | Só leitura |
| `?criar=1` | Cifra nova (`persisted`) |

Teste do solo: em `/standalone.html?editMode=local`, importe um arquivo pelo
**+ entre blocos → Guitar Pro / MusicXML**, volte à leitura e envie em
**Minha versão → Sugerir**. Em outra aba, abra
`/standalone.html?editMode=persisted` e toque em **Sugestões dos músicos**.
Depois de aceitar, atualize a página: o arquivo e a cifra oficial continuam
disponíveis. A implementação do host de demonstração está em
[`CifraDemo.vue`](../demo/CifraDemo.vue),
[`suggestion-store.ts`](../demo/host/suggestion-store.ts) e
[`image-store.ts`](../demo/host/image-store.ts).

Query legado `?modes=` ainda funciona (`content`→`persisted`, `both`→`local`).

**Cifra ou letra (lab)**

| URL | O que abre |
|---|---|
| `?lens=letra` | Já na letra — link de cantor |
| `?lens=none` | Já na cifra, mesmo se este aparelho tinha ficado em Letra |
| sem `lens` | última escolha deste aparelho |

**Novidades do alphaTab (lab)**

| URL | O que abre |
|---|---|
| `/standalone.html?novidade=ritornelo` | Ritornelo na Partitura: a cifra com a partitura inteira de `repeat-alternate-endings.gp`. Mude a chave para Partitura e procure o Toca 4× |
| `/standalone.html?novidade=trecho` | Solo do refrão: trecho de 8 compassos da guitarra de `full-song.gp`. Nos três pontinhos, Baixar só o trecho (.gp) e Baixar MIDI do trecho |
| `/standalone.html?novidade=transpor` | Transpor a partitura: um solo de guitarra com TAB de `notes.gp`. Toque no **+** ou **−** do Tom no topo (no celular, toque no chip **Tom** e use Subir/Baixar meio tom; o controle também aparece na leitura Partitura): a Partitura redesenha no novo tom, a TAB mantém as casas e o cartão avisa TAB no tom original |
| `/standalone.html?novidade=compasso` | Compasso atual e marcadores: a partitura inteira de `full-song.gp`. Toque em Partitura, aperte Rolar e acompanhe a faixa sobre o compasso que toca; o nome Chorus aparece sobre o refrão |
| `/standalone.html?novidade=exibicao` | Exibição: formas de ver — um solo de `chords.gp`. Nos três pontinhos, abra Exibição e ligue cada chave para ver TAB com partitura, Cancioneiro, Barras de ritmo e Diagramas do arquivo |
| `/standalone.html?novidade=exibicao-layouts` | Exibição: layouts — um trecho de 8 compassos da guitarra de `full-song.gp`. Nos três pontinhos, abra Exibição e experimente Mais faixas, Uma linha só e Quebra do arquivo |
| `/standalone.html?novidade=criar-cifra` | Criar cifra do arquivo: cifra nova; na tela vazia, Guitar Pro / MusicXML → Criar cifra deste arquivo monta o rascunho direto. O cartão também baixa `beat-lyrics.gp` para testar |
| `/standalone.html?novidade=alphatex` | Notação alphaTex na cifra: cifra com um bloco `{x_titan_start_of_score: format=alphatex}` (bend e slide). Desenha em TAB/Partitura sem arquivo externo e acompanha transposição e PDF |
| `/standalone.html?novidade=ouvir` | Ouvir o solo: um trecho de 4 compassos da guitarra de `full-song.gp`. Nos três pontinhos, toque em Ouvir: a barra toca o trecho, com velocidade, repetição e contagem; uma linha fina acompanha as notas na pauta, e tocar numa nota só ouve aquela nota; em ⋯ → Baixar áudio do trecho, o mesmo som sai em WAV |
| `/standalone.html?novidade=gravacao` | Partitura seguindo a gravação: um trecho de 4 compassos de `syncpoints.gp`, que traz a própria gravação com pontos de sincronia. Nos três pontinhos, toque em ⋯ → Ouvir → Gravação: a barra toca a gravação do arquivo e a linha fina segue a gravação; a Contagem fica desligada e, com a cifra transposta, a barra avisa que a gravação toca no tom original |
| `/standalone.html?novidade=ouvir-partitura` | Ouvir a música na leitura Partitura: a música inteira da guitarra de `full-song.gp`. Toque em Partitura e, nos três pontinhos, em Ouvir: a música toda toca com Faixas (solo e mudo por faixa) e a página acompanha o cursor |

**Áudio de referência (lab)**

| URL | O que mostra |
|---|---|
| `/media.html` | Host completo: leitura, cantado + playback, capa **1024 × 1024** e `defaultAudioArt`. O título da página é o do consumer; a Central de Mídia mostra a música |
| `/media.html?capa=0` | Sem `{x_titan_audio_art:}` na cifra — vale a capa padrão do consumer |
| `?audio=1` | Cantado + playback (demo 2:41 / 65 BPM), capa 1024 |
| `?audio=cantado` / `?audio=playback` | Só uma faixa |
| `?audio=faixas` | 10 faixas em 3 grupos (Referência, Com guia, Só instrumento) |
| `?audio=1&capa=0` | Sem capa do host — arte genérica do pacote (512) |
| `?song=100-nasce-em-mim&audio=1` | *Nasce em Mim* + as duas faixas |
| `/standalone.html?audio=faixas` | Uma cifra com a lista em grupos |
| `/standalone-lista.html?audio=faixas` | Set com a lista em grupos: anterior/próxima na Central de Mídia; pular recomeça do zero |
| `/standalone-lista.html?audio=1` | Set com áudio: anterior/próxima na Central de Mídia; cada cifra uma faixa; pular recomeça do zero |

## O que o proxy faz

O navegador **não** consegue buscar `cifraclub.com.br` / YouTube direto (CORS).  
No `pnpm dev`, o Vite expõe:

| Rota | Papel |
|---|---|
| `/__cifra_fetch?url=` | HTML da cifra. Se a resposta não for a cifra, o proxy monta o HTML da [§11](./CONSUMER.md#11-buscar-no-cifra-club-fetchchart) |
| `/__youtube_duration?id=` | HTML do watch do YouTube (duração → `{duration:}`) |

No Worker, as mesmas rotas vivem em `functions/worker.ts`.  
A demo continua chamando os mesmos paths relativos — local e produção iguais.

Import por **arquivo / colar / PDF** não precisa de proxy.

## Free tier (Cloudflare)

| | Free |
|---|---|
| Static assets | ilimitado |
| Functions (Workers) | **100 000 req/dia**, ~10 ms CPU (espera de `fetch` não conta) |
| Domínio | `*.workers.dev` grátis |

Outras opções gratuitas (se um dia sair do CF): Deno Deploy (~1 M req/mês), Vercel Hobby (uso pessoal). Para este proxy fino, **Cloudflare** é o melhor custo/benefício.

## Build e deploy

```bash
pnpm install
pnpm build:pages          # → dist-demo/
pnpm pages:dev            # static + proxy Worker local (Wrangler)
```

**Workers Builds (Git)**

O `wrangler.toml` é um Worker com assets em `dist-demo/` e o proxy em `functions/worker.ts`. O check **Workers Builds: titan-chordpro-ui** nas PRs roda `npx wrangler preview` (produção: `npx wrangler deploy`). O comando `[build]` gera o demo; com `WORKERS_CI=1` o `prepare` também gera, para o diretório existir mesmo se o passo de build do dashboard estiver vazio.

1. Workers & Pages → Connect to Git (este repo).
2. Build command (opcional): `pnpm run build:pages`
3. Deploy command: `npx wrangler deploy`
4. Preview command: `npx wrangler preview`

**CLI**

```bash
pnpm build:pages
npx wrangler deploy
```

## Segurança do proxy

- Só `cifraclub.com.br` / `www.cifraclub.com.br` em `/__cifra_fetch`. Se a página não for a cifra, o proxy monta o HTML descrito na [§11](./CONSUMER.md#11-buscar-no-cifra-club-fetchchart).
- Só `id` de 11 chars YouTube em `/__youtube_duration`.
- Sem persistência de body.
