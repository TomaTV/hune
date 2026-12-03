// What makes Hune a little different, from gecko/FEATURES.md: only what is built and checked.
//
// Each feature has a frame for a capture of the real browser. To fill one, set its `media` to a file under public/media/:
//   media: '/media/tabs.webp'                                   an image (webp, avif, png, jpg)
//   media: '/media/tabs.mp4'                                    a video (mp4, webm): muted, looped, plays while on screen
//   media: { src: '/media/tabs.mp4', poster: '/media/tabs.webp', alt: 'Tabs grouped by day' }   with a poster and a description
// Leave it null and the frame says "Capture to come".
// `layout` sets how the feature is laid out, and so the ratio of its frame to export for:
//   'wide'   one frame across the whole window, 21:9 (2100 x 900)
//   'pair'   two features side by side, 16:10 each (1600 x 1000); consecutive 'pair' entries share a row
//   'split'  the text beside a large frame, 4:3 (1600 x 1200)
export const features = [
  { name: 'Tabs', layout: 'wide', media: null, text: 'A vertical list grouped by day. Hidden tabs are throttled, idle ones sleep and give their memory back, and a page shows what each tab and extension costs.' },
  { name: 'Spaces', layout: 'pair', media: null, text: 'Each with its own colour, and optionally its own cookies and sign-ins. Essentials are shared by every space.' },
  { name: 'Glance and split view', layout: 'pair', media: null, text: 'Alt+click a link to open it in a card over the page. Drag a tab onto the page to split the view, up to four panes.' },
  { name: 'Mods and extensions', layout: 'split', media: null, text: 'CSS files for the interface or for sites, managed in settings. WebExtensions run as they are.' },
];
