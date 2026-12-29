import {createRoot} from "react-dom/client";
import {accounts} from "./accounts";
import {resources} from "./resources";
import {details} from "./details";
import {ModelWorkspace} from "./ModelWorkspace";
import {models} from "./models";
import {debateApi} from "./debateApi";
import {turnApi} from "./turnApi";
import {decisionApi} from "./decisionApi";
import {createTerminalWorkspace} from "./terminalWorkspace";
import {createPullWorkspace} from "./pullWorkspace";
import {createGitWorkspace} from "./gitWorkspace";
import {createReviewWorkspace} from "./reviewWorkspace";
import {createFileWorkspace} from "./fileWorkspace";
import {App} from "./App";
import {networkFeed} from "./networkFeed";
import {history} from "./adapter";

createRoot(document.getElementById("root")!).render(<ModelWorkspace source={models}><App terminalSource={createTerminalWorkspace()} pullSource={createPullWorkspace()} gitSource={createGitWorkspace()} reviewSource={createReviewWorkspace()} fileSource={createFileWorkspace()} debateSource={debateApi} turnSource={turnApi} decisions={decisionApi} feed={networkFeed} accounts={accounts} details={details} resources={resources} history={history} /></ModelWorkspace>);
