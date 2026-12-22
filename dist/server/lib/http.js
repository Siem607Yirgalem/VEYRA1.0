"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiError = void 0;
exports.asyncHandler = asyncHandler;
exports.parse = parse;
exports.notFoundHandler = notFoundHandler;
exports.errorHandler = errorHandler;
exports.getClientIp = getClientIp;
exports.getUserAgent = getUserAgent;
exports.isSecureRequest = isSecureRequest;
exports.pageParams = pageParams;
const client_1 = require("@prisma/client");
const zod_1 = require("zod");
class ApiError extends Error {
    status;
    code;
    details;
    constructor(status, code, message, details) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}
exports.ApiError = ApiError;
function asyncHandler(fn) {
    return (req, res, next) => {
        Promise.resolve(fn(req, res, next)).catch(next);
    };
}
function parse(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success) {
        throw new ApiError(422, 'VALIDATION_ERROR', 'Please check the highlighted fields.', result.error.flatten());
    }
    return result.data;
}
function notFoundHandler(_req, res) {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
}
function errorHandler(err, req, res, _next) {
    if (res.headersSent)
        return;
    if (err instanceof ApiError) {
        res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
        return;
    }
    if (err instanceof zod_1.ZodError) {
        res.status(422).json({
            error: { code: 'VALIDATION_ERROR', message: 'Please check the highlighted fields.', details: err.flatten() },
        });
        return;
    }
    if (err instanceof client_1.Prisma.PrismaClientKnownRequestError) {
        if (err.code === 'P2002') {
            const target = Array.isArray(err.meta?.target) ? (err.meta?.target).join(', ') : 'field';
            res.status(409).json({ error: { code: 'CONFLICT', message: `That ${target} is already in use.` } });
            return;
        }
        if (err.code === 'P2025') {
            res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Resource not found.' } });
            return;
        }
    }
    if (err instanceof Error && err.name === 'MulterError') {
        const code = err.code;
        const message = code === 'LIMIT_FILE_SIZE'
            ? 'One of the files is larger than the upload limit.'
            : code === 'LIMIT_FILE_COUNT'
                ? 'Too many files were selected.'
                : 'The upload could not be processed.';
        res.status(413).json({ error: { code: code || 'UPLOAD_ERROR', message } });
        return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
        res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body is not valid JSON.' } });
        return;
    }
    if (err instanceof Error && err.message === 'UNSUPPORTED_MEDIA') {
        res.status(415).json({ error: { code: 'UNSUPPORTED_MEDIA', message: 'Unsupported file type.' } });
        return;
    }
    console.error('[error]', req.method, req.originalUrl, err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Please try again.' } });
}
function getClientIp(req) {
    return (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}
function getUserAgent(req) {
    return (req.get('user-agent') || 'Unknown device').slice(0, 480);
}
function isSecureRequest(req) {
    return req.secure || req.get('x-forwarded-proto') === 'https';
}
function pageParams(query, defaultLimit = 20, maxLimit = 100) {
    const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
    const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(String(query.limit ?? String(defaultLimit)), 10) || defaultLimit));
    return { page, limit, skip: (page - 1) * limit };
}
//# sourceMappingURL=http.js.map