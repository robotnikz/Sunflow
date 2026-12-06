/**
 * Admin authentication for SunFlow.
 *
 * Viewing the dashboard stays open. Changing anything (settings, tariffs, expenses,
 * CSV import, test notifications) needs one of:
 *   - a session cookie from logging in with the admin password (set on first use), or
 *   - `Authorization: Bearer <SUNFLOW_ADMIN_TOKEN>` for scripts.
 * SUNFLOW_AUTH_DISABLED=true restores the old open behaviour (e.g. behind an auth proxy).
 *
 * State lives in DATA_DIR/auth.json (mode 600): the scrypt password hash and the
 * SHA-256 hashes of active session tokens with their expiry.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const SESSION_COOKIE = 'sunflow_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 50;

export const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 256;

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

const safeEqual = (a, b) => {
    const left = Buffer.from(String(a));
    const right = Buffer.from(String(b));
    if (left.length !== right.length) {
        // Still spend the comparison time so the length is not leaked by timing.
        crypto.timingSafeEqual(left, left);
        return false;
    }
    return crypto.timingSafeEqual(left, right);
};

export const parseCookies = (header) => {
    const out = {};
    for (const part of String(header || '').split(';')) {
        const idx = part.indexOf('=');
        if (idx <= 0) continue;
        const key = part.slice(0, idx).trim();
        const raw = part.slice(idx + 1).trim();
        try {
            out[key] = decodeURIComponent(raw);
        } catch {
            out[key] = raw;
        }
    }
    return out;
};

export const isValidPassword = (password) =>
    typeof password === 'string' && password.length >= MIN_PASSWORD_LENGTH && password.length <= MAX_PASSWORD_LENGTH;

export const createAuth = ({ dataDir }) => {
    const file = path.join(dataDir, 'auth.json');

    const load = () => {
        try {
            const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
            return {
                passwordHash: typeof parsed.passwordHash === 'string' ? parsed.passwordHash : '',
                sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions : {},
            };
        } catch {
            return { passwordHash: '', sessions: {} };
        }
    };

    let state = load();

    const save = () => {
        const tmp = `${file}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
        fs.renameSync(tmp, file);
    };

    const pruneSessions = () => {
        const now = Date.now();
        const entries = Object.entries(state.sessions).filter(([, exp]) => Number(exp) > now);
        entries.sort((a, b) => Number(b[1]) - Number(a[1]));
        state.sessions = Object.fromEntries(entries.slice(0, MAX_SESSIONS));
    };

    const isDisabled = () => String(process.env.SUNFLOW_AUTH_DISABLED || '').trim().toLowerCase() === 'true';
    const isConfigured = () => Boolean(state.passwordHash);

    const hashPassword = (password) => {
        const salt = crypto.randomBytes(16).toString('hex');
        const hash = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex');
        return `scrypt$${salt}$${hash}`;
    };

    const verifyPassword = (password) => {
        const [algo, salt, hash] = String(state.passwordHash).split('$');
        if (algo !== 'scrypt' || !salt || !hash || typeof password !== 'string') return false;
        const actual = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64).toString('hex');
        return safeEqual(actual, hash);
    };

    const createSession = () => {
        const token = crypto.randomBytes(32).toString('base64url');
        pruneSessions();
        state.sessions[sha256(token)] = Date.now() + SESSION_TTL_MS;
        save();
        return token;
    };

    const sessionTokenFrom = (req) => parseCookies(req.headers.cookie)[SESSION_COOKIE] || '';

    const hasValidSession = (req) => {
        const token = sessionTokenFrom(req);
        if (!token) return false;
        const exp = Number(state.sessions[sha256(token)]);
        return Number.isFinite(exp) && exp > Date.now();
    };

    const hasValidBearer = (req) => {
        const configured = process.env.SUNFLOW_ADMIN_TOKEN;
        if (!configured) return false;
        const header = String(req.headers.authorization || '');
        if (!header.startsWith('Bearer ')) return false;
        return safeEqual(header.slice('Bearer '.length), configured);
    };

    const isAdminRequest = (req) => isDisabled() || hasValidBearer(req) || hasValidSession(req);

    return {
        file,
        isDisabled,
        isConfigured,
        isAdminRequest,

        status: (req) => ({
            enabled: !isDisabled(),
            configured: isConfigured(),
            authenticated: isAdminRequest(req),
        }),

        setup: (password) => {
            if (isConfigured()) throw Object.assign(new Error('Password is already set'), { status: 409 });
            if (!isValidPassword(password)) {
                throw Object.assign(new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`), { status: 400 });
            }
            state.passwordHash = hashPassword(password);
            state.sessions = {};
            save();
            return createSession();
        },

        login: (password) => {
            if (!isConfigured() || !verifyPassword(password)) return null;
            return createSession();
        },

        logout: (req) => {
            const token = sessionTokenFrom(req);
            if (!token) return;
            delete state.sessions[sha256(token)];
            save();
        },

        changePassword: (currentPassword, newPassword) => {
            if (!verifyPassword(currentPassword)) {
                throw Object.assign(new Error('Current password is incorrect'), { status: 400 });
            }
            if (!isValidPassword(newPassword)) {
                throw Object.assign(new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`), { status: 400 });
            }
            state.passwordHash = hashPassword(newPassword);
            state.sessions = {};
            save();
            return createSession();
        },

        cookieOptions: (req) => ({
            httpOnly: true,
            sameSite: 'strict',
            secure: req.secure,
            path: '/',
            maxAge: SESSION_TTL_MS,
        }),

        // Test helper
        reload: () => {
            state = load();
        },
    };
};

/**
 * CSRF guard for state-changing API requests. Browsers send Origin (and Sec-Fetch-Site)
 * on POST/PUT/DELETE; only SunFlow's own origin and explicitly allowed CORS origins
 * may change data. Requests without these headers come from non-browser clients.
 */
export const createSameOriginGuard = ({ allowedOrigins }) => (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();

    const origin = req.headers.origin;
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();

    if (origin && origin !== 'null') {
        if (allowedOrigins.has(origin)) return next();
        let originHost;
        try {
            originHost = new URL(origin).host.toLowerCase();
        } catch {
            originHost = '';
        }
        const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        const host = String(forwardedHost || req.headers.host || '').toLowerCase();
        if (originHost && originHost === host) return next();
    } else if (!origin && (!fetchSite || fetchSite === 'same-origin' || fetchSite === 'none')) {
        return next();
    }

    return res.status(403).json({ error: 'Cross-origin request rejected', code: 'ORIGIN_REJECTED' });
};
