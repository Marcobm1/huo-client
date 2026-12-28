import {checkScope, type AccountAgent, type AccountResult, type AccountSource, type Target} from "./accounts.ts";

// The offline file mirrors the six disposable server records without making requests.
const sessions:Record<AccountAgent,Record<Target,AccountResult>> = {
  codex: {
    pc:{state:"ready", quota:{remaining:72, resetMinutes:130}},
    sandbox:{state:"ready"},
  },
  "claude-code": {
    pc:{state:"ready", quota:{remaining:5, resetMinutes:35}},
    sandbox:{state:"signed-out"},
  },
  gemini: {
    pc:{state:"unknown"},
    sandbox:{state:"unavailable"},
  },
};

export const sampleAccounts:AccountSource = {
  async read(agent, target, signal) {
    signal.throwIfAborted();
    checkScope(agent, target);
    return structuredClone(sessions[agent][target]);
  },
};
