"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isEncryptedBackup = isEncryptedBackup;
exports.encryptBackup = encryptBackup;
exports.decryptBackup = decryptBackup;
/**
 * Backup encryption (audit round 3, M7): backups are compressed but were
 * written UNENCRYPTED — a leaked backup file was a full data breach
 * (children's, pastoral and giving data). The API's ENCRYPTION_KEY now
 * seals every backup with AES-256-GCM.
 *
 * File format (binary, after the gzip payload):
 *   magic 'CCENC1' (6 bytes) | salt (16) | iv (12) | tag (16) | ciphertext
 * The 32-byte key is derived per file: scrypt(ENCRYPTION_KEY, salt, 32).
 */
const node_crypto_1 = require("node:crypto");
const node_util_1 = require("node:util");
const scrypt = (0, node_util_1.promisify)(node_crypto_1.scrypt);
const MAGIC = Buffer.from('CCENC1', 'latin1');
function isEncryptedBackup(data) {
    return data.length > MAGIC.length && data.subarray(0, MAGIC.length).equals(MAGIC);
}
async function encryptBackup(plaintext, encryptionKey) {
    const salt = (0, node_crypto_1.randomBytes)(16);
    const iv = (0, node_crypto_1.randomBytes)(12);
    const key = await scrypt(encryptionKey, salt, 32);
    const cipher = (0, node_crypto_1.createCipheriv)('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([MAGIC, salt, iv, tag, ciphertext]);
}
async function decryptBackup(data, encryptionKey) {
    if (!isEncryptedBackup(data))
        return data; // legacy plaintext backup
    const offset = MAGIC.length;
    const salt = data.subarray(offset, offset + 16);
    const iv = data.subarray(offset + 16, offset + 28);
    const tag = data.subarray(offset + 28, offset + 44);
    const ciphertext = data.subarray(offset + 44);
    const key = await scrypt(encryptionKey, salt, 32);
    const decipher = (0, node_crypto_1.createDecipheriv)('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    try {
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    catch {
        throw new Error('Backup decryption failed — wrong ENCRYPTION_KEY or corrupted file.');
    }
}
