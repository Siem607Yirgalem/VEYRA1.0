"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IMAGE_EXTENSIONS = exports.FILE_TYPES = void 0;
exports.sanitizeFileName = sanitizeFileName;
exports.extensionOf = extensionOf;
exports.fileTypeForExtension = fileTypeForExtension;
exports.kindForExtension = kindForExtension;
exports.verifyMagicBytes = verifyMagicBytes;
exports.scanBuffer = scanBuffer;
exports.serializeFileAsset = serializeFileAsset;
exports.createAttachmentUpload = createAttachmentUpload;
exports.createAvatarUpload = createAvatarUpload;
exports.deleteFileAsset = deleteFileAsset;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_net_1 = __importDefault(require("node:net"));
const node_path_1 = __importDefault(require("node:path"));
const sharp_1 = __importDefault(require("sharp"));
const config_1 = require("../config");
const prisma_1 = require("./prisma");
const http_1 = require("./http");
const storage_1 = require("./storage");
exports.FILE_TYPES = {
    jpg: { mime: 'image/jpeg', kind: 'IMAGE', group: 'image' },
    jpeg: { mime: 'image/jpeg', kind: 'IMAGE', group: 'image' },
    png: { mime: 'image/png', kind: 'IMAGE', group: 'image' },
    gif: { mime: 'image/gif', kind: 'IMAGE', group: 'image' },
    webp: { mime: 'image/webp', kind: 'IMAGE', group: 'image' },
    mp4: { mime: 'video/mp4', kind: 'VIDEO', group: 'video' },
    mov: { mime: 'video/quicktime', kind: 'VIDEO', group: 'video' },
    webm: { mime: 'video/webm', kind: 'VIDEO', group: 'video' },
    mp3: { mime: 'audio/mpeg', kind: 'AUDIO', group: 'audio' },
    wav: { mime: 'audio/wav', kind: 'AUDIO', group: 'audio' },
    ogg: { mime: 'audio/ogg', kind: 'AUDIO', group: 'audio' },
    m4a: { mime: 'audio/mp4', kind: 'AUDIO', group: 'audio' },
    aac: { mime: 'audio/aac', kind: 'AUDIO', group: 'audio' },
    flac: { mime: 'audio/flac', kind: 'AUDIO', group: 'audio' },
    opus: { mime: 'audio/ogg', kind: 'AUDIO', group: 'audio' },
    pdf: { mime: 'application/pdf', kind: 'DOCUMENT', group: 'document' },
    doc: { mime: 'application/msword', kind: 'DOCUMENT', group: 'document' },
    docx: {
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        kind: 'DOCUMENT',
        group: 'document',
    },
    xls: { mime: 'application/vnd.ms-excel', kind: 'DOCUMENT', group: 'document' },
    xlsx: {
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        kind: 'DOCUMENT',
        group: 'document',
    },
    ppt: { mime: 'application/vnd.ms-powerpoint', kind: 'DOCUMENT', group: 'document' },
    pptx: {
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        kind: 'DOCUMENT',
        group: 'document',
    },
    txt: { mime: 'text/plain', kind: 'DOCUMENT', group: 'document' },
    csv: { mime: 'text/csv', kind: 'DOCUMENT', group: 'document' },
    zip: { mime: 'application/zip', kind: 'DOCUMENT', group: 'archive' },
    rar: { mime: 'application/vnd.rar', kind: 'DOCUMENT', group: 'archive' },
    '7z': { mime: 'application/x-7z-compressed', kind: 'DOCUMENT', group: 'archive' },
    tar: { mime: 'application/x-tar', kind: 'DOCUMENT', group: 'archive' },
    gz: { mime: 'application/gzip', kind: 'DOCUMENT', group: 'archive' },
};
exports.IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp'];
function sanitizeFileName(input) {
    const base = node_path_1.default.basename(input.replaceAll('\\', '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim();
    return (base || 'file').slice(0, 180);
}
function extensionOf(fileName) {
    const clean = sanitizeFileName(fileName);
    const idx = clean.lastIndexOf('.');
    if (idx <= 0 || idx === clean.length - 1)
        return '';
    return clean.slice(idx + 1).toLowerCase().slice(0, 12);
}
function fileTypeForExtension(ext) {
    return exports.FILE_TYPES[ext] || null;
}
function kindForExtension(ext) {
    return exports.FILE_TYPES[ext]?.kind || 'DOCUMENT';
}
function startsWith(buffer, bytes, offset = 0) {
    if (buffer.length < offset + bytes.length)
        return false;
    return bytes.every((b, i) => buffer[offset + i] === b);
}
function ascii(buffer, start, end) {
    if (buffer.length < end)
        return '';
    return buffer.subarray(start, end).toString('latin1');
}
/** Content-based validation: the declared extension must match the real file signature. */
function verifyMagicBytes(buffer, ext) {
    if (buffer.length === 0)
        return false;
    switch (ext) {
        case 'jpg':
        case 'jpeg':
            return startsWith(buffer, [0xff, 0xd8, 0xff]);
        case 'png':
            return startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        case 'gif':
            return ascii(buffer, 0, 6) === 'GIF87a' || ascii(buffer, 0, 6) === 'GIF89a';
        case 'webp':
            return ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WEBP';
        case 'mp4':
        case 'mov':
        case 'm4a':
            return ascii(buffer, 4, 8) === 'ftyp';
        case 'webm':
            return startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3]);
        case 'mp3':
            return ascii(buffer, 0, 3) === 'ID3' || (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0);
        case 'wav':
            return ascii(buffer, 0, 4) === 'RIFF' && ascii(buffer, 8, 12) === 'WAVE';
        case 'ogg':
        case 'opus':
            return ascii(buffer, 0, 4) === 'OggS';
        case 'aac':
            return buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0;
        case 'flac':
            return ascii(buffer, 0, 4) === 'fLaC';
        case 'pdf':
            return ascii(buffer, 0, 5) === '%PDF-';
        case 'zip':
            return startsWith(buffer, [0x50, 0x4b, 0x04, 0x03]) || startsWith(buffer, [0x50, 0x4b, 0x05, 0x06]);
        case 'docx':
            return startsWith(buffer, [0x50, 0x4b, 0x04, 0x03]) && buffer.includes(Buffer.from('word/'));
        case 'xlsx':
            return startsWith(buffer, [0x50, 0x4b, 0x04, 0x03]) && buffer.includes(Buffer.from('xl/'));
        case 'pptx':
            return startsWith(buffer, [0x50, 0x4b, 0x04, 0x03]) && buffer.includes(Buffer.from('ppt/'));
        case 'doc':
        case 'xls':
        case 'ppt':
            return startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
        case 'rar':
            return ascii(buffer, 0, 4) === 'Rar!';
        case '7z':
            return startsWith(buffer, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
        case 'gz':
            return startsWith(buffer, [0x1f, 0x8b]);
        case 'tar':
            return buffer.length > 262 && ascii(buffer, 257, 262) === 'ustar';
        case 'txt':
        case 'csv':
            // Plain text must not contain NUL bytes in its leading chunk.
            return !buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0);
        default:
            return false;
    }
}
function scanWithClamAV(buffer) {
    return new Promise((resolve, reject) => {
        const socket = node_net_1.default.createConnection({ host: config_1.config.clamav.host, port: config_1.config.clamav.port });
        let response = '';
        let settled = false;
        const finish = (fn) => {
            if (settled)
                return;
            settled = true;
            socket.destroy();
            fn();
        };
        socket.setTimeout(20000, () => finish(() => reject(new Error('ClamAV scan timed out'))));
        socket.on('error', (err) => finish(() => reject(err)));
        socket.on('connect', () => {
            socket.write('zINSTREAM\0');
            const chunkSize = 64 * 1024;
            for (let offset = 0; offset < buffer.length; offset += chunkSize) {
                const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
                const length = Buffer.alloc(4);
                length.writeUInt32BE(chunk.length, 0);
                socket.write(length);
                socket.write(chunk);
            }
            socket.write(Buffer.alloc(4));
        });
        socket.on('data', (data) => {
            response += data.toString('utf8');
        });
        socket.on('end', () => {
            if (response.includes('FOUND'))
                finish(() => resolve('INFECTED'));
            else if (response.includes('OK'))
                finish(() => resolve('CLEAN'));
            else
                finish(() => reject(new Error('Unexpected ClamAV response')));
        });
    });
}
async function scanBuffer(buffer) {
    if (!config_1.config.clamav.host)
        return 'SKIPPED';
    try {
        const result = await scanWithClamAV(buffer);
        if (result === 'INFECTED')
            throw new http_1.ApiError(422, 'FILE_INFECTED', 'This file failed the malware scan and was rejected.');
        return 'CLEAN';
    }
    catch (err) {
        if (err instanceof http_1.ApiError)
            throw err;
        console.error('[clamav] scan failed:', err);
        throw new http_1.ApiError(503, 'SCAN_UNAVAILABLE', 'Malware scanning is temporarily unavailable. Please try again shortly.');
    }
}
function yearMonth() {
    const now = new Date();
    return `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}
function serializeFileAsset(asset, kindOverride) {
    return {
        id: asset.id,
        fileName: asset.originalName,
        mimeType: asset.mimeType,
        size: asset.size,
        kind: kindOverride || kindForExtension(asset.extension),
        url: `/api/files/${asset.id}`,
        thumbnailUrl: asset.thumbnailKey ? `/api/files/${asset.id}?thumb=1` : null,
        width: asset.width,
        height: asset.height,
        scanStatus: asset.scanStatus,
    };
}
async function createAttachmentUpload(buffer, rawName, ownerId) {
    const originalName = sanitizeFileName(rawName);
    const ext = extensionOf(originalName);
    const type = fileTypeForExtension(ext);
    if (!type) {
        throw new http_1.ApiError(415, 'UNSUPPORTED_FILE_TYPE', `Files of type .${ext || 'unknown'} aren't supported.`);
    }
    if (!verifyMagicBytes(buffer, ext)) {
        throw new http_1.ApiError(415, 'FILE_CONTENT_MISMATCH', `The contents of "${originalName}" don't match its .${ext} extension.`);
    }
    const scanStatus = await scanBuffer(buffer);
    let width = null;
    let height = null;
    let thumbnail = null;
    if (type.kind === 'IMAGE') {
        try {
            const image = (0, sharp_1.default)(buffer, { animated: false, failOn: 'none' });
            const meta = await image.metadata();
            width = meta.width ?? null;
            height = meta.height ?? null;
            thumbnail = await (0, sharp_1.default)(buffer, { animated: false, failOn: 'none' })
                .rotate()
                .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
                .webp({ quality: 78 })
                .toBuffer();
        }
        catch {
            throw new http_1.ApiError(422, 'INVALID_IMAGE', `"${originalName}" doesn't appear to be a readable image.`);
        }
    }
    const id = node_crypto_1.default.randomUUID();
    const storageKey = `attachments/${yearMonth()}/${id}.${ext}`;
    const thumbnailKey = thumbnail ? `attachments/${yearMonth()}/${id}.thumb.webp` : null;
    const checksum = node_crypto_1.default.createHash('sha256').update(buffer).digest('hex');
    const storage = (0, storage_1.getStorage)();
    try {
        await storage.put(storageKey, buffer, type.mime);
        if (thumbnail && thumbnailKey)
            await storage.put(thumbnailKey, thumbnail, 'image/webp');
        return await prisma_1.prisma.fileAsset.create({
            data: {
                id,
                ownerId,
                purpose: 'ATTACHMENT',
                storageKey,
                thumbnailKey,
                originalName,
                extension: ext,
                mimeType: type.mime,
                size: buffer.length,
                width,
                height,
                checksum,
                scanStatus,
                status: 'READY',
            },
        });
    }
    catch (err) {
        await storage.delete(storageKey).catch(() => { });
        if (thumbnailKey)
            await storage.delete(thumbnailKey).catch(() => { });
        throw err;
    }
}
async function createAvatarUpload(buffer, rawName, ownerId, purpose) {
    const originalName = sanitizeFileName(rawName);
    const ext = extensionOf(originalName);
    if (!exports.IMAGE_EXTENSIONS.includes(ext)) {
        throw new http_1.ApiError(415, 'UNSUPPORTED_FILE_TYPE', 'Profile pictures must be JPG, PNG, GIF or WEBP images.');
    }
    if (!verifyMagicBytes(buffer, ext)) {
        throw new http_1.ApiError(415, 'FILE_CONTENT_MISMATCH', 'That file does not look like a valid image.');
    }
    const scanStatus = await scanBuffer(buffer);
    let processed;
    try {
        processed = await (0, sharp_1.default)(buffer, { animated: false, failOn: 'none' })
            .rotate()
            .resize(512, 512, { fit: 'cover', position: 'attention' })
            .webp({ quality: 86 })
            .toBuffer();
    }
    catch {
        throw new http_1.ApiError(422, 'INVALID_IMAGE', 'That image could not be processed. Try another one.');
    }
    const id = node_crypto_1.default.randomUUID();
    const storageKey = `avatars/${id}.webp`;
    const storage = (0, storage_1.getStorage)();
    await storage.put(storageKey, processed, 'image/webp');
    try {
        return await prisma_1.prisma.fileAsset.create({
            data: {
                id,
                ownerId,
                purpose,
                storageKey,
                originalName: `${node_path_1.default.parse(originalName).name.slice(0, 80) || 'avatar'}.webp`,
                extension: 'webp',
                mimeType: 'image/webp',
                size: processed.length,
                width: 512,
                height: 512,
                checksum: node_crypto_1.default.createHash('sha256').update(processed).digest('hex'),
                scanStatus,
                status: 'READY',
            },
        });
    }
    catch (err) {
        await storage.delete(storageKey).catch(() => { });
        throw err;
    }
}
async function deleteFileAsset(assetId) {
    if (!assetId)
        return;
    const asset = await prisma_1.prisma.fileAsset.findUnique({ where: { id: assetId } });
    if (!asset)
        return;
    try {
        await prisma_1.prisma.fileAsset.delete({ where: { id: assetId } });
    }
    catch {
        return; // still referenced by a message attachment
    }
    const storage = (0, storage_1.getStorage)();
    await storage.delete(asset.storageKey).catch(() => { });
    if (asset.thumbnailKey)
        await storage.delete(asset.thumbnailKey).catch(() => { });
}
//# sourceMappingURL=files.js.map