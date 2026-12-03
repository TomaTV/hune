import { download } from '../content/site';
import { follow } from './links';

// What the call to action says and where it goes, for the state set in content/site.js
export function downloadAction() {
  if (download.state === 'live') return { ...download.live, disabled: false };
  if (download.state === 'waitlist') {
    const { label, href } = download.waitlist;
    return href ? { label, href, disabled: false } : { label: follow.label, href: follow.href, disabled: false };
  }
  return { label: download.disabled.label, href: null, disabled: true };
}

export function DownloadButton({ small = false, className = '', onClick }) {
  const { label, href, disabled } = downloadAction();
  const cls = `btn${small ? ' btn-small' : ''}${disabled ? ' btn-disabled' : ''}${className ? ` ${className}` : ''}`;
  if (disabled) return <span className={cls} role="link" aria-disabled="true">{label}</span>;
  return <a className={cls} href={href} onClick={onClick}>{label}</a>;
}
