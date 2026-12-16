import type {
  AccentProp,
  AudioArt,
  ChartStore,
  Lens,
  SaveStrumPresetPayload,
  StrumPreset,
  Suggestion,
  SuggestionStatus,
  ThemeId,
} from '@henryavila/titan-chordpro-ui'

export type { Lens, SaveStrumPresetPayload, StrumPreset }

/**
 * One entry of the rehearsal list, as the host describes it. Declared here, not
 * in `use/useSetlist`, because this file is what the package ships as types.
 */
export type SetlistSong = {
  id: string
  title: string
  subtitle?: string
  key?: string
  /** `{tempo:}` when the host already knows it, even without the ChordPro. */
  tempo?: string | number
  /** `{time:}` when the host already knows it, even without the ChordPro. */
  time?: string
  /** The ChordPro itself, when the host already has it. */
  source?: string
  /**
   * Cifra this song opens on. The file may hold several named charts;
   * absent uses the file default. The musician can switch; that choice
   * stays for this rehearsal until the program sends a different id.
   */
  chartId?: string
}

/** Asked for a song's ChordPro when the list did not carry it. */
export type LoadSong = (id: string, song: SetlistSong) => Promise<string> | string

/** A score the host already has on file, offered when inserting `{image:}`. */
export type ImageChoice = { file: string; label?: string }

/**
 * Active write role while editing: personal overlay on this device, or the
 * official chart the host persists (`save-content`).
 */
export type WriteMode = 'local' | 'persisted'
/** Host mount role — one value per instance. Orthogonal to chrome `mode` (view|edit). */
export type EditMode = 'local' | 'persisted' | 'none'
/**
 * @deprecated Use `editMode`. `content` → `persisted`; `both` warns and maps to `local`.
 */
export type ModesProp = 'none' | 'local' | 'content' | 'both' | 'persisted'

/** Chrome rehearsal profile — orthogonal to reading `lens`. */
export type RehearsalFocus = 'off' | 'batida'
/** How labels above imported notation spell each note. */
export type NoteNameFormat = 'letter' | 'solfege'

let bothWarned = false

/** Resolve the single write role for this mount (editMode wins over deprecated modes). */
export function resolveEditMode(props: {
  editMode?: EditMode
  modes?: ModesProp
}): EditMode {
  if (props.editMode) return props.editMode
  const m = props.modes ?? 'local'
  if (m === 'none') return 'none'
  if (m === 'persisted' || m === 'content') return 'persisted'
  if (m === 'both') {
    if (!bothWarned && typeof console !== 'undefined') {
      bothWarned = true
      console.warn(
        '[titan-chordpro-ui] modes="both" is deprecated; use editMode="local" or editMode="persisted". Treating as local.',
      )
    }
    return 'local'
  }
  return 'local'
}

export type TitanChordproCapabilities = {
  sourcePane?: boolean
  /**
   * Host-owned strum presets on the Batida sheet (list + “Salvar como preset”).
   * Off by default — pass `true` and feed `strumPresets`.
   */
  batidaPresets?: boolean
  /**
   * Paint the rehearsal swipe rails (Safari dead / prev / centre / next).
   * Off by default. Demo: `?zonas=1`.
   */
  debugSwipe?: boolean
  /**
   * Chord-shape modal. On unless the host passes `false`.
   * The instrument switch lives on that screen, not in Mais.
   */
  diagrams?: boolean
  /**
   * Named versions inside one file, managed from the editor (Nova versão,
   * Renomear, Apagar, Tornar padrão). On unless the host passes `false` — for
   * a host that keeps each arrangement as a chart of its own. A file that
   * already has versions still reads and switches between them.
   */
  chartVersions?: boolean
  /**
   * Listen bar on Guitar Pro / MusicXML solos (and `format=alphatex`
   * blocks): Ouvir in the solo's ⋯ menu. On unless the host passes `false`.
   * Needs the alphaTab 1.8.x bundler plugin serving worker and worklet;
   * without it Ouvir hides itself after the first tap.
   */
  player?: boolean
}

/** Cover or lyric-slide background the host wants in the `.slja`. */
export type SlideImage = Blob | ArrayBuffer | Uint8Array

/**
 * Host-facing props of `<TitanChordpro>`. Test-only knobs stay off this type.
 */
