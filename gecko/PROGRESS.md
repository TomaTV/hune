# Progress: Hune on Gecko

One line per milestone (plan: `docs/plans/gecko.md`). Decisions taken alone
are marked **Decision** and explained in `JOURNAL.md`.

| Milestone | State | Proof |
| --- | --- | --- |
| G0 Bootstrap | done | Floorp v12.21.4 in `gecko/`; `deno task feles-build build --phase before-mach` 33 s; Floorp started under Xvfb, `docs/shots/g0-floorp-baseline.png` |
| G2 Privacy defaults | done | `hune/prefs/hune.js`, `hune/policies/policies.json`; `deno run -A hune/netlog.ts --seconds 120` on an empty profile: 6 hosts, all in `docs/connections.md` (was 17 with Google and Floorp hosts). uBlock Origin install: not verifiable here (AMO blocked), in TESTER.md |
