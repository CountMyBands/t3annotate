/// <reference types="vite/client" />
import type { T3AnnotateBridge } from "../../preload/index";

declare global {
  interface Window {
    t3annotate: T3AnnotateBridge;
  }
}
declare module "*.svg" { const url: string; export default url; }
