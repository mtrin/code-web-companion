// Shortcut hints in the platform's own words: ⌘ on a Mac, Ctrl elsewhere. The keys are the same on both, since
// CodeMirror's Mod and the page's own shortcuts mean Cmd on a Mac.
export const MAC = /mac|iphone|ipad/i.test(navigator.userAgentData?.platform ?? navigator.platform ?? '')

export function hint(combo) {
  return MAC ? combo.replace('Mod+', '⌘').replace('Enter', '↩') : combo.replace('Mod+', 'Ctrl+')
}
