import {createRoot} from "react-dom/client";
import {accounts} from "./accounts";
import {resources} from "./resources";
import {details} from "./details";
import {ModelWorkspace} from "./ModelWorkspace";
import {models} from "./models";
import {decisionApi} from "./decisionApi";
import {App} from "./App";
import {networkFeed} from "./networkFeed";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<ModelWorkspace source={models}><App decisions={decisionApi} feed={networkFeed} accounts={accounts} details={details} resources={resources} history={history} /></ModelWorkspace>);
