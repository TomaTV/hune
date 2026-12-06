import { download } from '../content/site';

// What the call to action says and where it goes, for the state set in content/site.js
export function downloadAction() {
  const { state } = download;
  if (state === 'disabled') return { label: download.disabled.label, href: null, disabled: true, windows: false };
  const { label, href } = download[state];
  return { label, href, disabled: false, windows: state === 'early' || state === 'live' };
}

// The four panes of the Windows mark, drawn as plain squares
const Windows = () => (
  <svg className="btn-os" viewBox="0 0 16 16" aria-hidden="true">
    <path d="M1 1h6.5v6.5H1zM8.5 1H15v6.5H8.5zM1 8.5h6.5V15H1zM8.5 8.5H15V15H8.5z" />
  </svg>
);

export function DownloadButton({ small = false, className = '', onClick }) {
  const { label, href, disabled, windows } = downloadAction();
  const cls = `btn${small ? ' btn-small' : ''}${disabled ? ' btn-disabled' : ''}${className ? ` ${className}` : ''}`;
  if (disabled) return <span className={cls} role="link" aria-disabled="true">{label}</span>;
  return (
    <a className={cls} href={href} onClick={onClick} aria-label={windows ? `${label} for Windows` : undefined}>
      {windows && <Windows />}{label}
    </a>
  );
}
