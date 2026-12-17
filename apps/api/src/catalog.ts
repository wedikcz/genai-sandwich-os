import type {
  ModelRecord,
  ModelSelectionRecommendation,
  ModelSelectionRequest,
  OpenWeightCatalogItem
} from "@genai-sandwich/contracts";

export const OPEN_WEIGHT_CATALOG: OpenWeightCatalogItem[] = [
  {
    slug: "qwen-2.5-coder-7b-q4",
    name: "Qwen 2.5 Coder 7B Instruct",
    family: "Qwen 2.5",
    version: "2.5-7B-Q4_K_M",
    provider: "Alibaba / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Apache-2.0",
    parameters: "7.6B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 6,
    vramGb: 5,
    sizeGb: 4.7,
    modalities: ["code", "text", "tool-use"],
    recommendedTasks: ["coding", "agentic-tool-use"],
    qualityScore: 86,
    speedScore: 88,
    downloadSource: "https://huggingface.co/Qwen/Qwen2.5-Coder-7B-Instruct-GGUF",
    sha256Prefix: "9a3c41e2f8b0",
    summary: "High-precision open-weight coding & repository refactoring model with 128k context and tool calling."
  },
  {
    slug: "qwen-2.5-72b-q4",
    name: "Qwen 2.5 72B Instruct",
    family: "Qwen 2.5",
    version: "2.5-72B-Q4_K_M",
    provider: "Alibaba / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Qwen-License",
    parameters: "72.7B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 48,
    vramGb: 42,
    sizeGb: 41.2,
    modalities: ["text", "code", "reasoning", "tool-use"],
    recommendedTasks: ["deep-reasoning", "coding", "agentic-tool-use"],
    qualityScore: 95,
    speedScore: 42,
    downloadSource: "https://huggingface.co/Qwen/Qwen2.5-72B-Instruct-GGUF",
    sha256Prefix: "4f71b2d0c3a9",
    summary: "Flagship open-weight reasoning and multi-step orchestration model for workstation / multi-GPU nodes."
  },
  {
    slug: "deepseek-r1-distill-8b-q4",
    name: "DeepSeek R1 Distill Llama 8B",
    family: "DeepSeek R1",
    version: "R1-8B-Q4_K_M",
    provider: "DeepSeek / HuggingFace",
    runtimeType: "open-weight-local",
    license: "MIT",
    parameters: "8.0B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 7,
    vramGb: 5.5,
    sizeGb: 4.9,
    modalities: ["reasoning", "text", "code"],
    recommendedTasks: ["deep-reasoning", "coding"],
    qualityScore: 84,
    speedScore: 82,
    downloadSource: "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Llama-8B-GGUF",
    sha256Prefix: "7e21d9a4c518",
    summary: "Compact chain-of-thought reasoning model distilled from DeepSeek-R1 under permissive MIT license."
  },
  {
    slug: "deepseek-r1-32b-q4",
    name: "DeepSeek R1 Distill Qwen 32B",
    family: "DeepSeek R1",
    version: "R1-32B-Q4_K_M",
    provider: "DeepSeek / HuggingFace",
    runtimeType: "open-weight-local",
    license: "MIT",
    parameters: "32.8B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 24,
    vramGb: 20,
    sizeGb: 19.8,
    modalities: ["reasoning", "code", "text"],
    recommendedTasks: ["deep-reasoning", "coding"],
    qualityScore: 93,
    speedScore: 60,
    downloadSource: "https://huggingface.co/bartowski/DeepSeek-R1-Distill-Qwen-32B-GGUF",
    sha256Prefix: "1c88b5e3a024",
    summary: "Strong math, architecture synthesis, and verification model fitting single 24 GB VRAM workstations."
  },
  {
    slug: "llama-3.2-3b-q4",
    name: "Meta Llama 3.2 3B Instruct",
    family: "Llama 3.2",
    version: "3.2-3B-Q4_K_M",
    provider: "Meta / Ollama",
    runtimeType: "open-weight-local",
    license: "Llama-3.2-Community",
    parameters: "3.2B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 3.5,
    vramGb: 2.5,
    sizeGb: 2.0,
    modalities: ["text", "tool-use"],
    recommendedTasks: ["general-chat", "agentic-tool-use"],
    qualityScore: 76,
    speedScore: 96,
    downloadSource: "https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF",
    sha256Prefix: "2d09a7f1b43e",
    summary: "Ultra-fast edge assistant for low-RAM nodes, triage routing, and rapid structured JSON tool calls."
  },
  {
    slug: "llama-3.3-70b-q4",
    name: "Meta Llama 3.3 70B Instruct",
    family: "Llama 3.3",
    version: "3.3-70B-Q4_K_M",
    provider: "Meta / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Llama-3.3-Community",
    parameters: "70.6B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 46,
    vramGb: 40,
    sizeGb: 40.1,
    modalities: ["text", "code", "tool-use", "reasoning"],
    recommendedTasks: ["general-chat", "agentic-tool-use", "deep-reasoning"],
    qualityScore: 94,
    speedScore: 44,
    downloadSource: "https://huggingface.co/bartowski/Llama-3.3-70B-Instruct-GGUF",
    sha256Prefix: "5a91e8c4d102",
    summary: "Enterprise open-weight generalist with strong instruction following and function calling."
  },
  {
    slug: "gemma-3-4b-it-q4",
    name: "Google Gemma 3 4B IT",
    family: "Gemma 3",
    version: "3-4B-Q4_K_M",
    provider: "Google / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Gemma-Terms",
    parameters: "4.3B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 4.5,
    vramGb: 3.5,
    sizeGb: 3.1,
    modalities: ["text", "vision"],
    recommendedTasks: ["multimodal-vision", "general-chat"],
    qualityScore: 80,
    speedScore: 92,
    downloadSource: "https://huggingface.co/google/gemma-3-4b-it-qat-q4_0-gguf",
    sha256Prefix: "8b12f3a6e770",
    summary: "Lightweight open-weight multimodal vision + text model suitable for laptops and edge runtimes."
  },
  {
    slug: "gemma-3-12b-it-q4",
    name: "Google Gemma 3 12B IT",
    family: "Gemma 3",
    version: "3-12B-Q4_K_M",
    provider: "Google / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Gemma-Terms",
    parameters: "12.2B",
    quantization: "Q4_K_M",
    contextWindow: 131072,
    ramGb: 10,
    vramGb: 8,
    sizeGb: 7.9,
    modalities: ["text", "vision", "reasoning"],
    recommendedTasks: ["multimodal-vision", "general-chat", "deep-reasoning"],
    qualityScore: 89,
    speedScore: 76,
    downloadSource: "https://huggingface.co/google/gemma-3-12b-it-qat-q4_0-gguf",
    sha256Prefix: "3f44c9e1d820",
    summary: "Balanced multimodal vision-language open-weight model with 128k context window."
  },
  {
    slug: "mistral-small-24b-q4",
    name: "Mistral Small 3 24B Instruct",
    family: "Mistral",
    version: "3-24B-Q4_K_M",
    provider: "Mistral AI / HuggingFace",
    runtimeType: "open-weight-local",
    license: "Apache-2.0",
    parameters: "24B",
    quantization: "Q4_K_M",
    contextWindow: 32768,
    ramGb: 18,
    vramGb: 15,
    sizeGb: 14.3,
    modalities: ["text", "code", "tool-use"],
    recommendedTasks: ["agentic-tool-use", "general-chat", "coding"],
    qualityScore: 90,
    speedScore: 72,
    downloadSource: "https://huggingface.co/bartowski/Mistral-Small-24B-Instruct-2501-GGUF",
    sha256Prefix: "6c72a1b9e304",
    summary: "Low-latency Apache-2.0 workhorse tuned for deterministic tool calling and structured agents."
  },
  {
    slug: "phi-4-14b-q4",
    name: "Microsoft Phi-4 14B",
    family: "Phi-4",
    version: "4-14B-Q4_K_M",
    provider: "Microsoft / HuggingFace",
    runtimeType: "open-weight-local",
    license: "MIT",
    parameters: "14.7B",
    quantization: "Q4_K_M",
    contextWindow: 16384,
    ramGb: 11,
    vramGb: 9,
    sizeGb: 8.8,
    modalities: ["reasoning", "code", "text"],
    recommendedTasks: ["coding", "deep-reasoning"],
    qualityScore: 88,
    speedScore: 78,
    downloadSource: "https://huggingface.co/bartowski/phi-4-GGUF",
    sha256Prefix: "a217f8d3c905",
    summary: "Dense 14B MIT-licensed STEM, logic, and code generation specialist."
  },
  {
    slug: "whisper-large-v3-turbo",
    name: "Whisper Large v3 Turbo",
    family: "Whisper",
    version: "v3-turbo",
    provider: "OpenAI / HuggingFace",
    runtimeType: "open-weight-local",
    license: "MIT",
    parameters: "809M",
    quantization: "FP16",
    contextWindow: 4096,
    ramGb: 3,
    vramGb: 2.5,
    sizeGb: 1.6,
    modalities: ["audio"],
    recommendedTasks: ["audio-transcription"],
    qualityScore: 91,
    speedScore: 95,
    downloadSource: "https://huggingface.co/openai/whisper-large-v3-turbo",
    sha256Prefix: "d910e4c8b211",
    summary: "Fast multilingual speech recognition and audio transcription weights."
  },
  {
    slug: "bge-m3-embed",
    name: "BAAI BGE-M3 Embeddings",
    family: "BGE",
    version: "M3-FP16",
    provider: "BAAI / HuggingFace",
    runtimeType: "open-weight-local",
    license: "MIT",
    parameters: "568M",
    quantization: "FP16",
    contextWindow: 8192,
    ramGb: 2,
    vramGb: 1.5,
    sizeGb: 1.1,
    modalities: ["embeddings"],
    recommendedTasks: ["embeddings"],
    qualityScore: 89,
    speedScore: 97,
    downloadSource: "https://huggingface.co/BAAI/bge-m3",
    sha256Prefix: "e540b1d7f902",
    summary: "Dense + sparse + multi-vector retrieval embeddings for 100+ languages."
  },
  {
    slug: "gemini-4-hydrogen",
    name: "Gemini 4 Hydrogen",
    family: "Gemini 4",
    version: "4-hydrogen",
    provider: "Google Gemini API",
    runtimeType: "gemini-adapter",
    license: "Google-API-Terms",
    parameters: "Managed",
    quantization: "API",
    contextWindow: 1048576,
    ramGb: 0,
    vramGb: 0,
    sizeGb: 0,
    modalities: ["text", "code", "vision", "audio", "reasoning", "tool-use"],
    recommendedTasks: ["general-chat", "coding", "agentic-tool-use", "multimodal-vision", "deep-reasoning"],
    qualityScore: 96,
    speedScore: 94,
    downloadSource: "https://ai.google.dev/gemini-api/docs/models",
    sha256Prefix: "gemini-interactions-v1",
    summary: "Managed Gemini Interactions API adapter with multimodal reasoning, grounding, and zero local VRAM footprint."
  },
  {
    slug: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash Lite",
    family: "Gemini 3.5",
    version: "3.5-flash-lite",
    provider: "Google Gemini API",
    runtimeType: "gemini-adapter",
    license: "Google-API-Terms",
    parameters: "Managed",
    quantization: "API",
    contextWindow: 1048576,
    ramGb: 0,
    vramGb: 0,
    sizeGb: 0,
    modalities: ["text", "code", "tool-use"],
    recommendedTasks: ["general-chat", "agentic-tool-use"],
    qualityScore: 85,
    speedScore: 99,
    downloadSource: "https://ai.google.dev/gemini-api/docs/models",
    sha256Prefix: "gemini-lite-v1",
    summary: "Ultra-low-latency Gemini adapter ideal for high-throughput routing and triage."
  },
  {
    slug: "gemini-embedding-2",
    name: "Gemini Embedding 2",
    family: "Gemini Embedding",
    version: "embedding-2",
    provider: "Google Gemini API",
    runtimeType: "gemini-adapter",
    license: "Google-API-Terms",
    parameters: "Managed",
    quantization: "API",
    contextWindow: 8192,
    ramGb: 0,
    vramGb: 0,
    sizeGb: 0,
    modalities: ["embeddings"],
    recommendedTasks: ["embeddings"],
    qualityScore: 94,
    speedScore: 95,
    downloadSource: "https://ai.google.dev/gemini-api/docs/embeddings",
    sha256Prefix: "gemini-embed-v2",
    summary: "Multimodal semantic embedding adapter via @google/genai embedContent."
  }
];

