import {isProvider, localModels, readModels, type Model, type ModelSource, type Provider} from "./models.ts";

// Mirror the disposable server's composer choices without a network transport.
const standard = ["low", "medium", "high"];
const catalogues = {
  codex: {
    groups:[{provider:"fav", models:["Astra"]}, {provider:"codex", models:["Astra-mini", "Astra-preview"]}],
    labels:{Astra:"Astra", "Astra-mini":"Astra Mini", "Astra-preview":"Astra Preview"},
    efforts:{Astra:[...standard, "xhigh"], "Astra-mini":[], "Astra-preview":[]},
    fast:["Astra"], fav:["Astra"], disabled:["Astra-preview"],
  },
  "claude-code": {
    groups:[{provider:"claude-code", models:["Opus", "Sonnet"]}],
    labels:{Opus:"Opus", Sonnet:"Sonnet"}, efforts:{Opus:[...standard, "max"], Sonnet:standard},
    fast:["Opus"], fav:[],
  },
  gemini: {
    groups:[{provider:"gemini", models:["Neon", "Flash"]}],
    labels:{Neon:"Neon", Flash:"Flash"}, efforts:{Neon:standard, Flash:[]},
    fast:[], fav:[],
  },
  opencode: {
    groups:[{provider:"ollama", models:["ollama/local"]}, {provider:"opencode-go", models:["opencode-go/orbit"]}],
    labels:{"ollama/local":"Local", "opencode-go/orbit":"Orbit"}, efforts:null,
    fast:[], fav:[],
  },
};

export function sampleCatalogue(provider:Provider):Model[] {
  if (!isProvider(provider)) throw new Error("Invalid model provider");
  if (provider === "local") return localModels();
  return readModels(provider, {...catalogues[provider], profile:{agent:provider}});
}

export const sampleModels:ModelSource = {
  async list(provider, signal) {
    signal.throwIfAborted();
    return sampleCatalogue(provider);
  },
};
