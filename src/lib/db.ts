import mongoose from 'mongoose';

/**
 * One shared MongoDB connection.
 * Next.js reloads code often in development and runs many short-lived functions in production.
 * Keeping the connection on `globalThis` stops every reload or request from opening a new one.
 * Call `await connectDB()` before any query (the models do not connect by themselves).
 */

interface ConnectionState {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  // eslint-disable-next-line no-var
  var __primeEstatesMongoose: ConnectionState | undefined;
}

const state: ConnectionState = global.__primeEstatesMongoose ?? (global.__primeEstatesMongoose = { conn: null, promise: null });

let listening = false;

export async function connectDB(): Promise<typeof mongoose> {
  if (state.conn) return state.conn;

  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set. Add it to .env.local.');

  if (!state.promise) {
    if (!listening) {
      listening = true;
      // Mongoose reconnects by itself. These lines only make problems visible in the logs.
      mongoose.connection.on('error', (err) => console.error('[mongodb] connection error:', err));
      mongoose.connection.on('disconnected', () => console.warn('[mongodb] disconnected'));
    }

    state.promise = mongoose
      .connect(uri, {
        // A query made before the connection is ready fails fast instead of hanging.
        bufferCommands: false,
        // Small on purpose: many serverless copies may run at once, and Atlas limits total connections.
        maxPoolSize: 5,
        serverSelectionTimeoutMS: 8000,
        socketTimeoutMS: 45000,
      })
      .catch((err) => {
        state.promise = null; // the next call tries again
        throw err;
      });
  }

  try {
    state.conn = await state.promise;
  } catch (err) {
    state.conn = null;
    state.promise = null;
    throw err;
  }
  return state.conn;
}

export default connectDB;