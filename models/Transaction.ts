import mongoose, { Schema, models, model } from "mongoose";

const TransactionSchema = new Schema(
  {
    accountId: {
      type: Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },

    workerId: {
      type: Schema.Types.ObjectId,
      ref: "Worker",
      required: true,
    },

    farmId: {
      type: Schema.Types.ObjectId,
      ref: "Farm",
      default: null,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    type: {
      type: String,
      enum: ["DEBIT", "CREDIT"],
      required: true,
    },

    amount: {
      type: Number,
      required: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    billImageUrl: {
      type: String,
      default: null,
    },

    date: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

export default models.Transaction ||
  model("Transaction", TransactionSchema);
