import "@fontsource-variable/inter";
import "./styles/app.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HomeApp } from "./views/home/HomeApp";
import { Overlay } from "./views/Overlay";
import { Pill } from "./views/Pill";

const view = new URLSearchParams(location.search).get("view");
document.documentElement.dataset.view = view ?? "";

createRoot(document.getElementById("root")!).render(
  <StrictMode>{view === "overlay" ? <Overlay /> : view === "home" ? <HomeApp /> : <Pill />}</StrictMode>,
);
