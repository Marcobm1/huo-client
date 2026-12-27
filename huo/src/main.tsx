import {createRoot} from "react-dom/client";
import {resources} from "./resources";
import {App} from "./App";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<App resources={resources} history={history} />);
