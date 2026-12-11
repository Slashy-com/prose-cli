# Prose CLI

Draft from notes or revise existing writing with [Prose](https://labs.slashy.com/prose) from your terminal. Sign in through your browser to use your existing Prose credits, or use an API key for automation.

The first npm release is in development. The commands below describe that release.

## Quickstart

Requires Node.js 22 or later. Browser sign-in also requires an operating system credential store.

```sh
npm install -g @slashy-labs/prose
prose login
prose write --prompt 'Make this warmer. Keep Tuesday and $450.' --input draft.txt --reference sample.txt
```

Use `--input -` for stdin. Repeat `--reference` for up to five local text files or public HTTPS URLs. The draft goes to stdout. For CI, set `SLASHY_API_KEY` through your secret manager.

For Claude Code and Codex, install the [Prose CLI skill](skills/prose-cli/SKILL.md) in the skills directory your agent uses.

[Prose API docs](https://labs.slashy.com/docs) · [Prose MCP](https://labs.slashy.com/docs/guides/mcp)

## Contributing

Install [Gitleaks](https://github.com/gitleaks/gitleaks), then enable the repository hooks.

```sh
git config core.hooksPath .githooks
npm ci
npm test
```

Use placeholder values in examples and keep API keys, OAuth tokens, local configuration, and customer content outside the repository.
