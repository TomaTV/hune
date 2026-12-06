import { Logo } from '../Logo';
import { footerLinks } from '../links';
import { maker, notAffiliated } from '../../content/site';

export function Footer({ home = true }) {
  return (
    <footer className="m-footer">
      <div className="m-wrap m-footer-row">
        <a className="brand" href={home ? '#top' : '/'} aria-label={home ? 'Hune, back to top' : 'Hune, home'}>
          <Logo />
          <span>Hune</span>
        </a>
        <nav className="m-footer-links" aria-label="Footer">
          {footerLinks(home).map(([label, href]) => <a key={label} href={href}>{label}</a>)}
        </nav>
      </div>
      <div className="m-wrap m-footer-row m-footer-meta">
        <p>Hune by <a href={maker.href}>{maker.name}</a>. Built in the open.</p>
        <p className="m-footer-legal">{notAffiliated}</p>
        <p>Hune (/yn/), the top of the mast. <a href="mailto:hello@hunebrowser.app">hello@hunebrowser.app</a></p>
      </div>
    </footer>
  );
}
