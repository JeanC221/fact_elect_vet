import { describe, it, expect } from "vitest";
import { drawerCustomerView, type DrawerCustomerInput } from "./drawerCustomerView";
import { formErrors } from "./emissionEligibility";
import type { QuickEditFormValues } from "./consultationQueue";
import type { SiigoCustomerState } from "./siigoCustomerNotice";
import { CITY_KEYS } from "./customerFiscalCatalog";

const PROVET: QuickEditFormValues = {
  name: "ASUNCION MARIELA CARABALLO TORNE",
  personType: "Person",
  firstName: "ASUNCION MARIELA",
  lastName: "CARABALLO TORNE",
  identificationType: "CC",
  identificationNumber: "22426101",
  email: "dayanara0990@hotmail.com",
  phone: "",
  address: "CRA 43 # 70-12",
  cityKey: CITY_KEYS[0],
  fiscalResponsibility: "R-99-PN",
  paymentMethod: "Efectivo",
  paidAmount: 329800,
  netConfirmed: false,
};

const input = (siigo: SiigoCustomerState, over: Partial<DrawerCustomerInput> = {}): DrawerCustomerInput => {
  const form = over.form ?? PROVET;
  return { siigo, provet: PROVET, form, selector: "Person", errors: formErrors(form), ...over };
};
const found = (name = "ASUNCION MARIELA CARABALLO TORNE", emails = ["dayanara0990@hotmail.com"]): SiigoCustomerState => ({ status: "found", name, emails });

describe("drawerCustomerView (CF1) — los estados de §2", () => {
  it("existente: sin diferencias y con correo → insignia verde, solo lectura con el correo de Siigo, sin campos", () => {
    const v = drawerCustomerView(input(found("Asuncion Mariela Caraballo Torne", ["dayanara0990@hotmail.com"])));
    expect(v.state).toBe("existing");
    expect(v.badge).toEqual({ tone: "ok", label: "✓ Cliente existente" });
    expect(v.rows).toEqual([
      { label: "Nombre", value: "Asuncion Mariela Caraballo Torne" },
      { label: "Documento", value: "CC 22426101" },
      { label: "Correo", value: "dayanara0990@hotmail.com" },
    ]);
    expect(v.differences).toEqual([]);
    expect(v.visibleFields).toEqual([]);
    expect(v.canRetry).toBe(false);
  });

  it.each([
    ["nombre", found("LUCIA FERNANDA ORTEGA"), "Cliente existente · nombre distinto", ["name"]],
    ["correo", found(undefined, ["otro@mail.com"]), "Cliente existente · correo distinto", ["email"]],
    ["nombre y correo", found("LUCIA FERNANDA ORTEGA", ["otro@mail.com"]), "Cliente existente · nombre y correo distintos", ["name", "email"]],
  ])("existente con otros datos (%s) → ámbar y diferencias de customerDifferences", (_t, siigo, label, fields) => {
    const v = drawerCustomerView(input(siigo));
    expect(v.state).toBe("existing_diff");
    expect(v.badge).toEqual({ tone: "warn", label });
    expect(v.differences.map((d) => d.field)).toEqual(fields);
    expect(v.differences.every((d) => d.typed !== "")).toBe(true);
    expect(v.visibleFields).toEqual([]);
  });

  it("emails: [] → «sin correo en Siigo», no bloquea, con Reintentar y sin diferencia de correo", () => {
    const v = drawerCustomerView(input(found(undefined, [])));
    expect(v.state).toBe("existing_no_email");
    expect(v.badge).toEqual({ tone: "warn", label: "Cliente existente · sin correo en Siigo" });
    expect(v.rows.find((r) => r.label === "Correo")).toEqual({ label: "Correo", value: null });
    expect(v.differences).toEqual([]);
    expect(v.canRetry).toBe(true);
  });

  it("nunca «existente» sin found: idle/loading → consultando; not_found → nuevo", () => {
    for (const status of ["idle", "loading"] as const) {
      const v = drawerCustomerView(input({ status }));
      expect(v.state).toBe("checking");
      expect(v.state.startsWith("existing")).toBe(false);
      expect(v.rows).toEqual([]);
    }
    expect(drawerCustomerView(input({ status: "not_found" })).state).toBe("new");
  });

  it("nuevo: insignia azul, campos de persona visibles y chips ✓", () => {
    const v = drawerCustomerView(input({ status: "not_found" }));
    expect(v.badge).toEqual({ tone: "info", label: "Cliente nuevo" });
    expect(v.visibleFields).toEqual(["firstName", "lastName", "identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility"]);
    expect(v.chips).toEqual([
      { key: "identificationNumber", label: "Documento", ok: true },
      { key: "email", label: "Correo", ok: true },
      { key: "address", label: "Dirección", ok: true },
      { key: "cityKey", label: "Ciudad", ok: true },
    ]);
    expect(v.canRetry).toBe(false);
  });

  it("nuevo con errores al abrir: chips ✕ y el campo malo en `errorFields`", () => {
    const form = { ...PROVET, email: "amolina@gmail", address: "", lastName: "" };
    const v = drawerCustomerView(input({ status: "not_found" }, { form }));
    expect(v.chips.filter((c) => !c.ok).map((c) => c.key)).toEqual(["email", "address"]);
    expect(v.errorFields).toEqual(expect.arrayContaining(["lastName", "email", "address"]));
  });

  it("nuevo y empresa: razón social (`name`) en lugar de nombres y apellidos", () => {
    const form = { ...PROVET, personType: "Company" as const, firstName: "", lastName: "" };
    const v = drawerCustomerView(input({ status: "not_found" }, { form, selector: "Company" }));
    expect(v.visibleFields).toEqual(["name", "identificationType", "identificationNumber", "email", "address", "cityKey", "fiscalResponsibility"]);
  });

  it("sin confirmar: gris, campos como nuevo y Reintentar", () => {
    const v = drawerCustomerView(input({ status: "unavailable" }));
    expect(v.state).toBe("unconfirmed");
    expect(v.badge).toEqual({ tone: "muted", label: "Sin confirmar en Siigo" });
    expect(v.visibleFields).toContain("address");
    expect(v.canRetry).toBe(true);
  });

  it("consumidor final: gana al estado de Siigo; tercero y documento 222222222222; sin campos", () => {
    const v = drawerCustomerView(input(found(), { selector: "FinalConsumer" }));
    expect(v.state).toBe("final_consumer");
    expect(v.badge).toEqual({ tone: "muted", label: "Consumidor final" });
    expect(v.rows).toEqual([{ label: "Tercero", value: "Consumidor final" }, { label: "Documento", value: "222222222222" }]);
    expect(v.visibleFields).toEqual([]);
    expect(v.documentChanged).toBe(false);
  });

  it("documento cambiado (✎): el estado sale del nuevo resultado; nombre y correo de Provet no se comparan; insignia «Distinto de Provet»", () => {
    const form = { ...PROVET, identificationType: "NIT" as const, identificationNumber: "900123456-8", name: "", firstName: "", lastName: "", email: "", address: "" };
    const v = drawerCustomerView(input(found("INVERSIONES CARABALLO SAS", ["contabilidad@invcaraballo.co"]), { form, selector: "Company" }));
    expect(v.documentChanged).toBe(true);
    expect(v.documentChangedLabel).toBe("Distinto de Provet (CC 22426101)");
    expect(v.state).toBe("existing");
    expect(v.differences).toEqual([]);
    expect(v.rows[0]).toEqual({ label: "Nombre", value: "INVERSIONES CARABALLO SAS" });
    // opción A: Siigo ya lo tiene, pero el cuerpo exige la dirección → solo ese campo se muestra
    expect(v.visibleFields).toEqual(expect.arrayContaining(["address"]));
    const unchanged = drawerCustomerView(input(found()));
    expect(unchanged.documentChanged).toBe(false);
    expect(unchanged.documentChangedLabel).toBeNull();
  });

  it("opción A: existente + dirección vacía ⇒ solo `address` visible", () => {
    const form = { ...PROVET, address: "" };
    const v = drawerCustomerView(input(found(), { form }));
    expect(v.state).toBe("existing");
    expect(v.visibleFields).toEqual(["address"]);
    expect(v.errorFields).toEqual(["address"]);
  });

  it("opción A: un campo obligatorio inválido aparece aunque el cliente exista (correo malo, existente con otros datos)", () => {
    const form = { ...PROVET, email: "x@y" };
    const v = drawerCustomerView(input(found("LUCIA FERNANDA ORTEGA"), { form }));
    expect(v.visibleFields).toEqual(["email"]);
  });

  it("consumidor final con dirección vacía: el campo malo sigue arreglable", () => {
    const form = { ...PROVET, address: "" };
    expect(drawerCustomerView(input({ status: "not_found" }, { form, selector: "FinalConsumer" })).visibleFields).toEqual(["address"]);
  });

  it("es una función pura: no muta sus entradas", () => {
    const i = input(found("LUCIA FERNANDA ORTEGA"));
    const copy = JSON.stringify(i);
    drawerCustomerView(i);
    expect(JSON.stringify(i)).toBe(copy);
  });
});

