
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { getProviders, getProvider } from "./providers.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/", (req, res) => {
  res.json({
    name: "THE MAINLAND Character Factory",
    version: "3.0.0",
    status: "online",
    engine: "multi-provider"
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    backend: "online",
    engine: "multi-provider"
  });
});

app.get("/api/providers", (req, res) => {
  res.json({
    success: true,
    providers: getProviders()
  });
});

app.get("/api/providers/:id", (req, res) => {
  const provider = getProvider(req.params.id);

  if (!provider) {
    return res.status(404).json({
      success: false,
      error: "Provider not found."
    });
  }

  res.json({ success: true, provider });
});

app.get("/api/characters/system", (req, res) => {
  res.json({
    success: true,
    characterLimit: 40,
    supportedIds: "TM001-TM040",
    outputFormats: ["GLB", "FBX"],
    sharedAnimationLibrary: [
      "idle",
      "walk",
      "run",
      "jump",
      "sit",
      "stand",
      "crouch",
      "aim",
      "shoot",
      "reload"
    ]
  });
});

app.listen(PORT, () => {
  console.log(
    `THE MAINLAND Multi-Provider Engine running on ${PORT}`
  );
});
