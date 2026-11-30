@AGENTS.md

## Claude Code

- Leashr's hooks are installed in this project (`.leashr/`,
  `.claude/settings.json`). Restart Claude Code after cloning so they load.
- The Leashr skills come from its plugin:

  ```sh
  claude plugin marketplace add Leashr/leashr-skills
  claude plugin install leashr@leashr
  ```

- For a feature, use the Leashr ship chain: `lsh-prd` (numbered criteria, each
  with the command that proves it), then `lsh-prove`, `lsh-review` and `lsh-pr`,
  or `lsh-ship` to run the whole chain.
- Personal, uncommitted instructions go in `CLAUDE.local.md`.
