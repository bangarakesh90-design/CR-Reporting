import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';

import { assertConfig } from './services/config';
import { runMigrations } from './db/migrate';
import authRouter from './routes/auth';
import projectsRouter from './routes/projects';
import dashboardRouter from './routes/dashboard';
import usersRouter from './routes/users';
import emailRouter from './routes/email';
import analyticsRouter from './routes/analytics';
import ollamaRouter from './routes/ollama';

assertConfig();

const app = express();
if (process.env.TRUST_PROXY) app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : process.env.TRUST_PROXY);
const PORT = process.env.PORT || 3001;

// Security middleware
app.use(helmet());
app.use(cors({
  // Production origins come from CORS_ORIGINS (comma-separated); the local dev origins are never allowed there.
  origin: process.env.NODE_ENV === 'production'
    ? (process.env.CORS_ORIGINS || '').split(',').map(o => o.trim()).filter(Boolean)
    : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5174', 'http://localhost:5175'],

  credentials: true
}));

// Body parsing
app.use(express.json({ limit: '1mb' }));

// Rate limit for auth endpoints
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Too many login attempts, please try again later' }
});

// Routes
app.use('/api/auth', authLimiter, authRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/projects', dashboardRouter);
app.use('/api/projects', emailRouter);
app.use('/api/users', usersRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/ollama', ollamaRouter);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Run migrations on startup
runMigrations();

app.listen(PORT, () => {
  console.log(`[Server] Running on http://localhost:${PORT}`);
});

export default app;
