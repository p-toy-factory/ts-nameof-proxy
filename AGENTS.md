# AGENTS.md

- **Build before typecheck/test**: Run `pnpm run build` before `pnpm run typecheck`, `pnpm run test:types`, or `pnpm run test` after changing `packages/ts-nameof-proxy`, because `packages/unplugin-ts-nameof-proxy` resolves `ts-nameof-proxy` through its built `./dist` exports.
- **Typechecking**: `pnpm run typecheck` uses each package's `tsconfig.json` (`packages/ts-nameof-proxy/tsconfig.json` omits `strict: true` and covers only `src/`). Run `pnpm run test:types` to check `packages/ts-nameof-proxy` under `tsconfig.typecheck.json` (`strict: true` and `test/**/*.test-d.ts`).
- **Entrypoints**: `packages/ts-nameof-proxy/tsdown.config.ts` (`exports.customExports`) and `packages/ts-nameof-proxy/package.json` (`exports`) both declare `.` and `./strict`. Update both files when changing an entrypoint.
- **Strict variant**: `packages/ts-nameof-proxy/src/strict.ts` re-exports `nameOf`, `namesOf`, `pathOf`, and `pathsOf` from `src/`, and overrides only `pathStringOf` and `pathStringsOf` from `src/strict/`.
- **README symlink**: Root `README.md` symlinks to `packages/ts-nameof-proxy/README.md`. Edit `packages/ts-nameof-proxy/README.md` directly.