export type TitanChordproProps = {
  source?: string
  mode?: 'view' | 'edit'
  /** Initial fallback in preference mode; authoritative value in host mode. */
  theme?: ThemeId
  /** Default preference: musician choice persists. Host: prop always wins. */
  themeControl?: 'preference' | 'host'
  /**
   * Reading lens: chord names, Nashville degrees, or lyrics only.
   * `'letra'` is the singer view (no chords / tab / score). Pass the prop to
   * open already on that projection (share URL for a vocalist). `'none'` opens
   * Cifra. Omit the prop to restore the last Cifra | Letra choice on this
   * device. Survives song changes in a setlist; the musician can still switch
   * from the UI.
   */
  lens?: Lens
  /**
   * Hide rehearsal `{c:}` comments in the reading projection only.
   * Same lifetime as `lens` — persists across songs in a setlist.
   */
  hideComments?: boolean
  /**
   * Rehearsal chrome focus. `'batida'` opens Ensaio Batida (strip + batida
   * sound on Rolar). Orthogonal to `lens`. Session-scoped by default; song
   * changes reset to `off` unless the host keeps the prop set.
   */
  rehearsalFocus?: RehearsalFocus
  loading?: boolean
  autoHide?: boolean
  /**
   * Whether the chart is fitted to the space it has before the musician says
   * anything. On by default; a host that wants the chart at its written size
   * passes `false`. Either way the reader's own toggle wins from then on.
   */
  fitDefault?: boolean
  canEdit?: boolean
  autoInvertScores?: boolean
  /** Labels above Guitar Pro/MusicXML notation: C/D/E by default, or Dó/Ré/Mi. */
  noteNameFormat?: NoteNameFormat
  /** Maps a `{image:}` reference to a URL the host can serve. */
  resolveImage?: (src: string) => string
  /**
   * Write role for this mount. One value — the host already knows frontend vs
   * backend. Default `local`. `persisted` enables official saves + suggestion queue.
   * Orthogonal to chrome `mode` (`view` | `edit`).
   */
  editMode?: EditMode
  /**
   * @deprecated Use `editMode`. `content` maps to `persisted`; `both` → `local` + warning.
   */
  modes?: ModesProp
  /** Whether a reader may send their adjustments to whoever owns the chart. */
  suggestions?: boolean
  /**
   * Opaque id stamped on suggestions from this mount (host-scoped). Used to
   * filter “minhas sugestões” without auth inside the package.
   */
  actorKey?: string
  /**
   * Optional display name prefilled on “Sugerir”. The musician can edit it;
   * the typed name is stamped on the suggestion and shown to the reviewer.
   */
  actorName?: string
  /**
   * Full suggestion queue mirror (all statuses). When set, wins over ChartStore
   * for reads; mutations emit `update:suggestionQueue` for the host to persist.
   */
  suggestionQueue?: Suggestion[]
  /**
   * Host persist for a musician suggestion. Read at send time. When set, Titan waits:
   * resolve → enqueue + toast “Sugestão enviada” and emit `suggestion-created`;
   * reject or a void return → keep Minha versão, toast retry, nothing queued.
   * The POST lives here (`return` the Promise). `suggestion-created` is notify-after-ack.
   * Omit for local-only (demo / no backend). Score suggestions include original
   * file bytes as base64 in `scoreAttachments`; persist and return that field.
   */
  persistSuggestion?: (suggestion: Suggestion) => Promise<void>
  /** Identity of the chart, so a personal version follows the right song. */
  songId?: string
  /**
   * Named cifra inside `source` when the file has more than one.
   * Absent → the file default. The musician can change it; emit `update:chartId`.
   * The same event also comes when a version is created or deleted.
   */
  chartId?: string
  /**
   * The rehearsal list. Two or more turn the mode on: the reader gets the
   * list, prev/next and a place kept per song. With one, or none, nothing of
   * it appears and `source` remains the chart on screen.
   * A song that ships its `source` plays offline; the rest are asked for.
   */
  songs?: SetlistSong[]
  /**
   * Asked for a song's ChordPro when the list did not carry it. TitanChordpro
   * keeps what comes back, and prefetches the neighbours so changing song in a
   * rehearsal never waits on the network.
   */
  loadSong?: LoadSong
  /**
   * Fetch every chart in `songs` (via `source` or `loadSong`) and fill their
   * rehearsal audio into Cache Storage. Default is the song on screen plus
   * both neighbours. For a short rehearsal, not a hymnal.
   */
  prefetchAll?: boolean
  /** Version of the official chart: a bump asks the reader what to keep. */
  version?: string
  /** Scores the host can serve, offered when a `{image:}` block is inserted. */
  images?: ImageChoice[]
  /**
   * Host stores an uploaded score image and returns the `{image:}` reference.
   * Reject, or an empty `ref`, leaves the chart unchanged. The bytes never
   * enter the ChordPro source — `resolveImage` is how the chart shows them.
   */
  uploadImage?: (file: File) => Promise<{ ref: string }>
  /** Stores an original Guitar Pro/MusicXML file; also promotes accepted suggestion attachments. */
  uploadScore?: (file: File) => Promise<{ ref: string }>
  /** Resolves the external solo reference to a fetchable URL (CORS applies). */
  resolveScore?: (src: string) => string
  /** Original attachment bytes for an offline ZIP, including private/authenticated storage. */
  loadBundleAsset?: (reference: string, kind: 'score' | 'image' | 'audio') => Promise<{ bytes: Uint8Array; contentType?: string; filename?: string }>
  /**
   * Colour of the chords, and of everything derived from them.
   * Named `verde` / `teal`, or any host hex / `rgb()` — light and dark are
   * derived from that hue.
   */
  accent?: AccentProp
  /** 0.5–1.5 over the derived fills, edges and glow. The hue does not move. */
  accentStrength?: number
  /**
   * Warn — in the console and on screen — when the host embeds TitanChordpro
   * without giving its parent a height, so the frame collapses to the
   * `min-height` floor and the control bar falls below the fold.
   * Off only for a host that knowingly composes the frame some other way.
   */
  surfaceGuard?: boolean
  /**
   * Where TitanChordpro's remembered choices are kept. Default is this device's
   * `localStorage`; a host that keeps them on the account passes its own.
   */
  storage?: ChartStore
  capabilities?: TitanChordproCapabilities
  /**
   * Host catalog of strum presets for the Batida sheet. The package does not
   * ship or persist these — the consumer owns storage and passes the list.
   * Requires `capabilities.batidaPresets: true`.
   */
  strumPresets?: StrumPreset[]
  /**
   * Host view of connectivity. When omitted, Titan uses `navigator.onLine`.
   * `false` marks Sugerir / Cifra Club and explains on tap; reading still works.
   */
  online?: boolean
  /**
   * Fetches the page behind a link, for "new chart · import". The browser
   * cannot reach another site from inside TitanChordpro, so this is the host's
   * backend. Without it the Link tab says so rather than pretending.
   */
  fetchChart?: (url: string) => Promise<string>
  /**
   * Fetches a YouTube watch page (or already-parsed duration) so a Cifra Club
   * import can fill `{duration:}`. The core parses the HTML; the host does the
   * network. Without it, duration stays a manual field.
   */
  fetchYoutubeDuration?: (videoId: string) => Promise<string>
  /**
   * Reads a PDF that has text. `pdfText` from `titan-chordpro-ui/pdf` does it;
   * it is a prop so the optional `pdfjs-dist` only loads for a host that wants
   * PDF import. Without it, PDFs are refused up front.
   */
  readPdf?: (file: File) => Promise<string>
  /**
   * Cover when the chart has no `{x_titan_audio_art:}`. Square 1024 px for the
   * lock screen. Chart art still wins. Omit → packaged 512 art.
   */
  defaultAudioArt?: AudioArt | null
  /**
   * Cover JPEG/PNG for the `.slja` (LouvorJA `imagens\Capa.jpg`) and the
   * PowerPoint title slide. Omitted → the package default.
   */
  coverImage?: SlideImage
  /**
   * Background for every lyric slide (`imagens\slides.jpg`) in LouvorJA and
   * PowerPoint. Omitted → the package default. The host overrides both independently.
   */
  slidesImage?: SlideImage
}

