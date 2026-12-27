import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const ballSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    seq: { type: Number, required: true },
    innings: { type: Number, required: true }, // 1 or 2
    battingTeam: { type: String, required: true },
    bowlingTeam: { type: String, required: true },
    over: { type: Number, required: true }, // 1-indexed cricket over (1..oversLimit)
    ballInOver: { type: Number, required: true }, // legal ball index within over (1..6), or next legal index for extras
    isLegal: { type: Boolean, required: true, default: true },
    runsBat: { type: Number, required: true, default: 0 },
    runsExtra: { type: Number, required: true, default: 0 },
    totalRuns: { type: Number, required: true, default: 0 },
    extraType: { type: String, enum: ['none', 'wide', 'noball', 'bye', 'legbye'], default: 'none' },
    isWicket: { type: Boolean, required: true, default: false },
    dismissal: { type: String, default: '' },
    batter: { type: String, required: true },
    nonStriker: { type: String, required: true },
    bowler: { type: String, required: true },
    label: { type: String, required: true }, // "0", "1", "4", "6", "W", "Wd", "Nb"
    commentary: { type: String, default: '' },
    commentaryStatus: { type: String, enum: ['pending', 'ready'], default: 'pending' },
    commentarySource: { type: String, default: 'pending' }
  },
  { timestamps: true }
);

// Guarantees strictly ordered, duplicate-free sequencing per match
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, innings: 1, over: 1 });

export type BallDoc = InferSchemaType<typeof ballSchema> & { _id: mongoose.Types.ObjectId };
export const Ball = mongoose.model('Ball', ballSchema);
