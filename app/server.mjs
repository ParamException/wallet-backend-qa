import express from 'express';
import { readFileSync } from 'node:fs';
import swaggerUi from 'swagger-ui-express';
import { parse } from 'yaml';
import { WalletError, WalletService } from './wallet.mjs';

const SPEC_FILE = new URL('../openapi/wallet-api.yaml', import.meta.url);

const sendError = (res, status, code, message) => res.status(status).json({ error: { code, message } });

/**
 * Builds the wallet API on an open database. With testMode on, the request header
 * `x-test-outcome: win | lose` decides the result of a game round, so tests are predictable.
 * The header is ignored outside test mode.
 */
export function createApp({ db, testMode = false }) {
  const wallet = new WalletService(db);
  const specText = readFileSync(SPEC_FILE, 'utf8');

  const app = express();
  app.use(express.json());

  app.get('/', (req, res) => res.redirect('/docs'));
  app.get('/openapi.yaml', (req, res) => res.type('application/yaml').send(specText));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(parse(specText)));

  app.use((req, res, next) => {
    req.now = Date.now();
    const outcome = req.get('x-test-outcome');
    if (testMode && (outcome === 'win' || outcome === 'lose')) req.forcedOutcome = outcome;
    next();
  });

  const signedIn = (req, res, next) => {
    req.token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    req.playerId = wallet.playerForToken(req.token);
    next();
  };
  const body = (req) => req.body ?? {};

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

  app.post('/api/players', (req, res) => res.status(201).json(wallet.register(body(req), req.now)));
  app.post('/api/sessions', (req, res) => res.status(201).json(wallet.login(body(req), req.now)));
  app.delete('/api/sessions', signedIn, (req, res) => {
    wallet.logout(req.token);
    res.status(204).end();
  });

  app.get('/api/me', signedIn, (req, res) => res.json(wallet.profile(req.playerId)));
  app.post('/api/me/verify', signedIn, (req, res) => res.json(wallet.verify(req.playerId)));
  app.get('/api/me/transactions', signedIn, (req, res) => res.json(wallet.transactions(req.playerId)));
  app.get('/api/me/rounds', signedIn, (req, res) => res.json(wallet.rounds(req.playerId)));

  app.post('/api/me/deposits', signedIn, (req, res) =>
    res.status(201).json(wallet.deposit(req.playerId, body(req).amount, req.now)),
  );
  app.post('/api/me/withdrawals', signedIn, (req, res) =>
    res.status(201).json(wallet.withdraw(req.playerId, body(req), req.now)),
  );
  app.post('/api/me/rounds', signedIn, (req, res) =>
    res.status(201).json(wallet.playRound(req.playerId, body(req).stake, req.now, req.forcedOutcome)),
  );

  app.use('/api', (req, res) => sendError(res, 404, 'NOT_FOUND', 'No such endpoint'));

  app.use((err, req, res, next) => {
    if (err instanceof WalletError) return sendError(res, err.status, err.code, err.message);
    if (err.type === 'entity.parse.failed') return sendError(res, 400, 'BAD_JSON', 'Request body must be valid JSON');
    if (/UNIQUE constraint failed: index 'players_email_unique'/.test(err.message)) {
      return sendError(res, 409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    console.error(err);
    return sendError(res, 500, 'INTERNAL', 'Something went wrong');
  });

  return app;
}