describe("drawerCustomerView (CF7) — teléfono", () => {
  it("el teléfono no se pide (decisión 5): no aparece si es válido o viene vacío", () => {
    expect(drawerCustomerView(input({ status: "not_found" })).visibleFields).not.toContain("phone");
    expect(drawerCustomerView(input(found())).visibleFields).not.toContain("phone");
  });
  it("un teléfono inválido de Provet bloquea (D21): aparece editable en cualquier estado, para que «teléfono válido» lleve a algo", () => {
    const form = { ...PROVET, phone: "12345" };
    for (const s of [found(), { status: "not_found" } as const, { status: "unavailable" } as const]) {
      const v = drawerCustomerView(input(s, { form }));
      expect(v.visibleFields).toContain("phone");
      expect(v.errorFields).toContain("phone");
    }
  });
});

describe("CE5 · idOnly", () => {
  it("solo un cliente existente (found) y no consumidor final puede ser «solo documento»", () => {
    expect(drawerCustomerView(input(found(), { idOnly: true })).idOnly).toBe(true);
    expect(drawerCustomerView(input(found())).idOnly).toBe(false);
    expect(drawerCustomerView(input({ status: "not_found" }, { idOnly: true })).idOnly).toBe(false);
    expect(drawerCustomerView(input({ status: "unavailable" }, { idOnly: true })).idOnly).toBe(false);
    expect(drawerCustomerView(input(found(), { idOnly: true, selector: "FinalConsumer" })).idOnly).toBe(false);
  });
  it("sin errores de lo que no se envía, el bloque no muestra campos aunque falten", () => {
    const form = { ...PROVET, address: "", cityKey: undefined, fiscalResponsibility: undefined };
    const v = drawerCustomerView(input(found(), { form, idOnly: true, errors: {} }));
    expect(v.visibleFields).toEqual([]);
  });
});
