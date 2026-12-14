# Contributing to Agent Doctor

A useful bug report includes a small file tree, the command you ran, the
expected finding and the actual output. Use fictional names and dummy values.
Remove private URLs, paths and credentials before sharing reports.

## Development

Use Node.js 22 or later. Run `npm ci` followed by `npm run check`.
To iterate, run `npm test`. Run `npm run format` before submitting a patch.

- Add a minimal temporary project in `test/audit.test.mjs` with one case that should trigger the rule and one that should pass.
- Use `test/cli.test.mjs` for output and exit behavior.
- Keep rule names stable for tools consuming JSON.
- Document new coverage and known blind spots in the README.
- Keep scans offline. Never start a configured server or run repository scripts during a scan.

A pull request should describe the problem, the change and the tests you ran.
