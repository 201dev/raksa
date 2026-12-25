import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router";
import { ConvexProvider, ConvexReactClient } from "convex/react";
import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import Order from "./Order";

const url = import.meta.env.VITE_CONVEX_URL;
const app = (
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Order />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>
);
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {url ? (
      <ConvexProvider client={new ConvexReactClient(url)}>{app}</ConvexProvider>
    ) : (
      app
    )}
  </StrictMode>,
);
