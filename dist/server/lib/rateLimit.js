"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generalLimiter = exports.reportLimiter = exports.uploadLimiter = exports.messageLimiter = exports.inviteLimiter = exports.passwordResetLimiter = exports.loginLimiter = exports.authLimiter = void 0;
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const config_1 = require("../config");
function limiter(windowMinutes, limit) {
    return (0, express_rate_limit_1.default)({
        windowMs: windowMinutes * 60 * 1000,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        skip: () => config_1.config.isTest,
        handler: (_req, res) => {
            res.status(429).json({
                error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down and try again in a little while.' },
            });
        },
    });
}
exports.authLimiter = limiter(15, 80);
exports.loginLimiter = limiter(15, 40);
exports.passwordResetLimiter = limiter(15, 15);
exports.inviteLimiter = limiter(15, 30);
exports.messageLimiter = limiter(1, 300);
exports.uploadLimiter = limiter(10, 150);
exports.reportLimiter = limiter(10, 30);
exports.generalLimiter = limiter(1, 1200);
//# sourceMappingURL=rateLimit.js.map