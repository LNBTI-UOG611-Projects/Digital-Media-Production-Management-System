// Shapes for GET/POST/PATCH /api/packages/, /api/addons/ and GET /api/service-types/.
// Keep in step with backend/apps/sales/serializers.py. Prices are decimal strings, e.g. "50000.00".

export type ServiceType = "Photography" | "Videography" | "Voice-over" | "Presenting";

export interface ServiceTypeOption {
  value: ServiceType;
  label: string;
}

export interface Package {
  id: number;
  name: string;
  service_type: ServiceType;
  description: string;
  base_price: string;
  revision_limit: number;
  is_active: boolean;
  /** When the owner deleted it, or null. Deleted packages are kept so they can be shown and restored. */
  deleted_at: string | null;
  /** Quotation lines that use this package. Deleting or archiving keeps it on those quotations. */
  usage_count: number;
  created_at: string;
  updated_at: string;
}

export interface AddOn {
  id: number;
  name: string;
  description: string;
  price: string;
  is_active: boolean;
  deleted_at: string | null;
  usage_count: number;
  created_at: string;
  updated_at: string;
}

/** Where an item sits in the price list. */
export type CatalogueStatus = "active" | "archived" | "deleted";

export function catalogueStatus(x: { is_active: boolean; deleted_at: string | null }): CatalogueStatus {
  return x.deleted_at ? "deleted" : x.is_active ? "active" : "archived";
}

export type PackageInput = Pick<Package, "name" | "service_type" | "description" | "base_price" | "revision_limit">;
export type AddOnInput = Pick<AddOn, "name" | "description" | "price">;
