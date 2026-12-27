import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const inningsSummarySchema = new Schema(
  {
    innings: { type: Number, required: true },
    battingTeam: { type: String, required: true },
    runs: { type: Number, required: true },
    wickets: { type: Number, required: true },
    overs: { type: String, required: true },
    highlights: { type: [String], default: [] },
    generatedBy: { type: String, default: 'fallback' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

const matchSchema = new Schema(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    series: { type: String, default: 'T20 Live Series' },
    venue: { type: String, default: 'Wankhede Stadium, Mumbai' },
    format: { type: String, default: 'T20' },
    oversLimit: { type: Number, default: 20 },
    status: { type: String, enum: ['live', 'upcoming', 'completed'], default: 'live' },
    teamA: {
      type: {
        code: { type: String, required: true },
        name: { type: String, required: true },
        color: { type: String, default: '#00E676' },
        lineup: { type: [String], default: [] },
        bowlers: { type: [String], default: [] }
      },
      required: true,
      _id: false
    },
    teamB: {
      type: {
        code: { type: String, required: true },
        name: { type: String, required: true },
        color: { type: String, default: '#FFB300' },
        lineup: { type: [String], default: [] },
        bowlers: { type: [String], default: [] }
      },
      required: true,
      _id: false
    },
    scheduledAt: { type: Date, default: null },
    resultText: { type: String, default: '' },
    cycleNumber: { type: Number, default: 1 },
    lastSeq: { type: Number, default: 0 },
    inningsSummaries: { type: [inningsSummarySchema], default: [] }
  },
  { timestamps: true }
);

export type MatchDoc = InferSchemaType<typeof matchSchema> & { _id: mongoose.Types.ObjectId };
export const Match = mongoose.model('Match', matchSchema);
