// /backend/api-service/signup.js
import express from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import fetch from 'node-fetch';
import { URLSearchParams } from 'url';
import { getAuthDb, getUserDb, isDatabaseBusyError, respondDatabaseBusy } from './db.js';
import { normalizeAccountEmail } from './accountEmail.js';
import { createSession } from './sessions.js';

export const signupRoutes = express.Router();

function getTurnstileSecretKey() {
    return (process.env.TURNSTILE_SECRET_KEY || '').trim();
}

async function verifyTurnstile(token) {
    const secretKey = getTurnstileSecretKey();
    if (!secretKey) return true; // Skip if no key
    const verifyURL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
    const formData = new URLSearchParams();
    formData.append('secret', secretKey);
    formData.append('response', token);
    const res = await fetch(verifyURL, { method: 'POST', body: formData });
    const data = await res.json();
    return data.success;
}

// GET /auth/config - Public auth capabilities for native clients
signupRoutes.get('/auth/config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
        turnstileRequired: Boolean(getTurnstileSecretKey()),
    });
});

// POST /signup
signupRoutes.post('/signup', async (req, res) => {
    const { name, password, 'cf-turnstile-response': turnstileToken } = req.body;
    const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
    if (!email || !password || !name) {
        return res.status(400).json({ error: 'Name, email, and password are required' });
    }

    if (!(await verifyTurnstile(turnstileToken))) {
        return res.status(400).json({ error: 'Captcha verification failed' });
    }

    try {
        const db = getAuthDb();
        // The unique index compares bytes, so "Alice@corp.com" could be
        // registered beside "alice@corp.com". Mail treats them as one address.
        const taken = db.prepare('SELECT 1 FROM users WHERE lower(trim(email)) = ?')
            .get(normalizeAccountEmail(email));
        if (taken) {
            return res.status(409).json({ error: 'User with this email already exists' });
        }
        const password_hash = bcrypt.hashSync(password, 10);
        const userId = uuidv4();
        const createdAt = new Date().toISOString();

        const stmt = db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)');
        stmt.run(userId, name, email, password_hash, createdAt);

        // Pre-populate the user's own database to ensure the user record exists for sync
        try {
            const userDb = getUserDb(userId);
            const userStmt = userDb.prepare('INSERT INTO users (id, name, email, created_at) VALUES (?, ?, ?, ?)');
            userStmt.run(userId, name, email, createdAt);
        } catch (e) {
            console.error(`Could not pre-populate user data for ${userId}:`, e);
        }

        const session = createSession(
            { id: userId, name, email },
            { userAgent: req.headers['user-agent'] },
        );
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Pragma', 'no-cache');
        res.status(201).json({
            token: session.token,
            refreshToken: session.refreshToken,
            expiresAt: session.expiresAt,
            user: {
                id: userId,
                name,
                email,
            },
        });
    } catch (error) {
        if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({ error: 'User with this email already exists' });
        }
        if (isDatabaseBusyError(error)) return respondDatabaseBusy(res);
        console.error('Signup error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});