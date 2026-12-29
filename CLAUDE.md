# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

BlackCloud Notes is a zero-knowledge, end-to-end encrypted note-taking app. It is an npm workspaces monorepo:

- `frontend/` is React 19, Vite, TypeScript, TipTap, Zustand, Tailwind v4, and shadcn/ui (`src/components/ui/` is generated shadcn code). It is deployed to Vercel.
- `backend/` is Express 5, Mongoose (MongoDB), and JWT cookie auth, compiled to CommonJS.
- `shared/` (`@blackcloud/shared`) holds the encryption config and types shared by both apps. It is built to both CJS and ESM.

The core invariant is that **the server never sees plaintext or keys**. All key derivation, encryption, and decryption happens in the browser. The backend stores and returns only opaque base64 blobs. Never add server-side logic that needs plaintext note content, titles, or keys.

## Commands

Run these from the repo root unless noted otherwise.

```bash
npm install
npm run build --prefix shared   # REQUIRED before running frontend tests/build or backend build (consumers import from shared/dist)
npm run dev                     # backend (tsx watch, :3000) + frontend (vite, :5173) + maildev
npm run build                   # shared -> backend -> frontend

# Frontend (cd frontend)
npm run lint                    # eslint
npx vitest run                  # all tests once (`npm test` starts watch mode)
npx vitest run tests/crypto/aes.test.ts
npx vitest run -t "test name"

# Backend (cd backend)
npm test                        # jest (ts-jest)
npx jest --config jest.config.ts tests/auth/login.test.ts
npx jest --config jest.config.ts -t "test name"
npm run seed                    # tsx src/scripts/seed.ts
```

- Backend tests need the `JWT_SECRET`, `SALT_HMAC_SECRET`, and `RESEND_API_KEY` env vars. Any dummy values work (CI uses fakes, see `.github/workflows/test.yml`). Backend jest maps `@blackcloud/shared` to `shared/src` directly, so it doesn't need the shared build.
- Backend env template: `backend/.env.example`. `EMAIL_PROVIDER=maildev` sends mail to the local maildev instance started by `npm run dev`, and `resend` is used in production.
- The `.js` files next to `.ts` files in `backend/tests/` are stale compiled artifacts. Edit only the `.ts` files. Jest only matches `*.test.ts`, and `npm test` uses `jest.config.ts`, not `jest.config.js`.
- The frontend version (`frontend/package.json` `version`) is injected as `__APP_VERSION__`. Releases bump it with a `chore: bump version to X.Y.Z` commit.

## Architecture

### Envelope encryption (see README and `docs/diagrams/` for the flows)

- The master password goes through Argon2id (via `hash-wasm`, params in `shared/src/config/encryption.config.ts`) to produce 64 bytes. **Bytes 0–31 are the KEK and bytes 32–63 are the auth token.** The auth token is what gets sent as the "password", and the server bcrypt-hashes it.
- A random 32-byte DEK is encrypted with the KEK and stored server-side as `protectedDEK`. Changing the password re-wraps only the DEK. A password *reset* (forgotten password) generates a new DEK, and the backend deletes all of the user's existing notes and tree nodes (`backend/src/utils/deleteUserData.ts`).
- Login is two steps. First the client fetches the salt and params for an email (`getLoginMetaData`). For unknown emails the backend returns a deterministic HMAC-derived fake salt (`SALT_HMAC_SECRET`) to prevent enumeration. Then the client derives the keys and logs in. `protectedDEK` is only returned after that password check (by `login`), or to a signed-in session (`GET /api/auth/protected-dek`, used to unlock the vault). Never return it to anonymous requests.
- Ciphertext format everywhere is base64 of `IV(12 bytes) ‖ ciphertext ‖ GCM tag`, produced by `frontend/src/lib/crypto/aes.ts`. Note content is `JSON.stringify(editor.getJSON())` encrypted with the DEK. Tree node titles (`encryptedTitle`) are encrypted the same way.
- Keys live **only in memory** in `useVaultStore` (zeroed on clear). After a page refresh the vault is locked, and the user must re-enter the password at `/unlock-vault` to re-derive the keys. Never persist the KEK or DEK to localStorage, cookies, or the server.
- Every encrypted record carries `schemaVersion` (and the user carries `argon2Params`) so the crypto can evolve. Keep these in sync with `ENCRYPTION_CONFIG`.

### Data model

- `TreeNode` (folder or file) forms the sidebar hierarchy through `parentId` and `position`. It has soft states (`isArchived`, `isDeleted`), which back the Archive and Trash pages. A file node points to a `Note` through `fileId`. The `Note` holds only `encryptedContent`.
- `GET /api/tree/build` returns the nested tree, and the client decrypts titles recursively (`frontend/src/lib/tree/treeEncryption.ts`). CRUD and moves go through `/api/treeNodes/*`, and content saves go through `PATCH /api/notes/:id`.
- Vault export and import (`/api/vault/*`) move encrypted data. The client decrypts it and converts it to and from Markdown/zip (`frontend/src/lib/export/vault-export.worker.ts`, `lib/import/*`, `lib/renderer/jsonToMarkdown.ts`).

### Backend conventions

- Routes are under `/api/*`, and `index.ts` registers them. Protected routes use the `protectRoute` middleware, which reads the `jwt` httpOnly cookie and sets `req.user`. Always scope queries by `req.user._id`.
- Controllers are wrapped in `asyncHandler`. To return an error, set `res.status(...)` and then `throw new Error(...)`.
- Rate limiters are in `middleware/rateLimiters.ts`. Auth flows (verification codes, resets) use progressive cooldowns (`utils/cooldownHelpers.ts`).
- CORS allows `localhost:5173`, `CLIENT_URL`, `CLIENT_URL_DEV`, and Vercel preview URLs that match `blackcloud-notes-frontend-*.vercel.app`.
- Email templates are HTML files in `src/mailer/templates/`. The build copies them into `dist`.
- Tests are unit tests of controllers with Mongoose models mocked by `jest.mock`. The mock helpers `buildRes` and `buildMockUser` are in `src/lib/testHelpers.ts`.

### Frontend conventions

- `@/` maps to `frontend/src`. API calls go through `lib/axios.ts` (`withCredentials`, `VITE_API_URL` in production).
- State is held in Zustand stores in `src/store/`. Each store exposes selector hooks plus a single `actions` object (for example `useDataActions()` and `useVaultActions()`). `useDataStore` owns the tree and note API calls and does the decryption, so callers pass in the DEK.
- Editor: TipTap extensions are in `lib/editor/extensions.ts`. Autosave lives in `hooks/useEditorSync.ts`: it debounces for 1 second, encrypts with the DEK, then calls `updateNote`.
- Frontend tests (vitest + jsdom) cover the crypto and tree helpers in `frontend/tests/`.
