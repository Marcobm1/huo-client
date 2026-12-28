import {createContext,use,useEffect,useState,useSyncExternalStore,type ReactNode} from "react";
import {ArrowLeft,Box,Check,Copy,Monitor,Plug,RefreshCw,ShieldCheck} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Hint} from "./Controls";
import {Button} from "./source/button";
import {ProviderPanel} from "./source/ProviderSettingsPanel";
import {ProviderInstanceRow} from "./source/ProviderInstanceRow";
import {ManualCommand,ProviderHeading} from "./source/ProviderInstanceDetail";
import {SettingsSection} from "./source/settingsLayout";
import {SignInStatus} from "./source/ProviderAuthenticationSection";
import {CheckProgress} from "./source/ProviderSetupSection";
import {WindowBar} from "./source/UsageLimits";
import {accountAgents,type AccountAgent,type AccountSource,type Target} from "./accounts";
import {AccountScan,busy,targets,type Pair,type Session} from "./accountScan";
import type {Place} from "./routes";

const names={codex:"Codex","claude-code":"Claude Code",gemini:"Gemini"};
const services={codex:"ChatGPT","claude-code":"Anthropic",gemini:"Google"};
const login={codex:"codex login","claude-code":"claude auth login",gemini:"agy login"};
type Origin={place:Place;agent:AccountAgent};
type AccountsContext={
  scan:AccountScan;origin?:Origin;open:(agent?:string)=>void;leave:()=>void;
};
const Context=createContext<AccountsContext|null>(null);
function useAccounts() {
  const state=use(Context);
  if (!state) throw new Error("Missing account workspace");
  return state;
}
export function AccountWorkspace({children,source,place,go,back}:{
  children:ReactNode;source:AccountSource;place:Place;go:(place:Place)=>void;back?:()=>void;
}) {
  const [scan]=useState(()=>new AccountScan(source));
  const [origin,remember]=useState<Origin>();
  useEffect(()=>{
    if (place.view!=="settings" || place.id!=="accounts") remember(undefined);
  },[place]);
  function open(provider?:string) {
    const agent=accountAgents.find(id=>id===provider)??"codex";
    remember({place,agent});
    // Only the explicit Connect accounts action runs a batch on entry.
    scan.check();
    go({view:"settings",id:"accounts"});
  }
  function leave() {
    if (back) back();
    else if (origin) go(origin.place);
  }
  return <Context value={{scan,origin,open,leave}}>{children}</Context>;
}

export function AccountLink({compact,agent,disabled}:{compact?:boolean;agent?:string;disabled?:boolean}) {
  const t=useLabels();
  const {open}=useAccounts();
  const button=<Button variant="ghost" size={compact?"icon":"sm"} className={compact?"account-icon":"account-link"}
    aria-label={t.connectAccounts} disabled={disabled} onClick={()=>open(agent)}>
    <Plug/>{!compact && <span>{t.connectAccounts}</span>}
  </Button>;
  return compact && !disabled ? <Hint label={t.connectAccounts}>{button}</Hint> : button;
}

function useSessionLabels() {
  const t=useLabels();
  return {idle:t.accountNone,checking:t.accountWait,ready:t.signedIn,"signed-out":t.signedOut,
    off:t.agentOff,unknown:t.notVerified,missing:t.programMissing,unavailable:t.targetUnavailable,error:t.accountFailed};
}
function tone(pair:Pair) {
  if (busy(pair)) return "muted";
  if (targets.some(key=>pair[key].state==="error")) return "danger";
  if (targets.every(key=>pair[key].state==="ready")) return "success";
  return targets.every(key=>pair[key].state==="idle") ? "muted" : "warning";
}

function ProviderRow({agent,pair,active,select}:{
  agent:AccountAgent;pair:Pair;active:boolean;select:()=>void;
}) {
  const t=useLabels();
  const labels=useSessionLabels();
  const {scan}=useAccounts();
  const checking=busy(pair);
  const retry=t.checkAccount.replace("{agent}",names[agent]);
  const quota=pair.pc.quota;
  return <div data-account={agent} className="account-row">
    <ProviderInstanceRow name={names[agent]} enabled={pair.pc.state!=="off"} tone={tone(pair)}
      selected={active} agent={agent} onSelect={select} quota={quota && quota.remaining+"%"}>
      <span className="account-summary">
        {targets.map(target=><span key={target} data-target={target} data-state={pair[target].state}>
          {target==="pc" ? <Monitor/> : <Box/>}
          <span className="sr-only">{target==="pc" ? t.accountPC : t.accountContainer} · </span>
          <span>{labels[pair[target].state]}</span>
        </span>)}
      </span>
    </ProviderInstanceRow>
    <Button size="icon-sm" variant="ghost-muted" disabled={checking} aria-busy={checking}
      aria-label={retry} title={retry} onClick={()=>{select();scan.check(agent);}}>
      <RefreshCw className={checking?"motion-safe:animate-spin":""}/>
    </Button>
  </div>;
}

