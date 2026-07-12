const mongoose = require('mongoose');

const pasteSchema = new mongoose.Schema(
  {
    // Short human-readable identifier used in shareable URLs (e.g. "aB3xKm9p")
    // NOT the Mongo _id — kept separate so we control the format.
    slug: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    content: {
      type: String,
      required: true,
    },

    language: {
      type: String,
      default: 'plaintext',
    },

    // Optional: absolute expiry timestamp.
    // If set, MongoDB's TTL index will automatically delete the document after this date.
    // Application code also checks this on every read (lazy expiry).
    expiresAt: {
      type: Date,
      default: null,
    },

    // Optional: maximum number of times this paste may be viewed.
    maxViews: {
      type: Number,
      default: null,
    },

    // Incremented atomically on every successful view (findOneAndUpdate + $inc).
    viewCount: {
      type: Number,
      default: 0,
    },
  },
  {
    // Adds createdAt and updatedAt automatically.
    timestamps: true,
    // Forces Mongoose to use the exact collection name instead of auto-pluralizing
    collection: 'developer',
  }
);

// TTL index: MongoDB background job removes documents once expiresAt is in the past.
// This runs approximately every 60 seconds, so documents may linger briefly after expiry —
// that's fine because we also check expiresAt in application code on every read.
// expireAfterSeconds: 0 means "delete as soon as expiresAt <= now".
pasteSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0, sparse: true });

module.exports = mongoose.model('Paste', pasteSchema);
