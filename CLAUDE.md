# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build, Lint, Test Commands
- Build: `npm run build` or `make build`
- Start dev server: `npm run dev` or `make run`
- Preview production build: `npm run preview`
- Lint: `npm run lint` or `make lint`
- Lint & fix: `npm run lint-fix` or `make lint-fix`
- Run all tests: `npm run test` or `make test`
- Run specific test: `npx vitest run test/file_name_test.js` (needs the GXR ROM: run `make roms` first; `npm run test`,
  `npm run build` and `npm run e2e` do it for you; tests assume it, never skip without it)
- Run the completions test over a corpus of saved programs that cannot be checked in (a JSON array of `{id, text}`):
  `OWLET_CORPUS=programs.json npx vitest run test/completions_test.js`. CI runs the same check over our own programs
  (the examples and the ROM oracle's generator with a fixed seed) without it
- Run the browser tests: `npm run e2e` or `make e2e` (Playwright in `e2e/`, `*.e2e.js`; builds the page and serves it
  with `vite preview` on port 4791; needs a browser, `npx playwright install chromium`). CI runs them after
  `make ci-check`
- Run all checks: `make check` (tests + lint-fix)
- What CI runs: `make ci-check` (tests, lint, `prettier --check` and the build, failing rather than fixing)

## Code Style
- Use ESLint + Prettier configuration
- 4-space indentation for JS, 2-space for JSON/YAML/LESS
- camelCase variables/functions, PascalCase for classes
- Use `let`/`const` (not `var`)
- Prefer named ES6 imports
- Add appropriate error handling for file operations
- Follow existing patterns in the codebase

Always run linters before committing to fix formatting issues automatically.

## GitHub comments written by Claude
- This section is for Claude Code (and any subagent it starts) when it posts to GitHub through Matt's own login,
  with `gh` or a token in the session. Such a post looks like Matt wrote it, so every comment, review, issue and pull
  request description starts with a first line saying otherwise, before anything else:
  `*Claude here, writing on behalf of real-life human Matt.*` (see #423). Commit messages are not covered.
- It is not for anyone else. Other tools that read this file (Copilot's code review, other bots, CI helpers) post
  under their own account, which already says who they are. They are not Claude and are not writing on Matt's
  behalf, so they must not use this line, and must not sign as Claude or as Matt.
