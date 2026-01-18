import { NextRequest, NextResponse } from "next/server";
import dbConnect from "@/lib/mongodb";
import Transaction from "@/models/Transaction";
import { authenticateUser } from "@/lib/auth";
import { validateAmount } from "@/lib/validators";

// Side-effect imports to register models to avoid "MissingSchemaError"
import "@/models/Worker";
import "@/models/Farm";

/* =========================
   GET TRANSACTIONS (Fixed Filtering Logic)
========================= */
export async function GET(req: NextRequest) {
  try {
    await dbConnect();

    const auth = await authenticateUser(req);
    if (auth.error) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(req.url);
    const workerId = searchParams.get("workerId");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const hasBill = searchParams.get("hasBill");
    const type = searchParams.get("type");

    // Use 'any' to allow complex Mongo queries
    const query: any = {
      accountId: auth.accountId,
    };

    if (workerId) query.workerId = workerId;

    if (startDate || endDate) {
      query.date = {};
      if (startDate) query.date.$gte = new Date(startDate);
      if (endDate) query.date.$lte = new Date(endDate);
    }

    // 👇 FIXED: Robust Logic for Bill Filtering
    if (hasBill === "true") {
      // With Bill: Field MUST exist AND be a string AND not be empty
      query.billImageUrl = { 
        $exists: true, 
        $ne: "",
        $not: { $type: 10 } // Exclude Null type specifically
      };
    } else if (hasBill === "false") {
      // Without Bill: Field missing OR null OR empty string OR "null" string
      query.$or = [
        { billImageUrl: { $exists: false } },
        { billImageUrl: null },
        { billImageUrl: "" },
        { billImageUrl: "null" },     
        { billImageUrl: "undefined" } 
      ];
    }

    if (type === "DEBIT" || type === "CREDIT") query.type = type;

    const transactions = await Transaction.find(query)
      .populate("workerId", "name")
      .populate("farmId", "name")
      .populate("createdBy", "name")
      .sort({ date: -1, createdAt: -1 });

    const totalDebit = transactions
      .filter((t: any) => t.type === "DEBIT")
      .reduce((sum: number, t: any) => sum + t.amount, 0);

    const totalCredit = transactions
      .filter((t: any) => t.type === "CREDIT")
      .reduce((sum: number, t: any) => sum + t.amount, 0);

    return NextResponse.json({
      transactions,
      summary: {
        totalDebit,
        totalCredit,
        netBalance: totalCredit - totalDebit,
        count: transactions.length,
      },
    });
  } catch (error) {
    console.error("❌ GET /api/transactions ERROR:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to fetch transactions",
      },
      { status: 500 }
    );
  }
}

/* =========================
   CREATE TRANSACTION (Kept same but included for completeness)
========================= */
export async function POST(req: NextRequest) {
  try {
    await dbConnect();

    const auth = await authenticateUser(req);
    if (auth.error) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const {
      type,
      amount,
      description,
      workerId,
      farmId,
      billImageUrl,
      date,
    } = await req.json();

    if (!type || !["DEBIT", "CREDIT"].includes(type)) {
      return NextResponse.json(
        { error: "Type must be DEBIT or CREDIT" },
        { status: 400 }
      );
    }

    const amountValidation = validateAmount(amount);
    if (!amountValidation.valid) {
      return NextResponse.json(
        { error: amountValidation.error },
        { status: 400 }
      );
    }

    if (!description || !description.trim()) {
      return NextResponse.json(
        { error: "Description is required" },
        { status: 400 }
      );
    }

    if (!workerId) {
      return NextResponse.json(
        { error: "Worker is required" },
        { status: 400 }
      );
    }

    if (type === "CREDIT" && billImageUrl) {
      return NextResponse.json(
        { error: "Credit transactions cannot have bill images" },
        { status: 400 }
      );
    }

    const transaction = await Transaction.create({
      type,
      amount,
      description: description.trim(),
      workerId,
      farmId,
      accountId: auth.accountId,
      // Ensure we store strictly NULL if no image, never empty string
      billImageUrl: (type === "DEBIT" && billImageUrl && billImageUrl.trim() !== "") ? billImageUrl : null,
      date: date || new Date(),
      createdBy: auth.user._id,
    });

    const populatedTransaction = await Transaction.findById(transaction._id)
      .populate("workerId", "name")
      .populate("farmId", "name")
      .populate("createdBy", "name");

    return NextResponse.json(
      { transaction: populatedTransaction },
      { status: 201 }
    );
  } catch (error) {
    console.error("❌ POST /api/transactions ERROR:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to create transaction",
      },
      { status: 500 }
    );
  }
}

/* =========================
   DELETE TRANSACTIONS
========================= */
export async function DELETE(req: NextRequest) {
  try {
    await dbConnect();

    const auth = await authenticateUser(req);
    if (auth.error) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status }
      );
    }

    const { searchParams } = new URL(req.url);
    const eraseType = searchParams.get("type");

    if (!eraseType || !["all", "debit", "credit"].includes(eraseType)) {
      return NextResponse.json(
        { error: "Invalid erase type" },
        { status: 400 }
      );
    }

    const query: any = { accountId: auth.accountId };

    if (eraseType === "debit") query.type = "DEBIT";
    if (eraseType === "credit") query.type = "CREDIT";

    const result = await Transaction.deleteMany(query);

    return NextResponse.json({
      success: true,
      deletedCount: result.deletedCount,
      message: `${result.deletedCount} transactions erased`,
    });
  } catch (error) {
    console.error("❌ DELETE /api/transactions ERROR:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to erase transactions",
      },
      { status: 500 }
    );
  }
}