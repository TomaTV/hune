# Progress: Hune on Gecko

One line per milestone (plan: `docs/plans/gecko.md`). Decisions taken alone
are marked **Decision** and explained in `JOURNAL.md`.

| Milestone | State | Proof |
| --- | --- | --- |
| G0 Bootstrap | done | Floorp v12.21.4 in `gecko/`; `deno task feles-build build --phase before-mach` 33 s; Floorp started under Xvfb, `docs/shots/g0-floorp-baseline.png` |
| G2 Privacy defaults | done | `hune/prefs/hune.js`, `hune/policies/policies.json`; `deno run -A hune/netlog.ts --seconds 120` on an empty profile: 6 hosts, all in `docs/connections.md` (was 17 with Google and Floorp hosts). uBlock Origin install: not verifiable here (AMO blocked), in TESTER.md |
| G3 Windows CI | done | `.github/workflows/hune-gecko-windows.yml`; run 1/8 https://github.com/TomaTV/hune/actions/runs/46974191733 success in 3 min 08 s, artifact `Hune-0.1.0-gecko.1-windows-x86_64-portable.zip`, smoke on Windows: profile in `%APPDATA%\Hune`, none in `%APPDATA%\Floorp` |
| G1 Branding | done | Launcher, profile folder, names, icons (16/32 px: `docs/shots/g1-icon-16-32.png`), about dialog `docs/shots/g1-about.png`, hub `docs/shots/g1-hub.png`; `deno run -A hune/strings.ts --check` → 0 visible Floorp strings (credits kept). **Decision:** app icon = the night-tile candidate of `.da/brand.html` |
| G4 Theme | done | `hune/chrome/theme/hune.css` + feature `hune-theme`; day/night/system with a switch; Hune new tab; fonts bundled; shots `docs/shots/g4-{newtab,page,menu,settings}-{day,night}.png`. **Decision:** own new tab page instead of Floorp Start |
| G5 Layout | done | Firefox vertical tabs restyled: New tab on top, Today/Earlier headings, quiet top bar (sidebar, reload, wide centred address bar, extensions, theme, menu), page as inset card, back/forward only when possible, compact mode Ctrl+Shift+S with hover reveal (checked with xdotool). Shots `docs/shots/g5-*`. Window controls and spaces switcher: Windows check / G6 |
| G6 Features | done (peek not done) | Spaces switcher bottom left (`hune-spaces`, first space "Personal"), Ctrl+K palette, Ctrl+Tab with previews, split view (Firefox native), tab folders (Firefox tab groups); shots `docs/shots/g6-*`; shortcuts `docs/shortcuts.md`. **Decision:** reuse Firefox split view and tab groups. Peek/glance: no Floorp base, later |
| G7 Light | done (not measured) | Prefs in `hune/prefs/hune.js` with sources in `docs/light.md`; Floorp inactivity unloading on (30 min, > 1.5 GB). Measurement plan for Windows in `docs/light.md` (note 19 §11). **Decision:** no performance claim until measured |
| G8 Onboarding | done (import not run here) | `about:welcome` Hune page, 7 steps, day/night `docs/shots/g8-*`; opened once on first run; flow checked with Marionette on a fresh profile (done pref, spaces Work+Home, ends on new tab). **Decision:** import through Firefox's migrators and wizard, no new import code |
| G9 Settings | done (no language choice yet) | `about:settings` Hune page, 10 sections, search; Menu > Settings opens it; `hune://name` in the address bar → `about:name` (typed with xdotool); `hune://config` restyled; prefs persist across a clean restart; shots `docs/shots/g9-*`. `hune/prefcheck.ts`: 225 prefs, 0 differ. **Decisions:** own settings page; `hune://` as an address-bar alias, not a protocol |
