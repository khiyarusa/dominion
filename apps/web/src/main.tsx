import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/vazirmatn/wght.css";
import "./styles.css";
import { App } from "./App";
import { applyTheme, initialTheme } from "./theme";

applyTheme(initialTheme());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
