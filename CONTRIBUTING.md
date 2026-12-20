# Contributing to Exit Drill

Start with a small, reproducible example. A good bug report says which input format you used, what should survive, what Exit Drill reported, and which browser and OS you tested.

**Never attach your own workspace export, vault, private report, or API token to a public issue.** Recreate the problem with a few invented notes, links, and files. If a security issue could expose private data, use the repository’s private vulnerability reporting feature if enabled rather than posting details publicly.

## Develop and verify

Use Node.js 22.12 or newer and install from the lockfile with `npm ci`. Start the local app with `npm run dev`.

1. Add a minimal synthetic fixture or test that reproduces the issue before changing the checker.
2. Keep parsing, matching, and reporting separate. Treat ambiguous matches as **Unverified**; add positive and negative cases for any new matching rule.
3. Run `npm test` and `npm run build`. For changes users can see, run `npx playwright install chromium` and `npm run test:e2e`.
4. For UI changes, try a narrow viewport and keyboard-only navigation. Keep text labels and not just color for report statuses.
5. Describe what you actually tested. If you used a genuine export, say which platform and export options without attaching private content.

Avoid adding telemetry, live API requirements, CDN assets, or upload endpoints. Add dependencies only when they make a concrete improvement to reliability or maintainability.