export type { SuggestionStatus }

export type TitanChordproEmits = {
  'update:source': [value: string]
  /** Request only in host mode: the host accepts by updating its theme prop. */
  'update:theme': [value: ThemeId]
  'update:mode': [value: 'view' | 'edit']
  /** Other version on screen: the musician picked one on the chip, or created / deleted one. */
  'update:chartId': [value: string]
  'update:lens': [value: Lens]
  'update:hideComments': [value: boolean]
  'update:rehearsalFocus': [value: RehearsalFocus]
  dirty: [value: boolean]
  save: [value: string]
  /** Official chart save (`editMode="persisted"`). */
  'save-content': [value: string]
  'suggestion-created': [Suggestion]
  'suggestion-accepted': [
    {
      id: string
      songId: string
      opIds: string[]
      status: SuggestionStatus
      officialText: string
    },
  ]
  'suggestion-refused': [
    {
      id: string
      songId: string
      opIds: string[]
      status: SuggestionStatus
    },
  ]
  'update:suggestionQueue': [Suggestion[]]
  /**
   * Musician asked to persist the current batida draft as a preset.
   * Host assigns `id` (if omitted), stores it, and refreshes `strumPresets`.
   */
  'save-strum-preset': [value: SaveStrumPresetPayload]
  state: [value: Record<string, unknown>]
}
