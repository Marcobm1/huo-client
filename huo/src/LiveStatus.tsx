import {RefreshCw} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {ConnectionStatusDot,connectionPhaseDotClassName} from "./source/ConnectionStatusDot";
import type {Phase} from "./live";
import type {useTranscript} from "./useLive";
import {RichOutput} from "./RichOutput";

export function LiveDot({phase}:{phase:Phase}) {
  const t=useLabels();
  const label=phase==="connected" ? t.liveConnected : phase==="connecting" ? t.liveConnecting : t.liveDown;
  return <span data-workspace-live={phase} title={label} role="img" aria-label={label}>
    <ConnectionStatusDot dotClassName={connectionPhaseDotClassName(phase)}/>
  </span>;
}

export function TurnFooter({view,stale,retry,interrupted}:Pick<ReturnType<typeof useTranscript>,
    "view"|"stale"|"retry"|"interrupted">) {
  const t=useLabels();
  const {preview,phase,peer,syncing}=view;
  const label=stale ? t.liveStale : interrupted ? t.liveInterrupted : peer ? t.liveWaiting :
    syncing ? t.liveSync : phase==="reconnecting" ? t.liveDown : phase==="connecting" ? t.liveConnecting : t.liveReceiving;
  return <div data-live-turn={phase}>
    {preview && <div className="live-preview" dir="auto">
      <RichOutput message={preview} match={preview.text.length>16384 ? <>{preview.text}</> : undefined}/>
    </div>}
    <div role="status" className="live-state">
      <ConnectionStatusDot dotClassName={connectionPhaseDotClassName(stale || interrupted ? "error":phase)}/>
      <span>{label}</span>
      {stale && <Button variant="ghost" size="sm" onClick={retry}><RefreshCw/>{t.retry}</Button>}
    </div>
  </div>;
}
