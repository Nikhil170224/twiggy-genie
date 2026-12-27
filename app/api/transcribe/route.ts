import { requireUser } from "@/lib/auth";
import { ApiError, errorResponse } from "@/lib/errors";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    await requireUser(request);

    if (!process.env.GROQ_API_KEY) {
      throw new ApiError(
        502,
        "TRANSCRIPTION_FAILED",
        "Voice is not configured.",
      );
    }

    const form = await request.formData();
    const audio = form.get("audio");
    if (!(audio instanceof Blob) || audio.size === 0) {
      throw new ApiError(400, "AUDIO_REQUIRED", "Audio file is required.");
    }
    if (audio.size > 10 * 1024 * 1024) {
      throw new ApiError(
        400,
        "AUDIO_TOO_LARGE",
        "Recording is too long.",
      );
    }

    const upload = new FormData();
    const filename = audio.type.includes("mp4")
      ? "audio.mp4"
      : audio.type.includes("ogg")
        ? "audio.ogg"
        : "audio.webm";
    upload.append("file", audio, filename);
    upload.append("model", "whisper-large-v3-turbo");
    upload.append("language", "hi");
    upload.append(
      "prompt",
      "Hinglish food order. Dishes: pav bhaji, vada pav, masala dosa, butter chicken, jeera rice, gulab jamun, paneer, biryani, chole bhature, kathi roll. Words: ek, chahiye, order karo, budget, ke andar, haan, nahi.",
    );
    upload.append("response_format", "json");

    const response = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: upload,
      },
    );
    if (!response.ok) {
      throw new ApiError(
        502,
        "TRANSCRIPTION_FAILED",
        "Could not transcribe audio.",
      );
    }

    const data = (await response.json()) as { text?: string };
    return NextResponse.json({ text: (data.text ?? "").trim() });
  } catch (error) {
    return errorResponse(error);
  }
}
