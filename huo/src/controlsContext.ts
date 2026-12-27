import {createContext, use} from "react";
import catalogue from "./catalogue.json";

export const LabelsContext = createContext(catalogue.en);
export const useLabels = () => use(LabelsContext);

// This web entry has no native host or titlebar bridge.
export const useNativeTitlebarHeight = () => 0;