function Command({command}:{command:string}) {
  const t=useLabels();
  const [copied,result]=useState<"ok"|"failed">();
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      result("ok");
    } catch { result("failed"); }
  }
  return <>
    <p>{t.accountTerminal}</p>
    <ManualCommand command={command}>
      <Button size="icon-xs" variant="ghost-muted" aria-label={t.accountCopy} title={t.accountCopy} onClick={copy}>
        {copied==="ok" ? <Check/> : <Copy/>}
      </Button>
    </ManualCommand>
    {copied && <span role="status">{copied==="ok" ? t.accountCopied : t.copyError}</span>}
  </>;
}

function TargetStatus({agent,target,session}:{agent:AccountAgent;target:Target;session:Session}) {
  const t=useLabels();
  const labels=useSessionLabels();
  const how:Partial<Record<Session["state"],string>>={missing:t.accountMissing,off:t.accountOff,unknown:t.accountRetry,
    error:t.accountRetry,unavailable:target==="sandbox" ? t.accountUnavailable : t.accountRetry};
  const {state}=session;
  return <div className="session" data-session={state}>
    <div className="session-label">
      <strong>{target==="pc" ? <><Monitor/>{t.accountPC}</> : <><Box/>{t.accountContainer}</>}</strong>
      <SignInStatus busy={state==="checking"}>{labels[state]}</SignInStatus>
    </div>
    {state==="signed-out" && <Command command={target==="pc" ? login[agent] : "baton sandbox-login "+agent}/>}
    {state==="ready" && target==="pc" && <p>{t.accountReadyNote}</p>}
    {how[state] && <p>{how[state]}</p>}
  </div>;
}

function Quota({session}:{session:Session}) {
  const t=useLabels();
  const {quota,state}=session;
  if (!quota) return <div className="session-label"><strong>{t.accountQuota}</strong>
    <span>{state==="idle" ? t.accountNone : state==="checking" ? t.accountWait : t.noAccountQuota}</span></div>;
  const {remaining,resetMinutes}=quota;
  const time=(resetMinutes>=60?t.accountTime:t.accountMinutes)
    .replace("{hours}",String(Math.floor(resetMinutes/60))).replace("{minutes}",String(resetMinutes%60));
  const percent=t.accountLeft.replace("{value}",String(remaining));
  const reset=t.accountReset.replace("{time}",time);
  return <div className="account-quota">
    <div className="session-label"><strong>{t.accountQuota}</strong><span>{percent}</span></div>
    <WindowBar displayed={remaining} color={remaining<=10 ? "var(--warning-foreground)" : "var(--primary)"}
      summary={percent+" · "+reset}/>
    <p>{reset}</p>
  </div>;
}

export function Accounts() {
  const t=useLabels();
  const {scan,origin,leave}=useAccounts();
  const rows=useSyncExternalStore(scan.subscribe,scan.read);
  const [selected,select]=useState<AccountAgent>(origin?.agent??"codex");
  useEffect(()=>()=>scan.cancel(),[scan]);
  const sessions=accountAgents.flatMap(agent=>targets.map(target=>rows[agent][target]));
  const waiting=sessions.filter(session=>session.state==="checking").length;
  const checking=waiting>0;
  const current=rows[selected];
  const returnLabel=origin?.place.view==="chat"?t.accountBack:t.accountsReturn;
  const actions=<div className="account-actions">
    {origin && <Button variant="ghost" size="sm" onClick={leave} aria-label={returnLabel}
      title={returnLabel} className="account-back" autoFocus>
      <ArrowLeft/><span>{returnLabel}</span></Button>}
    <Button size="sm" variant="outline" aria-busy={checking} disabled={checking} onClick={()=>scan.check()}>
      <RefreshCw className={checking?"motion-safe:animate-spin":""}/>{t.checkAccounts}
    </Button>
  </div>;
  return <div className="@container/providers account-page">
    <SettingsSection title={t.accountsTitle} variant="plain" headerAction={actions} description={t.accountsNote}>
      {checking && <CheckProgress label={t.accountProgress} percent={scan.progress()}/>}
      <ProviderPanel label={t.providers} rows={accountAgents.map(agent=>
        <ProviderRow key={agent} agent={agent} pair={rows[agent]} active={agent===selected} select={()=>select(agent)}/>)}>
        <ProviderHeading agent={selected} name={names[selected]} subtitle={services[selected]}>
          <span className="confirm-scope"><ShieldCheck/>{t.confirmContainer}</span>
        </ProviderHeading>
        <div className="account-detail" key={selected}>
          {targets.map(target=><TargetStatus key={target} agent={selected} target={target} session={current[target]}/>)}
          <Quota session={current.pc}/>
        </div>
        <p className="account-safety">{t.accountSafety}</p>
      </ProviderPanel>
    </SettingsSection>
  </div>;
}
