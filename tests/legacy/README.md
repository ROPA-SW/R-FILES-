# Legacy E2E Scripts

These files are historical evidence from earlier development stages (Stages 1-5).
They are **not part of the active regression gate** and should not be run as part
of release verification.

## What they are

- Standalone Playwright scripts (using raw `playwright` library, not `@playwright/test`)
- Target the dev server at `http://localhost:5173`
- Use custom assertion and screenshot logic
- Document how the product was verified during construction

## Active test suites

For the current regression gate, use:

```bash
# Unit tests
npx tsx tests/logic.test.ts
npx tsx tests/compare.test.ts
npx tsx tests/integrity.test.ts
npx tsx tests/stage2.test.ts
npx tsx tests/stage3.test.ts
npx tsx tests/stage4.test.ts
npx tsx tests/stage5.test.ts

# Production E2E (against built dist/)
npx playwright test --config=playwright.preview.config.ts

# Benchmark
npx tsx tests/bench.ts
```

These legacy files are preserved for historical reference only. Do not delete.
