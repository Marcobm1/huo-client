import type {Resources} from "./resources";

// Keep the offline entry independent of the loopback transport.
export const sampleResources: Resources = {
  async list(signal) {
    signal.throwIfAborted();
    return {
      tasks:[
        {id:"pilot-review", project:"Atlas", title:"Align the workspace", status:"done", threadId:"pilot-a",
          summary:"Aligned the conversation and draft area with the project header."},
        {id:"pilot-notes", project:"Atlas", title:"Prepare release notes", status:"queued", threadId:"pilot-b",
          summary:"Describe the new shortcuts and saved reading position."},
      ],
      files:[
        {id:"pilot-guide", project:"Atlas", path:"docs/navigation.md",
          excerpt:"# Navigation\n\nUse the project list to open a conversation. Go back to return to the same project."},
        {id:"pilot-keys", project:"Atlas", path:"src/shortcuts.ts",
          excerpt:'export const shortcuts = {\n  search: "Ctrl+K",\n  focus: "F6",\n} as const;'},
      ],
    };
  },
};
