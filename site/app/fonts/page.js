import { notFound } from 'next/navigation';
import { Space_Grotesk, Albert_Sans, Funnel_Display, Red_Hat_Display, Epilogue, Host_Grotesk } from 'next/font/google';
import './fonts.css';

// Dev-only specimen to choose the next brand face. Not linked anywhere, not indexed, 404 in production.
// To switch the site afterwards: replace Space_Grotesk in app/layout.js (it feeds --nf-sans, which --font-sans reads).

const current = Space_Grotesk({ subsets: ['latin'], weight: ['400', '500'] });
const albert = Albert_Sans({ subsets: ['latin'] });
const funnel = Funnel_Display({ subsets: ['latin'] });
const redhat = Red_Hat_Display({ subsets: ['latin'] });
const epilogue = Epilogue({ subsets: ['latin'] });
const host = Host_Grotesk({ subsets: ['latin'] });

const faces = [
  ['Space Grotesk', 'Current face, for reference.', current],
  ['Albert Sans', 'Calm Scandinavian geometric: open, round, quiet; the closest to "light".', albert],
  ['Funnel Display', 'Soft, airy display with gentle curves; the most distinctive without being loud.', funnel],
  ['Red Hat Display', 'Wide and open, elegant in the large sizes; a little corporate in small text.', redhat],
  ['Epilogue', 'A grotesk with a slight editorial edge; warm, sturdy, good in long text.', epilogue],
  ['Host Grotesk', 'Neutral modern grotesk with crisp details; the safest, least characterful.', host],
];

export const metadata = { title: 'Type specimen — Hune', robots: { index: false, follow: false } };

function Panel({ night }) {
  return (
    <div className="f-panel" data-night={night}>
      <p className="f-word">Hune</p>
      <p className="f-scenes"><span>Light</span><span>Fast</span><span>Private</span></p>
      <p className="f-soon">Soon</p>
      <p className="f-headline">A browser as light as the wind.</p>
      <p className="f-body">
        Open source, written in Rust, built on Servo. Hune opens pages fast, lets idle tabs sleep, blocks trackers
        before they load, and keeps what you do on your machine.
      </p>
    </div>
  );
}

export default function Fonts() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <main className="f-page">
      <header>
        <h1>Type specimen</h1>
        <p>Dev only. Each candidate is free for commercial use (SIL Open Font License, Google Fonts) and self-hosted by next/font.</p>
      </header>
      {faces.map(([name, take, font]) => (
        <section key={name} className={`f-face ${font.className}`}>
          <div className="f-label"><h2>{name}</h2><p>{take}</p></div>
          <div className="f-panels"><Panel night={false} /><Panel night /></div>
        </section>
      ))}
    </main>
  );
}
