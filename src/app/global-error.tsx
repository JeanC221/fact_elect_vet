"use client";

import { useEffect } from "react";
import { OctagonAlert } from "lucide-react";

// Página de último recurso: reemplaza al layout raíz, así que no carga globals.css.
// Los estilos van en línea con los mismos valores de los tokens (tailwind.config.ts).
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error("Unhandled root layout error:", error);
  }, [error]);

  return (
    <html lang="es-CO">
      <body
        style={{
          margin: 0,
          height: "100vh",
          width: "100vw",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#F4F6F8",
          fontFamily:
            "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
          padding: 16,
        }}
      >
        <section
          style={{
            width: "100%",
            maxWidth: 440,
            borderRadius: 6,
            border: "1px solid #E2E8F0",
            backgroundColor: "#FFFFFF",
            padding: 24,
            boxShadow: "0 1px 2px rgba(0,0,0,0.05)",
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <div
              style={{
                display: "flex",
                height: 40,
                width: 40,
                flexShrink: 0,
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 6,
                border: "1px solid #F5C2C7",
                backgroundColor: "#F8D7DA",
              }}
            >
              <OctagonAlert size={20} color="#B42318" aria-hidden />
            </div>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: "#1A202C" }}>
              Esta pantalla no cargó
            </h1>
          </div>
          <p style={{ margin: 0, fontSize: 14, color: "#1A202C", lineHeight: 1.5 }}>
            La aplicación no pudo cargar. Las facturas emitidas y el historial están a salvo.
          </p>
          <p style={{ margin: 0, fontSize: 13, color: "#5A6A85", lineHeight: 1.5 }}>
            Si estaba emitiendo una factura, no la emita otra vez: revise primero la cola o el
            historial.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 4,
              height: 40,
              width: "100%",
              borderRadius: 6,
              border: "none",
              backgroundColor: "#0052CC",
              color: "#FFFFFF",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Recargar
          </button>
          {error.digest && (
            <div
              style={{
                borderRadius: 6,
                backgroundColor: "#F4F6F8",
                padding: "8px 12px",
                fontSize: 12,
              }}
            >
              <span style={{ color: "#5A6A85" }}>Código para soporte:</span>{" "}
              <span
                style={{
                  fontFamily: "monospace",
                  fontWeight: 600,
                  color: "#1A202C",
                  userSelect: "all",
                }}
              >
                {error.digest}
              </span>
            </div>
          )}
        </section>
      </body>
    </html>
  );
}
