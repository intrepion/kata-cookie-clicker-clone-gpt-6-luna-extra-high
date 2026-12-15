# Cookie & Crumb authored coverage

From the repository root with Node 24:

```sh
npm ci --prefix .github/test-fixtures/cookie-crumb-coverage --ignore-scripts
npm exec --prefix .github/test-fixtures/cookie-crumb-coverage -- playwright install --only-shell chromium
npm run --prefix .github/test-fixtures/cookie-crumb-coverage report
```

The opt-in report runs the real HTML and stylesheet in headless Chromium over
localhost, substituting temporary instrumented JavaScript compiled from the
sole authored runtime module. Tests control the virtual clock and randomness
and stage some browser-local saves; shipped files are never modified.
The report does not run automatically in CI or set a threshold.

The verify workflow prints both coverage and shipped-browser results on pull requests without making coverage a merge requirement. Add `-- --shipped` to rerun the same cases against the committed JavaScript.
