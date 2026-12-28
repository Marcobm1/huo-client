import {createRoot} from "react-dom/client";
import {accounts} from "./accounts";
import {resources} from "./resources";
import {details} from "./details";
import {ModelWorkspace} from "./ModelWorkspace";
import {models} from "./models";
import {App} from "./App";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<ModelWorkspace source={models}><App accounts={accounts} details={details} resources={resources} history={history} /></ModelWorkspace>);
