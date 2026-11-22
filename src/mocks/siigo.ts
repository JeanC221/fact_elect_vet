import type {
  SiigoFullInvoicePayload,
  SiigoInvoiceResponse,
  SiigoPaymentType,
  SiigoProduct,
} from "@/schemas/siigo";
import type { ItemMapping } from "@/mappers/catalogMapping";

export const mockSiigoProducts: SiigoProduct[] = [
  {
    id: "PROD-001",
    code: "SERV-CG-01",
    name: "Consulta General Veterinaria",
    price: 50000,
    tax_classification: "IVA_19",
    unit_of_measure: "UND",
  },
  {
    id: "PROD-002",
    code: "PROC-VAC-01",
    name: "Procedimiento de Vacunación",
    price: 35000,
    tax_classification: "IVA_5",
    unit_of_measure: "UND",
  },
  {
    id: "PROD-003",
    code: "PROD-DES-05",
    name: "Desparasitante Oral Canino",
    price: 25000,
    tax_classification: "EXENTO",
    unit_of_measure: "UND",
  },
  {
    id: "PROD-004",
    code: "SERV-CIR-01",
    name: "Cirugía de Esterilización",
    price: 180000,
    tax_classification: "EXCLUIDO",
    unit_of_measure: "UND",
  },
];

export const mockSiigoPaymentTypes: SiigoPaymentType[] = [
  { id: 10948, name: "Efectivo", type: "cash", active: true },
  { id: 5636, name: "Tarjeta Crédito", type: "card", active: true },
  { id: 8466, name: "Transferencia Bancaria", type: "transfer", active: true },
];

export const mockSiigoInvoicePayloads: SiigoFullInvoicePayload[] = [
  {
    document: { id: 2372 },
    date: "2026-08-15",
    customer: {
      person_type: "Person",
      id_type: "13",
      identification: "1234567890",
      branch_office: 0,
      name: ["María García", "López"],
      address: { address: "Calle 80 #45-23", city: { country_code: "Co", state_code: "11", city_code: "11001" } },
      fiscal_responsibilities: [{ code: "R-99-PN" }],
      contacts: [{ first_name: "María García", last_name: "López", email: "maria.garcia@email.com", phone: { number: "3105550101" } }],
    },
    seller: 62,
    items: [
      {
        code: "SERV-CG-01",
        description: "Consulta General Veterinaria",
        quantity: 1,
        price: 80000,
      },
    ],
    payments: [{ id: 5636, value: 80000 }],
    stamp: { send: false },
    mail: { send: false },
  },
  {
    document: { id: 2372 },
    date: "2026-08-16",
    customer: {
      person_type: "Company",
      id_type: "31",
      identification: "900123456",
      check_digit: "8",
      branch_office: 0,
      name: ["Veterinaria Los Andes S.A.S."],
      address: { address: "Cra 15 #92-38", city: { country_code: "Co", state_code: "05", city_code: "05001" } },
      fiscal_responsibilities: [{ code: "R-99-PN" }],
      contacts: [{ first_name: "Veterinaria Los Andes", last_name: "S.A.S.", email: "factura@losandes.co", phone: { number: "6045550102" } }],
    },
    seller: 62,
    items: [
      {
        code: "PROD-DES-05",
        description: "Desparasitante Oral Canino x2",
        quantity: 2,
        price: 25000,
      },
      {
        code: "SERV-CIR-01",
        description: "Cirugía de Esterilización",
        quantity: 1,
        price: 180000,
      },
    ],
    payments: [{ id: 8466, value: 230000 }],
    stamp: { send: false },
    mail: { send: false },
  },
];

export const mockSiigoInvoiceResponses: SiigoInvoiceResponse[] = [
  {
    id: "INV-7751",
    number: 7751,
    cufe: "CUFE-abc123def456ghi789jkl012mno345pqr678stu901vwx234yz",
    status: "Accepted",
    observations: undefined,
  },
  {
    id: "INV-7752",
    number: 7752,
    cufe: "",
    status: "Draft",
    observations: "Pendiente de envío a DIAN.",
  },
  {
    id: "INV-7753",
    cufe: "",
    status: "Rejected",
    observations: "DIAN Error: invalid_identification — NIT inválido.",
  },
];

/**
 * 10.10 — test support: one Siigo product per Provet code (same code, no
 * taxes) and the mapping to it, so fixtures that are not about item mapping
 * can still emit now that an unmapped line throws `UnmappedItemError`.
 */
export function identityItemCatalog(codes: readonly string[]): { items: ItemMapping[]; products: SiigoProduct[] } {
  const unique = [...new Set(codes)];
  return {
    items: unique.map((code) => ({ provetCode: code, siigoProductId: `ID-${code}` })),
    products: unique.map((code) => ({ id: `ID-${code}`, code, name: code })),
  };
}
