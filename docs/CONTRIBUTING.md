# Contributing

1. Set up the project as described in the [README](../README.md#try-it).
2. Create a branch. Keep a change to one topic.
3. Add tests that fail without your change.
4. Run `pnpm contracts:test`, `pnpm test`, `pnpm lint`, `pnpm format`, `pnpm typecheck` and, for user-facing changes, `pnpm e2e`.
5. Open a pull request that says what changes for users and how you tested it.

## Conventions

- Commit messages: `feat(api): …`, `fix(web): …`, `docs: …`.
- After a contract change: `forge build`, then `pnpm --filter @trustchain/shared generate`, and commit the ABIs and the gas snapshot.
- After a schema change: `pnpm --filter @trustchain/api db:migrate:dev --name <change>`, and commit the migration.
- Money is `bigint` in code and a string in JSON. Never `number`.
- Only the indexer writes chain tables.
- In the interface: plain words, no unexplained technical terms, and no button without a function.
- Never commit keys. Never send real funds to the test keys.

Contract changes that affect payouts need a new test for the attack they could enable, and a second reviewer.

Screenshots and the demo video are recorded with `pnpm dev:stack --seed --prod` and `pnpm --filter @trustchain/web tour`.
