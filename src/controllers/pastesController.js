const Paste = require('../models/Paste');
// nanoid v3 is used because it supports CommonJS require().
// customAlphabet creates a generator with a specific character set and length.
// We use 8-character slugs from a 62-char alphanumeric alphabet.
// At 1 million pastes the collision probability is still < 0.001% — retries handle it.
const { customAlphabet } = require('nanoid');
const nanoid = customAlphabet(
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  8
);

async function getNanoid() {
  return nanoid;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Generate a slug that doesn't yet exist in the database.
 * Retries up to MAX_RETRIES times before giving up.
 */
const MAX_RETRIES = 5;

async function generateUniqueSlug() {
  const nanoid = await getNanoid();
  for (let i = 0; i < MAX_RETRIES; i++) {
    const slug = nanoid();
    const existing = await Paste.exists({ slug });
    if (!existing) return slug;
  }
  throw new Error('Failed to generate a unique slug after multiple retries');
}

// ─── Controllers ────────────────────────────────────────────────────────────

/**
 * POST /api/pastes
 *
 * Body: { content, expiresInSeconds?, maxViews? }
 * Returns 201 with { slug, url, expiresAt, maxViews, createdAt }
 */
async function createPaste(req, res) {
  try {
    const { content, language, expiresInSeconds, maxViews } = req.body;

    // ── Validate content ──────────────────────────────────────────────────
    if (!content || typeof content !== 'string' || content.trim() === '') {
      return res.status(400).json({ error: 'content is required and must be a non-empty string' });
    }
    // 100 KB limit
    if (Buffer.byteLength(content, 'utf8') > 100 * 1024) {
      return res.status(400).json({ error: 'content exceeds the 100 KB size limit' });
    }

    // ── Validate expiresInSeconds ─────────────────────────────────────────
    let expiresAt = null;
    if (expiresInSeconds !== undefined) {
      const secs = Number(expiresInSeconds);
      if (!Number.isFinite(secs) || secs <= 0) {
        return res.status(400).json({ error: 'expiresInSeconds must be a positive number' });
      }
      expiresAt = new Date(Date.now() + secs * 1000);
    }

    // ── Validate maxViews ─────────────────────────────────────────────────
    let parsedMaxViews = null;
    if (maxViews !== undefined) {
      const mv = Number(maxViews);
      if (!Number.isInteger(mv) || mv < 1) {
        return res.status(400).json({ error: 'maxViews must be a positive integer' });
      }
      parsedMaxViews = mv;
    }

    // ── Generate unique slug ──────────────────────────────────────────────
    const slug = await generateUniqueSlug();

    // ── Persist ───────────────────────────────────────────────────────────
    const paste = await Paste.create({
      slug,
      content,
      language: language || 'plaintext',
      expiresAt,
      maxViews: parsedMaxViews,
    });

    // The shareable URL points to the React frontend, not the API.
    const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
    const url = `${clientUrl}/${slug}`;

    return res.status(201).json({
      slug: paste.slug,
      url,
      expiresAt: paste.expiresAt,
      maxViews: paste.maxViews,
      createdAt: paste.createdAt,
    });
  } catch (err) {
    console.error('createPaste error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

/**
 * GET /api/pastes/:slug
 *
 * Returns 200 with { content, createdAt, viewsRemaining }
 * Returns 404 if slug not found, time-expired, or view-count-expired.
 *
 * Race condition handling
 * ───────────────────────
 * We use a single atomic findOneAndUpdate with { new: false } (returns the
 * document AS IT WAS before the increment). This means:
 *
 *   - We find the doc AND increment viewCount in one database round-trip.
 *   - We then inspect the PRE-INCREMENT viewCount to decide if this view
 *     was still within the allowed range.
 *   - Pre-increment viewCount < maxViews  → this view is valid (Nth view succeeds).
 *   - Pre-increment viewCount >= maxViews → already exhausted before this request
 *     arrived → 404 (we still incremented, but that's inconsequential since
 *     it's past the limit).
 *
 * This avoids a read-then-write pattern where two concurrent requests could
 * both read viewCount=N-1 and both decide they are the Nth (last) valid view.
 */
async function getPaste(req, res) {
  try {
    const { slug } = req.params;

    // Atomically increment viewCount and return the document as it was BEFORE the increment.
    // We filter on slug only here — expiry is checked in application code below.
    const docBeforeIncrement = await Paste.findOneAndUpdate(
      { slug },
      { $inc: { viewCount: 1 } },
      { new: false } // return pre-update document
    );

    // ── Not found ─────────────────────────────────────────────────────────
    if (!docBeforeIncrement) {
      return res.status(404).json({ error: 'Paste not found or has expired' });
    }

    // ── Time-based expiry (lazy check on read) ────────────────────────────
    if (docBeforeIncrement.expiresAt && docBeforeIncrement.expiresAt <= new Date()) {
      return res.status(404).json({ error: 'Paste not found or has expired' });
    }

    // ── View-count-based expiry ───────────────────────────────────────────
    // viewCount BEFORE this request's increment.
    // If it was already >= maxViews, this request is the (N+1)th → expired.
    if (
      docBeforeIncrement.maxViews !== null &&
      docBeforeIncrement.viewCount >= docBeforeIncrement.maxViews
    ) {
      return res.status(404).json({ error: 'Paste not found or has expired' });
    }

    // ── Success ───────────────────────────────────────────────────────────
    // viewsRemaining = maxViews - (viewCount after this increment)
    //               = maxViews - (docBeforeIncrement.viewCount + 1)
    let viewsRemaining = null;
    if (docBeforeIncrement.maxViews !== null) {
      viewsRemaining = docBeforeIncrement.maxViews - (docBeforeIncrement.viewCount + 1);
    }

    return res.status(200).json({
      content: docBeforeIncrement.content,
      language: docBeforeIncrement.language || 'plaintext',
      createdAt: docBeforeIncrement.createdAt,
      viewsRemaining,
    });
  } catch (err) {
    console.error('getPaste error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
}

module.exports = { createPaste, getPaste };
