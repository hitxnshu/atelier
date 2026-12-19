/** Models defined now so the data design is complete, but first used on Day 5 (AI usage). */
import { Schema, model } from 'mongoose';

const id = Schema.Types.ObjectId;

const aiUsage = new Schema({
  userId: { type: id, required: true },
  tokens: { type: Number, default: 0 },
  date: { type: String, required: true }, // YYYY-MM-DD, one row per user per day
});
aiUsage.index({ userId: 1, date: 1 }, { unique: true });
export const AiUsage = model('AiUsage', aiUsage);
