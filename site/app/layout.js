import { Space_Grotesk, JetBrains_Mono, Instrument_Serif } from 'next/font/google';
import './tokens.css';
import './globals.css';

const sans = Space_Grotesk({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--nf-sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--nf-mono' });
const serif = Instrument_Serif({ subsets: ['latin'], weight: '400', style: 'italic', variable: '--nf-serif' });

export const metadata = {
  title: 'Hune — a browser as light as the wind',
  description: 'Hune is an open-source desktop browser written in Rust, built on Servo. Fast, frugal, beautiful and private.',
};

export const viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FBF6EE' },
    { media: '(prefers-color-scheme: dark)', color: '#0E0C11' },
  ],
};

const theme = `document.documentElement.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'night' : 'day';
document.documentElement.classList.add('js');`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: theme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
