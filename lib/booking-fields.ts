export type CustomBookingFieldType = "text" | "textarea" | "select";

export interface CustomBookingField {
  id: string;
  label: string;
  type: CustomBookingFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface CustomBookingFieldAnswer {
  fieldId: string;
  label: string;
  value: string;
}

export interface AdditionalServiceSnapshot {
  id: string;
  name: string;
  price: number;
  duration: number;
}

export const MAX_MULTIPLE_SERVICES = 5;
export const MAX_CUSTOM_BOOKING_FIELDS = 8;
export const MAX_CUSTOM_ANSWER_LENGTH = 500;

export function normalizeCustomBookingFields(raw: unknown): CustomBookingField[] {
  if (!Array.isArray(raw)) return [];

  const result: CustomBookingField[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === "string" ? rec.label.trim().slice(0, 120) : "";
    if (!label) continue;

    const id =
      typeof rec.id === "string" && rec.id.trim()
        ? rec.id.trim().slice(0, 64)
        : `field_${result.length + 1}`;
    const type: CustomBookingFieldType =
      rec.type === "textarea" || rec.type === "select" ? rec.type : "text";
    const required = Boolean(rec.required);
    const placeholder =
      typeof rec.placeholder === "string" ? rec.placeholder.trim().slice(0, 120) : "";

    const options =
      type === "select" && Array.isArray(rec.options)
        ? rec.options
            .map((opt) => (typeof opt === "string" ? opt.trim() : ""))
            .filter(Boolean)
            .slice(0, 20)
        : undefined;

    result.push({
      id,
      label,
      type,
      required,
      ...(placeholder ? { placeholder } : {}),
      ...(options ? { options } : {}),
    });

    if (result.length >= MAX_CUSTOM_BOOKING_FIELDS) break;
  }

  return result;
}
