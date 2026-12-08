/**
 * Copy admin-managed settings from .env files into MongoDB (encrypted), see Admin > Env Managements.
 *
 *   node scripts/migrate-env-to-db.js            dry run: key names only
 *   node scripts/migrate-env-to-db.js --apply    write to the database
 *   add --overwrite to replace values already saved in the database
 *
 * Backend/.env wins over Frontend/.env (used for the VITE_FIREBASE_* web config). Values are never printed.
 */
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { fileURLToPath } from 'url';
import { config } from '../src/config/env.js';
import { ALLOWED_ENV_KEYS } from '../src/config/envGroups.js';
import { ENV_SETTINGS_COLLECTION, readEnvSettings, writeEnvSettings } from '../src/models/EnvSetting.js';
import { encrypt, decrypt } from '../src/utils/encryption.js';

const APPLY = process.argv.includes('--apply');
const OVERWRITE = process.argv.includes('--overwrite');
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const parseFile = (file) => (fs.existsSync(file) ? dotenv.parse(fs.readFileSync(file)) : {});

const main = async () => {
    if (!process.env.ENCRYPTION_KEY) throw new Error('ENCRYPTION_KEY is not set in Backend/.env');
    const frontend = parseFile(path.resolve(backendRoot, '../Frontend/.env'));
    const values = {
        ...frontend,
        GOOGLE_MAPS_API_KEY: frontend.VITE_GOOGLE_MAPS_API_KEY,
        ...parseFile(path.join(backendRoot, '.env')),
    };

    await mongoose.connect(config.mongodbUri, { serverSelectionTimeoutMS: 15000 });
    console.log(`${APPLY ? 'APPLY' : 'DRY RUN'} -> database "${mongoose.connection.name}", collection ${ENV_SETTINGS_COLLECTION}`);

    const stored = await readEnvSettings();
    const toSet = {};
    const kept = [];
    const same = [];
    for (const key of ALLOWED_ENV_KEYS) {
        const value = String(values[key] ?? '').trim();
        if (!value) continue;
        if (stored[key] !== undefined) {
            const current = decrypt(stored[key]);
            if (current === value) { same.push(key); continue; }
            if (!OVERWRITE) { kept.push(key); continue; }
        }
        toSet[key] = encrypt(value);
    }
    if (APPLY) await writeEnvSettings(toSet);

    const show = (label, list) => console.log(`${label} (${list.length}): ${list.join(', ') || '-'}`);
    show(APPLY ? 'Saved' : 'Will save', Object.keys(toSet));
    show('Already same', same);
    show('Different in database, kept', kept);

    if (APPLY) {
        const after = await readEnvSettings();
        const bad = Object.keys(toSet).filter((k) => decrypt(after[k]) !== String(values[k]).trim());
        console.log(bad.length ? `CHECK FAILED for: ${bad.join(', ')}` : 'Read back and decrypted correctly.');
    }
};

main()
    .catch((err) => { console.error('Migration failed:', err.message); process.exitCode = 1; })
    .finally(() => mongoose.disconnect().catch(() => {}));
