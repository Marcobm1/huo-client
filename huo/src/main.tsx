import {createRoot} from "react-dom/client";
import {resources} from "./resources";
import {details} from "./details";
import {App} from "./App";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<App details={details} resources={resources} history={history} />);
