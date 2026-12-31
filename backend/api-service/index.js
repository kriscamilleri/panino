// /backend/api-service/index.js
import express from 'express';
import cors from 'cors';
import { fileURLToPath } from 'url';
import path from 'path';
import fs from 'fs';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';

// First: registers every add-on (routes, tables, hooks) before anything opens a database.
import './addons/index.js';
import { authRoutes, authenticateToken } from './auth.js';
import { startSessionMaintenanceJob } from './sessions.js';
import { syncRoutes } from './sync.js';
import { imageRoutes, startImageOrphanPruneJob } from './image.js';
import { pdfRoutes } from './pdf.js'; // Import the new route
import { signupRoutes } from './signup.js';
import { passwordResetRoutes } from './passwordReset.js';
import { emailVerificationRoutes } from './emailVerification.js';
import { publicUrlWarnings } from './publicUrls.js';
import { addonConfigWarnings, addonsRoutes, mountAddonPublicRoutes, mountAddonRoutes, mountAddonWellKnown } from './addons/registry.js';
import { closeAllConnections, initDb, isDatabaseBusyError, respondDatabaseBusy } from './db.js';
import { revisionRoutes, startRevisionMaintenanceJob } from './revision.js';
import { attachWebSocketHandlers, MAX_MESSAGE_BYTES } from './websocket.js';
import { spaceRoutes, startSpaceDeletionJob } from './spaces.js';
import { spaceTransferRoutes } from './spaceTransfer.js';
import { startCollabRecoveryJob } from './collab.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

initDb();
// Test suites exercise each scheduler explicitly. Process-wide background
// sweeps would race fixture teardown and can open databases another test has
// just removed, so only the real service starts recurring maintenance here.
if (process.env.NODE_ENV !== 'test') {
    startImageOrphanPruneJob();
    startRevisionMaintenanceJob();
    startSpaceDeletionJob();
    startCollabRecoveryJob();
    startSessionMaintenanceJob();
}

const PORT = process.env.PORT || 8000;
const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-for-dev';

/**
 * Create and configure the Express app with WebSocket support
 * @returns {Object} { app, server, wss, clients }
 */
export function createApp() {
    const app = express();

    // Add CORP header to all responses to comply with frontend's COEP policy
    app.use((req, res, next) => {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        next();
    });

    const server = createServer(app); // Create an HTTP server
    // Without maxPayload the library buffers frames of up to 100 MiB before the
    // message handler can apply its own 1 MiB limit.
    const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE_BYTES });

    const clients = new Map();

    const collabManager = attachWebSocketHandlers(wss, clients, JWT_SECRET);

    // Middleware to attach WebSocket server and clients to requests
    app.use((req, res, next) => {
        req.wss = wss;
        req.clients = clients;
        next();
    });

    app.use(cors());
    app.use(express.json({ limit: '50mb' }));

    // --- Routes ---
    // Public routes
    app.get('/.well-known/apple-app-site-association', (_req, res) => {
        const rawIds = process.env.APPLE_APP_IDS;
        if (rawIds === 'none') {
            return res.status(404).json({ error: 'Not configured' });
        }
        const appIDs = (rawIds || 'RGPS727ZTK.sh.panino.ios')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean);
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'public, max-age=3600');
        return res.json({
            applinks: {
                apps: [],
                details: [
                    {
                        appIDs,
                        components: [
                            { '#': '/spaces/invitations/*' },
                            { '#': '/verify-email/*' },
                            { '#': '/reset-password/*' },
                            { '#': '/addons/ai/authorize*' },
                            { '#': '/doc/*' },
                        ],
                    },
                ],
            },
        });
    });
    app.use(signupRoutes);
    app.use(passwordResetRoutes);
    mountAddonWellKnown(app); // discovery documents fixed at the site root (OAuth metadata)
    mountAddonPublicRoutes(app); // OAuth returns and agent APIs; each checks its own proof and the switch

    // Routes that are mixed public/private
    app.use(authRoutes);

    // Authenticated routes
    app.use(authenticateToken);
    app.use(syncRoutes);
    app.use(spaceRoutes);
    app.use(emailVerificationRoutes);
    app.use(spaceTransferRoutes);
    app.use(imageRoutes);
    app.use(pdfRoutes); // Mount the new PDF route
    app.use(addonsRoutes);
    mountAddonRoutes(app);
    app.use(revisionRoutes);

    // A handler that did not catch a "database is locked" error: answer with a
    // retryable 503 rather than Express's generic 500. Everything else keeps
    // the default handling.
    app.use((err, req, res, next) => {
        if (!res.headersSent && isDatabaseBusyError(err)) return respondDatabaseBusy(res);
        return next(err);
    });

    return { app, server, wss, clients, collabManager };
}

// Only start the server if this file is run directly (not imported)
if (import.meta.url === `file://${process.argv[1]}`) {
    const { server, wss, collabManager } = createApp();
    server.listen(PORT, () => {
        console.log(`API and WebSocket services listening on port ${PORT}`);
    });
    for (const warning of addonConfigWarnings()) console.warn(warning);
    for (const warning of publicUrlWarnings()) console.warn(warning);

    let shuttingDown = false;
    process.on('SIGTERM', async () => {
        if (shuttingDown) return;
        shuttingDown = true;
        server.close();
        wss.close();
        const result = await collabManager.shutdown({ deadlineMs: 12_000 });
        if (result.unflushed > 0) {
            console.error(`[collab] shutdown left ${result.unflushed} recoverable session(s) unflushed`);
            process.exitCode = 1;
        }
        closeAllConnections();
        process.exit();
    });
}
