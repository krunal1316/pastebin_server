const mongoose = require('mongoose');

/**
 * Connects to MongoDB once and reuses the connection.
 * Mongoose maintains an internal connection pool — we never call this more than once.
 */
async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not set');
  }

  await mongoose.connect(uri);
  console.log('MongoDB connected');
}

module.exports = connectDB;
