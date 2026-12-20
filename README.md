# Exit Drill

**Find out what survives when you move your notes.**

Exit Drill compares a Notion HTML export with the files in an Obsidian vault. It shows which pages, local attachments, and links are still accounted for, which changed, and which need a manual check. It does not perform the migration or modify either input.

![Exit Drill showing its workspace setup and synthetic sample audit](docs/preview.png)

## Try it

If you downloaded the release ZIP, open `offline/exit-drill-offline.html` in a modern browser. It runs directly from disk, without Node, a server, or a network connection. [हिंदी में शुरू करें](START-HERE.md).

For the source checkout, you’ll need [Node.js](https://nodejs.org/) 22.12 or newer. Open a terminal in the project folder:

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, then try the built-in demo. Its example files are synthetic, not results from a live Notion migration. You can also download both sample ZIPs from the sample card, choose them in the two inputs, and run the same audit yourself. To serve a production build locally instead:

```sh
npm run build
npm run preview
```

## Audit your migration

1. In Notion, [export your content](https://www.notion.com/help/export-your-content) as HTML. Include subfolders and assets if the export UI offers those options.
2. Use the [Obsidian Importer](https://obsidian.md/help/import/notion) to import the same export into a new vault. Keep the original export unchanged.
3. In Exit Drill, choose the Notion HTML ZIP as the source and the imported Markdown folder or ZIP as the destination. Review the findings before you retire the original workspace.
4. Download an HTML report for offline review or a JSON report for tooling. Review paths, titles, and evidence before sharing either report.

| Finding | What it means |
| --- | --- |
| **Preserved** | The check found matching evidence in both selected inputs. |
| **Changed** | A match was found, but an audited property differs. |
| **Missing** | The source contains evidence that the checker could not find in the selected destination. Check that you selected the complete import first. |
| **Unverified** | The files do not give the checker enough evidence for a confident decision. Check manually. |

## Privacy and scope

The application needs no account, service API key, or backend. Auditing runs in your browser; it does not upload the files. Use a trusted local or self-hosted copy for private work. Reports may reveal metadata even when they do not contain the original documents.

Notion exports do not necessarily contain every workspace feature. Exit Drill compares the files you supply, not the live workspace. It does not certify database behavior, comments, permissions, page history, or the completeness of the original export. Read [Architecture and limits](docs/architecture.md) before relying on a result.

## Tests and deployment

```sh
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

Publish the built `dist/` directory on a static host. To produce the single-file offline version yourself, run `npm run build:offline`. The output is `dist/exit-drill-offline.html`; its bundled dependency notices are embedded. Do not publish your own exports or generated reports. For contributions, see [CONTRIBUTING.md](CONTRIBUTING.md). Exit Drill is [MIT licensed](LICENSE) and is not affiliated with Notion or Obsidian.

## Run an audit in CI

The same engine is available as a local command. Keep a synthetic Notion export and a migrated test vault with your project. Run this after changing your importer, and keep the report as a CI artifact:

```sh
node bin/exit-drill.mjs --source fixture.zip --target test-vault \
  --format html --output migration-report.html --fail-on missing,changed
```

Use `--help` for options. The command returns 1 for findings selected by `--fail-on`, or 2 for an input or execution error. The report is written before the findings-based exit, and an existing report is never overwritten. Do not put private exports or reports in your repo or CI artifacts.
