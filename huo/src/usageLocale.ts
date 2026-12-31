import {useLabels} from "./controlsContext";
import catalogue from "./catalogue.json";

export function useUsageLocale(){
  return useLabels()===catalogue.es?"es-ES":"en-US";
}
