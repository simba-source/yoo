# Contributing to Yoo

Small, focused changes are welcome. Host adapters, accessibility, and licensed voices or original companions are good places to start.

## Setup

1. Fork the repository on GitHub, clone your fork, then create a branch with `git switch -c my-change`.
2. Install Node 22+ and pnpm 9.15.9. Run `pnpm install --frozen-lockfile` from the repo root.
3. Run `pnpm typecheck`, `pnpm build`, `pnpm test` and `pnpm test:browser`. See [test prerequisites](docs/demo-script.md).

## Workflow

- Prefer workspace packages (`@yoo/*`) over duplicating types.
- Keep integrations opt-in and local. Respect host approvals, cancellation, workspace boundaries, provider policies and user privacy.
- Document Windows and POSIX run steps when you change scripts. Add deterministic tests without requiring an account.
- Do not commit secrets, recordings, real transcripts, personal paths, binaries, model weights or unlicensed images. Use original art and document dependencies and licenses.

## Pull requests

- Review `git diff --cached`, commit your change, then `git push -u origin my-change` to your fork. Open a pull request against `main` in the upstream project. Public access does not grant direct push rights.
- Include how you verified it, distinguishing actual host tests from simulations.
- Update docs if protocol or run instructions change.

## License

By contributing, you agree your contributions are licensed under Apache-2.0.
