# Release checks · 1.1.1

- 23 Node tests passed, including command-line behavior, invalid archive handling, sitemap recognition, wrapped vaults, and Markdown reference handling.
- Browser and CLI report rows agreed on two independent synthetic migration runs (35 source notes). The clean pair returned 126 preserved, 0 changed, 0 missing and 3 unverified; the controlled pair returned 119 preserved, 2 changed, 3 missing and 5 unverified. Five deliberate edits changed seven findings.
- A new synthetic ZIP pair passed in the browser and CLI: a generated sitemap was excluded, two real notes with the same title in different folders were matched through a wrapped vault, and the link between them was preserved despite Markdown horizontal separators.
- A public exporter fixture was checked through the CLI: four actual source notes were counted. The recorded destination fixture intentionally omits assets, so its missing asset findings are not evidence of importer data loss.
- The packaged single HTML ran the demo and downloaded an HTML report in Chrome via a local preview. Direct `file://` execution was not reverified in the managed browser because local file URLs were blocked. The automated Playwright browser could not be provisioned in this environment. A local test workflow is included; no GitHub Actions or public hosting run is claimed.

Real exports can differ. The tool reports evidence in the selected files, not a guarantee that migration preserved every workspace feature.
