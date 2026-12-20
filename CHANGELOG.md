# Changelog

## 1.1.1

- Exclude recognizable Notion workspace-details index pages without dropping genuine notes.
- Match notes in ZIPs with an enclosing vault directory without guessing between ambiguous candidates.
- Keep Markdown content between horizontal rules and verify a plain page link even if a separate anchored link appears first.
- Preserve distinct reference checks when file names or anchors contain a tilde.
- Added release regressions covering these cases.

## 1.1.0

- Hosted-ready audit workbench with a refreshed interface and step-by-step guide.
- A two-file sample download path you can test without a Notion account.
- The generated fixture files are recognized on re-upload and remain labeled synthetic.
- Exclude recognizable Notion export sitemaps from the user-note inventory.

## 1.0.0

- Read-only local audit of a Notion HTML ZIP versus an Obsidian Markdown ZIP or folder.
- Evidence for notes, local links, and linked attachment bytes. Ambiguous matches remain unverified.
- Synthetic demo, accessible status filters, and privacy-aware HTML and JSON exports.
- Self-contained offline HTML, a Node CLI for repeatable CI checks, and browser and unit tests.
