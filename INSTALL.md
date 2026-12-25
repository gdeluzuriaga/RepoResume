# Running RepoResume

Open the extracted repo-to-resume.html file. The fictional example works offline. Use a current browser with JavaScript enabled. Reloading discards unsaved edits. Save any needed files first.

## Local private evidence

Only use repositories you are authorized to read. Use an existing GitHub CLI login in a private directory outside the source tree. The Private file panel shows a read-only command to export your merged requests. Choose the resulting JSON and enter the matching username. Never enter a token into the app.

For optional selected patches, run the following from a private directory with Node.js and replace the placeholders. Specify one or more pull request numbers and file paths. Only the first 100 changed files per request are eligible.

```sh
node /path/to/snapshot.mjs OWNER/REPO 17:src/csv.mjs 17:tests/csv.test.mjs
```

Keep private-review.json offline. This helper can include source code. Do not commit the output. See [privacy](PRIVACY.md).

## Development

Use Node.js 24. From the source root, rebuild the standalone file with `npm run build` and check the bundle and evidence rules with `npm test`. The browser tests require Playwright and Chromium. In a disposable working copy run the following commands.

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
npm run test:browser
```

The browser suite runs a local test server and simulates GitHub responses. Check a real public import separately before release.
