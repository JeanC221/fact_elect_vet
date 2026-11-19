import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EditLockNotice, editLockMessage } from "@/components/EditLockNotice";
import { queueStateDetail, queueStatusView } from "@/components/QueueStateBadge";
import type { EditLockHolder } from "@/hooks/editLockController";
import type { QueueStateWire } from "@/mappers/queueStateWire";
import { GLOSARIO, pendientesDeRevision, PANTALLAS, terminosVisibles } from "@/content/ayuda";

// Plan PC · PC7 — «Usted» when the other workstation is the caller's own person (PC6's `sameUser`).
const SINCE = "2026-10-05T15:30:00.000Z"; // 10:30 Bogotá
const holder = (extra: Partial<EditLockHolder> = {}): EditLockHolder => ({ role: "employee", name: "Andrea", since: SINCE, until: SINCE, ...extra });

const editing = (sameUser?: boolean): QueueStateWire =>
  ({
    state: "EN_EDICION",
    reason: "editing_elsewhere",
    message: "Abierta en otro puesto (Empleado)",
    since: SINCE,
    editing: { mine: false, role: "employee", until: SINCE, name: "Andrea", ...(sameUser === undefined ? {} : { sameUser }) },
  }) as unknown as QueueStateWire;

const emitting = (attemptSameUser?: boolean, reason: "emitting" | "annulling" = "emitting"): QueueStateWire =>
  ({
    state: "EN_PROCESO",
    reason,
    message: "x",
    since: SINCE,
    attemptName: "Andrea",
    ...(attemptSameUser === undefined ? {} : { attemptSameUser }),
  }) as unknown as QueueStateWire;

describe("PC7 — drawer notice (EditLockNotice)", () => {
  it("sameUser true: «Usted la tiene abierta en otro puesto desde HH:MM»", () => {
    expect(editLockMessage("other", holder({ sameUser: true }))?.title).toBe("Usted la tiene abierta en otro puesto desde 10:30");
    expect(editLockMessage("lost", holder({ sameUser: true }))?.title).toBe("Usted la tomó en otro puesto desde 10:30");
  });
  it("sameUser false or absent: the text of today, with the name", () => {
    expect(editLockMessage("other", holder({ sameUser: false }))?.title).toBe("Andrea tiene abierta esta consulta desde 10:30");
    expect(editLockMessage("other", holder())?.title).toBe("Andrea tiene abierta esta consulta desde 10:30");
    expect(editLockMessage("lost", holder())?.title).toBe("Andrea tomó esta consulta desde 10:30");
  });
  it("renders it, and never shows the name of the caller as a third person", () => {
    const html = renderToStaticMarkup(
      createElement(EditLockNotice, { status: "other", holder: holder({ sameUser: true }), onClose: () => {}, onTakeover: () => {}, onDismiss: () => {} }),
    );
    expect(html).toContain("Usted la tiene abierta en otro puesto desde 10:30");
    expect(html).not.toContain("Andrea");
    expect(html).toContain("La facturo yo");
  });
});

describe("PC7 — queue row, editing (EN_EDICION)", () => {
  it("sameUser true: label and detail say «Usted … otro puesto»", () => {
    expect(queueStatusView(editing(true))).toMatchObject({ label: "Usted la tiene abierta en otro puesto", note: "desde las 10:30 · puede abrirla igual" });
    expect(queueStateDetail(editing(true))).toBe("Usted la tiene abierta en otro puesto desde 10:30");
  });
  it("sameUser false or absent: as today", () => {
    for (const s of [false, undefined]) {
      expect(queueStatusView(editing(s)).label).toBe("La está revisando Andrea");
      expect(queueStateDetail(editing(s))).toBe("En edición por Andrea desde 10:30");
    }
  });
});

describe("PC7 — queue row, in progress (EN_PROCESO)", () => {
  it("attemptSameUser true: «usted», never «otro puesto» (the claim does not store the workstation)", () => {
    const v = queueStatusView(emitting(true));
    expect(v.label).toBe("Emitiendo · usted");
    expect(v.label + (v.note ?? "")).not.toMatch(/otro puesto/);
    expect(queueStateDetail(emitting(true))).toBe("Emitiendo · usted · desde 10:30");
    expect(queueStatusView(emitting(true, "annulling")).label).toBe("Anulando · usted");
    expect(queueStateDetail(emitting(true, "annulling"))).toBe("Anulando · usted · desde 10:30");
  });
  it("attemptSameUser false or absent: the name, as today", () => {
    for (const s of [false, undefined]) {
      expect(queueStatusView(emitting(s)).label).toBe("Emitiendo · Andrea");
      expect(queueStateDetail(emitting(s))).toBe("Emitiendo · Andrea · desde 10:30");
    }
  });
  it("the badge's state and tone do not depend on sameUser", () => {
    expect(queueStatusView(emitting(true))).toMatchObject({ tone: "info", icon: "loader", spin: true });
    expect(queueStatusView(editing(true))).toMatchObject({ tone: "warn", icon: "pencil" });
  });
});

describe("PC7 — help text", () => {
  it("«Usted la tiene abierta» is porRevisar: listed for Jean, hidden from the queue screen", () => {
    expect(pendientesDeRevision()).toContain("termino:usted-otro-puesto");
    expect(GLOSARIO.find((t) => t.id === "usted-otro-puesto")?.estado).toBe("porRevisar");
    const cola = PANTALLAS.find((p) => p.id === "cola")!;
    expect(terminosVisibles(cola).map((t) => t.id)).not.toContain("usted-otro-puesto");
  });
});
