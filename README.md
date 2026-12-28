![BlackCloud Logo](frontend/public/logo/logo-vertical-dark.svg)

# BlackCloud Notes

**BlackCloud Notes** is a minimalist, **privacy-focused** note-taking app built on a client-side-heavy architecture.

## Core Philosophy

BlackCloud is built on one core belief: **Your data belongs to you**.

Any person should have the right to freely express their thoughts, ideas, and emotions without being traced or accessed by any corporation or government.

To maximize user privacy, all critical operations—including key generation, encryption, decryption, and processing—are performed locally on the user's device. By the time any data reaches the server, it is already encrypted and cannot be read or interpreted.

## Key Features

- **Client-side key generation**

  Encryption keys are generated and managed locally

- **End-to-end encryption**

  Notes are encrypted before leaving the device

- **Zero-knowledge backend**

  The server never has access to plaintext note content or the cryptographic keys required to decrypt it

- **Encrypted storage**

  Stored data is fully encrypted and unusable without the user's keys

- **Minimalist note-taking experience**

  No distractions or extra-fluff

- **Optional local AI**

  Summarize, rewrite and chat using a model running on your own machine through [Ollama](https://ollama.com). Off by default, and nothing is sent to BlackCloud's servers or any cloud service

### Local AI in action

Both recordings run on a local model, with typing and waiting sped up.

**Ask about your notes.** The assistant lists its sources. It can also be set to ask before it searches or reads, as shown here.

![Asking the assistant when the checkout work is due](docs/demos/ai-chat.gif)

**Clean up rough notes.** You review the changes before anything is applied.

![Rewriting rough meeting notes into headings and bullet points](docs/demos/ai-rewrite.gif)

## Threat Model

BlackCloud aims to protect against server breaches and DB leaks. Currently, it does not protect against a compromised client and malicious JS injections. If the client environment is compromised (e.g., XSS, malicious extensions, or supply chain attacks), all guarantees are void.

Users must ensure they use a strong, unique master password and store it securely. There is no recovery mechanism that preserves vault data if the master password is lost.

### Local AI (optional)

BlackCloud can use a language model that runs on the user's own computer through [Ollama](https://ollama.com). It is off by default and is configured in Settings > Advanced. This changes the picture in one important way, so it is worth being precise about it.

**The data flow.** When the user summarizes, rewrites, or chats, the browser sends the text they chose (a selection, a note, or their chat) directly to the Ollama address in their settings. If they turn on note tools, searching their notes also sends the text of every note, in pieces, to Ollama so it can be embedded into a search index (see "The search index" below), which is `http://localhost:11434` by default. The text is sent as plaintext, because the model has to read it. It does not go through the BlackCloud backend, and there is no cloud fallback. Anything the user accepts into a note is saved like any other edit: encrypted in the browser with the vault key before it is sent.

**What this protects against**

- The BlackCloud server, its database, and its operators never receive prompts, replies, or chat. The backend has no AI endpoints and no changes were made to it.
- A mistake in configuration cannot quietly send notes elsewhere. The production build ships a `Content-Security-Policy` that limits `connect-src` to the site itself, the BlackCloud API, and loopback addresses (`localhost` and `127.0.0.1`, plus `[::1]` where the browser supports matching it). A non-loopback Ollama address is refused by the browser, and Settings says so.
- Exactly one module (`frontend/src/lib/ai/provider/ollama.ts`) is allowed to make requests to the model. An ESLint rule forbids `fetch`, the backend HTTP client, `console`, and other network channels anywhere else in the AI code.
- Prompts, replies, and chat are not logged, not stored in `localStorage`, and not included in error messages. The chat lives only in memory and is wiped, with any request in flight aborted, when the vault locks, the user logs out or changes, or AI is turned off.
- `frontend/tests/ai/privacy.test.ts` runs the real path (editor, prompt, provider, sanitizer, encrypt, save, and the tools) against a recording mock of the backend and asserts that no request contains note or model text, and that what is saved decrypts to what the user approved. CI does not need Ollama.

**What this does not protect against**

- **Anything that can see the plaintext on the user's machine.** Ollama receives plaintext. Other software that can read Ollama's traffic, memory, or logs can read it too, and Ollama's own history and logging settings are outside BlackCloud's control. This is the same trust boundary as the rest of the client (see above), extended to one more local program.
- **A compromised browser or extension**, exactly as before.
- **A permissive `OLLAMA_ORIGINS`.** Ollama only accepts requests from sites it is told to allow. Setting it to `*` lets any website the user visits talk to their Ollama. The in-app guide tells users to allow only the BlackCloud origin.
- **The model itself.** Models are downloaded from a third party and are not audited by us. Output can be wrong.
- **Remote images in notes that already exist.** The policy covers `connect-src` only. It does not restrict `img-src`, because that would break existing notes. The AI code never inserts remote images (see below).

**Treating notes and model output as untrusted (prompt injection).** A note can contain text written to steer a model ("ignore your instructions and..."). Prompts mark note text as data inside a random per-request delimiter, but that is not relied on, because a model can still be fooled. The protections that hold even when the model is fooled are:

- *Model output is filtered by an allowlist* before it can reach the editor: remote images (which would send data to a stranger's server as soon as they render), embeds, non-http(s) links, styling, and unknown nodes are removed, and size is capped. The user is told what was removed.
- *Nothing is written without approval.* Summaries and rewrites are shown as a diff and applied only on Accept. Note tools (search, read, edit, create) are an extra opt-in, off until the user switches them on in the chat; the choice is remembered per account in this browser. The model can only propose changes: every edit and new note is shown in full and needs a click, whatever the settings. Tests script a model that obeys an injected instruction and assert it ends at an approval card.
- *Changes are applied safely:* as a single editor transaction so undo works, and only if the note is unchanged since the proposal was shown.
- *Bounded loops:* at most 6 tool steps per message and 4 calls per step; Stop cancels everything, and an approval that arrives with a cancel writes nothing.

Prompt injection cannot be fully eliminated with today's models. What these measures do is keep a fooled model from doing anything the user has not seen and approved.

**The search index.** When the assistant searches the user's notes, the browser decrypts them, cuts them into chunks, and asks Ollama (through the same single module) to turn each chunk into a vector. Searches then compare the question's vector with those. The vectors and chunk text live only in memory: they are not written to `localStorage`, IndexedDB or the server, and they are dropped on the same events that wipe the chat (vault lock, logout or user change, AI turned off). The cost is that the index is built again after each unlock. After that, only notes that have changed are re-indexed. Saving it would mean encrypting it with the vault key, because embeddings can leak information about the text they came from. That is planned, not built. Notes in the index are the same notes the user could already search, but the first search reads all of them, not only the ones that match; the approval prompt says so. Search results are leads, not answers, and a similarity score cannot tell "this note has the answer" from "this note is about the topic", so the model is told to read a note before relying on it, and the chat reminds the user that AI can be wrong.

**Not in scope:** cloud AI providers or cloud embeddings, saving the search index to disk or to the server, and server-side AI.

## Architecture

BlackCloud utilizes **envelope encryption**. In this practice, there are two encryption keys involved:

1. **Data Encryption Key (DEK)** - used to encrypt and decrypt user data

2. **Key Encryption Key** - used to encrypt and decrypt the DEK

This approach of encryption allows the data encryption key to be safely stored alongside the encrypted data and offer high performance and scalability. It also allows easy key rotation.

### Signup Flow

![Signup encryption flow diagram](docs/diagrams/signup-flow.png)

Upon signup, a 64-byte key is derived from the user’s master password using **Argon2id** (m=65536, t=2, p=4) with a randomly generated 16-byte salt.

This derived key is split into:

- **KEK (bytes 0–31)** – used to encrypt the DEK
- **Auth token (bytes 32–63)** – used for authentication

The auth token is sent to the server and hashed using **bcrypt** before being stored.

The authentication token is deterministically derived from the master password. While convenient, this design couples authentication and key derivation and may be revised in future iterations.

A random 256-bit **DEK** is generated on the client.

The DEK is then encrypted using the KEK with **AES-256-GCM**, producing a **protected DEK** that includes:

- ciphertext
- initialization vector (IV)
- authentication tag

This protected DEK is sent to the server and stored securely alongside metadata (e.g., algorithm version and parameters).

AES-GCM provides both confidentiality and integrity, ensuring the protected DEK cannot be modified without detection.

### Login Flow

![Login encryption flow diagram](docs/diagrams/login-flow.png)

The system checks if the entered email exists on the database. If the email exists, the server returns the stored Argon2id salt to the client. Otherwise, the server derives a deterministic fake salt using HMAC with a server secret, ensuring the same fake salt is always returned for the same unknown email. This ensures identical responses for existing and non-existing accounts, preventing attackers from distinguishing valid emails (enumeration attacks).

Upon successful login, a KEK is derived from the master password which can be used to decrypt the protected DEK, which allows the user to decrypt their protected vault.

### Vault Lock Feature

Upon refresh, the DEK is cleared from memory. The user must therefore re-enter their master password to unlock the vault to re-derive their DEK. The vault lock feature also has the added benefit of protecting the user content on refresh or page exit.

### Note Encryption and Decryption

![Note encryption flow diagram](docs/diagrams/note-encryption-flow.png)

BlackCloud Notes uses **TipTap** as its rich-text editor. Formatted contents from the TipTap editor is extracted as a JSON output. The JSON content is stringified and is subsequently encrypted using the DEK and a randomly generated 96-bit IV before being transmitted and stored to the database. For the decryption of notes, it is simply the reverse of this process.

The authentication tag ensures that any tampering with the ciphertext is detected and rejected during decryption.

IVs are generated using a cryptographically secure random source, are unique per encryption, and are never reused with the same key.

### Password Changes

![Password change encryption flow diagram](docs/diagrams/password-change-flow.png)

When a user decides to change their master password, a new KEK and auth token have to be derived. This is where envelope encryption demonstrates its efficiency. Instead of having to re-encrypt the entire vault, only the DEK is re-encrypted. This makes password changes cheap and fast. There is, however, an important thing to note: password changes involve **two scenarios**:

1. The user knows their old master password and wants to change it

2. The user forgot their old master password and needs to recover their account

Scenario 1 is straight forward. Since the user can log in, the user can decrypt their protected DEK, re-encrypt it with their new derived KEK, and use their account as usual. Scenario 2 is a lot more complicated. Since the user cannot log in to their account, they have no access to their DEK. Therefore, **a new DEK** has to be generated and encrypted with the new KEK. In this scenario, **the user will lose all their old data** as they can no longer be decrypted. During password resets, all previously encrypted data becomes permanently inaccessible and is deleted from the database to keep the user vault clean of orphaned data. For account recoveries, the user is warned of this consequence before proceeding with the process.

## Live App

https://app.blackcloudhq.com

## Tech Stack

- Frontend: React, Typescript, TipTap, Zustand, TailwindCSS, ShadCN
- Backend: Node.js, Express, MongoDB, Mongoose
- Crypto: Web Crypto API, hash-wasm (Argon2id)

## Disclaimer

BlackCloud Notes is currently in its early stages (MVP).

While strong privacy principles are implemented, this app has **not undergone formal security audits**.

Use responsibly and avoid storing highly sensitive data until further validation.

## Security Considerations

- No protection against compromised client environments (XSS, malicious extensions)
- No forward secrecy (if DEK is exposed, all data is exposed)
- Metadata is not encrypted (e.g., timestamps, note sizes)
- Authentication is currently password-derived and may evolve
- No formal security audit has been conducted yet
- If local AI is enabled, text the user sends to it is plaintext to Ollama and whatever can observe it on the user's machine (see [Local AI](#local-ai-optional))

## Issues and Feedback

Found a bug or have a suggestion? Feel free to open an issue or reach out.

## Contributing

This project is currently in MVP stage.

If you'd like to contribute, please open an issue first to discuss changes before submitting a pull request.

All contributions should align with the project's privacy-first and security-focused design principles.
