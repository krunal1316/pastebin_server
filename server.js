require('dotenv').config();

const express = require('express');
const cors = require('cors');
const connectDB = require('./src/db');
const pastesRouter = require('./src/routes/pastes');

const app = express();

// ── CORS ───────────────────────────────────────────────────────────────────
// Allow requests from the React frontend.
// In production CLIENT_URL is the deployed Vercel URL.
// In development it's http://localhost:5173 (Vite default).
const allowedOrigins = [
  process.env.CLIENT_URL,
  'http://localhost:5173',
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (curl, Postman, server-to-server)
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: origin ${origin} not allowed`));
      }
    },
    methods: ['GET', 'POST', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
  })
);

// ── Body parsing ───────────────────────────────────────────────────────────
// Limit JSON body to 110 KB (slightly above our 100 KB content limit to allow
// for JSON envelope overhead).
app.use(express.json({ limit: '110kb' }));

// ── Routes ─────────────────────────────────────────────────────────────────
app.use('/api/pastes', pastesRouter);

// Health-check endpoint — useful for Render to confirm the server is up.
app.get('/health', (_req, res) => res.json({ status: 'ok' }));

// ── 404 handler ────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// ── Global error handler ───────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Start ──────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to connect to MongoDB:', err);
    process.exit(1);
  });
