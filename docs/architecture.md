# Architecture and limits

Exit Drill is a static Vite application built with browser JavaScript. A static host serves the interface and its assets. The audit itself uses locally selected files and does not need a network service.

## Pipeline

1. **Read.** Accept a Notion HTML export ZIP and an Obsidian Markdown folder or ZIP. Keep input files read-only. Uploaded documents are data, not executable page content.
2. **Interpret.** Identify auditable pages, attachment references, and internal links. Resolve folder context before relying on a page name. Ignore remote embeds as evidence for local preservation.
3. **Compare.** Assign preserved, changed, missing, or unverified outcomes using the two supplied inputs. When a match is ambiguous, preserve that uncertainty in the report.
4. **Report.** Show the finding and its supporting evidence. Offer standalone HTML for human review and JSON for tooling. Neither is an assertion about the source workspace beyond the input evidence.

## What an audit cannot prove

- The app cannot tell whether a Notion export includes everything stored in the live workspace. For example, workspace export access and export format can affect what is included.
- A matching filename or page reference is not proof that every paragraph, formatting choice, or anchored section survived. Check the evidence for the specific property tested.
- Permissions, comments, history, live formulas, board interaction, and assets held only by a remote service are outside the core file comparison. Do not infer app behavior from exported files.
- Duplicate names, incomplete destination selections, unfamiliar layouts, and unsupported export variants can lead to findings that need manual review. The built-in demo uses synthetic data and cannot establish compatibility with every Notion or Obsidian release.
- Inputs must be UTF-8. ZIP supports stored and Deflate entries, up to 128 MiB compressed and 128 MiB unpacked, 4,000 entries and 32 MiB per file. ZIP64, nested archives, encrypted and split archives, and symbolic links are unsupported. For split Notion downloads, audit a representative workspace subset in a single export. Large archives are constrained by browser memory. Prefer a scoped export until you have verified a representative sample. Keep untouched backups before migration.

## Privacy boundaries

Audit files on a trusted copy of the app, not on a random deployment. Raw data should stay in the active browser session; do not put private fixtures in a repository. Report metadata such as local paths and note titles can still be sensitive. The app should not execute uploaded HTML, load remote document dependencies, or follow uploaded links as part of the audit.
