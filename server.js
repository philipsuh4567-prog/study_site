import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";

const PORT = process.env.PORT || 3000;
const MODEL = "claude-sonnet-5-5";
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB
const FILE_TTL_MS = 60 * 60 * 1000; // uploaded files are kept in memory for 1 hour

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const TEXT_TYPES = new Set(["text/plain", "text/markdown", "text/csv"]);

const app = express();
app.use(express.json());
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES } });

// Reads ANTHROPIC_API_KEY from the environment (or .env).
const client = new Anthropic();

// id -> { buffer, mimetype, name, createdAt }
const files = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, f] of files) if (now - f.createdAt > FILE_TTL_MS) files.delete(id);
}, 5 * 60 * 1000).unref();

const BASE_PROMPT = `You are a study assistant. The student uploads a photo or file of their study material
(notes, textbook pages, slides, worksheets, diagrams). Base everything you write on that material:
only use facts that appear in it or are clearly central to it.

How to write: explain things the way you would to a 13-year-old. Use short sentences and everyday words,
and give a quick comparison or example when it helps. Keep the important vocabulary words from the
material, but explain them simply instead of leaving them out. Be brief: no filler, no repeating the term
in its own definition.

If the upload has no readable study content, return empty lists and say so in the title.`;

const MODES = {
  keywords: {
    instruction:
      "Identify the subject and extract the most important keywords and terms a student should learn. Give each one a simple definition of one short sentence (about 15 words or fewer). Keep the summary to one short sentence.",
    schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "The subject or topic of the material" },
        summary: { type: "string", description: "One or two sentences describing the material" },
        keywords: {
          type: "array",
          items: {
            type: "object",
            properties: { term: { type: "string" }, definition: { type: "string" } },
            required: ["term", "definition"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "summary", "keywords"],
      additionalProperties: false,
    },
  },
  flashcards: {
    instruction:
      "Make 8 to 15 flashcards covering the key ideas. The front is a short question or term. The back is 1 to 3 short bullet points (each about 12 words or fewer) that answer it simply; put the key word first in the first bullet where it fits.",
    schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "The subject or topic of the material" },
        cards: {
          type: "array",
          items: {
            type: "object",
            properties: {
              front: { type: "string" },
              back: { type: "array", items: { type: "string" }, description: "1 to 3 short bullet points" },
            },
            required: ["front", "back"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "cards"],
      additionalProperties: false,
    },
  },
  quiz: {
    instruction:
      "Write a multiple-choice quiz of 5 to 10 questions testing understanding of the material. Each question has exactly 4 short choices, one correct. answer_index is the 0-based index of the correct choice. Add a short, simple one-sentence explanation of the right answer.",
    schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "The subject or topic of the material" },
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              question: { type: "string" },
              choices: { type: "array", items: { type: "string" } },
              answer_index: { type: "integer" },
              explanation: { type: "string" },
            },
            required: ["question", "choices", "answer_index", "explanation"],
            additionalProperties: false,
          },
        },
      },
      required: ["title", "questions"],
      additionalProperties: false,
    },
  },
};

function isText(file) {
  return TEXT_TYPES.has(file.mimetype) || /\.(txt|md|csv)$/i.test(file.name);
}

function fileToContentBlock(file) {
  const data = file.buffer.toString("base64");
  if (IMAGE_TYPES.has(file.mimetype)) {
    return { type: "image", source: { type: "base64", media_type: file.mimetype, data } };
  }
  if (file.mimetype === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  return { type: "text", text: `File "${file.name}":\n\n${file.buffer.toString("utf8")}` };
}

app.use(express.static("public"));

// Step 1: store the uploaded file and hand back an id for the study page.
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded." });
  const file = {
    buffer: req.file.buffer,
    mimetype: req.file.mimetype,
    name: req.file.originalname,
    createdAt: Date.now(),
  };
  const supported = IMAGE_TYPES.has(file.mimetype) || file.mimetype === "application/pdf" || isText(file);
  if (!supported) {
    return res.status(400).json({
      error: "Unsupported file type. Upload an image (JPG, PNG, GIF, WebP), a PDF, or a text file.",
    });
  }
  const id = crypto.randomUUID();
  files.set(id, file);
  res.json({ id });
});

// File info and raw bytes, for the preview on the study page.
app.get("/api/file/:id", (req, res) => {
  const file = files.get(req.params.id);
  if (!file) return res.status(404).json({ error: "File not found or expired. Please upload it again." });
  res.json({ name: file.name, mimetype: file.mimetype, isImage: IMAGE_TYPES.has(file.mimetype) });
});

app.get("/api/file/:id/raw", (req, res) => {
  const file = files.get(req.params.id);
  if (!file) return res.status(404).end();
  res.type(file.mimetype).send(file.buffer);
});

// Step 2: generate flashcards, keywords or a quiz from a stored file.
app.post("/api/study", async (req, res) => {
  const { id, mode } = req.body || {};
  const file = files.get(id);
  if (!file) return res.status(404).json({ error: "File not found or expired. Please upload it again." });
  const config = MODES[mode];
  if (!config) return res.status(400).json({ error: "Unknown study mode." });
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: "No API key yet. Add ANTHROPIC_API_KEY to the .env file and restart." });
  }

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: BASE_PROMPT,
      messages: [{ role: "user", content: [fileToContentBlock(file), { type: "text", text: config.instruction }] }],
      output_config: { format: { type: "json_schema", schema: config.schema } },
    });

    if (response.stop_reason === "refusal") {
      return res.status(422).json({ error: "The AI couldn't analyze this file. Try a different one." });
    }
    if (response.stop_reason === "max_tokens") {
      return res.status(502).json({ error: "The response was cut off. Try a smaller file." });
    }

    const text = response.content.find((b) => b.type === "text")?.text;
    if (!text) return res.status(502).json({ error: "The AI returned no result." });

    res.json(JSON.parse(text));
  } catch (error) {
    console.error(error);
    if (error instanceof Anthropic.AuthenticationError) {
      return res.status(500).json({ error: "Invalid API key. Check ANTHROPIC_API_KEY in .env." });
    }
    if (error instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: "Too many requests. Wait a moment and try again." });
    }
    if (error instanceof Anthropic.BadRequestError) {
      return res.status(400).json({ error: `The AI rejected the request: ${error.message}` });
    }
    if (error instanceof Anthropic.APIError) {
      return res.status(502).json({ error: `AI service error (${error.status}). Try again.` });
    }
    res.status(500).json({ error: "Something went wrong while analyzing the file." });
  }
});

// Multer errors (e.g. file too large)
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 20 MB)." : err.message;
    return res.status(400).json({ error: msg });
  }
  next(err);
});

app.listen(PORT, () => {
  console.log(`Study Helper running at http://localhost:${PORT}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn("Warning: ANTHROPIC_API_KEY is not set. Add it to .env before uploading files.");
  }
});
