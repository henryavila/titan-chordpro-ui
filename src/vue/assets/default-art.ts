import art from './audio-ref-default.jpg'

// One import so the library bundle inlines the default art once: the local binding
// also stops Rolldown's `inlineConst` from copying the image at each use site.
const defaultArt: string = art

export { defaultArt }
