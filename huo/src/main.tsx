import {createRoot} from "react-dom/client";
import {resources} from "./resources";
import {details} from "./details";
import {ModelWorkspace} from "./ModelWorkspace";
import {models} from "./models";
import {App} from "./App";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<ModelWorkspace source={models}><App details={details} resources={resources} history={history} /></ModelWorkspace>);
