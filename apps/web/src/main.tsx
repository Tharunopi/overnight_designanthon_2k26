import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter } from "react-router-dom";
import App from "./App";
import "./index.css";

const useHashRouter =
  (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_USE_HASH_ROUTER === "true";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {useHashRouter ? (
      <HashRouter>
        <App />
      </HashRouter>
    ) : (
      <BrowserRouter>
        <App />
      </BrowserRouter>
    )}
  </React.StrictMode>
);
