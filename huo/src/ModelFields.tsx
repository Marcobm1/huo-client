import {useLabels} from "./controlsContext";
import {useModels,type Purpose} from "./ModelWorkspace";
import {ModelPicker} from "./ModelPicker";

export function ModelFields({view}:{view:"townhall"|"recurring"|"tasks"|"settings"}) {
  const t=useLabels();
  const {defaults,choose}=useModels();
  const labels={newChat:t.newChatModel,tasks:t.taskModel,recurring:t.scheduleModel,
    first:t.speakerOne,second:t.speakerTwo,moderator:t.moderator};
  function field(key:Purpose) {
    return <div key={key} data-pref={key} className="model-setting">
      <span>{labels[key]}</span>
      <ModelPicker label={labels[key]} value={defaults[key]} onChange={choice=>choose(key,choice)}/>
    </div>;
  }
  return <section className="model-settings" aria-label={t.modelScope}>
    {view==="settings" && field("newChat")}
    {(view==="settings" || view==="tasks") && field("tasks")}
    {(view==="settings" || view==="recurring") && field("recurring")}
    {(view==="settings" || view==="townhall") && <>
      <h2>{t.debateModels}</h2>
      {field("first")}{field("second")}{field("moderator")}
    </>}
    <p>{t.modelTabOnly}</p>
  </section>;
}
