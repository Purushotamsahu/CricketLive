import mongoose, { Schema, type InferSchemaType } from 'mongoose';

const chatMessageSchema = new Schema(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    userRole: { type: String, enum: ['fan', 'admin'], default: 'fan' },
    text: { type: String, required: true, maxlength: 300 },
    flagged: { type: Boolean, default: false }
  },
  { timestamps: true }
);

chatMessageSchema.index({ matchId: 1, createdAt: -1 });

export type ChatMessageDoc = InferSchemaType<typeof chatMessageSchema> & { _id: mongoose.Types.ObjectId };
export const ChatMessage = mongoose.model('ChatMessage', chatMessageSchema);
