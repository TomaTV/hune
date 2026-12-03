// What exists today, from gecko/FEATURES.md: only what is built and checked. Import and the translations say where they stand.
const features = [
  ['Tabs', 'A vertical list grouped by day. Hidden tabs are throttled, idle ones sleep and give their memory back, and a page shows what each tab and extension costs.'],
  ['Spaces', 'Each with its own colour, and optionally its own cookies and sign-ins. Essentials are shared by every space.'],
  ['Glance and split view', 'Alt+click a link to open it in a card over the page. Drag a tab onto the page to split the view, up to four panes.'],
  ['Private', 'Strict tracking protection by default, no telemetry, no Google or Microsoft services. uBlock Origin is set to install on first start.'],
  ['Day and night', 'Sand by day, a desert night after dark, or follow the system.'],
  ['Import', 'Bookmarks, history, cookies, passwords and open tabs from Firefox; bookmarks, history and passwords (through a CSV) from Chromium browsers. Checked on hand-made profiles so far, real ones next.'],
  ['12 languages', 'Built in, picked at first start. Ten of them are machine-drafted and wait for a native read.'],
  ['Mods and extensions', 'CSS files for the interface or for sites, managed in settings. WebExtensions run as they are.'],
];

export function Features() {
  return (
    <section className="m-features m-wrap" id="features">
      <p className="m-kicker">Made for every day</p>
      <h2 className="m-title">Light on your machine. Quiet about you.</h2>
      <dl className="m-facts-list m-features-list">
        {features.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
    </section>
  );
}
