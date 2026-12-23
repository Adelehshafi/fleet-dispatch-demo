import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { T } from "../../core/lang.ts";
import { App } from "./app.tsx";
import { createEngine, EngineContext } from "./engine.ts";
import "./styles.css";

// Labels on the map are drawn with the page's own font, so it has to be there first.
const [engine] = await Promise.all([createEngine(), document.fonts.load("500 14px Vazirmatn", T("Tehran", "تهران"))]);
engine.start();
performance.mark("city-ready");

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <EngineContext value={engine}>
      <App />
    </EngineContext>
  </StrictMode>,
);
