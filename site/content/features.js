// What makes Hune a little different, from gecko/FEATURES.md: only what is built and checked.
//
// The home page shows them as one showcase: the list on the left, the capture of the active one on the right
// (on a phone, each capture above its text). To fill a capture, set `media` to a file under public/media/:
//   media: '/media/tabs.webp'                                   an image (webp, avif, png, jpg)
//   media: '/media/tabs.mp4'                                    a video (mp4, webm): muted, looped, plays while on screen
//   media: { src: '/media/tabs.mp4', poster: '/media/tabs.webp', alt: 'Tabs grouped by day' }   with a poster and a description
// `srcNight` (images only) swaps in a night version while the site is in night mode.
// `size` is the image's width and height in pixels, so the page keeps its place before the image has loaded.
// Captures carry their own rounded corners (transparent webp) and are fitted whole into a 16:10 stage:
// export at 2000 x 1250 (16:9 and 4:3 fit too, with space on the sides or above and below).
export const features = [
  { name: 'Tabs', media: { size: [2400, 1350], src: '/media/tabs-day.webp', srcNight: '/media/tabs-night.webp', alt: 'Design mock-up of the Hune window: a vertical tab list with folders and pinned sites beside the page.' }, text: 'Your tabs run down the side, in folders you name. Hidden tabs are throttled, idle ones sleep and give their memory back, and one page shows what each tab and extension costs.' },
  { name: 'Spaces', media: { size: [2000, 1250], src: '/media/spaces-day.webp', srcNight: '/media/spaces-night.webp', alt: 'Design mock-up of the space panel, where a space gets its own icon, gradient and glow.' }, text: 'One space for work, one for the rest. Each has its own colour, and can keep its own cookies and sign-ins. Essentials stay in every space.' },
  { name: 'Compact mode', media: { size: [2000, 1250], src: '/media/compact-day.webp', srcNight: '/media/compact-night.webp', alt: 'Design mock-up of compact mode: the tab list is hidden and the page fills the whole window.' }, text: 'Ctrl+B hides the tab list, or the top bar too, and the page takes the whole window. Move the pointer to the edge and the list slides back over the page.' },
  { name: 'Mods and extensions', media: { size: [2000, 1500], src: '/media/mods-day.webp', srcNight: '/media/mods-night.webp', alt: 'Design mock-up of the extensions page, with one extension expanded to show its options.' }, text: 'Firefox extensions run as they are. Mods restyle the interface or any site with a CSS file, and you manage them in settings.' },
];
