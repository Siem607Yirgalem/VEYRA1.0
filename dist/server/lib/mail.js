"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.escapeHtml = escapeHtml;
exports.sendMail = sendMail;
exports.emailLayout = emailLayout;
exports.verifyEmailUrl = verifyEmailUrl;
exports.resetPasswordUrl = resetPasswordUrl;
exports.sendVerificationEmail = sendVerificationEmail;
exports.sendPasswordResetEmail = sendPasswordResetEmail;
exports.sendInvitationEmail = sendInvitationEmail;
const promises_1 = __importDefault(require("node:fs/promises"));
const node_path_1 = __importDefault(require("node:path"));
const nodemailer_1 = __importDefault(require("nodemailer"));
const config_1 = require("../config");
function escapeHtml(value) {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;');
}
let transporter = null;
function getTransporter() {
    if (!transporter) {
        transporter = nodemailer_1.default.createTransport({
            host: config_1.config.smtp.host,
            port: config_1.config.smtp.port,
            secure: config_1.config.smtp.secure,
            auth: config_1.config.smtp.user ? { user: config_1.config.smtp.user, pass: config_1.config.smtp.pass } : undefined,
        });
    }
    return transporter;
}
async function sendMail(input) {
    if ((0, config_1.mailConfigured)()) {
        try {
            await getTransporter().sendMail({
                from: config_1.config.smtp.from,
                to: input.to,
                subject: input.subject,
                html: input.html,
                text: input.text,
            });
            return { delivered: true, mode: 'smtp' };
        }
        catch (err) {
            console.error('[mail] SMTP delivery failed:', err);
            if (config_1.config.isProd)
                return { delivered: false, mode: 'smtp' };
        }
    }
    if (config_1.config.isProd) {
        console.error('[mail] SMTP is not configured; unable to deliver email to', input.to);
        return { delivered: false, mode: 'unconfigured' };
    }
    const outbox = node_path_1.default.resolve(process.cwd(), 'server', 'data', 'mail-outbox');
    await promises_1.default.mkdir(outbox, { recursive: true });
    const safeTo = input.to.replace(/[^a-zA-Z0-9._@-]/g, '_');
    const file = node_path_1.default.join(outbox, `${Date.now()}-${safeTo}.json`);
    await promises_1.default.writeFile(file, JSON.stringify({ ...input, createdAt: new Date().toISOString() }, null, 2), 'utf8');
    console.log(`[mail] Outbox preview written: ${file}`);
    return { delivered: false, mode: 'outbox', previewPath: file };
}
function emailLayout(options) {
    const button = options.ctaLabel && options.ctaUrl
        ? `<a href="${escapeHtml(options.ctaUrl)}" style="display:inline-block;background:#5B4FE9;color:#ffffff;text-decoration:none;padding:14px 26px;border-radius:12px;font-weight:600;margin:22px 0;">${escapeHtml(options.ctaLabel)}</a>`
        : '';
    return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(options.heading)}</title></head>
<body style="margin:0;background:#F4F2EE;font-family:Inter,Segoe UI,Arial,sans-serif;color:#17151F;">
<span style="display:none;visibility:hidden;opacity:0;">${escapeHtml(options.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:20px;padding:36px;border:1px solid #E8E4DD;">
<tr><td style="font-family:'Plus Jakarta Sans',Inter,Segoe UI,Arial,sans-serif;font-weight:800;font-size:24px;letter-spacing:-0.03em;color:#17151F;">Veyra<span style="color:#FF7A59;">.</span></td></tr>
<tr><td style="padding-top:24px;font-family:'Plus Jakarta Sans',Inter,Segoe UI,Arial,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.02em;">${escapeHtml(options.heading)}</td></tr>
<tr><td style="padding-top:14px;font-size:15px;line-height:1.65;color:#4A4756;">${options.body}</td></tr>
<tr><td>${button}</td></tr>
<tr><td style="padding-top:22px;border-top:1px solid #EFECE6;font-size:12px;line-height:1.6;color:#8B8797;">${options.footnote || 'You received this email because someone used your address on Veyra. If this wasn’t you, you can safely ignore it.'}</td></tr>
</table>
<p style="font-size:12px;color:#8B8797;margin-top:18px;">© ${new Date().getFullYear()} Veyra · Conversations, beautifully connected.</p>
</td></tr></table></body></html>`;
}
function verifyEmailUrl(token) {
    return `${config_1.config.appUrl}/verify-email?token=${encodeURIComponent(token)}`;
}
function resetPasswordUrl(token) {
    return `${config_1.config.appUrl}/reset-password?token=${encodeURIComponent(token)}`;
}
async function sendVerificationEmail(user, token) {
    const url = verifyEmailUrl(token);
    const result = await sendMail({
        to: user.email,
        subject: 'Confirm your email for Veyra',
        text: `Hi ${user.name},\n\nWelcome to Veyra! Confirm your email address to finish setting up your account:\n${url}\n\nThis link expires in 24 hours.`,
        html: emailLayout({
            preheader: 'One quick click to confirm your email.',
            heading: `Welcome to Veyra, ${escapeHtml(user.name)}`,
            body: `Confirm your email address to finish setting up your account. This link expires in <strong>24 hours</strong>.`,
            ctaLabel: 'Confirm email address',
            ctaUrl: url,
            footnote: 'If you didn’t create a Veyra account, you can safely ignore this email.',
        }),
    });
    return { ...result, devUrl: result.mode !== 'smtp' && !config_1.config.isProd ? url : undefined };
}
async function sendPasswordResetEmail(user, token) {
    const url = resetPasswordUrl(token);
    const result = await sendMail({
        to: user.email,
        subject: 'Reset your Veyra password',
        text: `Hi ${user.name},\n\nWe received a request to reset your Veyra password. Use this link within the next hour:\n${url}\n\nIf you didn’t request this, no action is needed — your password stays unchanged.`,
        html: emailLayout({
            preheader: 'Reset your Veyra password.',
            heading: 'Let’s get you back in',
            body: `Hi ${escapeHtml(user.name)}, we received a request to reset your password. This link is valid for <strong>60 minutes</strong> and can be used once.`,
            ctaLabel: 'Choose a new password',
            ctaUrl: url,
            footnote: 'If you didn’t ask to reset your password, you can ignore this email. Your password will remain unchanged.',
        }),
    });
    return { ...result, devUrl: result.mode !== 'smtp' && !config_1.config.isProd ? url : undefined };
}
async function sendInvitationEmail(email, inviterName, inviteUrl) {
    const result = await sendMail({
        to: email,
        subject: `${inviterName} invited you to Veyra`,
        text: `Hi!\n\n${inviterName} invited you to join Veyra — a calmer, more beautiful place to chat.\n\nJoin here: ${inviteUrl}\n\nSee you there!`,
        html: emailLayout({
            preheader: `${inviterName} saved you a seat on Veyra.`,
            heading: `${escapeHtml(inviterName)} invited you to Veyra`,
            body: `Veyra is a fresh place for real conversations — private chats, groups, crystal-clear calls and effortless file sharing, wrapped in a beautifully calm interface.`,
            ctaLabel: 'Join Veyra',
            ctaUrl: inviteUrl,
            footnote: 'You received this invitation because someone shared your email address. If it wasn’t meant for you, simply ignore it.',
        }),
    });
    return { ...result, devUrl: result.mode !== 'smtp' && !config_1.config.isProd ? inviteUrl : undefined };
}
//# sourceMappingURL=mail.js.map