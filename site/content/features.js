// What makes Hune a little different, from gecko/FEATURES.md: only what is built and checked.
//
// Each feature has a frame for a capture of the real browser. To fill one, set its `media` to a file under public/media/:
//   media: '/media/tabs.webp'                                   an image (webp, avif, png, jpg)
//   media: '/media/tabs.mp4'                                    a video (mp4, webm): muted, looped, plays while on screen
//   media: { src: '/media/tabs.mp4', poster: '/media/tabs.webp', alt: 'Tabs grouped by day' }   with a poster and a description
// `srcNight` (images only) swaps in a night version while the site is in night mode.
// `layout` sets how the feature is laid out, and so the ratio of the image to export for. Captures carry their own rounded corners (transparent webp), the page adds no frame:
//   'wide'   one capture across the content width, the text below it, 16:9 (2400 x 1350)
//   'pair'   consecutive entries, each at 80% of the width and staggered left then right, 16:10 (2000 x 1250)
//   'split'  a full-width capture, the title and the text side by side below it, 4:3 (2000 x 1500)
export const features = [
  { name: 'Tabs', layout: 'wide', media: { src: '/media/tabs-day.webp', srcNight: '/media/tabs-night.webp', alt: 'Design mock-up of the Hune window: a vertical tab list with folders and pinned sites beside the page.' }, text: 'A vertical list grouped by day. Hidden tabs are throttled, idle ones sleep and give their memory back, and a page shows what each tab and extension costs.' },
  { name: 'Spaces', layout: 'pair', media: { src: '/media/spaces-day.webp', srcNight: '/media/spaces-night.webp', alt: 'Design mock-up of the space panel, where a space gets its own icon, gradient and glow.' }, text: 'Each with its own colour, and optionally its own cookies and sign-ins. Essentials are shared by every space.' },
  { name: 'Compact mode', layout: 'pair', media: { src: '/media/compact-day.webp', srcNight: '/media/compact-night.webp', alt: 'Design mock-up of compact mode: the tab list is hidden and the page fills the whole window.' }, text: 'Ctrl+B hides the tab list, or the top bar too, and the page takes the whole window. Move the pointer to the edge and the list slides over the page.' },
  { name: 'Mods and extensions', layout: 'split', media: { src: '/media/mods-day.webp', srcNight: '/media/mods-night.webp', alt: 'Design mock-up of the extensions page, with one extension expanded to show its options.' }, text: 'CSS files for the interface or for sites, managed in settings. WebExtensions run as they are.' },
];
