/**
 * BlackCloud Notes - Seed File
 * Email: demo@test.com
 * Password: Password_123
 *
 * WARNING: deletes EVERY user, note and tree node in the database that
 * backend/.env points to, then creates the demo account. Its contents are in
 * demoVault.ts.
 *
 * Replicates the exact client-side crypto chain:
 * 1. Argon2id(password, salt) → 64 bytes → KEK (0-31) | authToken (32-63)
 * 2. bcrypt(authToken) → hashedAuthToken (stored on User)
 * 3. crypto.randomBytes(32) → DEK
 * 4. AES-256-GCM(DEK, KEK) → protectedDEK (stored on User)
 * 5. AES-256-GCM(title, DEK) → encryptedTitle (stored on TreeNode)
 * 6. AES-256-GCM(content, DEK) → encryptedContent (stored on Note)
 */

import crypto from 'crypto';
import bcrypt from 'bcrypt';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import { argon2id } from 'hash-wasm';

import { User } from '../models/user.model';
import { TreeNode } from '../models/treeNode.model';
import { Note } from '../models/note.model';
import { connectDB } from '../db/connectDB';
import { demoVault, type DemoFile, type DemoItem } from './demoVault';

dotenv.config();

// ─── Config (must match ENCRYPTION_CONFIG exactly) ───────────────────────────

const ARGON2_PARAMS = {
  memoryCost: 65536,
  timeCost: 2,
  parallelism: 4,
  hashLength: 64,
  type: 'argon2id' as const,
};

const SCHEMA_VERSION = 1;
const PASSWORD = 'Password_123';
const SEED_EMAIL = 'demo@test.com';
const SEED_NAME = 'Alex Rivera';

// ─── Crypto Helpers ───────────────────────────────────────────────────────────

/**
 * Mirrors the frontend's encryptAESGCM — produces IV ‖ ciphertext ‖ tag as base64
 */
function encryptAESGCM(plaintext: Buffer | string, keyBytes: Buffer): string {
  const iv = crypto.randomBytes(12); // 96-bit IV
  const data =
    typeof plaintext === 'string' ? Buffer.from(plaintext, 'utf8') : plaintext;

  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes, iv);
  const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag(); // 16 bytes

  // IV ‖ ciphertext ‖ tag — matches frontend layout
  return Buffer.concat([iv, ciphertext, tag]).toString('base64');
}

/**
 * Mirrors deriveKeysForNewUser — Argon2id → KEK + authToken
 */
async function deriveKeys(
  password: string,
  salt: Buffer,
): Promise<{ kek: Buffer; authToken: Buffer }> {
  const derived = await argon2id({
    password,
    salt,
    parallelism: ARGON2_PARAMS.parallelism,
    iterations: ARGON2_PARAMS.timeCost,
    memorySize: ARGON2_PARAMS.memoryCost,
    hashLength: ARGON2_PARAMS.hashLength,
    outputType: 'binary',
  });

  const kek = Buffer.from(derived).subarray(0, 32);
  const authToken = Buffer.from(derived).subarray(32, 64);
  return { kek, authToken };
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// ─── Vault Writer ─────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Encrypts and saves items and everything inside them. Dates are set by hand
 * (timestamps: false), so notes look written over weeks and not all at once.
 */
async function createItems(
  items: DemoItem[],
  userId: mongoose.Types.ObjectId,
  dek: Buffer,
  parentId: mongoose.Types.ObjectId | null = null,
): Promise<number> {
  let noteCount = 0;

  for (const [position, item] of items.entries()) {
    const date = new Date(Date.now() - ageInDays(item) * DAY_MS);
    const base = {
      userId,
      encryptedTitle: encryptAESGCM(item.title, dek),
      type: item.type,
      position,
      parentId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: date,
      updatedAt: date,
    };

    if (item.type === 'folder') {
      const [node] = await TreeNode.create([base], { timestamps: false });
      noteCount += await createItems(item.children, userId, dek, node._id);
      continue;
    }

    const content = { type: 'doc', content: item.body };
    const [note] = await Note.create(
      [
        {
          userId,
          encryptedContent: encryptAESGCM(JSON.stringify(content), dek),
          schemaVersion: SCHEMA_VERSION,
          createdAt: date,
          updatedAt: date,
        },
      ],
      { timestamps: false },
    );
    await TreeNode.create([{ ...base, fileId: note._id, ...statusOf(item) }], {
      timestamps: false,
    });
    noteCount += 1;
  }

  return noteCount;
}

// A folder is as old as the oldest thing in it.
function ageInDays(item: DemoItem): number {
  return item.type === 'file'
    ? item.daysAgo
    : Math.max(0, ...item.children.map(ageInDays));
}

function statusOf(item: DemoFile) {
  // Archived or deleted some time after it was written.
  const date = new Date(Date.now() - (item.daysAgo / 2) * DAY_MS);
  if (item.status === 'archived') return { isArchived: true, archivedAt: date };
  if (item.status === 'deleted') return { isDeleted: true, deletedAt: date };
  return {};
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function seed() {
  await connectDB();
  console.log('✅ Connected to MongoDB');

  // Clear existing data
  await User.deleteMany({});
  await Note.deleteMany({});
  await TreeNode.deleteMany({});
  console.log('🧹 Cleared existing data');

  // 1. Derive keys from password
  const salt = crypto.randomBytes(16);
  const { kek, authToken } = await deriveKeys(PASSWORD, salt);
  console.log('🔑 Keys derived');

  // 2. Generate DEK and wrap with KEK
  const dek = crypto.randomBytes(32);
  const protectedDEK = encryptAESGCM(dek, kek);
  console.log('🔐 DEK wrapped');

  // 3. Hash authToken for server storage
  const hashedAuthToken = await bcrypt.hash(
    toBase64(authToken), // match frontend's toBase64(authToken)
    12,
  );
  console.log('🔒 Auth token hashed');

  // 4. Create user
  const user = await User.create({
    name: SEED_NAME,
    email: SEED_EMAIL,
    hashedAuthToken,
    protectedDEK,
    argon2Salt: salt.toString('base64'),
    argon2Params: ARGON2_PARAMS,
    schemaVersion: SCHEMA_VERSION,
    isVerified: true,
    lastLogin: new Date(),
  });
  console.log(`👤 User created: ${SEED_EMAIL}`);

  // 5. Create folders, notes and file tree nodes
  const noteCount = await createItems(demoVault, user._id, dek);
  console.log(`📝 Vault created: ${noteCount} notes`);
  console.log('');
  console.log('─────────────────────────────────────');
  console.log('✅ Seed complete!');
  console.log(`   Email:    ${SEED_EMAIL}`);
  console.log(`   Password: ${PASSWORD}`);
  console.log('─────────────────────────────────────');

  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
