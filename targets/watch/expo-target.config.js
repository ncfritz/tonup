// TU Capture's Apple Watch app (docs/plan/capture-lab.md › Apple Watch): a remote for the phone
// on its stand. Built by @bacons/apple-targets into TU Capture only (app.config.ts › capture).
// Colours are Ton Up's Training dark theme (src/theme/palettes.json), as the watch is dark.
/** @type {import('@bacons/apple-targets/build/config').ConfigFunction} */
module.exports = () => ({
  type: 'watch',
  name: 'TUCaptureWatch',
  displayName: 'TU Capture',
  bundleIdentifier: '.watchkitapp',
  icon: '../../assets/capture/icon.png',
  deploymentTarget: '10.0',
  colors: {
    $accent: '#2DD4BF',
    onAccent: '#0E1217',
    accentSoft: '#15302F',
    surface: '#151B22',
    surface2: '#1C242D',
    text: '#E6EDF3',
    muted: '#8B98A5',
    danger: '#F85149',
    pending: '#F5B841',
    pendingSoft: '#343126',
    wire: '#3A4652',
  },
});
