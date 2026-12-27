import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const predictionSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    innings: { type: Number, required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    actualRuns: { type: Number, default: null },
    actualBucket: { type: String, enum: ['0-5', '6-10', '11+', null], default: null },
    points: { type: Number, default: null },
    scored: { type: Boolean, default: false }
  },
  { timestamps: true }
);

// Enforces M4: strictly one prediction per fan per over
predictionSchema.index({ matchId: 1, innings: 1, over: 1, userId: 1 }, { unique: true });

export type PredictionDoc = InferSchemaType<typeof predictionSchema> & { _id: mongoose.Types.ObjectId };
export const Prediction = mongoose.model('Prediction', predictionSchema);
