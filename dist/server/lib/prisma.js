"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.prisma = void 0;
const client_1 = require("@prisma/client");
exports.prisma = global.__veyraPrisma ??
    new client_1.PrismaClient({
        log: process.env.PRISMA_LOG === '1' ? ['warn', 'error'] : ['error'],
    });
if (process.env.NODE_ENV !== 'production') {
    global.__veyraPrisma = exports.prisma;
}
//# sourceMappingURL=prisma.js.map