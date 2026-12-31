
const providers = [
  {
    id: "tripo",
    name: "Tripo AI",
    type: "api",
    enabled: false,
    costMode: "paid",
    generation: true,
    rigging: true,
    animation: true,
    formats: ["GLB", "FBX"],
    keyName: "TRIPO_API_KEY"
  },
  {
    id: "meshy",
    name: "Meshy",
    type: "api",
    enabled: false,
    costMode: "verify",
    generation: true,
    rigging: true,
    animation: true,
    formats: ["GLB", "FBX"],
    keyName: "MESHY_API_KEY"
  },
  {
    id: "hunyuan",
    name: "Hunyuan3D",
    type: "api",
    enabled: false,
    costMode: "verify",
    generation: true,
    rigging: false,
    animation: false,
    formats: ["GLB", "OBJ"],
    keyName: "HUNYUAN_API_KEY"
  },
  {
    id: "triposg",
    name: "TripoSG Demo",
    type: "website",
    enabled: true,
    costMode: "free-demo",
    generation: true,
    rigging: false,
    animation: false,
    formats: ["GLB"],
    website: "https://huggingface.co/spaces"
  },
  {
    id: "manual",
    name: "External Model Import",
    type: "import",
    enabled: true,
    costMode: "free",
    generation: false,
    rigging: false,
    animation: false,
    formats: ["GLB", "FBX"]
  }
];

export function getProviders() {
  return providers.map(provider => ({
    ...provider,
    connected: provider.type === "import" ||
      provider.type === "website" ||
      Boolean(process.env[provider.keyName]),
    status: provider.type === "import"
      ? "ready"
      : provider.type === "website"
      ? "external-demo"
      : process.env[provider.keyName]
      ? "key-configured"
      : "not-connected"
  }));
}

export function getProvider(id) {
  return getProviders().find(provider => provider.id === id);
}
