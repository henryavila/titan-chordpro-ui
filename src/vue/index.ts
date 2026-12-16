import TitanChordpro from './TitanChordpro.vue'

export { TitanChordpro }
export default TitanChordpro
export { computePlaybackRange, createScorePlayer, scorePlayerAvailable } from './chart/score-player'
export type {
  ExcerptPlaybackRange,
  MasterBarTick,
  ScorePlayer,
  ScorePlayerOptions,
  ScorePlayerPosition,
  ScorePlayerSource,
  ScorePlayerState,
} from './chart/score-player'
export type {
  TitanChordproEmits,
  TitanChordproProps,
  EditMode,
  ImageChoice,
  Lens,
  LoadSong,
  NoteNameFormat,
  ModesProp,
  RehearsalFocus,
  SetlistSong,
  SlideImage,
  SuggestionStatus,
  TitanChordproCapabilities,
  WriteMode,
} from './public'
export { resolveEditMode } from './public'
export { fillAudioCache, matchAudio, putAudio } from './use/audio-cache'
export { createAudioPinStore } from './use/audio-pin'
export type {
  AudioPinCheck,
  AudioPinDeps,
  AudioPinKeepFail,
  AudioPinKeepOk,
  AudioPinKeepOpts,
  AudioPinKeepResult,
  AudioPinProgress,
  AudioPinStore,
} from './use/audio-pin'
