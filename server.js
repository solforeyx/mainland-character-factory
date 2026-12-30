
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import { randomUUID } from "crypto";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const TRIPO = "https://openapi.tripo3d.ai/v3";

app.use(cors());
app.use(express.json({ limit: "2mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png"];
    cb(
      allowed.includes(file.mimetype)
        ? null
        : new Error("Only JPG and PNG images are supported."),
      allowed.includes(file.mimetype)
    );
  }
});

const jobs = new Map();

function headers() {
  if (!process.env.TRIPO_API_KEY) {
    throw new Error("TRIPO_API_KEY is missing from Render.");
  }

  return {
    Authorization: `Bearer ${process.env.TRIPO_API_KEY}`
  };
}

async function tripoRequest(path, options = {}) {
  const response = await fetch(`${TRIPO}${path}`, {
    ...options,
    headers: {
      ...headers(),
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok || (data.code !== undefined && data.code !== 0)) {
    throw new Error(
      data.message || data.suggestion ||
      `Tripo API error: ${response.status}`
    );
  }

  return data.data || data;
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForTask(taskId, job, stage) {
  for (let i = 0; i < 150; i++) {
    const result = await tripoRequest(
      `/tasks/${encodeURIComponent(taskId)}`
    );

    job.progress = result.progress ?? job.progress;
    job.stage = stage;
    job.providerTaskId = taskId;

    if (result.status === "success") return result;

    if (
      ["failed", "cancelled", "banned", "expired"].includes(result.status)
    ) {
      throw new Error(
        result.message || `${stage} failed at Tripo.`
      );
    }

    await sleep(2000);
  }

  throw new Error(`${stage} timed out. Check the task again.`);
}

async function runCharacterPipeline(job, file) {
  try {
    job.stage = "Uploading image";
    job.progress = 2;

    const form = new FormData();

    form.append(
      "file",
      new Blob([file.buffer], { type: file.mimetype }),
      file.originalname || "character.png"
    );

    const uploaded = await tripoRequest("/files", {
      method: "POST",
      body: form
    });

    const fileToken = uploaded.file_token;

    if (!fileToken) {
      throw new Error("Tripo did not return an image file token.");
    }

    job.stage = "Generating 3D model";
    job.progress = 5;

    const generation = await tripoRequest(
      "/generation/image-to-model",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: fileToken,
          model: "P2-20260801"
        })
      }
    );

    const generationId = generation.task_id;

    if (!generationId) {
      throw new Error("Tripo did not return a generation task ID.");
    }

    job.providerTaskId = generationId;

    const generated = await waitForTask(
      generationId,
      job,
      "Generating 3D model"
    );

    job.progress = 55;
    job.stage = "Checking humanoid rig compatibility";

    let check = await tripoRequest(
      "/animations/rig-check",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: generationId })
      }
    );

    if (check.task_id) {
      check = await waitForTask(
        check.task_id,
        job,
        "Checking humanoid rig compatibility"
      );
      check = check.output || check;
    }

    if (!check.riggable || check.rig_type !== "biped") {
      throw new Error(
        "This generated character could not be confirmed as a riggable humanoid. Review the source image or model."
      );
    }

    job.progress = 62;
    job.stage = "Building humanoid skeleton";

    const rig = await tripoRequest("/animations/rig", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        input: generationId,
        model: "v3.0-20260909",
        rig_type: "biped",
        spec: "mixamo"
      })
    });

    if (!rig.task_id) {
      throw new Error("Tripo did not return a rigging task ID.");
    }

    const rigged = await waitForTask(
      rig.task_id,
      job,
      "Building humanoid skeleton"
    );

    job.progress = 82;
    job.stage = "Applying shared animations";

    const animation = await tripoRequest(
      "/animations/retarget",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: rig.task_id,
          animations: [
            "preset:idle",
            "preset:walk",
            "preset:run"
          ],
          out_format: "glb"
        })
      }
    );

    if (!animation.task_id) {
      throw new Error("Tripo did not return an animation task ID.");
    }

    const animated = await waitForTask(
      animation.task_id,
      job,
      "Applying shared animations"
    );

    const output = animated.output || {};

    job.result = {
      characterId: job.characterId,
      originalModel: generated.output?.model_url || null,
      riggedModel: rigged.output?.model_url || null,
      animatedModels: output.model_urls || [],
      animatedModel: output.model_url || null,
      animations: ["idle", "walk", "run"],
      format: "GLB"
    };

    job.status = "completed";
    job.progress = 100;
    job.stage = "Character processing complete";
    job.completedAt = new Date().toISOString();

  } catch (error) {
    job.status = "failed";
    job.stage = "Processing failed";
    job.error = error.message;
  }
}

app.get("/", (req, res) => {
  res.json({
    name: "THE MAINLAND Character Factory",
    status: "Backend running",
    version: "2.0.0"
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    backend: "online",
    tripoKeyConfigured: Boolean(process.env.TRIPO_API_KEY)
  });
});

app.get("/api/balance", async (req, res) => {
  try {
    const balance = await tripoRequest("/account/balance");
    res.json({ success: true, balance });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

app.post(
  "/api/characters/generate",
  upload.single("image"),
  (req, res) => {
    if (!process.env.TRIPO_API_KEY) {
      return res.status(500).json({
        success: false,
        error: "Tripo API key is not configured."
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: "Please upload a JPG or PNG character image."
      });
    }

    const characterId = String(
      req.body.characterId || ""
    ).trim().toUpperCase();

    if (!/^TM\d{3}$/.test(characterId)) {
      return res.status(400).json({
        success: false,
        error: "Character ID must look like TM001."
      });
    }

    const id = randomUUID();

    const job = {
      id,
      characterId,
      status: "processing",
      stage: "Starting",
      progress: 0,
      createdAt: new Date().toISOString(),
      result: null,
      error: null
    };

    jobs.set(id, job);

    runCharacterPipeline(job, req.file);

    res.status(202).json({
      success: true,
      message: "Character generation started.",
      jobId: id,
      characterId
    });
  }
);

app.get("/api/jobs/:id", (req, res) => {
  const job = jobs.get(req.params.id);

  if (!job) {
    return res.status(404).json({
      success: false,
      error: "Job not found. It may have been lost after a server restart."
    });
  }

  res.json({
    success: true,
    job
  });
});

app.use((error, req, res, next) => {
  res.status(400).json({
    success: false,
    error: error.message || "Request failed."
  });
});

app.listen(PORT, () => {
  console.log(`Character Factory running on port ${PORT}`);
});
