import React from "react";
import ReactDOM from "react-dom/client";
import "@branchcut/player/styles.css";
import "./styles.css";
import { StandaloneApp } from "./App.js";

const rootEl = document.getElementById("root");
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <StandaloneApp />
    </React.StrictMode>
  );
}
