import { Schema, model } from 'mongoose';

/** AI tokens per person per day (UTC), for the daily allowance and for cost tracking. */
const aiUsage = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true },
  date: { type: String, required: true }, // YYYY-MM-DD, one row per user per day
  inputTokens: { type: Number, default: 0 },
  outputTokens: { type: Number, default: 0 },
  requests: { type: Number, default: 0 },
  // Held by requests still running (see ai/budget.ts), released when they settle.
  reservedTokens: { type: Number, default: 0 },
});
aiUsage.index({ userId: 1, date: 1 }, { unique: true });
export const AiUsage = model('AiUsage', aiUsage);
