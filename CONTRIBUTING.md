# Contributing to InvoiceFlow

Thanks for helping improve InvoiceFlow. Bug reports, tests and focused improvements are welcome. Before starting a larger feature, open an issue to discuss its scope.

## Local development

1. Fork the repository, clone your fork and create a branch off the default branch.
2. Install Node.js 22.12+ and run MongoDB locally.
3. Follow the [README setup instructions](README.md#c-how-to-run) to install dependencies and configure development environment variables.
4. Use a local development database and synthetic data only. Never commit credentials, personal information, real invoices or payment data. Do not use the demo credentials in a public deployment.

## Testing

Run the backend tests with a dedicated, disposable MongoDB database (the suite drops test databases):

```sh
TEST_MONGO_URI=mongodb://127.0.0.1:27017/invoiceflow_test npm test
```

Never point this variable at a development or production database. For frontend changes, also run `npm --prefix frontend run build` and manually verify affected screens.

## Pull requests

- Keep changes focused and explain the problem, the solution and the checks you performed.
- Add or update regression tests when changing behavior, and note any tests you couldn't run.
- Avoid changing ledger or authorization invariants without tests.
- Disclose substantive AI assistance and verify the resulting code and documentation.
- By contributing, you agree that your contributions are made available under the project's [MIT License](LICENSE).

For suspected security vulnerabilities, avoid posting sensitive details or exploit data in public issues. Contact the maintainer privately first.
