import {createContext, use} from "react";
import catalogue from "./catalogue.json";

export const LabelsContext = createContext(catalogue.en);
export const useLabels = () => use(LabelsContext);

export {useNativeTitlebarHeight} from "./source/windowControlsOverlay";
