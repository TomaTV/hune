export default function manifest() {
  return {
    name: 'Hune',
    short_name: 'Hune',
    description: 'A browser as light as the wind.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0E0C11',
    theme_color: '#0E0C11',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