export function recommendModels(
  request: ModelSelectionRequest,
  installedModels: ModelRecord[]
): ModelSelectionRecommendation[] {
  const installedBySlug = new Map<string, ModelRecord>();
  for (const model of installedModels) {
    if (model.slug) installedBySlug.set(model.slug, model);
  }

  const recommendations: ModelSelectionRecommendation[] = [];

  for (const item of OPEN_WEIGHT_CATALOG) {
    const isCloudAdapter = item.runtimeType !== "open-weight-local";
    if (request.preferOffline && isCloudAdapter) {
      continue;
    }

    const requiredModalities = request.requiredModalities ?? [];
    const modalityMatchCount = requiredModalities.filter((m) => item.modalities.includes(m)).length;
    if (requiredModalities.length > 0 && modalityMatchCount === 0) {
      continue;
    }

    const fitsRam = item.ramGb <= request.availableRamGb;
    const fitsVram = request.availableVramGb <= 0 ? item.ramGb <= request.availableRamGb : item.vramGb <= request.availableVramGb || fitsRam;

    if (!isCloudAdapter && !fitsRam && !fitsVram) {
      continue;
    }

    const taskExact = item.recommendedTasks.includes(request.taskType);
    let score = 0;

    if (taskExact) score += 45;
    score += modalityMatchCount * 12;

    if (request.priority === "quality") {
      score += item.qualityScore * 0.55 + item.speedScore * 0.15;
    } else if (request.priority === "speed") {
      score += item.speedScore * 0.55 + item.qualityScore * 0.15;
    } else {
      score += item.qualityScore * 0.35 + item.speedScore * 0.35;
    }

    const installed = installedBySlug.get(item.slug) ?? null;
    if (installed?.status === "RUNNING") score += 15;
    else if (installed?.status === "AVAILABLE") score += 8;

    let fitStatus: ModelSelectionRecommendation["fitStatus"] = "COMPATIBLE";
    if (isCloudAdapter) {
      fitStatus = "CLOUD_FALLBACK";
    } else if (item.vramGb <= request.availableVramGb && taskExact) {
      fitStatus = "OPTIMAL";
    } else if (fitsRam && taskExact) {
      fitStatus = "OPTIMAL";
    }

    const reasons: string[] = [];
    reasons.push(taskExact ? `Matched for ${request.taskType}` : `Generalist fit for ${request.taskType}`);
    if (isCloudAdapter) {
      reasons.push("0 GB local VRAM (managed Gemini adapter)");
    } else if (request.availableVramGb >= item.vramGb && item.vramGb > 0) {
      reasons.push(`Fits GPU VRAM (${item.vramGb} GB / ${request.availableVramGb} GB)`);
    } else {
      reasons.push(`Fits system RAM (${item.ramGb} GB / ${request.availableRamGb} GB)`);
    }
    if (installed) {
      reasons.push(`Installed locally (${installed.status})`);
    }

    recommendations.push({
      slug: item.slug,
      name: item.name,
      provider: item.provider,
      runtimeType: item.runtimeType,
      fitStatus,
      score: Math.round(score * 10) / 10,
      ramGb: item.ramGb,
      vramGb: item.vramGb,
      installedModelId: installed?.id ?? null,
      installedStatus: installed?.status ?? null,
      reason: reasons.join(" · "),
      catalogItem: item
    });
  }

  return recommendations.sort((a, b) => b.score - a.score);
}
