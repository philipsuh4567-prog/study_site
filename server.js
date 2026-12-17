import "dotenv/config";
import express from "express";
import multer from "multer";
import Anthropic from "@anthropic-ai/sdk";

const PORT = process.env.PORT || 3000;
const MODEL = "claude-sonnet-5-5";
// Vercel Functions accept request bodies up to 4.5 MB, so files are capped a little below that.
const MAX_FILE_BYTES = 4 * 1024 * 1024;

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
const TEXT_TYPES = new Set(["text/plain", "text/markdown", "text/csv"]);

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES } });

// Reads ANTHROPIC_API_KEY from the environment (or .env locally).
const client = new Anthropic();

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

// Every result also carries a short title, used to name the file in the history sidebar.
for (const mode of Object.values(MODES)) {
  mode.schema.properties.short_title = {
    type: "string",
    description: "A 4 to 5 word title summarizing what the material is about",
  };
  mode.schema.required.push("short_title");
  mode.instruction +=
    " Also give short_title: a 4 to 5 word title that sums up what the material is about, like 'Cell Parts and Their Jobs'.";
}

function isText(file) {
  return TEXT_TYPES.has(file.mimetype) || /\.(txt|md|csv)$/i.test(file.originalname);
}

function isSupported(file) {
  return IMAGE_TYPES.has(file.mimetype) || file.mimetype === "application/pdf" || isText(file);
}

function fileToContentBlock(file) {
  const data = file.buffer.toString("base64");
  if (IMAGE_TYPES.has(file.mimetype)) {
    return { type: "image", source: { type: "base64", media_type: file.mimetype, data } };
  }
  if (file.mimetype === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: "application/pdf", data } };
  }
  return { type: "text", text: `File "${file.originalname}":\n\n${file.buffer.toString("utf8")}` };
}

// Locally this serves the pages. On Vercel, files in public/ are served by its CDN instead.
app.use(express.static("public"));

// Backup for Vercel: if the home page request reaches this function, send it to the static page.
app.get("/", (req, res) => res.redirect("/index.html"));

// The browser keeps the uploaded file and sends it along with the chosen study mode.
app.post("/api/study", upload.single("file"), async (req, res) => {
  const file = req.file;
  const config = MODES[req.body?.mode];
  if (!file) return res.status(400).json({ error: "No file was sent. Go back and upload it again." });
  if (!isSupported(file)) {
    return res.status(400).json({
      error: "Unsupported file type. Upload an image (JPG, PNG, GIF, WebP), a PDF, or a text file.",
    });
  }
  if (!config) return res.status(400).json({ error: "Unknown study mode." });
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: "The server has no API key yet. Add ANTHROPIC_API_KEY and restart or redeploy." });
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
      return res.status(500).json({ error: "Invalid API key. Check ANTHROPIC_API_KEY." });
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

// "Explore deeper" on a quiz question: a fuller explanation of the idea behind it,
// and, when the student picked a wrong answer, why that answer is wrong.
const EXPLORE_SCHEMA = {
  type: "object",
  properties: {
    big_idea: { type: "string", description: "One sentence naming the main idea the question tests" },
    explanation: {
      type: "array",
      items: { type: "string" },
      description: "2 to 4 short paragraphs (2-3 sentences each) explaining the idea in more depth",
    },
    why_wrong: {
      type: "string",
      description: "If the student's answer was wrong: 2-3 sentences on why it is wrong and what mix-up likely led to it. Empty string if they were right.",
    },
    example: { type: "string", description: "One everyday example or comparison that makes the idea stick" },
    remember: { type: "string", description: "A one-line tip for remembering this" },
  },
  required: ["big_idea", "explanation", "why_wrong", "example", "remember"],
  additionalProperties: false,
};

const clean = (value, max = 600) => (typeof value === "string" ? value.slice(0, max) : "");

app.post("/api/explore", express.json({ limit: "20kb" }), async (req, res) => {
  const { topic, question, choices, answer_index: answer, chosen_index: chosen } = req.body || {};
  const options = Array.isArray(choices) ? choices.slice(0, 6).map((c) => clean(c, 300)) : [];
  if (!clean(question) || options.length < 2 || !Number.isInteger(answer) || !options[answer]) {
    return res.status(400).json({ error: "That question couldn't be read. Try again." });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(500).json({ error: "The server has no API key yet." });
  }

  const picked = Number.isInteger(chosen) && options[chosen] ? options[chosen] : null;
  const prompt = [
    topic ? `Topic: ${clean(topic, 200)}` : "",
    `Quiz question: ${clean(question)}`,
    `Choices:\n${options.map((c, i) => `${String.fromCharCode(65 + i)}. ${c}`).join("\n")}`,
    `Correct answer: ${options[answer]}`,
    picked === null
      ? "The student didn't answer this question."
      : picked === options[answer]
        ? `The student answered correctly: ${picked}`
        : `The student answered: ${picked} (wrong)`,
    "",
    "Help the student understand this question more deeply. Explain the idea behind it, why the correct answer is right, and, if they got it wrong, why their answer is wrong.",
  ].filter(Boolean).join("\n");

  try {
    const response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 4000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: `You are a friendly study tutor. Explain things the way you would to a 13-year-old: short sentences,
everyday words, and the important vocabulary explained simply. Be encouraging but never wordy.`,
      messages: [{ role: "user", content: prompt }],
      output_config: { format: { type: "json_schema", schema: EXPLORE_SCHEMA } },
    });
    const text = response.content.find((b) => b.type === "text")?.text;
    if (response.stop_reason === "refusal" || !text) {
      return res.status(502).json({ error: "The AI couldn't explain this one. Try again." });
    }
    res.json(JSON.parse(text));
  } catch (error) {
    console.error(error);
    if (error instanceof Anthropic.RateLimitError) {
      return res.status(429).json({ error: "Too many requests. Wait a moment and try again." });
    }
    res.status(502).json({ error: "Couldn't load the explanation. Try again." });
  }
});

// Multer errors (e.g. file too large)
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const msg = err.code === "LIMIT_FILE_SIZE" ? "File is too large (max 4 MB)." : err.message;
    return res.status(400).json({ error: msg });
  }
  next(err);
});

// Vercel imports the app and runs it as a function; locally we start a server.
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`Study Helper running at http://localhost:${PORT}`);
    if (!process.env.ANTHROPIC_API_KEY) {
      console.warn("Warning: ANTHROPIC_API_KEY is not set. Add it to .env before uploading files.");
    }
  });
}

export default app;
