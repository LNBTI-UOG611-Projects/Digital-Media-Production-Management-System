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
  /** Quotation lines that use this package. Used packages can be archived but not deleted. */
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
  usage_count: number;
  created_at: string;
  updated_at: string;
}

export type PackageInput = Pick<Package, "name" | "service_type" | "description" | "base_price" | "revision_limit">;
export type AddOnInput = Pick<AddOn, "name" | "description" | "price">;
